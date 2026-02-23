- **このプロジェクトの前提**
    本プロダクトは Remotion × React × LLM による動画編集 SaaS

- **言語**
    会話は日本語のみでしてください。
    思考は英語で構いません。

- **プロジェクト構成**
    ```
    VODAI/
    ├── frontend/          # Next.js (React + API Routes)
    │   ├── src/app/       # App Router
    │   │   ├── api/       # API Routes (TypeScript Backend)
    │   │   └── ...        # Pages & Layouts (React Frontend)
    │   ├── src/components/ # UI コンポーネント
    │   └── prisma/        # DB スキーマ
    ├── backend/           # Go (ジョブ制御・状態遷移・重い処理)
    └── worker/            # Python (LLM・Whisper・AI処理)
    ```

- **各層の責務**
    **frontend/ (Next.js)**
    - React UI: 画面描画・ユーザーインタラクション
    - API Routes: CRUD・認証・署名URL発行（薄いバックエンド）
    - 状態遷移やジョブ制御はしない

    **backend/ (Go)**
    - ジョブ制御・状態遷移（queued→running→completed）
    - リトライ・優先度・DLQ 等の制御
    - 複数テーブルを跨ぐトランザクション
    - パフォーマンスが求められる処理

    **worker/ (Python)**
    - LLM による意図理解・要件化・嗜好更新
    - Whisper による音声認識
    - AI パイプライン処理
    - Remotion コード生成は行わない（AIコーディングエージェントに委譲）

- **層を跨ぐ通信**
    frontend → backend: REST API / キュー投入
    backend → worker: Redis キュー
    worker → backend: 結果をキュー or DB に書き込み
    frontend は worker と直接通信しない
