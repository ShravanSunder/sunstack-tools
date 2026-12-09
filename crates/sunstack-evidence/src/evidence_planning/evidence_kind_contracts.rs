use crate::{DocumentText, MatchRange, SourceSpan};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, num::NonZeroU32, path::PathBuf};

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("invalid evidence identifier: {0}")]
pub struct InvalidEvidenceName(String);

macro_rules! evidence_name {
    ($name:ident, $validate:expr) => {
        #[cfg_attr(feature = "typescript", derive(specta::Type))]
        #[derive(
            Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema,
        )]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(String);
        impl $name {
            pub fn new(value: impl Into<String>) -> Result<Self, InvalidEvidenceName> {
                let value = value.into();
                if value.is_empty() || !($validate)(&value) {
                    return Err(InvalidEvidenceName(value));
                }
                Ok(Self(value))
            }
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
        impl TryFrom<String> for $name {
            type Error = InvalidEvidenceName;
            fn try_from(value: String) -> Result<Self, Self::Error> {
                Self::new(value)
            }
        }
        impl From<$name> for String {
            fn from(value: $name) -> Self {
                value.0
            }
        }
    };
}
evidence_name!(EvidenceKindName, |_: &str| true);

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(try_from = "Vec<EvidenceKindName>", into = "Vec<EvidenceKindName>")]
#[schemars(extend("minItems" = 1, "uniqueItems" = true))]
pub struct ContainingKinds(Vec<EvidenceKindName>);

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum InvalidContainingKinds {
    #[error("within must contain at least one kind")]
    Empty,
    #[error("within repeats kind {}", .0.as_str())]
    Repeated(EvidenceKindName),
}

impl ContainingKinds {
    pub fn new(kinds: Vec<EvidenceKindName>) -> Result<Self, InvalidContainingKinds> {
        if kinds.is_empty() {
            return Err(InvalidContainingKinds::Empty);
        }
        let mut seen = std::collections::BTreeSet::new();
        for kind in &kinds {
            if !seen.insert(kind) {
                return Err(InvalidContainingKinds::Repeated(kind.clone()));
            }
        }
        Ok(Self(kinds))
    }

    pub fn as_slice(&self) -> &[EvidenceKindName] {
        &self.0
    }
}

impl TryFrom<Vec<EvidenceKindName>> for ContainingKinds {
    type Error = InvalidContainingKinds;
    fn try_from(kinds: Vec<EvidenceKindName>) -> Result<Self, Self::Error> {
        Self::new(kinds)
    }
}

impl From<ContainingKinds> for Vec<EvidenceKindName> {
    fn from(kinds: ContainingKinds) -> Self {
        kinds.0
    }
}
evidence_name!(EvidenceRuleId, |_: &str| true);
impl std::borrow::Borrow<str> for EvidenceRuleId {
    fn borrow(&self) -> &str {
        self.as_str()
    }
}
evidence_name!(FieldName, |value: &str| !["text", "where", "standard"]
    .contains(&value)
    && value.split('_').all(
        |word| !word.is_empty() && word.bytes().all(|b| b.is_ascii_lowercase())
    ));

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct EvidenceSettings {
    pub ast_grep: PathBuf,
    pub kinds: BTreeMap<EvidenceKindName, EvidenceKindDefinition>,
    #[serde(
        default,
        skip_serializing_if = "crate::HtmlEvidenceSettings::is_default"
    )]
    pub html: crate::HtmlEvidenceSettings,
    #[serde(
        default,
        skip_serializing_if = "crate::MarkdownEvidenceSettings::is_default"
    )]
    pub markdown: crate::MarkdownEvidenceSettings,
}
impl EvidenceSettings {
    pub fn document_settings(&self) -> crate::DocumentEvidenceSettings {
        crate::DocumentEvidenceSettings {
            html: self.html.clone(),
            markdown: self.markdown.clone(),
        }
    }
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(
    try_from = "super::kind_matcher_decoding::EvidenceKindWire",
    into = "super::kind_matcher_decoding::EvidenceKindWire"
)]
#[schemars(with = "super::kind_matcher_decoding::EvidenceKindWire")]
pub struct EvidenceKindDefinition {
    pub matcher: KindMatcher,
    pub fields: BTreeMap<FieldName, FieldSource>,
    pub max_chars: Option<NonZeroU32>,
    pub select: Option<SelectionWire>,
    pub within: Option<ContainingKinds>,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KindMatcher {
    Named(EvidenceRuleId),
    Inline {
        text: String,
    },
    HtmlUnits(crate::HtmlUnitSelection),
    // A kind's Markdown selection is unit-mode only; declare that boundary, not call_site.
    MarkdownUnits(
        #[cfg_attr(feature = "typescript", specta(type = crate::MarkdownUnitsKindWire))]
        crate::MarkdownUnitSelection,
    ),
}

impl KindMatcher {
    pub fn ast_rule_id(&self, kind: &EvidenceKindName) -> Option<EvidenceRuleId> {
        match self {
            Self::Named(rule) => Some(rule.clone()),
            Self::Inline { .. } => Some(EvidenceRuleId(kind.0.clone())),
            Self::HtmlUnits(_) | Self::MarkdownUnits(_) => None,
        }
    }
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(try_from = "u8", into = "u8")]
#[schemars(extend("minimum" = 1, "maximum" = 5))]
pub struct NeighbourCount(u8);

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("neighbour count must be between 1 and 5")]
pub struct InvalidNeighbourCount;

impl NeighbourCount {
    pub fn new(value: u8) -> Result<Self, InvalidNeighbourCount> {
        if (1..=5).contains(&value) {
            Ok(Self(value))
        } else {
            Err(InvalidNeighbourCount)
        }
    }
    pub const fn get(self) -> usize {
        self.0 as usize
    }
}
impl Default for NeighbourCount {
    fn default() -> Self {
        Self(1)
    }
}
impl TryFrom<u8> for NeighbourCount {
    type Error = InvalidNeighbourCount;
    fn try_from(value: u8) -> Result<Self, Self::Error> {
        Self::new(value)
    }
}
impl From<NeighbourCount> for u8 {
    fn from(value: NeighbourCount) -> Self {
        value.0
    }
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, JsonSchema)]
#[serde(tag = "from", rename_all = "snake_case", deny_unknown_fields)]
pub enum FieldSource {
    FirstLine {},
    HtmlText {},
    HtmlAttribute {
        name: crate::HtmlAttributeName,
    },
    Section {
        text: SectionText,
    },
    SectionPrefix {
        kind: EvidenceKindName,
    },
    Capture {
        regex: String,
    },
    Captures {
        regex: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schemars(
            with = "String",
            regex(pattern = "^[a-z]+(_[a-z]+)*$"),
            length(min = 1)
        )]
        #[cfg_attr(feature = "typescript", specta(type = FieldName, optional))]
        of: Option<FieldName>,
    },
    Inside {
        #[serde(flatten)]
        of: MatchSource,
    },
    #[serde(rename = "inside")]
    ScopedInside {
        kind: EvidenceKindName,
        scope: crate::SectionScope,
    },
    Enclosing {
        #[serde(flatten)]
        of: MatchSource,
        #[serde(default, skip_serializing_if = "ContextText::is_first_line")]
        text: ContextText,
    },
    SameFile {
        #[serde(flatten)]
        of: MatchSource,
        #[serde(default, skip_serializing_if = "ContextText::is_first_line")]
        text: ContextText,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schemars(with = "FieldName")]
        #[cfg_attr(feature = "typescript", specta(type = FieldName, optional))]
        containing: Option<FieldName>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schemars(with = "SiblingAttachment")]
        #[cfg_attr(feature = "typescript", specta(type = SiblingAttachment, optional))]
        attach: Option<SiblingAttachment>,
    },
    Next {
        rule: EvidenceRuleId,
        #[serde(default)]
        count: NeighbourCount,
    },
    Previous {
        rule: EvidenceRuleId,
        #[serde(default)]
        count: NeighbourCount,
    },
    Yaml {
        key: String,
    },
    Remainder {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        exclude: Option<MatchSource>,
    },
    Document {
        path: crate::DocumentCandidates,
        rule: EvidenceRuleId,
        #[serde(default, skip_serializing_if = "DocumentText::is_raw")]
        #[cfg_attr(feature = "typescript", specta(optional))]
        text: DocumentText,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schemars(with = "FieldName")]
        #[cfg_attr(feature = "typescript", specta(type = FieldName, optional))]
        containing: Option<FieldName>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schemars(with = "SiblingAttachment")]
        #[cfg_attr(feature = "typescript", specta(type = SiblingAttachment, optional))]
        attach: Option<SiblingAttachment>,
    },
    Target {
        regex: String,
        resolve: EvidenceTargetResolution,
        #[serde(default = "default_opening_chars")]
        opening_chars: usize,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        as_kind: Option<EvidenceKindName>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        exclude: Option<TargetExclude>,
    },
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SiblingAttachment {
    pub until: EvidenceRuleId,
    pub max_siblings: NonZeroU32,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TargetExclude {
    pub rule: EvidenceRuleId,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ContextText {
    #[default]
    FirstLine,
    Full,
    Heading,
}
impl ContextText {
    fn is_first_line(&self) -> bool {
        *self == Self::FirstLine
    }
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum SectionText {
    Full,
    Own,
    EnclosingOwn,
    Heading,
}
pub(super) fn default_opening_chars() -> usize {
    3000
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum EvidenceTargetResolution {
    Path,
    Skill,
    PathOrSkill,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FieldShape {
    Text,
    Texts,
    Targets,
}
impl FieldSource {
    pub const fn shape(&self) -> FieldShape {
        match self {
            Self::FirstLine {}
            | Self::HtmlText {}
            | Self::HtmlAttribute { .. }
            | Self::Section { .. }
            | Self::SectionPrefix { .. }
            | Self::Capture { .. }
            | Self::Yaml { .. }
            | Self::Remainder { .. } => FieldShape::Text,
            Self::Captures { .. }
            | Self::Document { .. }
            | Self::Inside { .. }
            | Self::ScopedInside { .. }
            | Self::Enclosing { .. }
            | Self::SameFile { .. }
            | Self::Next { .. }
            | Self::Previous { .. } => FieldShape::Texts,
            Self::Target { .. } => FieldShape::Targets,
        }
    }
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "state", rename_all = "snake_case", deny_unknown_fields)]
pub enum FieldValue {
    Text {
        value: String,
        spans: Vec<SourceSpan>,
    },
    Texts {
        #[serde(default, skip_serializing_if = "is_false")]
        #[cfg_attr(feature = "typescript", specta(optional))]
        cut: bool,
        values: Vec<String>,
        spans: Vec<SourceSpan>,
    },
    Document {
        #[serde(default, skip_serializing_if = "is_false")]
        #[cfg_attr(feature = "typescript", specta(optional))]
        cut: bool,
        path: PathBuf,
        values: Vec<String>,
        spans: Vec<SourceSpan>,
    },
    MissingDocument {
        candidates: Vec<PathBuf>,
    },
    Targets {
        values: Vec<LoadTarget>,
    },
    Absent,
    Unavailable {
        reason: FieldUnavailable,
    },
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum FieldUnavailable {
    SelectionPending,
    SelectionUnavailable,
    EmptyTarget,
    OutsideRoot,
    FrontmatterMalformed,
    NotAString,
    Unreadable,
    TargetKindMissing,
    ContainingFieldUnavailable,
    CaptureSourceUnavailable,
    AttachmentUnavailable,
}
fn is_false(value: &bool) -> bool {
    !value
}
impl FieldValue {
    pub fn is_cut(&self) -> bool {
        match self {
            Self::Texts { cut, .. } | Self::Document { cut, .. } => *cut,
            Self::Targets { values } => values.iter().any(|target| {
                target
                    .fields
                    .as_ref()
                    .is_some_and(|fields| fields.values().any(Self::is_cut))
            }),
            _ => false,
        }
    }

    pub(crate) fn selection_deferral(&self) -> Option<SelectionDeferral> {
        match self {
            Self::Unavailable {
                reason: FieldUnavailable::SelectionPending,
            } => Some(SelectionDeferral::Pending),
            Self::Unavailable {
                reason: FieldUnavailable::SelectionUnavailable,
            } => Some(SelectionDeferral::Unavailable),
            _ => None,
        }
    }

    pub fn is_selection_unavailable(&self) -> bool {
        self.selection_deferral() == Some(SelectionDeferral::Unavailable)
    }

    pub fn is_selection_pending(&self) -> bool {
        matches!(
            self,
            Self::Unavailable {
                reason: FieldUnavailable::SelectionPending
            }
        )
    }
    pub fn spans(&self) -> &[SourceSpan] {
        match self {
            Self::Text { spans, .. } | Self::Texts { spans, .. } | Self::Document { spans, .. } => {
                spans
            }
            Self::Targets { .. }
            | Self::Absent
            | Self::Unavailable { .. }
            | Self::MissingDocument { .. } => &[],
        }
    }
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "status", rename_all = "snake_case", deny_unknown_fields)]
pub enum TargetAnchor {
    Found {
        fragment: String,
    },
    Missing {
        fragment: String,
    },
    Unsupported {
        fragment: String,
        reason: TargetAnchorUnsupportedReason,
    },
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum TargetAnchorUnsupportedReason {
    HeadingSchemeNotConfigured,
    UnsupportedDocument,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct LoadTarget {
    pub name: String,
    pub path: PathBuf,
    pub exists: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor: Option<TargetAnchor>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub candidates: Vec<PathBuf>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opening: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fields: Option<BTreeMap<FieldName, FieldValue>>,
    pub opening_cut: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opening_last_line: Option<usize>,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct PieceLocation {
    pub file: PathBuf,
    pub first_line: usize,
    pub last_line: usize,
    pub span: SourceSpan,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct EvidencePiece {
    pub kind: EvidenceKindName,
    #[serde(rename = "where")]
    pub location: PieceLocation,
    pub text: String,
    pub fields: BTreeMap<FieldName, FieldValue>,
    pub model_view: ModelView,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum ModelFieldValue {
    Text(String),
    List(Vec<ModelFieldValue>),
    Object(BTreeMap<String, ModelFieldValue>),
    Boolean(bool),
    Absent,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ModelView {
    SelectionPending,
    SelectionUnavailable,
    Bounded {
        fields: BTreeMap<FieldName, ModelFieldValue>,
        cut: Vec<FieldName>,
    },
    TooLarge {
        chars: usize,
        limit: usize,
    },
}

pub fn match_within(inner: &MatchRange, outer: &MatchRange) -> bool {
    outer.start <= inner.start && inner.end <= outer.end
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SelectionWire {
    pub question: serde_json::Value,
    pub yes_at_or_above: f64,
    pub no_at_or_below: f64,
    #[serde(default)]
    pub shared: Vec<FieldName>,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(untagged, deny_unknown_fields)]
pub enum MatchSource {
    Rule { rule: EvidenceRuleId },
    Kind { kind: EvidenceKindName },
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct CandidateId {
    pub kind: EvidenceKindName,
    pub file: PathBuf,
    pub span: SourceSpan,
}
impl CandidateId {
    fn identity(&self) -> (&EvidenceKindName, &PathBuf, usize, usize) {
        (
            &self.kind,
            &self.file,
            self.span.byte_start,
            self.span.byte_end,
        )
    }
}
impl PartialEq for CandidateId {
    fn eq(&self, other: &Self) -> bool {
        self.identity() == other.identity()
    }
}
impl Eq for CandidateId {}
impl PartialOrd for CandidateId {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for CandidateId {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.identity().cmp(&other.identity())
    }
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema)]
#[serde(try_from = "String", into = "String")]
pub struct CandidateKey(String);
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("invalid candidate key: expected c followed by a canonical positive integer")]
pub struct InvalidCandidateKey;
impl TryFrom<String> for CandidateKey {
    type Error = InvalidCandidateKey;
    fn try_from(value: String) -> Result<Self, Self::Error> {
        Self::new(value)
    }
}
impl From<CandidateKey> for String {
    fn from(value: CandidateKey) -> Self {
        value.0
    }
}
impl CandidateKey {
    pub fn new(value: impl Into<String>) -> Result<Self, InvalidCandidateKey> {
        let value = value.into();
        let digits = value.strip_prefix('c').ok_or(InvalidCandidateKey)?;
        if digits.is_empty()
            || digits.starts_with('0')
            || !digits.bytes().all(|digit| digit.is_ascii_digit())
        {
            return Err(InvalidCandidateKey);
        }
        Ok(Self(value))
    }
    pub fn at(position: usize) -> Self {
        Self(format!("c{}", position.saturating_add(1)))
    }
    pub fn as_str(&self) -> &str {
        &self.0
    }
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct SelectionCandidate {
    pub id: CandidateId,
    pub key: CandidateKey,
    pub location: PieceLocation,
    pub first_line: String,
    pub fields: BTreeMap<FieldName, FieldValue>,
    pub selection_view: ModelView,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct SharedView {
    pub file: PathBuf,
    pub kind: EvidenceKindName,
    pub fields: BTreeMap<FieldName, FieldValue>,
    pub view: ModelView,
}
/// Unavailable selection dominates pending selection when both block the same field.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum SelectionDeferral {
    Pending,
    Unavailable,
}
impl SelectionDeferral {
    pub(crate) const fn field_unavailable(self) -> FieldUnavailable {
        match self {
            Self::Pending => FieldUnavailable::SelectionPending,
            Self::Unavailable => FieldUnavailable::SelectionUnavailable,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct ChosenCandidates(pub std::collections::BTreeSet<CandidateId>);
#[derive(Debug, Clone)]
pub struct DeferredEvidenceKind {
    pub kind: EvidenceKindName,
    pub file: PathBuf,
}
#[derive(Debug, Clone)]
pub enum BuildStep {
    NeedsSelection {
        kind: EvidenceKindName,
        candidates: Vec<SelectionCandidate>,
        shared: Vec<SharedView>,
    },
    Done(crate::EvidenceCatalog),
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
pub struct KindCount {
    pub matches: usize,
    pub pieces: usize,
    pub picked: usize,
    pub limited: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub selection: Option<SelectionCount>,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
pub struct SelectionCount {
    pub candidates: usize,
    pub asked: usize,
    pub selected: usize,
    pub not_selected: usize,
    pub uncertain: usize,
    pub incomplete: usize,
    pub unavailable: usize,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct FileCount {
    pub file: PathBuf,
    pub kinds: BTreeMap<EvidenceKindName, KindCount>,
}

#[cfg(test)]
#[path = "evidence_kind_contracts_test.rs"]
mod tests;
