# VODAI 動画編集機能拡張 提案レポート

---

| 項目 | 内容 |
|------|------|
| 文書 ID | `2026-05-18-video-editing-features-proposal/3_proposal.md` |
| 作成日 | 2026-05-18 |
| ステータス | Proposal / 未承認 |
| 対象マイルストーン | M2 (短期: P0/P1) / M3 (中期) / Backlog |
| 作成者 | at-doc-writer (VODAI Agent Team) |

---

## 受入条件 (AC) — 充足状況

0_acceptance.md に定義された受入条件の充足状況。

| ID | 条件 (原文要旨) | 充足状況 | 本文 §参照 |
|----|----------------|----------|------------|
| AC-1 | コード/設計ドキュメントを根拠に実装済み/設計済み機能を列挙し、「設計のみ」と「実装済み」を明示する | 充足 | §2.1〜§2.3 |
| AC-2 | プロ向け/SNS向け/AIネイティブ/ブラウザ完結/Remotion の 5 カテゴリから機能棚卸しし、VODAI へ取り込む候補を抽出する | 充足 | §3 |
| AC-3 | AC-1 と AC-2 を突き合わせ、VODAI にない/弱い機能をカテゴリ別に列挙する | 充足 | §5 |
| AC-4 | MoSCoW 分類 + 機能名/説明/自然言語例/VODAI整合性/難易度/既存資産活用 + Won't 理由を含める | 充足 | §4.1〜§4.2 |
| AC-5 | 「自然言語で何を言えば何が起きるか」が読めるユースケース ≥5 件、プリセット vs AI 生成のすみ分けを提案する | 充足 | §7.1〜§7.3 |
| AC-6 | 嗜好メモリと連動すると価値が増す機能を明示する | 充足 | §7.4, §4.2 各カード |
| AC-7 | Remotion 標準 / プラグイン / 別エンジン が必要な機能を区別し、根拠を示す | 充足 | §4.0 凡例, §4.1, §8.2 |
| AC-8 | 短期/中期/長期ロードマップ + M1/M2/M3 対応を示す | 充足 | §6.1〜§6.5 |
| AC-9 | 単独で読めるよう参照リンク・根拠を含め、テーブル形式で一覧性を確保し、やる/やらない判断材料を明示する | 充足 | §全体, §4.1, §4.2 Won't カード |

---

## 改訂履歴

| バージョン | 日付 | 変更概要 |
|-----------|------|---------|
| 0.1 | 2026-05-18 | 初稿 (at-doc-writer Pass 1) |
| 0.2 | 2026-05-18 | Phase 3R レビュー反映: Opus MUST 2 (F-I-02 難易度, H.265 既実装) + Codex BLOCKER 3 (F-A-03 難易度, F-I-02 難易度統一, AC テーブル 0_acceptance.md 原文対応) + MUST 5 (§3 競合カテゴリ再構成, Worker ファイル名 shots.json/silence.json 統一, F-G-02 Descript AI Clips, F-G-03 担当層 F 統一, F-B-01 §6.3/§2.4/§8.2 TransitionSeries 方針明記) |

---

## 目次

1. [エグゼクティブサマリー](#1-エグゼクティブサマリー)
2. [VODAI 現状分析](#2-vodai-現状分析)
3. [競合ベンチマーク](#3-競合ベンチマーク)
4. [機能カタログ](#4-機能カタログ)
   - 4.0 [凡例](#40-凡例)
   - 4.1 [サマリー表 (53 機能)](#41-サマリー表)
   - 4.2 [機能詳細カード](#42-機能詳細カード)
5. [ギャップ分析](#5-ギャップ分析)
6. [ロードマップ](#6-ロードマップ)
7. [LLM / AI UX 原則](#7-llm--ai-ux-原則)
8. [設計トレードオフ](#8-設計トレードオフ)
9. [次のアクション](#9-次のアクション)
- [付録 A: 用語集](#付録-a-用語集)
- [付録 B: 参考文献・競合リファレンス](#付録-b-参考文献競合リファレンス)

---

## 1. エグゼクティブサマリー

### 1.1 提案概要

本レポートは VODAI の動画編集機能を体系化し、次のマイルストーン (M2/M3) で実装すべき機能を優先度付きで提案する。VODAI は「LLM 会話 + Remotion React コード生成」で非エンジニアがビデオ編集できることを目指すアプリであり、本提案もその設計思想に沿って機能を選定した。

調査した 53 機能のうち、20 件を **Must**、21 件を **Should**、9 件を **Could**、3 件を **Won't** と評価した。Must 20 件のうち 10 件を M2/P0 (半実装回収 + UI のみ実装可能な即効施策)、残り 10 件を M2/P1 (新規バックエンドエンドポイントまたは構造変更を伴う) とし、21 件の Should 以下を M3 以降に割り当てる。

### 1.2 M2/P0 優先実装 10 件

P0 は「既存資産を最小改修で動かす」施策に集中する。いずれも個人開発 1〜2 週間以内で完結可能な見込み。

| 機能 ID | 機能名 | 難易度 | 理由 |
|---------|--------|--------|------|
| F-A-02 | トラック単位ロック/ソロ/ミュート | S | UI のみ, track フラグ追加 |
| F-B-03 | トランジション デュレーション GUI 編集 | S | UI のみ, 既存 TransitionType schema 拡張 |
| F-B-05 | 映像フェードイン/フェードアウト (半実装回収) | S | 型あり描画なし → opacity interpolate 配線のみ |
| F-C-01 | 既存型 ClipEffects 描画実装 | S | 型あり描画なし → CSS filter 配線のみ |
| F-D-03 | 字幕スタイルプリセット拡充 | S | 既存スタイル型に プリセット定数を追加するだけ |
| F-D-04 | 字幕の一括スタイル変更 | S | 既存字幕 CRUD の bulk 版, Go patch plan は軽量 |
| F-F-04 | 自動シーン分割 | S | shots.json → Go patch plan → frontend 確認 UI |
| F-G-01 | 文字起こしパネル | S | transcript.json を読んで表示するだけ |
| F-G-03 | シーン Storyboard | M | shots.json → サムネイル一覧 UI (F) |
| F-I-01 | エクスポート UI 整備 | S | 既実装確認済み → 4K (2160p) プリセット追加のみ |

> **注記 (F-I-01)**: `3_impl.md` の調査により `frontend/src/features/editor/domains/export/` に `export-dialog.tsx`・`export-store.ts` 等が既実装であることを確認した。H.265 コーデックは既に `export-dialog.tsx:37` で実装済み。本 P0 作業は 4K (2160p) 解像度プリセットの UI 拡張のみ。

### 1.3 数値サマリー

| 指標 | 値 |
|------|----|
| 総機能数 | 53 件 |
| Must | 20 件 |
| Should | 21 件 |
| Could | 9 件 |
| Won't | 3 件 |
| M2/P0 | 10 件 |
| M2/P1 | 10 件 |
| M3 | 21 件 |
| Backlog (Could + Won't) | 12 件 |

---

## 2. VODAI 現状分析

### 2.1 実装済み資産

現時点 (2026-05-18) で動作確認済みの編集機能。

| 機能 | 実装場所 | 備考 |
|------|----------|------|
| タイムライン UI (基本) | `frontend/src/features/editor/` | クリップ追加・移動・削除 |
| `@remotion/player` プレビュー | `frontend/src/features/editor/domains/preview/` | inputProps 駆動 |
| ClipSequence レンダリング | `frontend/src/features/editor/domains/remotion/` | マルチトラック構造 |
| `TimelineClip.effects` 型定義 | `frontend/src/features/editor/domains/timeline/types.ts` | CSS filter 対応型あり |
| `TimelineClip.fadeIn/fadeOut` 型定義 | 同上 | 描画未配線 |
| エクスポート UI | `frontend/src/features/editor/domains/export/` | `export-dialog.tsx` 確認済み |
| Worker ASR (Voxtral) | `worker/src/phases/` | Transcript + speaker diarization |
| Worker 感情検出 (wav2vec2) | `worker/src/phases/` | frame-level emotion score |
| Worker シーン検出 | `worker/src/phases/` | shots JSON |
| Worker 無音検出 | `worker/src/phases/` | silence JSON |
| RenderJob API (Go) | `backend/internal/usecase/render/` | queued → running → done |
| Preference memory 型 | `preference_profiles` テーブル | key-value + weight |

### 2.2 半実装資産 (型あり / 描画なし)

型定義やデータモデルは揃っているが、UI または描画に接続されていない資産。これらの「配線」が M2/P0 の中心となる。

| 資産 | 状態 | 対応機能 |
|------|------|---------|
| `TimelineClip.effects` (CSS filter) | 型あり, 描画未接続 | F-C-01 (ClipEffects 描画実装) |
| `TimelineClip.fadeIn/fadeOut` | 型あり, 描画未接続 | F-B-05 (映像フェード半実装回収) |
| Worker transcript JSON | 出力あり, UI なし | F-G-01 (文字起こしパネル), F-D-01 (自動字幕) |
| Worker emotion JSON | 出力あり, UI なし | F-G-02 (感情ヒートマップ) |
| Worker shots JSON | 出力あり, UI なし | F-F-04 (自動シーン分割), F-G-03 (シーン Storyboard) |
| Worker silence JSON | 出力あり, UI なし | F-F-01 (無音圧縮), F-E-01 (ダッキング), F-G-05 (イベントリスト) |

### 2.3 設計のみ / 未配線資産

機能設計は存在するがコード実装が確認できていないもの。

| 資産 | 状態 |
|------|------|
| `@remotion/captions` パッケージ | 登録済み外部 pkg, 使用コードなし |
| `@remotion/transitions` パッケージ | 登録済み外部 pkg, ClipSequence 構造と未整合 |
| `@remotion/three` パッケージ | 登録済み外部 pkg, 用途未定 |
| Worker filler_words (フィラー語) | Voxtral が保持するか未確認 (§8.5 前提条件参照) |
| Worker word_timestamps | `3_impl.md` 記載スキーマ案あり, 実ファイル未確認 |

### 2.4 現状の主要技術制約

1. **Remotion レンダリング構造**: 現行は「マルチトラック + 1 クリップ = 1 Sequence (`ClipSequence`)」構造。`@remotion/transitions` の `<TransitionSeries>` は線形シーケンス向けであり、現行マルチトラック構造への接続方式は未確定。M2/P1 では `<TransitionSeries>` を採用する方針 (F-B-01: `R-Plg`) だが、「各トラック内に `<TransitionSeries>` を内包する案」と「`Composition` を再設計する案」の 2 案から選択する設計判断が残っている (2_plan.md §8.6 参照)。
2. **Sucrase バンドラー制約**: ブラウザ内 TypeScript + JSX のみ対応。WebAssembly / native node module は使用不可。
3. **層責務制約**: 解析結果に基づく決定的編集 (無音圧縮・フィラー削除・シーン分割) は Go backend が patch plan を生成し、frontend は確認 + CRUD 適用のみ行う。frontend 完結で行ってよいのは UI 状態変更と CRUD のみ。

---

## 3. 競合ベンチマーク

0_acceptance.md AC-2 の 5 カテゴリ別に競合調査を行い、VODAI に取り込む機能候補を抽出した。

### 3.1 プロ向けタイムライン編集 (DaVinci Resolve / Premiere Pro / Final Cut Pro)

| 製品 | 参照機能 | VODAI への示唆 |
|------|----------|----------------|
| Premiere Pro | Essential Sound Auto Ducking | BGM 自動ダッキング参照実装 → F-E-01 |
| Premiere Pro | Captions ワークフロー / Essential Graphics | 業界標準字幕フロー → F-D-01 |
| Premiere Pro | Scene Edit Detection | shots.json → クリップ分割の参照 → F-F-04 / F-G-03 |
| DaVinci Resolve | Fairlight オートダッキング / プロキシ / Trim モード | DAW 品質ダッキング + プロキシ設計 → F-E-01 / F-H-01 / F-A-01 |
| Final Cut Pro | マグネティックタイムライン / 複合クリップ | 取り込まない: VODAI はトラックベース設計を維持 |

### 3.2 一般 / SNS 向け (CapCut / VLLO / InShot)

| 製品 | 参照機能 | VODAI への示唆 |
|------|----------|----------------|
| CapCut | 自動字幕 + 翻訳 / テキストアニメーション | 字幕スタイルプリセット UI → F-D-03 |
| CapCut | 9:16 縦型変換 / SNS テンプレ | アスペクト比変換 6 コンポーネント設計 → F-I-02 |
| VLLO | Multi-Export / テンプレ適用 | マルチプリセット書き出し → F-I-03 |
| InShot | ワンタップ自動調整 | ワンクリック自動編集の UX 参照 → F-F-05 (M3) |

### 3.3 AI ネイティブ (Descript / Runway / Captions / Opus Clip)

| 製品 | 参照機能 | VODAI への示唆 |
|------|----------|----------------|
| Descript | 文字起こしベース編集 / Filler Word Removal | ASR → テキスト編集 → 動画反映の UX フロー → F-D-01 / F-F-02 |
| Descript | AI Clips / Highlights (感情・ハイライト自動検出) | 感情スコア × ハイライト推薦 → F-G-02 / F-F-03 |
| Descript | Studio Sound (ノイズリダクション) | ノイズ除去 UX 参照 → F-E-03 (M3) |
| Captions App | アニメーション字幕 / リアルタイム字幕 | `@remotion/captions` スタイルバリエーション → F-D-01 |
| Opus Clip | AI ハイライト自動切り出し / マルチフォーマット出力 | ハイライト候補 UI + マルチ書き出し → F-F-03 / F-I-03 |
| Runway | Gen系生成機能 | 取り込まない: 生成 AI 映像は現行スコープ外 |

### 3.4 ブラウザ完結 (Canva Video / Adobe Express / Veed / Clipchamp)

| 製品 | 参照機能 | VODAI への示唆 |
|------|----------|----------------|
| Canva Video | テンプレ適用 / SNS サイズ自動変換 | アスペクト比変換 UI フロー参照 → F-I-02 |
| Veed | Resize / Auto Subtitle / Noise Removal | 字幕・リサイズ・ノイズ一体 UX → F-D-01 / F-I-02 / F-E-03 |
| Clipchamp | Aspect Ratio セレクター / Transitions | アスペクト比 UI 設計参照 → F-I-02 / F-B-01 |
| Adobe Express | フォントアニメーション / テキストテンプレ | 字幕スタイルプリセット → F-D-03 |

### 3.5 Remotion / プログラマブル (Remotion Studio / Motion Canvas / Cavalry)

| 製品 | 参照機能 | VODAI への示唆 |
|------|----------|----------------|
| Remotion Studio | `<TransitionSeries>` / `@remotion/transitions` | F-B-01 の実装基盤。マルチトラック接続方式は §2.4 / 2_plan.md §8.6 参照 |
| Remotion Studio | `<Player>` inputProps / Composition 可変サイズ | F-I-02 の実装基盤。座標系変更 6 コンポーネント (CXR-06) |
| Motion Canvas | シーングラフ / アニメーション API | 取り込まない: VODAI は React ベース Remotion に統一 |
| Cavalry | データ駆動アニメーション | 取り込まない: データバインドアニメは M3+ のスコープ外 |

---

## 4. 機能カタログ

### 4.0 凡例

#### Remotion 実現性ラベル

| ラベル | 意味 |
|--------|------|
| `R-Std` | Remotion 標準 API のみで実現 (レンダリング + UI 両対応) |
| `R-Std(UI)` | Remotion 標準 API で UI 表現は可能、SSR エクスポートは別途確認要 |
| `R-Plg` | `@remotion/transitions` など公式プラグイン使用 |
| `Web-Audio` | Web Audio API (ブラウザプレビューのみ) + FFmpeg (SSR エクスポート) |
| `FFmpeg` | FFmpeg 後処理 (SSR エクスポートのみ / プレビューは別途) |
| `WebGL` | Three.js / WebGL シェーダー (`@remotion/three` 経由) |
| `困難` | 現行アーキテクチャでは実現困難、構造変更を要する |

#### 難易度ラベル

| ラベル | 目安工数 (個人開発) |
|--------|-------------------|
| `S` | 1〜3 日 (UI のみ / 型配線) |
| `M` | 3〜10 日 (新機能, バックエンド連携あり) |
| `L` | 10〜30 日 (構造変更 / 複数レイヤー同時改修) |
| `XL` | 30 日以上 (外部モデル追加 / 基盤再設計) |

#### 優先度 (MoSCoW)

| ラベル | 定義 |
|--------|------|
| `Must` | M2 で必須。ないと VODAI の核心価値が損なわれる |
| `Should` | M3 推奨。あると体験が大幅向上するが M2 なくても動く |
| `Could` | Backlog。余力があれば実装 |
| `Won't` | 現行アーキテクチャ / スコープでは実装しない (理由必須) |

#### 条件付き Must マーカー

`*` 付きの Must は、§8.5 に記載の前提条件が満たされた場合のみ Must。未確認なら Should に降格。

#### 関連層ラベル

| ラベル | 意味 |
|--------|------|
| `F` | frontend (UI / CRUD) |
| `B` | backend Go (job control / patch plan 生成) |
| `W` | worker Python (ML pipeline) |
| `B, F` | Go が patch plan を生成し、frontend が確認 + 適用 |

#### マイルストーン

| ラベル | 定義 |
|--------|------|
| `M1` | 既に完了しているマイルストーン (参照のみ) |
| `M2/P0` | 短期 / 即効施策 (半実装回収 + UI のみ) |
| `M2/P1` | 短期 / 新規バックエンド連携または構造変更 |
| `M3` | 中期 (M2 完了後に着手) |
| `Backlog` | 未定義時期 (Could / Won't) |

---

### 4.1 サマリー表

53 機能一覧。詳細は §4.2 の機能カードを参照。

| 機能 ID | 機能名 | 優先度 | 難易度 | Remotion 実現性 | マイルストーン |
|---------|--------|--------|--------|----------------|--------------|
| F-A-01 | J/L カット | Should | M | R-Std | M3 |
| F-A-02 | トラック単位ロック/ソロ/ミュート | **Must** | S | R-Std(UI) | M2/P0 |
| F-A-03 | ネスト入れ子シーケンス | Could | L | R-Std | Backlog |
| F-A-04 | マーカー / チャプター | Should | S | R-Std(UI) | M3 |
| F-A-05 | タイムリマップ / 可変速度 | Could | L | R-Std | Backlog |
| F-B-01 | 既存 5 種トランジション描画実装 | **Must** | **L** | R-Plg | M2/P1 |
| F-B-02 | 追加トランジション集 | Should | M | R-Plg | M3 |
| F-B-03 | トランジション デュレーション GUI 編集 | **Must** | S | R-Std(UI) | M2/P0 |
| F-B-04 | トランジション プリセット集 | Could | M | R-Std | Backlog |
| F-B-05 | 映像フェードイン/フェードアウト (半実装回収) | **Must** | S | R-Std | M2/P0 |
| F-C-01 | 既存型 ClipEffects 描画実装 | **Must** | S | R-Std | M2/P0 |
| F-C-02 | LUT / カラーグレード プリセット | Should | M | R-Std | M3 |
| F-C-03 | カラーホイール (3 way) | **Won't** | L | 困難 | Backlog |
| F-C-04 | マスキング / クロップ | Should | M | R-Std | M3 |
| F-C-05 | クロマキー | Could | L | WebGL | Backlog |
| F-D-01 | 自動字幕生成 (ASR から) | **Must** | M | R-Std | M2/P1 |
| F-D-02 | カラオケ風単語ハイライト | Should (条件付き) | M | R-Std | M3 |
| F-D-03 | 字幕スタイルプリセット拡充 | **Must** | S | R-Std | M2/P0 |
| F-D-04 | 字幕の一括スタイル変更 | **Must** | S | R-Std | M2/P0 |
| F-D-05 | 字幕誤認識の修正 UI | Should | M | R-Std | M3 |
| F-E-01 | オーディオダッキング (BGM 自動下げ) | **Must** | M | R-Std | M2/P1 |
| F-E-02 | 音量ノーマライズ (LUFS ターゲット) | **Must** | M | FFmpeg | M2/P1 |
| F-E-03 | ノイズリダクション | Should | L | FFmpeg | M3 |
| F-E-04 | BGM 自動選定 | Could | L | R-Std | Backlog |
| F-E-05 | 音量エンベロープ | Should | M | R-Std | M3 |
| F-F-01 | 無音圧縮 (silence trim) | **Must** | M | R-Std | M2/P1 |
| F-F-02 | フィラーワード削除 | **Must (条件付き)** | M | R-Std | M2/P1 |
| F-F-03 | ハイライト自動切り出し | **Must** | M | R-Std | M2/P1 |
| F-F-04 | 自動シーン分割 | **Must** | S | R-Std | M2/P0 |
| F-F-05 | ワンクリック自動編集 | Should | L | R-Std | M3 |
| F-G-01 | 文字起こしパネル | **Must** | S | R-Std(UI) | M2/P0 |
| F-G-02 | 感情ヒートマップ | Should | S | R-Std(UI) | M3 |
| F-G-03 | シーン Storyboard | **Must** | M | R-Std(UI) | M2/P0 |
| F-G-04 | 話者ごと色分け | Should | S | R-Std(UI) | M3 |
| F-G-05 | イベントリスト | Should (条件付き) | S | R-Std(UI) | M3 |
| F-H-01 | プロキシ生成 | Should | M | FFmpeg+R-Std | M3 |
| F-H-02 | 部分プリレンダ | Could | L | R-Std | Backlog |
| F-H-03 | サムネイルストリップ | Should | M | R-Std(UI) | M3 |
| F-I-01 | エクスポート UI 整備 | **Must** | S | R-Std(UI) | M2/P0 |
| F-I-02 | SNS 縦/横 自動リフレーム | **Must** | M | R-Std | M2/P1 |
| F-I-03 | マルチプリセット書き出し | Should | M | R-Std | M3 |
| F-I-04 | GIF / WebM 書き出し | Could | S | R-Std | Backlog |
| F-J-01 | プロジェクト スナップショット / リストア | Could | M | R-Std | Backlog |
| F-J-02 | 共有リンク (閲覧専用) | **Won't** | L | R-Std | Backlog |
| F-J-03 | リアルタイムコラボ | **Won't** | L | R-Std | Backlog |
| F-K-01 | LLM 提案 Before/After 表示 | **Must** | M | R-Std(UI) | M2/P1 |
| F-K-02 | やり直し + 暗黙却下学習 | **Must** | M | R-Std | M2/P1 |
| F-K-03 | 機能候補サジェスト | Should | M | R-Std(UI) | M3 |
| F-K-04 | 操作プレビュー (実行前ドライラン) | Should | M | R-Std | M3 |
| F-L-01 | 嗜好順プリセット並び替え | Should | S | R-Std(UI) | M3 |
| F-L-02 | 嗜好 Forget | Should | S | R-Std(UI) | M3 |
| F-L-03 | 嗜好インジケータ | Could | S | R-Std(UI) | Backlog |
| F-L-04 | 嗜好で自動ドラフト生成 | Should | L | R-Std | M3 |

> **集計確認**: Must 20 件 / Should 21 件 / Could 9 件 / Won't 3 件 = 合計 53 件
>
> カテゴリ別内訳: A=5 (Must 1) / B=5 (Must 3) / C=5 (Must 1, Won't 1) / D=5 (Must 3) / E=5 (Must 2) / F=5 (Must 4) / G=5 (Must 2) / H=3 (Must 0) / I=4 (Must 2) / J=3 (Must 0, Won't 2) / K=4 (Must 2) / L=4 (Must 0)

---

### 4.2 機能詳細カード

各カードは以下のスキーマに沿って記述する。

```
機能 ID / 機能名 / 優先度 / 難易度
Remotion 実現性 / 既存資産 / 関連層 / マイルストーン
概要
自然言語例 (ユーザーが LLM に話す想定)
GUI 操作例
VODAI 設計整合性
競合参考
実装メモ
```

---

#### カテゴリ A: 基本タイムライン編集

---

**F-A-01 J/L カット**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | `TimelineClip.startAt/duration`, `ClipSequence` |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: 映像クリップの音声と映像を別々のタイミングでカットする編集技法 (J カット = 音声先行, L カット = 映像先行)。インタビュー・対話シーンの自然な接続に使う。

**自然言語例**: 「次のシーンに切り替わる前に、次の人の声が先に入るようにして」

**GUI 操作例**: タイムライン上でクリップの音声トラックと映像トラックのイン/アウト点を独立してドラッグ。

**VODAI 設計整合性**: `ClipSequence` は現在 1 クリップ = 1 Sequence で音声・映像が分離されていない。J/L カットには音声トラックと映像トラックの独立した `offsetFrom`/`durationInFrames` 制御が必要。M3 で `ClipSequence` を audio/video 分離構造にリファクタすることが前提。LLM は「次のシーンの音声を〇フレーム早める」という inputProps patch を生成する。嗜好メモリには「J カット頻度」を preference key として蓄積可能。

**競合参考**: Premiere Pro (ローリング編集ツール), DaVinci Resolve (Trim モード)

---

**F-A-02 トラック単位ロック/ソロ/ミュート**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | タイムライン UI, `TimelineClip` |
| 関連層 | F |
| マイルストーン | M2/P0 |

**概要**: トラック単位でロック (編集不可)、ソロ (そのトラックのみ再生)、ミュート (無音再生) を切り替える。複数トラックを扱う際の編集ミス防止と確認作業の効率化に使う。

**自然言語例**: 「音声トラックをロックして」 / 「BGM だけ聴かせて」 / 「このトラックをミュートに」

**GUI 操作例**: トラックヘッダーのアイコン (鍵/スピーカー/S ボタン) をクリックして状態をトグル。

**VODAI 設計整合性**: UI のみで Remotion レンダ実装に依存しない。`track.locked` / `track.muted` / `track.solo` フラグを追加し、frontend が描画・再生時にフィルタリング。LLM は「BGM トラックをミュート」で `setTrackMuted` patch を生成。嗜好メモリ寄与あり (`tempo.track_management`)。

**競合参考**: Premiere Pro / DaVinci Resolve のトラックヘッダー標準機能

---

**F-A-03 ネスト入れ子シーケンス**

| 項目 | 値 |
|------|----|
| 優先度 | Could |
| 難易度 | L |
| Remotion 実現性 | R-Std |
| 既存資産 | `ClipSequence` |
| 関連層 | F |
| マイルストーン | Backlog |

**概要**: 複数クリップをグループ化し、1 つのネスト化シーケンスとして扱う。繰り返し使うシーン構造の再利用に使う。

**自然言語例**: 「このシーンをまとめてネストにして」

**GUI 操作例**: 複数クリップを選択 → 右クリック → 「シーケンスにネスト」。

**VODAI 設計整合性**: Remotion の `<Composition>` 入れ子で実現可能。LLM が `nestClips` patch を生成。嗜好メモリ寄与なし。Backlog のため詳細設計は未確定。

**競合参考**: Premiere Pro (ネストシーケンス), Final Cut Pro (複合クリップ)

---

**F-A-04 マーカー / チャプター**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | タイムライン UI |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: タイムライン上の任意フレームにマーカー (ラベル付き色付きピン) を打つ機能。Worker が出力する感情ピーク・シーン境界・無音区間の可視化にも使う。F-I-01 エクスポート時に YouTube チャプターとして書き出せるよう拡張可能。

**自然言語例**: 「この 30 秒あたりに『サビ』ってメモを付けておいて」 / 「感情が高いシーンにマーカーを自動で付けて」

**GUI 操作例**: タイムラインルーラーをクリック → マーカー作成ダイアログ (ラベル / 色選択) → マーカーを右クリック → 削除/編集。

**VODAI 設計整合性**: マーカーデータを `project_state.markers` として frontend state に保持し DB へ CRUD。LLM は「〇秒にマーカーを追加して」を `addMarker` patch に変換。嗜好メモリ寄与なし (M3 で実装)。

**競合参考**: DaVinci Resolve (マーカーシステム), Premiere Pro (マーカー + チャプター)

---

**F-A-05 タイムリマップ / 可変速度**

| 項目 | 値 |
|------|----|
| 優先度 | Could |
| 難易度 | L |
| Remotion 実現性 | R-Std |
| 既存資産 | `TimelineClip` |
| 関連層 | F |
| マイルストーン | Backlog |

**概要**: クリップの再生速度を区間ごとに可変させる (スローモーション / 早送りの混在)。

**自然言語例**: 「この部分だけスロー再生にして」 / 「最初を 2 倍速で」

**GUI 操作例**: クリップ右クリック → 「速度変更」→ 速度倍率スライダー、またはキーフレームで区間指定。

**VODAI 設計整合性**: Remotion の `playbackRate` を inputProps として渡すことで対応可能。LLM は `setPlaybackRate` patch を生成。嗜好メモリ `tempo.pace` への寄与あり。Backlog のため詳細設計は未確定。

**競合参考**: Premiere Pro / CapCut の速度調整

---

#### カテゴリ B: トランジション

---

**F-B-01 既存 5 種トランジション描画実装**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | **L** |
| Remotion 実現性 | R-Plg |
| 既存資産 | `@remotion/transitions` (登録済み), `TransitionType` 5 種 (型定義済み) |
| 関連層 | F |
| マイルストーン | M2/P1 |

**概要**: `types.ts` で定義済みの 5 種 (cross-dissolve / fade-black / fade-white / wipe-left / wipe-right) を `ClipSequence` 内で描画する。型はあるが描画が未接続の状態を解消する。

**自然言語例**: 「クロスディゾルブ 0.5 秒で繋いで」 / 「黒フェードで切り替え」 / 「全部の繋ぎ目をディゾルブに」

**GUI 操作例**: タイムライン上でクリップ境界をクリック → トランジション種類をドロップダウンから選択 → デュレーション入力。

**VODAI 設計整合性**: `@remotion/transitions` の `<TransitionSeries>` は**単一 Series 子要素を前提**とするため、現行の「マルチトラック × 1 クリップ = 1 `<Sequence>`」構造に直接はまらない。各トラックごとに `TransitionSeries` を内包させる設計、または `Composition` 再設計が必要。チャット「ディゾルブにして」で `clip.transition` を patch する codegen 軽量パスに乗る。嗜好メモリ `tempo.transition` キーへの寄与あり。

**競合参考**: 全競合の標準機能 (Premiere Pro / CapCut / DaVinci Resolve)

---

**F-B-02 追加トランジション集 (Slide / Push / Zoom / Iris)**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | R-Plg |
| 既存資産 | `@remotion/transitions` (F-B-01 の構造確立後) |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: `@remotion/transitions` がデフォルト提供する slide / fade / wipe / clock-wipe / iris 等を全網羅する。F-B-01 で確立した構造の上に種類を追加するだけ。

**自然言語例**: 「スライドで右から入れて」 / 「アイリスで閉じて」

**VODAI 設計整合性**: F-B-01 で確立した `TransitionSeries` 接続構造を前提に、`clip.transition.type` を patch するだけで種類が増える。嗜好メモリ `tempo.transition` への寄与あり。

**競合参考**: CapCut / VLLO のトランジション集

---

**F-B-03 トランジション デュレーション GUI 編集**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | タイムライン UI, `TimelineClip` |
| 関連層 | F |
| マイルストーン | M2/P0 |

**概要**: クリップ境界の中央にトランジションハンドルを表示し、両側にドラッグして長さを連続調整する。F-B-01 の描画実装に依存せず独立して実装可能。

**自然言語例**: 「トランジションをもう少し長く」 / 「全部 1 秒に揃えて」

**GUI 操作例**: クリップ境界中央のハンドルをマウスでドラッグして長さを連続調整。両側にスナップポイントを提供。

**VODAI 設計整合性**: UI のみで Remotion レンダ実装に依存しない (F-B-01 後でも先でも独立に実装可)。チャット「もう少し長く」で `clip.transition.duration` を patch。嗜好メモリへの寄与あり。

**競合参考**: DaVinci Resolve / Premiere Pro の境界ドラッグ

---

**F-B-04 トランジション プリセット集**

| 項目 | 値 |
|------|----|
| 優先度 | Could |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | 嗜好メモリ (`general.style`) |
| 関連層 | B, F |
| マイルストーン | Backlog |

**概要**: 「映画風」「Vlog 風」「広告風」など、複数トランジション + テキストアニメを束ねたプリセット集。

**自然言語例**: 「Vlog っぽい繋ぎ方にして」 / 「映画風のフェードで」

**VODAI 設計整合性**: 嗜好メモリの `general.style` キーに連動するプリセット集合。Go backend がプリセット定義を保持し、frontend は選択 UI のみ。嗜好メモリ寄与大。

**競合参考**: CapCut / VLLO のテーマプリセット

---

**F-B-05 映像フェードイン / フェードアウト (半実装回収)**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | S |
| Remotion 実現性 | R-Std |
| 既存資産 | `TimelineClip.fadeIn/fadeOut` (型定義済み, 描画未接続) |
| 関連層 | F |
| マイルストーン | M2/P0 |

**概要**: クリップ単位の映像不透明度フェード (opacity 0→1 / 1→0) を Remotion Player 描画に反映する。Codex CXR-03 対応で新設。タイムライン UI 上のフェード帯は描画されているが `ClipSequence` (Remotion Player 側) では描画されていない半実装状態を解消する。

**自然言語例**: 「冒頭 1 秒フェードイン」 / 「ラスト 2 秒で消えて」 / 「全部にフェードかけて」

**VODAI 設計整合性**: 既存型 `TimelineClip.fadeIn/fadeOut` が指す値を映像不透明度として明確化し、`<Sequence>` 内の opacity に `interpolate(frame, [0, fadeInFrames], [0, 1])` を追加するだけ。LLM コード生成不要、UI が秒数を更新すれば即反映。F-E-05 (音量フェード) とは別系統。嗜好メモリへの寄与なし。

**競合参考**: Premiere Pro / DaVinci Resolve / CapCut の標準フェード機能

---

#### カテゴリ C: クリップエフェクト / カラー / フィルタ

---

**F-C-01 既存型 ClipEffects の描画実装**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | S |
| Remotion 実現性 | R-Std |
| 既存資産 | `ClipEffects` 6 種 (brightness / contrast / saturation / hue / blur / opacity) 型定義済み |
| 関連層 | F |
| マイルストーン | M2/P0 |

**概要**: `types.ts` の `ClipEffects` 6 種 (brightness / contrast / saturation / hue / blur / opacity) を CSS `filter` プロパティで `clip-sequence.tsx` に描画する。型あり描画なしの最重要半実装回収。

**自然言語例**: 「明るく」 / 「彩度を上げて」 / 「全部少しぼかして」

**GUI 操作例**: クリップ選択 → 右パネル「エフェクト」タブ → スライダーで 6 項目を調整。

**VODAI 設計整合性**: 「型あり描画なし」半実装の最重要回収。`ClipSequence` に `style={{ filter: buildCSSFilter(clip.effects) }}` を追加するだけで完結。LLM コード生成と GUI 経路のパリティ問題を解消する。チャット「明るく」で `clip.effects.brightness` を `patchClipPropsBlock` で patch。SSR エクスポート時も CSS filter は Remotion が処理するため一致。嗜好メモリ `color.tone` への寄与あり。

**競合参考**: 全競合の標準機能

---

**F-C-02 LUT / カラーグレード プリセット**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | 嗜好メモリ (`color.palette` / `color.tone`) |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: フィルム調 / シネマ / Vlog 明るめ / モノクロ等のカラープリセット (CSS フィルタの合成ベース)。F-C-01 上に複数 filter を組み合わせて事前定義する。

**自然言語例**: 「シネマっぽい色味で」 / 「モノクロにして」 / 「Vlog 風で明るく」

**VODAI 設計整合性**: F-C-01 で確立した CSS filter 配線上に、プリセット定義を配列で追加するだけ。チャット「シネマっぽく」でプリセット名指定。嗜好メモリ `color.palette` / `color.tone` 寄与大。

**競合参考**: DaVinci Resolve Color Page (Cleanup) / CapCut Filter

---

**F-C-03 カラーホイール (3 way)**

| 項目 | 値 |
|------|----|
| 優先度 | **Won't** |
| 難易度 | L |
| Remotion 実現性 | 困難 |
| 既存資産 | なし |
| 関連層 | F |
| マイルストーン | Backlog |

**概要**: プロ向けの 3 way カラーグレーディング (シャドウ / ミッド / ハイライトを HSL で個別調整)。

**自然言語例**: なし (GUI 必須機能、Won't のため割愛)

**VODAI 設計整合性**: Remotion 標準では困難で WebGL シェーダー統合を伴う。非エンジニアの自然言語編集に馴染まず、嗜好メモリ寄与も小さい。チャット駆動 UX に乗らないため Won't。

**除外理由**: 個人非エンジニアユーザーには過剰。WebGL シェーダー統合が重く、CSS filter (F-C-01 / F-C-02) で代替可能な色調調整を先行させる。Production 後の再評価候補。

**競合参考**: DaVinci Resolve Color Page

---

**F-C-04 マスキング / クロップ**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | — |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: クリップの一部だけを表示するクロップ矩形 / 楕円マスク。SNS クリップの構図調整に使う。

**自然言語例**: 「左半分だけ表示」 / 「丸く切り抜いて」

**VODAI 設計整合性**: CSS `clip-path` で Remotion + SSR 両方で再現可能。チャット「丸く切り抜いて」で `clip.mask` を patch。嗜好メモリ寄与は小。

**競合参考**: CapCut Mask / Premiere Pro Crop

---

**F-C-05 クロマキー**

| 項目 | 値 |
|------|----|
| 優先度 | Could |
| 難易度 | L |
| Remotion 実現性 | WebGL |
| 既存資産 | — |
| 関連層 | F |
| マイルストーン | Backlog |

**概要**: 緑背景を透過させて別映像と合成する。

**自然言語例**: 「緑背景を抜いて」 / 「クロマキーで合成」

**VODAI 設計整合性**: WebGL シェーダー統合が必須で Remotion 標準を外れる。チャット駆動には可だが実装重く嗜好寄与なし。Backlog のため詳細設計は未確定。

**競合参考**: OBS / Premiere Pro Ultra Key

---

#### カテゴリ D: テキスト / 字幕 / キャプション

---

**F-D-01 自動字幕生成 (ASR から)**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | Worker `transcript.json` (Voxtral ASR 出力) |
| 関連層 | B, F |
| マイルストーン | M2/P1 |

**概要**: `transcript.json` を読み、発話区間ごとに `textOverlay` クリップを自動生成する。Descript の中核機能に相当する。

**自然言語例**: 「字幕を全部入れて」 / 「話している間だけテロップ出して」

**VODAI 設計整合性**: Go backend が `transcript.json` を読み TextOverlay 配列を JSON patch plan として返す。frontend は確認 UI と一括適用 + Undo に専念 (frontend = 描画/入力/UI 状態 + CRUD 原則)。嗜好メモリ `subtitle.*` 寄与大。

**競合参考**: Descript / CapCut Auto Captions / Captions

---

**F-D-02 カラオケ風単語ハイライト (Word-level highlight)**

| 項目 | 値 |
|------|----|
| 優先度 | Should (条件付き) |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | Worker `transcript.json` (word-level timestamp が前提 — §8.5 事前確認項目) |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: ASR の単語タイムスタンプを使って、現在発話中の単語だけ色やサイズを変える。SNS 動画の字幕エフェクトとして人気。

**自然言語例**: 「カラオケみたいに単語ごとに光らせて」 / 「話している単語を黄色く」

**VODAI 設計整合性**: Voxtral の出力スキーマに word-level timestamp が含まれることを前提とする (§8.5 参照)。確認できなければ文単位ハイライトに縮退。Remotion の `useCurrentFrame` + 単語配列で描画。嗜好メモリ `subtitle.style` 寄与あり。

**競合参考**: Captions / Opus Clip / VEED

---

**F-D-03 字幕スタイルプリセット拡充**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | S |
| Remotion 実現性 | R-Std |
| 既存資産 | `panel-presets.tsx` の `TextPreset` 配列 (現状 7 種) |
| 関連層 | F |
| マイルストーン | M2/P0 |

**概要**: 現状 7 種の `TextPreset` を 20+ 種に拡充。トレンド系 (TikTok 風 / Shorts 風 / Podcast 風) を追加する。

**自然言語例**: 「TikTok 風のテロップで」 / 「ポッドキャスト風の字幕に」

**VODAI 設計整合性**: 既存 `panel-presets.tsx` の `TextPreset` 配列を追加するだけで Remotion + LLM + GUI に同時反映。チャット「TikTok 風」でプリセット名指定。嗜好メモリ `subtitle.font_family` / `subtitle.color` 寄与大。

**競合参考**: CapCut / Captions のスタイル選択 UI

---

**F-D-04 字幕の一括スタイル変更**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | S |
| Remotion 実現性 | R-Std |
| 既存資産 | タイムライン state, `textOverlay` クリップ群 |
| 関連層 | F |
| マイルストーン | M2/P0 |

**概要**: プロジェクト内の全字幕クリップを一括でフォント / 色 / 位置変更する。字幕生成後の統一スタイル適用に使う。

**自然言語例**: 「全部の字幕を Noto Sans に」 / 「字幕を全部下に寄せて」

**VODAI 設計整合性**: 既存タイムライン state を一括 patch するだけ。Remotion 標準。嗜好メモリ `subtitle.font_family` / `subtitle.color` を一括書き換えする UX も同居可能。

**競合参考**: DaVinci Resolve Subtitle / Premiere Pro Captions Workspace

---

**F-D-05 字幕誤認識の修正 UI**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | Worker `transcript.json`, 文字起こしパネル (F-G-01) |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: 自動生成字幕を Descript ライクに文章単位で編集し、タイムラインの `textOverlay` クリップに反映する。

**自然言語例**: 「『えーと』を全部消して」 / 「『です』を『だよ』に直して」

**VODAI 設計整合性**: 文字起こしパネル (F-G-01) と連動。タイムラインの textOverlay クリップを inline 編集する UI。Remotion 描画は state 反映で即時。

**競合参考**: Descript の Edit by Text

---

#### カテゴリ E: 音声 / 音楽

---

**F-E-01 オーディオダッキング (BGM 自動下げ)**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | Worker `transcript.json` / `silence.json` |
| 関連層 | B, F |
| マイルストーン | M2/P1 |

**概要**: ASR / silence.json から話声区間を検出し、BGM 音量を自動で下げる (例 -12dB)。インタビュー・解説動画で BGM と声のバランスを自動調整する。

**自然言語例**: 「BGM 喋ってる時は下げて」 / 「ダッキングで」 / 「話してない時だけ BGM 大きく」

**GUI 操作例**: BGM クリップのオプション → 「オートダッキング」on/off → ダッキング量 (dB) / フェードタイム設定。

**VODAI 設計整合性**: Go backend が `transcript.json` / `silence.json` を読み volume envelope を patch plan で返却。frontend は確認 + 適用。Remotion の `<Audio>` の `volume` をフレーム関数で制御し SSR でも同一 inputProps で再現 (プレビュー = SSR 同一性方針)。嗜好メモリ `audio.bgm_volume` 寄与あり。

**競合参考**: Premiere Pro Auto Ducking / Adobe Audition Auto Ducking (Descript Studio Sound はノイズリダクション系のため F-E-03 参照)

---

**F-E-02 音量ノーマライズ (LUFS ターゲット)**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | M |
| Remotion 実現性 | FFmpeg |
| 既存資産 | Go Render Worker (`cmd/renderworker`) |
| 関連層 | B |
| マイルストーン | M2/P1 |

**概要**: クリップごとの音量を -14 LUFS (YouTube 推奨) 等に揃える。SNS 投稿前の音量標準化に使う。

**自然言語例**: 「音量を YouTube 用に揃えて」 / 「ラウドネス調整」

**GUI 操作例**: エクスポート設定 → 「音量ノーマライズ」on → ターゲット LUFS 選択 (-14/-16/-23)。

**VODAI 設計整合性**: Go の Render Worker (`cmd/renderworker`) で FFmpeg `loudnorm` を 2-pass 実行。frontend はターゲット LUFS 設定 UI のみ (RenderJob パラメータとして送信)。Remotion プレビューには反映されない (エクスポート時のみ) ことを UX で明示する。嗜好メモリ寄与なし。

**競合参考**: Adobe Audition Match Loudness / Premiere Pro LUFS Match

---

**F-E-03 ノイズリダクション**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | L |
| Remotion 実現性 | FFmpeg |
| 既存資産 | — |
| 関連層 | W |
| マイルストーン | M3 |

**概要**: 環境ノイズ / ハム / リバーブを除去する音声処理。Worker の Python で `arnndn` モデルを使用。

**自然言語例**: 「ノイズを消して」 / 「声をクリアに」 / 「エアコン音を消して」

**GUI 操作例**: クリップ選択 → 「ノイズリダクション」ボタン → 強度スライダー → プレビュー確認 → 適用。

**VODAI 設計整合性**: Python Worker が `arnndn` モデルで前処理し、結果音声を MinIO に置き換え保存 (層責務に合致)。Remotion はそのまま再生するだけ。嗜好メモリ寄与なし。

**競合参考**: Descript Studio Sound (ノイズ・リバーブ低減が本領) / Adobe Enhance Speech

---

**F-E-04 BGM 自動選定 (シーンの感情に合わせて)**

| 項目 | 値 |
|------|----|
| 優先度 | Could |
| 難易度 | L |
| Remotion 実現性 | R-Std |
| 既存資産 | Worker `emotion.json` / `shots.json`, 嗜好メモリ (`general.style`) |
| 関連層 | B, F |
| マイルストーン | Backlog |

**概要**: `emotion.json` の感情曲線に合わせて、ライブラリから適切な BGM を提案する。

**自然言語例**: 「合う BGM 提案して」 / 「明るい曲入れて」 / 「シーンに合わせて自動で BGM」

**VODAI 設計整合性**: Go backend が emotion 曲線とライブラリメタデータをマッチングし候補リストを返す。frontend は選択 UI のみ。嗜好メモリ `general.style` で個人化。BGM ライブラリとの連携が前提 (Backlog 時点では未確定)。

**競合参考**: Premiere Pro Essential Sound / Soundraw / Mubert

---

**F-E-05 音量エンベロープ (ボリュームのフェード / キーフレーム)**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | — |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: クリップ内で時間軸に沿った音量変化 (任意キーフレーム)。F-B-05 (映像フェード) とは独立した音声側エンベロープ。

**自然言語例**: 「BGM を最後 3 秒でフェードアウト」 / 「冒頭は小さく入って」

**GUI 操作例**: タイムライン上の音声クリップに音量ラインを表示 → ラインをドラッグしてキーフレーム追加。

**VODAI 設計整合性**: Remotion の `<Audio volume={(f)=>...}>` で SSR・プレビュー一致。inputProps として envelope を持つ。チャット「最後 3 秒でフェードアウト」で envelope を patch。嗜好メモリ寄与は小。

**競合参考**: DaVinci Fairlight / Audacity エンベロープ

---

#### カテゴリ F: AI 自動編集

---

**F-F-01 無音圧縮 (silence trim)**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | Worker `silence.json` |
| 関連層 | B, F |
| マイルストーン | M2/P1 |

**概要**: `silence.json` から無音区間を検出し、自動で詰める / カットする。動画のテンポ改善に使う。

**自然言語例**: 「無音を全部詰めて」 / 「沈黙カット」 / 「無音 1 秒以上を削除」

**GUI 操作例**: 「無音圧縮」ボタン → 無音区間一覧 (最小長フィルタ付き) → 確認 → 一括適用。

**VODAI 設計整合性**: 決定的処理のため LLM は通さない。Go backend が `silence.json` を読み「削除すべきクリップ範囲」を patch plan として JSON で返す。frontend は確認ダイアログ + 一括適用 + Undo に専念。解析自体は worker / 状態遷移は backend / UI は frontend という三層責務を厳守。嗜好メモリ `tempo.silence_threshold` 寄与あり。

**競合参考**: Descript / Opus Clip / CapCut

---

**F-F-02 ジャンプカット除去 / フィラーワード削除**

| 項目 | 値 |
|------|----|
| 優先度 | **Must (条件付き)** |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | Worker `transcript.json` (Voxtral transcript にフィラー語が保持される前提 — §8.5 事前確認項目) |
| 関連層 | B, F |
| マイルストーン | M2/P1 |

**概要**: ASR から「えーと」「あの」「うーん」等を検出して削除する。

**自然言語例**: 「えーとを全部消して」 / 「フィラーワード削除」 / 「『あの』を消して」

**GUI 操作例**: 「フィラー削除」ボタン → 検出されたフィラー語一覧 (時刻+テキスト) → チェックボックスで選択 → 一括適用。

**VODAI 設計整合性**: 決定的処理のため LLM 不使用。Go backend が `transcript.json` を読み、フィラー語に該当する単語タイムスタンプから削除区間 patch plan を生成。frontend は確認 + 一括適用。条件付き Must: Voxtral transcript がフィラー語を保持しているか §8.5 で事前確認。保持していなければ Should へダウングレード。嗜好メモリ `tempo.filler_removal` 寄与あり。

**競合参考**: Descript Filler Word Removal

---

**F-F-03 ハイライト自動切り出し (盛り上がりベース)**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | Worker `highlights.json` / `emotion.json` |
| 関連層 | B, F |
| マイルストーン | M2/P1 |

**概要**: `highlights.json` から盛り上がり区間を選び、ショート動画 (30 / 60 秒) 候補を生成する。

**自然言語例**: 「ハイライトだけで 30 秒にして」 / 「盛り上がる部分だけ抜き出して」

**GUI 操作例**: 「ハイライト候補」パネル → スコア順クリップリスト → 各候補プレビュー → 「採用」ボタンで新規プロジェクト作成。

**VODAI 設計整合性**: Go backend が決定的アルゴリズムで候補生成、frontend は確認 + CRUD 適用。嗜好メモリ `tempo.pace` / `general.style` で個人化候補ランキングが Phase 9 で可能。

**競合参考**: Opus Clip / Vidyo.ai / Pictory

---

**F-F-04 自動シーン分割 (シーンチェンジで自動カット)**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | S |
| Remotion 実現性 | R-Std |
| 既存資産 | Worker `shots.json` |
| 関連層 | B, F |
| マイルストーン | M2/P0 |

**概要**: `shots.json` のシーンチェンジで自動的にクリップを分割する。長尺素材の構造把握と後続の自動編集の基盤となる。

**自然言語例**: 「シーンごとに分割」 / 「カット点を自動検出」

**GUI 操作例**: 「シーン分割」ボタン → 検出境界のプレビュー (タイムライン上の点線) → 「分割を適用」ボタン。

**VODAI 設計整合性**: 既存 `splitClip` ハンドラを backend が指示するシーン境界で連続実行。LLM 不使用、決定的処理。Go backend が `shots.json` を読み split timestamps を patch plan で返却、frontend は確認 + 一括 `splitClip` 適用。嗜好メモリ寄与は小。

**競合参考**: DaVinci Resolve Scene Cut Detection / Premiere Pro Scene Edit Detection

---

**F-F-05 ワンクリック自動編集 (素材投入 → ドラフト生成)**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | L |
| Remotion 実現性 | R-Std |
| 既存資産 | Worker 全出力 (ASR / Silence / Scene / Emo / Pref), F-F-01〜04 / F-D-01 / F-E-01 |
| 関連層 | B, F |
| マイルストーン | M3 |

**概要**: 動画 1 本を投入するだけで「無音圧縮 + シーン分割 + 字幕 + BGM + ダッキング」を一括適用する。

**自然言語例**: 「いい感じに編集して」 / 「ドラフト作って」 / 「全部おまかせ」

**VODAI 設計整合性**: F-F-01〜04 + F-D-01 + F-E-01 を Go backend で連結実行し、最終 patch plan を frontend に返す。VODAI のビジョン (素材投入 → 自動ドラフト → 微調整) の核心。嗜好メモリ寄与最大 (F-L-04 と連動)。

**競合参考**: Opus Clip / Veed Magic / Descript Quick Edit

---

#### カテゴリ G: ASR / 感情 / シーン解析を活かした機能

---

**F-G-01 文字起こしパネル (ASR ファイル UI 接続)**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | Worker `transcript.json` (Voxtral 出力) |
| 関連層 | F |
| マイルストーン | M2/P0 |

**概要**: `transcript.json` を読み、エディタ右パネルにタイムコード付きで表示する。クリックで再生位置ジャンプ。後続の F-D-01 / F-D-05 / F-F-02 への入り口となる中核機能。

**自然言語例**: 「文字起こし見せて」 / 「『〇〇』って言った部分にジャンプ」

**GUI 操作例**: エディタ右パネル「文字起こし」タブ → テキスト一覧 (時刻付き) → クリックでジャンプ → テキスト検索で絞り込み。

**VODAI 設計整合性**: UI のみで状態遷移なし。frontend = 描画 / 入力 / UI 状態 + CRUD 原則に完全合致。既存 `analyze-api.ts` を拡張して transcript を取得して表示するのみ。

**競合参考**: Descript / Premiere Pro Text-Based Editing

---

**F-G-02 感情ヒートマップ (タイムライン上に感情曲線表示)**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | Worker `emotion.json` (AVD) |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: `emotion.json` (AVD) の Arousal / Valence を色付き帯でタイムライン上に重ね描画する。感情が高い区間 (ハイライト候補) を一目で把握できる。

**自然言語例**: 「感情曲線を見せて」 / 「楽しそうな部分を教えて」

**GUI 操作例**: タイムライン下部に感情ヒートマップレーンを表示 (色: 高感情 = オレンジ/赤, 低感情 = 青)。クリックでジャンプ。

**VODAI 設計整合性**: UI のみ。既存のハイライト可視化レーンを拡張する形で実装可能。frontend 層責務に合致。F-F-03 ハイライト切り出しの UI 基盤。

**競合参考**: Descript AI Clips / Highlights (感情・ハイライト自動検出機能) / Submagic の感情ベース字幕

---

**F-G-03 シーン Storyboard (サムネイル一覧)**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | M |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | Worker `shots.json`, `_initialStoryboard` FIXME |
| 関連層 | F |
| マイルストーン | M2/P0 |

**概要**: `shots.json` のシーン毎にサムネイルを並べ、ドラッグで並び替え可能なストーリーボード UI。`_initialStoryboard` の FIXME を解消する。

**自然言語例**: 「ストーリーボード出して」 / 「シーン一覧」 / 「シーン並び替えたい」

**GUI 操作例**: シーンサムネイルを横並びで表示 → ドラッグ&ドロップで並び替え → タイムラインに即時反映。

**VODAI 設計整合性**: 既存の `use-timeline-state.ts` で `_initialStoryboard` として放置されている FIXME を解消。Scene 並び替え結果をタイムラインに反映。frontend のみで完結。

**競合参考**: Premiere Pro Scene Edit Detection (直接競合: シーン検出 → クリップ分割 UI) / iMovie Storyboards (概念参照: テンプレート/ショットリスト機能。VODAI の自動シーン一覧とは用途が異なる)

---

**F-G-04 話者ごと色分け表示 (Speaker パネル)**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | Worker `pattern.json` (話者推定) |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: `pattern.json` の話者推定を使って、文字起こしを話者ごとに色分けする。F-G-01 文字起こしパネルの拡張。

**自然言語例**: 「話者ごとに色分け」 / 「A さんの話だけ抽出」

**VODAI 設計整合性**: F-G-01 文字起こしパネルの拡張。frontend のみで完結。

**競合参考**: Descript Speaker Detection / Otter.ai

---

**F-G-05 イベントリスト (話者変化 / 沈黙ジャンプ / 感情ピーク)**

| 項目 | 値 |
|------|----|
| 優先度 | Should (条件付き) |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | Worker `events.json` / `silence.json` (events.json の中身は未確認 — §8.5 事前確認項目) |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: `events.json` と `silence.json` を統合してイベントリストを表示し、クリックでジャンプする。

**自然言語例**: 「話者変化リスト」 / 「沈黙ジャンプして」 / 「次のイベントへ」

**VODAI 設計整合性**: F-G-01 ASR パネルと同居する補助 UI。frontend のみ。events.json が「笑い」「拍手」を含むかは未確認 (§8.5 参照)、話者変化のみであれば「話者変化リスト」に名称変更。

**競合参考**: Descript Highlight Events / Auphonic Auto Marker

---

#### カテゴリ H: プレビュー / プロキシ / レンダリング高速化

---

**F-H-01 プロキシ生成 (低解像度プレビュー)**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | FFmpeg+R-Std |
| 既存資産 | — |
| 関連層 | W, B |
| マイルストーン | M3 |

**概要**: 4K 素材から 720p プロキシを自動生成する。`OffthreadVideo` の src をプロキシに切り替えてプレビューを軽量化する。

**自然言語例**: 「プレビュー軽くして」 / 「プロキシで再生」

**GUI 操作例**: プロジェクト設定 → 「プロキシ生成」ボタン → 処理中インジケータ → 完了後自動適用。

**VODAI 設計整合性**: Python Worker が FFmpeg でプロキシ生成 → MinIO 保存。Go backend が proxy URL を返却。frontend は `OffthreadVideo` の src を「プレビュー時はプロキシ / レンダ時はオリジナル」で切り分け。嗜好メモリ寄与なし。

**競合参考**: DaVinci Resolve Optimized Media / Premiere Pro Proxies

---

**F-H-02 部分レンダ プリレンダ (重い領域の事前書き出し)**

| 項目 | 値 |
|------|----|
| 優先度 | Could |
| 難易度 | L |
| Remotion 実現性 | R-Std |
| 既存資産 | — |
| 関連層 | B |
| マイルストーン | Backlog |

**概要**: エフェクト多重で重い区間を事前にレンダリングしキャッシュする。

**自然言語例**: 「ここをプリレンダ」

**GUI 操作例**: 重い区間を選択 → 右クリック「プリレンダ」→ バックグラウンド処理 → 完了後にキャッシュから再生。

**VODAI 設計整合性**: Go Render Worker の拡張で `selectFrame` 系を区間レンダに転用。frontend は通知のみ。嗜好メモリ寄与なし。Backlog のため詳細設計は未確定。

**競合参考**: Premiere Pro Render In to Out / DaVinci Resolve Render Cache

---

**F-H-03 サムネイルストリップ (タイムライン上のフィルムストリップ)**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | `shared/components/thumbnail.tsx` |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: クリップ上に複数サムネイル (フィルムストリップ風) を並べ、クリップの内容を一目で把握可能にする。

**自然言語例**: 「サムネイル増やして」 / 「クリップの中身見せて」

**GUI 操作例**: クリップを横方向に拡大した際、自動的に複数サムネイルを並べる。ズームレベルに応じて密度が変化。

**VODAI 設計整合性**: frontend のみで完結する UI 拡張。`shared/components/thumbnail.tsx` を拡張し、クリップ長に応じて 2〜10 個のサムネイルを動的生成。嗜好メモリ寄与なし。

**競合参考**: Final Cut Pro / Premiere Pro の標準フィルムストリップ表示

---

#### カテゴリ I: エクスポート / 共有 / SNS フォーマット

---

**F-I-01 エクスポート UI 整備 (frontend 側の未配線解決)**

| 項目 | 値 |
|------|----|
| 優先度 | **Must** |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | `export-dialog.tsx` / `export-store.ts` / `use-export-actions` / `use-export-polling` (3_impl.md で実装済み確認) |
| 関連層 | F |
| マイルストーン | M2/P0 |

**概要**: エクスポートパネルを介して `/api/v1/render` 起動 → 状態 SSE 受信 → ダウンロードリンク表示の一連 UI を提供する。`3_impl.md` の調査により `frontend/src/features/editor/domains/export/` に `export-dialog.tsx` 等が実装済みであることを確認した。backend のレンダ機能 (Phase 6 完了) は完成済み。

**自然言語例**: 「書き出して」 / 「mp4 でダウンロード」

**GUI 操作例**: ヘッダー右「書き出す」ボタン → 解像度・コーデック・フォーマット選択 → 開始 → 進捗バー → 完了で MinIO ダウンロード URL 表示。

**VODAI 設計整合性**: backend (Phase 6) のレンダワーカーと render_jobs ステートマシンは完成済み (Codex CXR-10: 「Phase 6 ✅ 完了」は backend を指し、frontend パネルは別件)。frontend は既存 `chat-api.ts` の SSE 受信パターンを流用してジョブ状態を表示するだけ。H.265 コーデックは既実装済みのため、P0 作業は 4K (2160p) プリセットの UI 追加のみ。嗜好メモリ寄与なし。

**競合参考**: 全競合の標準 UX (CapCut / Descript / Premiere Pro Export Settings)

---

**F-I-02 SNS リフレーム (9:16 / 1:1)**

| 項目 | 値 |
|------|----|
| 優先度 | Must |
| 難易度 | M |
| Remotion 実現性 | R-Std (マルチ要素同期変更) |
| 既存資産 | なし |
| 関連層 | B, F |
| マイルストーン | M2/P1 |

**概要**: 16:9 素材から 9:16 (TikTok/Shorts) / 1:1 (Instagram) へのフォーマット変換 + 手動クロップ補助。被写体追従は対象外 (M3 以降)。難易度 M の主因は 6 コンポーネントの同時変更が必要な点 (CXR-06 対応)。

**自然言語例**: 「縦動画にして」 / 「TikTok 用にして」 / 「Shorts 用 9:16 で書き出して」

**GUI 操作例**: ヘッダー「アスペクト比」セレクター → (a) Composition サイズ変更 → (b) Player 表示更新 → (c) クロップガイド表示 → (d) 手動クロップ矩形ドラッグ → (e) 確認 → 保存。

**VODAI 設計整合性**: 6 コンポーネントの同時変更が必要:
- (a) `Composition` の `width` / `height` 切替 (inputProps 化)
- (b) 既存 `CANVAS_W=1920` / `CANVAS_H=1080` ハードコードの排除
- (c) `<Player>` 親コンテナのサイズ計算式変更
- (d) RenderJob の `config.width` / `config.height` 設定
- (e) クリップごとの座標系 (scale / position) 再計算 + クロップ矩形 props
- (f) テキストオーバーレイの `position_y` を % ベースに統一

LLM は「縦動画にして」を `setAspectRatio("9:16")` + クロップ候補生成に変換。嗜好メモリに `layout.aspect_ratio` として蓄積可能。

**競合参考**: CapCut (Resize), VEED (Resize), Clipchamp (Aspect Ratio)

---

**F-I-03 マルチプリセット書き出し**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | F-I-01, F-I-02 |
| 関連層 | B |
| マイルストーン | M3 |

**概要**: 1 編集から YouTube (1080p/16:9) + Shorts (9:16) + Instagram (1:1) を一括書き出しする。F-I-02 で確立した解像度可変プロジェクトが前提。

**自然言語例**: 「全部のサイズで書き出して」 / 「YouTube と Shorts 両方」

**GUI 操作例**: エクスポートダイアログ → 「マルチ書き出し」タブ → 出力形式にチェック → 一括開始 → 進捗を複数バーで表示。

**VODAI 設計整合性**: Go の RenderJob を複数同時 enqueue (各アスペクト比・解像度ごと)。frontend は組み合わせ選択 UI のみ。F-I-02 の inputProps 可変化が前提。嗜好メモリ寄与なし。

**競合参考**: Opus Clip (マルチフォーマット出力), VEED (Multi-Export), Submagic

---

**F-I-04 GIF / WebM 書き出し**

| 項目 | 値 |
|------|----|
| 優先度 | Could |
| 難易度 | S |
| Remotion 実現性 | R-Std |
| 既存資産 | RenderJob (Go) |
| 関連層 | B |
| マイルストーン | Backlog |

**概要**: GIF (Twitter/Discord 用) や WebM (透過対応) で書き出す。Remotion `renderMedia` の codec オプション切替で対応可能。

**自然言語例**: 「GIF で書き出して」 / 「Discord に貼りたいから WebM で」

**GUI 操作例**: エクスポート設定 → フォーマット選択 → GIF / WebM オプション。

**VODAI 設計整合性**: Go の RenderJob に `codec: "gif" | "webm"` フィールドを追加し、Remotion `renderMedia` のオプションに渡すだけ。frontend の UI 変更は最小限。

**競合参考**: Ezgif, VEED, Clipchamp

---

#### カテゴリ J: コラボ / バージョン管理 / レビュー

> 個人開発・1 ユーザー想定のため、本カテゴリは基本 Won't。最低限のローカル版バージョン管理のみ Could。

---

**F-J-01 プロジェクト スナップショット / リストア**

| 項目 | 値 |
|------|----|
| 優先度 | Could |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | — |
| 関連層 | B, F |
| マイルストーン | Backlog |

**概要**: 任意時点のタイムライン状態を「スナップショット」として保存し、後から復元可能にする。チャットの「スナップショット復元ボタン」を発展させた機能。

**自然言語例**: 「ここをセーブして」 / 「30 分前に戻して」

**GUI 操作例**: メニュー → 「スナップショットを作成」→ スナップショット一覧から選択 → 「この状態に戻す」ボタン。

**VODAI 設計整合性**: Go backend が CodeArtifact をバージョン管理し、frontend は復元 UI のみ。チャット履歴のスナップショット復元ボタンと統合。嗜好メモリ寄与なし。

**競合参考**: DaVinci Resolve プロジェクトバージョン / Premiere Pro Auto Save

---

**F-J-02 共有リンク (閲覧専用プレビュー)**

| 項目 | 値 |
|------|----|
| 優先度 | **Won't** |
| 難易度 | L |
| Remotion 実現性 | R-Std |
| 既存資産 | なし |
| 関連層 | F, B |
| マイルストーン | Backlog |

**概要**: 編集中プロジェクトを Read-only リンクで共有し、コメント可能にする。

**自然言語例**: なし

**VODAI 設計整合性**: 認証・共有リンクを伴うため `0_brief.md` の個人開発スコープ外。Production リリース後の検討課題。

**除外理由**: 認証・ユーザー管理を伴うマルチユーザー機能は現フェーズのスコープ外 (個人開発前提に反する)。Production 以降で再検討。

**競合参考**: Frame.io / Vimeo Review

---

**F-J-03 リアルタイムコラボ (同時編集)**

| 項目 | 値 |
|------|----|
| 優先度 | **Won't** |
| 難易度 | L |
| Remotion 実現性 | R-Std |
| 既存資産 | なし |
| 関連層 | F, B |
| マイルストーン | Backlog |

**概要**: Yjs / CRDT で複数人同時編集を可能にする。

**自然言語例**: なし

**VODAI 設計整合性**: 個人開発・1 ユーザー前提に根本的に反する。タイムライン state の CRDT 化は現行アーキテクチャの全面再設計を要する。

**除外理由**: 個人開発・1 ユーザーの前提に根本的に反する。CRDT による state 管理の全面再設計が必要。Production リリース後に再検討。

**競合参考**: Canva / Figma / Frame.io

---

#### カテゴリ K: LLM 自然言語編集 UX

---

**F-K-01 LLM 提案 Before/After 表示**

| 項目 | 値 |
|------|----|
| 優先度 | Must |
| 難易度 | M |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | チャット UI, CodeArtifact |
| 関連層 | F |
| マイルストーン | M2/P1 |

**概要**: LLM が変更した内容を Before/After サムネイルまたは差分ハイライトで明示する。LLM 提案と GUI 操作のパリティ問題 (§8.2) の緩和策として、変更内容の透明性を確保する。

**自然言語例**: 「変更点を見せて」 / 「何が変わった?」

**GUI 操作例**: チャットパネルの LLM 応答欄に Before/After 比較スライダー → 詳細をクリックで差分ハイライト展開 → 「適用」または「取り消し」ボタン。

**VODAI 設計整合性**: CodeArtifact の前後スナップショット diff を frontend で可視化。タイムライン状態の差分を「追加されたクリップ数 / 削除されたクリップ数 / 変更されたパラメータ数」として要約表示。採用/却下イベントを Go に送信して嗜好メモリに間接反映。嗜好メモリ寄与は間接的 (採用/却下の根拠が明確になるため)。

**競合参考**: Cursor (diff 表示), GitHub Copilot Chat (変更サマリー)

---

**F-K-02 「やり直して」暗黙却下学習**

| 項目 | 値 |
|------|----|
| 優先度 | Must |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | `preference_profiles` テーブル, チャット UI |
| 関連層 | B, F |
| マイルストーン | M2/P1 |

**概要**: チャットで「やり直して」「これ違う」と言うと自動 Undo + LLM 再呼び出しを行う。嗜好メモリの weight 更新・削除・監査は Go backend で実施 (CXR-07 対応)。

**自然言語例**: 「やり直し」 / 「これ違う」 / 「もっと派手に」

**GUI 操作例**: チャット入力 → 「やり直して」発話検出 → 自動 Undo → 「この部分が気に入らなかった理由を教えてください (任意)」プロンプト → 再 LLM 呼び出し。

**VODAI 設計整合性**: frontend はチャットの否定発話パターン (`/やり直し|違う|元に戻して.../`) を検出 → `reject_event { type: "explicit" }` を Go API に POST → Go が `preference_profiles` の weight を更新 (明示的「やり直し」→ weight -= 0.5 / 適用後 10 秒以内の Undo →  weight -= 0.3)。preference-design.md §5.1 準拠。frontend には嗜好計算ロジックを置かない。

**競合参考**: Cursor (Retry), Captions (再生成), GitHub Copilot (reject フィードバック)

---

**F-K-03 機能候補サジェスト**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | `preference_profiles`, チャット UI |
| 関連層 | F |
| マイルストーン | M3 |

**概要**: チャット欄に部分入力すると「無音圧縮」「字幕生成」等の機能候補をサジェストする。嗜好メモリで上位候補をパーソナライズ。

**自然言語例**: 「字…」と打つと「字幕を生成」がサジェスト / 「無…」で「無音圧縮」

**GUI 操作例**: チャット入力欄への部分入力 → ドロップダウンで候補表示 → クリックで確定送信。

**VODAI 設計整合性**: Go から機能候補定義 JSON を取得し、frontend でローカル絞り込み検索。`preference_profiles` の有効重み上位機能を候補の先頭に表示。LLM 呼び出しは候補確定後のみ。

**競合参考**: Notion AI, Linear AI

---

**F-K-04 操作プレビュー (実行前ドライラン)**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | M |
| Remotion 実現性 | R-Std |
| 既存資産 | Go patch plan 生成 (F-F-01〜04 の確認 UI と共通化可能) |
| 関連層 | B, F |
| マイルストーン | M3 |

**概要**: LLM が指示を解釈した時点で「何をどう変えるか」を実行前にプレビューする。例:「以下のクリップを 3 件削除します。よろしいですか?」

**自然言語例**: 「変更前に教えて」 / 「先に確認させて」

**GUI 操作例**: チャット入力 → 「確認してから実行」モード → 変更内容プレビュー (変更数・概要) → 「実行する」または「キャンセル」ボタン。

**VODAI 設計整合性**: Go が意図理解 → patch plan 生成 → 確認待ち、frontend は確認 UI。F-F-01〜04 の事前承認 UI と統合。チャット駆動 UX の信頼性を高める。嗜好メモリへの間接寄与あり (採用/却下が明確化)。

**競合参考**: Cursor の preview diff / GitHub Copilot Workspace

---

#### カテゴリ L: 編集嗜好メモリ連動機能

> Phase 9 着手後に有効化される機能群。`docs/design/preference-design.md` の `key` 体系に沿う。

---

**F-L-01 嗜好に基づくプリセット並び順最適化**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | 嗜好メモリ (`subtitle.*`) |
| 関連層 | B, F |
| マイルストーン | M3 |

**概要**: テキストプリセット 7 種 (または F-D-03 拡充後 20+ 種) を、嗜好メモリの上位カテゴリ順に並び替える。

**自然言語例**: 「私の好みでソート」 / 「使う順に並べ替え」

**GUI 操作例**: プリセット一覧を開いたとき、自動的に嗜好スコア順で表示されている。並び替えを手動で変更することも可能。

**VODAI 設計整合性**: Go backend が `preference_profiles` から effective_weight 計算済みの順序を返す。frontend は受け取って描画するだけ (frontend に嗜好ロジックを置かない)。`preference-design.md` §6 の注入順序ロジックを表示順にも転用。

**競合参考**: YouTube おすすめ / Spotify レコメンド (UX 観点)

---

**F-L-02 「これ忘れて」「もうやらないで」**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | 嗜好メモリ (`preference-design.md` §7.1) |
| 関連層 | B, F |
| マイルストーン | M3 |

**概要**: チャットの否定指示で嗜好メモリの該当エントリを `is_deleted = true` にする (`preference-design.md` §7.1)。誤学習の修正経路として重要。

**自然言語例**: 「フォントの好み忘れて」 / 「もう Noto Sans 使わないで」

**GUI 操作例**: チャット入力 → 否定意図の検出 → 確認ダイアログ「フォント嗜好を削除しますか?」→ 確認 → 嗜好エントリを論理削除。

**VODAI 設計整合性**: Go の chat_understanding LLM が削除意図を検出 → `preference_profiles` UPDATE (`is_deleted = true`)。frontend は確認 UI のみ (Codex CXR-07: 嗜好ロジックを frontend に置かない)。

**競合参考**: OpenAI Memory の Forget

---

**F-L-03 嗜好インジケータ (適用中の嗜好をリアルタイム表示)**

| 項目 | 値 |
|------|----|
| 優先度 | Could |
| 難易度 | S |
| Remotion 実現性 | R-Std(UI) |
| 既存資産 | 嗜好メモリ (effective_weight 上位リスト) |
| 関連層 | F |
| マイルストーン | Backlog |

**概要**: エディタ右上に「AI が 12 個の嗜好を考慮中」と表示し、クリックで詳細展開できる。

**自然言語例**: 「今どんな嗜好で動いてる?」

**GUI 操作例**: ステータスバー的に常時表示。クリックで嗜好一覧ポップオーバーを開き、その場で個別の有効/無効を切替可能。

**VODAI 設計整合性**: `preference-design.md` §7.2「将来」セクションに該当。Go から effective_weight 上位リストを取得して表示。frontend のみで実現可能。

**競合参考**: GitHub Copilot Status / ChatGPT Memory

---

**F-L-04 嗜好から自動ドラフト生成 (テンポ / 配色を反映)**

| 項目 | 値 |
|------|----|
| 優先度 | Should |
| 難易度 | L |
| Remotion 実現性 | R-Std |
| 既存資産 | 嗜好メモリ + Worker 全出力 (ASR / Scene / Emo) |
| 関連層 | B, F |
| マイルストーン | M3 |

**概要**: `tempo.pace` / `color.tone` / `subtitle.*` を反映して初回ドラフトを生成する。F-F-05 ワンクリック自動編集と組み合わせ、個人化された自動ドラフトを実現する。

**自然言語例**: 「私の好みで自動編集」 / 「いつものスタイルで」

**GUI 操作例**: 新規プロジェクト開始 → 「嗜好を反映してドラフト作成」ボタン → 嗜好に基づく自動編集プレビュー → 確認・調整。

**VODAI 設計整合性**: VODAI のビジョン (使うほど自分専用編集者) の到達点機能。F-F-05 を嗜好で個人化。Go 側でロジック完結 (frontend に嗜好計算なし)。嗜好メモリの全体的な活用が前提で、Phase 9 (嗜好メモリ実装) 完了後に本機能が真の価値を発揮する。

**競合参考**: Runway Gen-3 / Pictory / Filmora AI Copilot

---

## 5. ギャップ分析

### 5.1 純粋ギャップ (VODAI に「無い」機能)

競合と比較して VODAI に存在しない機能カテゴリを整理する。

| カテゴリ | 代表機能 | 影響度 |
|----------|---------|--------|
| オーディオ処理全般 | ダッキング / LUFS ノーマライズ / ノイズリダクション | 高 (競合標準) |
| AI 自動編集 | 無音圧縮 / フィラー削除 / シーン分割 / ハイライト切り出し | 高 (VODAI 強み未活用) |
| 字幕 / キャプション | 自動字幕生成 / 多言語字幕 / アニメーション字幕 | 高 (SNS 向け必須) |
| SNS フォーマット | 9:16 リフレーム / マルチ書き出し | 高 (投稿フロー完結不能) |
| LLM UX | Before/After 表示 / やり直し学習 / サジェスト | 高 (VODAI 核心) |
| トランジション / エフェクト | CSS filter 配線 / フェード / トランジション 5 種 | 中 (型はあり) |
| タイムライン操作性 | トラック ロック/ミュート / トランジション GUI / マーカー | 中 (基本編集体験) |
| パフォーマンス | プロキシ / バックグラウンドレンダー | 低 (M3 以降) |

### 5.2 半実装ギャップ (型あり・描画なし) — 最優先回収対象

「型はあるが描画に接続されていない」資産は、LLM が prop を生成しても GUI で効かないため「LLM 出力と GUI 操作の動作不一致」バグを生む。M2/P0 で最優先回収する。

| 資産 | 型定義場所 | 対応機能 |
|------|-----------|---------|
| `TimelineClip.effects` (CSS filter) | `frontend/src/features/editor/domains/timeline/types.ts` | F-C-01 |
| `TimelineClip.fadeIn/fadeOut` | 同上 | F-B-05 |
| `TransitionType` (5 種) | 同上 | F-B-01 |

### 5.3 Worker 出力未活用ギャップ

Worker の ML パイプライン (8 フェーズ) がすでに豊富な解析 JSON を出力しているが、フロントエンドに接続されていない資産が多数ある。

| Worker 出力 | 活用機能 | マイルストーン |
|------------|---------|--------------|
| `transcript.json` (Voxtral ASR) | F-G-01 / F-D-01 / F-F-02 | M2/P0〜P1 |
| `emotion.json` (wav2vec2) | F-G-02 / F-G-05 / F-L-04 | M3 |
| `shots.json` | F-F-04 / F-G-03 / F-I-02 | M2/P0 |
| `silence.json` | F-F-01 / F-E-01 / F-G-05 | M2/P1 |
| `highlights.json` | F-F-03 | M3 |
| `speaker_patterns.json` | F-G-04 | M3 |

### 5.4 F-I-01 の実装状況 (2_plan.md との差異)

`3_impl.md` の調査により `frontend/src/features/editor/domains/export/` に `export-dialog.tsx`・`export-store.ts`・`use-export-actions`・`use-export-polling` が実装済みであることを確認した。`2_plan.md` での「フロントエンドパネル状況不明」という記述は誤りであった。H.265 コーデックは `export-dialog.tsx:37` で既実装済みのため、P0 作業は 4K (2160p) プリセットの UI 追加のみとなる。

---

## 6. ロードマップ

### 6.1 マイルストーン対応表 (AC-8)

本計画の M1/M2/M3 と既存実装フェーズの対応を明示する。

| 札 | 既存 Phase | 状態 | 期間目安 | 説明 |
|----|-----------|------|---------|------|
| **M1** | Phase 4 + 6 | 完了 | — | MVP β (素材アップロード + プレビュー + エクスポート) |
| **M2/P0** | Phase 7 + 8 前半 | 進行中 | 1〜1.5 ヶ月 | 半実装回収 + UI のみ Must 10 件 |
| **M2/P1** | Phase 7 + 8 後半 | 未着手 | 1.5〜3 ヶ月 | 新規 backend 連携 + 構造変更 Must 10 件 |
| **M3** | Phase 9 | 未着手 | 3〜6 ヶ月 | 嗜好メモリ連携 + Should 21 件 |
| **Backlog** | Phase 10+ | 未着手 | 6 ヶ月超 | Could 9 件 + Won't 3 件 |

全 53 機能がいずれかのマイルストーンに対応し、未対応の機能はゼロ。

### 6.2 M2/P0 詳細 (1〜1.5 ヶ月 / 10 件)

P0 選定基準: 「半実装回収 (型あり描画なし)」「UI のみ (フラグ追加・定数追加)」「Worker 出力を読むだけ」のいずれか。

| 着手順目安 | 機能 ID | 機能名 | 選定根拠 | 担当層 |
|-----------|---------|--------|---------|--------|
| 1 | F-C-01 | 既存型 ClipEffects 描画実装 | 型あり描画なし → CSS filter 配線のみ | F |
| 2 | F-B-05 | 映像フェードイン/フェードアウト | 型あり描画なし → opacity interpolate 配線のみ | F |
| 3 | F-I-01 | エクスポート UI 整備 | 既実装確認済 (H.265 実装済み) → 4K (2160p) プリセット追加のみ | F |
| 4 | F-D-03 | 字幕スタイルプリセット拡充 | 既存スタイル型にプリセット定数を追加するだけ | F |
| 5 | F-D-04 | 字幕の一括スタイル変更 | 既存字幕 CRUD の bulk 版、Go patch plan は軽量 | B, F |
| 6 | F-G-01 | 文字起こしパネル | transcript.json を読んで表示するだけ | F |
| 7 | F-F-04 | 自動シーン分割 | shots.json → Go patch plan → frontend 確認 UI | B, F |
| 8 | F-G-03 | シーン Storyboard | shots.json → サムネイル一覧 UI | F |
| 9 | F-A-02 | トラック単位ロック/ソロ/ミュート | track フラグ追加 + UI トグル | F |
| 10 | F-B-03 | トランジション デュレーション GUI 編集 | TransitionType.duration フィールド追加 + スライダー UI | F |

### 6.3 M2/P1 詳細 (1.5〜3 ヶ月 / 10 件)

P1 選定基準: 新規 backend エンドポイント、または Composition/座標系の再設計、または LLM UX 設計が必要なもの。

| 着手順目安 | 機能 ID | 機能名 | 難易度 | 主要作業 |
|-----------|---------|--------|--------|---------|
| 11 | F-B-01 | 既存 5 種トランジション描画実装 | L | `@remotion/transitions <TransitionSeries>` 採用 + マルチトラック接続方式要設計 (2_plan.md §8.6) |
| 12 | F-D-01 | 自動字幕生成 | M | transcript.json → @remotion/captions, Go patch plan 新設 |
| 13 | F-F-01 | 無音圧縮 | M | silence.json → Go patch plan 新設 → frontend 確認 UI |
| 14 | F-F-02 | フィラーワード削除 (条件付き) | M | フィラー語検出 + Go patch plan (§8.5 前提確認後) |
| 15 | F-F-03 | ハイライト自動切り出し | M | highlights.json → Go patch plan → frontend 確認 UI |
| 16 | F-E-01 | オーディオダッキング | M | transcript 発話区間 → volume envelope patch plan (Go + F) |
| 17 | F-E-02 | 音量ノーマライズ (LUFS) | M | RenderJob に FFmpeg -af loudnorm 統合 |
| 18 | F-I-02 | SNS 縦/横 自動リフレーム | M | Composition/座標系 6 コンポーネント同時変更 (CXR-06) |
| 19 | F-K-01 | LLM 提案 Before/After 表示 | M | CodeArtifact diff 可視化 UI |
| 20 | F-K-02 | やり直し + 暗黙却下学習 | M | 否定発話検出 → reject_event → Go 嗜好 weight 更新 |

> ※ F-K-02 は F-K-01 Before/After 表示完成後に着手。嗜好 weight ルールの精緻化は M3 フェーズで行う。

### 6.4 M3 詳細 (3〜6 ヶ月 / Should 21 件)

Phase 9 (嗜好メモリ実装) と並走する。嗜好メモリが完成することで F-L 系の価値が最大化される。

| 機能 ID | 機能名 | 嗜好メモリ依存 |
|---------|--------|--------------|
| F-A-01 | J/L カット | なし |
| F-A-04 | マーカー / チャプター | なし |
| F-B-02 | 追加トランジション集 | なし |
| F-C-02 | LUT / カラーグレード プリセット | なし |
| F-C-04 | マスキング / クロップ | なし |
| F-D-02 | カラオケ風単語ハイライト (条件付き) | なし (word_timestamps 確認後) |
| F-D-05 | 字幕誤認識の修正 UI | なし |
| F-E-03 | ノイズリダクション | なし |
| F-E-05 | 音量エンベロープ | なし |
| F-F-05 | ワンクリック自動編集 | あり (F-L-04 との組み合わせ) |
| F-G-02 | 感情ヒートマップ | 間接あり |
| F-G-04 | 話者ごと色分け | なし |
| F-G-05 | イベントリスト (条件付き) | なし (笑い/拍手 events 確認後) |
| F-H-01 | プロキシ生成 | なし |
| F-H-03 | サムネイルストリップ | なし |
| F-I-03 | マルチプリセット書き出し | なし |
| F-K-03 | 機能候補サジェスト | あり (上位重み機能を先頭表示) |
| F-K-04 | 操作プレビュー (実行前ドライラン) | なし |
| F-L-01 | 嗜好順プリセット並び替え | あり (preference_profiles 依存) |
| F-L-02 | 「これ忘れて」嗜好 Forget | あり (is_deleted フラグ) |
| F-L-04 | 嗜好から自動ドラフト生成 | あり (Phase 9 完了後に真価) |

### 6.5 Backlog (Could / Won't)

| 機能 ID | 機能名 | 優先度 |
|---------|--------|--------|
| F-A-03 | ネスト入れ子シーケンス | Could |
| F-A-05 | タイムリマップ / 可変速度 | Could |
| F-B-04 | トランジション プリセット集 | Could |
| F-C-03 | カラーホイール (3 way) | **Won't** |
| F-C-05 | クロマキー | Could |
| F-E-04 | BGM 自動選定 | Could |
| F-H-02 | 部分プリレンダ | Could |
| F-I-04 | GIF / WebM 書き出し | Could |
| F-J-01 | プロジェクト スナップショット / リストア | Could |
| F-J-02 | 共有リンク (閲覧専用) | **Won't** |
| F-J-03 | リアルタイムコラボ (同時編集) | **Won't** |
| F-L-03 | 嗜好インジケータ | Could |

---

## 7. LLM / AI UX 原則

### 7.1 自然言語指示の分類と処理経路

VODAI の LLM は「会話を聞く人」ではなく「編集意図を解釈してコマンドを生成する翻訳者」として設計する。ユーザーの発話を 4 種類に分類し、それぞれ最適な処理経路を通す。

```
ユーザー指示
   │
   ├─ 1. プリセット指名 ("title プリセット", "TikTok 風字幕")
   │      → プリセット適用 (即時・確実・嗜好メモリに記録)
   │
   ├─ 2. 既存 props の微調整 ("もう少し下に", "もっと明るく")
   │      → patchClipPropsBlock で props のみ書き換え (LLM 軽量パス)
   │
   ├─ 3. 新規スタイル創出 ("黒板に書いたような字幕")
   │      → LLM コード生成 (重い・結果検証要・安全境界チェック)
   │
   └─ 4. タイムライン構造変更 ("無音カット", "シーン分割", "字幕生成")
          → 専用 Go エンドポイントで決定的処理 (LLM 不要)
          → frontend は確認 + Undo のみ
```

**原則 1: 決定的に解ける処理は LLM を通さない**。無音圧縮 / シーン分割 / 字幕生成は Worker 出力を Go が直接処理する。LLM 呼び出しのコスト・遅延・誤解釈リスクを避ける。

**原則 2: 既存プリセットで足りるならコード生成を呼ばない**。コスト・遅延・安全境界の三点を考慮し、既知のスタイルはプリセット + props patch で完結させる。

**原則 3: 新規スタイルのみ LLM コード生成**。安全境界 (`fs` / `eval` / `fetch` 等の禁止 import) は `docs/design/chat-design.md` §10 の既実装を維持する。

### 7.2 透明性の確保 (F-K-01 / F-K-04)

LLM が行った変更は必ず Before/After で可視化する。ユーザーが「何が変わったか」を確認できない状態で編集が進む UX は、VODAI の信頼性を損なう。

- **F-K-01** (M2/P1): 全 LLM patch に Before/After 比較 UI を付ける
- **F-K-04** (M3): 3 ファイル以上変更 / 50 行以上の diff は明示的確認ダイアログを表示
- ユーザーが「よくわからないまま承認」するほど嗜好メモリが汚染される → 透明性は品質保証でもある

### 7.3 嗜好学習のフィードバックループ

```
ユーザーが LLM 提案を「採用」
    → 嗜好メモリの該当 key に weight += 0.3 (Go backend)
    → 次の提案がより好みに近づく

ユーザーが「やり直して」発話 (F-K-02)
    → reject_event { type: "explicit" } を Go に送信
    → Go が weight -= 0.5 を適用

ユーザーが適用後 10 秒以内に Undo (暗黙却下)
    → reject_event { type: "implicit" } を Go に送信
    → Go が weight -= 0.3 を適用

ユーザーが「もうやらないで」発話 (F-L-02)
    → Go が is_deleted = true を適用
    → 以降の提案から除外
```

嗜好学習の全ロジックは Go backend に集中させ、frontend には `reject_event` 送信の責務のみ持たせる (CXR-07 対応)。

### 7.4 自然言語例の品質基準

機能カードの自然言語例は「非エンジニアが実際に話す言葉」に近いものを選ぶ。技術用語 (「オーディオダッキングをかけて」) は機能名として背景に置き、発話例は「しゃべっている間 BGM を小さくして」のように書く。

---

## 8. 設計トレードオフ

### 8.1 Remotion 固定による制約と回避策

VODAI は Remotion 4.0.424 を固定のレンダリングエンジンとして使用する。この選択による制約と回避策を整理する。

| 制約 | 影響機能 | 回避策 |
|------|---------|--------|
| リアルタイム音声 DSP なし | F-E-01 (ダッキング), F-E-03 (ノイズ除去) | ダッキングは `<Audio volume={frameFunc}>` で近似。ノイズ除去は FFmpeg 後処理 |
| WebGL シェーダー非標準 | F-C-03 (カラーホイール Won't), F-C-05 (クロマキー Could) | CSS filter で基本対応 (F-C-01)。カラーホイール / クロマキーは Won't/Could |
| `<TransitionSeries>` と現行マルチトラック構造の接続方式が未確定 | F-B-01 (トランジション) | M2/P1 では `@remotion/transitions <TransitionSeries>` を採用する方針。各トラック内包案 vs Composition 再設計案の 2 案から選択が必要 (2_plan.md §8.6) |
| SSR エクスポートとブラウザプレビューのカラーパリティ | F-C-02 (LUT) | CSS filter は Remotion が SSR でも処理するため一致。LUT は FFmpeg が必要で乖離が生じる可能性あり → Should 相当 |

**副次効果 (強み)**: Remotion の宣言的フレームモデルにより「ブラウザプレビュー = SSR 出力」が基本的に保証される。これは他のブラウザ編集ツールにない優位性。

### 8.2 LLM 生成コードと GUI 操作の動作不一致問題

「型はあるが描画未接続」の資産が存在する間は、LLM が `effects: { brightness: 1.5 }` という props を生成しても GUI プレビューに反映されないバグが生じる。M2/P0 の半実装回収 (F-C-01 / F-B-05) はこのリスクを解消するための最優先作業。

解消後も、`@remotion/three` / `@remotion/motion-blur` のように LLM が import できるが内部 `ClipSequence` に組み込まれていないパッケージは引き続き「LLM 生成コード専用」として残る可能性がある。この場合、LLM 生成コードは独自の `<Composition>` で動作し、GUI タイムラインとは異なる描画経路を持つことになる。長期的には内部描画経路との統合を目指すが、M2/M3 のスコープ外。

### 8.3 層責務の遵守

Go backend が patch plan を生成し frontend が確認 + 適用する責務分担を厳守する。

| 処理種別 | 担当 | 根拠 |
|---------|------|------|
| 無音圧縮 / フィラー削除 / シーン分割の検出と patch plan 生成 | Go backend | 決定的編集処理は backend の責務 |
| 嗜好メモリの weight 更新・削除・監査 | Go backend | preference-design.md §5.1 準拠 |
| タイムライン CRUD (クリップ追加/削除/移動) | frontend | CRUD は frontend の責務 |
| 解析 JSON の表示 (ヒートマップ / マーカー等) | frontend | 表示専用 CRUD |
| Undo/Redo スタック管理 | frontend | UI 状態管理は frontend |
| reject_event 送信 | frontend | イベント通知のみ |

### 8.4 嗜好メモリの誤学習リスク

嗜好学習が進むと特定の編集スタイルに偏りすぎる可能性がある。誤学習の修正経路を複数用意する。

| 修正経路 | 機能 |
|---------|------|
| 「やり直して」発話 | F-K-02 |
| 「もうやらないで」発話 | F-L-02 (M3) |
| 操作プレビューで実行前に確認 | F-K-04 (M3) |
| 嗜好インジケータで個別 off/on | F-L-03 (Backlog) |

### 8.5 前提条件が未確認の機能 (条件付き Must)

以下の機能は Worker 出力スキーマの実物確認が前提。実装着手前に確認し、条件が満たされない場合は优先度をダウングレードする。

| 機能 ID | 確認事項 | 満たされない場合 |
|---------|---------|----------------|
| F-F-02 フィラー削除 | Voxtral transcript がフィラー語を word-level で保持しているか | Should にダウングレード |
| F-D-02 カラオケ風単語ハイライト | Voxtral transcript が word-level timestamp を出力しているか | Should → Could に降格 |
| F-G-05 イベントリスト | Worker が笑い・拍手等の感情イベントを word-level で出力しているか | Could に降格 |

### 8.6 定量基準

| 観点 | 基準値 | 対応機能 |
|------|-------|---------|
| プレビュー fps | 30 fps を下回ったらプロキシ生成を推奨 | F-H-01 |
| CSS filter 重畳数 | 1 クリップに 3 種以上 + fps 低下時にプロキシ案内 | F-C-01 |
| LLM diff 確認 | 3 ファイル以上または 50 行以上の変更は確認ダイアログ | F-K-01 |
| Worker 解析タイムアウト | 10 分超で「処理時間超過」UI 表示 + DLQ 候補化 | F-F-01 / F-F-02 全般 |
| FFmpeg 処理判定 | リアルタイム DSP 不可 → FFmpeg; `<Audio volume>` で表現可能 → Remotion | F-E-01〜03 |

---

## 9. 次のアクション

### 9.1 M2/P0 開始前チェックリスト

着手前に以下を確認する。

- [ ] `frontend/src/features/editor/domains/export/` の `export-dialog.tsx` で既存オプション (解像度/fps/コーデック) の現状を確認
- [ ] Worker の `transcript.json` サンプルを MinIO から取得し、word-level timestamp の有無を確認 (F-D-01 / F-F-02 の前提)
- [ ] Worker の `emotion.json` スキーマを確認 (frame-level score の構造)
- [ ] Worker の `shots.json` スキーマを確認 (timestamp リストの構造)
- [ ] Worker の `silence.json` スキーマを確認 (start/end/duration の構造)

### 9.2 M2/P0 実装順序の推奨

依存関係が少ない順に着手する。

1. **F-C-01 ClipEffects 描画実装** (CSS filter 配線) — 最もシンプルな半実装回収
2. **F-B-05 映像フェード** (opacity interpolate 配線) — F-C-01 と同時並行可能
3. **F-A-02 トラック単位ロック/ソロ/ミュート + F-B-03 トランジション デュレーション GUI** — フラグ/型追加のみ、並行可能
4. **F-D-03 字幕スタイルプリセット拡充 + F-D-04 字幕一括変更** — 字幕型確認後、並行可能
5. **F-G-01 文字起こしパネル** — transcript.json スキーマ確認後
6. **F-F-04 自動シーン分割** — shots.json 確認後、Go patch plan 設計を先行
   **F-G-03 シーン Storyboard** — F-F-04 と並行着手可能 (frontend のみ。Go patch plan 不要)
7. **F-I-01 エクスポート UI 整備** — 既存実装確認後 (独立して着手可能)

### 9.3 M2/P1 開始の判断基準

P0 の全 10 件が動作確認できた段階で P1 に移行する。P1 最初は構造変更を伴わない F-D-01 / F-F-01 / F-E-02 から着手し、F-B-01 (トランジション, 難易度 L) と F-I-02 (SNS リフレーム, 難易度 M) は P1 最後に実施する。

### 9.4 M3 開始の判断基準

- Phase 9 (嗜好メモリ基盤) の実装が開始されていること
- M2 の Must 全 20 件が動作確認済みであること
- F-K-01 Before/After 表示と F-K-02 暗黙却下学習が安定していること (M3 の嗜好メモリ連動機能が依存)

---

## 付録 A: 用語集

| 用語 | 説明 |
|------|------|
| `ClipSequence` | Remotion の `<Sequence>` を 1 クリップに対応させた VODAI 内部コンポーネント |
| `TimelineClip` | タイムライン上の 1 クリップを表す型。`type: "video" | "audio" | "image" | "text"` |
| `patchClipPropsBlock` | 軽量な props-only patch パス。LLM が props を書き換える際に使用 |
| `@remotion/captions` | Remotion 公式の字幕レンダリングパッケージ。word-level timing に対応 |
| `@remotion/transitions` | Remotion 公式のトランジションパッケージ。`<TransitionSeries>` を提供 |
| `@remotion/motion-blur` | Remotion 公式のモーションブラーパッケージ |
| `inputProps` | Remotion Composition に渡す props。プレビューと SSR エクスポートで同一の値を使う |
| `RenderJob` | Go backend が管理するレンダリングジョブ。`queued → running → done` の状態遷移 |
| `patch plan` | Go backend が生成する編集操作のリスト。frontend が確認 + CRUD 適用する |
| `preference_profiles` | 嗜好メモリを保存するテーブル。key-value + weight 構造 |
| `silence.json` | Worker が検出した無音区間のリスト。`{ start_ms, end_ms, duration_ms }` 形式 |
| `shots.json` | Worker が検出したシーン境界のリスト。`{ timestamp_ms, confidence }` 形式 |
| M2/P0 | M2 マイルストーン内の優先度 P0 (半実装回収 + UI のみ、S 難易度 10 件) |
| M2/P1 | M2 マイルストーン内の優先度 P1 (新規 backend 連携 + 構造変更、M 難易度以上 10 件) |
| MoSCoW | Must / Should / Could / Won't の優先度フレームワーク |
| J/L カット | J カット = 音声先行カット、L カット = 映像先行カット。映像と音声を別タイミングで編集する技法 |
| LUFS | Loudness Units relative to Full Scale。音量の国際規格 (-14 LUFS = YouTube 推奨) |
| Voxtral | VODAI Worker が使用する ASR + 話者分離モデル |
| wav2vec2 | VODAI Worker が使用する感情検出モデル |
| Remotion 実現性 | 各機能が Remotion の標準 API / プラグイン / FFmpeg / WebGL のどれで実現されるかの分類 |

---

## 付録 B: 参考文献・競合リファレンス

### B.1 Remotion 関連

| 項目 | URL |
|------|-----|
| Remotion 公式ドキュメント | https://www.remotion.dev/docs |
| `@remotion/captions` | https://www.remotion.dev/docs/captions |
| `@remotion/transitions` | https://www.remotion.dev/docs/transitions |
| `@remotion/motion-blur` | https://www.remotion.dev/docs/motion-blur |
| `@remotion/three` | https://www.remotion.dev/docs/three |
| `renderMedia` API | https://www.remotion.dev/docs/renderer/render-media |

### B.2 競合製品リファレンス

| 製品 | 参照機能 | 参照箇所 |
|------|---------|---------|
| Descript | Filler Word Removal, Studio Sound, AI Clips / Highlights | §3.3 (AIネイティブ), §4.2 F-F-02, F-E-03, F-G-02 |
| CapCut | 自動字幕, 9:16 Resize | §3.2 (SNS向け), F-D-01, F-I-02 |
| Adobe Premiere | Essential Sound Auto Ducking, Captions, Scene Edit Detection | §3.1 (プロ向け), F-E-01, F-D-01, F-F-04 |
| DaVinci Resolve | Fairlight, プロキシ, Trim モード | §3.1 (プロ向け), F-H-01, F-A-01 |
| Veed | Auto Subtitle, Resize, Noise Removal | §3.4 (ブラウザ完結), F-D-01, F-I-02, F-E-03 |
| Remotion Studio | `<TransitionSeries>`, `<Player>` inputProps | §3.5 (Remotion), F-B-01, F-I-02 |
| Gling AI | AI 自動カット | §3.3 (AIネイティブ), F-F-03 |
| Submagic | AI ハイライト, SNS 字幕 | §3.3 (AIネイティブ), §3.2 (SNS向け), F-F-03 |
| Captions App | アニメーション字幕 | §3.3 (AIネイティブ), F-D-01 |
| Opus Clip | ハイライト切り出し, マルチフォーマット出力 | §3.3 (AIネイティブ), F-F-03, F-I-03 |
| Cursor / GitHub Copilot | diff 表示, reject フィードバック | §7.2, F-K-01, F-K-02 |

> 競合機能の参照は 2026-05-18 時点の公式ドキュメント / 製品ページに基づく。機能名や仕様は変更される可能性がある。

### B.3 VODAI 設計ドキュメント (内部参照)

| ドキュメント | 参照箇所 |
|------------|---------|
| `docs/design/product-design.md` | §2, §6 全体 |
| `docs/design/chat-design.md` | §7.1 LLM UX 原則, §8.2 安全境界 |
| `docs/design/preference-design.md` | §7.3 嗜好メモリ, §8.4 誤学習リスク, F-K-02, F-L-02 |
| `docs/implementation/implementation-order.md` | §6.1 ロードマップ対応表 |
| `docs/plans/2026-05-18-video-editing-features-proposal/2_plan.md` | 本レポートの単一 source of truth |
| `docs/plans/2026-05-18-video-editing-features-proposal/3_impl.md` | F-I-01 実装状況確認, 構造課題 §4.1〜4.4 |

