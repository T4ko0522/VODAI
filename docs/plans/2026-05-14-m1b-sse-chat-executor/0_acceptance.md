# 0_acceptance: M1b - 受入条件

**作成日**: 2026-05-14
**対応 brief**: [0_brief.md](0_brief.md)

---

## 完了条件 (M1b 全体)

すべて満たした時点で M1b 完了とみなす。

### 1. chat executor の抽出 (T-05a)

- [ ] `cmd/worker/main.go` の `executeChatUnderstandingJob` (L628) が `internal/usecase/chat/` 配下に移動している
- [ ] 抽出後の `cmd/worker/main.go` は **chat executor の起動・wiring のみ** に縮退し、ビジネスロジック (LLM 呼び出し / 永続化 / SSE 通知) を保持しない
- [ ] `internal/usecase/chat/` 配下に少なくとも 1 件の executor 単体テストが存在し、go test がパスする
- [ ] `context.Context` が関数の第 1 引数で渡されている (struct フィールド禁止)
- [ ] `staleLockErrorCode` / `chatErrInputCode` 等のエラーコード参照は M1a (T-04) の `internal/domain/job/error_code.go` を介する (M1a 完了後リベース)

### 2. LLM chunk の逐次 publish (T-01b)

**スコープ改訂 (2026-05-15 / Phase 3R 2 周目)**: 2_plan.md §0 解釈 A 確定により、chat 理解 LLM の chunk は **wire / インフラ層のみ整備し、実 emit は M1b ではスコープ外** とする。理由は chat 理解 LLM の応答が JSON 全体の断片であり UI に流せないため。codegen 完了通知は consumeResult から発火される (BLOCKER-N1 invariant)。

- [x] `Service.RunStream(ctx, req, onDelta)` インフラを整備 (実 emit は debug tap のみ、`pubsub.Publish(Chunk{...})` は呼ばない)
- [x] 既存の最終 payload (完了通知 + 永続化済みフラグ) との互換性が維持される
- [x] **codegen 完了 publish が `consumeResult` の `CompleteJob` / `FailJob` 成功後に発火** (BLOCKER-N1 invariant)
- [x] publish 失敗時のリトライ / フォールバック方針が明文化され、worker 単体テストで publish 呼び出しが検証されている
- [ ] chat 理解 LLM の chunk 逐次 emit (実 publish) — **M1c 以降 deferred** (UI 表示と一緒に再検討)

### 3. SSE Pub/Sub bridge の動作確認 (T-02)

- [ ] 既存 `chat_stream_handler.go` が T-01b の chunk publish を正しく中継できることを確認 (手動 / 自動どちらかで明示)
- [ ] subscriber 切断時の再接続 (Last-Event-ID 相当) のハンドリングが整理されている (T-01a の仕様に従う、M1a 確定前は仮置き)
- [ ] integration の手動テスト手順が `docs/` (chat-design.md など) に追記されている

### 4. frontend SSE 切替 (T-03)

**スコープ改訂 (2026-05-15 / Phase 3R 2 周目)**: BLOCKER-N1 invariant (`done` 受信 = DB 確定済み) が成立したため SSE 必須前提に確定。当初予定していた `NEXT_PUBLIC_SSE_ENABLED` feature flag による polling fallback は (a) fallback 実装が壊れていた (chat_understanding job ID を codegen 想定で渡す不具合)、(b) SSE 必須でも代替なしで運用可能、の 2 点から **削除**。

- [x] `chat-api.ts` の `waitForCodegenResult()` ポーリングが `EventSource` ベースに置換され、ポーリング実装自体を削除
- [x] チャット送信後にポーリングが消え、SSE 受信のみで進行中 UI が描画される
- [x] **リロードしても進行中 assistant message に再接続できる** (Server 側 recheck マシン経由)
- [x] SSE `onerror` で `onFailed` を呼んでローディング状態を解除 (UI 固着回避)
- [x] **feature flag `NEXT_PUBLIC_SSE_ENABLED` および polling fallback を削除** (SSE 必須に確定)
- [x] Vitest で SSE クライアントのモックテストが追加されている

### 5. E2E カバレッジ (T-08)

**スコープ改訂 (2026-05-15 / Phase 3R 2 周目)**: ユーザー指示により T-08 本実装は M1b スコープから除外、**M1c 以降に deferred**。skip スケルトン (`frontend/e2e/chat-sse.spec.ts`) のみ残し、3 シナリオ (chat_reply / code_request→codegen / リロード再接続) は `test.skip(true)` で枠取り。Playwright `webServer` 4 プロセス化と `just e2e` レシピも M1c 以降で追加。整合性確認は §3 §9.9 に追記された手動テスト手順でカバー。

- [x] `frontend/e2e/` 配下に `chat-sse.spec.ts` スケルトンが追加され、3 シナリオ枠が `test.skip(true)` で存在
- [ ] チャット送信 → assistant pending 表示 → SSE chunk 受信 → 完了表示 → リロード再接続のフローを 1 シナリオでカバー — **M1c 以降 deferred**
- [ ] LLM 応答はモックまたは fixture で固定し、フレイキーでない — 同上
- [ ] CI で安定して green になる — 同上

### 6. 品質ゲート

- [ ] `just frontend-lint` が pass
- [ ] `just backend-lint` が pass
- [ ] `just frontend-test` が pass
- [ ] `just backend-test` が pass
- [ ] `just worker-test` が pass (chunk publish 関連がある場合)
- [ ] Codex 独立レビュー / Opus レビューで BLOCKER が解消

### 7. ドキュメント

- [ ] `docs/design/chat-design.md` が SSE 切替完了の現実に合わせて更新されている
- [ ] `docs/plans/2026-05-14-m1b-sse-chat-executor/` 配下に 0_brief.md / 0_acceptance.md / 1_explore.md / 2_plan.md / reviews/ / 3_impl.md / 3_test.md / 3_doc.md / 5_final.md が揃っている

### 8. コミット運用

- [ ] **gitmoji 必須** ([[feedback_gitmoji]] 準拠)
- [ ] **1 機能 1 コミット** ([[feedback_granular-commits]] 準拠) — T-05a / T-01b / T-02 / T-03 / T-08 を可能な限り独立コミットに分割
- [ ] コミットメッセージは日本語
- [ ] 実装完了時に lint 実行 ([[feedback_run-lint]] 準拠)

## やらないことの再確認 (Out of scope)

- M1a 範囲のタスク再着手
- M1c 範囲の H-R3 残り抽出 (dispatcher / codegen / reaper)
- Phase 9 着手
- Remotion 安全境界 (M3)
- SSE 再接続方式の最終決定 (M1a の T-01a で決着)

## リスクと未決事項

1. **M1a との衝突**: M1a が `cmd/worker/main.go` のエラーコードを削除する一方、M1b は `executeChatUnderstandingJob` を抽出する。両者が同時刻に進行する場合、リベース時の手動マージが必要。
2. **SSE event contract の仮置き**: T-01a が未確定のため、M1b では暫定 contract で進める。確定したら `docs/design/chat-design.md` と実装を同期。
3. **EventSource の Cookie 認証**: `withCredentials: true` 必須。Supabase Auth との整合性を Phase 1 で確認。
4. **再接続時の chunk 欠落**: Redis Pub/Sub 単体では切断中の chunk を補完不可。M1b では「best effort」と明示し、欠落なしの実装は別タスク化。
