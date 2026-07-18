-- Down migration: 00033_projects_trash_auto_cleanup
-- Description: ゴミ箱と自動削除ジョブを撤去し、archived へ戻す

BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'cleanup-trashed-projects'
  ) THEN
    PERFORM cron.unschedule('cleanup-trashed-projects');
  END IF;
END;
$$;

DROP INDEX IF EXISTS public.projects_trash_cleanup_idx;

ALTER TABLE public.projects
  ALTER COLUMN status DROP DEFAULT;

ALTER TYPE project_status RENAME TO project_status_trash;
CREATE TYPE project_status AS ENUM ('active', 'archived');

ALTER TABLE public.projects
  ALTER COLUMN status TYPE project_status
  USING (
    CASE status::text
      WHEN 'trash' THEN 'archived'::project_status
      ELSE status::text::project_status
    END
  );

ALTER TABLE public.projects
  ALTER COLUMN status SET DEFAULT 'active';

DROP TYPE project_status_trash;

COMMENT ON COLUMN public.projects.deleted_at IS 'Soft delete timestamp';

COMMIT;
