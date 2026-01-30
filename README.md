# 名称 (仮) VODAI - ぼっだい

## プロダクト概要

Remotionを軸に、**Reactコード**で動画編集を行うWebアプリケーション。簡単な編集は**Reactコードのプリセット**を用意し、それを適度に適用する形で行う。
ユーザーはLLMと対話しながら「どのような編集をしたいか」を指示し、LLMがその意図をもとに **AIコーディングエージェント（Claude API）** にRemotion用Reactコード生成（またはプリセット適用）を指示する。
また、対話履歴や編集の採用/却下から **ユーザーの好み（編集嗜好）をメモリとして蓄積**し、継続利用で提案品質を改善する。

## 技術選定

| 領域 | 技術 |
|------|------|
| Video Editor | Remotion |
| Frontend | Next.js, TypeScript, TailwindCSS, shadcn/ui |
| Backend (CRUD/API) | Next.js |
| Backend (ジョブ/レンダ) | Go |
| AI Worker | Python（対話制御、Whisper 文字起こし） |
| AI Coding Agent | Claude API |
| GPU / レンダ | Vast.ai |
| DB | Supabase Postgres |
| Storage | Cloudflare R2 |
| Queue | Redis |

## 実行コマンド

### 開発

```bash
./dev.ps1
```

### Lint

```bash
# Frontend
cd frontend && npm run lint

# Backend
cd backend && golangci-lint run

# Worker
cd worker && flake8
```
