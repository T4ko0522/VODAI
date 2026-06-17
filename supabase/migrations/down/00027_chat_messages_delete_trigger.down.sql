-- Down migration: 00027_chat_messages_delete_trigger
-- Rolls back: chat_messages AFTER DELETE トリガーと同期関数を削除する。
--
-- 注意:
--   この down を適用すると、chat_messages の DELETE 時に
--   conversations.message_count が減算されなくなり、00027 が修正した
--   不整合が再発する。巻き戻し後はカウンタが実体とズレる可能性がある点に注意。
--   構造的な破壊（データ消失）はない。

BEGIN;

-- 1. トリガー削除
DROP TRIGGER IF EXISTS chat_messages_after_delete ON chat_messages;

-- 2. 関数削除
DROP FUNCTION IF EXISTS chat_messages_sync_conversation_delete();

-- 3. 検証
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'chat_messages_after_delete'
  ) THEN
    RAISE EXCEPTION 'rollback failed: trigger chat_messages_after_delete still exists';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc
    WHERE proname = 'chat_messages_sync_conversation_delete'
  ) THEN
    RAISE EXCEPTION 'rollback failed: function chat_messages_sync_conversation_delete still exists';
  END IF;
END $$;

COMMIT;
