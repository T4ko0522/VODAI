"use client";
import { skipToken } from "@reduxjs/toolkit/query";
import { ArrowLeftFromLine, Home, Keyboard, LogOut, PanelLeft, Settings, User } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSidebar } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { clearAuth } from "@/features/auth/authSlice";
import { useGetProjectQuery, useUpdateProjectMutation } from "@/features/projects/projectsApi";
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

function withCacheBuster(url: string | null, updatedAt: string | null): string | null {
  if (!url)
    return null;
  if (!updatedAt)
    return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}t=${updatedAt}`;
}

const TITLE_MAX_LENGTH = 120;
const DISPLAY_NAME_MAX_LENGTH = 7;

export type EditorHeaderProps = {
  onShowShortcuts: () => void
};

export const EditorHeader = memo(({
  onShowShortcuts,
}: EditorHeaderProps) => {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { toggleSidebar, open: sidebarOpen } = useSidebar();
  const params = useParams();
  const projectId = typeof params?.projectId === "string" ? params.projectId : undefined;
  const profile = useAppSelector(state => state.auth.profile);
  const user = useAppSelector(state => state.auth.user);
  const baseAvatarUrl = profile?.avatar_url ?? user?.user_metadata?.avatar_url ?? null;
  const avatarUrl = withCacheBuster(baseAvatarUrl, profile?.updated_at ?? null);
  const displayName = profile?.display_name ?? profile?.user_name ?? user?.user_metadata?.name ?? "ユーザー";
  const displayNameShort
    = displayName.length > DISPLAY_NAME_MAX_LENGTH
      ? `${displayName.slice(0, DISPLAY_NAME_MAX_LENGTH)}...`
      : displayName;
  const { data } = useGetProjectQuery(projectId ?? skipToken);

  const handleSignOut = useCallback(async () => {
    try {
      await fetch("/api/v1/auth/signout", { method: "POST", credentials: "include" });
    }
    finally {
      dispatch(clearAuth());
      router.push("/");
    }
  }, [dispatch, router]);
  const [updateProject] = useUpdateProjectMutation();
  const projectTitle = data?.project?.title ?? "Editor";

  const [isEditing, setIsEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(projectTitle);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleShowShortcuts = useCallback(() => {
    setUserMenuOpen(false);
    onShowShortcuts();
  }, [onShowShortcuts]);

  useEffect(() => {
    if (isEditing)
      inputRef.current?.focus();
  }, [isEditing]);

  const startEditing = useCallback(() => {
    setDraftTitle(projectTitle);
    setIsEditing(true);
  }, [projectTitle]);

  const saveTitle = useCallback(() => {
    if (!projectId)
      return;
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== projectTitle) {
      updateProject({ projectId, body: { title: trimmed.slice(0, TITLE_MAX_LENGTH) } });
    }
    setIsEditing(false);
  }, [projectId, draftTitle, projectTitle, updateProject]);

  const cancelEditing = useCallback(() => {
    setDraftTitle(projectTitle);
    setIsEditing(false);
  }, [projectTitle]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter")
        saveTitle();
      if (e.key === "Escape")
        cancelEditing();
    },
    [saveTitle, cancelEditing],
  );

  return (
    <TooltipProvider delayDuration={300}>
      <header className="z-40 flex h-12 shrink-0 items-center justify-between border-b border-(--border-default) bg-(--surface-0) px-4">
        <div className="flex items-center gap-3">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                onClick={toggleSidebar}
                className="inline-flex aspect-square cursor-pointer items-center justify-center rounded-md bg-transparent p-2 text-(--text-tertiary) transition-colors hover:bg-(--hover-overlay) hover:text-white disabled:opacity-50"
              >
                {sidebarOpen
                  ? (
                      <ArrowLeftFromLine className={cn("size-4 shrink-0")} />
                    )
                  : (
                      <PanelLeft className={cn("size-4 shrink-0")} />
                    )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              {sidebarOpen ? "Hide Sidebar" : "Show Sidebar"}
            </TooltipContent>
          </Tooltip>
          {isEditing
            ? (
                <input
                  ref={inputRef}
                  type="text"
                  value={draftTitle}
                  onChange={e => setDraftTitle(e.target.value)}
                  onBlur={saveTitle}
                  onKeyDown={handleKeyDown}
                  maxLength={TITLE_MAX_LENGTH}
                  className="max-w-[280px] min-w-[120px] rounded-sm border border-(--border-emphasis) bg-transparent px-2 py-1 text-sm font-semibold tracking-wide text-white outline-none"
                  aria-label="プロジェクト名"
                />
              )
            : (
                <button
                  type="button"
                  onClick={startEditing}
                  className="max-w-[280px] min-w-[120px] rounded-sm border border-(--border-emphasis) bg-transparent px-2 py-1 text-left text-sm font-semibold tracking-wide text-white transition-colors outline-none hover:border-(--border-strong) hover:bg-(--hover-overlay)"
                  title="クリックして名前を変更"
                >
                  {projectTitle}
                </button>
              )}
        </div>

        <div className="flex items-center gap-2">
          <DropdownMenu modal={false} open={userMenuOpen} onOpenChange={setUserMenuOpen}>
            <DropdownMenuTrigger asChild>
              <div
                className="flex cursor-pointer items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-(--focus-ring) focus-visible:ring-offset-2 focus-visible:ring-offset-(--surface-0)"
                aria-label={displayName}
              >
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0 overflow-hidden rounded-full p-0 text-(--text-tertiary) hover:bg-transparent hover:text-(--text-tertiary)"
                  aria-hidden
                >
                  {avatarUrl
                    ? (
                        <Image
                          src={avatarUrl}
                          alt=""
                          width={32}
                          height={32}
                          className="size-8 rounded-full object-cover"
                          unoptimized
                          aria-hidden
                        />
                      )
                    : (
                        <User className="size-4" aria-hidden />
                      )}
                </Button>
                <span
                  className={cn(
                    "truncate text-sm text-(--text-secondary) transition-[opacity,max-width] duration-300 ease-in-out",
                    userMenuOpen ? "max-w-48 opacity-100" : "max-w-0 opacity-0",
                  )}
                  aria-hidden
                >
                  {displayNameShort}
                </span>
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40" side="bottom">
              <DropdownMenuItem asChild>
                <Link href="/home" className="flex items-center gap-2">
                  <Home className="size-4" />
                  ホーム
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/settings" className="flex items-center gap-2">
                  <Settings className="size-4" />
                  設定
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void handleShowShortcuts()}>
                <Keyboard className="size-4" />
                キーボードショートカット
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void handleSignOut()}>
                <LogOut className="size-4" />
                サインアウト
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
    </TooltipProvider>
  );
});

export default EditorHeader;
