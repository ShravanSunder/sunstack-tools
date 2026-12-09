#![allow(clippy::unwrap_used, clippy::panic)]
use super::*;
use hegel::{TestCase, generators as gs};
use serde_json::json;

/// Widen arithmetic rather than reusing the admission implementation's checked addition.
fn assert_assessment(
    body: &[u8],
    questions: usize,
    settings: &RequestBudgetSettings,
    accounting: TokenAccounting,
) -> &'static str {
    let identity = BackendIdentity::new();
    let outcome = assess_request_budget(
        EncodedBackendRequest::new(identity.clone(), body.to_vec(), questions),
        settings,
        accounting.clone(),
    );
    let invalid = settings.max_input_tokens == 0
        || settings.max_request_bytes == 0
        || settings.max_questions == 0
        || settings.max_requests == 0;
    let (tokens, ceiling, basis) = match accounting.clone() {
        TokenAccounting::Exact {
            input_tokens,
            provider_ceiling,
        } => (
            input_tokens,
            provider_ceiling,
            Some(AccountingBasis::Exact { provider_ceiling }),
        ),
        TokenAccounting::Estimated {
            input_tokens,
            provider_ceiling,
        } if settings.accounting_policy == AccountingPolicy::AllowEstimated => (
            input_tokens,
            provider_ceiling,
            Some(AccountingBasis::Estimated { provider_ceiling }),
        ),
        _ => (0, ProviderContextCeiling::NotDeclared, None),
    };
    let cap = match ceiling {
        ProviderContextCeiling::CallerDeclared { tokens } => {
            settings.max_input_tokens.min(tokens.get())
        }
        ProviderContextCeiling::NotDeclared => settings.max_input_tokens,
    };
    let total = u128::from(tokens) + u128::from(settings.safety_margin_tokens);
    let limit = |dimension: AdmissionDimension, observed: usize, cap: usize| {
        AdmissionDiagnosticDetail::Limit {
            dimension,
            measurement: AdmissionMeasurement::Exact {
                observed: observed as u64,
            },
            cap: cap as u64,
        }
    };
    let expected = if invalid {
        Some((DecisionDiagnosticCode::InvalidConfiguration, None))
    } else if body.len() > settings.max_request_bytes {
        Some((
            DecisionDiagnosticCode::ContextBudgetExceeded,
            Some(limit(
                AdmissionDimension::RequestBytes,
                body.len(),
                settings.max_request_bytes,
            )),
        ))
    } else if questions > settings.max_questions {
        Some((
            DecisionDiagnosticCode::ContextBudgetExceeded,
            Some(limit(
                AdmissionDimension::QuestionCount,
                questions,
                settings.max_questions,
            )),
        ))
    } else if basis.is_none() {
        Some((
            DecisionDiagnosticCode::BudgetUnverifiable,
            Some(AdmissionDiagnosticDetail::Accounting {
                accounting: accounting.clone(),
                policy: settings.accounting_policy.clone(),
                cap: settings.max_input_tokens,
            }),
        ))
    } else if total > u128::from(cap) {
        let basis = basis.clone().unwrap();
        let measurement = if total > u128::from(u64::MAX) {
            AdmissionMeasurement::Overflow {
                input_tokens: tokens,
                safety_margin_tokens: settings.safety_margin_tokens,
                accounting: basis,
            }
        } else {
            match basis {
                AccountingBasis::Exact { .. } => AdmissionMeasurement::Exact {
                    observed: total as u64,
                },
                AccountingBasis::Estimated { .. } => AdmissionMeasurement::Estimated {
                    observed: total as u64,
                },
            }
        };
        Some((
            DecisionDiagnosticCode::ContextBudgetExceeded,
            Some(AdmissionDiagnosticDetail::Limit {
                dimension: AdmissionDimension::InputTokens,
                measurement,
                cap,
            }),
        ))
    } else {
        None
    };
    let unverifiable = matches!(&outcome, RequestBudgetAssessment::Unverifiable { .. });
    match (expected, outcome) {
        (None, RequestBudgetAssessment::WithinConfiguredBudget { admitted_request }) => {
            assert_eq!(admitted_request.body(), body);
            assert!(admitted_request.belongs_to(&identity));
            assert!(!admitted_request.belongs_to(&BackendIdentity::new()));
            assert_eq!(
                admitted_request.counts(),
                &RequestBudgetCounts {
                    input_tokens: total as u64,
                    request_bytes: body.len(),
                    questions,
                    basis: basis.unwrap()
                }
            );
            "admitted"
        }
        (
            Some((code, detail)),
            RequestBudgetAssessment::Exceeded { diagnostics }
            | RequestBudgetAssessment::Unverifiable { diagnostics },
        ) => {
            let expected_unverifiable = matches!(
                code,
                DecisionDiagnosticCode::InvalidConfiguration
                    | DecisionDiagnosticCode::BudgetUnverifiable
            );
            assert_eq!(unverifiable, expected_unverifiable);
            // Code and full payload pin the meaning, including exact versus estimated counts.
            assert_eq!(diagnostics.items.len(), 1);
            assert_eq!(diagnostics.items[0].code, code);
            assert_eq!(diagnostics.items[0].admission.as_deref(), detail.as_ref());
            if expected_unverifiable {
                "unverifiable"
            } else {
                "exceeded"
            }
        }
        _ => panic!("assessment disagrees with widened arithmetic model"),
    }
}

#[test]
fn request_budget_agrees_with_full_width_model() {
    let mut reached = [0u64; 3];
    hegel::Hegel::new(|tc: TestCase| {
        // Arrange unrestricted numeric knobs and arbitrary bytes; only allocations have a material bound.
        let mut body = tc.draw(gs::vecs(gs::integers::<u8>()));
        let mut questions = tc.draw(gs::integers::<usize>());
        let mut settings = RequestBudgetSettings {
            max_input_tokens: tc.draw(gs::integers::<u64>()),
            max_request_bytes: tc.draw(gs::integers::<usize>()),
            max_questions: tc.draw(gs::integers::<usize>()),
            max_requests: tc.draw(gs::integers::<usize>()),
            safety_margin_tokens: tc.draw(gs::integers::<u64>()),
            accounting_policy: if tc.draw(gs::booleans()) {
                AccountingPolicy::AllowEstimated
            } else {
                AccountingPolicy::RequireExact
            },
        };
        let ceiling_value = tc.draw(gs::integers::<u64>());
        let ceiling = match std::num::NonZeroU64::new(ceiling_value) {
            Some(tokens) => ProviderContextCeiling::CallerDeclared { tokens },
            None => ProviderContextCeiling::NotDeclared,
        };
        let tokens = tc.draw(gs::integers::<u64>());
        let mut accounting = match tc.draw(gs::sampled_from(vec![0, 1, 2])) {
            0 => TokenAccounting::Exact {
                input_tokens: tokens,
                provider_ceiling: ceiling,
            },
            1 => TokenAccounting::Estimated {
                input_tokens: tokens,
                provider_ceiling: ceiling,
            },
            _ => TokenAccounting::Unavailable,
        };
        // Construct acceptance and one-failure subsets alongside the unrestricted domain.
        let scenario = tc.draw(gs::sampled_from(vec![
            "full",
            "equal",
            "over",
            "overflow",
            "bytes",
            "questions",
            "accounting",
        ]));
        if scenario != "full" {
            settings.max_input_tokens = settings.max_input_tokens.max(1);
            settings.max_request_bytes = body.len().max(1);
            settings.max_questions = questions.max(1);
            settings.max_requests = settings.max_requests.max(1);
            settings.safety_margin_tokens = 0;
            let estimated = tc.draw(gs::booleans());
            settings.accounting_policy = AccountingPolicy::AllowEstimated;
            accounting = if estimated {
                TokenAccounting::Estimated {
                    input_tokens: settings.max_input_tokens,
                    provider_ceiling: ProviderContextCeiling::NotDeclared,
                }
            } else {
                TokenAccounting::Exact {
                    input_tokens: settings.max_input_tokens,
                    provider_ceiling: ProviderContextCeiling::NotDeclared,
                }
            };
            match scenario {
                "over" => {
                    settings.max_input_tokens = u64::from(tc.draw(gs::integers::<u32>())).max(1);
                    accounting = TokenAccounting::Exact {
                        input_tokens: settings.max_input_tokens + 1,
                        provider_ceiling: ceiling,
                    };
                }
                "overflow" => {
                    accounting = TokenAccounting::Exact {
                        input_tokens: u64::MAX,
                        provider_ceiling: ceiling,
                    };
                    settings.safety_margin_tokens = 1;
                }
                "bytes" => {
                    if body.len() < 2 {
                        body.extend([0, 1]);
                    }
                    settings.max_request_bytes = body.len() - 1;
                }
                "questions" => {
                    questions = 2;
                    settings.max_questions = 1;
                }
                "accounting" => accounting = TokenAccounting::Unavailable,
                _ => {}
            }
        }
        // Act and assert exact result, payload, admitted bytes/counts and backend binding.
        let outcome = assert_assessment(&body, questions, &settings, accounting);
        let index = match outcome {
            "admitted" => 0,
            "exceeded" => 1,
            _ => 2,
        };
        reached[index] += 1;
        tc.event(scenario);
        tc.event(outcome);
    })
    .settings(
        hegel::Settings::new()
            .test_cases(5000)
            .database_key("sunstack/request-budget-model"),
    )
    .run();
    assert!(
        reached.iter().all(|count| *count > 0),
        "missing generated admission outcome: {reached:?}"
    );
    eprintln!(
        "Verified admission reach (including replay): admitted={}, exceeded={}, unverifiable={}",
        reached[0], reached[1], reached[2]
    );
}

#[test]
fn request_budget_exact_boundaries_and_overflow_are_pinned() {
    let mut settings = RequestBudgetSettings {
        max_input_tokens: 100,
        max_request_bytes: 3,
        max_questions: 2,
        max_requests: 1,
        safety_margin_tokens: 7,
        accounting_policy: AccountingPolicy::AllowEstimated,
    };
    for tokens in [0, 92, 93, 94, u64::MAX] {
        for estimated in [false, true] {
            let ceiling = ProviderContextCeiling::CallerDeclared {
                tokens: 100.try_into().unwrap(),
            };
            let accounting = if estimated {
                TokenAccounting::Estimated {
                    input_tokens: tokens,
                    provider_ceiling: ceiling,
                }
            } else {
                TokenAccounting::Exact {
                    input_tokens: tokens,
                    provider_ceiling: ceiling,
                }
            };
            assert_assessment(b"abc", 2, &settings, accounting);
        }
    }
    for index in 0..4 {
        let mut invalid = settings.clone();
        match index {
            0 => invalid.max_input_tokens = 0,
            1 => invalid.max_request_bytes = 0,
            2 => invalid.max_questions = 0,
            _ => invalid.max_requests = 0,
        };
        assert_eq!(
            assert_assessment(b"abc", 2, &invalid, TokenAccounting::Unavailable),
            "unverifiable"
        );
    }
    assert_eq!(
        assert_assessment(
            b"abc",
            2,
            &settings,
            TokenAccounting::Exact {
                input_tokens: 93,
                provider_ceiling: ProviderContextCeiling::CallerDeclared {
                    tokens: 99.try_into().unwrap()
                }
            }
        ),
        "exceeded"
    );
    settings.accounting_policy = AccountingPolicy::RequireExact;
    for accounting in [
        TokenAccounting::Unavailable,
        TokenAccounting::Estimated {
            input_tokens: 1,
            provider_ceiling: ProviderContextCeiling::NotDeclared,
        },
        TokenAccounting::Estimated {
            input_tokens: 1,
            provider_ceiling: ProviderContextCeiling::CallerDeclared {
                tokens: 100.try_into().unwrap(),
            },
        },
    ] {
        assert_eq!(
            assert_assessment(b"abc", 2, &settings, accounting),
            "unverifiable"
        );
    }
}

#[hegel::test(test_cases = 5000)]
fn admission_diagnostic_payloads_round_trip_without_widening_or_losing_variants(tc: TestCase) {
    let observed = tc.draw(gs::integers::<u64>());
    let cap = tc.draw(gs::integers::<u64>());
    let provider_ceiling = match std::num::NonZeroU64::new(tc.draw(gs::integers::<u64>())) {
        Some(tokens) => ProviderContextCeiling::CallerDeclared { tokens },
        None => ProviderContextCeiling::NotDeclared,
    };
    let basis = if tc.draw(gs::booleans()) {
        AccountingBasis::Exact { provider_ceiling }
    } else {
        AccountingBasis::Estimated { provider_ceiling }
    };
    let detail = if tc.draw(gs::booleans()) {
        let accounting = match tc.draw(gs::sampled_from(vec![0, 1, 2])) {
            0 => TokenAccounting::Exact {
                input_tokens: observed,
                provider_ceiling,
            },
            1 => TokenAccounting::Estimated {
                input_tokens: observed,
                provider_ceiling,
            },
            _ => TokenAccounting::Unavailable,
        };
        AdmissionDiagnosticDetail::Accounting {
            accounting,
            policy: if tc.draw(gs::booleans()) {
                AccountingPolicy::AllowEstimated
            } else {
                AccountingPolicy::RequireExact
            },
            cap,
        }
    } else {
        let measurement = match tc.draw(gs::sampled_from(vec![0, 1, 2])) {
            0 => AdmissionMeasurement::Exact { observed },
            1 => AdmissionMeasurement::Estimated { observed },
            _ => AdmissionMeasurement::Overflow {
                input_tokens: observed,
                safety_margin_tokens: tc.draw(gs::integers::<u64>()),
                accounting: basis,
            },
        };
        AdmissionDiagnosticDetail::Limit {
            dimension: tc.draw(gs::sampled_from(vec![
                AdmissionDimension::RequestBytes,
                AdmissionDimension::RequestChars,
                AdmissionDimension::QuestionCount,
                AdmissionDimension::InputTokens,
            ])),
            measurement,
            cap,
        }
    };
    let encoded = serde_json::to_string(&detail).unwrap();
    assert_eq!(
        serde_json::from_str::<AdmissionDiagnosticDetail>(&encoded).unwrap(),
        detail
    );
    let mut extra = serde_json::to_value(detail).unwrap();
    extra["unexpected"] = json!(true);
    assert!(serde_json::from_value::<AdmissionDiagnosticDetail>(extra).is_err());
}

#[hegel::test(test_cases = 5000)]
fn backend_identity_and_encoded_clones_keep_instance_ownership(tc: TestCase) {
    let identity = BackendIdentity::new();
    let other = BackendIdentity::default();
    let body = tc.draw(gs::vecs(gs::integers::<u8>()));
    let questions = tc.draw(gs::integers::<usize>());
    let encoded = EncodedBackendRequest::new(identity.clone(), body.clone(), questions);
    let cloned = encoded.clone();
    assert!(identity.matches(&identity.clone()));
    assert!(identity.clone().matches(&identity));
    assert!(!identity.matches(&other));
    assert!(!other.matches(&identity));
    assert!(cloned.backend_matches(&identity));
    assert!(!cloned.backend_matches(&other));
    assert_eq!(cloned.body(), body);
    assert_eq!(cloned.question_count, questions);
}
