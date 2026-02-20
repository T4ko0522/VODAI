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
uv run pytest
```

## パイプライン実行

```bash
# CLI コマンドとして実行
uv run vodai-worker run --input <動画ファイル.mp4>

# または Python モジュールとして
uv run python -m vodai_worker.cli run --input <動画ファイル.mp4>

# 出力先を指定
uv run vodai-worker run --input video.mp4 --out runs/my-run

# CUDA + whisperx を使用
uv run vodai-worker run \
  --input video.mp4 \
  --asr-backend whisperx \
  --whisper-device cuda \
  --whisper-compute-type float16
```

### 主なオプション

| オプション | デフォルト | 説明 |
|------------|------------|------|
| `--input` | (必須) | 入力動画ファイル |
| `--out` | `runs/<run_id>` | 出力ディレクトリ |
| `--asr-backend` | `faster-whisper` | `faster-whisper` or `whisperx` |
| `--whisper-model` | `large-v3` | Whisper モデル名 |
| `--whisper-device` | `cpu` | `cpu` or `cuda` |
| `--whisper-compute-type` | `float32` | `float32`, `float16`, `int8` |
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

- [音声認識設計書](../docs/voice-recognition-system.md)
- [実装順序](../docs/implementation-order.md)
- [プロダクト設計書](../docs/product-design.md)
