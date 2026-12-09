#![allow(clippy::unwrap_used)]
use super::*;
use hegel::{TestCase, generators as gs};

fn encoded_text(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('\'', "&#39;")
        .replace('"', "&quot;")
}

#[hegel::test(test_cases = 5000)]
fn html_projection_matches_authored_text_events_without_normalization(tc: TestCase) {
    let first = tc.draw(gs::text());
    let second = tc.draw(gs::text());
    let raw = format!(
        "<p data-unused='ignored'>{}<b>{}</b><!-- hidden --><br>&amp;lt;</p>",
        encoded_text(&first),
        encoded_text(&second)
    );
    let expected = format!("{first}{second}&lt;");
    assert_eq!(decoded_html_text(&raw).unwrap(), expected);
    assert_eq!(
        super::super::document_text_projection::DocumentText::HtmlText
            .project(&raw)
            .unwrap(),
        expected
    );
}

#[hegel::test(test_cases = 5000)]
fn numeric_entity_spellings_preserve_the_authored_scalar_in_text_and_attributes(tc: TestCase) {
    let character = tc.draw(gs::characters());
    let reference = if tc.draw(gs::booleans()) {
        format!("&#{};", u32::from(character))
    } else {
        format!("&#x{:x};", u32::from(character))
    };
    // CommonMark numeric references replace NUL with U+FFFD; all other Rust scalars stay exact.
    let expected = if character == '\0' {
        '\u{fffd}'
    } else {
        character
    }
    .to_string();
    let raw = format!("<p data-name={reference}>{reference}</p>");
    assert_eq!(decoded_html_text(&raw).unwrap(), expected);
    let attribute =
        decoded_html_attribute(&raw, &crate::HtmlAttributeName::new("DATA-NAME").unwrap())
            .unwrap()
            .unwrap();
    assert_eq!(attribute.value, expected);
    assert_eq!(&raw[attribute.range], reference);
}

#[hegel::test(test_cases = 5000)]
fn html_attribute_projection_keeps_literal_value_and_original_utf8_range(tc: TestCase) {
    let text = tc.draw(gs::text());
    let encoded = encoded_text(&text);
    let value_syntax = if tc.draw(gs::booleans()) {
        format!("'{encoded}'")
    } else {
        format!("\"{encoded}\"")
    };
    let empty_syntax = tc.draw(gs::sampled_from(vec!["empty", "empty=''", "empty=\"\""]));
    let raw = format!("<p before='猫' DATA-NAME={value_syntax} {empty_syntax}>body & > text</p>");
    let name = crate::HtmlAttributeName::new("data-name").unwrap();
    if text.contains('\0') {
        assert!(matches!(
            decoded_html_attribute(&raw, &name),
            Err(crate::FieldUnavailable::Unreadable)
        ));
        tc.event("malformed-null-attribute");
        return;
    }
    let found = decoded_html_attribute(&raw, &name).unwrap().unwrap();
    assert_eq!(found.value, text);
    tc.event("decoded-attribute");
    if !encoded.is_empty() {
        assert_eq!(&raw[found.range], encoded);
    }
    assert!(
        decoded_html_attribute(&raw, &crate::HtmlAttributeName::new("missing").unwrap())
            .unwrap()
            .is_none()
    );
    assert_eq!(
        decoded_html_attribute(&raw, &crate::HtmlAttributeName::new("empty").unwrap())
            .unwrap()
            .unwrap()
            .value,
        ""
    );
}

#[test]
fn decoded_fields_preserve_bare_text_punctuation_without_hiding_broken_markup() {
    for (raw, expected) in [
        ("<p>A -> B & C</p>", "A -> B & C"),
        ("<p>A<b>B</b>C</p>", "ABC"),
        ("<p><!-- hidden --></p>", ""),
        ("<p>&#100000;</p>", "𘚠"),
        ("<p>&am<b>p;</b></p>", "&amp;"),
        (
            "<p>Say &quot;yes&quot;; it’s\n  &amp;lt;.</p>",
            "Say \"yes\"; it’s\n  &lt;.",
        ),
        ("<script>x='&amp;';</script>", "x='&amp;';"),
        ("<style>a > b {}</style>", "a > b {}"),
    ] {
        assert_eq!(decoded_html_text(raw).unwrap(), expected);
    }
    let raw = "<p data-name='a&amp;lt;b' empty=''>猫 > 文 & tail</p>";
    let found = decoded_html_attribute(raw, &crate::HtmlAttributeName::new("DATA-NAME").unwrap())
        .unwrap()
        .unwrap();
    assert_eq!(found.value, "a&lt;b");
    assert_eq!(&raw[found.range], "a&amp;lt;b");
    for raw in ["<p>Before <broken", "<p>Unclosed <"] {
        assert!(decoded_html_text(raw).is_err());
    }
    assert!(
        decoded_html_attribute(
            "<p data-name='unfinished",
            &crate::HtmlAttributeName::new("data-name").unwrap()
        )
        .is_err()
    );
}
