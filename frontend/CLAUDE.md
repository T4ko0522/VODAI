# Frontend (Next.js) Rules

このディレクトリは Next.js プロジェクト（React UI + API Routes）です。

## 適用ルール
以下のファイルを参照してください（ルートからの相対パス）:

### 共通
- `../.cursor/rules/premise.mdc` - プロジェクト概要
- `../.cursor/rules/coding.mdc` - 共通コーディング規約

### React UI（src/components/, src/app/ の page.tsx, layout.tsx 等）
- `../.cursor/rules/frontend/react-frontend.mdc`

### API Routes（src/app/api/**）
- `../.cursor/rules/backend/typescript-backend.mdc`

## このディレクトリの構成
```
frontend/
├── src/
│   ├── app/           # App Router
│   │   ├── api/       # API Routes → typescript-backend.mdc
│   │   └── ...        # Pages/Layouts → react-frontend.mdc
│   ├── components/    # UI コンポーネント → react-frontend.mdc
│   ├── features/      # 機能別モジュール
│   ├── store/         # Redux store
│   └── lib/           # ユーティリティ
└── prisma/            # DB スキーマ
```
