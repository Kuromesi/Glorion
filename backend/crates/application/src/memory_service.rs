use std::sync::Arc;

use domain::error::DomainError;
use domain::user_memory::{
    Memory, MemoryCategory, SaveMemoryRequest, TravelProfile, UpdateMemoryRequest,
    UpsertProfileRequest,
};
use uuid::Uuid;

use crate::ports::{MemoryRepository, MemorySearch, TravelProfileRepository};

#[derive(Clone)]
pub struct MemoryService {
    profile_repo: Arc<dyn TravelProfileRepository>,
    memory_repo: Arc<dyn MemoryRepository>,
    memory_search: Arc<dyn MemorySearch>,
}

/// 新记忆是否与已存记忆重复：内容互相子串包含，或 tag 集合有交集。
pub fn is_duplicate(new_content: &str, new_tags: &[String], existing: &[Memory]) -> bool {
    let nc = new_content.trim();
    existing.iter().any(|m| {
        let sub = m.content.contains(nc) || nc.contains(m.content.trim());
        let tag_overlap =
            !new_tags.is_empty() && new_tags.iter().any(|t| m.tags.iter().any(|e| e == t));
        sub || tag_overlap
    })
}

/// 会话后抽取的节流启发式：足够长且带陈述线索、非纯疑问，才值得抽取。
pub fn is_statement_worthy(text: &str) -> bool {
    let t = text.trim();
    if t.chars().count() < 6 {
        return false;
    }
    if t.ends_with('?') || t.ends_with('？') {
        return false;
    }
    const CUES: [&str; 8] = ["我", "喜欢", "不吃", "不爱", "通常", "一般", "偏好", "讨厌"];
    CUES.iter().any(|c| t.contains(c))
}

impl MemoryService {
    pub fn new(
        profile_repo: Arc<dyn TravelProfileRepository>,
        memory_repo: Arc<dyn MemoryRepository>,
        memory_search: Arc<dyn MemorySearch>,
    ) -> Self {
        Self {
            profile_repo,
            memory_repo,
            memory_search,
        }
    }

    pub async fn get_profile(&self, user_id: Uuid) -> Result<Option<TravelProfile>, DomainError> {
        self.profile_repo.get(user_id).await
    }

    pub async fn upsert_profile(
        &self,
        user_id: Uuid,
        patch: &UpsertProfileRequest,
    ) -> Result<TravelProfile, DomainError> {
        self.profile_repo.upsert(user_id, patch).await
    }

    pub async fn save_memory(
        &self,
        user_id: Uuid,
        req: &SaveMemoryRequest,
        source: &str,
        confidence: f32,
    ) -> Result<Memory, DomainError> {
        let category = MemoryCategory::from_str(&req.category)
            .ok_or_else(|| DomainError::Validation("invalid category".into()))?;
        self.memory_repo
            .save(
                user_id,
                category.as_str(),
                &req.content,
                &req.tags,
                source,
                confidence,
            )
            .await
    }

    pub async fn list_memories(
        &self,
        user_id: Uuid,
        category: Option<MemoryCategory>,
    ) -> Result<Vec<Memory>, DomainError> {
        self.memory_repo.list_by_user(user_id, category).await
    }

    pub async fn count(&self, user_id: Uuid) -> Result<i64, DomainError> {
        self.memory_repo.count_by_user(user_id).await
    }

    pub async fn update_memory(
        &self,
        id: Uuid,
        user_id: Uuid,
        req: &UpdateMemoryRequest,
    ) -> Result<Memory, DomainError> {
        self.memory_repo
            .update(id, user_id, &req.content, &req.tags)
            .await
    }

    pub async fn delete_memory(&self, id: Uuid, user_id: Uuid) -> Result<(), DomainError> {
        self.memory_repo.delete(id, user_id).await
    }

    pub async fn recall(
        &self,
        user_id: Uuid,
        query: &str,
        categories: Option<Vec<MemoryCategory>>,
        limit: i64,
    ) -> Result<Vec<Memory>, DomainError> {
        self.memory_search
            .search(user_id, query, categories, limit)
            .await
    }

    /// 抽取时用：保存前先拉现有记忆做去重，重复则跳过（返回 None）。
    pub async fn save_if_new(
        &self,
        user_id: Uuid,
        req: &SaveMemoryRequest,
        confidence: f32,
    ) -> Result<Option<Memory>, DomainError> {
        let existing = self.memory_repo.list_by_user(user_id, None).await?;
        if is_duplicate(&req.content, &req.tags, &existing) {
            return Ok(None);
        }
        Ok(Some(
            self.save_memory(user_id, req, "ai_extracted", confidence)
                .await?,
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use domain::user_memory::Memory;

    fn mem(content: &str, tags: &[&str]) -> Memory {
        Memory {
            id: uuid::Uuid::nil(),
            user_id: uuid::Uuid::nil(),
            category: "preference".into(),
            content: content.into(),
            tags: tags.iter().map(|s| s.to_string()).collect(),
            source: "ai_extracted".into(),
            confidence: 0.8,
            created_at: chrono::Utc::now(),
            updated_at: chrono::Utc::now(),
        }
    }

    #[test]
    fn duplicate_by_substring_or_tag_overlap() {
        let existing = vec![mem("喜欢小众、人少的地点", &["小众"])];
        // 子串包含 -> 重复
        assert!(is_duplicate("喜欢小众", &[], &existing));
        // tag 重叠 -> 重复
        assert!(is_duplicate("完全不同的话", &["小众".into()], &existing));
        // 都不重叠 -> 非重复
        assert!(!is_duplicate("喜欢海边日出", &["海边".into()], &existing));
    }

    #[test]
    fn statement_worthy_filters_short_and_questions() {
        assert!(!is_statement_worthy("好的")); // 太短
        assert!(!is_statement_worthy("有什么推荐吗？")); // 疑问
        assert!(is_statement_worthy("我通常不吃海鲜，也不爱早起。")); // 陈述含线索
    }
}
