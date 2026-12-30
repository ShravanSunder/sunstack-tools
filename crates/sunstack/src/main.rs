mod command_dispatch;
mod operation_protocol;
mod process_runtime;

use clap::Parser;
use command_dispatch::command_line::{CommandLine, CredentialCommand, RunnerCommand};
use std::process::ExitCode;

#[tokio::main]
async fn main() -> ExitCode {
    match CommandLine::parse().command {
        RunnerCommand::Query(args) => command_dispatch::query_command::run(*args).await,
        RunnerCommand::Exec => operation_protocol::exec_protocol::run().await,
        RunnerCommand::Lint(arguments) => command_dispatch::lint_command::run(*arguments).await,
        RunnerCommand::Credentials {
            command: CredentialCommand::Save,
        } => sunstack::host_services::provider_credentials::save_command().await,
    }
}
