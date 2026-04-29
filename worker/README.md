# VODAI Worker

Python ワーカー - LLM / Whisper / AI パイプライン処理を担当

## 必要要件

- Python 3.12.9+
- [uv](https://docs.astral.sh/uv/) (パッケージマネージャ)
- ffmpeg, ffprobe (PATH に通っていること)

## セットアップ

```bash
cd worker

# 依存関係のインストール (本番 + 開発)
uv sync --all-groups

# 本番依存のみ
uv sync
```

## Lint

```bash
# ruff の実行
uv run ruff check src/ tests/

# 自動修正可能な項目を修正
uv run ruff check src/ tests/ --fix
```

## Type Check

```bash
# ty の実行
uv run ty check
```

## テスト

```bash
# 単体テストのみ
uv run pytest -q

# 統合テスト込み（Redis/MinIO が起動している必要あり）
uv run pytest -q -m integration
```

## 環境変数

Job Loop 実行時は以下の環境変数が必要（`worker/.env` に保存して `dotenv` 等でロードする運用を想定）。

| 変数 | 必須 | デフォルト | 用途 |
|------|------|-----------|------|
| `REDIS_HOST` | - | `localhost` | Redis ホスト |
| `REDIS_PORT` | - | `6379` | Redis ポート |
| `REDIS_PASSWORD` | ✅ | - | Redis パスワード |
| `REDIS_DB` | - | `0` | Redis DB 番号 |
| `MINIO_ENDPOINT` | ✅ | - | MinIO エンドポイント（例 `localhost:9000`） |
| `MINIO_ACCESS_KEY` | ✅ | - | MinIO アクセスキー |
| `MINIO_SECRET_KEY` | ✅ | - | MinIO シークレットキー |
| `MINIO_BUCKET` | - | `vodai` | バケット名 |
| `MINIO_SECURE` | - | `false` | HTTPS で接続するなら `true` |
| `ASR_BACKEND` | - | `chirp` | `voxtral` or `chirp` |
| `MISTRAL_API_KEY` | ⚠️ | - | `ASR_BACKEND=voxtral` のとき必須 |
| `GCP_PROJECT_ID` | ⚠️ | - | `ASR_BACKEND=chirp` のとき必須 |
| `GOOGLE_APPLICATION_CREDENTIALS` | ⚠️ | - | `ASR_BACKEND=chirp` のとき必須 (サービスアカウント JSON のパス) |
| `CHIRP_LOCATION` | - | `asia-south1` | Chirp 3 のリージョン |
| `CHIRP_MODEL` | - | `chirp_3` | Chirp モデル ID |
| `CHIRP_LANGUAGE` | - | `ja-JP` | BCP-47 言語コード |
| `CHIRP_GCS_BUCKET` | - | - | 55 秒超の音声 (`batch_recognize`) を中継する GCS バケット |
| `HF_TOKEN` | ✅ | - | pyannote (HuggingFace) アクセストークン |
| `EMOTION_MODEL` | - | `audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim` | 感情検出モデル |
| `EMOTION_DEVICE` | - | `cpu` | `cpu` or `cuda` |

## Job Loop 実行（Redis 連携）

Go backend の dispatcher が Redis に LPUSH したジョブを BRPOP で受け取り、パイプライン実行後に結果を push するワーカーループ。

```bash
uv run vodai-job-loop
```

### Per-job ASR backend 上書き

`JobMessage.input` に `asr_backend` / `context_bias` を含めると、その job だけ env 既定値を上書きできる。

```json
{
  "file_key": "raw/u/p/clip.mp4",
  "asr_backend": "voxtral",
  "context_bias": ["VODAI", "Remotion"]
}
```

- `asr_backend`: `"voxtral"` または `"chirp"`。未指定/不在のときは env の `ASR_BACKEND` を採用。
- `context_bias`: ASR backend に渡す語彙バイアス。両 backend で共通。
- 不正値 (`asr_backend="whisper"` 等) は `ERR_INVALID_INPUT` で即 failed になる。

## パイプライン実行（CLI 単体）

```bash
# CLI コマンドとして実行
uv run vodai-worker run --input <動画ファイル.mp4>

# または Python モジュールとして
uv run python -m vodai_worker.cli run --input <動画ファイル.mp4>

# 出力先を指定
uv run vodai-worker run --input video.mp4 --out runs/my-run

# Voxtral に切替（Mistral API キー必須）
uv run vodai-worker run \
  --input video.mp4 \
  --asr-backend voxtral

# Chirp 3 で context bias を指定（GCP_PROJECT_ID と GOOGLE_APPLICATION_CREDENTIALS が必要）
uv run vodai-worker run \
  --input video.mp4 \
  --asr-backend chirp \
  --context-bias VODAI Remotion
```

### 主なオプション

| オプション | デフォルト | 説明 |
|------------|------------|------|
| `--input` | (必須) | 入力動画ファイル |
| `--out` | `runs/<run_id>` | 出力ディレクトリ |
| `--asr-backend` | `chirp` | `voxtral` or `chirp` |
| `--context-bias` | - | ASR backend に渡す語彙バイアス（複数語可） |
| `--chirp-project` | `$GCP_PROJECT_ID` | GCP プロジェクト ID |
| `--chirp-location` | `asia-south1` | Chirp 3 のリージョン |
| `--chirp-model` | `chirp_3` | Chirp モデル ID |
| `--chirp-language` | `ja-JP` | BCP-47 言語コード |
| `--chirp-gcs-bucket` | - | 55 秒超音声の `batch_recognize` 中継バケット |
| `--no-diarize` | - | pyannote 話者分離をスキップ |
| `--scene-threshold` | `27.0` | シーン検出の閾値 |
| `--silence-db` | `-35.0` | 無音検出の閾値 (dB) |

### 出力ファイル

実行後、`--out` で指定したディレクトリに以下が生成されます:

```
runs/<run_id>/
├── meta.json        # 実行メタデータ
├── audio.wav        # 抽出した音声
├── transcript.json  # 文字起こし結果
├── shots.json       # シーン検出結果
├── silence.json     # 無音区間
├── events.json      # 編集イベント
├── pattern.json     # パターン情報
└── logs/            # 各フェーズのログ
```

## ディレクトリ構成

```
worker/
├── pyproject.toml       # 依存関係・ビルド設定
├── uv.lock              # ロックファイル
├── .python-version      # Python バージョン指定
├── README.md            # このファイル
├── CLAUDE.md            # Claude Code 用ルール
├── src/
│   ├── __init__.py
│   ├── cli.py           # CLI エントリーポイント
│   ├── config.py        # 設定管理
│   ├── pipeline/
│   │   ├── runner.py    # パイプライン実行制御
│   │   └── types.py     # 型定義
│   ├── audio/
│   │   ├── extract.py   # 音声抽出
│   │   └── silence.py   # 無音検出
│   ├── asr/
│   │   ├── transcribe.py # 文字起こし
│   │   └── diarize.py   # 話者分離 (TODO)
│   ├── video/
│   │   └── scenes.py    # シーン検出
│   ├── merge/
│   │   ├── events.py    # イベント生成
│   │   └── pattern.py   # パターン生成
│   └── utils/
│       ├── io.py        # ファイル I/O
│       ├── time.py      # 時刻関連
│       └── command.py   # コマンド実行
└── tests/
```

## 関連ドキュメント

- [実装順序](../docs/implementation/implementation-order.md)
- [プロダクト設計書](../docs/design/product-design.md)
- [チャット / AI パイプライン設計](../docs/design/chat-design.md)
