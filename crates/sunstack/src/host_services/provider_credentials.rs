use keyring_core::{Entry, api::CredentialStoreApi};
use std::{
    io::{self, Write},
    process::ExitCode,
    sync::Arc,
};

const CREDENTIAL_SERVICE: &str = "sunstack";
const CREDENTIAL_ACCOUNT: &str = "openrouter-api-key";
pub const CLI_MISSING_CREDENTIAL: &str = "OpenRouter credential is missing. Set SUNSTACK_OPENROUTER_API_KEY or OPENROUTER_API_KEY, or run sunstack credentials save with a variable set. The OS credential store may require terminal approval.";
pub(crate) const SDK_MISSING_CREDENTIAL: &str = "OpenRouter credential is missing. Set SUNSTACK_OPENROUTER_API_KEY or OPENROUTER_API_KEY. SDK calls do not read Keychain or other OS credential stores.";

fn native_entry() -> keyring_core::Result<Arc<Entry>> {
    #[cfg(target_os = "macos")]
    let store = apple_native_keyring_store::keychain::Store::new()?;
    #[cfg(target_os = "linux")]
    let store = zbus_secret_service_keyring_store::Store::new()?;
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    return store
        .build(CREDENTIAL_SERVICE, CREDENTIAL_ACCOUNT, None)
        .map(Arc::new);
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    Err(keyring_core::Error::NoDefaultStore)
}

// CLI Keychain lookups share one noninteractive hold over the process-wide UI setting (see
// `keychain_interaction`): overlapping lookups keep it off until the last one leaves, and
// a setting the host already turned off stays off. Other code in the host process that
// changes the setting is not coordinated. Interactive terminals keep the Keychain prompt.
fn with_native_access<Output>(operation: impl FnOnce() -> Output) -> Option<Output> {
    #[cfg(target_os = "macos")]
    {
        use std::io::IsTerminal;
        if !io::stdin().is_terminal() {
            return super::keychain_interaction::KEYCHAIN_NONINTERACTIVE.run(operation);
        }
    }
    Some(operation())
}

fn nonempty_key(value: Option<String>) -> Option<String> {
    value.filter(|value| !value.trim().is_empty())
}

fn resolve_environment_with(mut read: impl FnMut(&str) -> Option<String>) -> Option<String> {
    nonempty_key(read("SUNSTACK_OPENROUTER_API_KEY"))
        .or_else(|| nonempty_key(read("OPENROUTER_API_KEY")))
}

pub(crate) fn resolve_environment() -> Option<String> {
    resolve_environment_with(|name| std::env::var(name).ok())
}

fn store_enabled() -> bool {
    std::env::var_os("SUNSTACK_CREDENTIAL_STORE").is_none_or(|value| value != "off")
}

fn read_store_with(entry: impl FnOnce() -> keyring_core::Result<Arc<Entry>>) -> Option<String> {
    nonempty_key(entry().and_then(|entry| entry.get_password()).ok())
}

async fn resolve_cli_store_with(
    enabled: bool,
    read_store: impl FnOnce() -> Option<String> + Send + 'static,
) -> Option<String> {
    if !enabled {
        return None;
    }
    tokio::task::spawn_blocking(read_store).await.ok().flatten()
}

#[derive(Clone, Copy)]
pub(crate) enum CredentialPolicy {
    SdkEnvironmentOnly,
    CliEnvironmentThenStore,
}

impl CredentialPolicy {
    async fn resolve_with(
        self,
        environment: Option<String>,
        read_store: impl AsyncFnOnce() -> Option<String>,
    ) -> Option<String> {
        match (nonempty_key(environment), self) {
            (None, Self::CliEnvironmentThenStore) => read_store().await,
            (environment, _) => environment,
        }
    }

    pub(crate) async fn resolve(self) -> Option<String> {
        self.resolve_with(resolve_environment(), async || {
            resolve_cli_store_with(store_enabled(), || {
                with_native_access(|| read_store_with(native_entry)).flatten()
            })
            .await
        })
        .await
    }

    pub(crate) fn missing_guidance(self) -> &'static str {
        match self {
            Self::SdkEnvironmentOnly => SDK_MISSING_CREDENTIAL,
            Self::CliEnvironmentThenStore => CLI_MISSING_CREDENTIAL,
        }
    }
}

/// Resolve the CLI's OpenRouter credential from the environment, then the OS store.
pub async fn resolve_cli() -> Option<String> {
    CredentialPolicy::CliEnvironmentThenStore.resolve().await
}

#[derive(Debug, PartialEq, Eq)]
enum CredentialSaveError {
    MissingEnvironment,
    StoreDisabled,
    StoreUnavailable,
}
impl CredentialSaveError {
    fn message(&self) -> &'static str {
        match self {
            Self::MissingEnvironment => {
                "Set SUNSTACK_OPENROUTER_API_KEY or OPENROUTER_API_KEY before running sunstack credentials save."
            }
            Self::StoreDisabled => {
                "The OS credential store is disabled by SUNSTACK_CREDENTIAL_STORE=off. Unset it to save the credential."
            }
            Self::StoreUnavailable => {
                "The OS credential store is unavailable or needs approval. Run this from a terminal to approve access, then retry sunstack credentials save."
            }
        }
    }
}
fn save_with(
    environment: Option<String>,
    store_enabled: bool,
    entry: impl FnOnce() -> keyring_core::Result<Arc<Entry>>,
) -> Result<(), CredentialSaveError> {
    let api_key = nonempty_key(environment).ok_or(CredentialSaveError::MissingEnvironment)?;
    if !store_enabled {
        return Err(CredentialSaveError::StoreDisabled);
    }
    entry()
        .and_then(|entry| entry.set_password(&api_key))
        .map_err(|_| CredentialSaveError::StoreUnavailable)
}

async fn save_environment() -> Result<(), CredentialSaveError> {
    let environment = resolve_environment().ok_or(CredentialSaveError::MissingEnvironment)?;
    if !store_enabled() {
        return Err(CredentialSaveError::StoreDisabled);
    }
    tokio::task::spawn_blocking(move || {
        with_native_access(|| save_with(Some(environment), true, native_entry))
            .unwrap_or(Err(CredentialSaveError::StoreUnavailable))
    })
    .await
    .unwrap_or(Err(CredentialSaveError::StoreUnavailable))
}

pub async fn save_command() -> ExitCode {
    match save_environment().await {
        Ok(()) => {
            #[cfg(target_os = "macos")]
            let destination = "macOS login Keychain";
            #[cfg(target_os = "linux")]
            let destination = "Linux Secret Service";
            #[cfg(not(any(target_os = "macos", target_os = "linux")))]
            let destination = "OS credential store";
            let mut stdout = io::stdout().lock();
            if writeln!(stdout, "Saved OpenRouter credential to {destination}.")
                .and_then(|()| stdout.flush())
                .is_err()
            {
                return ExitCode::from(3);
            }
            ExitCode::SUCCESS
        }
        Err(error) => {
            let _ = writeln!(io::stderr().lock(), "sunstack: {}", error.message());
            ExitCode::from(if error == CredentialSaveError::StoreUnavailable {
                3
            } else {
                2
            })
        }
    }
}

#[cfg(test)]
#[path = "provider_credentials_test.rs"]
mod tests;
