use super::contains_whole_token;
use hegel::{TestCase, generators as gs};

fn reference_matches(text: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return false;
    }
    text.char_indices().any(|(start, _)| {
        let suffix = &text[start..];
        suffix.starts_with(needle)
            && text[..start]
                .chars()
                .next_back()
                .is_none_or(|c| !(c.is_alphanumeric() || c == '_'))
            && suffix[needle.len()..]
                .chars()
                .next()
                .is_none_or(|c| !(c.is_alphanumeric() || c == '_'))
    })
}

#[hegel::test(test_cases = 5000)]
fn whole_token_matching_agrees_with_character_boundary_scan(tc: TestCase) {
    let text = tc.draw(gs::text());
    let needle = tc.draw(gs::text());
    assert_eq!(
        contains_whole_token(&text, &needle),
        reference_matches(&text, &needle)
    );
    // Construct a reached occurrence so mostly-unrelated random strings cannot hide a broken matcher.
    let token = format!("q{needle}z");
    let prefix = tc.draw(gs::text());
    let suffix = tc.draw(gs::text());
    let constructed = format!("{prefix} {token} {suffix}");
    assert!(contains_whole_token(&constructed, &token));
    assert!(!contains_whole_token(&format!("X{token}"), &token));
    assert!(!contains_whole_token(&format!("{token}_"), &token));
}

#[test]
fn overlapping_whole_tokens_are_checked_after_a_rejected_occurrence() {
    for (text, needle, expected) in [
        ("XA-A A-A", "A-A", true),
        ("XA-A-A", "A-A", true),
        ("XA-A-AX", "A-A", false),
        ("X猫-猫-猫", "猫-猫", true),
        ("X猫-猫-猫Z", "猫-猫", false),
        ("", "", false),
        ("A", "", false),
        ("猫", "猫", true),
        ("١猫", "猫", false),
        ("x\0猫\0y", "猫", true),
        ("e\u{301}", "é", false),
    ] {
        assert_eq!(
            contains_whole_token(text, needle),
            expected,
            "{text:?}/{needle:?}"
        );
    }
}
