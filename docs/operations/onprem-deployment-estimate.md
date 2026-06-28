# オンプレデプロイ見積もり (Closed Beta 想定)

最終更新: 2026-06-26

## 1. 前提

| 項目 | 内容 |
|---|---|
| 対象 | `backend/` (Go: API / Worker / RenderWorker) + `worker/` (Python: 解析パイプライン) |
| 対象外 | `frontend/` は Vercel デプロイ |
| 想定スケール | Closed Beta、〜10 ユーザー / 1〜2 同時ジョブ / 数十本/日 |
| DB | Supabase 継続 (オンプレに Postgres は置かない) |
| GPU | **使用しない**。GPU 必須コンポーネント (pyannote 話者分離 / wav2vec2 感情検出) は closed beta では機能から外す |
| HA | シングルノード。落ちたら手動復旧 |
| 設置場所 | 自宅 or 小規模オフィス (静音・電源・回線が確保できる場所) |

### 1.1 closed beta で外す機能と残す機能

| 機能 | 実装 | closed beta |
|---|---|---|
| ASR (文字起こし) | Mistral Voxtral / Google Chirp 3 (**外部 API**) | **残す** |
| シーン検出 | scenedetect (CPU) | **残す** |
| 無音検出 / ハイライト検出 | CPU 処理 | **残す** |
| 話者分離 | pyannote-audio (GPU 推奨) | **外す** |
| 感情検出 | wav2vec2 (GPU 推奨) | **外す** |
| Remotion レンダリング | Go RenderWorker + Docker sandbox (CPU) | **残す** |

→ Python worker 側は実質「ASR 呼び出し + ffmpeg + scenedetect + 集計」だけになり、CPU だけで十分回せる構成になる。

## 2. 構成図 (シングルノード)

```
┌──────────────────────────────────────────────────────────────┐
│ User (Browser)                                               │
└────────────────────┬─────────────────────────────────────────┘
                     │ HTTPS
        ┌────────────▼────────────┐
        │  Vercel (frontend)      │   ← 別管轄
        └────────────┬────────────┘
                     │ HTTPS (Cloudflare Tunnel 等)
┌────────────────────▼─────────────────────────────────────────┐
│ オンプレ 1 ノード (Linux, Docker Compose)                     │
│                                                              │
│  ┌──────────┐  ┌──────────┐  ┌────────────────┐              │
│  │ Go API   │  │ Go Worker│  │ Go RenderWorker│              │
│  │ :8081    │  │ (chat,   │  │ (Remotion SSR  │              │
│  │          │  │ codegen) │  │  in Docker     │              │
│  │          │  │          │  │  sandbox)      │              │
│  └────┬─────┘  └────┬─────┘  └────────┬───────┘              │
│       │             │                 │                      │
│       ├─────────────┼─────────────────┤                      │
│       │             │                 │                      │
│  ┌────▼────┐   ┌────▼────┐      ┌─────▼─────┐                │
│  │ Redis 7 │   │  MinIO  │      │ Python    │                │
│  │ (queue) │   │ (videos │      │ worker    │                │
│  │         │   │ + meta) │      │ (ASR API  │                │
│  │         │   │         │      │  + CPU)   │                │
│  └─────────┘   └─────────┘      └─────────┬─┘                │
│                                            │                 │
└────────────────────────────────────────────┼─────────────────┘
                                             │ HTTPS
                          ┌──────────────────▼──────────────┐
                          │ External APIs                   │
                          │  - Supabase (Postgres + Auth)   │
                          │  - Mistral Voxtral / Google ASR │
                          │  - Gemini API (LLM)             │
                          └─────────────────────────────────┘
```

## 3. リソース割り当て (1 ノード内訳)

RenderWorker (Remotion SSR) が一番重い。closed beta は同時 1 ジョブ前提で組む。

| サービス | vCPU | RAM | 備考 |
|---|---:|---:|---|
| Go API | 2 | 1 GB | HTTP + SSE。軽い |
| Go Worker (chat/codegen executor) | 2 | 2 GB | LLM 呼び出しが主。CPU は少 |
| Go RenderWorker (Remotion sandbox 親) | 4 | 4 GB | sandbox 親プロセス自体は軽い |
| Remotion sandbox (1 ジョブ分) | 4 | 8 GB | `SANDBOX_CPUS=2-4G` 程度 |
| Python worker | 2 | 4 GB | ASR は外部 API、CPU は scenedetect/ffmpeg |
| Redis | 1 | 2 GB | キュー + レート制限 + pub/sub |
| MinIO | 2 | 4 GB | オブジェクトストレージ |
| OS + Docker + 余白 | 1 | 5 GB | |
| **合計 (同時 1 ジョブ時)** | **18 vCPU** | **30 GB** | |

→ **16 コア / 64 GB RAM** あれば余裕、最低でも **12 コア / 32 GB** は欲しい。

ストレージ:

| 用途 | 容量 |
|---|---:|
| OS + Docker イメージ + ログ | 200 GB |
| MinIO (動画 + 解析結果): 〜10 ユーザー × 平均 10 本 × 500 MB × 6 ヶ月保持 | 〜500 GB |
| バックアップ用空き | 500 GB |
| **合計** | **〜1.2 TB (実用 2 TB)** |

NVMe SSD 推奨。Remotion レンダ中の中間ファイル I/O が走るので HDD だと詰まる。

## 4. ハードウェア初期費用

2 案を併記。**Plan A (自作タワー) を closed beta では推奨**。

### Plan A: 自作タワー (静音・低コスト)

| 部材 | 想定モデル | 価格 (税込・概算) |
|---|---|---:|
| CPU | Ryzen 9 7950X (16C/32T) | ¥110,000 |
| マザーボード | X670 ATX | ¥40,000 |
| メモリ | DDR5 64 GB (32×2) | ¥40,000 |
| SSD #1 (OS / Docker) | NVMe 1 TB | ¥15,000 |
| SSD #2 (MinIO data) | NVMe 2 TB | ¥25,000 |
| 電源 | 850W 80+ Gold | ¥20,000 |
| ケース + ファン + 空冷クーラー | 静音重視 | ¥30,000 |
| UPS | CyberPower CP1200 等 (1200VA) | ¥25,000 |
| LAN (内蔵 2.5GbE で十分) | — | ¥0 |
| **小計** | | **¥305,000** |

### Plan B: 中古ラックサーバー (信頼性重視)

| 部材 | 想定モデル | 価格 (税込・概算) |
|---|---|---:|
| 本体 | Dell PowerEdge R7515 中古 (EPYC 7313P 16C / 64GB / NVMe x2) | ¥400,000〜550,000 |
| UPS (ラック向け) | APC SMT1500RMJ2U 等 | ¥80,000 |
| ラック (ハーフ) or タワー化 | — | ¥30,000 |
| **小計** | | **¥510,000〜660,000** |

ファン騒音が大きく自宅設置は厳しい。コロケーションを借りる前提なら別途 ¥10,000〜30,000/月。

## 5. 月額ランニングコスト

### 5.1 ハードウェア起因 (Plan A 自宅設置)

| 項目 | 想定 | 月額 |
|---|---|---:|
| 電気代 | 平均 200W × 24h × 30日 × ¥35/kWh | ¥5,000 |
| 固定回線 | 既存契約に相乗り (上り 100 Mbps 以上、固定費換算) | ¥0〜6,000 |
| 静的公開 | Cloudflare Tunnel (Free) で固定 IP 不要 | ¥0 |
| ドメイン | `.dev` / `.app` 等 | ¥150 |
| バックアップ (Backblaze B2 / Wasabi、〜200GB) | オフサイト | ¥600〜2,000 |
| **小計** | | **¥6,000〜13,000** |

### 5.2 外部 SaaS (closed beta、〜10 ユーザー想定)

| サービス | 想定使用量 | 月額目安 |
|---|---|---:|
| Supabase | Free or Pro | ¥0〜¥3,500 ($25) |
| Vercel (frontend) | Hobby or Pro | ¥0〜¥2,800 ($20) |
| Mistral Voxtral (ASR 主系) | 〜1,500 分/月 × $0.001/分 | ¥200〜500 |
| Google Chirp 3 (ASR 予備) | 必要時のみ | ¥0〜3,000 |
| Gemini API (LLM: chat + codegen) | 中量、要計測 | ¥3,000〜15,000 |
| **小計** | | **¥3,200〜25,000** |

### 5.3 月額合計

| | 最小 | 中央値 | 最大 |
|---|---:|---:|---:|
| Plan A 自宅設置 | **約 ¥10,000** | 約 ¥20,000 | 約 ¥38,000 |
| Plan B コロケーション | + 設備費 ¥15,000〜 | + ¥15,000〜 | + ¥15,000〜 |

## 6. 初年度 TCO (Plan A 自宅設置・closed beta)

| 項目 | 金額 |
|---|---:|
| 初期 (Plan A 一式) | ¥305,000 |
| 月額 ¥20,000 × 12 | ¥240,000 |
| **初年度合計** | **約 ¥545,000** |

参考: 同等構成を AWS で組むと EC2 c7i.4xlarge (16 vCPU / 32 GB) on-demand で月額 ¥110,000 前後、年額 ¥1,300,000+。本気で長期回すならオンプレ優位。

## 7. リスクと注意点

| リスク | 影響 | 緩和策 |
|---|---|---|
| シングルノード障害 | サービス全停止 | ハード故障時の予備機 (中古 ThinkCentre 等 ¥30,000) を 1 台用意。Supabase は別管轄なので生き残る |
| 自宅回線の上り帯域 | レンダ結果配信が詰まる | Vercel 経由で配信 (frontend が presigned URL を MinIO から取得) / CDN 経由化 |
| 動的グローバル IP | 外部から到達できない | Cloudflare Tunnel (無料) or Tailscale Funnel で固定エンドポイント化 |
| MinIO データ消失 | アップロード動画喪失 | 日次 `mc mirror` で Backblaze B2 等にオフサイト同期 |
| Redis 再起動でジョブ消失 | リトライ漏れ | Postgres 側を source of truth として復元 (現状の dispatcher runner 設計に準拠) |
| Docker sandbox からの逃避 | サーバ侵害 | `SANDBOX_NO_NEW_PRIVILEGES=1`, read-only rootfs, network 隔離を維持 (既存設定) |
| 騒音・発熱 | 自宅運用がつらい | Plan A の静音構成で 35dB 程度。ラック機は無理 |
| 電気代変動 | ランニングが上振れ | 夜間レンダのみに絞れば▲30% |

## 8. closed beta → 本番に向けた拡張ポイント

1. **GPU ノード追加** (RTX 4090 1 枚 ¥300,000 or L4 1 枚 ¥600,000) で pyannote / wav2vec2 を復活
2. **RenderWorker をスケールアウト** (別ノードに Docker socket 共有せず独立稼働)
3. **MinIO を 3 ノード erasure coding 化** で耐障害性確保
4. **Redis を Master/Replica + Sentinel 化**
5. **Postgres を Supabase Pro 以上、または自前 Postgres + pgBouncer に移行**

## 9. TODO / 未確定事項

- [ ] 動画アップロードサイズ上限 (backend 入力検証) を確認し、MinIO 容量を再計算
- [ ] Gemini API のトークン使用量を実測し、月額レンジを確定
- [ ] Mistral Voxtral と Google Chirp 3 のどちらを主系にするか決定 (コスト/品質)
- [ ] Cloudflare Tunnel と Tailscale Funnel のどちらで外部公開するか
- [ ] バックアップ先 (Backblaze B2 / Wasabi / 物理 NAS) の選定
- [ ] 予備機の有無と RTO の目標値
