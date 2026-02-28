# OpenAPI

VODAI の API 契約を管理するディレクトリ。

## ディレクトリ構造

```
openapi/
├── README.md
└── public/
    └── v1/
        ├── openapi.yaml          # 正本（単一ファイル・生成物）
        ├── paths/                # @redocly/cli split 生成物
        └── components/           # @redocly/cli split 生成物
            ├── schemas/
            ├── parameters/
            ├── responses/
            └── security/
```

## 生成手順

```bash
cd frontend
pnpm install
pnpm generate:openapi     # Zod スキーマ → openapi.yaml 生成 + split
pnpm generate:types        # openapi.yaml → TypeScript 型定義生成
```

## 正本の管理

- **正本は Zod スキーマ**（`frontend/src/app/api/v1/**/schema.ts`）
- `openapi.yaml` は `pnpm generate:openapi` による生成物
- スキーマ変更時は必ず `pnpm generate:openapi` を再実行して `openapi.yaml` を更新する

## PR チェックリスト

- [ ] API スキーマを変更した場合、`pnpm generate:openapi` で YAML を再生成した
- [ ] `pnpm generate:types` で型定義を再生成した
- [ ] 破壊的変更がないことを確認した（あれば `v2` を検討）
