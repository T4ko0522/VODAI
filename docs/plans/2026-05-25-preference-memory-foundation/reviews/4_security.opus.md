# Security Review (Opus) — 嗜好メモリ Phase 9 基盤 + F-L-02 frontend

レビュアー: at-security-opus
対象ブランチ: `feat/preference-memory-foundation`
対象範囲: `frontend/src/app/api/v1/preferences/**`, `frontend/src/features/preferences/**`, `frontend/src/lib/preferences/**`, `frontend/src/app/(authed)/layout.tsx`, `frontend/src/app/(authed)/settings/preferences/page.tsx`
独立票 (Codex 票 `4_security.codex.md` とは独立に判断)

## 要旨

| 区分 | 件数 |
| ---- | ---- |
| **CRITICAL** | 0 |
| **HIGH** | 0 |
| **MEDIUM** | 2 (SEC-OP-01, SEC-OP-02) |
| **LOW** | 3 (SEC-OP-03, SEC-OP-04, SEC-OP-05) |
| **INFO** | 4 (SEC-OP-06, SEC-OP-07, SEC-OP-08, SEC-OP-09) |

### 全体所感

- **owner guard は健全**。`preferencesRepo.ts` の全 4 メソッド (`listPreferences` / `getPreferenceById` / `updatePreference` / `softDeletePreference`) で `.eq("user_id", userId)` を確実に付与。mutation 系 (update / softDelete) には加えて `.eq("is_deleted", false)` も付与済み。Plan §6 R-3 で文書化した「`supabaseAdmin()` バイパスのため唯一の防御線」要件は守られている。
- **認証 gate も健全**。`(authed)/layout.tsx` は Phase 3R Retry 1 で `error || !data.user` 防御を追加済 (`forbidden()` 経路)。実装本体 (PATCH / DELETE) でも `getToken` → `verifyBearer` を完全に通過しないと repo 層に到達できない。
- **インジェクションリスクなし**。Supabase クライアントの query builder 経由のみで、生 SQL も `eval` 系も存在しない。
- **入力検証は概ね適切**。Zod の `.strict()` で余剰フィールドを弾き、`source` 強制書き換え (常に `manual`) によりクライアント上書きを禁止している (CXR3I-04 想定の対処済)。
- **CSRF は構造的に低リスク**。`vodai_at` cookie が `SameSite=lax` + `httpOnly` + `secure (prod)` で設定されており、cross-origin の state-changing (PATCH / DELETE) リクエストではブラウザが cookie を送らない。state-changing が GET になっていない設計のため CSRF 経路は実質塞がっている (詳細 SEC-OP-08)。
- **盲点は 2 点**: (1) 一括削除 `Promise.allSettled` の並列数無制限による self-DoS / verifyBearer amplification (MEDIUM)、(2) catch 節で Supabase エラーオブジェクトをログにそのまま流す経路で PostgrestError 内部詳細が漏れうる (MEDIUM)。
- 個人プロジェクト・未デプロイのため CRITICAL / HIGH の閾値は厳しめに取り、すべて MEDIUM 以下に分類。ただし MEDIUM 2 件はリリース前に着手することを推奨。

---

## 指摘

### [MEDIUM] SEC-OP-01 — 一括削除の並列数無制限による自己 DoS / verifyBearer amplification

- **対象**: `frontend/src/features/preferences/components/PreferencesContainer.tsx:171-178`
- **該当コード**:
  ```ts
  const results = await Promise.allSettled(
    ids.map(id =>
      fetch(`/api/v1/preferences/${id}`, {
        method: "DELETE",
        credentials: "include",
      }),
    ),
  );
  ```
- **脅威モデル**:
  - 攻撃者ではなく **正規ユーザー自身** が引き金になる。設計書 §10 で「1 ユーザー最大 200 件」を上限としており、UI 側で全選択 + 一括削除を実行すると最大 200 並列の DELETE が同時に飛ぶ。
  - DELETE の各ハンドラは内部で `verifyBearer` → Supabase Auth API を呼ぶ。1 操作で **200 回の Supabase Auth API コール + 200 回の preference_profiles UPDATE** が短時間に集中する。
  - 影響: (a) Supabase の rate limit/quota に到達して部分失敗 (`Promise.allSettled` で握り潰されて toast 表示は出るが UX が悪化)、(b) Edge Functions / Next.js Route Handler の同時実行枠を埋め、同時刻の他リクエストを待たせる、(c) ネットワーク的に flaky な環境ではタイムアウトが多発し refetch ループに陥る。
  - 第三者からの能動攻撃ではないが、**信頼境界をまたがない self-DoS** として可用性 (A) のリスクに該当する。
- **再現条件**: ログイン済みユーザーが Settings UI で 50+ 件を選択し「選択を削除」を押下。
- **推奨対応** (実装は Phase 3R 範囲外、Phase 4 以降):
  1. `Promise.allSettled` を chunk 化 (例: 同時 5〜10 並列のセマフォ)。`p-limit` 相当の薄いユーティリティを `frontend/src/lib/concurrency` に切り出す。
  2. または Bulk delete 専用エンドポイント `POST /api/v1/preferences/bulk_delete { ids: string[] }` を追加し、サーバ側で 1 SQL の `UPDATE ... WHERE id = ANY($1) AND user_id = $2 AND is_deleted = false` に集約。Plan §AC-9 でスコープ外宣言済みなので **後続 PR** が妥当。
  3. 短期緩和: UI 側で「一度に削除できるのは 20 件まで」のクライアント側ガードを入れる。
- **参考**: OWASP A04 Insecure Design (rate limiting absent on user-initiated batch)、3I-OP-07 で NICE として既出だが、200 件上限と verifyBearer amplification を踏まえると **MEDIUM** が妥当と判断。

### [MEDIUM] SEC-OP-02 — catch 節で Supabase エラーオブジェクトを未整形のままログ送出

- **対象**: `frontend/src/app/api/v1/preferences/route.ts:47-52` / `frontend/src/app/api/v1/preferences/[id]/route.ts:106-111, 165-170`
- **該当コード** (3 箇所共通パターン):
  ```ts
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      { error },
    );
  }
  ```
- **脅威モデル**:
  - クライアントに返すレスポンスは固定の `"Internal Server Error"` で問題ない。しかし **ログコンテキスト `{ error }`** が `apiLogger.emit` を経由して `JSON.stringify(payload)` される (`apiLogger.ts:30`)。
  - Supabase の `PostgrestError` は `code`, `details`, `hint`, `message` を持ち、`details` には **失敗した SQL 値 / 制約名 / カラム名** が含まれることがある。`AuthError` も `__isAuthError` 等の内部フラグを公開する。
  - これらがログに出ること自体は dev 環境では debug に便利だが、本番のログ転送先 (今後 Cloud Logging / Datadog / Sentry 等) に転送する際、**PostgrestError 経由で他人の row 値や制約違反値が混入**する可能性がある (例: UNIQUE 違反時の `details` に値が出る)。
  - また、`{ error }` には `requestId` / `userId` を含めていないため、**catch 経路に落ちた場合だけ相関 ID が失われる**。AC-1 「全エンドポイントがログを残す (requestId + userId + action)」を catch 系では満たしていない (機能的な指摘でもあるが、ログ欠落自体がインシデント追跡を困難にする security/observability の問題)。
- **推奨対応**:
  1. catch 節で `{ requestId, userId, action: "preferences.xxx.error", error: serializeError(error) }` を渡す。`serializeError` は `instanceof PostgrestError` を見て `code` のみ抜き出し、`details` を捨てる。
  2. もしくは少なくとも `{ requestId, error }` に揃え、`apiLogger` 側で `Error` オブジェクトを `{ name, message }` だけ抽出するサニタイザを通す。
  3. AC-1 の「ログには requestId + userId + action」を catch 経路でも満たすことを doc-auditor 用に明文化。
- **参考**: OWASP A09 Security Logging and Monitoring Failures, A04 Insecure Design (情報漏出の最小化原則)。

### [LOW] SEC-OP-03 — page.tsx の非 null アサーション `!` は layout 依存で安全だが防御深度がない

- **対象**: `frontend/src/app/(authed)/settings/preferences/page.tsx:8, 11`
- **該当コード**:
  ```ts
  const accessToken = cookieStore.get("vodai_at")!.value;
  const supabase = supabaseServer();
  const { data } = await supabase.auth.getUser(accessToken);
  const userId = data.user!.id;
  ```
- **脅威モデル**:
  - 現状: `(authed)/layout.tsx` が `cookieStore.get("vodai_at")?.value` の有無と `error || !data.user` の両方で gate しているため、page.tsx に到達した時点で両方の `!` は型上は破綻しない (Phase 3R 3I-OP-02 反映済)。
  - リスク: layout.tsx の認証 gate が **将来の変更で削除 / リネーム / 別 layout に移動した場合**、page.tsx は静かに `TypeError: Cannot read properties of undefined` を投げる。500 を返すだけだが、**認証バイパス検出には fail-closed が望ましい**。
  - もう 1 点、layout の `getUser(accessToken)` と page の `getUser(accessToken)` は **完全に独立した 2 回の Supabase 呼び出し**。TOCTOU 的な揺らぎは無視できる程度だが、同じ token を 2 回 verify するのは無駄。
- **推奨対応**:
  1. layout で得た `userId` を `headers()` 経由で page に渡すか、共通ヘルパー `requireAuthedUser(): Promise<{ userId, accessToken }>` を `frontend/src/lib/auth/requireAuthedUser.ts` に切り出し、page.tsx で `const { userId } = await requireAuthedUser();` の 1 行に。
  2. 短期対応 (低コスト): page.tsx 自身で `if (!accessToken || !data.user) notFound();` を追加し、layout 削除でも fail-closed にする。
- **判定理由**: 現時点で破綻はしない (LOW)。プロジェクト性質 (未デプロイ・個人) を踏まえ MEDIUM 未満で十分。

### [LOW] SEC-OP-04 — `getToken` が Authorization ヘッダと cookie の両方を許容するが、CSRF 観点の優先順位が暗黙

- **対象**: `frontend/src/app/api/v1/(lib)/storage.ts:17-26`
- **該当コード**:
  ```ts
  export function getToken(request: NextRequest): string | null {
    const authorization = request.headers.get("Authorization");
    if (authorization) {
      const [type, token] = authorization.replace(/ +/g, " ").split(" ");
      if (type === "Bearer" && token) {
        return token;
      }
    }
    return request.cookies.get(AUTH_ACCESS_TOKEN_COOKIE)?.value ?? null;
  }
  ```
- **脅威モデル**:
  - 現在の preferences API は `credentials: "include"` での cookie 認証経路と Authorization ヘッダの両方を受け付ける。cookie は `SameSite=lax` なので cross-origin state-changing は塞がれている (SEC-OP-08 参照)。
  - ただし `SameSite=lax` は **top-level GET navigation** では送られる。本ファイルの GET (`/api/v1/preferences` 一覧取得) は副作用がないため CSRF として悪用不可だが、もし将来「GET で副作用を持つ」エンドポイントを誤って追加した場合、暗黙のうちに CSRF 経路が開く。
  - また Authorization 側を優先するため、Authorization と cookie が異なるユーザーを示している場合は Authorization が勝つ。これは正しい挙動だが、混在テスト時の意図しないユーザー切り替えに気づきにくい。
- **推奨対応**:
  1. preferences API のような **CSRF 経路をブロックすべきエンドポイントは cookie 認証を許容しない** という設計原則を確立する (例: `getToken(request, { allowCookie: false })` の opt-in 制を将来導入)。
  2. ただし `/settings/preferences` 画面側の fetch (`PreferencesContainer.tsx`) が `credentials: "include"` で cookie に依存しているため、置き換えるなら Authorization ヘッダに乗せ替える別タスクが必要。**現段階では LOW のまま記録に留める**。
- **判定理由**: `SameSite=lax` で structural には守られているため、規模的にも LOW。

### [LOW] SEC-OP-05 — `evidence: z.unknown()` / `value: z.unknown()` が DTO に素通しされ、PII 混入時の検査が無い

- **対象**: `frontend/src/app/api/v1/preferences/schema.ts:26, 29`
- **該当コード**:
  ```ts
  value: z.unknown(),
  evidence: z.unknown(),
  ```
- **脅威モデル**:
  - 現在 Phase 9 基盤では `evidence` は worker (将来) が `{ conversation_ids: [...], excerpts: [...] }` 等を入れる想定 (preference-design §3.1)。**chat 抜粋 (excerpts)** が含まれると、ユーザー自身の発話とはいえ「アクセストークン / API キー / 個人情報を会話に書いた場合」にそのまま evidence に保存され、Settings UI 経由でクライアントに返る。
  - 本 PR では worker 側に書き込み実装はないため攻撃面はゼロだが、**設計の警告線**として明記する価値がある。
  - 別の懸念: Settings UI は現在 `evidence` を表示していないが、Zod が `z.unknown()` で透過するため、誤って `<pre>{JSON.stringify(item)}</pre>` 的なデバッグ表示を加えると即漏出する。
- **推奨対応**:
  1. 短期 (本 PR 範囲外): DTO で `evidence` を **omit** または `z.object({}).strict()` で明示的に空に固定して、UI に渡さないようにする。
  2. 中期: worker が `evidence` を書く Phase で、PII redaction (メアド / トークン / 連番) を server-side で適用する設計を preference-design §3.1 に追記する。
- **判定理由**: 現状の attack surface はゼロ。設計レビューとして LOW で記録。

### [INFO] SEC-OP-06 — `FORCE ROW LEVEL SECURITY` は service_role には効かない (設計書文言注意)

- **対象**: `supabase/migrations/00009_preference_profiles.sql:80` (BYPASS 経路) + `docs/design/preference-design.md §10`
- **詳細**:
  - migration は `ALTER TABLE preference_profiles FORCE ROW LEVEL SECURITY;` を設定済み。これは **テーブルオーナー自身にも RLS を強制** するために必要だが、**Supabase の `service_role` キーは別仕組み (BYPASS RLS 権限)** で RLS をスキップする。`FORCE` でも `service_role` には効かない。
  - 設計書 §10 の「RLS で他ユーザーアクセス不可」表現は anon クライアント経路の話であり、`supabaseAdmin()` 経路は **アプリ層の `.eq("user_id", userId)` が唯一の防御線**である。Plan §6 R-3 で文書化済なので運用上の認識は揃っているが、**設計書側の §10 にも一文追記** すると今後の混乱を防げる (これは doc-auditor 票でも触れる可能性あり)。
- **推奨対応**: `docs/design/preference-design.md §10` に「**Next.js Backend は service_role を使う運用のため RLS をバイパスする。owner 分離はアプリ層の `.eq("user_id", userId)` で担保し、RLS は anon キー経由クエリ (例: 直接 Supabase JS 経由) からの保険として残す**」を追記。
- **判定理由**: 実装の脆弱性ではなく、設計書の表現不足。INFO 扱い。

### [INFO] SEC-OP-07 — `apiLogger` が JSON.stringify を使うため循環参照 / 大きい Error で例外スロー時にレスポンスごと落ちる可能性

- **対象**: `frontend/src/app/api/v1/(lib)/apiLogger.ts:26-37`
- **該当コード**:
  ```ts
  const payload: unknown[] = [{ url, status: response.status }];
  if (logContext !== undefined) {
    payload.push(logContext);
  }
  const line = JSON.stringify(payload);
  ```
- **脅威モデル**:
  - `JSON.stringify` は循環参照を持つオブジェクト (例: 一部の Error wrapper) や巨大オブジェクトで例外を投げる / メモリを食う。今回 catch 節で `{ error }` を渡しているため、もし error が循環参照を持つ Supabase クライアント内部オブジェクトを含んでいた場合、`apiLogger.emit` が throw → route handler 全体が 500 (より悪い ECONNRESET) 系で落ちる経路がある。
  - 観点としては SEC-OP-02 と同根 (catch のエラー整形)。SEC-OP-02 を実施すれば自動で緩和される。
- **推奨対応**: `JSON.stringify(payload, jsonSafeReplacer)` で循環参照を握る。または `tslog` の構造化出力 API (`logger.info({ ...payload })`) に切り替える。
- **判定理由**: 既存ユーティリティの問題で本 PR の新規導入ではない。INFO で記録。

### [INFO] SEC-OP-08 — CSRF 評価サマリ (cookie 属性確認結果)

- **対象**: `frontend/src/app/api/v1/(lib)/authCookie.ts:11-21`
- **詳細**:
  - `vodai_at` cookie は以下で設定済:
    - `httpOnly: true` (JS から読めない、XSS 経由の token 窃取を防止)
    - `secure: process.env.NODE_ENV === "production"` (本番では HTTPS のみ送信)
    - `sameSite: "lax"` (cross-origin state-changing リクエスト [PATCH / DELETE / POST form 以外] では cookie 送信なし)
  - PATCH `/api/v1/preferences/[id]` および DELETE は **lax により cross-origin で cookie が送られない** ので、攻撃者サイトから `fetch("https://.../api/v1/preferences/xxx", { method: "DELETE", credentials: "include" })` を実行しても 401 になる。
  - 余地: dev (NODE_ENV !== "production") では `secure: false` のため、混合コンテンツ環境で MITM による cookie 窃取の理論可能性があるが、dev 用途で許容範囲。
- **判定**: 構造的に CSRF は塞がっている。**INFO** で確認記録のみ。新規対応不要。
- **参考**: OWASP A07 Identification and Authentication Failures (CSRF ベース) のサーフェスは本 PR で増えていない。

### [INFO] SEC-OP-09 — 依存パッケージ追加なし (sonner / accordion は既存)

- **対象**: `frontend/package.json` (本 PR 差分)
- **詳細**:
  - 本 PR で新規追加された npm 依存は確認した範囲では存在しない (sonner / accordion はすでに `components/ui/` 配下で既存運用)。CVE スキャンの新規対象ファイルはない。
  - 今後 bulk delete を server-side で実装する際は `p-limit` や `pg-pool` 系の新規依存を増やすか否かを別途 Security レビューで確認する想定。
- **判定**: 監査対象としては clean。**INFO**。

---

## 検証できなかった経路と理由

1. **ランタイムでの Set-Cookie ヘッダ実観測**: dev サーバを起動して fetch を打って Set-Cookie を観察する手順は本レビュー範囲外。`authCookie.ts` の静的設定値を信頼。
2. **Supabase service_role JWT の権限スコープ**: Supabase ダッシュボード側の Role 設定 (BYPASSRLS) はソース上で確認不可。Supabase 標準動作を前提とした。
3. **`pnpm audit` 結果**: 本タスクはコード変更レビューに限定。CVE 探索は別タスク (依存追加レビュー時) に委ねる。
4. **ブラウザ実機での Settings UI 操作経路**: `aria-label` に user-supplied `item.title` が埋め込まれている (PreferenceRow.tsx:52, 101, 119)。React の自動エスケープにより文字列としてレンダリングされるので XSS にはならないが、超長文 (例: 1MB) を title に投入された場合のレンダリング負荷は確認していない (実害なし、UI 性能課題)。
