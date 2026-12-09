use super::evidence_kind_contracts::*;
use crate::DocumentText;
use serde::Deserialize;

// Decode the closed field envelope before resolving its exclusive rule/kind source.
// Serde's deny_unknown_fields cannot recognize a flattened untagged enum here.
#[derive(Deserialize)]
#[serde(tag = "from", rename_all = "snake_case", deny_unknown_fields)]
enum FieldSourceWire {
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
        #[serde(default, deserialize_with = "present_match_source")]
        of: Option<FieldName>,
    },
    Inside {
        #[serde(default, deserialize_with = "present_match_source")]
        scope: Option<crate::SectionScope>,
        #[serde(default, deserialize_with = "present_match_source")]
        rule: Option<EvidenceRuleId>,
        #[serde(default, deserialize_with = "present_match_source")]
        kind: Option<EvidenceKindName>,
    },
    Enclosing {
        #[serde(default, deserialize_with = "present_match_source")]
        rule: Option<EvidenceRuleId>,
        #[serde(default, deserialize_with = "present_match_source")]
        kind: Option<EvidenceKindName>,
        #[serde(default)]
        text: ContextText,
    },
    SameFile {
        #[serde(default, deserialize_with = "present_match_source")]
        rule: Option<EvidenceRuleId>,
        #[serde(default, deserialize_with = "present_match_source")]
        kind: Option<EvidenceKindName>,
        #[serde(default)]
        text: ContextText,
        #[serde(default, deserialize_with = "present_match_source")]
        containing: Option<FieldName>,
        #[serde(default, deserialize_with = "present_match_source")]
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
        exclude: Option<MatchSource>,
    },
    Document {
        path: crate::DocumentCandidates,
        rule: EvidenceRuleId,
        #[serde(default)]
        text: DocumentText,
        #[serde(default, deserialize_with = "present_match_source")]
        containing: Option<FieldName>,
        #[serde(default, deserialize_with = "present_match_source")]
        attach: Option<SiblingAttachment>,
    },
    Target {
        regex: String,
        resolve: EvidenceTargetResolution,
        #[serde(default = "default_opening_chars")]
        opening_chars: usize,
        as_kind: Option<EvidenceKindName>,
        #[serde(default, deserialize_with = "target_exclusion")]
        exclude: Option<TargetExclude>,
    },
}
fn target_exclusion<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<TargetExclude>, D::Error> {
    Option::<TargetExclude>::deserialize(deserializer)
        .map_err(|error| serde::de::Error::custom(format!("target exclude: {error}")))
}
// Missing source keys use the field default; a present key must decode as T,
// so an explicit null cannot disappear into Option's missing-key state.
fn present_match_source<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}
impl<'de> Deserialize<'de> for FieldSource {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let source = |rule, kind| match (rule, kind) {
            (Some(rule), None) => Ok(MatchSource::Rule { rule }),
            (None, Some(kind)) => Ok(MatchSource::Kind { kind }),
            _ => Err(serde::de::Error::custom(
                "field source needs exactly one of rule or kind",
            )),
        };
        Ok(match FieldSourceWire::deserialize(deserializer)? {
            FieldSourceWire::FirstLine {} => Self::FirstLine {},
            FieldSourceWire::HtmlText {} => Self::HtmlText {},
            FieldSourceWire::HtmlAttribute { name } => Self::HtmlAttribute { name },
            FieldSourceWire::Section { text } => Self::Section { text },
            FieldSourceWire::SectionPrefix { kind } => Self::SectionPrefix { kind },
            FieldSourceWire::Capture { regex } => Self::Capture { regex },
            FieldSourceWire::Captures { regex, of } => Self::Captures { regex, of },
            FieldSourceWire::Inside { rule, kind, scope } => match scope {
                Some(scope) => match (rule, kind) {
                    (None, Some(kind)) => Self::ScopedInside { kind, scope },
                    _ => {
                        return Err(serde::de::Error::custom(
                            "scoped inside requires kind and does not accept rule",
                        ));
                    }
                },
                None => Self::Inside {
                    of: source(rule, kind)?,
                },
            },
            FieldSourceWire::Enclosing { rule, kind, text } => Self::Enclosing {
                of: source(rule, kind)?,
                text,
            },
            FieldSourceWire::SameFile {
                rule,
                kind,
                text,
                containing,
                attach,
            } => Self::SameFile {
                of: source(rule, kind)?,
                text,
                containing,
                attach,
            },
            FieldSourceWire::Next { rule, count } => Self::Next { rule, count },
            FieldSourceWire::Previous { rule, count } => Self::Previous { rule, count },
            FieldSourceWire::Yaml { key } => Self::Yaml { key },
            FieldSourceWire::Remainder { exclude } => Self::Remainder { exclude },
            FieldSourceWire::Document {
                path,
                rule,
                text,
                containing,
                attach,
            } => Self::Document {
                path,
                rule,
                text,
                containing,
                attach,
            },
            FieldSourceWire::Target {
                regex,
                resolve,
                opening_chars,
                as_kind,
                exclude,
            } => Self::Target {
                regex,
                resolve,
                opening_chars,
                as_kind,
                exclude,
            },
        })
    }
}
