"use client";

import type * as React from "react";
import type { TimelineClip } from "../../../types";
import type { WorkspaceFileSnapshot } from "../../workspace/state/workspace-store";

import { ArrowUp, Bot, Check, FilePlus, FileX, Pencil, RotateCcw, User, X } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type ChatProposalFile = {
  path: string
  action: "create" | "update" | "delete"
  content: string
  addedLines: number
  removedLines: number
};

export type ChatProposal = {
  files: ChatProposalFile[]
  explanation: string
  status: "pending" | "accepted" | "rejected"
};

export type ChatMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  timelineSnapshot?: TimelineClip[]
  workspaceSnapshot?: WorkspaceFileSnapshot
  proposal?: ChatProposal
};

export type ChatRestoreSnapshot = {
  timelineSnapshot: TimelineClip[]
  workspaceSnapshot?: WorkspaceFileSnapshot
};

export type EditorChatProps = {
  messages: ChatMessage[]
  onSendMessage: (content: string) => void
  onRestoreSnapshot?: (snapshot: ChatRestoreSnapshot) => void
  onAcceptProposal?: (messageId: string) => void
  onRejectProposal?: (messageId: string) => void
  isLoading?: boolean
};

const CHAT_INPUT_MIN_HEIGHT = 44;
const CHAT_INPUT_MAX_HEIGHT = 200;
const SKIP_REVERT_CONFIRM_KEY = "vodai-skip-revert-confirm";

const PROPOSAL_ACTION_CONFIG: Record<ChatProposalFile["action"], { label: string, badge: string, icon: typeof FilePlus }> = {
  create: { label: "added", badge: "border-green-500/30 bg-green-500/10 text-green-300", icon: FilePlus },
  update: { label: "modified", badge: "border-yellow-500/30 bg-yellow-500/10 text-yellow-300", icon: Pencil },
  delete: { label: "deleted", badge: "border-red-500/30 bg-red-500/10 text-red-300", icon: FileX },
};

const PROPOSAL_STATUS_LABEL: Record<ChatProposal["status"], string> = {
  pending: "確認待ち",
  accepted: "適用済み",
  rejected: "破棄済み",
};

function ProposalPreview({
  messageId,
  proposal,
  onAcceptProposal,
  onRejectProposal,
}: {
  messageId: string
  proposal: ChatProposal
  onAcceptProposal?: (messageId: string) => void
  onRejectProposal?: (messageId: string) => void
}) {
  return (
    <div className="mt-2 flex w-full flex-col gap-2 rounded-lg border border-(--border-default) bg-(--surface-1) p-2.5 text-base">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-(--text-primary)">変更提案</span>
        {proposal.status !== "pending" && (
          <span className="rounded-md border border-(--border-default) px-2 py-1 text-xs font-medium text-(--text-muted)">
            {PROPOSAL_STATUS_LABEL[proposal.status]}
          </span>
        )}
      </div>
      {proposal.explanation && (
        <p className="text-sm wrap-break-word whitespace-pre-wrap text-(--text-secondary)">
          {proposal.explanation}
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        {proposal.files.map((file) => {
          const config = PROPOSAL_ACTION_CONFIG[file.action];
          const Icon = config.icon;
          return (
            <div
              key={file.path}
              className="flex min-h-10 items-center gap-2 rounded-md bg-(--surface-2) px-2.5 py-2"
            >
              <Icon className="size-4 shrink-0 text-(--text-muted)" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-sm text-(--text-secondary)">
                {file.path}
              </span>
              <span className={cn("shrink-0 rounded-md border px-2 py-0.5 text-xs font-medium", config.badge)}>
                {config.label}
              </span>
              <span className="shrink-0 text-sm text-(--text-muted) tabular-nums">
                {`+${file.addedLines} / -${file.removedLines}`}
              </span>
            </div>
          );
        })}
      </div>
      {proposal.status === "pending" && (
        <div className="flex justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="ghost"
            className="min-h-10 gap-2 text-base text-(--text-secondary)"
            onClick={() => onRejectProposal?.(messageId)}
            disabled={!onRejectProposal}
            aria-label="提案を破棄"
          >
            <X className="size-4" aria-hidden />
            破棄
          </Button>
          <Button
            type="button"
            className="min-h-10 gap-2 text-base"
            onClick={() => onAcceptProposal?.(messageId)}
            disabled={!onAcceptProposal}
            aria-label="提案を適用"
          >
            <Check className="size-4" aria-hidden />
            適用
          </Button>
        </div>
      )}
    </div>
  );
}

export const EditorChat = memo(({
  messages,
  onSendMessage,
  onRestoreSnapshot,
  onAcceptProposal,
  onRejectProposal,
  isLoading = false,
}: EditorChatProps) => {
  const [input, setInput] = useState("");
  const [revertTarget, setRevertTarget] = useState<ChatRestoreSnapshot | null>(null);
  // SSR (Suspense fallback) と CSR で値が一致するよう false で初期化し、
  // mount 後に localStorage から読み出す（hydration mismatch 防止）
  const [skipConfirm, setSkipConfirm] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined")
      return;
    // eslint-disable-next-line react-hooks-extra/no-direct-set-state-in-use-effect -- SSR-safe な one-shot read のための意図的な setState
    setSkipConfirm(localStorage.getItem(SKIP_REVERT_CONFIRM_KEY) === "true");
  }, []);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleRevertClick = useCallback((snapshot: ChatRestoreSnapshot) => {
    if (skipConfirm) {
      onRestoreSnapshot?.(snapshot);
    }
    else {
      setRevertTarget(snapshot);
    }
  }, [skipConfirm, onRestoreSnapshot]);

  useEffect(() => {
    const list = listRef.current;
    if (typeof list?.scrollTo === "function") {
      list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
    }
  }, [messages, isLoading]);

  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el)
      return;
    el.style.height = "auto";
    const h = Math.min(CHAT_INPUT_MAX_HEIGHT, Math.max(CHAT_INPUT_MIN_HEIGHT, el.scrollHeight));
    el.style.height = `${h}px`;
  }, []);

  useEffect(() => {
    syncTextareaHeight();
  }, [input, syncTextareaHeight]);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = input.trim();
      if (!trimmed || isLoading)
        return;
      onSendMessage(trimmed);
      setInput("");
      queueMicrotask(() => syncTextareaHeight());
    },
    [input, isLoading, onSendMessage, syncTextareaHeight],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const trimmed = input.trim();
        if (trimmed && !isLoading) {
          onSendMessage(trimmed);
          setInput("");
        }
      }
    },
    [input, isLoading, onSendMessage],
  );

  return (
    <div className="flex h-full flex-col bg-(--surface-0)">
      {/* Messages: ユーザー右・アシスタント左のバブル */}
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto px-3 py-4"
      >
        {messages.length === 0 && !isLoading && (
          <div className="flex flex-col items-center justify-center gap-2 py-12">
            <div className="rounded-full bg-(--surface-2) p-3">
              <Bot className="size-6 text-(--text-muted)" aria-hidden />
            </div>
            <p className="text-center text-sm text-(--text-muted)">
              メッセージを入力して送信
            </p>
            <p className="text-center text-xs text-(--text-muted)">
              Enter で送信 / Shift+Enter で改行
            </p>
          </div>
        )}

        <div className="mx-auto flex max-w-full flex-col gap-4">
          {messages.map(msg => (
            <div
              key={msg.id}
              className={`group/msg flex gap-2 ${msg.role === "user" ? "flex-row-reverse" : ""}`}
            >
              <div
                className={`flex size-7 shrink-0 items-center justify-center rounded-full ${
                  msg.role === "user"
                    ? "bg-(--accent-primary)/20 text-(--accent-primary)"
                    : "bg-(--surface-2) text-(--text-muted)"
                }`}
              >
                {msg.role === "user"
                  ? <User className="size-3.5" aria-hidden />
                  : <Bot className="size-3.5" aria-hidden />}
              </div>
              <div className="flex max-w-[85%] items-center gap-1">
                <div
                  className={`rounded-2xl px-3.5 py-2.5 text-sm ${
                    msg.role === "user"
                      ? "bg-(--accent-primary)/15 text-(--text-primary)"
                      : "bg-(--surface-2) text-(--text-secondary)"
                  }`}
                >
                  <p className="wrap-break-word whitespace-pre-wrap">{msg.content}</p>
                  {msg.role === "assistant" && msg.proposal && (
                    <ProposalPreview
                      messageId={msg.id}
                      proposal={msg.proposal}
                      onAcceptProposal={onAcceptProposal}
                      onRejectProposal={onRejectProposal}
                    />
                  )}
                </div>
                {msg.role === "user" && msg.timelineSnapshot && onRestoreSnapshot && (
                  <button
                    type="button"
                    onClick={() => handleRevertClick({
                      timelineSnapshot: msg.timelineSnapshot!,
                      workspaceSnapshot: msg.workspaceSnapshot,
                    })}
                    className="shrink-0 rounded-md p-1 text-(--text-muted) opacity-0 transition-opacity group-hover/msg:opacity-100 hover:bg-(--surface-2) hover:text-(--text-primary)"
                    aria-label="この時点の編集状態に戻す"
                  >
                    <RotateCcw className="size-3.5" aria-hidden />
                  </button>
                )}
              </div>
            </div>
          ))}

          {isLoading && (
            <div className="flex gap-2">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--surface-2) text-(--text-muted)">
                <Bot className="size-3.5" aria-hidden />
              </div>
              <div className="rounded-2xl bg-(--surface-2) px-3.5 py-2.5">
                <span className="inline-flex gap-1 text-sm text-(--text-muted)">
                  <span className="animate-bounce [animation-delay:0ms]">.</span>
                  <span className="animate-bounce [animation-delay:150ms]">.</span>
                  <span className="animate-bounce [animation-delay:300ms]">.</span>
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Input: Cursor 風コンポーザー（1ブロック＋送信アイコン） */}
      <div className="shrink-0 border-t border-(--border-default) p-3">
        <form
          onSubmit={handleSubmit}
          className="flex items-end gap-0 rounded-xl border border-(--border-default) bg-(--surface-1) shadow-sm focus-within:border-(--border-strong) focus-within:ring-1 focus-within:ring-(--focus-ring)"
        >
          <textarea
            ref={textareaRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="メッセージを入力..."
            rows={1}
            disabled={isLoading}
            style={{ minHeight: CHAT_INPUT_MIN_HEIGHT, maxHeight: CHAT_INPUT_MAX_HEIGHT }}
            className="flex-1 resize-none overflow-y-auto rounded-xl border-0 bg-transparent px-3 py-2.5 text-sm text-(--text-primary) placeholder:text-(--text-muted) focus:ring-0 focus:outline-none disabled:opacity-50"
            aria-label="チャット入力"
          />
          <Button
            type="submit"
            size="icon"
            variant="ghost"
            className="shrink-0 rounded-lg text-(--text-muted) hover:bg-(--hover-overlay) hover:text-(--accent-primary) disabled:opacity-50"
            disabled={isLoading || !input.trim()}
            aria-label="送信"
          >
            <ArrowUp className="size-4" />
          </Button>
        </form>
      </div>

      {/* リバート確認ダイアログ */}
      <Dialog open={revertTarget !== null} onOpenChange={open => !open && setRevertTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>編集状態を復元</DialogTitle>
            <DialogDescription>
              この時点の編集状態に戻しますか？現在の状態は Undo (Ctrl+Z) で復元できます。
            </DialogDescription>
          </DialogHeader>
          <label className="flex items-center gap-2 text-sm text-(--text-muted)">
            <Checkbox
              checked={skipConfirm}
              onCheckedChange={(checked) => {
                const value = checked === true;
                setSkipConfirm(value);
                localStorage.setItem(SKIP_REVERT_CONFIRM_KEY, String(value));
              }}
            />
            今後このポップアップを表示しない
          </label>
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline" size="sm">キャンセル</Button>
            </DialogClose>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (revertTarget) {
                  onRestoreSnapshot?.(revertTarget);
                  setRevertTarget(null);
                }
              }}
            >
              復元する
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
});

EditorChat.displayName = "EditorChat";
