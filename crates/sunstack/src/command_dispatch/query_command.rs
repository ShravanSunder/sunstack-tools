use crate::process_runtime::process_signals::{ProcessSignals, operational_message};
use clap::Args;
use std::{
    io::{self, Write},
    path::PathBuf,
    process::ExitCode,
};
use sunstack_decisions::CancellationToken;
use sunstack_evidence::code_query::{self, CodeQuery, QueryLimits, QueryOutcome};

#[derive(Args)]
#[command(
    after_help = "Example: sunstack query --language TypeScript --pattern 'fetch($ARG)' 'src/**/*.ts'\nRead matches[].captures.ARG for text and half-open UTF-8 byte offsets.\nExit 0 complete (including zero matches), 2 invalid, 3 no files or incomplete, 4 cancelled."
)]
pub struct QueryArguments {
    /// Directory for relative file globs. Defaults to the current directory.
    #[arg(long, default_value = ".")]
    root: PathBuf,
    #[arg(long, short)]
    language: String,
    /// One ast-grep pattern. Quote shell variables literally.
    #[arg(long, short, required_unless_present = "rule", conflicts_with = "rule")]
    pattern: Option<String>,
    /// An ast-grep rule object as JSON, e.g. '{"kind":"call_expression"}'.
    #[arg(long)]
    rule: Option<String>,
    #[arg(required = true, value_name = "GLOB")]
    files: Vec<String>,
    #[arg(long,default_value_t=QueryLimits::default().max_files)]
    max_files: u32,
    #[arg(long,default_value_t=QueryLimits::default().max_matches)]
    max_matches: u32,
    #[arg(long,default_value_t=QueryLimits::default().max_file_bytes)]
    max_file_bytes: u32,
    #[arg(long,default_value_t=QueryLimits::default().max_total_bytes)]
    max_total_bytes: u32,
}

impl QueryArguments {
    fn request(self) -> Result<CodeQuery, QueryOutcome> {
        let rule = match (self.pattern, self.rule) {
            (Some(pattern), None) => serde_json::from_value(serde_json::json!({"pattern":pattern})),
            (None, Some(json)) => serde_json::from_str(&json),
            _ => return Err(QueryOutcome::invalid("Choose --pattern or --rule.")),
        }
        .map_err(|error| QueryOutcome::invalid(error.to_string()))?;
        Ok(CodeQuery {
            root: std::path::absolute(self.root)
                .map_err(|_| QueryOutcome::invalid("invalid_root"))?,
            files: self.files,
            language: self.language,
            rule,
            limits: QueryLimits {
                max_files: self.max_files,
                max_file_bytes: self.max_file_bytes,
                max_total_bytes: self.max_total_bytes,
                max_matches: self.max_matches,
            },
        })
    }
}

pub async fn run(args: QueryArguments) -> ExitCode {
    let Ok(mut signals) = ProcessSignals::install() else {
        operational_message(b"sunstack: signal setup failed\n");
        return ExitCode::from(3);
    };
    let token = CancellationToken::new();
    let outcome = match args.request() {
        Ok(request) => {
            signals
                .drive(code_query::execute(request, token.clone()), &token)
                .await
        }
        Err(outcome) => outcome,
    };
    let mut stdout = io::stdout().lock();
    if serde_json::to_writer(&mut stdout, &outcome).is_err()
        || stdout.write_all(b"\n").is_err()
        || stdout.flush().is_err()
    {
        operational_message(b"sunstack: output unavailable\n");
        return ExitCode::from(3);
    }
    ExitCode::from(match outcome {
        QueryOutcome::Complete { .. } => 0,
        QueryOutcome::Invalid { .. } => 2,
        QueryOutcome::NoFiles { .. } | QueryOutcome::Incomplete { .. } => 3,
        QueryOutcome::Cancelled => 4,
    })
}
