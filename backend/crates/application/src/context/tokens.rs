const TOKEN_FRAMING_MARGIN: u32 = 2;
const ASCII_CHARS_PER_TOKEN: u32 = 4;
const OTHER_UNICODE_BYTES_PER_TOKEN: u32 = 3;
const MESSAGE_FRAMING_OVERHEAD: u32 = 4;
const ROLE_BYTES_PER_TOKEN: u32 = 4;

pub fn estimate_tokens(text: &str) -> u32 {
    let mut ascii_text = 0_u32;
    let mut json_punctuation = 0_u32;
    let mut cjk = 0_u32;
    let mut other_unicode_bytes = 0_u32;

    for scalar in text.chars() {
        if scalar.is_ascii() {
            if is_json_structural(scalar) {
                json_punctuation = json_punctuation.saturating_add(1);
            } else {
                ascii_text = ascii_text.saturating_add(1);
            }
        } else if is_cjk(scalar) {
            cjk = cjk.saturating_add(1);
        } else {
            other_unicode_bytes = other_unicode_bytes.saturating_add(scalar.len_utf8() as u32);
        }
    }

    estimate_from_counts(ascii_text, json_punctuation, cjk, other_unicode_bytes)
}

fn estimate_from_counts(
    ascii_text: u32,
    json_punctuation: u32,
    cjk: u32,
    other_unicode_bytes: u32,
) -> u32 {
    ceil_div(ascii_text, ASCII_CHARS_PER_TOKEN)
        .saturating_add(json_punctuation)
        .saturating_add(cjk)
        .saturating_add(ceil_div(other_unicode_bytes, OTHER_UNICODE_BYTES_PER_TOKEN))
        .saturating_add(TOKEN_FRAMING_MARGIN)
}

pub fn estimate_message(role: &str, content: &str) -> u32 {
    let role_bytes = role.bytes().fold(0_u32, |count, _| count.saturating_add(1));

    estimate_tokens(content)
        .saturating_add(MESSAGE_FRAMING_OVERHEAD)
        .saturating_add(ceil_div(role_bytes, ROLE_BYTES_PER_TOKEN))
}

fn ceil_div(value: u32, divisor: u32) -> u32 {
    (value / divisor).saturating_add(u32::from(!value.is_multiple_of(divisor)))
}

fn is_json_structural(scalar: char) -> bool {
    matches!(scalar, '{' | '}' | '[' | ']' | ',' | ':' | '"' | '\\')
}

fn is_cjk(scalar: char) -> bool {
    matches!(
        scalar,
        '\u{1100}'..='\u{11ff}'
            | '\u{2e80}'..='\u{2fdf}'
            | '\u{3040}'..='\u{30ff}'
            | '\u{3100}'..='\u{318f}'
            | '\u{31a0}'..='\u{31bf}'
            | '\u{31f0}'..='\u{31ff}'
            | '\u{3400}'..='\u{4dbf}'
            | '\u{4e00}'..='\u{9fff}'
            | '\u{ac00}'..='\u{d7af}'
            | '\u{f900}'..='\u{faff}'
            | '\u{ff66}'..='\u{ff9d}'
            | '\u{20000}'..='\u{2fa1f}'
    )
}

#[cfg(test)]
mod tests {
    use super::{TOKEN_FRAMING_MARGIN, estimate_from_counts, estimate_message, estimate_tokens};

    #[test]
    fn estimates_ascii_prose_in_a_sane_nonzero_range() {
        let estimate = estimate_tokens("Plan a relaxed day around the old town.");

        assert!((8..=16).contains(&estimate), "estimate was {estimate}");
    }

    #[test]
    fn estimates_cjk_heavy_text_at_about_one_token_per_scalar() {
        let text = "北京故宫今天适合慢慢游览";
        let scalar_count = text.chars().count() as u32;
        let estimate = estimate_tokens(text);

        assert!(
            (scalar_count + TOKEN_FRAMING_MARGIN..=scalar_count + 4).contains(&estimate),
            "estimate was {estimate} for {scalar_count} scalars"
        );
    }

    #[test]
    fn estimates_json_punctuation_more_conservatively_than_plain_ascii() {
        let json = r#"{"a":[{"b":1},{"c":2}],"d":{"e":"f"}}"#;
        let plain = "a".repeat(json.len());
        let json_estimate = estimate_tokens(json);
        let plain_estimate = estimate_tokens(&plain);

        assert!((20..=45).contains(&json_estimate));
        assert!(json_estimate > plain_estimate);
    }

    #[test]
    fn estimates_are_monotonic_when_text_is_appended() {
        for (base, extended) in [
            ("plain ascii", "plain ascii with more"),
            ("北京", "北京故宫"),
            ("🙂", "🙂🙂"),
        ] {
            assert!(
                estimate_tokens(extended) >= estimate_tokens(base),
                "appending to {base:?} reduced its estimate"
            );
        }
    }

    #[test]
    fn repeated_calls_are_deterministic() {
        let text = r#"{"city":"杭州","note":"walk by the lake 🙂"}"#;
        let first = estimate_tokens(text);

        for _ in 0..32 {
            assert_eq!(estimate_tokens(text), first);
        }
    }

    #[test]
    fn handles_empty_short_and_large_inputs_without_overflow() {
        let empty = estimate_tokens("");
        let short = estimate_tokens("a");
        let large = estimate_tokens(&"旅".repeat(1_000_000));

        assert!(empty > 0);
        assert!(short >= empty);
        assert!(large >= short);
        assert!(large < u32::MAX);
    }

    #[test]
    fn saturates_when_component_totals_exceed_u32() {
        assert_eq!(
            estimate_from_counts(u32::MAX, u32::MAX, u32::MAX, u32::MAX),
            u32::MAX
        );
    }

    #[test]
    fn message_estimates_add_overhead_without_penalizing_longer_roles() {
        let content = "Suggest one quiet museum.";
        let bare = estimate_tokens(content);
        let short_role = estimate_message("user", content);
        let long_role = estimate_message("authenticated_travel_planner", content);

        assert!(short_role > bare);
        assert!(long_role >= short_role);
    }
}
