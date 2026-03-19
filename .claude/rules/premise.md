- **このプロジェクトの前提**
    本プロダクトは Remotion × React × LLM による動画編集 Web アプリ（個人プロジェクト）

- **言語**
    会話は日本語のみでしてください。
    思考は英語で構いません。

- **プロジェクト構成**
    ```
    VODAI/
    ├── frontend/          # Next.js (React + API Routes)
    │   ├── src/app/       # App Router
    │   │   ├── api/       # API Routes (TypeScript Backend)
    │   │   └── ...        # Pages & Layouts
    │   ├── src/features/  # 機能別モジュール（editor, projects, profile 等）
    │   └── prisma/        # DB スキーマ
    ├── backend/           # Go (ジョブ制御・状態遷移)
    ├── worker/            # Python (Voxtral ASR・感情検出・シーン検出・LLM対話)
    └── docs/              # 設計書・実装順序
    ```

- **各層の責務**
    **frontend/ (Next.js)**
    - React UI: 画面描画・ユーザーインタラクション
    - API Routes: CRUD・認証・署名URL発行（薄いバックエンド）
    - 状態遷移やジョブ制御はしない

    **backend/ (Go)**
    - ジョブ制御・状態遷移（queued→running→done）
    - リトライ・優先度・DLQ 等の制御
    - パフォーマンスが求められる処理

    **worker/ (Python)**
    - ASR + 話者分離（Voxtral）
    - 感情検出（wav2vec2 → 日本語 FT）
    - シーン検出（scenedetect）
    - LLM 対話（意図理解・要件化・嗜好更新）
    - Remotion コード生成は行わない（コード生成 LLM に委譲）

- **層を跨ぐ通信**
    frontend → backend: REST API / キュー投入
    backend → worker: Redis キュー
    worker → backend: 結果をキュー or DB に書き込み
    frontend は worker と直接通信しない

- **正本ドキュメント**
    - `docs/design/product-design.md` — プロダクト設計
    - `docs/design/go-lang-backend.md` — Go Backend 設計方針
    - `docs/design/chat-design.md` — チャット・AI パイプライン設計
    - `docs/implementation/implementation-order.md` — 全体実装順序
    - `docs/implementation/go-lang-backend-implementation-order.md` — Go 実装手順
