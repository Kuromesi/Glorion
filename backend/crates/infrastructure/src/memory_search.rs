use application::ports::MemorySearch;
use async_trait::async_trait;
use domain::error::DomainError;
use domain::user_memory::{Memory, MemoryCategory};
use sqlx::PgPool;
use uuid::Uuid;

use crate::memory_repo::map_memory;

pub struct KeywordMemorySearch {
    pool: PgPool,
}

impl KeywordMemorySearch {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

/// 把自由文本查询拆成关键词（供 tag 重叠与 ILIKE 用）。空白切分 + 去空。
pub(crate) fn split_terms(query: &str) -> Vec<String> {
    query
        .split_whitespace()
        .map(|t| t.trim().to_lowercase())
        .filter(|t| !t.is_empty())
        .collect()
}

#[async_trait]
impl MemorySearch for KeywordMemorySearch {
    async fn search(
        &self,
        user_id: Uuid,
        query: &str,
        categories: Option<Vec<MemoryCategory>>,
        limit: i64,
    ) -> Result<Vec<Memory>, DomainError> {
        let terms = split_terms(query);
        let cats: Option<Vec<String>> =
            categories.map(|v| v.into_iter().map(|c| c.as_str().to_string()).collect());
        // 命中规则：tags 与任一 term 重叠（&& 数组重叠）OR content ILIKE 任一 term。
        // terms 为空时退化为按最近返回。用 pattern 数组做 ILIKE ANY。
        let patterns: Vec<String> = terms.iter().map(|t| format!("%{t}%")).collect();
        let rows = sqlx::query(
            "SELECT * FROM user_memories \
             WHERE user_id = $1 \
               AND ($2::text[] IS NULL OR category = ANY($2)) \
               AND ( \
                 cardinality($3::text[]) = 0 \
                 OR tags && $3 \
                 OR content ILIKE ANY($4) \
               ) \
             ORDER BY created_at DESC \
             LIMIT $5",
        )
        .bind(user_id)
        .bind(&cats)
        .bind(&terms)
        .bind(&patterns)
        .bind(limit)
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        rows.iter().map(map_memory).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::split_terms;

    #[test]
    fn split_terms_lowercases_and_drops_empties() {
        assert_eq!(split_terms("  Kyoto  Hotel "), vec!["kyoto", "hotel"]);
        assert_eq!(split_terms(""), Vec::<String>::new());
    }
}
