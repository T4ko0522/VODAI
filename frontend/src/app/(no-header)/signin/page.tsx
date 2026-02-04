"use client";

import type * as React from "react";

import { ArrowRight, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { GitHubIcon, GoogleIcon } from "@/components/icons/oauth";
import { Ripple } from "@/components/motion/ripple";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setAuth } from "@/features/auth/authSlice";
import { useAppDispatch } from "@/store/hooks";

export default function SigninPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  /** クエリに redirect があればそこへ、なければ "/" へ（相対パスのみ許可） */
  const redirectTo = (() => {
    const r = searchParams.get("redirect");
    if (typeof r !== "string" || !r.startsWith("/") || r.startsWith("//")) {
      return "/";
    }
    return r;
  })();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);
  const [signinError, setSigninError] = useState("");
  /** 送信ボタンアニメーション: idle → 右へ抜ける(exiting) → 左から入る(loading) */
  const [submitPhase, setSubmitPhase] = useState<"idle" | "exiting" | "loading">("idle");

  /** メールアドレス形式の検証（ローカル@ドメイン.トップレベル） */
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
    const hasEmpty = !email.trim() || !password.trim();
    const emailTrimmed = email.trim();
    const emailInvalid = emailTrimmed.length > 0 && !isValidEmail(emailTrimmed);
    if (hasEmpty || emailInvalid) {
      setShowRequiredErrors(true);
      return;
    }
    setShowRequiredErrors(false);
    setSigninError("");
    setSubmitPhase("exiting");
  }

  /** 右へ抜けるアニメーション終了 → 左からローディング表示へ → API 呼び出し */
  async function handleExitingAnimationEnd() {
    if (submitPhase !== "exiting") {
      return;
    }
    setSubmitPhase("loading");

    const res = await fetch("/api/v1/auth/signin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: email.trim(),
        password,
      }),
    });

    const body = await res.json().catch(() => ({}));

    if (!res.ok) {
      const message = typeof body?.message === "string"
        ? body.message
        : "サインインに失敗しました。メールアドレスとパスワードを確認してください。";
      setSigninError(message);
      setSubmitPhase("idle");
      return;
    }

    // Redux に認証状態を保存
    if (body.session?.access_token && body.user) {
      dispatch(setAuth({
        token: body.session.access_token,
        user: body.user,
        profile: body.profile ?? null,
      }));
    }

    router.replace(redirectTo);
  }

  const asteriskClass = (value: string) =>
    showRequiredErrors && !value.trim()
      ? "text-input-error"
      : "text-foreground";

  return (
    <div className="relative flex min-h-screen items-center justify-center p-6">
      {/* イラスト（画面全体に配置・アニメーション） */}
      <div className="pointer-events-none fixed inset-0" aria-hidden>
        <div
          className="absolute bottom-8 left-8 size-56 md:size-72"
          style={{ animation: "float 8s ease-in-out infinite" }}
        >
          <div className="
            size-full rounded-full bg-linear-to-r from-primary/30
            to-primary/20 backdrop-blur-md
          "
          />
        </div>
        <div
          className="absolute top-8 right-8 size-40 md:size-52"
          style={{ animation: "float 6s ease-in-out -2s infinite" }}
        >
          <div className="
            size-full rounded-full bg-linear-to-r from-primary/25
            to-primary/15 backdrop-blur-md
          "
          />
        </div>
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 flex flex-col items-center">
          <h2 className="mt-4 text-center text-2xl font-light tracking-wide">
            VODAIにサインイン
          </h2>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mb-6 space-y-6">
          <div>
            <Label
              htmlFor="email"
              className="mb-2 block text-sm font-light tracking-wide text-foreground"
            >
              メールアドレス
              <span className={asteriskClass(email)}>*</span>
            </Label>
            <div className="flex">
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
            </div>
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

          <div>
            <Label
              htmlFor="password"
              className="mb-2 block text-sm font-light tracking-wide text-foreground"
            >
              パスワード
              <span className={asteriskClass(password)}>*</span>
            </Label>
            <div className="flex">
              <div className="relative flex-1">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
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
            </div>
            {showRequiredErrors && !password.trim() && (
              <p className="mt-1 text-xs text-input-error">
                このフィールドを入力してください
              </p>
            )}
          </div>

          {signinError && (
            <p className="text-center text-sm text-input-error" role="alert">
              {signinError}
            </p>
          )}

          <Ripple className="w-full">
            <Button
              type="submit"
              disabled={submitPhase !== "idle"}
              className="relative w-full overflow-hidden"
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
                  サインイン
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

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-2 text-xs text-muted-foreground">
                または
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Ripple className="w-full">
              <Button type="button" variant="outline" className="w-full">
                <GoogleIcon className="mr-2 size-5" />
                Googleでサインイン
              </Button>
            </Ripple>
            <Ripple className="w-full">
              <Button type="button" variant="outline" className="w-full">
                <GitHubIcon className="mr-2 size-5" />
                GitHubでサインイン
              </Button>
            </Ripple>
          </div>
        </form>

        <p className="text-center text-xs font-light text-foreground">
          アカウントをお持ちでない方は
          <Link
            href="/signup"
            className="text-primary/80 hover:text-primary"
          >
            新規登録
          </Link>
          してください。
        </p>
      </div>
    </div>
  );
}
