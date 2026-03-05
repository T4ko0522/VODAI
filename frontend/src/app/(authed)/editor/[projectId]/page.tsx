import EditorApp from "@/features/editor/app/editor-screen";

type EditorPageProps = {
  params: Promise<{ projectId: string }>
};

/**
 * プロジェクトエディタ画面。
 * ホームのプロジェクトカード（ボタン以外）をクリックするとここに遷移する。
 */
export default async function EditorPage({ params }: EditorPageProps) {
  await params;

  return (
    <div className="size-full">
      <EditorApp />
    </div>
  );
}
