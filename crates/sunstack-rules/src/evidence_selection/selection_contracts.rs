use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum SelectedReason {
    FullScope,
    TargetChanged,
    ContextChanged,
    RuleChanged,
    NewRule,
    ApplicabilityChanged,
    BaselineUnavailable,
    BeforeAnalysisUnknown,
}

/// A selection always explains itself with unique reasons in the contract's order.
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(try_from = "Vec<SelectedReason>", into = "Vec<SelectedReason>")]
#[schemars(with = "Vec<SelectedReason>")]
pub struct SelectedReasons(Box<[SelectedReason]>);
impl SelectedReasons {
    pub fn full_scope() -> Self {
        Self(vec![SelectedReason::FullScope].into_boxed_slice())
    }
    pub fn as_slice(&self) -> &[SelectedReason] {
        &self.0
    }
}
impl TryFrom<Vec<SelectedReason>> for SelectedReasons {
    type Error = SelectionReasonError;
    fn try_from(reasons: Vec<SelectedReason>) -> Result<Self, Self::Error> {
        if reasons.is_empty() {
            return Err(SelectionReasonError::Empty);
        }
        if reasons.windows(2).any(|pair| pair[0] >= pair[1]) {
            return Err(SelectionReasonError::InvalidOrder);
        }
        Ok(Self(reasons.into_boxed_slice()))
    }
}
impl From<SelectedReasons> for Vec<SelectedReason> {
    fn from(reasons: SelectedReasons) -> Self {
        reasons.0.into_vec()
    }
}
#[derive(Debug, thiserror::Error)]
pub enum SelectionReasonError {
    #[error("a selected occurrence requires a reason")]
    Empty,
    #[error("selection reasons must be unique and canonically ordered")]
    InvalidOrder,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum OutsideChangeReason {
    NoDeclaredChange,
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum OccurrenceSelection {
    Selected { selected_by: SelectedReasons },
    ComparisonPending {},
}
impl OccurrenceSelection {
    pub fn full_scope() -> Self {
        Self::Selected {
            selected_by: SelectedReasons::full_scope(),
        }
    }
    pub fn selected_reasons(&self) -> Option<&SelectedReasons> {
        match self {
            Self::Selected { selected_by } => Some(selected_by),
            Self::ComparisonPending {} => None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct AdmittedSelection {
    pub kind: sunstack_evidence::EvidenceKindName,
    pub question: sunstack_decisions::JudgmentQuestion,
    pub yes_at_or_above: f64,
    pub no_at_or_below: f64,
    pub shared: Vec<sunstack_evidence::FieldName>,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum RequestLimit {
    RequestMaxChars,
    QuestionsPerRequest,
    RequestBytes,
    InputTokens,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, thiserror::Error)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SelectionIncompleteReason {
    #[error("a referenced selection evidence field is unavailable")]
    EvidenceUnavailable { field: sunstack_evidence::FieldName },
    #[error("selection evidence exceeds its configured size limit")]
    EvidenceTooLarge,
    #[error("selection request exceeds a configured limit")]
    RequestTooLarge { limit: RequestLimit },
    #[error("selection request is invalid")]
    InvalidRequest,
    #[error("selection request admission was refused")]
    AdmissionRefused {
        diagnostics: sunstack_decisions::DiagnosticList,
    },
    #[error("selection provider request failed")]
    ProviderFailure {
        failure_class: sunstack_decisions::ProviderFailureClass,
        #[serde(skip_serializing_if = "Option::is_none")]
        http_status: Option<u16>,
    },
    #[error("selection answer is invalid")]
    InvalidResponse,
    #[error("selection model request allowance is exhausted")]
    RequestLimitReached,
    #[error("selection was cancelled")]
    Cancelled,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SelectionOutcome {
    Unavailable {
        reason: crate::WorkUnavailableReason,
    },
    Deferred,
    Prepared {
        request_id: usize,
    },
    Selected {
        yes: f64,
    },
    NotSelected {
        yes: f64,
    },
    Uncertain {
        yes: f64,
    },
    Incomplete {
        reason: SelectionIncompleteReason,
    },
}
#[derive(Debug, Clone)]
pub struct SelectionInput {
    pub selection: AdmittedSelection,
    pub candidates: Vec<sunstack_evidence::SelectionCandidate>,
    pub shared: Vec<sunstack_evidence::SharedView>,
    pub files: std::collections::BTreeSet<std::path::PathBuf>,
}

#[cfg(test)]
#[path = "selection_contracts_test.rs"]
mod tests;
