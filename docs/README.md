# docs/

VODAI の設計・実装・運用ドキュメント置き場。仕様や実装を変更したら、同じタスク内で対応するドキュメントを更新する ([CONTRIBUTING.md](../CONTRIBUTING.md) 参照)。

## ディレクトリ構成

| ディレクトリ | 内容 | 性質 |
| --- | --- | --- |
| [`design/`](design/) | 設計書。プロダクト設計・チャット / AI パイプライン・嗜好メモリなど | **常に最新を維持する正本** |
| [`implementation/`](implementation/) | 実装順序 ([implementation-order.md](implementation/implementation-order.md)) | **常に最新を維持する正本** |
| [`operations/`](operations/) | デプロイ・運用資料。オンプレ runbook、secrets 管理、migration rollback | 運用時に参照 |
| [`work/`](work/) | 引き継ぎ資料と関連デプロイ計画 (Cloudflare Tunnel 構成、Closed Beta 引き継ぎ) | 作業引き継ぎ時に参照 |
| [`plans/`](plans/) | 機能開発ごとの計画・実装・レビュー成果物 (`<日付>-<topic>/` 単位)。エージェントパイプラインの出力 | 時点スナップショット (原則書き換えない) |
| [`memo/`](memo/) | 作業メモ・調査ログ | 時点スナップショット |
| [`todos/`](todos/) | 未対応タスクのメモ | 随時更新 |

## 主要ドキュメント

### 設計 (正本)

- [design/product-design.md](design/product-design.md) — プロダクト設計書
- [design/chat-design.md](design/chat-design.md) — チャット / AI パイプライン設計
- [design/preference-design.md](design/preference-design.md) — 嗜好メモリ設計
- [design/m2/](design/m2/) — M2 マイルストーンの設計群 (observability / security / ops など)
- [implementation/implementation-order.md](implementation/implementation-order.md) — 全体実装順序

### 運用

- [operations/onprem-deployment-runbook.md](operations/onprem-deployment-runbook.md) — オンプレデプロイ runbook
- [operations/secrets.md](operations/secrets.md) — secret 管理
- [operations/migration-rollback.md](operations/migration-rollback.md) — DB マイグレーションのロールバック手順

### 引き継ぎ (work)

- [work/handoff-closed-beta-r640.md](work/handoff-closed-beta-r640.md) — Closed Beta デプロイ引き継ぎ (R640、時点スナップショット)
- [work/cloudflare-tunnel-deployment-plan.md](work/cloudflare-tunnel-deployment-plan.md) — Cloudflare Tunnel 経由の production デプロイ計画 (引き継ぎが参照する元計画)
