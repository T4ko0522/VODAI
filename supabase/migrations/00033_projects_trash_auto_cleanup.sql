-- Migration: 00033_projects_trash_auto_cleanup
-- Description: アーカイブをゴミ箱へ移行し、7日経過後に自動削除する

-- 既存の archived レコードをゴミ箱へ移し、enum から archived を取り除く。
-- PostgreSQL の enum は値を直接削除できないため、型を作り直す。
ALTER TABLE public.projects
  ALTER COLUMN status DROP DEFAULT;

ALTER TYPE project_status RENAME TO project_status_legacy;
CREATE TYPE project_status AS ENUM ('active', 'trash');

ALTER TABLE public.projects
  ALTER COLUMN status TYPE project_status
  USING (
    CASE status::text
      WHEN 'archived' THEN 'trash'::project_status
      ELSE status::text::project_status
    END
  );

ALTER TABLE public.projects
  ALTER COLUMN status SET DEFAULT 'active';

DROP TYPE project_status_legacy;

COMMENT ON COLUMN public.projects.deleted_at IS 'ゴミ箱へ移動した日時。7日経過後に自動削除される';

CREATE INDEX IF NOT EXISTS projects_trash_cleanup_idx
  ON public.projects (deleted_at)
  WHERE status = 'trash' AND deleted_at IS NOT NULL;

CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'cleanup-trashed-projects'
  ) THEN
    PERFORM cron.unschedule('cleanup-trashed-projects');
  END IF;
END;
$$;

SELECT cron.schedule(
  'cleanup-trashed-projects',
  '0 * * * *',
  $$DELETE FROM public.projects
    WHERE status = 'trash'::project_status
      AND deleted_at IS NOT NULL
      AND deleted_at <= now() - interval '7 days'$$
);
