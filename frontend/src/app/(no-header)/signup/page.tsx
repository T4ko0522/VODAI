"use client";

import type * as React from "react";

import { ArrowRight, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { GitHubIcon, GoogleIcon } from "@/components/icons/oauth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function SignupPage() {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);
  /** 送信ボタンアニメーション: idle → 右へ抜ける(exiting) → 左から入る(loading) */
  const [submitPhase, setSubmitPhase] = useState<"idle" | "exiting" | "loading">("idle");
  // const router = useRouter();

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
    const hasEmpty = !email.trim() || !password.trim() || !username.trim();
    const emailTrimmed = email.trim();
    const emailInvalid = emailTrimmed.length > 0 && !isValidEmail(emailTrimmed);
    const usernameTrimmed = username.trim();
    const usernameTooShort = usernameTrimmed.length > 0 && usernameTrimmed.length < 3;
    const usernameTooLong = username.length > 20;
    if (hasEmpty || emailInvalid || usernameTooShort || usernameTooLong) {
      setShowRequiredErrors(true);
      return;
    }
    setShowRequiredErrors(false);
    setSubmitPhase("exiting");
  }

  /** 右へ抜けるアニメーション終了 → 左からローディング表示へ */
  function handleExitingAnimationEnd() {
    if (submitPhase !== "exiting") {
      return;
    }
    setSubmitPhase("loading");
    // TODO: サインアップ API 呼び出し。完了時に setSubmitPhase("idle");
    setTimeout(() => {
      // setSubmitPhase("idle");
    }, 2000);
  }

  const asteriskClass = (value: string) =>
    showRequiredErrors && !value.trim()
      ? "text-input-error"
      : "text-foreground";

  /** 要件: 15文字以上 または 8文字以上かつ数字・小文字を含む */
  const meetsPasswordRequirement = (p: string) =>
    p.length >= 15 || (p.length >= 8 && /\d/.test(p) && /[a-z]/.test(p));

  /** パスワード強度: 0=未入力, 1=弱い, 2=やや弱い, 3=普通, 4=強い */
  function getPasswordStrength(p: string): { level: 0 | 1 | 2 | 3 | 4, label: string } {
    if (!p.length) {
      return { level: 0, label: "未入力" };
    }
    const hasLower = /[a-z]/.test(p);
    const hasNumber = /\d/.test(p);
    const meets = meetsPasswordRequirement(p);
    if (!meets) {
      return { level: 1, label: "弱い" };
    }
    if (p.length >= 8 && hasNumber && hasLower && p.length < 15) {
      return { level: 2, label: "やや弱い" };
    }
    if (p.length >= 15 && (!hasNumber || !hasLower)) {
      return { level: 3, label: "普通" };
    }
    return { level: 4, label: "強い" };
  }

  const passwordStrength = getPasswordStrength(password);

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
        {/* サインアップフォーム */}
        <div className="mb-8 flex flex-col items-center">
          <h2 className="mt-4 text-center text-2xl font-light tracking-wide">
            VODAIに登録
          </h2>
        </div>

        {/* 通常のサインアップフォーム（上部に配置） */}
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
              <div className="mr-2">
              </div>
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
              <div className="mr-2">
              </div>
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
            </div>
            <div className="mt-2 space-y-1">
              <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
                {[1, 2, 3, 4].map(n => (
                  <div
                    key={n}
                    className="h-full flex-1 transition-colors"
                    style={{
                      backgroundColor:
                        n <= passwordStrength.level
                          ? passwordStrength.level === 1
                            ? "var(--input-error)"
                            : passwordStrength.level === 2
                              ? "var(--chart-4)"
                              : passwordStrength.level === 3
                                ? "var(--primary)"
                                : "var(--chart-2)"
                          : "transparent",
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
            <p className="mt-1 text-xs font-light text-foreground">
              パスワードの強度は少なくとも 15 文字、または数字と小文字を含む少なくとも 8 文字である必要があります。
            </p>
          </div>

          <div>
            <Label
              htmlFor="username"
              className="mb-2 block text-sm font-light tracking-wide text-foreground"
            >
              ユーザーネーム
              <span className={asteriskClass(username)}>*</span>
            </Label>
            <div className="flex">
              <div className="mr-2">
              </div>
              <Input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                required
                placeholder="username"
                value={username}
                onChange={e => setUsername(e.target.value)}
              />
            </div>
            {showRequiredErrors && !username.trim() && (
              <p className="mt-1 text-xs text-input-error">
                このフィールドを入力してください
              </p>
            )}
            {username.trim().length > 0 && username.trim().length < 3 && (
              <p className="mt-1 text-xs text-input-error">
                ユーザー名は3文字以上で入力してください
              </p>
            )}
            {username.length > 20 && (
              <p className="mt-1 text-xs text-input-error">
                ユーザー名は20文字以内で入力してください
              </p>
            )}
            <p className="mt-1 text-xs font-light text-foreground">
              ユーザー名には英数字とハイフンが使用できます。3文字以上20文字以内です。
            </p>
          </div>

          <Button
            type="submit"
            disabled={submitPhase !== "idle"}
            className="relative w-full overflow-hidden"
          >
            <span className="inline-flex min-h-5 min-w-0 flex-1 items-center justify-center">
              {/* レイヤ1: アカウントを作成 → クリックで右へ抜ける (easeOutCubic)。loading 中は右に隠したまま */}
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
                アカウントを作成
                {" "}
                <ArrowRight size={16} className="inline-block align-middle" />
              </span>
              {/* レイヤ2: 左から入る 処理中... (easeOutCubic) */}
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
            <Button type="button" variant="outline" className="w-full">
              <GoogleIcon className="mr-2 size-5" />
              Googleでサインアップ
            </Button>
            <Button type="button" variant="outline" className="w-full">
              <GitHubIcon className="mr-2 size-5" />
              GitHubでサインアップ
            </Button>
          </div>
        </form>

        <p className="text-center text-xs font-light text-foreground">
          アカウントを作成することで、
          <Link
            href="/terms"
            className="text-primary/80 hover:text-primary"
          >
            利用規約
          </Link>
          に同意したことになります。プライバシーについての詳細は
          <Link
            href="/privacy"
            className="text-primary/80 hover:text-primary"
          >
            プライバシーポリシー
          </Link>
          をご覧ください。
        </p>
      </div>
    </div>
  );
}
