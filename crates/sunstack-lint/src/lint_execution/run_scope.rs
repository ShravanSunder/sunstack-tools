use super::{
    filter_folders::{FilterFolderPlan, resolve_filter_folders},
    lint_run::{RunEnd, RunState, failed, invalid},
    stopped_stages::{RunStage, RunStageStopped},
    targets::{CheckedPathGlobs, TargetSelection, relative_path},
};
use crate::{
    configuration_loading::{
        config_validation::CheckedRulebook, definition_bundle::DefinitionBundle,
    },
    *,
};
use std::{
    collections::{BTreeMap, BTreeSet},
    ops::ControlFlow,
    path::PathBuf,
};
use sunstack_evidence::*;

pub(super) struct ScopeInputs {
    pub selection: TargetSelection,
    pub changes: Vec<CapturedChange>,
    pub frozen: BTreeMap<PathBuf, String>,
    pub full: bool,
    pub revision_dependencies: Option<ScopedRevisionCapture>,
    pub folder_plan: FilterFolderPlan,
}

pub(super) fn take_scope_changes(
    capture: &mut CapturedChangeSelection,
    changes: &mut Vec<CapturedChange>,
    frozen: &mut BTreeMap<PathBuf, String>,
) {
    for member in &mut capture.members {
        changes.append(&mut member.changes);
    }
    for file in std::mem::take(&mut capture.sources) {
        if let SourceRef::RepositoryFile {
            path,
            revision: SourceRevision::Worktree { .. },
            ..
        } = file.source
            && file.side == SourceSide::After
        {
            frozen.insert(path, file.text);
        }
    }
}

fn empty_scope_report(mut report: LintReport) -> LintReport {
    report.status = if report.incomplete.is_empty() {
        LintStatus::NothingSelected
    } else {
        LintStatus::Incomplete
    };
    report
}

pub(super) async fn select_run_scope(
    mut state: RunState,
    cwd: PathBuf,
    bundle: &DefinitionBundle,
    checked: &CheckedRulebook,
    model_work: bool,
) -> ControlFlow<RunEnd, (RunState, ScopeInputs)> {
    let request = &state.request;
    let cancellation = &state.cancellation;
    let mut report = state.report;
    let selected_check = bundle.settings.check.clone();
    let config_directory = bundle.root.base_directory.clone();
    let paths = request.paths.clone();
    let selected_cwd = cwd.clone();
    let checked_root = request.root.clone();
    let selection = match tokio::task::spawn_blocking(move || {
        crate::lint_execution::targets::select_targets(
            &selected_check,
            &config_directory,
            &paths,
            &selected_cwd,
            checked_root.as_deref(),
        )
    })
    .await
    {
        Ok(Ok(value)) => value,
        Ok(Err(error)) => return ControlFlow::Break(Ok(invalid(report, error))),
        Err(_) => {
            return ControlFlow::Break(Err(RunStageStopped::before_dispatch(
                RunStage::TargetSelection,
                report,
            )));
        }
    };
    report.exclusions.ignored = selection.ignored;
    if selection.files.is_empty() && !request.paths.is_empty() {
        return ControlFlow::Break(Ok(failed(
            report,
            &format!(
                "nothing selected for named paths within root {}",
                selection.root.display()
            ),
        )));
    }
    let keyless_empty_scope = model_work && !state.preparing && request.evidence_listing.is_none();
    if keyless_empty_scope && selection.files.is_empty() && request.case_selection.is_none() {
        return ControlFlow::Break(Ok(empty_scope_report(report)));
    }
    let folder_plan = if request.evidence_listing.is_none() {
        let count = selection.files.len().min(report.limits.max_files as usize);
        resolve_filter_folders(
            &checked.filters,
            &checked.assembly.rules,
            &selection.files[..count],
            request.case_selection.as_deref(),
        )
    } else {
        FilterFolderPlan::default()
    };
    let mut full = matches!(report.scope.kind, ScopeChoice::All);
    let mut changes = Vec::new();
    let mut frozen = BTreeMap::new();
    let mut revision_dependencies = None;
    if !full {
        if request.root.is_some()
            && git2::Repository::discover(&selection.root)
                .ok()
                .and_then(|repository| {
                    repository
                        .workdir()
                        .and_then(|path| path.canonicalize().ok())
                })
                .as_ref()
                != Some(&selection.root)
        {
            return ControlFlow::Break(Ok(invalid(
                report,
                LintInvalid::at(
                    &selection.root,
                    LintInvalidCode::UnsupportedInputs,
                    "change scope with --root requires the repository root; use --all for a checked subdirectory",
                ),
            )));
        }
        if git2::Repository::open(&selection.root).is_err() {
            return ControlFlow::Break(Ok(invalid(
                report,
                bundle.root.invalid(
                    LintInvalidCode::NoGitForDefaultScope,
                    "change scope requires Git; use --all outside a repository",
                ),
            )));
        }
        let change_scope = match &request.scope {
            ScopeChoice::Since { rev } => ChangeScope::RevisionDiff {
                base_revision: rev.clone(),
                head: RevisionHead::Worktree {},
            },
            ScopeChoice::Default => ChangeScope::Uncommitted {
                layers: vec![
                    DirtyLayer::Staged,
                    DirtyLayer::Unstaged,
                    DirtyLayer::Untracked,
                ],
            },
            ScopeChoice::All => ChangeScope::Full {},
        };
        let discovery = match report.limits.discovery() {
            Ok(EvidenceDiscovery::Bounded { limits }) => limits,
            _ => return ControlFlow::Break(Ok(failed(report, "change discovery limits invalid"))),
        };
        let repository = match RepositoryId::new("lint") {
            Ok(repository) => repository,
            Err(_) => return ControlFlow::Break(Ok(failed(report, "repository identity invalid"))),
        };
        let capture_request = ChangeCaptureRequest {
            context: ContextCapture::ChangedOnly,
            binding: RepositoryBinding {
                key: repository,
                root: selection.root.clone(),
                input_paths: vec![QueryPath::Glob {
                    pattern: "**".into(),
                }],
                change_scope,
            },
            limits: discovery.clone(),
            anchor_utc: chrono::Utc::now(),
        };
        let definition_paths = checked
            .inputs
            .iter()
            .map(|input| relative_path(&selection.root, input))
            .collect::<BTreeSet<_>>();
        let capture = if matches!(request.scope, ScopeChoice::Since { .. }) {
            let checked_paths = CheckedPathGlobs::new(&bundle.settings.check);
            let mut inputs = definition_paths.clone();
            inputs.extend(folder_plan.dependencies.values().flatten().cloned());
            inputs.extend(folder_plan.explicit.iter().filter_map(|(filter, folder)| {
                checked
                    .filters
                    .get(filter)
                    .map(|definition| folder.join(&definition.reads.file))
            }));
            ScopedRevisionCapture::start(
                capture_request,
                move |path| inputs.contains(path) || checked_paths.checks(path),
                cancellation.clone(),
            )
            .await
            .map(|mut capture| {
                take_scope_changes(&mut capture.selection, &mut changes, &mut frozen);
                let coverage = capture.selection.coverage.clone();
                revision_dependencies = Some(capture);
                coverage
            })
        } else {
            capture_change_selection(capture_request, cancellation.clone())
                .await
                .map(|mut capture| {
                    take_scope_changes(&mut capture, &mut changes, &mut frozen);
                    capture.coverage
                })
        };
        let coverage = match capture {
            Ok(coverage) => coverage,
            Err(error) => {
                return ControlFlow::Break(Ok(super::scope_diagnostics::capture_refusal(
                    report,
                    &selection.root,
                    error,
                )));
            }
        };
        if !matches!(
            coverage,
            DiscoveryCoverage::CompleteWithinDeclaredScope { .. }
        ) {
            return ControlFlow::Break(Ok(super::scope_diagnostics::incomplete_capture(
                report,
                &selection.root,
                &coverage,
                &discovery,
            )));
        }
        if changes
            .iter()
            .any(|change| definition_paths.contains(&change.path))
        {
            full = true;
            report.scope.widened = Some(WidenedReason::ConfigChanged);
        }
    }
    if full {
        report.scope.kind = ScopeChoice::All;
    }
    let skip_empty_change_scope = keyless_empty_scope && !full;
    if skip_empty_change_scope && changes.is_empty() {
        let may_have_dependencies = bundle.settings.kinds.values().any(|kind| {
            kind.fields.values().any(|field| {
                matches!(
                    field,
                    FieldSource::Document { .. } | FieldSource::Target { .. }
                )
            })
        });
        if revision_dependencies.is_none() || !may_have_dependencies {
            return ControlFlow::Break(Ok(empty_scope_report(report)));
        }
    }
    state.report = report;
    ControlFlow::Continue((
        state,
        ScopeInputs {
            selection,
            changes,
            frozen,
            full,
            revision_dependencies,
            folder_plan,
        },
    ))
}
