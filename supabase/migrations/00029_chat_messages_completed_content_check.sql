-- Migration: 00029_chat_messages_completed_content_check
-- Description: 00023 で chat_messages.content の NOT NULL を外したが、
--              完了状態 (status='completed') のレコードは少なくとも
--              content か content_storage_key のどちらかが必要。
--              CHECK 制約で API/Worker 層のバグから DB を保護する。
-- Reference: docs/review/code-review-round2-2026-05-08.md CR-B4

-- 既存の不整合レコードがあれば先に修復しておくべきだが、
-- 現状はまだ運用に乗っていない前提で、CHECK 違反は弾く方針とする。
ALTER TABLE chat_messages
  ADD CONSTRAINT chat_messages_completed_content_check
  CHECK (
    status <> 'completed'
    OR content IS NOT NULL
    OR content_storage_key IS NOT NULL
  );

COMMENT ON CONSTRAINT chat_messages_completed_content_check ON chat_messages IS
  'status=completed のレコードは content か content_storage_key のいずれかが必須';
