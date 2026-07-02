# VODAI (Bodai)

## Overview

A web application for video editing built on Remotion using **React code**. Common edits are provided as **React code presets**, and users tell an LLM what kind of edits they want through conversation. The LLM then forwards that intent to an **AI coding agent** that generates the Remotion React code (or applies a preset).
Conversation history and the user's accept/reject decisions are accumulated as a **memory of editing preferences**, so the suggestion quality improves with continued use. This is a personal project.
Still in development — not yet deployed.

## Goals

- Use LLM conversation + AI code generation to **make Remotion-based video editing usable by non-engineers**.
- Combine ASR, speaker diarization, emotion detection, and scene detection to **enable suggestions grounded in material analysis**.
- Accumulate a **per-user editing-preference memory** so accuracy improves with continued use.
- Ultimately aim for a video editing app that can edit autonomously based on the accumulated memory.

## Layer Responsibilities

- **frontend/**: Rendering, input, and UI state. API Routes are limited to **CRUD / auth / signed URL issuance**. They do not own state transitions or job control.
- **backend/ (Go)**: Job control and state transitions (`queued → running → done`), retries / priority / DLQ, and LLM aggregation.
- **worker/ (Python)**: ASR + speaker diarization (Voxtral), emotion detection (wav2vec2), scene detection, intent extraction, and preference updates. **Does not generate Remotion code.**
- **Inter-layer communication**: `frontend → backend` is REST; `backend → worker` is Redis BRPOP; results go back via queue or DB. The frontend never talks to the worker directly.

## Commands

Development tasks are consolidated in [`just`](https://github.com/casey/just). Cross-platform: on **Windows** the recipes run under PowerShell 7 (`pwsh.exe`), on **Linux / macOS** under POSIX `sh`. OS 別の起動スクリプトは `[unix]` / `[windows]` 属性で分岐させているため、利用側は `just <recipe>` を呼ぶだけでよい。Run `just` or `just --list` for the full list.

### Initial setup

```bash
mise install         # Install pinned toolchain (Node / Go / Python / pnpm / uv / just / golangci-lint) per mise.toml
just setup           # Install dependencies for frontend / backend / worker
# Individually: just setup-frontend / setup-backend / setup-worker
```

Copy each `.env.example` to create `backend/.env`, `frontend/.env`, and `worker/.env`. These `.env` files are managed by the user (Claude does not edit them).

### Run dev servers

```bash
just docker-up       # Redis + MinIO (compose)
just backend-dev     # Go API + Worker together (scripts/dev.ps1)
just worker-dev      # Python Worker (Redis BRPOP job loop)
just frontend-dev    # Next.js (Turbopack)
```

### Quality checks

```bash
just frontend-lint       # ESLint (--fix)
just frontend-test       # Vitest (unit / component)
just frontend-test-e2e   # Playwright (E2E)
just backend-lint        # golangci-lint run
just backend-test        # go test ./...
just worker-lint         # ruff check src/ tests/
just worker-test         # pytest -q
```

`frontend-test` / `frontend-test-e2e` / `backend-test` / `worker-test` all accept `*args`, so you can pass extra flags like `just fe-test --watch`.

### Docker infra

```bash
just docker-up / docker-down / docker-restart / docker-build
```

### Type generation (frontend)

```bash
pnpm --dir frontend generate:openapi   # Generate OpenAPI schema
pnpm --dir frontend generate:types     # OpenAPI → TS types
```

## Source-of-truth documents

When you change specs or implementation, update the corresponding file under `docs/` in the same task.

- `docs/design/product-design.md` — Product design
- `docs/design/chat-design.md` — Chat / AI pipeline design
- `docs/design/preference-design.md` — Preference memory design
- `docs/implementation/implementation-order.md` — Overall implementation order
