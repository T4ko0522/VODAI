# Worker 感情認識周りリファクタリング調査メモ

作成日: 2026-04-29

## 目的

`worker` の感情認識周辺について、実装修正前に以下を洗い出した。

- 不要・実験用・散在しているスクリプト
- 適切ではないファイル命名、配置、責務分離
- 感情認識パイプライン、学習、評価、Notebook のレビュー結果
- 先に直すべき検証・ドキュメントのズレ

このメモではコード修正は行わず、後続リファクタリングの判断材料だけをまとめる。

## 現状の全体像

感情認識に関係するファイルは大きく 4 系統に分かれている。

| 系統 | 主なファイル | 現状の役割 |
|---|---|---|
| 実行時コード | `worker/src/domain/emotion.py`, `worker/src/infra/emotion_model.py`, `worker/src/usecase/detect_emotion.py`, `worker/src/usecase/detect_highlights.py` | パイプライン内の感情推論、`emotion.json` 生成、盛り上がり検出 |
| 学習コード | `worker/training/emotion/*.py` | データセット準備、結合、分割、fine-tuning |
| 検証・可視化スクリプト | `worker/scripts/emotion_subtitle.py`, `worker/scripts/eval_jvnv.py`, `worker/scripts/eval_vac.py`, `worker/scripts/highlight_subtitle.py` | モデル評価、字幕焼き込み、手動確認 |
| Notebook | `worker/notebooks/emotion_*.ipynb` | Colab 学習・評価手順、v3/v4 実験記録 |

生成物・ローカル成果物は `.gitignore` で概ね除外されている。

- `worker/data/`
- `worker/models/`
- `worker/runs/`
- `worker/tmp/`
- `worker/.venv/`
- `worker/gcp_service-account.json`

ただし `worker/.pytest_cache/` は `git status` 時に `Permission denied` を出しており、無視設定または権限整理が必要。

## 重要レビュー結果

### 1. 感情モデルの定数・モデルレジストリが分散している

同じベースモデル文字列が複数箇所に直書きされている。

- `worker/src/infra/emotion_model.py:23`
- `worker/src/usecase/detect_emotion.py:45`
- `worker/src/pipeline/types.py:83`
- `worker/src/config.py:25`
- `worker/src/settings.py:120`
- `worker/src/cli.py:73`
- `worker/training/emotion/finetune.py:52`
- `worker/training/emotion/prepare_jsut.py:120`
- `worker/training/emotion/prepare_reazonspeech.py:95`
- `worker/scripts/emotion_subtitle.py:32`
- `worker/scripts/eval_jvnv.py:31`
- `worker/scripts/eval_vac.py:49`

さらに FT モデルのパス表も script ごとに重複している。

- `worker/scripts/emotion_subtitle.py:33`
- `worker/scripts/eval_vac.py:50`
- `worker/scripts/eval_jvnv.py:32`

問題:

- デフォルトモデルを日本語 FT に切り替えるときに漏れやすい。
- `v1/v2/v3/v4/v5` のどれが本番採用かコードから判断しづらい。
- `worker/.claude/rules/worker/python-worker.md` では「日本語 FT」とあるが、実行時デフォルトは audeering base のまま。

推奨:

- `src/infra/emotion/constants.py` または `src/config` 側に `DEFAULT_EMOTION_MODEL` を 1 箇所へ集約する。
- 実験モデル一覧は `training/emotion/model_registry.py` などに分離し、本番設定とは混ぜない。
- `v3`, `v4`, `v5` の採用ステータスを README または `docs/` に明記する。

### 2. `training` が production wheel に含まれている

`worker/pyproject.toml:65` で wheel package が `["src", "training"]` になっている。

問題:

- 学習用コードが本番 worker パッケージに含まれる。
- training dependency group は optional だが、package としては配布対象になる。
- `training/emotion/finetune.py:48`, `prepare_jsut.py:73`, `prepare_reazonspeech.py:44` が `src.infra.emotion_model._EmotionModel` という private class に依存している。

推奨:

- 本番 wheel は `src` のみにし、学習コードは repository tool として扱う。
- 共有が必要なモデルアーキテクチャは `_EmotionModel` ではなく public な `EmotionRegressionModel` などへ改名する。
- `training` から `src.infra` の private 実装へ直接依存しない構成にする。

### 3. 感情検出 usecase の単体テストがない

`worker/tests` で `detect_emotion`, `EmotionPredictor`, `EmotionValue`, `EmotionSegment`, `EmotionResult` を直接検証するテストが見当たらない。

影響:

- `emotion.json` のスキーマ変更に気づきにくい。
- 短いセグメント skip、`speaker_id` 引き継ぎ、RMS 計算、空 transcript の挙動が未固定。
- `EmotionPredictor` を mock した軽量テストがないため、実モデルロードなしで usecase を検証できない。

推奨テスト:

- `test_detect_emotion_empty_transcript_writes_empty_result`
- `test_detect_emotion_skips_segments_shorter_than_1s`
- `test_detect_emotion_writes_rms_and_speaker_id`
- `test_read_wav_chunk_clamps_to_audio_bounds`
- `test_emotion_result_to_dict_schema`

### 4. `detect_emotion.py` が WAV 前提を検証していない

`worker/src/usecase/detect_emotion.py:23` の `_read_wav_chunk` は 16kHz mono 16bit PCM 前提で `int16` として読むが、`wave` ヘッダの `framerate`, `nchannels`, `sampwidth` を検証していない。

影響:

- `extract_audio` の出力以外が渡った場合、無音・歪み・誤った RMS になっても検出できない。
- 失敗が `PermanentError` ではなく予期しない例外または誤推論になる可能性がある。

推奨:

- `_read_wav_chunk` で WAV 仕様を検証する。
- 仕様違反は `PermanentError(step="emotion_audio_read")` として扱う。

### 5. 推論・学習・評価で共通処理が重複している

重複している処理:

- CCC 計算: `training/emotion/finetune.py:93`, `scripts/eval_jvnv.py:36`, `scripts/eval_vac.py:60`
- 音声 resample / mono 化: `training/emotion/prepare_vac.py:49`, `prepare_jsut.py:44`, `prepare_quechua.py:125`, `prepare_reazonspeech.py:160`, `scripts/eval_jvnv.py:88`
- 疑似ラベル推論: `training/emotion/prepare_jsut.py:65`, `prepare_reazonspeech.py:35`
- SRT / ASS timestamp: `scripts/emotion_subtitle.py:154`, `scripts/highlight_subtitle.py:63`, `scripts/compare_asr.py:145`, `scripts/transcribe_only.py:67`, `scripts/transcribe_chirp.py:63`
- FT モデル path map: `scripts/emotion_subtitle.py:33`, `scripts/eval_vac.py:50`, `scripts/eval_jvnv.py:32`

推奨:

- `training/emotion/metrics.py`: `_ccc`, summary
- `training/emotion/audio_io.py`: resample, load/write wav, duration filtering
- `training/emotion/pseudo_label.py`: base model pseudo labeling
- `training/emotion/model_registry.py`: experimental model labels
- `src/utils/subtitle.py` または `tools/subtitle.py`: SRT/ASS 時刻変換

### 6. ダウンロード archive の `extractall` が複数ある

外部から取得した archive に対して直接 `extractall` している。

- `worker/training/emotion/prepare_vac.py:109`
- `worker/training/emotion/prepare_jsut.py:144`
- `worker/training/emotion/prepare_quechua.py:167`
- `worker/training/emotion/prepare_dusha.py:178`
- `worker/training/emotion/prepare_escorpus.py:152`

影響:

- 研究用・ローカル実行用とはいえ、zip slip / tar path traversal の余地がある。
- `worker/.claude/rules/worker/python-worker.md:58` 以降の「外部入力は検証」方針とも合わない。

推奨:

- archive 展開ヘルパーを 1 つ作り、展開先から外へ出る path を拒否する。
- ダウンロード URL と checksum を可能な範囲で記録する。

### 7. Notebook が実験履歴として残っており、正本が曖昧

Notebook は少なくとも以下の状態が混在している。

- `emotion_finetune_colab.ipynb`: v3 学習
- `emotion_train_ssh_colab.ipynb`: v3 + SSH 接続版
- `emotion_train_v4_colab.ipynb`: v4、VAC speaker-disjoint holdout、v3 リーク解消を明記
- `emotion_eval_colab.ipynb`: 評価用だが `FT_MODEL_DIR` が `emotion-ja/best`

特に `worker/notebooks/emotion_train_v4_colab.ipynb:7` で v3 のリーク問題を明記している一方、v3 系 Notebook と評価 Notebook が同階層に残っている。

推奨:

- 正本 Notebook は `emotion_train_v4_colab.ipynb` だけにするか、v5 が現行なら新規正本へ更新する。
- v3/SSH/eval は `worker/notebooks/archive/` へ移動し、README からは参照しない。
- Notebook 内に残る `emotion-ja`, `emotion-ja-v3`, `emotion-ja-v4` の意味を整理する。

### 8. `worker/README.md` が現状とズレている

主なズレ:

- `worker/README.md:3` が `LLM / Whisper / AI` と書いているが、現状は Chirp / Voxtral / pyannote / wav2vec2。
- `worker/README.md:43` は「単体テストのみ」として `uv run pytest -q` を案内しているが、実際は integration marker 付き Redis テストも走る。
- `worker/README.md:108` の `python -m vodai_worker.cli` は現在の package 構成では不自然。entry point は `vodai-worker = "src.cli:main"`。
- `worker/README.md:146` 以降の出力ファイル一覧に `emotion.json` と `highlights.json` がない。
- `worker/README.md:166` で `worker/CLAUDE.md` を記載しているが、実体は `.claude/rules/...`。
- `worker/README.md:177` 以降に `src/asr/` を記載しているが、実際は `src/usecase/transcribe.py`, `src/infra/chirp.py`, `src/infra/voxtral.py`。

推奨:

- リファクタリング時に README を一度全面同期する。
- テストコマンドは `uv run pytest -q -m "not integration"` を単体テストとして明記する。

## 不要・集約候補スクリプト

| ファイル | 判定 | 理由 / 推奨 |
|---|---|---|
| `worker/scripts/emotion_subtitle.py` | 移動・整理 | 感情モデル比較と可視化用。`scripts/` 直下ではなく `tools/emotion/visualize_subtitles.py` か `training/emotion/evaluate/` へ。モデル表を共通化する。 |
| `worker/scripts/eval_jvnv.py` | 移動・統合 | `eval_vac.py` と CCC・モデルロード・予測処理が重複。`training/emotion/evaluate_jvnv.py` へ移すか、共通 evaluator に統合。 |
| `worker/scripts/eval_vac.py` | 移動・統合 | `finetune.py` 内の `evaluate_on_test` と近い責務。評価 CLI と training 内評価を統合したい。 |
| `worker/scripts/highlight_subtitle.py` | 移動 | 感情推論そのものではなく `highlights.json` 可視化。`tools/visualize_highlights.py` が分かりやすい。 |
| `worker/scripts/transcribe_only.py` | 感情 refactor からは除外 | ASR 手動確認用。`scripts/asr/` へ分離すると感情系と混ざらない。 |
| `worker/scripts/transcribe_chirp.py` | 感情 refactor からは除外 | ASR 手動確認用。`transcribe_only.py` と重複が多いので ASR 側で統合余地あり。 |
| `worker/scripts/compare_asr.py` | 感情 refactor からは除外 | ASR 比較用。`scripts/asr/compare.py` などへ。 |
| `worker/scripts/_chirp_smoke.py` | 削除または archive | leading underscore の実行スクリプトで、PoC / smoke の色が強い。README から参照されていない。 |
| `worker/scripts/_chirp_list_models.py` | 削除または archive | PoC 用。ruff でも import 順の指摘あり。`scripts/dev/` に移すか削除候補。 |
| `worker/notebooks/emotion_finetune_colab.ipynb` | archive | v3 用。v4 正本と混在させない。 |
| `worker/notebooks/emotion_train_ssh_colab.ipynb` | archive | SSH トンネル手順と学習手順が混在。現行正本にはしない。 |
| `worker/notebooks/emotion_eval_colab.ipynb` | archive または更新 | `FT_MODEL_DIR` が古い `emotion-ja/best`。現行モデル評価手順としては曖昧。 |
| `worker/notebooks/emotion_train_v4_colab.ipynb` | 暫定正本候補 | v3 leak 解消と holdout 評価が明記されており、最も整理されている。v5 が本命なら v5 正本へ更新。 |

## 命名レビュー

| 現在の名前 | 問題 | 推奨名 / 推奨配置 |
|---|---|---|
| `src/infra/emotion_model.py` | 推論 wrapper と wav2vec2 regression model 定義が同居。`_EmotionModel` を training が import している。 | `src/infra/emotion/predictor.py`, `src/infra/emotion/wav2vec2_regression.py` |
| `_EmotionModel` | private 名なのに学習コードから利用されている。 | `EmotionRegressionModel` など public 名 |
| `_RegressionHead` | 同上。モデルアーキテクチャの一部として public でもよい。 | `EmotionRegressionHead` |
| `training/emotion/finetune.py` | fine-tune, stage1 pretrain, evaluation, CLI が同居。 | `training/emotion/train_wav2vec2_avd.py`, `training/emotion/evaluate.py` |
| `training/emotion/dataset.py` | 汎用名すぎる。prepared dataset schema の loader。 | `training/emotion/prepared_dataset.py` |
| `training/emotion/avd_mapping.py` | 悪くはないが、カテゴリ変換だと明示した方がよい。 | `training/emotion/category_to_avd.py` |
| `scripts/emotion_subtitle.py` | 推論検証 + SRT/ASS + video burn が混在。 | `tools/emotion/visualize_model_predictions.py` |
| `scripts/highlight_subtitle.py` | subtitle より highlight 可視化が主目的。 | `tools/highlights/visualize_highlights.py` |
| `_chirp_smoke.py`, `_chirp_list_models.py` | executable script なのに private module の命名。 | `tools/dev/chirp_smoke.py`, `tools/dev/list_chirp_models.py` または削除 |

## 推奨ディレクトリ案

現行の `domain/usecase/infra` を大きく壊さず、実行時・学習・手動ツールを分ける案。

```text
worker/
├── src/
│   ├── domain/
│   │   └── emotion.py
│   ├── usecase/
│   │   ├── detect_emotion.py
│   │   └── detect_highlights.py
│   └── infra/
│       └── emotion/
│           ├── constants.py
│           ├── predictor.py
│           └── wav2vec2_regression.py
├── training/
│   └── emotion/
│       ├── audio_io.py
│       ├── category_to_avd.py
│       ├── metrics.py
│       ├── model_registry.py
│       ├── prepared_dataset.py
│       ├── pseudo_label.py
│       ├── train_wav2vec2_avd.py
│       ├── evaluate_vac.py
│       ├── evaluate_jvnv.py
│       └── prepare/
│           ├── jvnv.py
│           ├── vac.py
│           ├── quechua.py
│           ├── escorpus.py
│           ├── dusha.py
│           ├── jsut.py
│           └── reazonspeech.py
├── tools/
│   ├── emotion/
│   │   └── visualize_model_predictions.py
│   ├── highlights/
│   │   └── visualize_highlights.py
│   ├── asr/
│   │   ├── transcribe.py
│   │   └── compare.py
│   └── dev/
│       └── list_chirp_models.py
└── notebooks/
    ├── emotion_train_current_colab.ipynb
    └── archive/
```

## 実行時コードの追加レビュー

### `src/infra/emotion_model.py`

- `EmotionPredictor` のモデルロード失敗は `OSError` のみ `TransientError` 化している。CUDA OOM、invalid local path、processor/model mismatch は `WorkerError` に分類されない可能性がある。
- `predict` は入力長の上限を持たないため、ASR segment が長い場合にメモリ使用量が跳ねる可能性がある。
- `model_name` は `self._model_name` として保持されるが、local path / symlink / version の解決済み情報は出ない。

### `src/usecase/detect_emotion.py`

- `transcript.json` の dict schema validation がない。
- 1 秒未満の segment は skip されるが、結果 JSON には skipped 理由や件数が入らない。
- `rms` は保持されるが `EmotionSegment` に説明があるだけで、JSON schema としては明文化されていない。

### `src/usecase/detect_highlights.py`

- `emotion.json` の dict schema validation がない。
- `rms` がない segment は 0.0 として扱うため、古い emotion.json と混在した場合に volume highlight が不自然になる可能性がある。
- 一方で pure function `compute_highlights` はテストが厚く、現状の感情周辺では一番守られている。

## 検証結果

実行したコマンドと結果。

```text
cd worker
uv run ty check
```

結果: `All checks passed!`

```text
cd worker
uv run ruff check src training scripts tests
```

結果: 1 件失敗。

- `worker/scripts/_chirp_list_models.py:11` import block unsorted

```text
cd worker
uv run pytest -q
```

結果:

- 109 passed
- 2 errors
- error は `tests/test_integration_redis.py` の Redis 認証不足
- `pytest -q` だけだと integration marker 付きテストも走る

```text
cd worker
uv run pytest -q -m "not integration"
```

結果:

- 109 passed
- 2 deselected
- 4 warnings

## 推奨作業順

1. `worker/README.md` と `.gitignore` を先に同期する。
   - 単体テストコマンドを `-m "not integration"` に修正。
   - 出力ファイルに `emotion.json`, `highlights.json` を追加。
   - `worker/.pytest_cache/` を ignore し、権限問題も確認。

2. 感情モデル定数とモデルレジストリを分離する。
   - production default は 1 箇所に集約。
   - 実験モデル `v1/v2/v3/v4/v5` は training/tool 側へ。

3. `src/infra/emotion_model.py` を分割する。
   - public model architecture
   - inference predictor
   - constants

4. training 共通処理を抽出する。
   - metrics
   - audio IO
   - pseudo labeling
   - safe archive extraction

5. `scripts/` を整理する。
   - emotion 評価・可視化は `training/emotion` または `tools/emotion` へ。
   - ASR / Chirp PoC は emotion refactor から分離。
   - 古い `_chirp_*` は削除または archive。

6. Notebook を archive する。
   - 現行正本だけを残す。
   - v3 leak を含む Notebook は誤使用防止のため archive。

7. `detect_emotion` の単体テストを追加する。
   - モデルは mock し、WAV chunk / output schema / skip / RMS を固定する。

## 結論

現状の感情認識周りは、実行時パイプライン自体は小さくまとまっている一方で、学習・評価・可視化・Notebook が同じ階層に残り、モデル定数と実験モデルの扱いが散っている。

最初にやるべきことは「削除」よりも、正本と実験物の境界を明確にすること。特に `v3/v4/v5` の採用状態、production default model、学習手順の正本を固定すると、その後の script 削除・移動が安全に進められる。
