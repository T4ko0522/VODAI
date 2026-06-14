# テスト計画と結果 — 動画編集機能 提案レポート

> 作成者: at-tester
> 作成日: 2026-05-18
> 対象成果物: `3_proposal.md` (主)、`2_plan.md` (補助)
> 検証方法の凡例: `[auto]` = grep/wc 等で機械検証可能、`[human]` = 人間が読んで判断

---

## 1. 検証範囲と方法

### 1.1 検証対象

| ドキュメント | 役割 |
|-------------|------|
| `3_proposal.md` | **主検証対象**。AC-1〜AC-9 の充足を直接確認する。 |
| `2_plan.md` | 補助。`3_proposal.md` との件数・ID 整合を確認する。 |
| `0_acceptance.md` | 受入条件の正本。各 AC 定義の参照元。 |
| `reviews/2_plan.codex.md` | CXR 指摘の根拠。反映状況の確認に使う。 |

### 1.2 検証方法の区分

- **機械検証 [auto]**: `grep -c` / `Select-String` / `wc -l` 等で件数・文字列の有無を確認。
  スニペットは §6 実行コマンド集にまとめる。
- **人間検証 [human]**: 文脈の整合性、読みやすさ、記述の十分性など読解が必要な項目。

### 1.3 `3_proposal.md` 未作成時の扱い

本チェックリストは `3_proposal.md` 作成後 (at-doc-writer 完了後) を想定して設計する。
作成前の検証は「対象ファイルが存在するか」の確認 (T-000) のみとし、残りは全項目 `[ ]` のまま保留。

---

## 2. チェックリスト

### T-000 ファイル存在確認

| ID | 確認内容 | 方法 | 状態 |
|----|----------|------|------|
| T-000 | `3_proposal.md` が存在する | [auto] ファイル有無 | `[ ]` |

---

### AC-1: 現状の棚卸し

> 受入条件: 実装済み・設計済み・未実装の 3 区分を根拠付きで列挙する。

- `[ ]` **[human]** 棚卸しセクション (§2 相当) が存在し、"実装済み" / "型はあるが描画なし" / "設計済み未実装" の **3 区分** が明確に見出しまたは表で区別されている。
- `[ ]` **[auto]** `1_explore.md` / `types.ts` / `CLAUDE.md` 等の参照リンク (`src/` 含む) が 3 件以上存在する。
  - コマンド: `grep -c "src/" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - PS: `(Select-String -Path 3_proposal.md -Pattern 'src/').Count`
- `[ ]` **[auto]** "TransitionType" / "ClipEffects" / "fadeIn" の 3 語がいずれも `3_proposal.md` に含まれる (型あり描画なし群の明示)。
  - コマンド: `grep -c "TransitionType\|ClipEffects\|fadeIn" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **[human]** 棚卸しセクションの情報が `1_explore.md` の引用で補強されており、`3_proposal.md` だけを読んでも根拠が追えるよう本文に含まれている (AC-9 の単独可読性)。
- `[ ]` **[human]** 「設計はあるが UI 未配線」群 (transcript.json / silence.json / shots.json 等) が棚卸しに含まれ、`2_plan.md` §5.3 と内容が一致している。

---

### AC-2: ベンチマーク (競合分析)

> 受入条件: プロ/SNS/AIネイティブ/ブラウザ/プログラマブル の 5 カテゴリから機能候補を抽出する。

- `[ ]` **[auto]** 以下の競合製品名がすべて `3_proposal.md` に登場する:
  "DaVinci Resolve", "Premiere Pro", "Final Cut Pro", "CapCut", "Descript", "Runway", "Canva", "Remotion"
  - コマンド: `grep -c "DaVinci Resolve\|Premiere Pro\|Final Cut Pro\|CapCut\|Descript\|Runway\|Canva\|Remotion" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **[human]** 5 カテゴリ (プロ向け NLE / SNS / AI ネイティブ / ブラウザ完結 / プログラマブル) ごとの競合ベンチマーク要約セクションが存在し、各カテゴリから「VODAI に取り込むべき機能根拠」が 3 行以上で述べられている。
- `[ ]` **[human]** 各カテゴリの記述が `2_plan.md` §4 の内容と齟齬なく整合している。
- `[ ]` **[auto]** CXR-08 の競合修正が反映されている: "Descript Studio Sound" は `3_proposal.md` 内でノイズリダクション (F-E-03) に対応するセクションに記載され、F-E-01 オーディオダッキングの競合参考には含まれていない。
  - コマンド: `grep -n "Studio Sound" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  (出力行が F-E-03 セクション内であることを人間確認)

---

### AC-3: ギャップ分析

> 受入条件: 無い / 型のみ / 設計のみ未配線 の 3 カテゴリ別に列挙する。

- `[ ]` **[human]** ギャップ分析セクション (§4 相当) が存在し、(1) VODAI に無い機能 / (2) 型はあるが描画なし / (3) 設計はあるが UI 未配線 の 3 区分が明示されている。
- `[ ]` **[auto]** §4 相当セクションに機能 ID (`F-` プレフィックス) が 10 件以上列挙されている。
  - コマンド: `grep -c "F-[A-Z]-[0-9]" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  (セクションを絞って確認すること。全体の機能カタログと混同しないよう注意)
- `[ ]` **[human]** 「型あり描画なし = 実装の死荷重」という問題意識 (`2_plan.md` §5.2 の記述) が `3_proposal.md` のギャップ分析でも言及されている。
- `[ ]` **[human]** `2_plan.md` §5.1〜5.3 の機能 ID 一覧とギャップ分析の内容に漏れ・矛盾がない。

---

### AC-4: 優先度付き提案

> 受入条件: MoSCoW 分類 + 各機能に 6 必須項目 + Won't に理由。

- `[ ]` **[auto]** 機能カード見出し (`### F-`) が 53 件存在する。
  - Bash: `grep -c "^### F-" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - PS: `(Select-String -Path 3_proposal.md -Pattern '^### F-').Count`
- `[ ]` **[auto]** "VODAI 設計整合性" フィールドが 53 件以上存在する (CXR-01 BLOCKER 対応)。
  - Bash: `grep -c "VODAI 設計整合性" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - PS: `(Select-String -Path 3_proposal.md -Pattern 'VODAI 設計整合性').Count`
  - 期待値: ≥ 53
- `[ ]` **[auto]** 自然言語例セクション (`**自然言語例**`) が 50 件以上存在する (Should 以上は必須、Could/Won't は省略可のため 50 件以上を下限とする)。
  - Bash: `grep -c "自然言語例" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - PS: `(Select-String -Path 3_proposal.md -Pattern '自然言語例').Count`
- `[ ]` **[auto]** MoSCoW 内訳: "Must" が 20 件、"Should" が 21 件、"Could" が 9 件、"Won't" が 3 件。
  - Bash (Must): `grep -c "優先度.*Must\|Must.*優先度" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - 注意: 「条件付き Must」も Must としてカウントする。自動カウントは機能カードの `| 優先度 |` 行を対象にする。
- `[ ]` **[auto]** Won't 3 件 (F-C-03 / F-J-02 / F-J-03) に "やらない理由" の記述が含まれている。
  - Bash: `grep -A3 "Won't" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "理由\|scope\|前提に反"` (期待値 ≥ 3)
- `[ ]` **[human]** 各機能カードに以下の 10 フィールドがすべて存在する (抜き取り 5 件で目視確認):
  機能名 / 概要 / Remotion 実現性 / 既存資産活用 / 関連層 / 難易度 / 優先度 / マイルストーン / VODAI 設計整合性 / 競合参考
- `[ ]` **[human]** 条件付き Must (F-F-02 / F-D-02 該当) に「条件未充足の場合のダウングレード先」が明記されている。

---

### AC-5: LLM / AI コード生成 UX 観点

> 受入条件: 代表ユースケース ≥5 件 + プリセットと AI 生成のすみ分け方針。

- `[ ]` **[auto]** LLM/AI UX を扱うセクション (§6 相当: LLM / プリセットすみ分け原則) が存在する見出しが 1 件以上ある。
  - Bash: `grep -c "すみ分け\|LLM.*プリセット\|プリセット.*LLM" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **[human]** 代表ユースケース (自然言語でユーザーが何を言うと何が起きるかの例) が **機能カードの自然言語例とは独立に** ≥5 件、LLM/プリセットすみ分けセクションもしくは専用ユースケースセクションに提示されている。
- `[ ]` **[human]** 「プリセット指名 / 既存プリセット微調整 / 新規スタイル創出 / タイムライン構造変更」の 4 分類 (または同等の判断フロー) が明示されており、`2_plan.md` §7.2 と内容が一致している。
- `[ ]` **[human]** 「決定的に解ける処理は LLM を通さない」原則と「LLM コード生成は新規スタイルのみ」という方針が読み取れる。

---

### AC-6: 編集嗜好メモリとの連動

> 受入条件: 嗜好メモリと連動する機能を明示。

- `[ ]` **[auto]** 嗜好メモリ連動マップセクション (§7 相当) が存在し、"嗜好キー" / "preference" / "Pref" のいずれかが 10 件以上登場する。
  - Bash: `grep -c "嗜好キー\|Pref\|preference" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **[human]** 機能 ID × 嗜好キー (`subtitle.style` / `tempo.silence_threshold` / `tempo.filler_removal` 等) の対応表が §7 相当セクションに存在し、`preference-design.md` の key 命名規約と整合している。
- `[ ]` **[human]** 嗜好メモリ連動機能 (F-L-01〜04 等) が明示され、「Phase 9 着手後に有効化」という前提が記載されている。
- `[ ]` **[human]** F-K-02 (やり直し + 暗黙却下) において、嗜好メモリ更新が backend (Go) 側で行われる旨が記述されている (frontend に嗜好ロジックを置かない原則)。

---

### AC-7: 実現可能性 (Remotion 制約)

> 受入条件: Remotion 標準 / プラグイン / 別エンジン を区別し、区別根拠を記述。

- `[ ]` **[auto]** Remotion 実現性マトリクスセクション (§8 相当) が存在する。"R-Std" / "R-Plg" / "FFmpeg" / "WebGL" / "困難" のいずれかが 30 件以上登場する。
  - Bash: `grep -c "R-Std\|R-Plg\|FFmpeg\|WebGL\|困難" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **[human]** 区別の根拠として Remotion の特性 (宣言的・サーバーサイドレンダ・React コンポーネントベース) が §8 相当セクションか §10 設計トレードオフで短く説明されている。
- `[ ]` **[auto]** CXR-05 反映: F-B-01 の難易度が L (M ではない) である。
  - Bash: `grep -A10 "F-B-01" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "難易度.*L\|L.*難易度"`
  - PS: `(Select-String -Path 3_proposal.md -Pattern '難易度.*\*\*L\*\*' -Context 0,0).Line`
- `[ ]` **[auto]** CXR-06 反映: F-I-02 の Remotion 実現性フィールドに "Composition" / "座標系" / "CSS transform 単独では" のいずれかが含まれる。
  - Bash: `grep -A15 "F-I-02" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "Composition\|座標系"`
- `[ ]` **[human]** §8 相当セクションに F-B-01 のマルチトラック接続 3 案 (A. トラック毎 TransitionSeries / B. Composition 再設計 / C. 自前 interpolate) が記述されている (CXR-05 反映)。

---

### AC-8: ロードマップ

> 受入条件: 短期/中期/長期 + 既存 M1/M2/M3 対応。

- `[ ]` **[auto]** ロードマップセクション (§9 相当) が存在し、"M2" / "M3" / "Backlog" がいずれも登場する。
  - Bash: `grep -c "M2\|M3\|Backlog" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **[auto]** マイルストーン定義表 (M1/M2/M3/Backlog の定義と対応 Phase) が存在する。"M1" と "MVP β" が同一段落または表内に共存する。
  - Bash: `grep -c "M1.*MVP β\|MVP β.*M1" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **[auto]** M2/P0 の機能 ID 一覧 10 件が記載されている。
  - 確認: `grep -c "M2.*P0\|P0.*M2" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md` (期待値 ≥10)
- `[ ]` **[human]** 短期 (1〜3 ヶ月 / M2) / 中期 (3〜6 ヶ月 / M3) / 長期 (6 ヶ月超 / Backlog) の 3 区分が明示されている。
- `[ ]` **[human]** `docs/implementation/implementation-order.md` への参照または対応が記載され、既存マイルストーン (MVP α/β/γ/v1.0/Production) との紐付けが読み取れる (CXR-02 BLOCKER 対応)。

---

### AC-9: 出力品質

> 受入条件: 単独可読・テーブル形式・判断材料の明確さ。

- `[ ]` **[auto]** `3_proposal.md` が単独で読めるよう、内部文書への参照リンク (`docs/` パス) が 5 件以上本文に含まれる。
  - Bash: `grep -c "docs/" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **[auto]** 機能一覧の GFM テーブル (`| ID |` 形式) がカテゴリ別サマリとして A〜L の 12 カテゴリ分存在する (= `| F-` を含む行が 53 件以上)。
  - Bash: `grep -c "| F-" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - PS: `(Select-String -Path 3_proposal.md -Pattern '\| F-').Count`
- `[ ]` **[human]** エグゼクティブサマリ (§0 相当) が存在し、Must トップ 5 + ロードマップ要旨が 1 ページ相当で提示されており、開発者 / ユーザー本人が「次に何を実装すべきか」を判断できる内容になっている。
- `[ ]` **[human]** 用語集セクション (§12 相当) が存在し、競合製品名 / Remotion API / 内部設計書への参照リンクが含まれている。
- `[ ]` **[auto]** `5_proposal.md` という誤記が存在しない (CXR-13 反映確認)。
  - Bash: `grep -c "5_proposal.md" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - 期待値: 0

---

## 3. 計画書と提案書の整合チェック

- `[ ]` **[auto]** `2_plan.md` §3.x 集計表の機能 ID が `3_proposal.md` に全件含まれる (漏れゼロの目安: `3_proposal.md` の `^### F-` 行数 ≥ 53)。
  - 両ファイルで `grep "^### F-"` し ID 一覧を diff: `grep "^### F-" 2_plan.md | sort > /tmp/plan_ids.txt && grep "^### F-" 3_proposal.md | sort > /tmp/prop_ids.txt && diff /tmp/plan_ids.txt /tmp/prop_ids.txt`
- `[ ]` **[auto]** M2/P0 機能が 10 件一致する (期待 ID: F-A-02 / F-B-03 / F-B-05 / F-C-01 / F-D-03 / F-D-04 / F-F-04 / F-G-01 / F-G-03 / F-I-01)。
  - Bash: `grep -c "\[M2/P0\]" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - 期待値: 10
- `[ ]` **[auto]** M2/P1 機能が 10 件一致する (期待 ID: F-B-01 / F-D-01 / F-E-01 / F-E-02 / F-F-01 / F-F-02 / F-F-03 / F-I-02 / F-K-01 / F-K-02)。
  - Bash: `grep -c "\[M2/P1\]" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - 期待値: 10
- `[ ]` **[auto]** M3 機能が 21 件存在する。
  - Bash: `grep -c "\[M3\]" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - 期待値: 21
- `[ ]` **[auto]** Backlog 機能が 12 件存在する (Could 9 + Won't 3)。
  - Bash: `grep -c "\[Backlog\]" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - 期待値: 12

---

## 4. Codex BLOCKER/MUST 反映確認 (CXR-01〜15)

> `reviews/2_plan.codex.md` の各指摘が `3_proposal.md` に反映されているかを確認する。

### BLOCKER (必須反映)

- `[ ]` **CXR-01 [auto]** 機能カードの属性テーブルに "VODAI 設計整合性" 行が存在し、空欄なしで 53 件全機能に記載されている。
  - Bash: `grep -c "VODAI 設計整合性" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - 期待値: ≥ 53
- `[ ]` **CXR-02 [auto]** ロードマップセクション (§9 相当) に M1/M2/M3 と既存 Phase の対応表が存在する。"M1.*Phase\|Phase.*M1" のいずれかが登場する。
  - Bash: `grep -c "M1\|Phase 4\|Phase 6\|Phase 7\|Phase 8\|Phase 9" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`

### MUST (反映確認)

- `[ ]` **CXR-03 [auto]** F-B-05 見出しが存在する (映像フェード描画 新設機能)。
  - Bash: `grep -c "F-B-05" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - 期待値: ≥ 1
- `[ ]` **CXR-04 [human]** F-F-02 フィラー削除の優先度フィールドが "条件付き Must" (または同等の表現) となっており、Voxtral transcript の前提確認を条件とする記述がある。
- `[ ]` **CXR-05 [auto]** F-B-01 の難易度が L であり、`@remotion/transitions` とマルチトラック構造の接続方式に関する説明が記載されている。
  - Bash: `grep -A15 "### F-B-01" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "TransitionSeries\|マルチトラック\|接続方式\|接続"`
- `[ ]` **CXR-06 [human]** F-I-02 の Remotion 実現性フィールドに、Composition サイズ変更・座標系再計算・RenderJob 出力設定の変更が必要である旨が記述されている。
- `[ ]` **CXR-07 [human]** 解析結果ベースの決定的編集処理 (F-F-01 / F-F-02 / F-F-03 / F-F-04 / F-D-01 / F-E-01 / F-K-02 / F-L-02) の関連層フィールドが "B, F" または "B" となっており、Go backend が patch plan を生成・frontend は確認と CRUD 適用に限定する旨が記述されている。
- `[ ]` **CXR-08 [auto]** 競合参考の修正が反映されている:
  - F-E-01 に "Premiere Auto Ducking" または "Adobe Audition Auto Ducking" が含まれる。
    - Bash: `grep -A15 "### F-E-01" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "Premiere Auto Ducking\|Adobe Audition"`
  - F-E-03 に "Descript Studio Sound" が含まれる。
    - Bash: `grep -A15 "### F-E-03" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "Studio Sound"`
  - F-G-02 の競合参考に "Descript Emotion Analysis" または "Submagic" が含まれる。
    - Bash: `grep -A15 "### F-G-02" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "Descript Emotion\|Submagic"`
  - F-G-03 の競合参考に "iMovie Storyboards" または "Premiere.*Scene Edit Detection" が含まれる。
    - Bash: `grep -A15 "### F-G-03" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "iMovie Storyboards\|Scene Edit Detection"`
- `[ ]` **CXR-09 [auto]** ロードマップが P0 (10 件) / P1 (10 件) に分割されており、"P0" / "P1" という表記が 3_proposal.md に存在する。
  - Bash: `grep -c "P0\|P1" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **CXR-10 [human]** F-I-01 の記述において、backend のレンダ機能 (Phase 6 完了済) と frontend エクスポート専用パネル (未実装) が **矛盾なく区別**されている。
- `[ ]` **CXR-11 [human]** F-D-02 (カラオケ風) と F-G-05 (イベントリスト) の優先度フィールドが「条件付き Should」または「Should (条件付き)」となっており、それぞれ word-level timestamp / events.json スキーマの事前確認が条件とされている。

### NICE (反映推奨)

- `[ ]` **CXR-12 [human]** 用語集・参照リンクセクション (§12 相当) に「外部競合の参照リンクは公式 docs/product page を引用する方針」が明記されている。
- `[ ]` **CXR-13 [auto]** `5_proposal.md` という誤記が存在しない。
  - Bash: `grep -c "5_proposal.md" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - 期待値: 0
- `[ ]` **CXR-14 [human]** R-Std の凡例説明において「UI のみで完結する機能は `R-Std (UI のみ)` と明示」される区別が凡例セクションに存在する。
- `[ ]` **CXR-15 [human]** §10 設計トレードオフまたは §11 リスクに定量基準 (fps 目標 / CSS filter 重畳数 / LLM 差分確認基準 / Worker 解析タイムアウト) が記載されている。

---

## 5. 文書品質チェック

- `[ ]` **[auto]** GFM テーブルが壊れていないか確認: ヘッダー行 (`| --- |`) を含む行が 12 件以上存在する。
  - Bash: `grep -c "| --- \|| :--\||:---" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **[auto]** 機能 ID のアンカーリンク (`#f-a-01` 等) が存在する場合、参照先の見出し ID と対応している (自動アンカー生成のズレがないか目視確認)。
  - Bash: `grep -c "\[F-[A-Z]-[0-9]*\](#" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- `[ ]` **[auto]** 用語集セクション (§12 または「用語集」という見出し) が存在する。
  - Bash: `grep -c "^## .*用語集\|^## 12\|^# 12" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - PS: `(Select-String -Path 3_proposal.md -Pattern '^## .*用語').Count`
- `[ ]` **[human]** 全体を通読して段落間の参照関係 (§4 から §5 機能カード、§7 嗜好マップから機能 ID) が破綻していない。
- `[ ]` **[auto]** ファイル行数が 1000 行以上 3000 行以下の範囲に収まっている (過少 / 過剰の両端チェック)。
  - Bash: `wc -l docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
  - PS: `(Get-Content docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md).Count`

---

## 6. 実行コマンド集

以下のコマンドはすべて VODAI リポジトリルート (`C:\Users\takow\Project\github.com\t4ko0522\vodai`) をカレントディレクトリとして実行する。
`PROP` 変数は `docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md` を指す。

### 6.1 ファイル存在・基本統計

```bash
# ファイル存在確認
ls docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# 行数 (Bash)
wc -l docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md
# 行数 (PowerShell)
(Get-Content docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md).Count
```

### 6.2 AC-1 棚卸し確認

```bash
# src/ 参照件数
grep -c "src/" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# 半実装キーワード
grep -c "TransitionType\|ClipEffects\|fadeIn" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md
```

### 6.3 AC-4 機能カード件数と MoSCoW カウント

```bash
# 機能カード見出し (53 件確認)
grep -c "^### F-" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# VODAI 設計整合性フィールド (≥53)
grep -c "VODAI 設計整合性" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# 自然言語例の存在 (≥50)
grep -c "自然言語例" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# MoSCoW: Must / Should / Could / Won't (優先度行のみ)
grep "| 優先度 |" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "Must"
grep "| 優先度 |" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "Should"
grep "| 優先度 |" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "Could"
grep "| 優先度 |" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep -c "Won"

# PowerShell 代替
(Select-String -Path docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md -Pattern '^### F-').Count
(Select-String -Path docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md -Pattern 'VODAI 設計整合性').Count
```

### 6.4 マイルストーン件数確認

```bash
# M2/P0 件数 (期待値 10)
grep -c "\[M2/P0\]" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# M2/P1 件数 (期待値 10)
grep -c "\[M2/P1\]" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# M3 件数 (期待値 21)
grep -c "\[M3\]" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# Backlog 件数 (期待値 12)
grep -c "\[Backlog\]" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md
```

### 6.5 CXR 反映確認

```bash
# CXR-03: F-B-05 新設確認
grep -c "F-B-05" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# CXR-05: F-B-01 難易度 L (マルチトラック説明)
grep -A20 "### F-B-01" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep "TransitionSeries\|マルチトラック"

# CXR-08: 競合参考の修正確認
# F-E-01 に Premiere Auto Ducking
grep -A20 "### F-E-01" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep "Auto Ducking\|Adobe Audition"
# F-E-03 に Studio Sound
grep -A20 "### F-E-03" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep "Studio Sound"
# F-G-02 に Descript Emotion Analysis
grep -A20 "### F-G-02" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep "Descript Emotion\|Submagic"
# F-G-03 に iMovie Storyboards
grep -A20 "### F-G-03" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md | grep "iMovie Storyboards\|Scene Edit Detection"

# CXR-13: 5_proposal.md 誤記 (0 件)
grep -c "5_proposal.md" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md
```

### 6.6 文書品質

```bash
# GFM テーブルのヘッダー区切り行 (≥12)
grep -c "| ---\|| :--" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# 用語集見出しの存在
grep -n "用語集" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md

# 機能 ID アンカーリンク件数
grep -c "\[F-[A-Z]-[0-9]*\](#" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md
```

### 6.7 2_plan.md と 3_proposal.md の機能 ID 差分

```bash
# Bash / Git Bash 環境向け (ID 一覧の diff)
grep "^### F-" docs/plans/2026-05-18-video-editing-features-proposal/2_plan.md \
  | sed 's/ \[.*\]//' | sort > /tmp/plan_ids.txt
grep "^### F-" docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md \
  | sed 's/ \[.*\]//' | sort > /tmp/prop_ids.txt
diff /tmp/plan_ids.txt /tmp/prop_ids.txt

# PowerShell 代替
$planIds = (Select-String -Path docs/plans/2026-05-18-video-editing-features-proposal/2_plan.md -Pattern '^### F-').Line | Sort-Object
$propIds = (Select-String -Path docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md -Pattern '^### F-').Line | Sort-Object
Compare-Object $planIds $propIds
```

---

## 7. 実行サマリ / 検証結果記録欄

### 7.1 各 AC の確認状況サマリ

| AC | タイトル | チェック数 | 確認済 | 備考 |
|----|---------|-----------|-------|------|
| AC-1 | 現状の棚卸し | 5 | 0 | 3_proposal.md 未作成 |
| AC-2 | ベンチマーク | 4 | 0 | 3_proposal.md 未作成 |
| AC-3 | ギャップ分析 | 4 | 0 | 3_proposal.md 未作成 |
| AC-4 | 優先度付き提案 | 7 | 0 | 3_proposal.md 未作成 |
| AC-5 | LLM/AI UX | 4 | 0 | 3_proposal.md 未作成 |
| AC-6 | 嗜好メモリ連動 | 4 | 0 | 3_proposal.md 未作成 |
| AC-7 | Remotion 制約 | 5 | 0 | 3_proposal.md 未作成 |
| AC-8 | ロードマップ | 5 | 0 | 3_proposal.md 未作成 |
| AC-9 | 出力品質 | 5 | 0 | 3_proposal.md 未作成 |
| 整合 | 計画書↔提案書 | 5 | 0 | 3_proposal.md 未作成 |
| CXR | Codex 反映 | 15 | 0 | 3_proposal.md 未作成 |
| 品質 | 文書品質 | 5 | 0 | 3_proposal.md 未作成 |

### 7.2 項目分類集計

| 分類 | 件数 |
|------|-----|
| 合計チェック項目 (AC-1〜9 の 43 件 + 整合 5 件 + CXR 15 件 + 品質 5 件) | 68 |
| 自動実行可能 [auto] | 37 |
| 人間判断が必要 [human] | 31 |

### 7.3 検証記録欄

| 項目 | 内容 |
|------|------|
| 検証対象バージョン (`3_proposal.md` の git hash または日付) | — (未作成) |
| 検証実施日 | |
| 検証者 | |
| 全 BLOCKER クリア日 | |
| 最終判定 (Pass / Fail / Pending) | Pending |

---

## 補足

### 課題 / 残作業

1. **`3_proposal.md` 未作成**: at-doc-writer による `3_proposal.md` 作成完了後に本チェックリストを通して記入すること。
2. **条件付き Must の事前確認**: F-F-02 (Voxtral フィラー語保持) / F-D-02 (word-level timestamp) / F-G-05 (events.json スキーマ) は at-implementer による `3_impl.md` の事前確認結果を待って最終判断する。
3. **MoSCoW カウントの自動化**: `| 優先度 |` 行を grep で抽出するコマンドは、カード形式テーブルの列幅が揺れると誤カウントが発生する。最終検証時は人間が目視でも確認すること。
4. **機能 ID アンカーリンク**: `3_proposal.md` が長大になると GFM アンカー生成の自動変換で半角スペース → ハイフン変換のズレが発生する可能性がある。リンク破綻は人間確認で補完すること。
5. **CXR-07 層責務確認**: 8 機能 (F-F-01/02/03/04 / F-D-01 / F-E-01 / F-K-02 / F-L-02) の関連層フィールドを一括で grep するスニペットを用意できなかった。レビュアーは §8.3 の層責務正規パターン表と照合して目視確認すること。
