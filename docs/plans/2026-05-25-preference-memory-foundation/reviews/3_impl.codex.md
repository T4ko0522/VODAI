# Impl Review (Codex)

## 要旨

- BLOCKER: 0 / MUST: 4 / NICE: 3

## Codex 所見

### CXR3I-01

**対象**: `frontend/src/app/api/v1/preferences/schema.ts:7`
**判定**: MUST

**内容**:
`content` の PATCH 上限が `5000` 文字になっていますが、設計書 `preference-design.md §10` は最大 `1000` 文字です。API 経由で設計上限を超える content を保存できるため、プロンプト注入・表示・DB 制約との整合が崩れます。

**推奨対応**:
`.max(1000, "content は 1000 文字以内です")` に変更し、schema test に 1000/1001 境界値を追加してください。

---

### CXR3I-02

**対象**: `frontend/src/app/api/v1/preferences/schema.ts:25`, `frontend/src/features/preferences/types.ts:14`
**判定**: MUST

**内容**:
DB の `key` が `NULL` 許容の可能性がある一方、DTO は `z.string()`、UI は `key.split(".")` 前提です。既存データや手動投入データで `key = null` が返ると、カテゴリ分類 (`getCategoryFromKey`) で実行時例外になります。

**推奨対応**:
DB 設計に合わせて `key: z.string().nullable()` にし、`getCategoryFromKey(key?: string | null)` で `general` にフォールバックするか、DB 側を `NOT NULL` 制約に寄せてデータ移行を確認してください。

---

### CXR3I-03

**対象**: `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts:50-69`, `frontend/src/app/api/v1/preferences/route.ts:41-45`, `frontend/src/app/api/v1/preferences/[id]/route.ts:98-104`
**判定**: MUST

**内容**:
出力 DTO の Zod スキーマ (`PreferenceSchema`, `PreferencesListResponseSchema`) を定義しているにもかかわらず、レスポンス生成時に parse していません。`mapPreference` では `source` を型キャスト (`as Preference["source"]`) しており、DB 由来の不正値・nullable 差分を検出できません。AC-1 の「Zod バリデーション」および計画の「DTO 保証」と齟齬があります。

**推奨対応**:
`mapPreference` の返却または route response 直前で `PreferenceSchema.parse(...)` / `PreferencesListResponseSchema.parse(...)` を通し、失敗時は 500 としてログに記録してください。

---

### CXR3I-04

**対象**: `frontend/src/features/preferences/components/PreferencesContainer.tsx:27-63`, `frontend/src/features/preferences/components/PreferenceRow.tsx:81-90`
**判定**: MUST

**内容**:
Slider の `onValueChange` が動くたびに PATCH リクエストを送るため、短時間に複数リクエストが並列送信されます。レスポンスの順序が前後すると、古いレスポンスで新しい weight を上書きする可能性があります。`pendingIds` は通信順序の制御には対応していません。

**推奨対応**:
`onValueCommit` 相当のイベント (ドラッグ確定時) のみ PATCH を送る、または id ごとに `AbortController` を持ち最新リクエスト以外のレスポンスを破棄する実装に変更してください。

---

### CXR3I-05

**対象**: `frontend/src/app/(authed)/settings/preferences/page.tsx:8-11`
**判定**: NICE

**内容**:
`cookieStore.get("vodai_at")!.value` と `data.user!.id` に非 null アサーションを使っています。親 `(authed)/layout.tsx` が通常は守りますが、cookie 失効・Supabase 応答揺れ・将来の配置変更時に 500 エラーになりやすい状態です。

**推奨対応**:
`accessToken` / `data.user` を明示チェックし、`unauthorized()` / `forbidden()` / redirect に寄せると安全性と可読性が上がります。

---

### CXR3I-06

**対象**: `frontend/src/app/api/v1/preferences/route.ts:47-51`, `frontend/src/app/api/v1/preferences/[id]/route.ts:106-110`, `frontend/src/app/api/v1/preferences/[id]/route.ts:165-169`
**判定**: NICE

**内容**:
catch 節のログ context が `{ error }` のみで、`requestId` や認証後の `userId` / `action` が含まれていません。AC-1 の「ログ requestId+userId+action」は成功系・404 系では満たしていますが、500 系の追跡性が弱いです。

**推奨対応**:
handler 冒頭で `action` を固定し、認証後は `userId` を変数として保持して catch ブロックにも `{ requestId, userId, action, error }` を渡してください。

---

### CXR3I-07

**対象**: `frontend/src/features/preferences/components/PreferencesContainer.tsx:166-172`
**判定**: NICE

**内容**:
一括削除が選択件数分の DELETE を `Promise.allSettled` で同時発行します。最大 200 件想定なので、ブラウザ・API・Supabase に瞬間的な負荷が集中します。

**推奨対応**:
5〜10 並列程度に制限するか、将来的に一括 DELETE API (`DELETE /api/v1/preferences?ids=...`) を検討してください。

---

## 補足

- コマンド: `codex exec --model gpt-5.5 -c model_reasoning_effort="medium" --sandbox read-only --skip-git-repo-check`
- セッション ID: 019e5d51-0016-7dc2-8caa-ed8764fc7baa
- Codex バージョン: OpenAI Codex v0.130.0
