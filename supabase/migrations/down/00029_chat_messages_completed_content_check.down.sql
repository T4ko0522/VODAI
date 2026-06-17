-- Down migration: 00029_chat_messages_completed_content_check
-- Rolls back: status='completed' のレコードに content / content_storage_key の
--             いずれかを必須化していた CHECK 制約を削除する。
--
-- 注意:
--   この down で DB 層の防御が外れ、content も content_storage_key も NULL の
--   completed レコードを書き込めるようになる（00029 が防いでいたバグ経路が再開）。
--   データ消失はない。

BEGIN;

-- 1. CHECK 制約削除
ALTER TABLE chat_messages
  DROP CONSTRAINT IF EXISTS chat_messages_completed_content_check;

-- 2. 検証
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chat_messages_completed_content_check'
  ) THEN
    RAISE EXCEPTION 'rollback failed: constraint chat_messages_completed_content_check still exists';
  END IF;
END $$;

COMMIT;
