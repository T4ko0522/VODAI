"use client";

import type * as React from "react";

import { ArrowRight, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Ripple } from "@/components/motion/ripple";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function parseHashParams(): { access_token: string | null, refresh_token: string | null } {
  if (typeof window === "undefined") {
    return { access_token: null, refresh_token: null };
  }
  const hash = window.location.hash.substring(1); // '#' を削除
  const params = new URLSearchParams(hash);
  return {
    access_token: params.get("access_token"),
    refresh_token: params.get("refresh_token"),
  };
}

export default function ResetPasswordPage() {
  const [invalidLinkDetected, setInvalidLinkDetected] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);
  const [resetError, setResetError] = useState("");
  const [done, setDone] = useState(false);
  const [submitPhase, setSubmitPhase] = useState<"idle" | "exiting" | "loading">("idle");

  const meetsPasswordRequirement = (p: string) =>
    p.length >= 15 || (p.length >= 8 && /\d/.test(p) && /[a-z]/.test(p));

  function getPasswordStrength(p: string): { level: 0 | 1 | 2 | 3 | 4, label: string } {
    if (!p.length)
      return { level: 0, label: "未入力" };
    const hasLower = /[a-z]/.test(p);
    const hasNumber = /\d/.test(p);
    const meets = meetsPasswordRequirement(p);
    if (!meets)
      return { level: 1, label: "弱い" };
    if (p.length >= 8 && hasNumber && hasLower && p.length < 15)
      return { level: 2, label: "やや弱い" };
    if (p.length >= 15 && (!hasNumber || !hasLower))
      return { level: 3, label: "普通" };
    return { level: 4, label: "強い" };
  }

  const passwordStrength = getPasswordStrength(password);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const hasEmpty = !password.trim() || !confirmPassword.trim();
    const passwordInvalid = password.trim().length > 0 && !meetsPasswordRequirement(password);
    const mismatch = confirmPassword.trim().length > 0 && password !== confirmPassword;
    if (hasEmpty || passwordInvalid || mismatch) {
      setShowRequiredErrors(true);
      return;
    }
    setShowRequiredErrors(false);
    setResetError("");
    setSubmitPhase("exiting");
  }

  async function handleExitingAnimationEnd() {
    if (submitPhase !== "exiting") {
      return;
    }
    setSubmitPhase("loading");
    setResetError("");

    const { access_token, refresh_token } = parseHashParams();
    if (!access_token || !refresh_token) {
      setInvalidLinkDetected(true);
      setResetError("無効なリセットリンクです。再度パスワードリセットをリクエストしてください。");
      setSubmitPhase("idle");
      return;
    }

    try {
      const res = await fetch("/api/v1/auth/password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          access_token,
          refresh_token,
          password: password.trim(),
        }),
      });

      const body = await res.json().catch(() => ({}));

      if (!res.ok) {
        const message = typeof body?.message === "string"
          ? body.message
          : "パスワードのリセットに失敗しました。リンクが無効か期限切れの可能性があります。";
        setResetError(message);
        setSubmitPhase("idle");
        return;
      }

      setSubmitPhase("idle");
      setDone(true);
    }
    catch {
      setResetError("パスワードのリセットに失敗しました。しばらく時間をおいて再度お試しください。");
      setSubmitPhase("idle");
    }
  }

  const asteriskClass = (value: string) =>
    showRequiredErrors && !value.trim() ? "text-input-error" : "text-foreground";

  if (invalidLinkDetected) {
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
        <div className="relative z-10 w-full max-w-md text-center">
          <h2 className="mb-4 text-2xl font-light tracking-wide">
            無効なリンクです
          </h2>
          <p className="mb-6 text-sm font-light text-foreground">
            パスワードリセットのリンクが無効か、期限切れです。再度リセットをリクエストしてください。
          </p>
          <Link href="/forgot-password" className="text-link hover:opacity-80">
            パスワードをリセット
          </Link>
        </div>
      </div>
    );
  }

  if (done) {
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
              パスワードを変更しました
            </h2>
          </div>
          <p className="mb-8 text-center text-sm font-light text-foreground">
            新しいパスワードでサインインできます。
          </p>
          <div className="flex justify-center">
            <Link href="/signin">
              <Button className="bg-link text-white hover:bg-link hover:opacity-90">
                サインインする
              </Button>
            </Link>
          </div>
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
            新しいパスワードを設定
          </h2>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mb-6 space-y-6">
          <div>
            <Label
              htmlFor="password"
              className="mb-2 block text-sm font-light tracking-wide text-foreground"
            >
              新しいパスワード
              <span className={asteriskClass(password)}>*</span>
            </Label>
            <div className="relative flex-1">
              <Input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                placeholder="Password"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="absolute top-1/2 right-3 -translate-y-1/2 text-foreground hover:opacity-80"
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <div className="mt-2 space-y-1">
              <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
                {[
                  "var(--input-error)",
                  "oklch(0.72 0.16 55)",
                  "var(--link)",
                  "oklch(0.55 0.18 145)",
                ].map((segmentColor, i) => (
                  <div
                    key={segmentColor}
                    className="h-full flex-1 transition-colors"
                    style={{
                      backgroundColor: i + 1 <= passwordStrength.level ? segmentColor : "transparent",
                    }}
                  />
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                パスワードの強度:
                {" "}
                {passwordStrength.label}
              </p>
            </div>
            {showRequiredErrors && !password.trim() && (
              <p className="mt-1 text-xs text-input-error">
                このフィールドを入力してください
              </p>
            )}
            {password.trim().length > 0 && !meetsPasswordRequirement(password) && (
              <p className="mt-1 text-xs text-input-error">
                15文字以上、または8文字以上で数字と小文字を含めてください
              </p>
            )}
          </div>

          <div>
            <Label
              htmlFor="confirmPassword"
              className="mb-2 block text-sm font-light tracking-wide text-foreground"
            >
              新しいパスワード（確認）
              <span className={asteriskClass(confirmPassword)}>*</span>
            </Label>
            <div className="relative flex-1">
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                placeholder="Password (confirm)"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
              />
              <button
                type="button"
                className="absolute top-1/2 right-3 -translate-y-1/2 text-foreground hover:opacity-80"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              >
                {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {showRequiredErrors && !confirmPassword.trim() && (
              <p className="mt-1 text-xs text-input-error">
                このフィールドを入力してください
              </p>
            )}
            {confirmPassword.trim().length > 0 && password !== confirmPassword && (
              <p className="mt-1 text-xs text-input-error">
                パスワードが一致しません
              </p>
            )}
          </div>

          {resetError && (
            <p className="text-center text-sm text-input-error" role="alert">
              {resetError}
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
                  パスワードを変更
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
