-- Migration: 00009_preference_profiles
-- Description: Create preference_profiles table (user preference memory)

-- =============================================================================
-- TABLE: preference_profiles
-- =============================================================================

CREATE TABLE preference_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scope preference_scope NOT NULL,
  project_id uuid NULL REFERENCES projects(id) ON DELETE CASCADE,
  title text NOT NULL,
  content text NOT NULL,
  tags text[] NOT NULL DEFAULT '{}',
  key text NULL,
  value jsonb NULL,
  weight real NOT NULL DEFAULT 1.0,
  source preference_source NOT NULL,
  evidence jsonb NOT NULL DEFAULT '{}',
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Constraints
  CONSTRAINT preference_profiles_weight_check CHECK (weight > 0),
  CONSTRAINT preference_profiles_scope_project_check CHECK (
    (scope = 'user' AND project_id IS NULL) OR
    (scope = 'project' AND project_id IS NOT NULL)
  ),
  CONSTRAINT preference_profiles_deleted_at_check CHECK (
    deleted_at IS NULL OR deleted_at > created_at
  )
);

-- Comments
COMMENT ON TABLE preference_profiles IS 'User preference memory for LLM context injection';
COMMENT ON COLUMN preference_profiles.scope IS 'Scope: user-level or project-level preference';
COMMENT ON COLUMN preference_profiles.title IS 'One-line summary of the preference';
COMMENT ON COLUMN preference_profiles.content IS 'Detailed description of the preference';
COMMENT ON COLUMN preference_profiles.tags IS 'Tags for UI filtering';
COMMENT ON COLUMN preference_profiles.key IS 'Structured key (e.g., subtitle.font_family, editing.pace)';
COMMENT ON COLUMN preference_profiles.value IS 'Structured value as JSON';
COMMENT ON COLUMN preference_profiles.weight IS 'Priority/strength of preference (must be positive)';
COMMENT ON COLUMN preference_profiles.source IS 'Origin: chat, accept_reject, manual, system';
COMMENT ON COLUMN preference_profiles.evidence IS 'Supporting data (conversation IDs, operation history)';

-- =============================================================================
-- INDEXES
-- =============================================================================

-- RLS optimization
CREATE INDEX preference_profiles_user_id_idx ON preference_profiles (user_id);

-- User preferences by scope
CREATE INDEX preference_profiles_user_scope_idx ON preference_profiles (user_id, scope);

-- Project preferences
CREATE INDEX preference_profiles_project_id_idx ON preference_profiles (project_id)
  WHERE project_id IS NOT NULL;

-- Active preferences (not soft-deleted)
CREATE INDEX preference_profiles_active_idx ON preference_profiles (user_id, is_deleted)
  WHERE is_deleted = false;

-- =============================================================================
-- TRIGGERS
-- =============================================================================

CREATE TRIGGER preference_profiles_updated_at
  BEFORE UPDATE ON preference_profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================

ALTER TABLE preference_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE preference_profiles FORCE ROW LEVEL SECURITY;

CREATE POLICY preference_profiles_select ON preference_profiles
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY preference_profiles_insert ON preference_profiles
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY preference_profiles_update ON preference_profiles
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY preference_profiles_delete ON preference_profiles
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
