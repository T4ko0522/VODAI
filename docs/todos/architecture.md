# アーキテクチャ検討 TODO

レイヤー責務・構成の見直し候補をまとめる。実施前に設計書 (docs/design/) との整合を確認すること。

## coding agent の配置

- [ ] **coding agent (codegen) を worker 層 (Python) へ移すべきか検討する**
  - 現状: コード生成 LLM の実行は Go backend 側 (`backend/internal/usecase/codegen/executor.go` が `vodai:jobs:codegen` を消費)。Python worker は AI 分析 (ASR / 話者分離 / 感情 / シーン / intent / preference) を担い、**Remotion コード生成はしない**責務分担 (CLAUDE.md / docs/design/chat-design.md §2.2)。
  - 説: AI 処理を worker 層に集約し、coding agent も worker (Python) でデプロイするほうがよいのでは。
  - 論点 (賛成側):
    - AI/LLM 処理が worker に集約され、責務が「Go = ジョブ制御・状態遷移」「Python = AI 実行」で純化する
    - Python の LLM エコシステム (SDK・プロンプト管理・評価ツール) を codegen でも使える
    - intent 抽出 → codegen が同一プロセス/レイヤーになり、preference メモリ (worker 管轄) との統合がやりやすい
  - 論点 (反対側):
    - chat_understanding → codegen → SSE 配信の経路が Go に閉じている現状を崩すと、Redis Pub/Sub 経由のチャンク配信・キャンセル制御の再設計が必要
    - Go executor の並行性・リトライ・DLQ はジョブ制御として backend 責務 (CLAUDE.md)。LLM 呼び出しだけ Python に移すと境界が曖昧になる
    - worker は重量級モデル (wav2vec2 等) を抱えるため、codegen のレイテンシ要件 (対話的) と分析ジョブのスループット要件が同居してリソース競合する懸念
  - 検討タスク:
    - [ ] codegen の SSE ストリーミング経路を worker 発にした場合の設計案を作る (Redis Pub/Sub の publisher が Python になるだけで済むか)
    - [ ] worker のジョブループが対話的レイテンシ (数秒での初回チャンク) を満たせるか、分析ジョブとのキュー分離 (専用キュー/専用プロセス) を検討
    - [ ] 移す場合の CLAUDE.md / chat-design.md のレイヤー責務定義の改訂範囲を洗い出す
