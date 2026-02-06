"use client";

import type * as React from "react";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Ripple } from "@/components/motion/ripple";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [sent, setSent] = useState(false);
  const [submitPhase, setSubmitPhase] = useState<"idle" | "exiting" | "loading">("idle");

  const isValidEmail = (value: string) => {
    const s = value.trim();
    if (!s) {
      return false;
    }
    const atIndex = s.indexOf("@");
    if (atIndex <= 0 || atIndex !== s.lastIndexOf("@")) {
      return false;
    }
    const domain = s.slice(atIndex + 1);
    const dotIndex = domain.lastIndexOf(".");
    return dotIndex > 0 && domain.length - dotIndex >= 2;
  };

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const emailTrimmed = email.trim();
    const hasEmpty = !emailTrimmed;
    const emailInvalid = emailTrimmed.length > 0 && !isValidEmail(emailTrimmed);
    if (hasEmpty || emailInvalid) {
      setShowRequiredErrors(true);
      return;
    }
    setShowRequiredErrors(false);
    setRequestError("");
    setSubmitPhase("exiting");
  }

  async function handleExitingAnimationEnd() {
    if (submitPhase !== "exiting") {
      return;
    }
    setSubmitPhase("loading");
    setRequestError("");

    try {
      const res = await fetch("/api/v1/auth/password/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
        }),
      });

      const body = await res.json().catch(() => ({}));

      if (!res.ok) {
        const message = typeof body?.message === "string"
          ? body.message
          : "パスワードリセットメールの送信に失敗しました。メールアドレスを確認してください。";
        setRequestError(message);
        setSubmitPhase("idle");
        return;
      }

      setSubmitPhase("idle");
      setSent(true);
    }
    catch {
      setRequestError("パスワードリセットメールの送信に失敗しました。しばらく時間をおいて再度お試しください。");
      setSubmitPhase("idle");
    }
  }

  const asteriskClass = (value: string) =>
    showRequiredErrors && !value.trim() ? "text-input-error" : "text-foreground";

  if (sent) {
    return (
      <div className="relative flex min-h-screen items-center justify-center p-6">
        <div className="pointer-events-none fixed inset-0" aria-hidden>
          <div
            className="absolute top-8 left-8 size-56 md:size-72"
            style={{ animation: "float 8s ease-in-out infinite" }}
          >
            <div className="auth-hero-orb size-full rounded-full" />
          </div>
          <div
            className="absolute right-8 bottom-8 size-40 md:size-52"
            style={{ animation: "float 6s ease-in-out -2s infinite" }}
          >
            <div className="auth-hero-orb size-full rounded-full" />
          </div>
        </div>

        <div className="relative z-10 w-full max-w-md">
          <div className="mb-8 flex flex-col items-center">
            <h2 className="mt-4 text-center text-2xl font-light tracking-wide">
              メールを送信しました
            </h2>
          </div>
          <p className="mb-8 text-center text-sm font-light text-foreground">
            ご登録のメールアドレスにパスワードリセット用のリンクを送信しました。メールをご確認ください。
          </p>
          <p className="text-center text-xs font-light text-foreground">
            <Link href="/signin" className="text-link hover:opacity-80">
              サインインへ戻る
            </Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center p-6">
      <div className="pointer-events-none fixed inset-0" aria-hidden>
        <div
          className="absolute top-8 left-8 size-56 md:size-72"
          style={{ animation: "float 8s ease-in-out infinite" }}
        >
          <div className="auth-hero-orb size-full rounded-full" />
        </div>
        <div
          className="absolute right-8 bottom-8 size-40 md:size-52"
          style={{ animation: "float 6s ease-in-out -2s infinite" }}
        >
          <div className="auth-hero-orb size-full rounded-full" />
        </div>
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 flex flex-col items-center">
          <h2 className="mt-4 text-center text-2xl font-light tracking-wide">
            パスワードをリセット
          </h2>
        </div>
        <p className="mb-6 text-center text-sm font-light text-foreground">
          登録済みのメールアドレスを入力してください。リセット用のリンクをお送りします。
        </p>

        <form onSubmit={handleSubmit} noValidate className="mb-6 space-y-6">
          <div>
            <Label
              htmlFor="email"
              className="mb-2 block text-sm font-light tracking-wide text-foreground"
            >
              メールアドレス
              <span className={asteriskClass(email)}>*</span>
            </Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="Email"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
            {showRequiredErrors && !email.trim() && (
              <p className="mt-1 text-xs text-input-error">
                このフィールドを入力してください
              </p>
            )}
            {email.trim().length > 0 && !isValidEmail(email) && (
              <p className="mt-1 text-xs text-input-error">
                有効なメールアドレスを入力してください
              </p>
            )}
          </div>

          {requestError && (
            <p className="text-center text-sm text-input-error" role="alert">
              {requestError}
            </p>
          )}

          <Ripple className="w-full">
            <Button
              type="submit"
              disabled={submitPhase !== "idle"}
              className="relative w-full overflow-hidden bg-link text-white hover:bg-link hover:opacity-90"
            >
              <span className="inline-flex min-h-5 min-w-0 flex-1 items-center justify-center">
                <span
                  className={
                    submitPhase === "exiting"
                      ? "block w-full animate-[slide-out-right_0.4s_cubic-bezier(0.33,1,0.68,1)_forwards]"
                      : submitPhase === "loading"
                        ? "block w-full translate-x-full"
                        : "block w-full"
                  }
                  onAnimationEnd={handleExitingAnimationEnd}
                >
                  送信する
                  {" "}
                  <ArrowRight size={16} className="inline-block align-middle" />
                </span>
                <span
                  className={
                    submitPhase === "loading"
                      ? "absolute inset-0 flex w-full animate-[slide-in-from-left_0.4s_cubic-bezier(0.33,1,0.68,1)_forwards] items-center justify-center"
                      : "absolute inset-0 flex w-full -translate-x-full items-center justify-center"
                  }
                >
                  <span className="mr-2 animate-spin">⟳</span>
                  処理中...
                </span>
              </span>
            </Button>
          </Ripple>
        </form>

        <p className="text-center text-xs font-light text-foreground">
          <Link href="/signin" className="text-link hover:opacity-80">
            サインインへ戻る
          </Link>
        </p>
      </div>
    </div>
  );
}
