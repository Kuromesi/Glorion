use crate::ai_service::LlmProviderConfig;

const TOKEN_FRAMING_MARGIN: u64 = 2;
const ASCII_CHARS_PER_TOKEN: u64 = 4;
const OTHER_UNICODE_BYTES_PER_TOKEN: u64 = 3;
const MESSAGE_FRAMING_OVERHEAD: u64 = 4;
const ROLE_BYTES_PER_TOKEN: u64 = 4;
const CONTEXT_SAFETY_MARGIN: u64 = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ContextBudget {
    pub window: u64,
    pub output_reserve: u64,
    pub safety_margin: u64,
    pub input_limit: u64,
}

impl ContextBudget {
    pub fn from_provider(provider: &LlmProviderConfig, output_max: u64) -> Self {
        let window = provider.context_window;
        let safety_margin = CONTEXT_SAFETY_MARGIN.min(window);
        let output_capacity = window.saturating_sub(safety_margin);
        let output_reserve = output_max.min(output_capacity);
        let input_limit = output_capacity.saturating_sub(output_reserve);

        Self {
            window,
            output_reserve,
            safety_margin,
            input_limit,
        }
    }
}

pub fn estimate_tokens(text: &str) -> u32 {
    let mut ascii_text = 0_u64;
    let mut json_punctuation = 0_u64;
    let mut cjk = 0_u64;
    let mut other_unicode_bytes = 0_u64;

    for scalar in text.chars() {
        if scalar.is_ascii() {
            if is_json_structural(scalar) {
                json_punctuation += 1;
            } else {
                ascii_text += 1;
            }
        } else if is_cjk(scalar) {
            cjk += 1;
        } else {
            other_unicode_bytes += scalar.len_utf8() as u64;
        }
    }

    estimate_from_counts(ascii_text, json_punctuation, cjk, other_unicode_bytes)
}

fn estimate_from_counts(
    ascii_text: u64,
    json_punctuation: u64,
    cjk: u64,
    other_unicode_bytes: u64,
) -> u32 {
    let total = u128::from(ceil_div(ascii_text, ASCII_CHARS_PER_TOKEN))
        + u128::from(json_punctuation)
        + u128::from(cjk)
        + u128::from(ceil_div(other_unicode_bytes, OTHER_UNICODE_BYTES_PER_TOKEN))
        + u128::from(TOKEN_FRAMING_MARGIN);

    clamp_to_u32(total)
}

pub fn estimate_message(role: &str, content: &str) -> u32 {
    let role_bytes = role.bytes().fold(0_u64, |count, _| count + 1);
    let total = u128::from(estimate_tokens(content))
        + u128::from(MESSAGE_FRAMING_OVERHEAD)
        + u128::from(ceil_div(role_bytes, ROLE_BYTES_PER_TOKEN));

    clamp_to_u32(total)
}

fn ceil_div(value: u64, divisor: u64) -> u64 {
    value / divisor + u64::from(!value.is_multiple_of(divisor))
}

fn clamp_to_u32(value: u128) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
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
            | '\u{30000}'..='\u{323af}'
    )
}

#[cfg(test)]
mod tests {
    use super::{
        ContextBudget, TOKEN_FRAMING_MARGIN, estimate_from_counts, estimate_message,
        estimate_tokens,
    };
    use crate::ai_service::{LlmApiFormat, LlmProviderConfig};

    fn provider(context_window: u64) -> LlmProviderConfig {
        LlmProviderConfig {
            format: LlmApiFormat::OpenAI,
            api_key: "test".into(),
            base_url: None,
            max_tokens: 1_024,
            context_window,
        }
    }

    #[test]
    fn context_budget_saturates_tiny_windows_and_keeps_capacity_inspectable() {
        let normal = ContextBudget::from_provider(&provider(8_192), 2_048);
        assert_eq!(normal.window, 8_192);
        assert_eq!(normal.output_reserve, 2_048);
        assert!(normal.safety_margin > 0);
        assert_eq!(
            normal.input_limit + normal.output_reserve + normal.safety_margin,
            normal.window
        );

        let tiny = ContextBudget::from_provider(&provider(1), u64::MAX);
        assert_eq!(
            tiny.input_limit + tiny.output_reserve + tiny.safety_margin,
            tiny.window
        );

        let zero = ContextBudget::from_provider(&provider(0), u64::MAX);
        assert_eq!(zero.input_limit, 0);
        assert_eq!(zero.output_reserve, 0);
        assert_eq!(zero.safety_margin, 0);
    }

    #[test]
    fn estimates_ascii_prose_in_a_sane_nonzero_range() {
        let estimate = estimate_tokens("Plan a relaxed day around the old town.");

        assert!((8..=16).contains(&estimate), "estimate was {estimate}");
    }

    #[test]
    fn estimates_cjk_heavy_text_at_about_one_token_per_scalar() {
        let text = "北京故宫今天适合慢慢游览";
        let scalar_count = text.chars().count() as u64;
        let estimate = u64::from(estimate_tokens(text));

        assert!(
            (scalar_count + TOKEN_FRAMING_MARGIN..=scalar_count + 4).contains(&estimate),
            "estimate was {estimate} for {scalar_count} scalars"
        );
    }

    #[test]
    fn estimates_supplementary_cjk_extension_g_at_one_token_per_scalar() {
        let text = "\u{30000}\u{30000}\u{30000}";
        let scalar_count = text.chars().count() as u64;

        assert_eq!(
            u64::from(estimate_tokens(text)),
            scalar_count + TOKEN_FRAMING_MARGIN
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
    fn ascii_ceiling_is_monotonic_across_the_four_character_boundary() {
        let three = estimate_tokens("aaa");
        let four = estimate_tokens("aaaa");
        let five = estimate_tokens("aaaaa");

        assert_eq!(three, four);
        assert!(four < five);
    }

    #[test]
    fn other_unicode_ceiling_is_monotonic_across_three_byte_boundaries() {
        let estimate = |bytes| estimate_from_counts(0, 0, 0, bytes);

        assert_eq!(estimate(2), estimate(3));
        assert!(estimate(3) < estimate(4));
        assert_eq!(estimate(5), estimate(6));
        assert!(estimate(6) < estimate(7));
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
    fn clamps_a_single_large_ascii_bucket_to_u32_max() {
        assert_eq!(estimate_from_counts(u64::MAX, 0, 0, 0), u32::MAX);
    }

    #[test]
    fn clamps_a_single_large_other_unicode_bucket_to_u32_max() {
        assert_eq!(estimate_from_counts(0, 0, 0, u64::MAX), u32::MAX);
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
