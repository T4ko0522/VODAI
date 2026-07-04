# ビルド実行基盤 (docs/todos/output.md) 対応計画

Opus による現状調査 (2026-07-04) に基づく。output.md の設計項目を実態と突き合わせ、
「実装済み / 今回実装 / 設計判断が必要で保留」に切り分ける。

## 調査で判明した前提

- output.md の中核 (使い捨てサンドボックス・ハードニング・egress deny-all・成果物検査・
  ログサニタイズ・状態機械/DLQ) は **renderworker として実装済み**:
  - サンドボックス: `backend/internal/renderworker/sandbox.go` (ReadonlyRootfs / CapDrop ALL /
    no-new-privileges / 非 root / tmpfs / Mem・CPU・Pids 制限 / 必ず破棄)
  - egress: `docker/infra/compose.yml` の `vodai-sandbox` ネットワーク (`internal: true`、MinIO のみ到達可)
  - 検査: `inspect.go` (拡張子 allowlist / ファイル数 / symlink 拒否 / サイズ)
  - サニタイズ: `errors.go` の `SanitizeLogForUser` + 失敗カテゴリ化
- **最大のギャップ**: output.md はユーザー lockfile を都度 `pnpm install` する前提だが、実態は
  依存をサンドボックスイメージへビルド時焼き込み (frozen-lockfile) し、ユーザー提出物は
  Remotion React ソースのみ。**MVP-2 (内部ミラー + lockfile 必須) は現行方式では対象外**。
  現行方式の方が攻撃面が小さく、任意依存を許すかはプロダクト判断のため保留とする。

## 今回実装するもの (現行アーキテクチャに適用可能なギャップ)

| # | 項目 | 内容 | 配置 |
|---|------|------|------|
| B1 | 成果物検査の網羅化 | /output 全走査: パストラバーサル (`..`/絶対パス)・hardlink・特殊ファイル・想定外ファイルの拒否、合計サイズ上限。検査は期待ファイル単体 → 出力ディレクトリ全体へ | `inspect.go` |
| B2 | render 監査ログ | ジョブ単位で `input_hash` (workspace manifest の hash)、`builder_image` (digest 解決値)、`policy_version`、リソース上限、終了理由カテゴリを audit_logs へ記録。既存 `audit_writer` に相乗り | `processor.go` + `usecase/metering` |
| B3 | 成果物 integrity | render_outputs に `sha256` カラムを追加し、アップロード前に算出・保存 (署名/KMS は保留、まず integrity のみ) | migration + `render_repository.go` |
| B4 | 再現性の環境固定 | サンドボックス実行時に `TZ=UTC` / `LANG=C.UTF-8` / `SOURCE_DATE_EPOCH` を Env で固定。イメージ参照を digest 指定可能に (config で `SANDBOX_IMAGE` に digest を渡せることを確認・ドキュメント化) | `sandbox.go` / `Dockerfile` / config |
| B5 | ユーザー単位の同時実行制御 | PickRenderJob で同一 user の running ジョブ数が上限以上ならスキップ (SQL 側条件)。異常頻発ユーザーの自動隔離は保留 | `render_repository.go` |
| B6 | 設計書の正式化 | output.md の内容を実態に合わせて `docs/design/render-sandbox.md` として正式化 (実装済み/今回実装/保留を明記)。product-design.md との整合。docs/todos/output.md は完了として削除 | docs |

## 保留 (設計判断が必要、正式化ドキュメントに明記)

- MVP-2: ユーザー任意依存 + 内部 npm ミラー (verdaccio) — 任意依存を許すか未決
- §9.3 署名/KMS・鍵ローテーション — 鍵管理基盤が未決 (integrity hash までを今回実施)
- MVP-5: ウォームプール / CAS 共有キャッシュ — 性能課題が顕在化してから
- seccomp/AppArmor カスタムプロファイル・gVisor — 運用環境依存 (compose 前提の現状では
  Docker デフォルト seccomp + 既存ハードニングで受容)
- 異常頻発ユーザーの自動隔離・返却ログの message_template_id 化

## 進め方

- ブランチ: master から `feat/render-sandbox-hardening` を切る (エディタ UX とは独立クラスタ)
- B1〜B5 は codex に委任 (Go は .claude/rules/backend.md / golangci-lint 準拠、テーブル駆動テスト)。
  B6 は Fable 5 が作成。レビューは Opus + codex の二票
- 検証: `just backend-lint` / `just backend-test` 相当 (nix develop 経由で golangci-lint / go test)
- migration は supabase/migrations/ の連番に従う
