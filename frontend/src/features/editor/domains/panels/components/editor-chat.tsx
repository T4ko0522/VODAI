"use client";

import type * as React from "react";
import type { TimelineClip } from "../../../types";

import { ArrowUp, Bot, Check, RotateCcw, Undo2, User, X } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type ChatMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  timelineSnapshot?: TimelineClip[]
  codegenJobId?: string
  assistantMessageId?: string
  feedbackDecision?: "accept" | "reject" | "implicit_reject"
  /** 採用後 10 秒間だけ Undo UI を出すための短命な表示フラグ */
  isUndoAvailable?: boolean
};

export type EditorChatProps = {
  messages: ChatMessage[]
  onSendMessage: (content: string) => void
  onAccept: (message: ChatMessage) => void
  onReject: (message: ChatMessage) => void
  onUndo: (message: ChatMessage) => void
  onRestoreSnapshot?: (snapshot: TimelineClip[]) => void
  isLoading?: boolean
};

const CHAT_INPUT_MIN_HEIGHT = 44;
const CHAT_INPUT_MAX_HEIGHT = 200;
const SKIP_REVERT_CONFIRM_KEY = "vodai-skip-revert-confirm";

export const EditorChat = memo(({
  messages,
  onSendMessage,
  onAccept,
  onReject,
  onUndo,
  onRestoreSnapshot,
  isLoading = false,
}: EditorChatProps) => {
  const [input, setInput] = useState("");
  const [revertTarget, setRevertTarget] = useState<TimelineClip[] | null>(null);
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

  const handleRevertClick = useCallback((snapshot: TimelineClip[]) => {
    if (skipConfirm) {
      onRestoreSnapshot?.(snapshot);
    }
    else {
      setRevertTarget(snapshot);
    }
  }, [skipConfirm, onRestoreSnapshot]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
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
          {messages.map((msg) => {
            const canShowFeedbackActions = msg.role === "assistant" && msg.assistantMessageId != null && msg.feedbackDecision == null;
            const canShowUndo = msg.role === "assistant" && msg.feedbackDecision === "accept" && msg.isUndoAvailable === true;
            return (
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
                  <div className={`flex min-w-0 flex-col gap-2 ${msg.role === "user" ? "items-end" : "items-start"}`}>
                    <div
                      className={`rounded-2xl px-3.5 py-2.5 text-sm ${
                        msg.role === "user"
                          ? "bg-(--accent-primary)/15 text-(--text-primary)"
                          : "bg-(--surface-2) text-(--text-secondary)"
                      }`}
                    >
                      <p className="wrap-break-word whitespace-pre-wrap">{msg.content}</p>
                    </div>

                    {canShowFeedbackActions && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1.5 px-3 text-base"
                          onClick={() => onAccept(msg)}
                          aria-label="このコード提案を採用"
                        >
                          <Check className="size-4" aria-hidden />
                          採用
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1.5 px-3 text-base"
                          onClick={() => onReject(msg)}
                          aria-label="このコード提案を却下"
                        >
                          <X className="size-4" aria-hidden />
                          却下
                        </Button>
                      </div>
                    )}

                    {canShowUndo && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-9 gap-1.5 px-3 text-base"
                        onClick={() => onUndo(msg)}
                        aria-label="採用したコード提案を取り消す"
                      >
                        <Undo2 className="size-4" aria-hidden />
                        取り消す
                      </Button>
                    )}

                    {msg.role === "assistant" && msg.feedbackDecision === "reject" && (
                      <p className="text-sm text-(--text-muted)">却下済み</p>
                    )}
                    {msg.role === "assistant" && msg.feedbackDecision === "implicit_reject" && (
                      <p className="text-sm text-(--text-muted)">取り消し済み</p>
                    )}
                  </div>
                  {msg.role === "user" && msg.timelineSnapshot && onRestoreSnapshot && (
                    <button
                      type="button"
                      onClick={() => handleRevertClick(msg.timelineSnapshot!)}
                      className="shrink-0 rounded-md p-1 text-(--text-muted) opacity-0 transition-opacity group-hover/msg:opacity-100 hover:bg-(--surface-2) hover:text-(--text-primary)"
                      aria-label="この時点のタイムラインに戻す"
                    >
                      <RotateCcw className="size-3.5" aria-hidden />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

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
            <DialogTitle>タイムラインを復元</DialogTitle>
            <DialogDescription>
              この時点のタイムライン状態に戻しますか？現在の状態は Undo (Ctrl+Z) で復元できます。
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
