# P2 実装計画 (#6〜#9 AI 提案フロー)

Opus 調査 (2026-07-04) に基づく最小設計。実装は codex に委任する。

## 前提の訂正 (調査で判明)

- workspace-store は **in-memory Zustand + サーバ API 永続化** (IndexedDB 不使用)。0_policy.md の「IndexedDB」前提は誤り。
- `_panel-source-control.tsx` が参照する `workspace-diff-store` は実在しない。#6 の diff 状態は新規設計。
- `chat-api.ts` に履歴取得クライアント関数は無い (#9 で新規追加)。プロキシルート `app/api/v1/conversations/[id]/messages/route.ts` (GET) は既存。
- conversationId は `use-editor-ui-state.ts:126` の useRef のみ。リロードで揮発。

## 実装順序: #6+#7 (一体) → #8 → #9

#6 と #7 は「即適用をやめて提案を保持し、accept 時のみ適用」という同じ変更の表裏なので 1 項目として実装し、コミットは 2 つに分ける (diff 表示 / accept・reject)。

### #6+#7: 提案 diff プレビュー + accept/reject

- `ChatMessage` (editor-chat.tsx:12-17) に `proposal?: ChatProposal` を追加。
  - `ChatProposal = { files: Array<{ path; action: "create"|"update"|"delete"; content: string; addedLines: number; removedLines: number }>; explanation: string; status: "pending" | "accepted" | "rejected" }`
  - 行数集計は update のとき `computeLineDiff(currentContent, proposedContent)` (line-diff.ts) で算出。create は全行 added、delete は全行 removed。
- `use-editor-ui-state.ts` の `onCode` (244-273 行) を変更: `applyChatCodeChanges` 即時実行をやめ、提案内容 (`code.files` の content を含む) を assistant メッセージの `proposal` に保持する。codegen 結果は Redis 短期保存で失効し得るため content をフロント state に持つのが必須。
- `handleAcceptProposal(messageId)` / `handleRejectProposal(messageId)` を新設:
  - accept: `applyChatCodeChanges` + `onApplyWorkspaceToTimeline` を実行し `status: "accepted"` へ。
  - reject: `status: "rejected"` へ。workspace は触らない。
  - どちらも `logEditorEvent` で決定イベントを発火 (将来の嗜好学習 API への差し込み口。API 呼び出しはしない — ゴール制約)。
- `editor-chat.tsx`: 提案メッセージに diff サマリ (ファイルごとの added/modified/deleted バッジ + 行数) と「適用」「破棄」ボタンを表示。決定済みは状態表示に置換。`_panel-source-control.tsx` の STATUS_CONFIG の視覚パターンを流用 (import はしない — 未配線コンポーネント)。
- プロジェクト切替ガード (249 行) は accept 時にも再確認する (提案保留中に切替 → accept 無効化)。
- テスト: `editor-chat.test.tsx` 新規 (提案表示 / accept・reject コールバック / 決定済み表示)、`use-editor-ui-state.test.ts` に onCode → proposal 保持 / accept 適用 / reject 非適用を追加。TDD で Red から。

### #8: コードのロールバック

- `workspace-store.ts` に `snapshotFiles(): WorkspaceFileSnapshot` と `restoreFiles(snapshot)` アクションを追加。restore は `rebuildDirectorySet` を通し、dirty 化して autosave が拾う形に。
- 送信時スナップショット (use-editor-ui-state.ts:219) を拡張し、`ChatMessage.workspaceSnapshot` を timelineSnapshot と対で保持。**dataUrl を持つバイナリファイルは content 参照を共有** (structuredClone せず同一参照で保持 — store 側で immutable 更新されるため安全) してメモリ負荷を抑える。
- `handleRestoreSnapshot` (333-335 行) を拡張: タイムライン復元に加え workspace files を復元 → `onApplyWorkspaceToTimeline` 再実行。
- リロードを跨ぐロールバックはスコープ外 (chatMessages 自体が揮発と同寿命)。progress.md の TODO に記録。
- テスト: workspace-store のスナップショット round-trip、use-editor-ui-state の復元フロー。

### #9: チャット履歴の復元

- `chat-api.ts` に `listConversations(projectId)` / `listConversationMessages(conversationId)` を追加 (既存 fetch + zod パターン、`ListMessagesResponseSchema` 使用)。
- 復元フロー: エディタ mount 時に `GET /conversations?project_id=` で**最新の会話**を取得 → その ID で messages 取得 → `ChatMessage[]` へマップし `conversationIdRef` に設定。会話が無ければ何もしない。
- 最小スコープ: `status: "completed"` のメッセージのみ表示。`pending`/`streaming` への SSE 再接続 (chat-design §2.4 手順4) はスコープ外として TODO に記録。
- 復元メッセージには proposal / スナップショットは付与しない (codegen 成果物は失効している可能性大)。TODO に記録。
- docs 更新: chat-design.md §9.5 のフロント実装状況を反映。
- テスト: fetch モックで復元マッピング、会話なしケース。

## progress.md へ記録する TODO (実装時に転記)

- #8: リロードを跨ぐロールバック (スナップショットの永続化) は未対応
- #9: pending/streaming メッセージへの SSE 再接続は未対応
- #9: 復元した過去メッセージの diff/proposal 再構築は未対応
- #9: プロジェクトに複数会話がある場合の選択仕様が未定義 (最新会話を採用)
- #7: 嗜好学習 API の I/F 未確定のため logEditorEvent 発火まで
