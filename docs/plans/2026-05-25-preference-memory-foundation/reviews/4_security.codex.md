# Security Review (Codex)

## 要旨

- CRITICAL: 0 / HIGH: 1 / MEDIUM: 5 / LOW: 4 / INFO: 1
- BLOCKER (= CRITICAL/HIGH): 1 / MUST (= MEDIUM): 5 / NICE (= LOW/INFO): 5

### 重点サマリ

- **最大リスク** は `supabaseAdmin()` による RLS バイパス (SEC-CX-01)。現行の owner guard 実装は正しいが、防御線がコードレビュー依存のみであり、将来の関数追加時の 1 箇所の漏れが全ユーザーデータ露出に直結する。
- **CSRF** (SEC-CX-02) は SameSite=Lax のみの保護。Next.js App Router は API route に CSRF token を自動付与しない。state-changing エンドポイント (PATCH/DELETE) にとって Medium リスク。
- **token 二重受付** (SEC-CX-03)、**evidence/value の z.unknown() 反射** (SEC-CX-04)、**bulk DELETE 200 並列** (SEC-CX-05)、**soft delete データ保持** (SEC-CX-06) が MEDIUM 4 件。
- Phase 3R 修正済み項目 (Slider race, layout user null, 出力 DTO Zod parse, content max 1000, key nullable) は本票では確認済として別指摘なし。

---

## Codex 所見

### SEC-CX-01

**対象**: `supabaseAdmin()` / `preferencesRepo.ts` 全体
**判定**: HIGH
**脅威モデル**: Supabase service role は RLS をバイパスするため、`.eq("user_id", userId)` の付け忘れ、将来の新規 repo 関数、join/RPC 追加時の 1 箇所の漏れが即座に全ユーザー嗜好メモリの漏えい・改ざん・削除につながる。現行の `list/update/softDelete` は owner guard ありで妥当だが、防御線がコードレビュー依存。
**推奨対応**: 可能なら通常の user-scoped Supabase client + RLS に戻す。service role が必要なら repo 層を private に閉じ、`userId` UUID assertion・owner 条件必須の共通 helper・権限テストを追加する。`update/delete/list` に「他ユーザー id では 0 件」を検証する統合テストを置く。

---

### SEC-CX-02

**対象**: `PATCH/DELETE` + `vodai_at` cookie
**判定**: MEDIUM
**脅威モデル**: cookie 認証で状態変更 API を叩けるため、CSRF が成立すると本人権限で嗜好の変更・削除が可能。`SameSite=Lax` は有効な緩和策だが、CSRF の唯一の防御線としては弱い。Next.js App Router 自体も任意 API route に CSRF token 検証を自動付与しない。
**推奨対応**: `PATCH/DELETE/POST` に `Origin` / `Sec-Fetch-Site` 検証、または double-submit CSRF token / custom header を要求する。API は `Content-Type: application/json` のみ許可し、`Origin` が自サイト以外なら拒否する。

---

### SEC-CX-03

**対象**: `storage.ts` `getToken()`
**判定**: MEDIUM
**脅威モデル**: `Authorization: Bearer` と cookie の二重受付で、同一リクエストに 2 つの資格情報がある場合に header が優先される。プロキシ、拡張機能、内部クライアント、XSS 後の fetch などで「ブラウザ cookie のユーザー」と「Bearer のユーザー」が食い違う token confusion が起きる。
**推奨対応**: ブラウザ API は cookie のみに統一するか、`Authorization` と cookie が両方ある場合は 400/401 で拒否する。機械向け API を残すなら route を分離し、認証方式をログにも出す。

---

### SEC-CX-04

**対象**: `schema.ts` `evidence`, `value` フィールド (`z.unknown()`)
**判定**: MEDIUM
**脅威モデル**: `z.unknown()` の任意 JSON が API レスポンスに反射される。現時点で React が通常描画しているだけなら即時 XSS ではないが、将来 `dangerouslySetInnerHTML`、Markdown、リンク化、JSON viewer、HTML preview などで stored XSS に転化する。worker 由来データなら供給元も広い。
**推奨対応**: `value` / `evidence` の shape を allowlist 化する。少なくとも HTML 文字列・URL・Markdown 相当を区別し、表示時にコンテキスト別エスケープまたは sanitizer を必須にする。API では必要なフィールドだけ返す。

---

### SEC-CX-05

**対象**: `PreferencesContainer.tsx` bulk DELETE (`Promise.allSettled` 200 並列)
**判定**: MEDIUM
**脅威モデル**: 最大 200 件を `Promise.allSettled` で同時 DELETE すると、本人操作だけで API route、Supabase connection pool、ログ出力を瞬間的に圧迫できる。攻撃者が自アカウントで繰り返せば self-DoS から共有基盤への負荷に広がる。
**推奨対応**: クライアント側 concurrency を 5〜10 程度に制限する。サーバー側に bulk delete endpoint を作り、1 リクエストで owner guard 付き `.in("id", ids).eq("user_id", userId)` を実行する。rate limit も追加する。

---

### SEC-CX-06

**対象**: `preferencesRepo.ts` `softDeletePreference()`
**判定**: MEDIUM
**脅威モデル**: 削除操作後も `title/content/value/evidence` が DB に残るため、嗜好メモリという個人性の高いデータが内部漏えい、バックアップ、service role 誤用、将来のバグで再露出する。ユーザーの「削除」期待ともズレやすい。
**推奨対応**: UI 上の削除とプライバシー削除を分ける。削除時に本文系カラムを null/空化する tombstone 方式、または一定期間後の hard delete job を入れる。復元要件がないなら即時 hard delete を検討する。

---

### SEC-CX-07

**対象**: `preferencesRepo.ts` owner guard の `userId` 入力値
**判定**: LOW
**脅威モデル**: 現在の `userId` は `verifyBearer()` の Supabase Auth user id 由来なので空文字・空白になる可能性は低い。ただし repo 関数が汎用化され、空文字や不正 UUID が渡ると、DB 型次第でエラー、0 件、予期しないログ増加が起きる。
**推奨対応**: repo 境界で `z.string().uuid()` を通すか、`assertUserId(userId)` を置いて fail closed にする。空文字・空白・不正 UUID のテストを追加する。

---

### SEC-CX-08

**対象**: `apiLogger.ts` ログ出力
**判定**: LOW
**脅威モデル**: 提示コード上、通常の list/update/delete ログに `title/content` は含まれておらず、直接 PII が流れる可能性は低い。一方で `url`、`userId`、`requestId`、`error` はログに残る。URL に query が増えた場合や、`error` の直列化方針次第で内部情報・識別子が漏れる。
**推奨対応**: URL は path のみに正規化し query を落とす。`requestId` は外部入力をそのまま信用せず長さ・文字種を制限する。`error` は `name/code` 程度に redaction し、message/stack は開発環境限定にする。

---

### SEC-CX-09

**対象**: `preferences/[id]/route.ts` Zod バリデーションエラー文字列の反射
**判定**: LOW
**脅威モデル**: `fieldErrors.*[0]` をレスポンスに返すため、最大長・型・必須条件などのスキーマ情報が攻撃者に見える。重大な秘密ではないが、API fuzzing の効率を上げる。
**推奨対応**: 外部レスポンスは `"入力が不正です"` などの固定文言にし、詳細はサーバーログのみに残す。UI が field-level 表示を必要とする場合も、自前の安定した error code に変換する。

---

### SEC-CX-10

**対象**: `schema.ts` `weight` API 上限 100 vs Slider UI 上限 10 の乖離
**判定**: LOW
**脅威モデル**: 攻撃者は自分の嗜好メモリの weight を UI 想定より大きくできる。直接の権限昇格ではないが、推薦・プロンプト生成・ランキングに使われる場合、意図しない優先度操作や品質劣化につながる。
**推奨対応**: UI と API の上限を一致させる。内部的に 100 が必要なら user-editable range と system range を分け、source ごとの上限を schema で制約する。

---

### SEC-CX-11

**対象**: `authCookie.ts` cookie 設定
**判定**: INFO
**脅威モデル**: `httpOnly`, production `secure`, `sameSite:lax`, `path:/` は最低限妥当。ただしアクセストークンを 12h cookie に保持するため、端末共有・ブラウザプロファイル侵害時の有効時間が長い。
**推奨対応**: production では cookie 名を `__Host-vodai_at` にし、`Secure`, `Path=/`, Domain なしを固定する。可能なら短命 access token + refresh flow、またはサーバー側 session id に寄せる。

---

## 補足

- Codex モデル: gpt-5.5 / reasoning effort: medium
- Codex バージョン: OpenAI Codex v0.130.0
- セッション ID: 019e5d84-9e90-7133-beb6-bb792b76b80e
- 参考: [OWASP CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) / [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Phase 3R 反映済み項目 (Slider race M1 / layout null M2 / 出力 DTO Zod M3 / content max M4 / key nullable M5) は本票で重複指摘なし
- 本票は Opus 票 (4_security.opus.md) と独立して作成
