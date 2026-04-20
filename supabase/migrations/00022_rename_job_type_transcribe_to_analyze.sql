-- Migration: 00022_rename_job_type_transcribe_to_analyze
-- Description: Rename job_type ENUM value 'transcribe' -> 'analyze'.
--              The value now covers the combined analysis pipeline
--              (transcription + emotion detection + scene detection
--              + silence detection + highlight extraction), so the
--              ENUM label should reflect the broader responsibility.

ALTER TYPE job_type RENAME VALUE 'transcribe' TO 'analyze';

COMMENT ON TABLE render_jobs IS 'Job queue for render, analyze, plan, codegen tasks';
