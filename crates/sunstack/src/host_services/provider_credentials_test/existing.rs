#![allow(clippy::unwrap_used, clippy::panic)]
use super::super::*;

fn mock_entry() -> Arc<Entry> {
    Arc::new(
        keyring_core::mock::Store::new()
            .unwrap()
            .build("test", "openrouter", None)
            .unwrap(),
    )
}

#[test]
fn environment_names_are_read_in_precedence_order() {
    for (primary, legacy, expected) in [
        (Some("primary"), Some("legacy"), Some("primary")),
        (Some("primary"), None, Some("primary")),
        (None, Some("legacy"), Some("legacy")),
        (Some(" \t"), Some("legacy"), Some("legacy")),
        (Some(""), Some(" \t"), None),
        (None, None, None),
    ] {
        let credential = resolve_environment_with(|name| match name {
            "SUNSTACK_OPENROUTER_API_KEY" => primary.map(str::to_owned),
            "OPENROUTER_API_KEY" => legacy.map(str::to_owned),
            _ => panic!("unexpected environment lookup"),
        });
        assert_eq!(credential.as_deref(), expected);
    }
}

#[tokio::test]
async fn environment_wins_without_opening_the_store() {
    for policy in [
        CredentialPolicy::SdkEnvironmentOnly,
        CredentialPolicy::CliEnvironmentThenStore,
    ] {
        assert_eq!(
            policy
                .resolve_with(Some("environment-key".into()), async || {
                    panic!("environment must not touch store")
                })
                .await,
            Some("environment-key".into())
        );
    }
}

#[tokio::test]
async fn sdk_with_absent_or_blank_environment_never_opens_the_store() {
    for environment in [None, Some(String::new()), Some(" \t".into())] {
        let credential = CredentialPolicy::SdkEnvironmentOnly
            .resolve_with(environment, async || {
                panic!("SDK entered the store fallback")
            })
            .await;
        assert!(credential.is_none());
    }
}

#[tokio::test]
async fn cli_with_absent_or_blank_environment_uses_the_store_without_writing() {
    let entry = mock_entry();
    entry.set_password("stored-key").unwrap();
    for environment in [None, Some(String::new()), Some(" \t".into())] {
        let credential = CredentialPolicy::CliEnvironmentThenStore
            .resolve_with(environment, async || read_store_with(|| Ok(entry.clone())))
            .await;
        assert_eq!(credential.as_deref(), Some("stored-key"));
        assert_eq!(entry.get_password().unwrap(), "stored-key");
    }
}

#[tokio::test]
async fn disabled_store_never_opens_an_entry() {
    assert!(
        resolve_cli_store_with(false, || panic!("disabled read"))
            .await
            .is_none()
    );
    assert_eq!(
        save_with(Some("one-off-key".into()), false, || panic!(
            "disabled save"
        )),
        Err(CredentialSaveError::StoreDisabled)
    );
}

#[test]
fn missing_empty_or_unavailable_store_has_guidance_for_both_sources() {
    for entry in [
        Err(keyring_core::Error::NoEntry),
        Err(keyring_core::Error::NoDefaultStore),
        Ok(mock_entry()),
    ] {
        assert!(read_store_with(|| entry).is_none());
    }
    let entry = mock_entry();
    entry.set_password(" \t").unwrap();
    assert!(read_store_with(|| Ok(entry)).is_none());
    assert!(CLI_MISSING_CREDENTIAL.contains("SUNSTACK_OPENROUTER_API_KEY or OPENROUTER_API_KEY"));
    assert!(CLI_MISSING_CREDENTIAL.contains("sunstack credentials save"));
}

#[test]
fn explicit_save_writes_the_environment_value_and_can_replace_it() {
    let entry = mock_entry();
    for value in ["first-synthetic-key", "replacement-synthetic-key"] {
        assert_eq!(
            save_with(Some(value.into()), true, || Ok(entry.clone())),
            Ok(())
        );
        assert_eq!(entry.get_password().unwrap(), value);
    }
}

#[test]
fn explicit_save_requires_a_nonempty_environment_key_before_opening_store() {
    for environment in [None, Some(String::new()), Some(" \t".into())] {
        assert_eq!(
            save_with(environment, true, || panic!(
                "missing environment must not touch store"
            )),
            Err(CredentialSaveError::MissingEnvironment)
        );
    }
}

#[test]
fn explicit_save_reports_store_failure_without_returning_secret_errors() {
    let error = save_with(Some("synthetic-save-key".into()), true, || {
        Err(keyring_core::Error::NoDefaultStore)
    })
    .unwrap_err();
    assert_eq!(error, CredentialSaveError::StoreUnavailable);
    assert!(error.message().contains("Run this from a terminal"));
    assert!(!error.message().contains("synthetic-save-key"));
    let entry = mock_entry();
    entry
        .as_any()
        .downcast_ref::<keyring_core::mock::Cred>()
        .unwrap()
        .set_error(keyring_core::Error::NoDefaultStore);
    assert_eq!(
        save_with(Some("synthetic-save-key".into()), true, || Ok(entry)),
        Err(CredentialSaveError::StoreUnavailable)
    );
}
