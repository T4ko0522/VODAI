-- Migration: 00010_usage_and_audit
-- Description: Create usage_events and audit_logs tables

-- =============================================================================
-- TABLE: usage_events
-- =============================================================================

CREATE TABLE usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NULL REFERENCES projects(id) ON DELETE SET NULL,
  type usage_type NOT NULL,
  amount bigint NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}',
  platform platform NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  -- Constraints
  CONSTRAINT usage_events_amount_check CHECK (amount >= 0)
);

-- Comments
COMMENT ON TABLE usage_events IS 'Usage tracking for billing and analytics';
COMMENT ON COLUMN usage_events.type IS 'Type: llm_tokens, render_seconds, storage_bytes, egress_bytes';
COMMENT ON COLUMN usage_events.amount IS 'Usage amount (tokens, seconds, bytes, etc.)';
COMMENT ON COLUMN usage_events.meta IS 'Additional metadata about the usage event';
COMMENT ON COLUMN usage_events.platform IS 'Source platform: web, api, worker';

-- =============================================================================
-- INDEXES: usage_events
-- =============================================================================

-- RLS optimization
CREATE INDEX usage_events_user_id_idx ON usage_events (user_id);

-- User usage ordered by time
CREATE INDEX usage_events_user_created_idx ON usage_events (user_id, created_at DESC);

-- User usage by type
CREATE INDEX usage_events_user_type_created_idx ON usage_events (user_id, type, created_at DESC);

-- BRIN index for time-series data (100x smaller than B-tree)
CREATE INDEX usage_events_created_brin_idx ON usage_events USING BRIN (created_at);

-- =============================================================================
-- ROW LEVEL SECURITY: usage_events
-- =============================================================================

ALTER TABLE usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_events FORCE ROW LEVEL SECURITY;

CREATE POLICY usage_events_select ON usage_events
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY usage_events_insert ON usage_events
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

-- Note: Users typically should not update/delete usage events
-- Workers use service role to insert usage events

-- =============================================================================
-- TABLE: audit_logs
-- =============================================================================

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor actor_type NOT NULL,
  action text NOT NULL,
  entity_table text NOT NULL,
  entity_id uuid NOT NULL,
  diff jsonb NOT NULL DEFAULT '{}',
  ip_address inet NULL,
  user_agent text NULL,
  request_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Comments
COMMENT ON TABLE audit_logs IS 'Audit trail for important operations';
COMMENT ON COLUMN audit_logs.actor IS 'Who performed the action: user, system, worker';
COMMENT ON COLUMN audit_logs.action IS 'Action performed (create, update, delete, etc.)';
COMMENT ON COLUMN audit_logs.entity_table IS 'Table name of the affected entity';
COMMENT ON COLUMN audit_logs.entity_id IS 'Primary key of the affected entity';
COMMENT ON COLUMN audit_logs.diff IS 'JSON diff of changes (before/after)';
COMMENT ON COLUMN audit_logs.ip_address IS 'Client IP address for security auditing';
COMMENT ON COLUMN audit_logs.user_agent IS 'Client user agent string';
COMMENT ON COLUMN audit_logs.request_id IS 'Request correlation ID';

-- =============================================================================
-- INDEXES: audit_logs
-- =============================================================================

-- RLS optimization (for admin queries via service role)
CREATE INDEX audit_logs_user_id_idx ON audit_logs (user_id);

-- User audit trail
CREATE INDEX audit_logs_user_created_idx ON audit_logs (user_id, created_at DESC);

-- Entity lookup
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_table, entity_id);

-- BRIN index for time-series data
CREATE INDEX audit_logs_created_brin_idx ON audit_logs USING BRIN (created_at);

-- =============================================================================
-- ROW LEVEL SECURITY: audit_logs (SPECIAL)
-- =============================================================================

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;

-- Users can only INSERT audit logs (not read, update, or delete their own)
-- Admin access is via service role only
CREATE POLICY audit_logs_insert ON audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

-- No SELECT/UPDATE/DELETE policies for regular users
-- This ensures audit logs are immutable from the user's perspective
-- Admins access via service role which bypasses RLS
