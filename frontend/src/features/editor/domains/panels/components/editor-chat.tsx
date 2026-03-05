"use client";

import type * as React from "react";
import { ArrowUp, Bot, MessageSquare, User } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export type ChatMessage = {
  id: string
  role: "user" | "assistant"
  content: string
};

export type EditorChatProps = {
  messages: ChatMessage[]
  onSendMessage: (content: string) => void
  isLoading?: boolean
  onClose?: () => void
};

const CHAT_INPUT_MIN_HEIGHT = 44;
const CHAT_INPUT_MAX_HEIGHT = 200;

export const EditorChat = memo(({
  messages,
  onSendMessage,
  isLoading = false,
  onClose,
}: EditorChatProps) => {
  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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
      {/* Header: Cursor 風ミニマル */}
      <div className="flex shrink-0 items-center justify-between border-b border-(--border-default) px-3 py-2.5">
        <div className="flex items-center gap-2">
          <MessageSquare className="size-4 text-(--text-muted)" aria-hidden />
          <span className="text-xs font-medium text-(--text-secondary)">
            Chat
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-(--text-muted) transition-colors hover:bg-(--hover-overlay) hover:text-(--text-primary)"
            aria-label="チャットを閉じる"
          >
            <span className="text-base leading-none">×</span>
          </button>
        )}
      </div>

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
              className={`flex gap-2 ${msg.role === "user" ? "flex-row-reverse" : ""}`}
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
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${
                  msg.role === "user"
                    ? "bg-(--accent-primary)/15 text-(--text-primary)"
                    : "bg-(--surface-2) text-(--text-secondary)"
                }`}
              >
                <p className="wrap-break-word whitespace-pre-wrap">{msg.content}</p>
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
    </div>
  );
});

EditorChat.displayName = "EditorChat";
