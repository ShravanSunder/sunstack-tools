//! A static query binds source text and captures in one observation.
use super::native_queries::resolve_query_paths;
use crate::{
    ChangeScope, EvidenceCode, QueryPath, RepositoryBinding, RepositoryId, SourceRef,
    capture_document,
};
use ast_grep_config::{DeserializeEnv, Rule, SerializableRule};
use ast_grep_core::meta_var::MetaVariable;
use ast_grep_language::{LanguageExt, SupportLang};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    ops::Range,
    path::{Path, PathBuf},
};
use tokio_util::sync::CancellationToken;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CodeQuery {
    pub root: PathBuf,
    pub files: Vec<String>,
    pub language: String,
    pub rule: SerializableRule,
    #[serde(default)]
    pub limits: QueryLimits,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct QueryLimits {
    pub max_files: u32,
    pub max_file_bytes: u32,
    pub max_total_bytes: u32,
    pub max_matches: u32,
}

impl Default for QueryLimits {
    fn default() -> Self {
        Self {
            max_files: 2000,
            max_file_bytes: 1_048_576,
            max_total_bytes: 67_108_864,
            max_matches: 10_000,
        }
    }
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Serialize)]
pub struct CodeCapture {
    pub text: String,
    pub byte_start: u32,
    pub byte_end: u32,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Serialize)]
pub struct CodeMatch {
    pub path: String,
    pub content_identity: String,
    pub line: u32,
    pub text: String,
    pub byte_start: u32,
    pub byte_end: u32,
    pub captures: BTreeMap<String, CodeCapture>,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum QueryOutcome {
    Complete {
        files_scanned: u32,
        matches: Vec<CodeMatch>,
        limits: QueryLimits,
    },
    NoFiles {
        limits: QueryLimits,
    },
    Invalid {
        reason: String,
    },
    Incomplete {
        reason: String,
        files_scanned: u32,
        limits: QueryLimits,
    },
    Cancelled,
}

impl QueryOutcome {
    pub fn invalid(reason: impl Into<String>) -> Self {
        Self::Invalid {
            reason: reason.into(),
        }
    }
    fn stopped(code: EvidenceCode, files_scanned: u32, limits: QueryLimits) -> Self {
        let reason = serde_json::to_value(code)
            .ok()
            .and_then(|value| value.as_str().map(str::to_owned))
            .unwrap_or_else(|| "source_unavailable".into());
        match code {
            EvidenceCode::PathOutsideRoot | EvidenceCode::InvalidSelector => Self::invalid(reason),
            _ => Self::Incomplete {
                reason,
                files_scanned,
                limits,
            },
        }
    }
}

pub async fn execute_json(input: &str, token: CancellationToken) -> QueryOutcome {
    match serde_json::from_str(input) {
        Ok(request) => execute(request, token).await,
        Err(error) => QueryOutcome::invalid(error.to_string()),
    }
}

pub async fn execute(request: CodeQuery, token: CancellationToken) -> QueryOutcome {
    if token.is_cancelled() {
        return QueryOutcome::Cancelled;
    }
    let CodeQuery {
        root,
        files,
        language,
        rule,
        limits,
    } = request;
    if !root.is_absolute()
        || files.is_empty()
        || files.iter().any(|glob| {
            glob.is_empty()
                || Path::new(glob).is_absolute()
                || glob.split('/').any(|part| part == "..")
        })
    {
        return QueryOutcome::invalid(
            "Supply an absolute root and nonempty relative file globs without parent traversal.",
        );
    }
    if [
        limits.max_files,
        limits.max_file_bytes,
        limits.max_total_bytes,
        limits.max_matches,
    ]
    .contains(&0)
    {
        return QueryOutcome::invalid("Query limits must be positive.");
    }
    let Ok(language) = language.parse::<SupportLang>() else {
        return QueryOutcome::invalid("unsupported_language");
    };
    let matcher = match DeserializeEnv::new(language).deserialize_rule(rule) {
        Ok(matcher) if matcher.verify_util().is_ok() => matcher,
        _ => return QueryOutcome::invalid("invalid_selector"),
    };
    let Ok(key) = RepositoryId::new("query") else {
        return QueryOutcome::invalid("invalid_repository");
    };
    let binding = RepositoryBinding {
        root,
        key,
        change_scope: ChangeScope::Full {},
        input_paths: files
            .into_iter()
            .map(|pattern| QueryPath::Glob { pattern })
            .collect(),
    };
    let scope = binding.clone();
    let paths = tokio::task::spawn_blocking(move || {
        resolve_query_paths(&scope, &scope.input_paths, false, limits.max_files as usize)
    })
    .await;
    if token.is_cancelled() {
        return QueryOutcome::Cancelled;
    }
    let paths = match paths {
        Ok(Ok(paths)) if paths.is_empty() => return QueryOutcome::NoFiles { limits },
        Ok(Ok(paths)) => paths,
        Ok(Err(err)) => return QueryOutcome::stopped(err.code, 0, limits),
        Err(_) => return QueryOutcome::stopped(EvidenceCode::SourceUnavailable, 0, limits),
    };
    let mut matches = Vec::new();
    let mut files_scanned = 0;
    let mut bytes_left = limits.max_total_bytes as usize;
    let matcher = std::sync::Arc::new(matcher);
    for path in paths {
        let document = capture_document(
            binding.clone(),
            path,
            bytes_left.min(limits.max_file_bytes as usize),
            token.clone(),
        )
        .await;
        if token.is_cancelled() {
            return QueryOutcome::Cancelled;
        }
        let doc = match document {
            Ok(doc) => doc,
            Err(err) => return QueryOutcome::stopped(err.code, files_scanned, limits),
        };
        bytes_left -= doc.text.len();
        let pattern = matcher.clone();
        let remaining = limits.max_matches as usize - matches.len();
        let cancel = token.clone();
        let result = tokio::task::spawn_blocking(move || {
            match_document(&doc, language, &pattern, remaining, &cancel)
        })
        .await;
        if token.is_cancelled() {
            return QueryOutcome::Cancelled;
        }
        match result {
            Ok(Ok(found)) => matches.extend(found),
            Ok(Err(code)) => return QueryOutcome::stopped(code, files_scanned, limits),
            Err(_) => {
                return QueryOutcome::stopped(
                    EvidenceCode::SourceUnavailable,
                    files_scanned,
                    limits,
                );
            }
        }
        files_scanned += 1;
    }
    QueryOutcome::Complete {
        files_scanned,
        matches,
        limits,
    }
}

fn capture(text: &str, range: Range<usize>) -> Result<CodeCapture, EvidenceCode> {
    Ok(CodeCapture {
        byte_start: range
            .start
            .try_into()
            .map_err(|_| EvidenceCode::EvidenceLimit)?,
        byte_end: range
            .end
            .try_into()
            .map_err(|_| EvidenceCode::EvidenceLimit)?,
        text: text
            .get(range)
            .ok_or(EvidenceCode::InvalidSelector)?
            .to_owned(),
    })
}

fn match_document(
    doc: &crate::CapturedDocument,
    language: SupportLang,
    matcher: &Rule,
    remaining: usize,
    token: &CancellationToken,
) -> Result<Vec<CodeMatch>, EvidenceCode> {
    let SourceRef::Document {
        path,
        content_identity,
        ..
    } = &doc.source
    else {
        return Err(EvidenceCode::InvalidSelector);
    };
    let path = path.to_str().ok_or(EvidenceCode::UnsupportedEncoding)?;
    let tree = language.ast_grep(&doc.text);
    let mut matches = Vec::new();
    for found in tree.root().find_all(matcher) {
        if token.is_cancelled() {
            return Err(EvidenceCode::MissingContext);
        }
        if matches.len() >= remaining {
            return Err(EvidenceCode::SelectorLimit);
        }
        let mut captures = BTreeMap::new();
        let env = found.get_env();
        for variable in env.get_matched_variables() {
            let (name, range) = match variable {
                MetaVariable::Capture(name, _) => {
                    let Some(node) = env.get_match(&name) else {
                        continue;
                    };
                    (name, node.range())
                }
                // Relational rules also store internal label spans in the multi-match map.
                // Only user-bindable names belong in the public capture set.
                MetaVariable::MultiCapture(name) if name != "secondary" => {
                    let nodes = env.get_multiple_matches(&name);
                    let (Some(first), Some(last)) = (nodes.first(), nodes.last()) else {
                        continue;
                    };
                    (name, first.range().start..last.range().end)
                }
                _ => continue,
            };
            captures.insert(name, capture(&doc.text, range)?);
        }
        let whole = capture(&doc.text, found.range())?;
        let line = (found.start_pos().line() + 1)
            .try_into()
            .map_err(|_| EvidenceCode::EvidenceLimit)?;
        matches.push(CodeMatch {
            path: path.to_owned(),
            content_identity: content_identity.clone(),
            line,
            text: whole.text,
            byte_start: whole.byte_start,
            byte_end: whole.byte_end,
            captures,
        });
    }
    Ok(matches)
}

#[cfg(test)]
#[path = "code_query_test.rs"]
mod tests;
