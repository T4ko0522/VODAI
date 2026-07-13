"use client";

import type { Project, ProjectOrder, ProjectsListStatus } from "@/app/api/v1/projects/schema";
import { ChevronDown, ImageIcon, Pencil, Plus, RotateCcw, Trash2, Upload } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useDeferredValue, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { AutoThumbnail } from "@/features/projects/AutoThumbnail";
import {
  getFetchErrorMessage,
  useCreateProjectMutation,
  useDeleteThumbnailMutation,
  useGetProjectsQuery,
  useUpdateProjectMutation,
  useUploadThumbnailMutation,
} from "@/features/projects/projectsApi";
import { deleteAutoThumbnail } from "@/features/projects/services/auto-thumbnail-storage";
import {
  openEditDialog,
  selectProjectsUi,
  setActiveProjectId,
  setCreateError,
  setCreateForm,
  setCreateOpen,
  setEditError,
  setEditForm,
  setEditOpen,
  setProjectsOrder,
  setProjectsSearchInput,
  setProjectsStatus,
  setProjectToTrashId,
  setThumbnailError,
} from "@/features/projects/projectsSlice";
import { ThumbnailCropDialog } from "@/features/projects/ThumbnailCropDialog";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

const DEFAULT_LIMIT = 12;

const SKELETON_IDS = ["sk1", "sk2", "sk3", "sk4", "sk5", "sk6"] as const;

const SORT_OPTIONS: { label: string, value: ProjectOrder }[] = [
  { label: "新しい順", value: "updated_at_desc" },
  { label: "古い順", value: "updated_at_asc" },
];

const THUMBNAIL_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
const THUMBNAIL_MAX_BYTES = 5 * 1024 * 1024;

function formatDate(value: string | null) {
  if (!value)
    return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    return value;
  return new Intl.DateTimeFormat("ja-JP", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function ProjectCard({
  project,
  onEdit,
  onTrash,
  onRestore,
  trashing,
}: {
  project: Project
  onEdit: (project: Project) => void
  onTrash: (project: Project) => void
  onRestore: (project: Project) => void
  trashing: boolean
}) {
  const statusLabel = project.status === "trash" ? "ゴミ箱" : "アクティブ";
  const updatedAt = formatDate(project.updated_at);

  const editorHref = `/editor/${project.id}`;

  return (
    <Card className="z-0 gap-0 overflow-hidden pt-0 transition-[transform,box-shadow] duration-200 ease-out hover:z-10 hover:scale-[1.02] hover:shadow-[0_0_20px_rgba(255,255,255,0.85),0_12px_30px_rgba(0,0,0,0.14)] dark:hover:shadow-[0_0_20px_rgba(255,255,255,0.24),0_12px_30px_rgba(0,0,0,0.45)]">
      <Link
        href={editorHref}
        className="block cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [&:hover]:opacity-95"
        aria-label={`${project.title}を開く`}
      >
        <div className="relative aspect-video w-full overflow-hidden rounded-t-xl bg-muted">
          <AutoThumbnail project={project} />
        </div>
        <CardHeader className="space-y-2 pt-4 transition-opacity">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base">{project.title}</CardTitle>
            <Badge variant={project.status === "trash" ? "destructive" : "success"}>
              {statusLabel}
            </Badge>
          </div>
          {project.description
            ? (
                <CardDescription className="max-h-12 overflow-hidden text-sm">
                  {project.description}
                </CardDescription>
              )
            : (
                <CardDescription className="text-sm text-muted-foreground">
                  説明は未設定です
                </CardDescription>
              )}
        </CardHeader>
        <div className="px-6">
          <p className="text-xs text-muted-foreground">
            最終更新:
            {" "}
            {updatedAt}
          </p>
        </div>
      </Link>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => onEdit(project)}>
            <Pencil className="size-4" aria-hidden />
            概要
          </Button>
          <div className="ml-auto flex items-center gap-1">
            {project.status === "trash"
              ? (
                  <Button type="button" size="icon-sm" variant="success" onClick={() => onRestore(project)} disabled={trashing} aria-label="復元">
                    <RotateCcw className="size-4" aria-hidden />
                  </Button>
                )
              : (
                  <Button type="button" size="icon-sm" variant="destructive" onClick={() => onTrash(project)} disabled={trashing} aria-label="ゴミ箱に移動">
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function ProjectsDashboard() {
  const dispatch = useAppDispatch();
  const {
    status,
    order,
    searchInput,
    createOpen,
    editOpen,
    activeProjectId,
    createForm,
    editForm,
    createError,
    editError,
    thumbnailError,
    projectToTrashId,
  } = useAppSelector(selectProjectsUi);

  // Deferred search query for debouncing
  const deferredQuery = useDeferredValue(searchInput.trim());

  // Local-only state (non-serializable objects)
  const [selectedThumbnailFile, setSelectedThumbnailFile] = useState<File | null>(null);
  const [thumbnailCropOpen, setThumbnailCropOpen] = useState(false);
  const [filePendingCrop, setFilePendingCrop] = useState<File | null>(null);
  const thumbnailFileInputRef = useRef<HTMLInputElement>(null);

  // Query args derived from state
  const queryArgs = useMemo(() => ({
    status,
    q: deferredQuery || undefined,
    limit: DEFAULT_LIMIT,
    order,
  }), [status, deferredQuery, order]);

  const {
    data,
    isFetching,
    isError,
    refetch,
  } = useGetProjectsQuery(queryArgs);

  const [createProject, createStatus] = useCreateProjectMutation();
  const [updateProject, updateStatus] = useUpdateProjectMutation();
  const [uploadThumbnail, uploadThumbnailStatus] = useUploadThumbnailMutation();
  const [deleteThumbnail, deleteThumbnailStatus] = useDeleteThumbnailMutation();

  // Derive display values from API data directly
  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const activeProject = useMemo(
    () => items.find(project => project.id === activeProjectId) ?? null,
    [items, activeProjectId],
  );
  const projectToTrash = useMemo(
    () => items.find(project => project.id === projectToTrashId) ?? null,
    [items, projectToTrashId],
  );
  const isInitialLoading = isFetching && items.length === 0;
  const hasError = isError;
  const showEmpty = !isFetching && items.length === 0 && !hasError;

  const handleStatusChange = (value: string) => {
    dispatch(setProjectsStatus(value as ProjectsListStatus));
  };

  const handleOrderChange = (value: ProjectOrder) => {
    dispatch(setProjectsOrder(value));
  };

  const handleOpenEdit = (project: Project) => {
    dispatch(openEditDialog({
      projectId: project.id,
      title: project.title,
      description: project.description ?? "",
    }));
    setSelectedThumbnailFile(null);
    setFilePendingCrop(null);
  };

  const handleCreateOpenChange = (open: boolean) => {
    dispatch(setCreateOpen(open));
  };

  const handleEditOpenChange = (open: boolean) => {
    dispatch(setEditOpen(open));
    if (!open) {
      setFilePendingCrop(null);
      setThumbnailCropOpen(false);
      setSelectedThumbnailFile(null);
    }
  };

  const handleCreateSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    dispatch(setCreateError(null));
    try {
      await createProject({
        title: createForm.title.trim(),
        description: createForm.description.trim() || null,
      }).unwrap();
      handleCreateOpenChange(false);
      await refetch();
    }
    catch (error) {
      dispatch(setCreateError(getFetchErrorMessage(error, "プロジェクトの作成に失敗しました")));
    }
  };

  const handleEditSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeProject) {
      return;
    }
    dispatch(setEditError(null));
    try {
      await updateProject({
        projectId: activeProject.id,
        body: {
          title: editForm.title.trim(),
          description: editForm.description.trim() || null,
        },
      }).unwrap();
      handleEditOpenChange(false);
      await refetch();
    }
    catch (error) {
      dispatch(setEditError(getFetchErrorMessage(error, "更新に失敗しました")));
    }
  };

  const handleTrashClick = (project: Project) => {
    dispatch(setProjectToTrashId(project.id));
  };

  const handleTrashOpenChange = (open: boolean) => {
    if (!open) {
      dispatch(setProjectToTrashId(null));
    }
  };

  const handleTrashConfirm = async () => {
    if (!projectToTrash) {
      return;
    }
    try {
      await updateProject({
        projectId: projectToTrash.id,
        body: { status: "trash" },
      }).unwrap();
      await deleteAutoThumbnail(projectToTrash.id).catch(() => {
        // 端末側キャッシュの削除失敗でゴミ箱移動を失敗扱いにしない。
      });
      await refetch();
      dispatch(setProjectToTrashId(null));
    }
    catch {
      // noop
    }
  };

  const handleRestore = async (project: Project) => {
    try {
      await updateProject({
        projectId: project.id,
        body: { status: "active" },
      }).unwrap();
      await refetch();
    }
    catch {
      // noop
    }
  };

  const handleThumbnailFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    dispatch(setThumbnailError(null));
    const file = event.target.files?.[0];
    if (!file) {
      setSelectedThumbnailFile(null);
      setFilePendingCrop(null);
      return;
    }
    if (file.size > THUMBNAIL_MAX_BYTES) {
      dispatch(setThumbnailError("ファイルサイズは 5MB 以内にしてください"));
      setSelectedThumbnailFile(null);
      setFilePendingCrop(null);
      event.target.value = "";
      return;
    }
    setFilePendingCrop(file);
    setThumbnailCropOpen(true);
    event.target.value = "";
  };

  const uploadThumbnailFile = async (file: File) => {
    if (!activeProject)
      return;
    dispatch(setThumbnailError(null));
    try {
      const result = await uploadThumbnail({
        projectId: activeProject.id,
        file,
      }).unwrap();
      dispatch(setActiveProjectId(result.project.id));
      setSelectedThumbnailFile(null);
      if (thumbnailFileInputRef.current) {
        thumbnailFileInputRef.current.value = "";
      }
      await refetch();
    }
    catch (error) {
      dispatch(setThumbnailError(getFetchErrorMessage(error, "サムネイルのアップロードに失敗しました")));
      setSelectedThumbnailFile(file);
    }
  };

  const handleThumbnailCropComplete = async (croppedFile: File) => {
    setFilePendingCrop(null);
    setThumbnailCropOpen(false);
    await uploadThumbnailFile(croppedFile);
  };

  const handleUploadThumbnail = async () => {
    if (!selectedThumbnailFile)
      return;
    await uploadThumbnailFile(selectedThumbnailFile);
  };

  const handleDeleteThumbnailClick = async () => {
    if (!activeProject) {
      return;
    }
    dispatch(setThumbnailError(null));
    try {
      const result = await deleteThumbnail(activeProject.id).unwrap();
      dispatch(setActiveProjectId(result.project.id));
      await refetch();
    }
    catch (error) {
      dispatch(setThumbnailError(getFetchErrorMessage(error, "サムネイルの削除に失敗しました")));
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">プロジェクト</h1>
          <p className="mt-1 text-muted-foreground">
            動画編集プロジェクトの一覧です。新規作成やゴミ箱への移動はここから行えます。
          </p>
        </div>
        <Dialog open={createOpen} onOpenChange={handleCreateOpenChange}>
          <DialogTrigger asChild>
            <Button type="button" variant="success" className="shrink-0 gap-2">
              <Plus className="size-4" aria-hidden />
              新規作成
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>新規プロジェクト</DialogTitle>
              <DialogDescription>タイトルと概要を入力してください。</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="create-title">タイトル</Label>
                <Input
                  id="create-title"
                  value={createForm.title}
                  onChange={event => dispatch(setCreateForm({ title: event.target.value }))}
                  placeholder="例: 旅行Vlog 2026"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-description">説明</Label>
                <Textarea
                  id="create-description"
                  value={createForm.description}
                  onChange={event => dispatch(setCreateForm({ description: event.target.value }))}
                  placeholder="プロジェクトの概要を記入"
                  rows={3}
                />
              </div>
              {createError && (
                <p className="text-sm text-destructive" role="alert">{createError}</p>
              )}
              <DialogFooter>
                <Button type="submit" variant="primaryAction" disabled={createStatus.isLoading}>
                  {createStatus.isLoading ? "作成中..." : "作成する"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <Input
          type="search"
          placeholder="プロジェクトを検索…"
          value={searchInput}
          onChange={event => dispatch(setProjectsSearchInput(event.target.value))}
          className="max-w-sm"
          aria-label="プロジェクトを検索"
        />
        <div className="flex flex-wrap items-center gap-3">
          <Tabs value={status} onValueChange={handleStatusChange}>
            <TabsList>
              <TabsTrigger value="active">アクティブ</TabsTrigger>
              <TabsTrigger value="trash">ゴミ箱</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="flex flex-wrap gap-2">
            {SORT_OPTIONS.map(option => (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={order === option.value ? "primaryAction" : "outline"}
                onClick={() => handleOrderChange(option.value)}
              >
                {option.label}
              </Button>
            ))}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant={order === "created_at_desc" || order === "created_at_asc" ? "primaryAction" : "outline"}
                  aria-label="作成日順の並び順を選択"
                >
                  作成日順
                  <ChevronDown className="size-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuRadioGroup
                  value={order === "created_at_desc" || order === "created_at_asc" ? order : undefined}
                  onValueChange={value => handleOrderChange(value as ProjectOrder)}
                >
                  <DropdownMenuRadioItem value="created_at_desc">新しい順</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="created_at_asc">古い順</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {hasError && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardHeader>
            <CardTitle className="text-base text-destructive">読み込みに失敗しました</CardTitle>
            <CardDescription className="text-sm text-destructive">
              再読み込みしても解決しない場合は時間をおいて再試行してください。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button type="button" variant="outline" onClick={() => void refetch()}>
              再読み込み
            </Button>
          </CardContent>
        </Card>
      )}

      {isInitialLoading && (
        <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SKELETON_IDS.map(id => (
            <Card key={id} className="overflow-hidden">
              <Skeleton className="aspect-video w-full" />
              <CardHeader className="space-y-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-full" />
              </CardHeader>
              <CardContent className="space-y-2">
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-8 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {showEmpty && (
        <Card className="border-dashed">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
              プロジェクトがありません
            </CardTitle>
            <CardDescription>
              「新規作成」からプロジェクトを作成すると、ここに一覧が表示されます。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button type="button" variant="success" className="gap-2" onClick={() => dispatch(setCreateOpen(true))}>
              <Plus className="size-4" aria-hidden />
              新規作成
            </Button>
          </CardContent>
        </Card>
      )}

      {!isInitialLoading && items.length > 0 && (
        <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map(project => (
            <ProjectCard
              key={project.id}
              project={project}
              onEdit={handleOpenEdit}
              onTrash={handleTrashClick}
              onRestore={handleRestore}
              trashing={updateStatus.isLoading}
            />
          ))}
        </div>
      )}

      <Dialog open={editOpen} onOpenChange={handleEditOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>概要</DialogTitle>
            <DialogDescription>タイトルや説明、サムネイル設定を更新します。</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label>サムネイル</Label>
              {activeProject?.thumbnail_url
                ? (
                    <div className="relative aspect-video w-full max-w-xs overflow-hidden rounded-md border bg-muted">
                      <Image
                        src={activeProject.thumbnail_url}
                        alt=""
                        fill
                        className="object-cover"
                        unoptimized
                      />
                    </div>
                  )
                : (
                    <div className="flex aspect-video w-full max-w-xs items-center justify-center rounded-md border border-dashed bg-muted text-muted-foreground">
                      <span className="text-sm">サムネイル未設定</span>
                    </div>
                  )}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={thumbnailFileInputRef}
                  type="file"
                  accept={THUMBNAIL_ACCEPT}
                  className="sr-only"
                  aria-label="サムネイル画像を選択"
                  onChange={handleThumbnailFileChange}
                />
                <Button
                  type="button"
                  variant="success"
                  size="sm"
                  onClick={() => thumbnailFileInputRef.current?.click()}
                  disabled={uploadThumbnailStatus.isLoading || deleteThumbnailStatus.isLoading}
                >
                  <Upload className="size-4" aria-hidden />
                  画像を選択
                </Button>
                {selectedThumbnailFile && (
                  <>
                    <span className="max-w-[180px] truncate text-sm text-muted-foreground">
                      {selectedThumbnailFile.name}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="primaryAction"
                      disabled={uploadThumbnailStatus.isLoading}
                      onClick={handleUploadThumbnail}
                    >
                      {uploadThumbnailStatus.isLoading ? "アップロード中..." : "アップロード"}
                    </Button>
                  </>
                )}
                {activeProject?.thumbnail_url && (
                  <Button
                    type="button"
                    size="sm"
                    variant="failed"
                    disabled={deleteThumbnailStatus.isLoading}
                    onClick={handleDeleteThumbnailClick}
                  >
                    {deleteThumbnailStatus.isLoading ? "削除中..." : "サムネイルを削除"}
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                JPEG / PNG / WebP / GIF、最大 5MB
              </p>
              {thumbnailError && (
                <p className="text-sm text-destructive" role="alert">{thumbnailError}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-title">タイトル</Label>
              <Input
                id="edit-title"
                value={editForm.title}
                onChange={event => dispatch(setEditForm({ title: event.target.value }))}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-description">説明</Label>
              <Textarea
                id="edit-description"
                value={editForm.description}
                onChange={event => dispatch(setEditForm({ description: event.target.value }))}
                rows={3}
              />
            </div>
            {editError && (
              <p className="text-sm text-destructive" role="alert">{editError}</p>
            )}
            <DialogFooter>
              <Button type="submit" variant="primaryAction" disabled={updateStatus.isLoading}>
                {updateStatus.isLoading ? "更新中..." : "保存する"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ThumbnailCropDialog
        open={thumbnailCropOpen}
        onOpenChange={(open) => {
          setThumbnailCropOpen(open);
          if (!open)
            setFilePendingCrop(null);
        }}
        file={filePendingCrop}
        onCropComplete={handleThumbnailCropComplete}
      />

      <Dialog open={projectToTrash !== null} onOpenChange={handleTrashOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>プロジェクトをゴミ箱に移動</DialogTitle>
            <DialogDescription>
              このプロジェクトをゴミ箱に移動しますか？ゴミ箱に移動したプロジェクトは7日後に自動削除されます。7日以内であれば復元できます。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => dispatch(setProjectToTrashId(null))}>
              キャンセル
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={updateStatus.isLoading}
              onClick={handleTrashConfirm}
            >
              {updateStatus.isLoading ? "移動中..." : "ゴミ箱に移動"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
