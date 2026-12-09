use crate::Severity;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use sunstack_decisions::{ChoiceLabel, QuestionName};
use sunstack_evidence::{EvidenceRuleId, FieldName};

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema)]
#[serde(try_from = "String", into = "String")]
pub struct StepName(String);
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("step name is empty or reserved")]
pub struct InvalidStepName;
impl StepName {
    pub fn new(value: impl Into<String>) -> Result<Self, InvalidStepName> {
        let value = value.into();
        if value.is_empty()
            || ["pass", "not_applicable", "uncertain", "unsure"].contains(&value.as_str())
        {
            Err(InvalidStepName)
        } else {
            Ok(Self(value))
        }
    }
    pub fn as_str(&self) -> &str {
        &self.0
    }
}
impl TryFrom<String> for StepName {
    type Error = InvalidStepName;
    fn try_from(value: String) -> Result<Self, Self::Error> {
        Self::new(value)
    }
}
impl From<StepName> for String {
    fn from(value: StepName) -> Self {
        value.0
    }
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum RouteWire {
    Named(String),
    Finding(FindingRoute),
    Label(LabelRoute),
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LabelRoute {
    pub label: ChoiceLabel,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FindingRoute {
    pub finding: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub severity: Option<Severity>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<FieldName>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locate: Option<Locator>,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Locator {
    pub name: QuestionName,
    pub task: String,
    pub min_probability: f64,
}
#[derive(Debug, Clone)]
pub enum DecisionRoute {
    Step(StepName),
    Pass,
    NotApplicable,
    Uncertain,
    Finding(FindingRoute),
    Label(ChoiceLabel),
}
impl TryFrom<RouteWire> for DecisionRoute {
    type Error = InvalidStepName;
    fn try_from(route: RouteWire) -> Result<Self, Self::Error> {
        Ok(match route {
            RouteWire::Finding(finding) => Self::Finding(finding),
            RouteWire::Label(route) => Self::Label(route.label),
            RouteWire::Named(name) => match name.as_str() {
                "pass" => Self::Pass,
                "not_applicable" => Self::NotApplicable,
                "uncertain" | "unsure" => Self::Uncertain,
                _ => Self::Step(StepName::new(name)?),
            },
        })
    }
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "tool", rename_all = "snake_case", deny_unknown_fields)]
pub enum DecisionMechanicalTool {
    AstGrep {
        rule: EvidenceRuleId,
    },
    Regex {
        field: FieldName,
        pattern: String,
    },
    Contains {
        field: FieldName,
        text: String,
    },
    MaxChars {
        field: FieldName,
        max: usize,
    },
    FileExists {
        field: FieldName,
    },
    AnchorExists {
        field: FieldName,
    },
    ContainsField {
        field: FieldName,
        needle: FieldName,
    },
    ExactContainsField {
        field: FieldName,
        needle: FieldName,
    },
    Complete {
        field: FieldName,
    },
    WordCount {
        field: MeasureFields,
        bound: CountBound,
    },
    PieceCount {
        field: MeasureFields,
        bound: CountBound,
    },
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum MeasureFields {
    One(FieldName),
    Many(#[schemars(length(min = 1))] Vec<FieldName>),
}

impl MeasureFields {
    pub fn as_slice(&self) -> &[FieldName] {
        match self {
            Self::One(field) => std::slice::from_ref(field),
            Self::Many(fields) => fields,
        }
    }
}

#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(untagged, deny_unknown_fields)]
pub enum CountBound {
    AtLeast { at_least: usize },
    AtMost { at_most: usize },
    GreaterThan { greater_than: usize },
}

impl CountBound {
    pub fn matches(&self, count: usize) -> bool {
        match self {
            Self::AtLeast { at_least } => count >= *at_least,
            Self::AtMost { at_most } => count <= *at_most,
            Self::GreaterThan { greater_than } => count > *greater_than,
        }
    }
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DecisionGraphWire {
    pub start: StepName,
    pub steps: BTreeMap<StepName, DecisionStepWire>,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum DecisionStepWire {
    Mechanical(MechanicalStepWire),
    AskBinary(AskBinaryWire),
    AskChoice(AskChoiceWire),
    Combine(CombineStepWire),
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MechanicalStepWire {
    pub mechanical_check: DecisionMechanicalTool,
    pub yes: RouteWire,
    pub no: RouteWire,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AskBinaryWire {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uncertain: Option<RouteWire>,
    pub ask: QuestionName,
    pub yes_at_or_above: f64,
    pub no_at_or_below: f64,
    pub yes: RouteWire,
    pub no: RouteWire,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AskChoiceWire {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uncertain: Option<RouteWire>,
    pub ask: QuestionName,
    #[schemars(extend("exclusiveMinimum" = 0.0, "maximum" = 1.0))]
    pub min_probability: f64,
    pub routes: BTreeMap<ChoiceLabel, RouteWire>,
}
#[cfg_attr(feature = "typescript", derive(specta::Type))]
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CombineStepWire {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uncertain: Option<RouteWire>,
    pub combine: BTreeMap<QuestionName, f64>,
    pub yes_at_or_above: f64,
    pub no_at_or_below: f64,
    pub yes: RouteWire,
    pub no: RouteWire,
}

#[derive(Debug, Clone, Copy)]
pub enum MeasuredTextFormat {
    Html,
    Markdown,
    PlainText,
}

#[derive(Debug, Clone, Default)]
pub struct FieldMeasurementSettings {
    pub html_settings: sunstack_evidence::HtmlEvidenceSettings,
    pub field_formats: BTreeMap<FieldName, MeasuredTextFormat>,
}

#[derive(Debug, Clone)]
pub struct DecisionGraph {
    pub measurements: FieldMeasurementSettings,
    pub start: StepName,
    pub steps: BTreeMap<StepName, DecisionStep>,
}
#[derive(Debug, Clone)]
pub struct BinaryRoutes {
    pub uncertain: DecisionRoute,
    pub yes_at_or_above: f64,
    pub no_at_or_below: f64,
    pub yes: DecisionRoute,
    pub no: DecisionRoute,
}
#[derive(Debug, Clone)]
pub enum DecisionStep {
    Mechanical {
        tool: DecisionMechanicalTool,
        yes: DecisionRoute,
        no: DecisionRoute,
    },
    AskNoul {
        question: QuestionName,
        routes: BinaryRoutes,
    },
    AskScore {
        question: QuestionName,
        levels: usize,
        routes: BinaryRoutes,
    },
    AskChoice {
        uncertain: DecisionRoute,
        question: QuestionName,
        min_probability: f64,
        routes: BTreeMap<ChoiceLabel, DecisionRoute>,
    },
    Combine {
        weights: BTreeMap<QuestionName, f64>,
        routes: BinaryRoutes,
    },
}
impl DecisionStep {
    pub fn routes(&self) -> Vec<&DecisionRoute> {
        match self {
            Self::Mechanical { yes, no, .. } => vec![yes, no],
            Self::AskNoul { routes, .. }
            | Self::AskScore { routes, .. }
            | Self::Combine { routes, .. } => vec![&routes.yes, &routes.no, &routes.uncertain],
            Self::AskChoice {
                routes, uncertain, ..
            } => routes.values().chain(std::iter::once(uncertain)).collect(),
        }
    }
}
