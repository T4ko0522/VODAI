-- Down migration: 00030_handle_new_user_unique_violation
-- Rolls back: handle_new_user() を 00030 適用前（00002 で定義された）
--             unique_violation リトライなしの実装へ CREATE OR REPLACE で戻す。
--
-- 注意:
--   関数は CREATE OR REPLACE で旧バージョンに戻すだけなので、トリガー
--   on_auth_user_created（00002 で作成）は維持され、DROP は不要。
--   巻き戻し後は user_name 衝突時にサインアップが失敗し得る挙動に戻る。
--   データ消失はない。

BEGIN;

-- 00002 で定義していた元の handle_new_user() に復元する。
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, user_name, display_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(NEW.raw_user_meta_data->>'user_name', ''),
      NULLIF(NEW.raw_user_meta_data->>'username', ''),
      split_part(NEW.email, '@', 1) || '_' || substr(replace(NEW.id::text, '-', ''), 1, 8)
    ),
    COALESCE(
      NULLIF(NEW.raw_user_meta_data->>'user_name', ''),
      NULLIF(NEW.raw_user_meta_data->>'username', ''),
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name'
    ),
    NEW.raw_user_meta_data->>'avatar_url'
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION handle_new_user() IS
  'Automatically creates a profile when a new user signs up';

COMMIT;
