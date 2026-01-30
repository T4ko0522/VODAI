# VODAI（ぼっだい）

## プロダクト概要

Remotion を軸に **React コード**で動画編集を行う Web アプリケーション。簡単な編集は **React コードのプリセット**を適用し、高度な編集はコードエディタや AI 生成で行う。

ユーザーは LLM と対話しながら編集意図を伝え、**AI コーディングエージェント（Claude API）**が Remotion 用 React コードを生成（またはプリセット適用）する。対話履歴や編集の採用/却下から **ユーザーの好み（編集嗜好）をメモリとして蓄積**し、継続利用で提案品質を改善する。

## 技術選定

| 領域 | 技術 |
|------|------|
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
# Frontend
cd frontend && npm run dev

# Backend (Go)
cd backend && go run ./src

# AI Worker (Python)
cd worker && python -m src.main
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