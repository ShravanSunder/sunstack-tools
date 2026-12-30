use super::capture;
use hegel::{TestCase, generators as gs};

#[hegel::test(test_cases = 3000)]
fn capture_preserves_exact_utf8_boundaries(tc: TestCase) {
    let prefix = tc.draw(gs::text());
    let expression = tc.draw(gs::text());
    let suffix = tc.draw(gs::text());
    let text = format!("{prefix}{expression}{suffix}");
    let range = prefix.len()..prefix.len() + expression.len();
    assert_eq!(
        capture(&text, range.clone()).map(|hit| (
            hit.text,
            hit.byte_start as usize,
            hit.byte_end as usize
        )),
        Ok((expression, range.start, range.end))
    );
    let split = format!("{prefix}🪴{suffix}");
    assert!(capture(&split, prefix.len()..prefix.len() + 1).is_err());
}
