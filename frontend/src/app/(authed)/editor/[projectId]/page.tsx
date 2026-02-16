type EditorPageProps = {
  params: Promise<{ projectId: string }>
};

/**
 * プロジェクトエディタ画面。
 * ホームのプロジェクトカード（ボタン以外）をクリックするとここに遷移する。
 */
export default async function EditorPage({ params }: EditorPageProps) {
  const { projectId } = await params;

  return (
    <div className="size-full p-6">
      <p className="text-muted-foreground">
        プロジェクト編集画面（projectId:
        {" "}
        {projectId}
        ）
      </p>
    </div>
  );
}
