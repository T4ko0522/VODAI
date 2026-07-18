- **原則**
    frontend/eslint.config.mjs に準拠したコードのみ生成する。
    **描画・入力・状態管理（UI都合）**に集中する
    API からのデータ整形も「表示に必要な最小限」のみに留める
    使われる場所が 2 箇所未満なら共通化しない
    共通化するなら「用途・責務・依存」をコメントで明示する

- **コンポーネント設計**
    Page（Route）: 画面の組み立て。大きな状態や取得を持つのはここ
    Container（feature component）: API/状態を持って UI を組み立てる
    Presentational（UI component）: props だけで描画。副作用なし
    ui/（shadcn/ui）: は自由に改造して構わない。
    data, info, obj のような曖昧 props 名は禁止
    boolean は isOpen, canEdit のように 状態が読める名前
    コールバックは onClose, onSubmit のように イベント名で統一
    useEffect は最小限。データ変換や計算を useEffect に押し込まない
    描画から導ける値 は state にしない（派生 state を持たない）

- **Next.js Server/Client Component 設計**
    **基本方針: Server Component をデフォルトとし、"use client" は必要最小限に留める**

    **Server Component（デフォルト）で書くもの**
    - 静的な表示のみのコンポーネント（Footer、Card、Badge 等）
    - データ取得（async/await で直接 fetch）
    - メタデータ生成
    - 子にクライアントコンポーネントを含んでも、自身が状態を持たないなら Server でOK

    **"use client" が必要なケース（これ以外は書かない）**
    - useState / useReducer を使う（フォーム入力、モーダル開閉、タブ切り替え等）
    - useEffect を使う（マウント検知、外部ライブラリ初期化等）
    - ブラウザ API を使う（localStorage, window, document, navigator 等）
    - イベントハンドラを直接定義する（onClick, onChange, onSubmit 等）
    - React hooks を使う（useRouter, useSearchParams, usePathname 等の Next.js クライアントフック）
    - Context を consume する（useContext, useTheme 等）
    - Radix UI / Base UI 等のインタラクティブプリミティブを直接使う

    **設計パターン**
    - Page（Route）: 可能な限り Server Component。searchParams/params を受け取り、子に渡す
    - Container: クライアント機能が必要なら "use client"。API 呼び出し・状態管理をここに閉じる
    - Presentational: props のみで描画。状態を持たないなら Server Component
    - Provider（Redux, Theme 等）: "use client" 必須。layout.tsx でラップ

    **リファクタリング指針**
    - useSearchParams を使うだけのコンポーネント → 親から props で受け取る形に変更
    - new Date() 等の純粋な計算のみ → Server Component で静的生成
    - クライアントコンポーネントを子に持つだけ → 親は Server Component のまま

    **禁止事項**
    - "念のため use client" は禁止（必要性を説明できること）
    - Page 全体を "use client" にしない（フォーム部分だけを Client Component として分離）
    - Server Component で取得できるデータを Client で再取得しない

- **状態管理ルール**
    同じ情報を複数 state に持たない
    モーダル開閉など UI state は「最も近い親」で持つ
    loading / error / success を明示し、描画分岐を固定化する
    "とりあえず null チェック" の連鎖は禁止

- **アクセシビリティ**
    button には適切な type を付ける（フォーム事故防止）
    アイコンのみボタンには aria-label
    フォーカスリングを消さない（shadcn標準を維持）
    Dialog/Popover/Dropdown のトリガーとラベルを適切に

- **パフォーマンス・レンダリング**
    先に memo/useMemo/useCallback を乱用しない（必要になってから）
    リストは key を安定させる（index key 原則禁止）
    高頻度更新（タイムライン/プレビュー）は、更新範囲を局所化する

- **CSS、レイアウト規約**
    レイアウトは Tailwind のユーティリティを基本
    コンポーネント内部に 画面全体前提 の CSS を持ち込まない
    余白・サイズは design token（spacing scale）から逸脱しない
    **UIサイズ**: 新規UIは全体的に大きめに作る（文字は text-sm より text-base を優先、余白・アイコン・タップ領域も大きめ）
    **タイポスケール**: 新規UIは text-base を優先し、補助情報は text-sm、密度の高いタイムライン・バッジ・メタ情報に限って text-xs までを使う。text-[10px] / text-[11px] のような任意値は使わない

- **shadcn/ui 運用ルール**
    uiコンポーネントは直接改造しない
    components/ui/* はベンダーとして扱う
    挙動変更したい場合は Wrapper コンポーネントを作る

- **Tailwind の書き方**
    className は意味のまとまりで整理する（レイアウト/余白/文字/色）
    同じ className の塊を 3 回以上書くなら共通化を検討（早すぎる共通化はNG）
    Variant の統一
    ボタン・バッジ等の variant は shadcn の流儀に寄せる
    新 variant 追加は「全体設計」に影響するため、勝手に増やさない

- **コード生成ルール**
    変更差分を読んで「影響範囲」を先に言語化してから修正する
    UI とドメインを混ぜない提案をする（越境しそうなら止める）
    shadcn/ui を前提に、既存パターンに寄せたコードを出す
    不明点があれば推測しない（TODO/未決事項として明示）
