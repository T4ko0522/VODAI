-- Migration: 00032_preference_extraction_cursors
-- Description: Per-user watermark for chat→preference batch extraction (Phase 9 §4.1)

-- =============================================================================
-- TABLE: preference_extraction_cursors
-- =============================================================================

CREATE TABLE preference_extraction_cursors (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  -- 最後に抽出対象に含めた chat_messages.created_at。次回はこれより新しい行のみ処理。
  last_message_created_at timestamptz NOT NULL DEFAULT 'epoch',
  -- 最後にバッチを実行した時刻。同一ユーザーの実行頻度を最短1hに制限する。
  last_run_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE preference_extraction_cursors IS
  'Per-user watermark for chat→preference batch extraction';
COMMENT ON COLUMN preference_extraction_cursors.last_message_created_at IS
  '最後に抽出対象に含めた chat_messages.created_at';
COMMENT ON COLUMN preference_extraction_cursors.last_run_at IS
  '最後に嗜好抽出バッチを実行した時刻';

CREATE TRIGGER preference_extraction_cursors_updated_at
  BEFORE UPDATE ON preference_extraction_cursors
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- worker は特権ロールで接続し RLS を bypass する。Supabase クライアント経由の
-- 直接アクセスは想定しないため、RLS を有効化しポリシーは作らない (deny all)。
ALTER TABLE preference_extraction_cursors ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- INDEXES
-- =============================================================================

-- chat 抽出は (user_id, key) 単位で 1 つの active 嗜好に集約する。
-- 論理削除済み (is_deleted = true) と key IS NULL (title のみの手動嗜好) は対象外。
CREATE UNIQUE INDEX preference_profiles_user_key_active_uidx
  ON preference_profiles (user_id, key)
  WHERE is_deleted = false AND key IS NOT NULL;
