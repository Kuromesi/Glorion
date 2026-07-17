use domain::error::DomainError;
use rig_core::completion::Message;

use super::tokens::{ContextBudget, estimate_message, estimate_tokens};

const MESSAGE_TOO_LONG: &str = "消息过长，请缩短后重试";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RawContextPriority {
    Newest,
    Older,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawContextMessage {
    pub role: String,
    pub content: String,
}

impl RawContextMessage {
    pub fn user(content: impl Into<String>) -> Self {
        Self {
            role: "user".into(),
            content: content.into(),
        }
    }

    pub fn assistant(content: impl Into<String>) -> Self {
        Self {
            role: "assistant".into(),
            content: content.into(),
        }
    }

    pub fn system(content: impl Into<String>) -> Self {
        Self {
            role: "system".into(),
            content: content.into(),
        }
    }

    fn validate_role(&self) -> Result<(), DomainError> {
        match self.role.as_str() {
            "user" | "assistant" | "system" => Ok(()),
            role => Err(DomainError::Validation(format!(
                "unsupported raw context role: {role}"
            ))),
        }
    }

    fn to_message(&self) -> Result<Message, DomainError> {
        self.validate_role()?;
        match self.role.as_str() {
            "user" => Ok(Message::user(&self.content)),
            "assistant" => Ok(Message::assistant(&self.content)),
            "system" => Ok(Message::system(&self.content)),
            _ => unreachable!("role was validated above"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawContextSegment {
    pub priority: RawContextPriority,
    pub messages: Vec<RawContextMessage>,
}

impl RawContextSegment {
    pub fn new(priority: RawContextPriority, messages: Vec<RawContextMessage>) -> Self {
        Self { priority, messages }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ContextParts {
    pub current_user: String,
    pub persona_guidance: String,
    pub tool_protocol_tokens: u64,
    pub plan_snapshot: Option<String>,
    /// Raw segments are provided in original chronological order. A segment is
    /// the atomic eviction unit (normally one user/assistant pair).
    pub raw_segments: Vec<RawContextSegment>,
    pub structured_profile: Option<String>,
    pub rolling_summary: Option<String>,
    pub tool_history: Option<String>,
    pub profile_extras: Option<String>,
    pub memory_hint: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BuiltContext {
    pub preamble: String,
    pub chat_history: Vec<Message>,
    pub max_output_tokens: u64,
    pub estimated_input_tokens: u64,
    pub window: u64,
    pub safety_margin: u64,
    pub raw_messages_evicted: usize,
    pub summary_refresh_required: bool,
}

pub struct ContextCounter<T, M> {
    _text: T,
    message: M,
}

impl<T, M> ContextCounter<T, M> {
    pub fn new(text: T, message: M) -> Self {
        Self {
            _text: text,
            message,
        }
    }
}

impl<T, M> ContextCounter<T, M>
where
    T: Fn(&str) -> u64,
    M: Fn(&str, &str) -> u64,
{
    fn count_message(&self, role: &str, content: &str) -> u64 {
        (self.message)(role, content)
    }
}

fn production_text_count(text: &str) -> u64 {
    u64::from(estimate_tokens(text))
}

fn production_message_count(role: &str, content: &str) -> u64 {
    u64::from(estimate_message(role, content))
}

impl ContextCounter<fn(&str) -> u64, fn(&str, &str) -> u64> {
    pub fn production() -> Self {
        Self::new(production_text_count, production_message_count)
    }
}

#[derive(Default)]
struct Selection {
    plan_snapshot: bool,
    raw_segments: Vec<bool>,
    structured_profile: bool,
    rolling_summary: bool,
    tool_history: bool,
    profile_extras: bool,
    memory_hint: bool,
}

#[derive(Clone, Copy)]
struct EffectiveBudget {
    window: u64,
    output_reserve: u64,
    safety_margin: u64,
    input_limit: u64,
}

impl From<ContextBudget> for EffectiveBudget {
    fn from(budget: ContextBudget) -> Self {
        let safety_margin = budget.safety_margin.min(budget.window);
        let remaining = budget.window.saturating_sub(safety_margin);
        let output_reserve = budget.output_reserve.min(remaining);
        let input_limit = budget
            .input_limit
            .min(remaining.saturating_sub(output_reserve));
        Self {
            window: budget.window,
            output_reserve,
            safety_margin,
            input_limit,
        }
    }
}

pub fn build_context<T, M>(
    parts: ContextParts,
    budget: ContextBudget,
    counter: &ContextCounter<T, M>,
) -> Result<BuiltContext, DomainError>
where
    T: Fn(&str) -> u64,
    M: Fn(&str, &str) -> u64,
{
    validate_raw_roles(&parts)?;
    let budget = EffectiveBudget::from(budget);
    let mut selected = Selection {
        raw_segments: vec![false; parts.raw_segments.len()],
        ..Selection::default()
    };

    if estimated_input(&parts, &selected, counter) > budget.input_limit {
        return Err(DomainError::Validation(MESSAGE_TOO_LONG.into()));
    }

    selected.plan_snapshot = parts.plan_snapshot.is_some();
    retain_if_fits(
        &parts,
        budget,
        counter,
        &mut selected,
        |selection, value| selection.plan_snapshot = value,
    );

    select_raw_priority(
        &parts,
        RawContextPriority::Newest,
        budget,
        counter,
        &mut selected,
    );

    selected.structured_profile = parts.structured_profile.is_some();
    retain_if_fits(
        &parts,
        budget,
        counter,
        &mut selected,
        |selection, value| selection.structured_profile = value,
    );

    selected.rolling_summary = parts.rolling_summary.is_some();
    retain_if_fits(
        &parts,
        budget,
        counter,
        &mut selected,
        |selection, value| selection.rolling_summary = value,
    );

    select_raw_priority(
        &parts,
        RawContextPriority::Older,
        budget,
        counter,
        &mut selected,
    );

    selected.tool_history = parts.tool_history.is_some();
    retain_if_fits(
        &parts,
        budget,
        counter,
        &mut selected,
        |selection, value| selection.tool_history = value,
    );

    selected.profile_extras = parts.profile_extras.is_some();
    retain_if_fits(
        &parts,
        budget,
        counter,
        &mut selected,
        |selection, value| selection.profile_extras = value,
    );

    selected.memory_hint = parts.memory_hint.is_some();
    retain_if_fits(
        &parts,
        budget,
        counter,
        &mut selected,
        |selection, value| selection.memory_hint = value,
    );

    let estimated_input_tokens = estimated_input(&parts, &selected, counter);
    let preamble = assembled_preamble(&parts, &selected);
    let chat_history = assembled_history(&parts, &selected)?;
    let raw_messages_selected = parts
        .raw_segments
        .iter()
        .zip(&selected.raw_segments)
        .filter(|(_, selected)| **selected)
        .map(|(segment, _)| segment.messages.len())
        .sum::<usize>();
    let raw_messages_total = parts
        .raw_segments
        .iter()
        .map(|segment| segment.messages.len())
        .sum::<usize>();
    let raw_messages_evicted = raw_messages_total.saturating_sub(raw_messages_selected);

    Ok(BuiltContext {
        preamble,
        chat_history,
        max_output_tokens: budget.output_reserve,
        estimated_input_tokens,
        window: budget.window,
        safety_margin: budget.safety_margin,
        raw_messages_evicted,
        summary_refresh_required: raw_messages_evicted > 0,
    })
}

fn validate_raw_roles(parts: &ContextParts) -> Result<(), DomainError> {
    for message in parts
        .raw_segments
        .iter()
        .flat_map(|segment| &segment.messages)
    {
        message.validate_role()?;
    }
    Ok(())
}

fn retain_if_fits<T, M, F>(
    parts: &ContextParts,
    budget: EffectiveBudget,
    counter: &ContextCounter<T, M>,
    selected: &mut Selection,
    set_selected: F,
) where
    T: Fn(&str) -> u64,
    M: Fn(&str, &str) -> u64,
    F: Fn(&mut Selection, bool),
{
    if estimated_input(parts, selected, counter) > budget.input_limit {
        set_selected(selected, false);
    }
}

fn select_raw_priority<T, M>(
    parts: &ContextParts,
    priority: RawContextPriority,
    budget: EffectiveBudget,
    counter: &ContextCounter<T, M>,
    selected: &mut Selection,
) where
    T: Fn(&str) -> u64,
    M: Fn(&str, &str) -> u64,
{
    for index in (0..parts.raw_segments.len()).rev() {
        if parts.raw_segments[index].priority != priority {
            continue;
        }
        selected.raw_segments[index] = true;
        if estimated_input(parts, selected, counter) > budget.input_limit {
            selected.raw_segments[index] = false;
        }
    }
}

fn estimated_input<T, M>(
    parts: &ContextParts,
    selected: &Selection,
    counter: &ContextCounter<T, M>,
) -> u64
where
    T: Fn(&str) -> u64,
    M: Fn(&str, &str) -> u64,
{
    let mut total = counter
        .count_message("user", &parts.current_user)
        .saturating_add(parts.tool_protocol_tokens);
    let preamble = assembled_preamble(parts, selected);
    if !preamble.is_empty() {
        total = total.saturating_add(counter.count_message("system", &preamble));
    }

    if selected.tool_history
        && let Some(tool_history) = parts.tool_history.as_deref()
    {
        total = total.saturating_add(counter.count_message("system", tool_history));
    }
    if selected.rolling_summary
        && let Some(summary) = parts.rolling_summary.as_deref()
    {
        total = total.saturating_add(counter.count_message("system", summary));
    }
    for (segment, is_selected) in parts.raw_segments.iter().zip(&selected.raw_segments) {
        if !is_selected {
            continue;
        }
        for message in &segment.messages {
            total = total.saturating_add(counter.count_message(&message.role, &message.content));
        }
    }
    total
}

fn assembled_preamble(parts: &ContextParts, selected: &Selection) -> String {
    let mut sections = vec![parts.persona_guidance.as_str()];
    if selected.structured_profile
        && let Some(profile) = parts.structured_profile.as_deref()
    {
        sections.push(profile);
    }
    if selected.profile_extras
        && let Some(extras) = parts.profile_extras.as_deref()
    {
        sections.push(extras);
    }
    if selected.memory_hint
        && let Some(memory_hint) = parts.memory_hint.as_deref()
    {
        sections.push(memory_hint);
    }
    if selected.plan_snapshot
        && let Some(snapshot) = parts.plan_snapshot.as_deref()
    {
        sections.push(snapshot);
    }
    sections
        .into_iter()
        .filter(|section| !section.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn assembled_history(
    parts: &ContextParts,
    selected: &Selection,
) -> Result<Vec<Message>, DomainError> {
    let mut history = Vec::new();
    if selected.tool_history
        && let Some(tool_history) = parts.tool_history.as_deref()
    {
        history.push(Message::system(tool_history));
    }
    if selected.rolling_summary
        && let Some(summary) = parts.rolling_summary.as_deref()
    {
        history.push(Message::system(summary));
    }
    for (segment, is_selected) in parts.raw_segments.iter().zip(&selected.raw_segments) {
        if !is_selected {
            continue;
        }
        for message in &segment.messages {
            history.push(message.to_message()?);
        }
    }
    Ok(history)
}

#[cfg(test)]
mod tests {
    use super::{
        ContextCounter, ContextParts, RawContextMessage, RawContextPriority, RawContextSegment,
        build_context,
    };
    use crate::context::tokens::ContextBudget;
    use domain::error::DomainError;
    use rig_core::completion::Message;

    fn words(text: &str) -> u64 {
        text.split_whitespace().count() as u64
    }

    fn message_words(_role: &str, content: &str) -> u64 {
        words(content)
    }

    fn framed_message_words(_role: &str, content: &str) -> u64 {
        words(content).saturating_add(2)
    }

    type TestCounter = ContextCounter<fn(&str) -> u64, fn(&str, &str) -> u64>;

    fn counter() -> TestCounter {
        ContextCounter::new(words, message_words)
    }

    fn framed_counter() -> TestCounter {
        ContextCounter::new(words, framed_message_words)
    }

    fn budget(input_limit: u64) -> ContextBudget {
        ContextBudget {
            window: input_limit + 12,
            output_reserve: 8,
            safety_margin: 4,
            input_limit,
        }
    }

    fn parts() -> ContextParts {
        ContextParts {
            current_user: "current".into(),
            persona_guidance: "persona".into(),
            tool_protocol_tokens: 0,
            ..ContextParts::default()
        }
    }

    fn pair(priority: RawContextPriority, label: &str) -> RawContextSegment {
        RawContextSegment::new(
            priority,
            vec![
                RawContextMessage::user(format!("{label}-user")),
                RawContextMessage::assistant(format!("{label}-assistant")),
            ],
        )
    }

    #[test]
    fn rejects_a_current_message_that_cannot_fit_without_truncation() {
        let mut parts = parts();
        parts.current_user = "one two three".into();

        let error = build_context(parts, budget(3), &counter()).unwrap_err();

        match error {
            DomainError::Validation(message) => assert!(message.contains("消息过长")),
            other => panic!("unexpected error: {other:?}"),
        }
    }

    #[test]
    fn mandatory_system_preamble_framing_obeys_the_exact_boundary() {
        let exact = build_context(parts(), budget(6), &framed_counter()).unwrap();
        assert_eq!(exact.estimated_input_tokens, 6);

        let error = build_context(parts(), budget(5), &framed_counter()).unwrap_err();
        assert!(matches!(
            error,
            DomainError::Validation(message) if message.contains("消息过长")
        ));
    }

    #[test]
    fn empty_preamble_does_not_add_system_message_framing() {
        let mut parts = parts();
        parts.persona_guidance.clear();

        let built = build_context(parts, budget(3), &framed_counter()).unwrap();

        assert!(built.preamble.is_empty());
        assert_eq!(built.estimated_input_tokens, 3);
    }

    #[test]
    fn optional_preamble_packing_counts_the_assembled_system_message() {
        let mut with_snapshot = parts();
        with_snapshot.plan_snapshot = Some("snapshot".into());

        let exact = build_context(with_snapshot.clone(), budget(7), &framed_counter()).unwrap();
        assert!(exact.preamble.contains("snapshot"));
        assert_eq!(exact.estimated_input_tokens, 7);

        let short = build_context(with_snapshot, budget(6), &framed_counter()).unwrap();
        assert_eq!(short.preamble, "persona");
        assert_eq!(short.estimated_input_tokens, 6);
    }

    #[test]
    fn invalid_raw_role_errors_even_when_the_segment_would_be_evicted() {
        let mut parts = parts();
        parts.raw_segments = vec![RawContextSegment::new(
            RawContextPriority::Older,
            vec![RawContextMessage {
                role: "tool".into(),
                content: "invalid".into(),
            }],
        )];

        let error = build_context(parts, budget(2), &counter()).unwrap_err();

        assert!(matches!(
            error,
            DomainError::Validation(message)
                if message == "unsupported raw context role: tool"
        ));
    }

    #[test]
    fn selects_newest_pairs_first_but_emits_selected_raw_messages_chronologically() {
        let mut parts = parts();
        parts.raw_segments = vec![
            pair(RawContextPriority::Newest, "first"),
            pair(RawContextPriority::Newest, "second"),
            pair(RawContextPriority::Newest, "third"),
        ];

        let built = build_context(parts, budget(6), &counter()).unwrap();

        assert_eq!(
            built.chat_history,
            vec![
                Message::user("second-user"),
                Message::assistant("second-assistant"),
                Message::user("third-user"),
                Message::assistant("third-assistant"),
            ]
        );
        assert_eq!(built.raw_messages_evicted, 2);
        assert!(built.summary_refresh_required);
    }

    #[test]
    fn exact_boundary_fits_and_one_token_less_evicts_the_whole_pair() {
        let mut exact_parts = parts();
        exact_parts.raw_segments = vec![pair(RawContextPriority::Newest, "only")];
        let exact = build_context(exact_parts.clone(), budget(4), &counter()).unwrap();
        assert_eq!(exact.chat_history.len(), 2);
        assert_eq!(exact.estimated_input_tokens, 4);

        let short = build_context(exact_parts, budget(3), &counter()).unwrap();
        assert!(short.chat_history.is_empty());
        assert_eq!(short.raw_messages_evicted, 2);
    }

    #[test]
    fn eviction_order_matches_priority_and_final_model_layer_order() {
        let mut parts = parts();
        parts.plan_snapshot = Some("snapshot".into());
        parts.raw_segments = vec![
            pair(RawContextPriority::Older, "old"),
            pair(RawContextPriority::Newest, "new"),
        ];
        parts.structured_profile = Some("profile".into());
        parts.rolling_summary = Some("summary".into());
        parts.tool_history = Some("tools".into());
        parts.profile_extras = Some("extras".into());
        parts.memory_hint = Some("memory".into());

        let built = build_context(parts, budget(8), &counter()).unwrap();

        assert_eq!(built.preamble, "persona\n\nprofile\n\nsnapshot");
        assert_eq!(
            built.chat_history,
            vec![
                Message::system("tools"),
                Message::system("summary"),
                Message::user("new-user"),
                Message::assistant("new-assistant"),
            ]
        );
        assert_eq!(built.raw_messages_evicted, 2);
    }

    #[test]
    fn oversized_snapshot_is_omitted_without_overflowing_the_request() {
        let mut parts = parts();
        parts.plan_snapshot = Some("large snapshot cannot fit".into());

        let built = build_context(parts, budget(3), &counter()).unwrap();

        assert!(!built.preamble.contains("snapshot"));
        assert!(
            built.estimated_input_tokens + built.max_output_tokens + built.safety_margin
                <= built.window
        );
    }

    #[test]
    fn skipped_large_optional_segment_leaves_room_for_lower_priority_content() {
        let mut parts = parts();
        parts.plan_snapshot = Some("far too large snapshot".into());
        parts.structured_profile = Some("profile".into());
        parts.memory_hint = Some("memory".into());

        let built = build_context(parts, budget(4), &counter()).unwrap();

        assert_eq!(built.preamble, "persona\n\nprofile\n\nmemory");
        assert_eq!(built.estimated_input_tokens, 4);
    }

    #[test]
    fn raw_eviction_exposes_count_and_summary_refresh_marker() {
        let mut parts = parts();
        parts.raw_segments = vec![pair(RawContextPriority::Older, "old")];

        let built = build_context(parts, budget(2), &counter()).unwrap();

        assert_eq!(built.raw_messages_evicted, 2);
        assert!(built.summary_refresh_required);
    }

    #[test]
    fn estimated_input_output_and_margin_never_exceed_the_window() {
        let mut parts = parts();
        parts.tool_protocol_tokens = 2;
        parts.plan_snapshot = Some("snapshot".into());
        parts.structured_profile = Some("profile".into());

        let built = build_context(parts, budget(6), &counter()).unwrap();

        assert_eq!(built.max_output_tokens, 8);
        assert_eq!(built.safety_margin, 4);
        assert_eq!(built.window, 18);
        assert!(
            built.estimated_input_tokens + built.max_output_tokens + built.safety_margin
                <= built.window
        );
    }

    #[test]
    fn repeated_builds_are_deterministic() {
        let mut parts = parts();
        parts.plan_snapshot = Some("snapshot".into());
        parts.raw_segments = vec![pair(RawContextPriority::Newest, "new")];
        parts.structured_profile = Some("profile".into());
        parts.rolling_summary = Some("summary".into());
        parts.tool_history = Some("tools".into());
        parts.profile_extras = Some("extras".into());
        parts.memory_hint = Some("memory".into());

        let first = build_context(parts.clone(), budget(32), &counter()).unwrap();
        for _ in 0..16 {
            assert_eq!(
                build_context(parts.clone(), budget(32), &counter()).unwrap(),
                first
            );
        }
    }
}
