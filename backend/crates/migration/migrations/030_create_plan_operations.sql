-- 030_create_plan_operations.sql
-- Persistent per-entity operation log powering per-user linear undo/redo.
-- Each row is one atomic change to one entity, grouped into a logical action by
-- action_id. before/after hold full entity snapshots (jsonb); undo restores
-- before, redo restores after.
CREATE TABLE plan_operations (
    id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id           uuid        NOT NULL REFERENCES trip_plans(id),
    action_id         uuid        NOT NULL,
    seq               bigserial   NOT NULL,
    actor_user_id     uuid        NOT NULL REFERENCES users(id),
    actor_kind        text        NOT NULL CHECK (actor_kind IN ('user', 'ai')),
    entity_type       text        NOT NULL CHECK (entity_type IN ('plan', 'point', 'connection')),
    entity_id         uuid        NOT NULL,
    op_kind           text        NOT NULL CHECK (op_kind IN ('create', 'update', 'delete')),
    before            jsonb,
    after             jsonb,
    expected_version  integer,
    status            text        NOT NULL DEFAULT 'applied'
                                  CHECK (status IN ('applied', 'undone', 'obsolete')),
    undo_seq          bigint,
    created_at        timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_plan_operations_plan ON plan_operations(plan_id);
CREATE INDEX idx_plan_operations_action ON plan_operations(action_id);
-- Undo/redo stack lookups filter by (plan, actor, status) and order by seq/undo_seq.
CREATE INDEX idx_plan_operations_undo_lookup
    ON plan_operations(plan_id, actor_user_id, status, seq);
