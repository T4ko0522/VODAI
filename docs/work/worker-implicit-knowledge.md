# 引き継ぎ: worker (Python) の暗黙的情報

`worker/README.md` に**書かれていない**、コードを読まないと分からない挙動・ハマりどころ集。env 表・CLI・採用モデルの正は worker/README.md を参照。

## 1. 設計と実装のズレ (まずここを読む)

- **intent 抽出・preference 更新は worker に存在しない**。CLAUDE.md のレイヤー責務には worker の担当と書かれているが、実装済みの worker 出力は ASR / 話者分離 / 感情 / ショット / 無音 / events / pattern / highlights の JSON 群のみ。未実装なのか責務が移ったのかは後任が設計書と突き合わせて判断すること。
- worker/README.md のディレクトリ構成は `src/infra/emotion_model.py` と記載しているが、実体は `src/infra/emotion/` パッケージ (`predictor.py` / `wav2vec2_regression.py` / `constants.py`)。README が古い。
- **本番 Docker では FT モデル v5 が使われていない** (詳細は [worker-deploy.md](worker-deploy.md) §3)。

## 2. ジョブループの癖 (`src/job_loop.py`, `src/infra/redis_queue.py`)

- キュー: `vodai:jobs:analyze` を BRPOP (timeout 5 秒 — シャットダウン応答性のための設計)、結果は `vodai:results:analyze` へ LPUSH。扱うジョブ種別は `analyze` 固定。
- **worker はジョブを再試行しない**。1 ジョブ 1 回処理し、失敗でも必ず `status="failed"` + エラーコードを push する。リトライ判断は Go backend 側 (`attempt` をエコーバックする前提)。
- エラーコード分類: `ERR_INVALID_INPUT` (ValueError) / `ERR_TRANSIENT` / `ERR_PERMANENT` / `ERR_WORKER_INTERNAL` / `ERR_PIPELINE_FAILED` (パイプライン非 0 終了)。Go 側のリトライ設計はこの分類に依存する。
- リトライが存在するのは **ASR クライアント層のみ** (`retry.py`): TransientError に指数バックオフ (最大 3 回、base 1s、cap 30s)。PermanentError は即伝播。
- 作業ディレクトリは `tempfile.mkdtemp` → `finally` で必ず削除。結果の保存 prefix は `analysis/{user_id}/{project_id}/{job_id}` で **job_id を含むため再解析しても上書きされない** (古い解析結果が残り続ける)。

## 3. モデルロードの癖

- **全モデル遅延ロード + ジョブ毎に再ロード** (プロセス常駐キャッシュなし)。pyannote は初回インスタンス化時、emotion は `detect_emotion` 実行毎に生成。ジョブ数が増えるとロードコストが効いてくる (改善候補)。
- `EMOTION_DEVICE=cuda` / diarize の device 指定時に `torch.cuda.is_available()` が False だと **PermanentError で即失敗しフォールバックしない**。CPU マシンで cuda を指定しないこと。
- torch / torchaudio は **CUDA cu124 ホイールに explicit index で固定** (`pyproject.toml`)。GPU の無い環境でも CUDA ビルドが入る (イメージサイズ・互換性の注意点)。
- `DEFAULT_EMOTION_MODEL` は `__file__` から `parents[3]/models/emotion-ja-v5` の**絶対パスを実行時解決**する。wheel としてインストールすると `__file__` が site-packages 配下になりこのパスは存在しない → その場合 `EMOTION_MODEL` env での上書きが必須 (constants.py の docstring に明記)。

## 4. pyannote (話者分離) の壊れやすさ

- `pyannote/speaker-diarization-3.1` は **HF gated model**。トークンのアカウントが利用規約に同意していないとロードが失敗して PermanentError になる (アカウント移管時の再同意は [accounts-migration.md](accounts-migration.md) 参照)。
- **`HF_TOKEN` が空だと `ENABLE_DIARIZATION` の値に関係なく強制 disable** (`settings.py`)。「ENABLE_DIARIZATION=true にしたのに diarize されない」時はまずトークンを疑う。
- 動作に **3 つの monkey-patch** が必須 (`pyannote_diarize.py`)。依存を上げると壊れる典型ポイント:
  1. huggingface-hub >= 1.0 で削除された `use_auth_token` → `token` への翻訳
  2. PyTorch 2.6 の `torch.load(weights_only=True)` 既定化の巻き戻し
  3. speechbrain LazyModule の ImportError 漏れ修正
  → **pyannote / torch / huggingface-hub / speechbrain のバージョン更新時はこのパッチ 3 点の要否を必ず再確認**。
- diarize 結果 (turns) が空でも例外にせず `speaker_id=None` で処理続行する。

## 5. ASR バックエンドの制約

### Voxtral (Mistral) — 本番デフォルト

- **内蔵 diarization は常に off** (日本語/ゲーム音声で不安定なため)。話者分離は pyannote 担当。
- API 制約: `diarize=True` を使う場合 `timestamp_granularity="segment"` 必須 (word 指定は 422)。
- モデルは `voxtral-mini-latest` 固定、タイムアウト 5 分。char 単位セグメントを `subtitle_assembly` で phrase 化する。

### Chirp (GCP)

- 音声 55 秒以下は sync `recognize`、超過は **GCS ステージング + `batch_recognize`**。`CHIRP_GCS_BUCKET` 未設定で 55 秒超を投げると **PermanentError**。
- GCS 中継 blob は `vodai-chirp-tmp/{uuid}/...` に置かれ finally で best-effort 削除 (失敗すると残骸が残る)。バッチ結果ポーリング上限 30 分。
- `GCP_PROJECT_ID` は env 未設定なら SA JSON の `project_id` から自動抽出。
- duration 測定は ffprobe ではなく stdlib `wave` (16kHz mono WAV 前提)。

## 6. 音声の入力契約

- ffmpeg で 16kHz / mono / pcm_s16le に正規化してから各フェーズに渡す (抽出タイムアウト 600 秒)。
- emotion は WAV ヘッダを検査し **16kHz / mono / 16bit 以外は PermanentError** (契約違反の明示化)。「手元の WAV を直接食わせたら落ちる」のは仕様。
- `ffmpeg` / `ffprobe` が PATH に必須。ffmpeg 失敗は入力破損/コーデック不一致とみなし PermanentError。

## 7. 縮退動作 (落ちずに劣化するもの)

- **scenedetect の import 失敗 → 単一ショット扱いで続行** (`shots_warning` を残すのみ)。ショット分割が全部 1 個になっていたら依存壊れを疑う。
- diarize off / turns 空 → speaker_id 無しで続行。
- 感情モデルのダウンロード失敗 (OSError) は TransientError (リトライ対象)、ロード結果 None は PermanentError。

## 8. テスト実行の前提

- 単体テストは `unittest.mock` でモデル・外部依存を差し替える (1.9GB の実モデル不要・ネットワーク不要)。`uv run pytest -m "not integration"` はオフラインで通る想定。
- `integration` マーカー付きは Redis / MinIO の起動が前提 (`just docker-up`)。
- Voxtral / Chirp / HF の実 API を叩くテストは存在しない → **API 側の仕様変更はテストでは検知できない**。

## 9. パイプラインの固定順序

extract → transcript → emotion → shots → silence → events → pattern → highlights の 8 フェーズ固定 (`runner.py`)。各フェーズ結果は `meta.json` に追記される。events は決定論的ルール (`trim_silence` / `sfx`)、highlights は emotion.json の arousal / volume z-score ベース。
