# 音声認識 + 話者分離 + シーン検出 設計書（VODAI向け）

## 1. 目的

* **動画から編集に使える“構造化データ”**を生成する

  * シーン境界（カット点）
  * 文字起こし（日本語 / 英語）
  * **単語/セグメントのタイムコード**
  * **話者ラベル（Speaker A/B…）**
* 生成結果を Remotion / UI / LLM 指示生成に渡しやすい形にする
* 依存関係（PyTorch/CUDA と OpenCV/NumPy）の衝突を避け、**本番で壊れにくい運用**にする

---

## 2. 技術選定（前提）

* ASR：**faster-whisper**
* アライン + 話者分離：**whisperx（pyannote diarization 使用）**
* シーン検出：**scenedetect**
* 音声抽出・整形：**ffmpeg**（必須）
* 永続化：Supabase（DB）、オブジェクトストレージ（MinIO想定）

---

## 3. 非目標

* 話者を実名（ユーザー名）に自動同定する（現状は Speaker A/B…）
* 完全自動で100%正しい話者分離（**UIで修正できる前提**）
* すべてを1コンテナ/1 venv に詰め込む（安定性優先で分離）

---

## 4. アーキテクチャ概要（分離設計）

### 4.1 サービス分割（推奨：2ワーカー）

**A. Video Analyze Worker（CPU寄り）**

* scenedetect：シーン境界検出
* ffmpeg：動画→音声（WAV/16k/mono）抽出、必要ならシーン区間のメタ生成

**B. ASR + Align + Diarization Worker（GPU寄り）**

* faster-whisper：文字起こし
* whisperx：alignment（単語/トークン単位タイムコード）
* whisperx + pyannote：話者分離（全体一括推奨）

> 目的：OpenCV/NumPy と PyTorch/CUDA の衝突を隔離し、障害切り分けとスケールを簡単にする。

---

## 5. データフロー

### 5.1 パイプライン（推奨：全体音声で diarization → シーンへ割当）

1. **動画アップロード**（MinIO）
2. Video Analyze Worker

   * scenedetect で **scene list** 生成
   * ffmpeg で **audio.wav（16k/mono）** 生成
3. ASR Worker

   * faster-whisper で **segments（文）**生成
   * whisperx で **word alignment** 付与
   * whisperx+pyannote で **speaker turns** 生成
4. **マージ処理（同ワーカー内）**

   * word/segment に speaker を付与（時間重なりで割当）
   * scene と transcript を時間で紐付け（scene単位の字幕・会話抽出）
5. 結果保存（DB + オブジェクトストレージ）→ UI/LLM/Remotionへ

### 5.2 なぜ「diarizationを全体一括」推奨か

* 区間分割して話者分離すると、**話者クラスタが区間ごとに別人扱い**になりやすい
* 一括で話者埋め込み・クラスタリングしてから、後で scene に割る方が安定

---

## 6. ジョブ設計（キューとステート）

### 6.1 ジョブ種別

* `video.analyze`：scene検出 + audio抽出
* `asr.transcribe`：ASR + alignment
* `asr.diarize`：話者分離（重いので分離可能だが、初期は統合でもOK）
* `asr.merge`：speaker付与 + scene割当 + 出力生成

> 初期実装では `asr.transcribe` の中に `diarize` と `merge` を同梱してもよい。
> ただし運用・課金・失敗率を見て `diarize` を独立ジョブに昇格する。

### 6.2 ステート（例）

* `queued` → `running` → `succeeded` / `failed` / `canceled`
* `retry_count`, `error_code`, `error_detail`, `started_at`, `finished_at`
* **冪等性キー**：`(project_id, asset_id, pipeline_version, params_hash)`

---

## 7. 生成物（アウトプット仕様）

### 7.1 Scene 出力（例：DBにJSON、または storage にJSON）

* `scenes[]`

  * `scene_id`
  * `start_ms`, `end_ms`
  * `confidence`（検出スコア）
  * `method`（threshold/内容ベースなど）

### 7.2 Transcript（segments）

* `segments[]`

  * `segment_id`
  * `start_ms`, `end_ms`
  * `text`
  * `language`（`ja`/`en`/`mixed`）
  * `speaker_id`（後付け）
  * `words[]`（任意）

    * `start_ms`, `end_ms`
    * `token`（日本語は“単語”が不安定なので token/char 寄りでも許容）
    * `confidence`（あれば）

### 7.3 Speaker Turns（話者区間）

* `speakers[]`

  * `speaker_id`（`spk_0`, `spk_1`…）
  * `turns[]`

    * `start_ms`, `end_ms`
    * `confidence`（あれば）

### 7.4 Scene × Transcript の割当

* `scene_transcripts[]`

  * `scene_id`
  * `segments[]`（そのscene時間帯に交差するsegment）
  * `dominant_speakers[]`（シーンの主要話者）

---

## 8. DB / Storage 設計（最小）

### 8.1 Storage（MinIO）

* `assets/{asset_id}/original.mp4`
* `assets/{asset_id}/audio.wav`
* `assets/{asset_id}/analysis/scenes.json`
* `assets/{asset_id}/analysis/transcript.json`
* `assets/{asset_id}/analysis/speakers.json`
* `assets/{asset_id}/analysis/merged.json`

### 8.2 DB（Supabase Postgres）

**テーブル候補（必要最低限）**

* `media_assets`

  * `id`, `project_id`, `storage_key_original`, `duration_ms`, `created_at`
* `analysis_jobs`

  * `id`, `asset_id`, `type`, `status`, `params_json`, `error_json`, `timestamps...`
* `analysis_artifacts`

  * `id`, `asset_id`, `kind`（`scenes/transcript/speakers/merged`）
  * `storage_key`, `version`, `created_at`

> transcript を細粒度に検索したい段階になったら、`transcript_segments` の正規化を追加する。

---

## 9. 実行環境・依存分離

### 9.1 コンテナ分割（推奨）

* `worker-video`：scenedetect + ffmpeg + opencv
* `worker-asr`：faster-whisper + whisperx + (pyannote) + torch

### 9.2 GPU/CPU スケール方針

* `worker-video`：CPUスケール（同時実行数多め）
* `worker-asr`：GPUスケール（VRAM/モデルサイズで同時数制限）

---

## 10. 設定（コンフィグ設計）

### 10.1 ASRパラメータ（例：プロファイル化）

* `model`: `large-v3-turbo`（標準） / `large-v3`（高品質フォールバック）
* `language_mode`: `auto` or `fixed(ja/en)`
* `vad`: on/off（幻覚低減に寄与）
* `beam_size`: 低〜中（品質/速度のバランス）
* `temperature`: 固定 or 小さめ（ブレ抑制）

### 10.2 Diarizationパラメータ

* `min_speakers`, `max_speakers`（任意入力）
* “不明” を許容：スコアが低い区間は `unknown` に落とす設計も検討

### 10.3 SceneDetectパラメータ

* `threshold`（デフォルト値を決め、UIで再解析できるように）
* `min_scene_length`（短すぎるシーン乱立を防ぐ）

---

## 11. エラー処理・リトライ戦略

### 11.1 よくある失敗と対策

* 音声フォーマット不正 → **ffmpeg で必ずWAV/16k/mono化**
* diarization のモデル取得失敗（HFトークン/規約/ネットワーク）
  → トークンのローテーション、キャッシュ、起動時プリフェッチ
* GPU OOM
  → 同時実行数の制限、モデルサイズ切替（turboへ）、chunk化

### 11.2 リトライ設計

* `video.analyze`：リトライ有効（同じ入力で再現性高い）
* `asr.transcribe`：リトライ有効（OOMは同設定で再発しがち→パラメータダウングレードリトライ）
* `asr.diarize`：失敗率が高い場合は “任意機能” として扱い、**部分成功**を許容（ASRは成功、話者分離だけ失敗）

---

## 12. セキュリティ・秘密情報

* HFトークンは **サーバ側のシークレット管理**（DBに平文保存しない）
* 出力に個人情報が含まれる可能性がある前提で、共有/公開フローには既存の「警告」方針と整合

---

## 13. 観測性（運用で必須）

* ジョブ単位のメトリクス

  * 処理時間（各ステージ）
  * GPUメモリ使用
  * 失敗率（OOM / decode error / HF fetch error）
* 成果物品質のサンプリング

  * “致命語”誤認（数値・固有名詞・否定語）
  * speakerの入れ替わり頻度（境界付近）

---

## 14. UI/編集体験に関する最低要件（話者分離前提）

* Speaker A/B… の **名称変更**（ユーザーが「自分」「相手」等に）
* 区間の **手動修正**（speakerターンを分割・結合・再割当）
* diarization 失敗時：speaker表示をOFFにできるフォールバック

---

## 15. 実装順（安全な導入ステップ）

1. `video.analyze`：scene + audio.wav 生成を安定化
2. `asr.transcribe`：faster-whisper で segments 生成（まず字幕が出る状態）
3. `alignment`：whisperx で word/token 時間を付与（編集精度UP）
4. `diarization`：whisperx+pyannote を追加（UI修正導線も同時に）
5. `scene×transcript` マージの精度改善（境界ルール最適化、短シーン処理）

---

## 付録A：マージロジックの基本ルール（仕様として固定推奨）

* `segment` に speaker を付ける：

  * `segment` の時間帯で最も重なる `speaker turn` を採用
  * 重なりが僅少なら `unknown`
* `scene` に `segment` を割る：

  * 交差（overlap）するものを入れる
  * scene境界で `segment` を分割するかは後段（字幕生成）で判断（初期は分割しないでOK）

---

## 付録B：Remotion / LLM 連携

### B.1 Remotion との接続点

音声認識の出力は Remotion プリセット/コンポーネントに以下の形で渡される：

* **字幕コンポーネント**：`subtitle_segments[]` を受け取り、タイムコードに基づいて字幕を描画
* **話者表示**：`speaker_id` に基づいて字幕の色/位置/スタイルを変更
* **シーン遷移**：`scenes[]` の `cut_points_ms` を参照してトランジション挿入

### B.2 LLM 対話との接続点

LLM（Python AI Worker）は音声認識結果を以下の用途で使用：

* **意図理解**：transcript テキストから動画内容を把握し、編集提案の精度を向上
* **話者コンテキスト**：「Speaker A の発言をカットして」等の指示を解釈
* **自動編集提案**：無音区間の自動カット、話者交代点でのトランジション挿入等

### B.3 データフロー図

```
┌─────────────────────────────────────────────────────────────────┐
│                        Python AI Worker                         │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐   ┌─────────────┐   ┌─────────────────────┐   │
│  │ scenedetect │   │faster-whisper│   │ whisperx + pyannote │   │
│  │ (CPU)       │   │ (GPU)       │   │ (GPU)               │   │
│  └──────┬──────┘   └──────┬──────┘   └──────────┬──────────┘   │
│         │                 │                      │              │
│         ▼                 ▼                      ▼              │
│    scenes.json      transcript.json        speakers.json        │
│         │                 │                      │              │
│         └─────────────────┴──────────────────────┘              │
│                           │                                     │
│                           ▼                                     │
│                     merged.json                                 │
└───────────────────────────┬─────────────────────────────────────┘
                            │
            ┌───────────────┼───────────────┐
            ▼               ▼               ▼
      ┌──────────┐   ┌───────────┐   ┌────────────┐
      │ Remotion │   │ LLM 対話  │   │ 字幕 UI    │
      │ プリセット│   │ コンテキスト│   │ 編集 UI    │
      └──────────┘   └───────────┘   └────────────┘
```

### B.4 関連ドキュメント

* プロダクト全体設計：`docs/product-design.md`
* 実装順序：`docs/implementation-order.md`（Phase 7 参照）