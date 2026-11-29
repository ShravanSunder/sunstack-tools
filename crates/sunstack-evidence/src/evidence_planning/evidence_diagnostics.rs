use crate::evidence_planning::evidence_contracts::{SourceRef, SourceSpan};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosticOrigin {
    Request,
    Source,
    Transcript,
    InputBinding,
    Selection,
    Invocation,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum EvidenceCode {
    FrontmatterUnavailable,
    UnknownField,
    DuplicateField,
    InvalidRequest,
    SourceUnavailable,
    PathOutsideRoot,
    UnsupportedEncoding,
    SourceChanged,
    MissingTarget,
    DuplicateTarget,
    DeletedTarget,
    EvidenceLimit,
    MissingContext,
    UnknownTranscriptFormat,
    TranscriptUnavailable,
    TranscriptDiscontinuous,
    InvalidCursor,
    AdapterOutputInvalid,
    TranscriptLimit,
    UnknownPayloadSchema,
    PayloadSchemaMismatch,
    PayloadSchemaInvalid,
    InvalidPointer,
    InvalidSelector,
    UnsupportedLanguage,
    SelectorLimit,
    EmptyProjection,
    RevisionUnavailable,
    InvalidRepositoryBinding,
    UnknownRepository,
    HistoryIncomplete,
    RecencyUnknown,
    RelationshipUnresolved,
    DiscoveryLimit,
    DiscoveryNotEnabled,
    UnsupportedRelationshipQuery,
    InvalidContextGroup,
    MissingRelatedContext,
    RequiredGroupIncomplete,
    NoChangeSelection,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum DiagnosticLocation {
    None,
    Definition {
        file: std::path::PathBuf,
        line: usize,
        column: usize,
        field_path: Vec<String>,
    },
    Field {
        field_path: Vec<String>,
    },
    Source {
        source: SourceRef,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SourceSpan>,
    },
    Record {
        source: SourceRef,
        record_id: String,
    },
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum RetryAdvice {
    RetryAfter { milliseconds: u64 },
    RepairRequest,
    RepairSource,
    CaptureAgain,
    RepairConfiguration,
    RestoreProviderAccess,
    DoNotRetry,
    Unknown,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Diagnostic {
    pub origin: DiagnosticOrigin,
    pub code: EvidenceCode,
    pub location: DiagnosticLocation,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<std::path::PathBuf>,
    pub guidance: String,
    pub retry_advice: RetryAdvice,
}
impl Diagnostic {
    /// Guidance is selected from closed static copy, never constructed from received values.
    pub fn new(code: EvidenceCode) -> Self {
        use EvidenceCode::*;
        let (origin, guidance, retry_advice) = match code {
            FrontmatterUnavailable => (
                DiagnosticOrigin::Source,
                "Supply a well-formed YAML frontmatter mapping at the start of the document.",
                RetryAdvice::RepairSource,
            ),
            DiscoveryNotEnabled => (
                DiagnosticOrigin::Invocation,
                "Enable bounded discovery for change-set or relationship evidence.",
                RetryAdvice::RepairConfiguration,
            ),
            NoChangeSelection => (
                DiagnosticOrigin::Selection,
                "Supply a change scope for changed-unit seeds; full scope is discovery context only.",
                RetryAdvice::RepairRequest,
            ),
            RevisionUnavailable | InvalidRepositoryBinding | UnknownRepository => (
                DiagnosticOrigin::Source,
                "Supply valid in-scope repository roots and available revisions.",
                RetryAdvice::RepairSource,
            ),
            HistoryIncomplete | RecencyUnknown => (
                DiagnosticOrigin::Source,
                "Inspect history coverage or choose an explicit unknown-recency policy.",
                RetryAdvice::RepairSource,
            ),
            RelationshipUnresolved | UnsupportedRelationshipQuery => (
                DiagnosticOrigin::Selection,
                "Provide a supported syntax relationship and complete source bindings.",
                RetryAdvice::RepairRequest,
            ),
            InvalidContextGroup => (
                DiagnosticOrigin::Selection,
                "Supply supported languages, unit kinds, directions and chunk settings. Related-unit declarations require single_group.",
                RetryAdvice::RepairConfiguration,
            ),
            DiscoveryLimit | RequiredGroupIncomplete | MissingRelatedContext => (
                DiagnosticOrigin::Selection,
                "Supply all required context within explicit discovery and chunk bounds.",
                RetryAdvice::RepairConfiguration,
            ),
            UnknownField => (
                DiagnosticOrigin::Request,
                "Remove undeclared fields from the evidence request at the indicated location.",
                RetryAdvice::RepairRequest,
            ),
            DuplicateField => (
                DiagnosticOrigin::Request,
                "Supply each evidence request field only once.",
                RetryAdvice::RepairRequest,
            ),
            InvalidRequest => (
                DiagnosticOrigin::Request,
                "Supply one well-formed evidence request with values matching the declared input types.",
                RetryAdvice::RepairRequest,
            ),
            UnknownTranscriptFormat => (
                DiagnosticOrigin::Transcript,
                "Register a supported transcript format.",
                RetryAdvice::RepairConfiguration,
            ),
            TranscriptUnavailable => (
                DiagnosticOrigin::Transcript,
                "Make the bound transcript readable.",
                RetryAdvice::RepairSource,
            ),
            TranscriptDiscontinuous => (
                DiagnosticOrigin::Transcript,
                "Capture again without the discontinuous cursor.",
                RetryAdvice::CaptureAgain,
            ),
            InvalidCursor => (
                DiagnosticOrigin::Transcript,
                "Supply a cursor returned for this source and format.",
                RetryAdvice::RepairRequest,
            ),
            AdapterOutputInvalid => (
                DiagnosticOrigin::Transcript,
                "Repair the adapter output invariants.",
                RetryAdvice::RepairConfiguration,
            ),
            TranscriptLimit => (
                DiagnosticOrigin::Transcript,
                "Increase the explicit transcript byte limit.",
                RetryAdvice::RepairConfiguration,
            ),
            UnknownPayloadSchema | PayloadSchemaInvalid => (
                DiagnosticOrigin::InputBinding,
                "Supply a valid offline payload schema catalog.",
                RetryAdvice::RepairConfiguration,
            ),
            PayloadSchemaMismatch => (
                DiagnosticOrigin::InputBinding,
                "Repair the payload to match its declared schema.",
                RetryAdvice::RepairRequest,
            ),
            InvalidPointer => (
                DiagnosticOrigin::Selection,
                "Supply a valid RFC 6901 pointer to an existing field.",
                RetryAdvice::RepairRequest,
            ),
            InvalidSelector | EmptyProjection | UnsupportedLanguage => (
                DiagnosticOrigin::Selection,
                "Supply a supported selector with a nonempty projection.",
                RetryAdvice::RepairRequest,
            ),
            SelectorLimit | EvidenceLimit => (
                DiagnosticOrigin::Selection,
                "Increase the explicit selection limit or narrow the declaration.",
                RetryAdvice::RepairConfiguration,
            ),
            PathOutsideRoot => (
                DiagnosticOrigin::Source,
                "Bind a path inside the repository and its allowed input paths.",
                RetryAdvice::RepairRequest,
            ),
            MissingTarget | DuplicateTarget | DeletedTarget => (
                DiagnosticOrigin::Source,
                "Resolve the declared paragraph to one current eligible paragraph.",
                RetryAdvice::RepairSource,
            ),
            SourceChanged => (
                DiagnosticOrigin::Source,
                "Capture the source again after the writer settles.",
                RetryAdvice::CaptureAgain,
            ),
            SourceUnavailable | UnsupportedEncoding | MissingContext => (
                DiagnosticOrigin::Source,
                "Supply complete readable UTF-8 source evidence.",
                RetryAdvice::RepairSource,
            ),
        };
        Self {
            origin,
            code,
            location: DiagnosticLocation::None,
            path: None,
            guidance: guidance.into(),
            retry_advice,
        }
    }
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DiagnosticList {
    pub items: Vec<Diagnostic>,
    pub omitted_count: usize,
}
impl DiagnosticList {
    pub fn push(&mut self, diagnostic: Diagnostic) {
        if self.items.len() < 100 {
            self.items.push(diagnostic);
        } else {
            self.omitted_count += 1;
        }
    }
    pub fn one(code: EvidenceCode) -> Self {
        Self {
            items: vec![Diagnostic::new(code)],
            omitted_count: 0,
        }
    }
}
#[derive(Clone, Debug, thiserror::Error)]
#[error("Evidence preparation refused: {code:?}")]
pub struct EvidenceError {
    pub code: EvidenceCode,
    pub field_path: Vec<String>,
    pub path: Option<std::path::PathBuf>,
}
impl From<EvidenceCode> for EvidenceError {
    fn from(code: EvidenceCode) -> Self {
        Self {
            code,
            field_path: Vec::new(),
            path: None,
        }
    }
}
pub type EvidenceResult<TValue> = Result<TValue, EvidenceError>;

impl EvidenceError {
    pub fn at_path(mut self, path: impl AsRef<std::path::Path>) -> Self {
        if self.path.is_none() && !path.as_ref().as_os_str().is_empty() {
            self.path = Some(path.as_ref().to_path_buf());
        }
        self
    }
    pub fn diagnostic(&self) -> Diagnostic {
        let mut diagnostic = Diagnostic::new(self.code);
        diagnostic.path = self.path.clone();
        if !self.field_path.is_empty() {
            diagnostic.location = DiagnosticLocation::Field {
                field_path: self.field_path.clone(),
            };
        }
        diagnostic
    }
    pub fn diagnostics(&self) -> DiagnosticList {
        DiagnosticList {
            items: vec![self.diagnostic()],
            omitted_count: 0,
        }
    }
}
