-- Migration: 00001_enums_and_triggers
-- Description: Create all ENUM types and common trigger functions

-- =============================================================================
-- ENUM TYPES
-- =============================================================================

-- Asset types
CREATE TYPE asset_type AS ENUM ('video', 'audio', 'image');

-- Asset status (state machine)
CREATE TYPE asset_status AS ENUM ('uploaded', 'processing', 'ready', 'failed');

-- Job types
CREATE TYPE job_type AS ENUM ('render', 'transcribe', 'plan', 'codegen');

-- Job status (state machine)
CREATE TYPE job_status AS ENUM (
  'queued',
  'running',
  'uploading',
  'done',
  'failed',
  'cancel_requested',
  'cancelled'
);

-- Code artifact kinds
CREATE TYPE code_kind AS ENUM ('preset', 'generated', 'manual');

-- Artifact formats
CREATE TYPE artifact_format AS ENUM ('tsx', 'json', 'md', 'zip');

-- Platform types
CREATE TYPE platform AS ENUM ('web', 'api', 'worker');

-- Project status
CREATE TYPE project_status AS ENUM ('active', 'archived');

-- Output kinds for render outputs
CREATE TYPE output_kind AS ENUM ('mp4', 'thumbnail', 'logs');

-- Transcript formats
CREATE TYPE transcript_format AS ENUM ('srt', 'vtt', 'ass', 'json');

-- Preference scope
CREATE TYPE preference_scope AS ENUM ('user', 'project');

-- Preference source
CREATE TYPE preference_source AS ENUM ('chat', 'accept_reject', 'manual', 'system');

-- Actor types for audit logs
CREATE TYPE actor_type AS ENUM ('user', 'system', 'worker');

-- Usage event types
CREATE TYPE usage_type AS ENUM ('llm_tokens', 'render_seconds', 'storage_bytes', 'egress_bytes');

-- =============================================================================
-- COMMON TRIGGER FUNCTIONS
-- =============================================================================

-- Auto-update updated_at column
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Comment for documentation
COMMENT ON FUNCTION update_updated_at_column() IS
  'Automatically updates the updated_at column to current timestamp on UPDATE';
