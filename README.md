# 名称 (仮) VODAI - ぼっだい

## プロダクト概要

Remotionを軸に、**Reactコード**で動画編集を行うWebアプリケーション。簡単な編集は**Reactコードのプリセット**を用意し、それを適度に適用する形で行う。
ユーザーはLLMと対話しながら「どのような編集をしたいか」を指示し、LLMがその意図をもとに **AIコーディングエージェント** にRemotion用Reactコード生成（またはプリセット適用）を指示する。
また、対話履歴や編集の採用/却下から **ユーザーの好み（編集嗜好）をメモリとして蓄積**し、継続利用で提案品質を改善する。

## 技術選定

| 領域 | 技術 |
| ------ | ------ |
| Video Framework | Remotion |
| Frontend | Next.js, TypeScript, TailwindCSS, shadcn/ui |
| Backend (CRUD/API) | Next.js |
| Backend (ジョブ/レンダ) | Go |
| AI Worker | Python（対話制御、Whisper 文字起こし） |
| AI Coding Agent | Claude API |
| GPU / レンダ | Vast.ai |
| DB | Supabase Postgres |
| Storage | MinIO |
| Queue | Redis |

## 実行コマンド

開発用タスクは [`just`](https://github.com/casey/just) に集約しています。レシピ一覧は `just` または `just --list` で確認してください。

### 初回セットアップ

```bash
just setup   # frontend / backend / worker の依存をインストール
```

`backend/.env` と `frontend/.env` は、それぞれの `.env.example` をコピーして用意してください。

### 開発

```bash
just docker-up      # Redis + MinIO を起動
just backend-dev    # Go API + Worker を同時起動
just worker-dev     # Python Worker (ジョブループ)
just frontend-dev   # Next.js (Turbopack)
```

### 品質チェック

```bash
just frontend-lint
just backend-lint
just backend-test
just worker-lint
just worker-test
```
