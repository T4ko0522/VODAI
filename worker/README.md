# VODAI Worker

Python ワーカー - ASR (Voxtral / Chirp 3) + 話者分離 (pyannote) + 感情推論 (wav2vec2) + シーン / 無音 / ハイライト検出を担う AI パイプライン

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
# 単体テストのみ（integration マーカーを除外）
uv run pytest -q -m "not integration"

# 統合テストのみ（Redis/MinIO が起動している必要あり）
uv run pytest -q -m integration

# 全件
uv run pytest -q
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
| `GCP_PROJECT_ID` | ⚠️ | - | `ASR_BACKEND=chirp` のとき必須。`GOOGLE_APPLICATION_CREDENTIALS` が指す SA JSON に `project_id` があれば省略可 |
| `GOOGLE_APPLICATION_CREDENTIALS` | ⚠️ | - | `ASR_BACKEND=chirp` のとき必須 (サービスアカウント JSON のパス)。env に `GCP_PROJECT_ID` が無ければここから自動抽出する |
| `CHIRP_LOCATION` | - | `asia-south1` | Chirp 3 のリージョン |
| `CHIRP_MODEL` | - | `chirp_3` | Chirp モデル ID |
| `CHIRP_LANGUAGE` | - | `ja-JP` | BCP-47 言語コード |
| `CHIRP_GCS_BUCKET` | - | - | 55 秒超の音声 (`batch_recognize`) を中継する GCS バケット |
| `HF_TOKEN` | ✅ | - | pyannote (HuggingFace) アクセストークン |
| `EMOTION_MODEL` | - | `models/emotion-ja-v5` | 感情検出モデル(下記「感情モデルの採用ステータス」参照) |
| `EMOTION_DEVICE` | - | `cpu` | `cpu` or `cuda` |

### 感情モデルの採用ステータス

production default は最新の日本語 FT モデル `models/emotion-ja-v5` (worker/ ディレクトリ相対のローカルパス)。新しい FT 版を昇格するときは `src/infra/emotion/constants.py` の `DEFAULT_EMOTION_MODEL` 1 箇所を更新する。

| label | 配置 / 識別子 | ステータス | 備考 |
|---|---|---|---|
| `audeering-base` | `audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim` | external | Stage 1 / 2 FT のベースモデル。HuggingFace Hub 経由で取得 |
| `v1` | `worker/emotion-ja/best` | archived | 初期 FT プロトタイプ |
| `v2` | `worker/emotion-ja-v2/best` | archived | 第 2 世代 |
| `v3` | `worker/models/emotion-ja-v3/best` | archived | 表面 CCC 0.811 はリーク込みの値、v4 で解消 |
| `v4` | `worker/models/emotion-ja-v4` | archived | speaker-disjoint holdout、unseen-speaker CCC 0.7561 |
| `v5` | `worker/models/emotion-ja-v5` | **production** | 現行 production default |

ローカルに該当モデルが無い環境では `EMOTION_MODEL=audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim` でベースモデルにフォールバックできる(精度は production 比較で劣る)。

評価・可視化スクリプト (`scripts/eval_vac.py`, `scripts/eval_jvnv.py`, `scripts/emotion_subtitle.py`) は `training/emotion/model_registry.py` の `EMOTION_MODELS` を真の参照元とする。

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
├── meta.json        # 実行メタデータ・各 phase の結果
├── audio.wav        # 抽出した音声 (16kHz mono)
├── transcript.json  # ASR + 話者分離結果
├── speakers.json    # 話者ターン (diarize=true のとき)
├── emotion.json     # wav2vec2 による Arousal / Valence / Dominance
├── shots.json       # シーン検出結果
├── silence.json     # 無音区間
├── events.json      # 編集イベント
├── pattern.json     # パターン情報
├── highlights.json  # 盛り上がり区間 (arousal / volume z-score)
└── logs/            # 各フェーズのログ
```

## ディレクトリ構成

```
worker/
├── pyproject.toml          # 依存関係・ビルド設定
├── uv.lock                 # ロックファイル
├── .python-version         # Python バージョン指定
├── README.md               # このファイル
├── src/
│   ├── cli.py              # CLI エントリーポイント
│   ├── config.py           # RunnerConfig 組み立て
│   ├── settings.py         # 環境変数ロード (WorkerSettings)
│   ├── job_loop.py         # Redis BRPOP ジョブループ
│   ├── errors.py           # WorkerError / TransientError / PermanentError
│   ├── domain/             # 値オブジェクト (asr / emotion / highlights)
│   ├── pipeline/
│   │   ├── runner.py       # パイプライン全 phase 制御
│   │   └── types.py        # MetaState / PhaseResult / RunnerConfig
│   ├── audio/
│   │   ├── extract.py      # ffmpeg で音声抽出
│   │   └── silence.py      # 無音検出
│   ├── video/
│   │   └── scenes.py       # PySceneDetect でシーン検出
│   ├── usecase/
│   │   ├── transcribe.py   # ASR backend dispatcher (voxtral / chirp)
│   │   ├── speaker_merge.py        # ASR セグメントへ話者 ID をマージ
│   │   ├── subtitle_assembly.py    # Voxtral char→phrase アセンブリ
│   │   ├── detect_emotion.py       # 感情推論 (wav2vec2)
│   │   └── detect_highlights.py    # arousal / volume z-score
│   ├── infra/
│   │   ├── voxtral.py              # Mistral Voxtral API
│   │   ├── chirp.py                # Google Speech-to-Text v2 (Chirp 3)
│   │   ├── pyannote_diarize.py     # pyannote-audio diarization
│   │   ├── emotion_model.py        # wav2vec2 推論ラッパー
│   │   ├── redis_queue.py          # Redis JobMessage / ResultMessage
│   │   └── minio_storage.py        # MinIO 入出力
│   ├── merge/
│   │   ├── events.py       # 編集イベント生成
│   │   └── pattern.py      # パターン情報生成
│   └── utils/
│       ├── io.py           # ファイル I/O
│       ├── time.py         # 時刻ユーティリティ
│       ├── retry.py        # 指数バックオフ
│       └── command.py      # コマンド実行
├── training/
│   └── emotion/            # 感情モデル fine-tuning スクリプト
├── scripts/                # PoC / 評価 / 比較スクリプト
├── notebooks/              # Colab 学習 / 評価ノート
└── tests/                  # pytest テスト
```

ルール定義は `.claude/rules/worker/python-worker.md` を参照。

## 関連ドキュメント

- [実装順序](../docs/implementation/implementation-order.md)
- [プロダクト設計書](../docs/design/product-design.md)
- [チャット / AI パイプライン設計](../docs/design/chat-design.md)
