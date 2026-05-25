# 設計書：名称 (仮) VODAI - ぼっだい

## 1. 概要

### 1.1 プロダクト概要

VODAI は、**使うほどに "自分専用の編集者" へ育つ**動画編集 Web アプリケーションである。

ユーザーはまず基本的な編集機能（カット・字幕・トランジション等のプリセット適用、LLM との対話による編集指示）を使って動画を編集する。
VODAI はその過程で **ユーザーの編集行動を継続的に観察・学習** する。
具体的には、対話での指示内容、提案の採用/却下、手動での微調整パターンなどから **編集嗜好を構造化プロファイルとして蓄積** し、以降の提案品質を段階的に向上させる。

理想としては、素材をアップロードするだけで AI がユーザー好みの編集を自動で仕上げる — **「編集しなくていい編集ツール」** を掲げる。
現実的には、学習した嗜好をもとに **高精度な編集ドラフトを自動生成し、ユーザーが微調整するだけで済む** 状態を実用上のゴールとする。

技術的には Remotion × React をコア編集エンジンとし、LLM が意図理解と編集方針策定を、AI コーディングエージェントが Remotion 用 React コード生成を担う。

### 1.2 主要機能

* 動画アップロード/管理
* Remotionプレビュー（クライアント）
* エクスポート（サーバー側Remotionレンダ）
* LLM対話による編集指示/提案
* **編集嗜好の学習と自動提案の最適化**
* 自動文字起こし + 話者分離 + 感情検出
* **シーン検出による自動カット点抽出**
* タイムライントラック単位の Mute / Solo / Lock、ClipEffects (brightness / contrast / saturation / hue / blur / grayscale)、映像フェードイン/アウト
* 文字起こしパネル / シーン Storyboard / 自動シーン分割 (Worker 解析結果の UI 接続)
* Reactプリセットの適用（簡単な編集作業用）
* Reactコードエディタ（デバッグ用。ユーザーが直接編集する想定はない）
* ユーザーダッシュボード/設定/使用量表示

---

## 2. 目的と非目的

### 2.1 目的

* **使い続けるほど編集が楽になる**：編集嗜好の学習により提案精度が向上し、最終的にはドラフト自動生成＋微調整で完結する体験を目指す
* 対話を通じて編集意図を明確化し、短時間で動画編集を完了できる
* Remotion×Reactの表現力を活かし、テンプレート/演出の拡張性を確保する
* クライアントで高速にプレビューし、反復（会話→変更→確認）を成立させる
* エクスポートはサーバー側で安定して再現可能にする

### 2.2 非目的（初期）

* ブラウザ内でのmp4最終書き出し（サーバー依存）
* 任意のユーザー生成Reactを無制限にサーバー実行（安全境界が重い）
* 高度なNLE（Premiere等）同等の全機能

---

## 3. 技術スタック

* **Frontend**: Next.js, TypeScript, TailwindCSS, Radix UI (shadcn/ui)
* **Backend**: Next.js（CRUD/API）, Go（ジョブ管理/並列/レンダ制御）
* **Worker**: Python（音声認識、感情検出、シーン検出）
  * **ASR + 話者分離**: Voxtral
  * **感情検出**: audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim（AVD 連続値）→ 日本語 FT
  * **シーン検出**: scenedetect
* **LLM**: Go Backend が Gemini API を直接呼び出し（OpenAI 互換エンドポイント）
* **DB**: Supabase Postgres（Auth + アプリDB）
* **Storage**: MinIO（動画素材/生成物）, Supabase Storage（アバター画像）
* **Queue**: Redis（Go ↔ Python Worker 間のジョブキュー。チャット SSE にも利用）

---

## 4. コンポーネント責務

### Frontend（Next.js）

* UI（LP、認証、編集画面、ダッシュボード等）
* Remotionプレビュー（クライアント側）
* LLMチャットUI（会話、提案、差分適用、Undo）
* Reactプリセット適用UI
* Reactコードエディタ（デバッグ用）

### Next.js Backend（CRUD/API）

* Supabase SDKで以下を担当（原則CRUD）
  * ユーザー/プロジェクト/ジョブメタデータ
  * MinIO署名URL発行
  * 認証関連（Signup/Signin/OAuth/Reset）
* ルール：**基本はCRUDのみ**（ビジネスロジックはGo/Python側へ寄せる）

### Go Backend（Core）

* ジョブ管理（状態遷移、リトライ、キャンセル）
* Redis キュー制御（Go → Python Worker へのジョブ投入）
* レンダワーカー制御（エクスポート）
* LLM 直接呼び出し（意図分類・コード生成・嗜好メモリ抽出。Gemini API）
* AIパイプライン制御（LLM + Worker の結果を統合）

### Python AI Worker

* ASR + 話者分離（Voxtral）
* 感情検出（wav2vec2 → 日本語 FT）
* シーン検出（scenedetect）

> LLM 対話（意図分類・コード生成）と嗜好メモリは **Go Backend が直接 LLM API を呼び出す**。
> Python Worker は ML 推論処理に専念する（`docs/design/chat-design.md` 参照）。

---

## 5. データ設計

### 5.1 エンティティ（概念）

* User / EmailVerification（認証）
* Project（動画編集プロジェクト）
* CodeArtifact（Remotion Reactコード/プリセット）
* RenderJob / RenderOutput（エクスポートジョブ/生成物）
* PreferenceProfile（嗜好プロファイル）
* Conversation / ChatMessage（チャット）
* UsageEvent / AuditLog（課金/監査）

> 素材管理は MinIO オブジェクトキーで直接管理（DB テーブルなし）。
> 文字起こし・字幕・話者区間は MinIO に JSON 保存。
> 編集状態は workspace-store（Zustand + IndexedDB）でクライアント管理。

### 5.2 ストレージ（MinIO）キー設計案

* `analysis/{userId}/{projectId}/{assetId}/{jobId}/` — scenes.json, transcript.json, speakers.json, merged.json（jobId を含めることで、同一 asset の再分析時に過去ジョブの成果物を上書きしない）
* `artifacts/{userId}/{projectId}/{codeId}/manifest.json` + `files/...`
* `renders/{userId}/{projectId}/{jobId}/output.mp4`

---

## 6. 編集モデル

### 6.1 方針

* **Reactコード** のみ。ユーザーはコードを直接触らない。
* **簡単な編集**：あらかじめ用意した **Reactコードのプリセット** を UI から適用。
* **高度な編集**：LLM 対話で意図を伝え、AI がRemotion Reactコードを生成・更新。
* **コードエディタ**：デバッグ用途でのみ公開。一般ユーザー向け機能ではない。

### 6.2 統合方針

* "最終的なレンダ入力"は **Projectの現在状態（Reactコード）** として一貫させる。
* プリセットは「テンプレ/演出レイヤー」「コンポーネント構成」に沿った再利用可能なコード群。
* **プレビュー**はクライアントで即時。
* **エクスポート**は Go (jobs/render) → 自前 Docker sandbox (Remotion SSR) → MinIO アップロードで確定。

---

## 7. ジョブ設計

### 7.1 RenderJob 状態遷移

* `queued` → `running` → `uploading` → `done`
* 失敗時：`failed`（リトライ回数を保持）
* ユーザー操作：`cancel_requested` → `cancelled`

### 7.2 冪等性

* `jobId` を冪等キーにし、再実行でも「同じ出力先 or 新規出力先」の方針を固定
* 出力を上書きする場合は世代管理が必要（`jobId + attempt`）

### 7.3 リトライ

* 指数バックオフ
* DLQ（dead letter queue）に移動
* UIから再試行可能

---

<!-- TODO: LLM/メモリ設計（役割分担・嗜好メモリ・安全境界）を再検討 -->
## 8. LLM/メモリ設計

TBD

---

## 9. セキュリティ設計

* Auth：Supabase（OAuth含む）
* RLS：ユーザー毎のデータ分離
* 生成コード/テンプレ：安全境界の明確化（Trusted/Untrustedの区別を将来設計に含める）
* レート制限：LLM/エクスポート APIは必須（濫用対策）
* 監査ログ：ジョブ実行履歴、生成物、エラー
* **HFトークン管理**：Hugging Face トークンはサーバ側シークレット管理（DBに平文保存しない）

---

## 10. 運用・監視

* ジョブ監視：queue深さ、処理時間、失敗率、再試行率
* レンダ監視：平均レンダ時間、エクスポート成功率
* ストレージ監視：容量、エグレス
* LLM監視：トークン使用量、コスト、応答遅延
