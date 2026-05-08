-- Migration: 00030_handle_new_user_unique_violation
-- Description: handle_new_user は unique_violation を捕捉せず、user_name の
--              衝突で auth.users INSERT 全体がロールバックされてサインアップが
--              失敗する経路があった。例外を握って suffix 付き user_name で
--              再試行する。
-- Reference: docs/review/code-review-round2-2026-05-08.md IM-D1

CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  base_user_name text;
  candidate_user_name text;
  display_name_value text;
  attempt int;
BEGIN
  base_user_name := COALESCE(
    NULLIF(NEW.raw_user_meta_data->>'user_name', ''),
    NULLIF(NEW.raw_user_meta_data->>'username', ''),
    split_part(NEW.email, '@', 1) || '_' || substr(replace(NEW.id::text, '-', ''), 1, 8)
  );
  display_name_value := COALESCE(
    NULLIF(NEW.raw_user_meta_data->>'user_name', ''),
    NULLIF(NEW.raw_user_meta_data->>'username', ''),
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name'
  );

  -- 衝突時はランダム suffix を足して最大 5 回までリトライする。
  -- 5 回失敗した場合は最後の例外を伝播させ、サインアップ失敗として扱う
  -- （無限リトライにすると user_name 空間枯渇時に固まる）。
  candidate_user_name := base_user_name;
  attempt := 0;
  LOOP
    BEGIN
      INSERT INTO public.profiles (id, user_name, display_name, avatar_url)
      VALUES (
        NEW.id,
        candidate_user_name,
        display_name_value,
        NEW.raw_user_meta_data->>'avatar_url'
      );
      RETURN NEW;
    EXCEPTION
      WHEN unique_violation THEN
        attempt := attempt + 1;
        IF attempt >= 5 THEN
          RAISE;
        END IF;
        candidate_user_name := base_user_name || '_' || substr(md5(random()::text), 1, 6);
    END;
  END LOOP;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION handle_new_user() IS
  'auth.users INSERT 時に profiles を自動作成。user_name 衝突は最大 5 回 suffix リトライ';
