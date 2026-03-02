# 設計書：名称 (仮) VODAI - ぼっだい

## 1. 概要

### 1.1 プロダクト概要

Remotionを軸に、**Reactコード**で動画編集を行うWebアプリケーション。簡単な編集は**Reactコードのプリセット**を用意し、それを適度に適用する形で行う。
ユーザーはLLMと対話しながら「どのような編集をしたいか」を指示し、LLMがその意図をもとに **AIコーディングエージェント** にRemotion用Reactコード生成（またはプリセット適用）を指示する。
また、対話履歴や編集の採用/却下から **ユーザーの好み（編集嗜好）をメモリとして蓄積**し、継続利用で提案品質を改善する。

### 1.2 主要機能

* 動画アップロード/管理
* Remotionプレビュー（クライアント）
* エクスポート（サーバー側Remotionレンダ）
* LLM対話による編集指示/提案
* Whisperによる自動文字起こし（字幕生成）
* **話者分離による発話者識別**（Speaker A/B…）
* **シーン検出による自動カット点抽出**
* Reactコードエディタ（手動編集 + IDE連携想定）
* Reactプリセットの適用（簡単な編集作業用）
* ユーザーダッシュボード/設定/使用量表示

---

## 2. 目的と非目的

### 2.1 目的

* 対話を通じて編集意図を明確化し、短時間で動画編集を完了できる
* Remotion×Reactの表現力を活かし、テンプレート/演出の拡張性を確保する
* クライアントで高速にプレビューし、反復（会話→変更→確認）を成立させる
* エクスポートはサーバー側で安定して再現可能にする
* 継続利用でユーザー嗜好に最適化される

### 2.2 非目的（初期）

* ブラウザ内でのmp4最終書き出し（サーバー依存）
* 任意のユーザー生成Reactを無制限にサーバー実行（安全境界が重い）
* 高度なNLE（Premiere等）同等の全機能

---

## 3. システム構成

## 3.1 技術スタック

* **Frontend**: Next.js, TypeScript, TailwindCSS, Radix UI (shadcn/ui)
  * **状態管理/フェッチ**: Redux Toolkit + RTK Query + Zustand（Editorローカル状態）
  * **バリデーション**: Zod
  * **アニメーション**: framer-motion, GSAP
* **Backend**: Next.js（CRUD/API）, Go（ジョブ管理/並列/レンダ制御）
  * **ORM**: Prisma（PostgreSQL adapter）
  * **API仕様**: OpenAPI + openapi-typescript
  * **メール送信**: Resend（認証コード送信）
* **AI Worker**: Python（対話制御、Whisper文字起こし、話者分離）
  * **ASR**: faster-whisper
  * **アライン + 話者分離**: whisperx + pyannote
  * **シーン検出**: scenedetect
* **AI Coding Agent**: Claude API（Remotion React生成）
* **GPU Server**: Vast.ai（Remotionエクスポート、AI関連処理）
* **DB**: Supabase Postgres（Auth + アプリDB）
* **Storage**: MinIO（動画素材/生成物）, Supabase Storage（アバター画像）
* **Queue**: Postgres DB Queue（MVP）, Redis（将来オプション）

---

## 4. アーキテクチャ設計

### 4.1 コンポーネント責務

#### Frontend（Next.js）

* UI（LP、認証、編集画面、ダッシュボード等）
* Remotionプレビュー（クライアント側）
* Reactコード編集（エディタ）
* Reactプリセット適用UI
* LLMチャットUI（会話、提案、差分適用、Undo）

#### Next.js Backend（CRUD/API）

* Supabase SDKで以下を担当（原則CRUD）

  * ユーザー/プロジェクト/アセット/ジョブメタデータ
  * MinIO署名URL発行（もしくはその委譲）
  * 認証関連（Signup/Signin/OAuth/Reset）
* ルール：**基本はCRUDのみ**（ビジネスロジックはGo/Python側へ寄せる）

#### Go Backend（Core）

* ジョブ管理（状態遷移、リトライ、キャンセル）
* DB Queue制御（並列数、優先度、DLQ。必要時に Redis 併用）
* Vast.ai上のレンダワーカー制御（エクスポート）
* AIパイプライン制御（Python/Claude呼び出しを統合）
* DBアクセス：**アカウント登録関連以外のアプリDBもアクセス可**
  （ただし、責務を「ジョブ/レンダ/AIパイプライン」に限定し、UI CRUDはNextに寄せる）

#### Python AI Worker

* LLM対話の実装（会話状態管理、意図抽出、提案生成）
* Whisperによる文字起こし → 字幕セグメント生成
* **話者分離（Diarization）** → 話者ラベル付与（Speaker A/B…）
* ユーザー嗜好メモリの抽出/更新（構造化）

> 詳細は `docs/todos/voice-recognition-system.md` を参照

#### AIコーディングエージェント

* LLMの意図（編集方針/要件/制約）を受けて、Remotion Reactコード（または差分）を生成
* 生成物は「テンプレ/コンポーネントAPI」に沿う（後述の安全境界で制御）

---

## 5. 主要データ設計

### 5.1 エンティティ（概念）

* User
* EmailVerification（メール認証OTP）
* Project（動画編集プロジェクト）
* Asset（素材：video/audio/image）
* Transcript（文字起こし）
* SpeakerTurns（話者区間）
* SubtitleSegments（字幕セグメント）
* EditPlan（編集プラン：適用中のプリセット/コード状態）
* CodeArtifact（Remotion Reactコード/テンプレ・プリセット）
* RenderJob（エクスポートジョブ）
* RenderOutput（生成物）
* PreferenceProfile（嗜好プロファイル）
* Usage（API使用量/課金）

### 5.2 ストレージ（MinIO）キー設計案

* `raw/{userId}/{projectId}/{assetId}/original.mp4`
* `proxy/{userId}/{projectId}/{assetId}/preview.mp4`（プレビュー軽量版）
* `audio/{userId}/{projectId}/{assetId}/extracted.wav`
* `renders/{userId}/{projectId}/{jobId}/output.mp4`
* `artifacts/{userId}/{projectId}/{codeId}/bundle.zip`（必要なら）

---

## 6. 編集モデル（React とプリセット）

### 6.1 方針

* **Reactコード** のみ。
* **簡単な編集**：あらかじめ用意した **Reactコードのプリセット** を適度に適用する形で行う。
* **高度な編集**：コードエディタ/AI生成でRemotion Reactを直接更新。

### 6.2 統合方針

* “最終的なレンダ入力”は **Projectの現在状態（Reactコード）** として一貫させる。
* プリセットは「テンプレ/演出レイヤー」「コンポーネント構成」に沿った再利用可能なコード群。
* **プレビュー**はクライアントで即時。
* **エクスポート**はGo → Vast → Remotion SSRで確定。

---

## 7. 主要フロー

### 7.1 ユーザー作業フロー（編集ループ）

1. ユーザーが素材アップロード（MinIO）
2. プロジェクト作成、素材登録（DB）
3. 編集画面でプレビュー（Remotion）
4. LLMへ指示（「こう編集して」）
5. Pythonが意図抽出 → Claudeへコード生成指示
6. 生成されたReactコード（またはプリセット適用結果）を提示
7. ユーザーが適用 → 即時プレビューで確認
8. 反復（会話→差分→プレビュー）
9. 確定したらエクスポート（Goジョブ投入）
10. mp4完成 → クライアントで成果物プレビュー/ダウンロード

### 7.2 文字起こし + 話者分離フロー

1. Asset登録後、分析ジョブを投入
2. **シーン検出**（scenedetect）→ scene list 生成
3. **音声抽出**（ffmpeg）→ audio.wav（16k/mono）生成
4. **文字起こし**（faster-whisper）→ segments 生成
5. **アライメント**（whisperx）→ word/token 単位タイムコード付与
6. **話者分離**（whisperx + pyannote）→ speaker turns 生成
7. **マージ処理** → segment に speaker を付与、scene と transcript を紐付け
8. Reactテンプレ（プリセット）に反映可能な形で保存

> 話者分離は全体音声で一括実行推奨（区間分割すると話者クラスタが別人扱いになる）
> 詳細は `docs/todos/voice-recognition-system.md` を参照

### 7.3 エクスポートフロー（Go主導）

1. RenderJob作成（queued）
2. DBキュー（`render_jobs`）を参照してジョブ実行
3. Go workerが取得し、Vastレンダワーカーへ依頼
4. Remotion SSRでレンダ → outputをMinIOに保存
5. DB更新（done + outputURL）

---

## 8. ジョブ設計

### 8.1 RenderJob 状態遷移

* `queued` → `running` → `uploading` → `done`
* 失敗時：`failed`（リトライ回数を保持）
* ユーザー操作：`cancel_requested` → `cancelled`

### 8.2 冪等性

* `jobId` を冪等キーにし、再実行でも「同じ出力先 or 新規出力先」の方針を固定
* 出力を上書きする場合は世代管理が必要（`jobId + attempt`）

### 8.3 リトライ

* 指数バックオフ
* DLQ（dead letter queue）に移動
* UIから再試行可能

---

## 9. LLM/メモリ設計

### 9.1 役割分担

* 対話LLM（Python側）：意図理解、提案、要件整理、嗜好更新
* Claude（コーディング）：Remotion Reactコード生成（テンプレ規約に従う）

### 9.2 嗜好メモリ（PreferenceProfile）

**“モデルを学習させる”ではなく、構造化プロファイルを蓄積**してプロンプトに注入する方式を前提。

#### 保存項目例

* 字幕：フォント、縁取り、位置、1行文字数、表示タイミング
* テンポ：平均カット長、無音カット扱い、間の取り方
* 演出：ズーム頻度、トランジション強度、色味、BGM傾向
* 画面：縦/横優先、PIP/分割頻度、余白感

#### 更新ソース

* 会話での明示指示（「もっとシンプルに」）
* 生成案の採用/却下ログ
* 手動編集の傾向（どこをよく直すか）

### 9.3 安全境界（コード生成）

* 生成するReactコードは「テンプレAPI」に沿う
* ライブラリimportを固定/禁止（運用で揺れを作らない）
* 生成コードは静的検査（禁止API、無限ループ要素、危険表現）
* サーバーで任意コード実行を許容する場合は別途サンドボックス設計が必須

---

## 10. フロントエンド画面設計

### 10.1 ページ一覧

**現状のフロント実装（2026-03-02）**

* `/`: セッション有無で `/landing` または `/home` に rewrite
* `/landing`: 公開トップ（現状の公開ページ）
* `/signin`, `/signup`: 認証（メール+パスワード、OAuth、認証コード）
* `/forgot-password`, `/reset-password`: パスワード再設定
* `/home`: プロジェクトダッシュボード
* `/editor/[projectId]`: エディタ画面
* `/settings/*`: profile / appearance / billing / storage

**今後の予定**

1. **TOP**

* About / Price / Contact / Features

2. **アカウント**

* SignUp / SignIn / Password Reset
* Google OAuth / GitHub OAuth

3. **動画編集画面**

* LLMチャット
* Reactプリセット適用
* Remotionプレビュー（クライアント）
* Reactコードエディタ（手動編集・AI生成・差分適用）
* エクスポート（Go backend依存）

4. **ユーザーページ**

* Dashboard：プロジェクト一覧
* Settings：言語、API使用率、アカウント、ログアウト、セキュリティ、2FA

5. **その他**

* Terms / Privacy / Docs / Status

---

## 11. セキュリティ設計

* Auth：Supabase（OAuth含む）
* RLS：ユーザー毎のデータ分離
* MinIO：署名URLで限定公開（期限付き）
* 生成コード/テンプレ：安全境界の明確化（Trusted/Untrustedの区別を将来設計に含める）
* レート制限：LLM/エクスポート APIは必須（濫用対策）
* 監査ログ：ジョブ実行履歴、生成物、エラー
* **HFトークン管理**：Hugging Face トークンはサーバ側シークレット管理（DBに平文保存しない）

---

## 12. 運用・監視

* ジョブ監視：queue深さ、処理時間、失敗率、再試行率
* レンダ監視：平均レンダ時間、エクスポート成功率
* ストレージ監視：容量、エグレス、proxy生成率
* LLM監視：トークン使用量、コスト、応答遅延

---

## 13. デプロイ構成

* **VPS（Docker）**：Next.js、Go、Python をコンテナで管理
  * Next.js：フロント/API
  * Go：常駐ワーカー・API
  * Python：ワーカー（Goからジョブ起動/DB polling）
* Vast.ai：レンダ/AI処理用（必要時スケール）
* Redis：任意（高スループット化時に追加）
* Supabase：DB/Auth
* MinIO：素材/生成物

---

## 14. 未決事項

* 「Reactコード生成」の許可範囲（テンプレAPIのみ / コンポーネント追加可否）
* プリセットの種類と適用ルール（どの編集にどのプリセットを紐づけるか）
* プレビュー品質モード（低負荷/高負荷の切替）
* エクスポートの並列数と課金・制限
* 好みメモリの粒度（ユーザー/プロジェクト/セッション）
