# 引き継ぎ: 環境変数の背後にあるアカウントの移管

各 `.env` のキーは外部サービスのアカウントに紐づく。後任への引き継ぎでは**キー値のコピーではなくアカウント自体の移管 (または後任アカウントでの再発行)** を行う。
キーの入手経路・保管場所は [handoff-closed-beta-r640.md](handoff-closed-beta-r640.md) §13 を参照。本資料は**移管手順**に絞る。

## 0. 原則

- 方式は 2 択: **(a) アカウント/プロジェクトごと移管** (データ・設定を保持) / **(b) 後任アカウントで再発行** (キーだけ差し替え)
- どちらでも、キーが変わったら反映先は常に 3 箇所: **R640 `/srv/vodai/.env.prod`** → コンテナ再起動、**Vercel Environment Variables** → Redeploy、**ローカル開発の `.env`**
- 前任者の手元にキーが残るため、移管完了後は handoff §13.3 のローテーション推奨リストに従い**全キー再発行**が原則

## 1. サービス別の移管方法

### Supabase (DB / Auth) — 方式 (a) 推奨

| 項目 | 内容 |
|---|---|
| 対象キー | `DATABASE_URL`, `SUPABASE_JWT_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| 手順 | ① Org Settings > Team で後任を **Owner として招待** → ② 後任の参加確認後、前任を降格/削除。プロジェクトを後任の別 org へ移す場合は Project Settings > General の Transfer project |
| 注意 | org 内移管ならプロジェクト URL・キーは**変わらない** (env 更新不要)。ユーザーデータ・RLS・migrations もそのまま。JWT Secret のローテーションは全セッション無効化を伴うのでベータユーザーへ告知してから |

### GCP (Chirp ASR / SA JSON / Google OAuth) — 方式 (a)

| 項目 | 内容 |
|---|---|
| 対象キー | `GOOGLE_APPLICATION_CREDENTIALS` (SA JSON), `GCP_PROJECT_ID`, `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` |
| 手順 | ① IAM で後任に `roles/owner` を付与 → ② 後任が SA キーを**新規発行**して `worker/gcp_service-account.json` を差し替え → ③ 旧 SA キーを無効化 → ④ 前任の owner を削除 |
| 注意 | OAuth クライアント (Google ログイン) は同じ GCP プロジェクトに属するため、プロジェクト移管に追従する。**OAuth 同意画面の連絡先メール**は前任のままになるので更新すること。課金アカウントの付け替えも忘れずに (Billing > アカウント変更) |

### Google AI Studio (Gemini API キー) — 方式 (b)

| 項目 | 内容 |
|---|---|
| 対象キー | `LLM_API_KEY`, `LLM_CODE_API_KEY` |
| 手順 | 後任が https://aistudio.google.com/apikey で自分の GCP プロジェクト紐づけのキーを発行 → env 差し替え → 前任キーを削除 |
| 注意 | API キーは個人アカウント/プロジェクト単位。無料枠・レート制限もアカウント単位で変わる |

### Mistral (Voxtral ASR) — 方式 (b)

| 項目 | 内容 |
|---|---|
| 対象キー | `MISTRAL_API_KEY` |
| 手順 | 後任が https://console.mistral.ai でアカウント作成 + 課金設定 → API キー発行 → env 差し替え → 前任キー削除 |
| 注意 | 従量課金。ASR (Voxtral) の利用可否がプランに依存しないか要確認 |

### Hugging Face (pyannote) — 方式 (b) + **gated model の再承認必須**

| 項目 | 内容 |
|---|---|
| 対象キー | `HF_TOKEN` |
| 手順 | ① 後任が HF アカウントで **pyannote 系 gated model の利用規約に同意** (モデルページで Agree) → ② Read トークン発行 → ③ env 差し替え |
| 注意 | トークンを差し替えても gated model の同意がないと 403 になる。同意はアカウント単位で移管不可 |

### Resend (メール送信) — 方式 (b)

| 項目 | 内容 |
|---|---|
| 対象キー | `RESEND_API_KEY` |
| 手順 | ① 後任アカウント作成 (チーム招待が使えるならそちらが楽) → ② 送信ドメインを登録し **DNS レコード (SPF/DKIM) を再検証** → ③ キー発行 → env 差し替え |
| 注意 | 送信ドメインの DNS は Cloudflare 側 (下記) にあるため、Cloudflare 移管と順序を調整する |

### GitHub (リポジトリ + OAuth App) — 方式 (a)

| 項目 | 内容 |
|---|---|
| 対象キー | `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`、リポジトリアクセス |
| 手順 | ① リポジトリ移管: Settings > Danger Zone > Transfer ownership (LFS オブジェクトも一緒に移る)。② OAuth App: Developer settings から **Transfer ownership** で後任へ移管 (client id/secret は変わらない) |
| 注意 | リポジトリ移管後は **Vercel の Git 連携を再接続**すること。旧 URL はリダイレクトされるが、R640 の remote も新 URL に更新推奨 |

### Vercel (frontend ホスティング) — 方式 (a)

| 項目 | 内容 |
|---|---|
| 対象 | プロジェクト `vodai` + Environment Variables 一式 (handoff §7 参照) |
| 手順 | プロジェクトの Transfer で後任の scope へ移管 (env vars は引き継がれる)。または後任をチームメンバーに追加 |
| 注意 | 移管後にドメイン (`vodai.vercel.app` は scope 依存で変わる可能性あり) と Git 連携を確認。`NEXT_PUBLIC_APP_URL` が変わる場合は Supabase の Auth Redirect URL・OAuth コールバック URL も更新 |

### Cloudflare (DNS zone `t4ko.pet` + Tunnel `vodai-prod`) — 最も手間、順序注意

| 項目 | 内容 |
|---|---|
| 対象 | zone `t4ko.pet` (DNS)、Zero Trust Tunnel `vodai-prod`、ドメインのレジストラ管理 |
| 手順 | ① 後任アカウントで zone を追加し DNS レコードを移す (エクスポート/インポート) → ② レジストラ側でネームサーバ/所有権を移管 (Cloudflare Registrar 管理なら CF アカウント間移管手続き) → ③ **Tunnel は移管不可なので後任アカウントで新規作成** → R640 の cloudflared トークンを差し替え → Public Hostname (`vodai-api` / `vodai-storage`) を再設定 |
| 注意 | Tunnel 再作成中は production 断が発生する。②③ は同日に実施し、Resend の DNS レコードも一緒に移すこと。当面は後任を**アカウントメンバーに追加**して段階移行するのが安全 |

### 自前シークレット (外部アカウント無し) — 再発行のみ

| 対象キー | 手順 |
|---|---|
| `GO_SERVICE_TOKEN` | 後任が新値を生成し、R640 `.env.prod` と Vercel の**両方**を同時更新 |
| `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY`, `REDIS_PASSWORD` | R640 上のセルフホストサービス。`.env.prod` 更新 + スタック再起動 (minio-init が app user を再作成) |
| `E2E_EMAIL` / `E2E_PASSWORD` | Supabase 上のテストユーザー。後任が新規作成して差し替え |

### R640 (物理サーバ) — アカウントではないが忘れがち

- 後任の OS ユーザー作成 + sudo 権限付与、SSH 公開鍵登録
- `/srv/vodai/.env.prod` (chmod 600) の所有権確認
- 前任の SSH 鍵・ユーザーの無効化

## 2. 推奨実施順序

1. **GitHub** (リポジトリ + OAuth App 移管) — 他サービスの Git 連携の前提
2. **Supabase / GCP / Vercel** — org/IAM/チームへの後任追加 (この段階ではキー不変、無停止)
3. **方式 (b) 系の再発行** — Gemini / Mistral / HF (gated 再承認) / Resend → `.env.prod` + Vercel env 更新 + Redeploy
4. **Cloudflare** — zone + レジストラ + Tunnel 再作成 (production 断を告知の上で)
5. **自前シークレットの全ローテーション** + 前任アカウント・鍵・SSH の削除 (handoff §13.3)
6. 完了後、golden path (handoff §8) を一巡して動作確認

## 3. 移管チェックリスト

- [ ] GitHub: リポジトリ移管 + OAuth App 移管 + Vercel Git 再接続
- [ ] Supabase: 後任 Owner 化 + 前任削除
- [ ] GCP: 後任 owner 化 + SA キー再発行 + 課金付け替え + OAuth 同意画面の連絡先更新 + 前任削除
- [ ] Gemini / Mistral / HF (gated 同意含む) / Resend: 後任キーで再発行
- [ ] Cloudflare: zone 移管 + レジストラ移管 + Tunnel 再作成 + cloudflared トークン差し替え
- [ ] Vercel: プロジェクト移管 + env 反映 + Redeploy
- [ ] R640: 後任 SSH アカウント + 前任鍵の無効化
- [ ] 自前シークレット (GO_SERVICE_TOKEN / MinIO / Redis / E2E) の全ローテーション
- [ ] golden path 一巡で動作確認
