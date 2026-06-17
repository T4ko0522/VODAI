# Secrets / Env 管理

**上位計画**: [docs/design/m2/50-ops.md](../design/m2/50-ops.md) (T-36)
**対象**: `backend/.env.example` / `frontend/.env.example` / `worker/.env.example` に現れる全 env / secret 変数の棚卸し、分類、ローテーション・漏洩時対応手順。

> `.env` ファイル自体はユーザー管理領域であり、本ドキュメントの変更対象外。ここでは `.env.example`（placeholder のみ）の整理と運用手順の文書化のみを行う。
> 棚卸しは **実際の `.env.example` の内容を正** とし、計画書 (50-ops.md §2.2) との差分は末尾「§8 計画との差分」に記載する。

---

## 1. 分類定義

| 分類 | 意味 | 取り扱い |
|------|------|---------|
| **公開可** | クライアントに露出してよい。`NEXT_PUBLIC_*` は Next.js がバンドルに埋め込むため必ず公開前提。 | Git にコミットしてよいのは `.env.example` の placeholder のみ。実値も秘匿不要だが `.env` には書く。 |
| **サーバ秘匿** | サーバ側のみで使用。クライアント/ブラウザに絶対に渡さない。 | `.env` で管理。Git に実値を入れない。 |
| **最高機密** | 漏洩すると RLS を含む全保護をバイパスできる。 | サーバ秘匿に加え、参照箇所を最小化し漏洩時は即時失効。 |
| **開発のみ** | ローカル開発 / テスト専用。本番には投入しない。 | 本番環境に設定しない。 |
| **本番必須** | 本番デプロイ時に必ず実値が要る。 | 未設定だと本番が動かないため監視対象。 |

**原則**: `NEXT_PUBLIC_*` で始まる変数は公開前提。それ以外はすべて秘匿（サーバ秘匿 / 最高機密）として扱う。

---

## 2. 全 secrets / env 一覧（棚卸し結果）

### 2.1 LLM / AI 関連

| 変数名 | 層 | 用途 | 分類 | rotation | 参照箇所 |
|--------|----|------|------|----------|---------|
| `LLM_CODE_API_KEY` | backend | Gemini API キー（コード生成 LLM） | サーバ秘匿 / 本番必須 | 180 日 | `backend/.env.example` L36 |
| `LLM_CODE_ENDPOINT` / `LLM_CODE_MODEL` | backend | コード生成 LLM のエンドポイント / モデル名 | 公開可 | 不要 | `backend/.env.example` L34-35 |
| `LLM_CHAT_ENDPOINT` / `LLM_CHAT_MODEL` | backend | チャット LLM（既定は Ollama ローカル） | 公開可 | 不要 | `backend/.env.example` L32-33 |
| `LLM_TIMEOUT_SECONDS` | backend | LLM 呼び出しタイムアウト（任意） | 公開可 | 不要 | `backend/.env.example` L38 (コメント) |
| `MISTRAL_API_KEY` | worker | Voxtral (ASR) の Mistral API キー | サーバ秘匿 / 本番必須 | 180 日 | `worker/.env.example` L1（backend は L20 にコメント参考のみ） |
| `GOOGLE_APPLICATION_CREDENTIALS` | worker | GCP サービスアカウント鍵ファイルパス（Chirp 等 ASR 候補, M3） | サーバ秘匿 / 本番必須 | 鍵ファイル更新時 | `worker/.env.example` L3 |
| `HF_TOKEN` | worker | Hugging Face モデルダウンロード用トークン | サーバ秘匿 / 開発+本番 | 漏洩時のみ | `worker/.env.example` L11 |
| `EMOTION_MODEL` / `EMOTION_DEVICE` | worker | 感情検出モデル名 / 実行デバイス | 公開可 | 不要 | `backend/.env.example` L21-22 (コメント参考) |

### 2.2 Supabase / DB

| 変数名 | 層 | 用途 | 分類 | rotation | 参照箇所 |
|--------|----|------|------|----------|---------|
| `DATABASE_URL` | backend / frontend | Postgres 直接接続文字列（パスワード含む） | サーバ秘匿 / 本番必須 | 180 日（DB パスワード更新と同期） | `backend/.env.example` L1, `frontend/.env.example` L17 |
| `SUPABASE_JWT_SECRET` | backend | Supabase 発行 JWT の署名検証シークレット | サーバ秘匿 / 本番必須 | **漏洩時即時** | `backend/.env.example` L8 |
| `SUPABASE_SERVICE_ROLE_KEY` | frontend (server-only) | RLS をバイパスする service role キー | **最高機密** / 本番必須 | **漏洩時即時** | `frontend/.env.example` L15 |
| `SUPABASE_SECRET_KEY` | frontend | Supabase Secret（新方式 API キーのシークレット側） | サーバ秘匿 / 本番必須 | 180 日 | `frontend/.env.example` L14 |
| `SUPABASE_PUBLISHABLE_KEY` | frontend | Supabase Publishable（新方式 API キーの公開側） | サーバ秘匿（用途要確認, §7） | 180 日 | `frontend/.env.example` L13 |
| `NEXT_PUBLIC_SUPABASE_URL` | frontend | Supabase プロジェクト URL | **公開可** | 不要 | `frontend/.env.example` L11 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | frontend | クライアント用 anon キー（RLS で保護） | **公開可** | 不要 | `frontend/.env.example` L12 |

### 2.3 MinIO / Storage

| 変数名 | 層 | 用途 | 分類 | rotation | 参照箇所 |
|--------|----|------|------|----------|---------|
| `MINIO_ACCESS_KEY` | frontend / backend / worker | S3 互換アクセスキー | サーバ秘匿 / 本番必須 | 180 日 | backend L3, frontend L22, worker L8 |
| `MINIO_SECRET_KEY` | frontend / backend / worker | S3 互換シークレットキー | サーバ秘匿 / 本番必須 | 180 日 | backend L4, frontend L23, worker L9 |
| `MINIO_ENDPOINT` | frontend / backend / worker | MinIO 接続エンドポイント | 公開可 | 不要 | backend L2, frontend L21, worker L7 |
| `MINIO_BUCKET` | frontend / backend | バケット名 | 公開可 | 不要 | backend L5, frontend L20 |
| `MINIO_REGION` | frontend | リージョン | 公開可 | 不要 | frontend L24 |
| `MINIO_PUBLIC_URL` | frontend | クライアント DL 用の公開ベース URL | **公開可** | 不要 | frontend L19 |
| `MINIO_SECURE` | worker | TLS 接続フラグ（任意） | 公開可 | 不要 | `backend/.env.example` L19 (コメント参考) |

### 2.4 Redis / キュー

| 変数名 | 層 | 用途 | 分類 | rotation | 参照箇所 |
|--------|----|------|------|----------|---------|
| `REDIS_PASSWORD` | backend / worker | Redis 認証パスワード | サーバ秘匿 / 本番必須 | 180 日 | backend L13, worker L5 |
| `REDIS_HOST` / `REDIS_PORT` | backend | Redis 接続情報 | 公開可 | 不要 | backend L11-12 |
| `REDIS_DB` | backend | DB 番号（任意） | 公開可 | 不要 | backend L14 (コメント) |

### 2.5 認証 / OAuth / サービス間トークン

| 変数名 | 層 | 用途 | 分類 | rotation | 参照箇所 |
|--------|----|------|------|----------|---------|
| `GO_SERVICE_TOKEN` | frontend / backend | Next.js → Go バックエンドの認証トークン（両者で同値必須） | サーバ秘匿 / 本番必須 | 180 日 | backend L7, frontend L31 |
| `GO_BACKEND_URL` | frontend | Go バックエンドのベース URL | 公開可 | 不要 | frontend L30 |
| `GITHUB_CLIENT_ID` | frontend | GitHub OAuth クライアント ID | 公開可 | プロバイダ要求時 | frontend L5 |
| `GITHUB_CLIENT_SECRET` | frontend | GitHub OAuth クライアントシークレット | サーバ秘匿 / 本番必須 | プロバイダ要求時 | frontend L6 |
| `GOOGLE_CLIENT_ID` | frontend | Google OAuth クライアント ID | 公開可 | プロバイダ要求時 | frontend L8 |
| `GOOGLE_CLIENT_SECRET` | frontend | Google OAuth クライアントシークレット | サーバ秘匿 / 本番必須 | プロバイダ要求時 | frontend L9 |

### 2.6 メール

| 変数名 | 層 | 用途 | 分類 | rotation | 参照箇所 |
|--------|----|------|------|----------|---------|
| `RESEND_API_KEY` | frontend | Resend メール送信 API キー | サーバ秘匿 / 本番必須 | 180 日 | frontend L3 |

### 2.7 環境フラグ / 開発・E2E

| 変数名 | 層 | 用途 | 分類 | rotation | 参照箇所 |
|--------|----|------|------|----------|---------|
| `NEXT_PUBLIC_APP_URL` | frontend | アプリ自己参照 URL | **公開可** | 不要 | frontend L1 |
| `E2E_EMAIL` / `E2E_PASSWORD` | frontend | Playwright E2E テスト用アカウント | **開発のみ** | 不要 | frontend L26-27 |
| `ENV` | backend | 環境フラグ (development / production) | 公開可 | 不要 | backend L25 |
| `LOG_LEVEL` | backend | ログレベル | 公開可 | 不要 | backend L26 |
| `API_PORT` | backend | API ポート | 公開可 | 不要 | backend L27 |
| `CONCURRENCY` | backend | ワーカー並列数 | 公開可 | 不要 | backend L28 |
| `SHUTDOWN_TIMEOUT_SECONDS` | backend | グレースフルシャットダウン秒数 | 公開可 | 不要 | backend L29 |

---

## 3. 重複・同期が必要な変数

同じ値を複数 `.env` に揃える必要があるもの。ローテーション時は **必ず全該当ファイルを同時更新**する。

| 変数名 | 同期対象ファイル |
|--------|-----------------|
| `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` / `MINIO_ENDPOINT` | backend / frontend / worker（3 ファイル） |
| `MINIO_BUCKET` | backend / frontend |
| `DATABASE_URL` | backend / frontend |
| `GO_SERVICE_TOKEN` | backend / frontend |
| `REDIS_PASSWORD` | backend / worker |

> ローテーション時の同期忘れが最も起きやすい事故。手順 §4 の各ステップで上表のファイルすべてを更新したかチェックすること。

---

## 4. ローテーション手順

### 4.1 通常ローテーション（180 日サイクル）

1. プロバイダ側で**新キーを生成**（旧キーは一旦無効化しない）。
2. **新旧両キーが有効な状態**で対象 `.env` を更新する（§3 の同期対象を漏れなく）。
3. 全インスタンス（backend / worker / frontend）を順次再起動。
4. ヘルスチェック（新キーで実 API リクエストが成功）を確認。
5. 問題なければプロバイダ側で**旧キーを失効**。

### 4.2 漏洩時の即時ローテーション

対象: `SUPABASE_JWT_SECRET` / `SUPABASE_SERVICE_ROLE_KEY` / `LLM_CODE_API_KEY` / `MISTRAL_API_KEY` / `RESEND_API_KEY` / `GO_SERVICE_TOKEN` / OAuth secret 等。

1. プロバイダ側で**旧キーを即時失効**（まず止血。短時間のダウンタイムを許容）。
2. 新キーを生成。
3. 対象 `.env` を §3 の同期対象を含め全て更新。
4. 全インスタンスを再起動。
5. `audit_logs` で漏洩期間中の不審アクセスを調査（service role でアクセス）。
6. 影響範囲を記録し、必要なら関係者へ通知。

### 4.3 鍵タイプ別の具体手順

| 鍵タイプ | 生成元 | 手順の要点 |
|---------|--------|-----------|
| **Supabase JWT secret** (`SUPABASE_JWT_SECRET`) | Supabase Dashboard → Project Settings → API → JWT Settings | JWT secret をローテートすると既存セッションが全て無効化される。ユーザー再ログインが発生。漏洩時は即時実行。 |
| **Supabase service role / publishable / secret key** | Supabase Dashboard → Project Settings → API Keys | 新方式キー（publishable / secret）または legacy service_role を再生成。`SUPABASE_SERVICE_ROLE_KEY` 露出は最高機密事故として扱う。 |
| **Supabase DB パスワード** (`DATABASE_URL` 内) | Supabase Dashboard → Project Settings → Database → Reset password | パスワード更新後、`DATABASE_URL` を backend / frontend 両方で書き換える。 |
| **`GO_SERVICE_TOKEN`** | 任意のランダム文字列（例: `openssl rand -hex 32`） | backend / frontend を同値で更新し、両者を再起動。新旧併存できない単純比較トークンのため、両者の更新→再起動を短時間に揃える。 |
| **MinIO access/secret key** | MinIO Console → Access Keys（または MINIO_ROOT 資格情報の再設定） | 新キーを発行し、3 ファイル（backend/frontend/worker）を同期更新。旧キーを失効。署名 URL は失効後に無効化される点に注意。 |
| **LLM API key** (`LLM_CODE_API_KEY` = Gemini / `MISTRAL_API_KEY`) | 各プロバイダのコンソール（Google AI Studio / Mistral） | 新キー発行 → backend（Gemini）/ worker（Mistral）更新 → 旧キー失効。 |
| **OAuth client secret** (`GITHUB_CLIENT_SECRET` / `GOOGLE_CLIENT_SECRET`) | GitHub OAuth App / Google Cloud Console | プロバイダ側で新シークレット発行。新旧併存可能な間に frontend を更新し、旧シークレットを失効。client_id は通常変えない。 |
| **`RESEND_API_KEY`** | Resend Dashboard → API Keys | 新キー発行 → frontend 更新 → 旧キー削除。 |
| **`HF_TOKEN`** | Hugging Face → Settings → Access Tokens | 漏洩時のみ再発行。worker を更新。 |
| **`GOOGLE_APPLICATION_CREDENTIALS`** | GCP Console → IAM → Service Accounts → Keys | 新しい鍵 JSON を発行しファイルを差し替え。古い鍵を無効化。 |

---

## 5. 漏洩検知方針

- **pre-commit hook** で [`gitleaks`](https://github.com/gitleaks/gitleaks) または `git-secrets` を導入し、コミット前にシークレット混入を検出することを推奨。
- 導入時にリポジトリ全履歴を 1 回スキャンする（過去コミットへの混入確認）。
- `.env.example` には **placeholder のみ**を置く（実値を絶対に書かない。現状は遵守済み）。
- 公開リポジトリ化する場合は GitHub **Secret Scanning** / Push Protection を有効化する。
- `.env` は `.gitignore` 済みであることを定期確認する。

### gitleaks 導入例（参考）

```bash
# pre-commit フレームワーク利用時
# .pre-commit-config.yaml に以下を追加:
#   - repo: https://github.com/gitleaks/gitleaks
#     rev: v8.x
#     hooks:
#       - id: gitleaks
pre-commit install

# 全履歴スキャン（1 回）
gitleaks detect --source . --redact
```

---

## 6. `.env.example` の置き場所

| ファイル | 層 | 管理 |
|---------|----|------|
| `backend/.env.example` | Go backend | ユーザーが `backend/.env` を作成 |
| `frontend/.env.example` | Next.js frontend | ユーザーが `frontend/.env` を作成 |
| `worker/.env.example` | Python worker | ユーザーが `worker/.env` を作成 |

`.env` 本体はユーザー管理。Claude は `.env` / `.env.example` を編集しない（本ドキュメントは棚卸し記録のみ）。

---

## 7. 注意事項 / 未決事項

- **`SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY` の用途確定（未決）**: Supabase の新方式 API キー（publishable / secret）に対応する変数。frontend での実参照箇所をコード（`frontend/`）から特定し、本ドキュメントへ確定記載すること。本タスクは frontend コードを変更対象外のため未確定のまま残す。
- `SUPABASE_SERVICE_ROLE_KEY` は最高機密。サーバ専用コードからのみ参照し、`NEXT_PUBLIC_` を絶対に付けない。
- `NEXT_PUBLIC_*` はビルド時にクライアントバンドルへ埋め込まれるため、秘匿値を入れてはならない。

---

## 8. 計画との差分（50-ops.md §2.2 との照合）

実際の `.env.example` を正として棚卸しした結果、計画書 §2.2 と以下の差分があった。

- **`MISTRAL_API_KEY` の層**: 計画書は「backend / worker」だが、実 `backend/.env.example` では L20 のコメント参考のみで実定義は `worker/.env.example` のみ。本ドキュメントでは層を **worker** とした。
- **frontend 固有変数の追加**: 計画書一覧に明示されていなかった `MINIO_REGION`（frontend L24）、`MINIO_PUBLIC_URL`（公開可）、`NEXT_PUBLIC_APP_URL`、`GO_BACKEND_URL` を一覧へ追加。
- **`EMOTION_MODEL` / `EMOTION_DEVICE` / `MINIO_SECURE` / `LLM_TIMEOUT_SECONDS`**: `backend/.env.example` のコメント内に参考として記載されている worker / 任意設定。実 env として一覧へ補記した。
- **`REDIS_PASSWORD` の frontend 参照**: 計画書は「T-18 後に frontend でも必要」とするが、現状の `frontend/.env.example` には未定義のため、本ドキュメントの一覧では backend / worker のみとした。
- それ以外（LLM / Supabase / OAuth / Resend / E2E 等）は計画書 §2.2 とおおむね一致。
