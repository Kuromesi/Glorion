use std::collections::HashMap;

use crate::plan_point::PlanPoint;

/// Distinct cities of a plan's points, ordered by point count desc then first
/// appearance. Points with an empty/whitespace `city` are excluded. `[0]` is the
/// primary city.
pub fn derive_cities(points: &[PlanPoint]) -> Vec<String> {
    let mut order: Vec<String> = Vec::new();
    let mut counts: HashMap<String, usize> = HashMap::new();
    for p in points {
        let Some(raw) = p.city.as_deref() else {
            continue;
        };
        let city = raw.trim();
        if city.is_empty() {
            continue;
        }
        if !counts.contains_key(city) {
            order.push(city.to_string());
        }
        *counts.entry(city.to_string()).or_insert(0) += 1;
    }
    // Stable sort keeps first-appearance order for equal counts.
    order.sort_by(|a, b| counts[b].cmp(&counts[a]));
    order
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan_point::PlanPoint;
    use chrono::Utc;
    use rust_decimal::Decimal;
    use uuid::Uuid;

    fn pt(city: Option<&str>) -> PlanPoint {
        PlanPoint {
            id: Uuid::new_v4(),
            plan_id: Uuid::new_v4(),
            day_index: 1,
            sort_order: 0,
            name: "p".into(),
            address: None,
            amap_poi_id: None,
            city: city.map(|c| c.to_string()),
            point_type: None,
            longitude: Decimal::new(0, 0),
            latitude: Decimal::new(0, 0),
            stay_minutes: None,
            tags: vec![],
            photos: vec![],
            note: None,
            resource_version: 1,
            created_by: Uuid::new_v4(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    #[test]
    fn derives_ordered_deduped_cities() {
        // 上海 x2, 杭州 x1, 一个 None, 一个空白 → ["上海", "杭州"]
        let points = vec![
            pt(Some("杭州")),
            pt(Some("上海")),
            pt(Some("上海")),
            pt(None),
            pt(Some("  ")),
        ];
        assert_eq!(
            derive_cities(&points),
            vec!["上海".to_string(), "杭州".to_string()]
        );
    }

    #[test]
    fn empty_when_no_cities() {
        assert_eq!(derive_cities(&[pt(None)]), Vec::<String>::new());
    }
}
