# 引き継ぎ: LLM モデル設定と変更手順

LLM を呼ぶのは **Go backend のみ** (frontend / worker は LLM を直接呼ばない)。OpenAI 互換の chat completions API 形式で、Gemini / Ollama / vLLM / TGI などの OpenAI 互換エンドポイントに対応する (`backend/internal/infra/llm/openai_client.go`)。設計方針は [chat-design.md](../design/chat-design.md) を参照。

## 1. 環境変数 (実装が読む正確なキー)

読み込みは `backend/internal/config/config.go` の `Load()` に集約されている。

| キー | 用途 | デフォルト | 読む場所 |
|---|---|---|---|
| `LLM_ENDPOINT` | OpenAI 互換エンドポイント (**chat / code 共通**) | Gemini (`https://generativelanguage.googleapis.com/v1beta/openai`) | config.go:112 |
| `LLM_API_KEY` | API キー (**共通・必須**) | なし | config.go:113 |
| `LLM_CHAT_MODEL` | 会話理解用モデル | `gemini-2.0-flash` | config.go:114 |
| `LLM_CODE_MODEL` | Remotion コード生成用モデル | `gemini-2.5-flash` | config.go:115 |
| `LLM_TIMEOUT_SECONDS` | 非ストリーミング要求のタイムアウト | `600` | config.go:116 |

- **`LLM_API_KEY` が空だと起動時に失敗する** (`missing required env vars` で終了、config.go:148)。本番 compose も `${LLM_API_KEY:?set LLM_API_KEY}` で未設定を弾く (`docker/infra/compose.prod.yml:18`)
- エンドポイント・API キーを chat / code で**個別に設定することはできない** (共通キーのみ)。分けたい場合は `LLMConfig` / `OpenAIClient` の改修が必要
- `LLM_TIMEOUT_SECONDS` はストリーミング (SSE) には効かない。ストリーミングはタイムアウト無しで context キャンセルのみで制御される (openai_client.go:67)

## 2. chat / code の使い分けの仕組み

- リクエスト時の `domain.Role` で `configFor()` がモデル名だけを切り替える (openai_client.go:349)。`RoleCode` → `LLM_CODE_MODEL` (usage 記録上の purpose は `codegen`)、それ以外 → `LLM_CHAT_MODEL` (`chat_understanding`)
- 実際の呼び先は `{LLM_ENDPOINT}/chat/completions` (末尾 `/` は自動除去)

## 3. モデル変更の手順

環境変数を書き換えて backend を再起動するだけ。コード変更・再ビルドは不要。

### ローカル開発

1. `backend/.env` の `LLM_CHAT_MODEL` / `LLM_CODE_MODEL` (必要なら `LLM_ENDPOINT` / `LLM_API_KEY`) を書き換える
2. `just backend-dev` を再起動

### 本番 (R640)

1. `/srv/vodai/.env.prod` を書き換える
2. コンテナを再作成 (env 変更はイメージ再ビルド不要):

```bash
cd /srv/vodai/docker/infra
sudo docker compose --env-file /srv/vodai/.env.prod -f compose.yml -f compose.prod.yml up -d go-api go-worker
```

### 別プロバイダへの切り替え例 (Ollama)

```bash
LLM_ENDPOINT=http://localhost:11434/v1
LLM_API_KEY=dummy   # 認証不要のローカル LLM でも必須 (空だと起動失敗) — ダミー値を入れる
LLM_CHAT_MODEL=qwen3:8b
LLM_CODE_MODEL=qwen3:8b
```

## 4. ハマりどころ・暗黙知

- **デフォルトモデルが 2 箇所に二重定義**されている: `config.go:114-115` と `compose.prod.yml:19-20`。片方だけ更新するとローカルと本番で既定が食い違うため、本番では `.env.prod` に必ず明示指定する運用にする
- **モデル名は計測系のタグに使われる**: Prometheus カウンタ (`IncLLMRequest(model, result)`) と `usage_events` (`llm_tokens` の `meta.model`) にモデル名がそのまま記録される。モデルを変えると集計の軸が変わることを意識する
- usage_events は **userID が特定できないリクエストでは記録されない** (`usage_events.user_id` NOT NULL のため skip、openai_client.go:218-222)。トークン集計が実消費より少なく見える要因になりうる
- 過去の `backend/.env.example` には実装が読まない死にキー (`LLM_CHAT_ENDPOINT` / `LLM_CODE_ENDPOINT` / `LLM_CODE_API_KEY`) が載っていた (2026-07 修正済み)。**古い example から作った `backend/.env` にはこれらが残っている可能性がある**が、単に無視されるだけで実害はない。エンドポイントを変えたつもりで効いていない場合はキー名が `LLM_ENDPOINT` かを確認する
