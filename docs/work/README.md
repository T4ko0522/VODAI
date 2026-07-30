# docs/work/ — 引き継ぎ資料

作業引き継ぎのための資料置き場。後任者は以下の順に読む。

## 読む順番

1. **ローカル環境構築** — ルート [README.md](../../README.md) の「セットアップ」章。`mise install` → `just setup` → 各 `.env.example` のコピー。各レイヤーの詳細は `frontend/` `backend/` `worker/` の README を参照。
2. **開発フロー・規約** — [CONTRIBUTING.md](../../CONTRIBUTING.md)。PR 運用・CI・ドキュメント同期規約。
3. **デプロイ計画 (全体像)** — [cloudflare-tunnel-deployment-plan.md](cloudflare-tunnel-deployment-plan.md)。R640 + Cloudflare Tunnel 方式の Phase 0〜9、リスク、ロールバック手順。
4. **デプロイ現在地 (最新スナップショット)** — [handoff-closed-beta-r640.md](handoff-closed-beta-r640.md)。Phase 6 進行中時点の状態、既知の不具合、認証情報の入手経路 (§13)。

## 資料一覧

| ファイル | 内容 | 性質 |
|---|---|---|
| [handoff-closed-beta-r640.md](handoff-closed-beta-r640.md) | Closed Beta デプロイ引き継ぎ (R640)。現在地・既知の不具合・.env 要確認項目・認証情報の入手経路 | 時点スナップショット |
| [cloudflare-tunnel-deployment-plan.md](cloudflare-tunnel-deployment-plan.md) | Cloudflare Tunnel 経由の production デプロイ計画 (引き継ぎが参照する元計画) | 計画書 |
| [models-emotion-ja.md](models-emotion-ja.md) | `worker/models/` 感情検出モデル資産の引き継ぎ。git 管理状況・LFS 運用・昇格手順・退避が必要なローカル資産 | 随時更新 |
| [accounts-migration.md](accounts-migration.md) | 環境変数の背後にあるアカウントの移管手順。サービス別の移管/再発行方式・実施順序・チェックリスト | 随時更新 |
| [worker-implicit-knowledge.md](worker-implicit-knowledge.md) | worker (Python) の暗黙的情報。設計と実装のズレ・pyannote の壊れやすさ・ASR 制約・縮退動作 | 随時更新 |
| [worker-deploy.md](worker-deploy.md) | worker (Python) のデプロイ。イメージ構成・既知のギャップ (FT モデル未使用・Chirp 不可)・更新手順 | 随時更新 |
| [llm-model-config.md](llm-model-config.md) | LLM モデル設定と変更手順。env キーの実際の使われ方・chat/code の切り替え機構・プロバイダ切替例・ハマりどころ | 随時更新 |

## 関連資料 (docs/operations/)

- [onprem-deployment-runbook.md](../operations/onprem-deployment-runbook.md) — オンプレデプロイ runbook
- [secrets.md](../operations/secrets.md) — secret 管理方針
- [migration-rollback.md](../operations/migration-rollback.md) — DB マイグレーションのロールバック手順
