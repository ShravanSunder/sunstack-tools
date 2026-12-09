#![allow(clippy::unwrap_used)]
use super::*;
use hegel::{TestCase, generators as gs};

#[hegel::test(test_cases = 5000)]
fn raw_projection_preserves_arbitrary_unicode_exactly(tc: TestCase) {
    let raw = tc.draw(gs::text());
    assert_eq!(DocumentText::Raw.project(&raw).unwrap(), raw);
    assert_eq!(DocumentText::default(), DocumentText::Raw);
}

#[hegel::test(test_cases = 5000)]
fn json_projection_recovers_independently_encoded_strings(tc: TestCase) {
    let text = tc.draw(gs::text());
    // Encode scalars as explicit UTF-16 escape pairs, independently of serde's string encoder.
    let mut encoded = String::from("\"");
    for unit in text.encode_utf16() {
        use std::fmt::Write;
        write!(encoded, "\\u{unit:04x}").unwrap();
    }
    encoded.push('"');
    assert_eq!(DocumentText::JsonString.project(&encoded).unwrap(), text);
    assert_eq!(
        DocumentText::JsonString
            .project(&serde_json::to_string(&text).unwrap())
            .unwrap(),
        text
    );
}

#[hegel::test(test_cases = 5000)]
fn json_projection_rejects_non_strings_trailing_records_and_invalid_escapes(tc: TestCase) {
    let text = tc.draw(gs::text());
    let encoded = serde_json::to_string(&text).unwrap();
    for invalid in [
        format!("[{encoded}]"),
        format!("{{\"text\":{encoded}}}"),
        format!("{encoded}\n{encoded}"),
        format!("{encoded}x"),
    ] {
        assert_eq!(
            DocumentText::JsonString.project(&invalid),
            Err(FieldUnavailable::NotAString)
        );
    }
    for invalid in [
        "null",
        "42",
        "true",
        "",
        "\"unfinished",
        "\"\\uD800\"",
        "\"\\uDC00\"",
        "\"\\q\"",
    ] {
        assert_eq!(
            DocumentText::JsonString.project(invalid),
            Err(FieldUnavailable::NotAString)
        );
    }
}

#[test]
fn large_document_projections_preserve_the_complete_unicode_value() {
    let text = "猫<&>\n".repeat(20_000);
    assert_eq!(DocumentText::Raw.project(&text).unwrap(), text);
    assert_eq!(
        DocumentText::JsonString
            .project(&serde_json::to_string(&text).unwrap())
            .unwrap(),
        text
    );
    let escaped = text
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    assert_eq!(
        DocumentText::HtmlText
            .project(&format!("<p>{escaped}</p>"))
            .unwrap(),
        text
    );
}
