-- Migration: 00007_transcripts_and_segments
-- Description: Create transcripts and subtitle_segments tables

-- =============================================================================
-- TABLE: transcripts
-- =============================================================================

CREATE TABLE transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL UNIQUE REFERENCES assets(id) ON DELETE CASCADE,
  format transcript_format NOT NULL DEFAULT 'srt',
  language text NULL,
  object_key_srt text NULL,
  srt_bytes bigint NULL,
  model text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Constraints
  CONSTRAINT transcripts_srt_bytes_check CHECK (srt_bytes IS NULL OR srt_bytes >= 0),
  CONSTRAINT transcripts_object_bytes_consistency CHECK (
    (object_key_srt IS NULL AND srt_bytes IS NULL) OR
    (object_key_srt IS NOT NULL AND srt_bytes IS NOT NULL)
  )
);

-- Comments
COMMENT ON TABLE transcripts IS 'Whisper transcription results';
COMMENT ON COLUMN transcripts.asset_id IS 'One transcript per asset (unique constraint)';
COMMENT ON COLUMN transcripts.format IS 'Output format: srt, vtt, ass, json';
COMMENT ON COLUMN transcripts.language IS 'Detected or specified language code (ja, en, etc.)';
COMMENT ON COLUMN transcripts.object_key_srt IS 'MinIO key for subtitle file';
COMMENT ON COLUMN transcripts.model IS 'Whisper model used (e.g., whisper-large-v3)';

-- =============================================================================
-- INDEXES: transcripts
-- =============================================================================

-- RLS optimization
CREATE INDEX transcripts_user_id_idx ON transcripts (user_id);

-- Project transcripts
CREATE INDEX transcripts_project_id_idx ON transcripts (project_id);

-- Asset lookup (unique already creates an index, but explicit for clarity)
CREATE INDEX transcripts_asset_id_idx ON transcripts (asset_id);

-- =============================================================================
-- TRIGGERS: transcripts
-- =============================================================================

CREATE TRIGGER transcripts_updated_at
  BEFORE UPDATE ON transcripts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY: transcripts
-- =============================================================================

ALTER TABLE transcripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE transcripts FORCE ROW LEVEL SECURITY;

CREATE POLICY transcripts_select ON transcripts
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY transcripts_insert ON transcripts
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY transcripts_update ON transcripts
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY transcripts_delete ON transcripts
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- =============================================================================
-- TABLE: subtitle_segments
-- =============================================================================

CREATE TABLE subtitle_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  transcript_id uuid NOT NULL REFERENCES transcripts(id) ON DELETE CASCADE,
  idx int NOT NULL,
  start_ms int NOT NULL,
  end_ms int NOT NULL,
  text text NOT NULL,
  confidence real NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Constraints
  CONSTRAINT subtitle_segments_idx_check CHECK (idx >= 0),
  CONSTRAINT subtitle_segments_start_check CHECK (start_ms >= 0),
  CONSTRAINT subtitle_segments_timing_check CHECK (end_ms > start_ms),
  CONSTRAINT subtitle_segments_confidence_check CHECK (
    confidence IS NULL OR (confidence >= 0.0 AND confidence <= 1.0)
  ),

  -- Unique constraint for segment ordering
  CONSTRAINT subtitle_segments_transcript_idx_unique UNIQUE (transcript_id, idx)
);

-- Comments
COMMENT ON TABLE subtitle_segments IS 'Individual subtitle segments from transcription';
COMMENT ON COLUMN subtitle_segments.idx IS 'Zero-indexed segment order within transcript';
COMMENT ON COLUMN subtitle_segments.start_ms IS 'Start time in milliseconds';
COMMENT ON COLUMN subtitle_segments.end_ms IS 'End time in milliseconds';
COMMENT ON COLUMN subtitle_segments.confidence IS 'Transcription confidence score (0.0 to 1.0)';

-- =============================================================================
-- INDEXES: subtitle_segments
-- =============================================================================

-- RLS optimization
CREATE INDEX subtitle_segments_user_id_idx ON subtitle_segments (user_id);

-- Range queries within transcript
CREATE INDEX subtitle_segments_transcript_start_idx ON subtitle_segments (transcript_id, start_ms);

-- Project-asset lookup
CREATE INDEX subtitle_segments_project_asset_idx ON subtitle_segments (project_id, asset_id);

-- =============================================================================
-- TRIGGERS: subtitle_segments
-- =============================================================================

CREATE TRIGGER subtitle_segments_updated_at
  BEFORE UPDATE ON subtitle_segments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY: subtitle_segments
-- =============================================================================

ALTER TABLE subtitle_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE subtitle_segments FORCE ROW LEVEL SECURITY;

CREATE POLICY subtitle_segments_select ON subtitle_segments
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY subtitle_segments_insert ON subtitle_segments
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY subtitle_segments_update ON subtitle_segments
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY subtitle_segments_delete ON subtitle_segments
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
