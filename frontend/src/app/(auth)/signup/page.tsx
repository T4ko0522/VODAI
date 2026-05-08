"use client";

import type * as React from "react";

import { ArrowRight, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Ripple } from "@/components/motion/ripple";
import { OAuthButtons } from "@/components/OAuthButtons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setAuth } from "@/features/auth/authSlice";
import { useAppDispatch } from "@/store/hooks";

/** クエリに redirect があればそこへ、なければ "/" へ（相対パスのみ許可） */
function useRedirectTo(): string {
  const searchParams = useSearchParams();
  const r = searchParams.get("redirect");
  if (typeof r !== "string" || !r.startsWith("/") || r.startsWith("//")) {
    return "/";
  }
  return r;
}

type SignupStep = "form" | "verify" | "password";
type SubmitPhase = "idle" | "exiting" | "loading";

function SignupPageContent() {
  const router = useRouter();
  const redirectTo = useRedirectTo();
  const dispatch = useAppDispatch();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);
  const [signupError, setSignupError] = useState("");
  /** form ステップの送信ボタンアニメーション */
  const [submitPhase, setSubmitPhase] = useState<SubmitPhase>("idle");
  /** 登録フロー: form=入力, verify=OTP, password=パスワード設定 */
  const [signupStep, setSignupStep] = useState<SignupStep>("form");
  /** メール送信済みの確認コード入力（6桁・1文字ずつ） */
  const [verifyCodeDigits, setVerifyCodeDigits] = useState<[string, string, string, string, string, string]>(["", "", "", "", "", ""]);
  const [verifyCodeError, setVerifyCodeError] = useState("");
  const [resendMessage, setResendMessage] = useState("");
  const [verifySubmitPhase, setVerifySubmitPhase] = useState<SubmitPhase>("idle");
  /** verify 後に発行される completion_token。password ステップで /signup/complete に渡す */
  const [completionToken, setCompletionToken] = useState("");
  /** password ステップ */
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordSubmitPhase, setPasswordSubmitPhase] = useState<SubmitPhase>("idle");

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
    const hasEmpty = !email.trim() || !username.trim();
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
    setSignupError("");
    setSubmitPhase("exiting");
  }

  /** 右へ抜けるアニメーション終了 → 左からローディング表示へ。ロード完了で確認コード画面へ */
  async function handleExitingAnimationEnd() {
    if (submitPhase !== "exiting") {
      return;
    }
    setSubmitPhase("loading");
    setSignupError("");
    try {
      const response = await fetch("/api/v1/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          username: username.trim(),
        }),
      });
      if (!response.ok) {
        let message = "サインアップに失敗しました";
        try {
          const payload = await response.json();
          if (payload?.message) {
            message = payload.message as string;
          }
        }
        catch {
          // ignore json parse errors
        }
        throw new Error(message);
      }
      setSubmitPhase("idle");
      setSignupStep("verify");
    }
    catch (error) {
      const message = error instanceof Error ? error.message : "サインアップに失敗しました";
      setSignupError(message);
      setSubmitPhase("idle");
    }
  }

  /** 確認コード送信（検証）: バリデーションのみ行い、exiting へ。API は handleVerifyExitingAnimationEnd で実行 */
  function handleVerifySubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = verifyCodeDigits.join("").trim();
    if (code.length !== 6) {
      setVerifyCodeError("確認コードを6桁入力してください");
      return;
    }
    setVerifyCodeError("");
    setResendMessage("");
    setVerifySubmitPhase("exiting");
  }

  /** 認証するボタン: 右へ抜けるアニメーション終了 → loading 表示 → API 呼び出し */
  async function handleVerifyExitingAnimationEnd() {
    if (verifySubmitPhase !== "exiting") {
      return;
    }
    setVerifySubmitPhase("loading");
    const code = verifyCodeDigits.join("").trim();
    try {
      const response = await fetch("/api/v1/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          token: code,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = typeof body?.message === "string"
          ? body.message
          : "認証に失敗しました";
        throw new Error(message);
      }

      const token: unknown = body?.completion_token;
      if (typeof token !== "string" || token.length === 0) {
        throw new Error("認証応答が不正です");
      }
      setCompletionToken(token);
      setSignupStep("password");
    }
    catch (error) {
      const message = error instanceof Error ? error.message : "認証に失敗しました";
      setVerifyCodeError(message);
    }
    finally {
      setVerifySubmitPhase("idle");
    }
  }

  /** 要件: 15文字以上 または 8文字以上かつ数字・小文字を含む */
  const meetsPasswordRequirement = (p: string) =>
    p.length >= 15 || (p.length >= 8 && /\d/.test(p) && /[a-z]/.test(p));

  function handlePasswordSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!password.trim()) {
      setPasswordError("パスワードを入力してください");
      return;
    }
    if (!meetsPasswordRequirement(password)) {
      setPasswordError("パスワードの強度が要件を満たしていません");
      return;
    }
    setPasswordError("");
    setPasswordSubmitPhase("exiting");
  }

  async function handlePasswordExitingAnimationEnd() {
    if (passwordSubmitPhase !== "exiting") {
      return;
    }
    setPasswordSubmitPhase("loading");
    try {
      const response = await fetch("/api/v1/auth/signup/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          completion_token: completionToken,
          password,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = typeof body?.message === "string"
          ? body.message
          : "アカウント作成に失敗しました";
        throw new Error(message);
      }

      if (body?.session?.access_token && body?.user) {
        dispatch(setAuth({
          token: body.session.access_token,
          user: body.user,
          profile: body.profile ?? null,
        }));
      }
      router.replace(redirectTo);
    }
    catch (error) {
      const message = error instanceof Error ? error.message : "アカウント作成に失敗しました";
      setPasswordError(message);
      setPasswordSubmitPhase("idle");
    }
  }

  /** 6桁のうち index 番目を更新（1文字のみ・数字のみ）。ペースト時は複数桁を分割して詰める */
  function setVerifyCodeDigit(index: number, value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 6).split("");
    if (digits.length > 1) {
      const next = [...verifyCodeDigits] as [string, string, string, string, string, string];
      digits.forEach((d, i) => {
        if (index + i < 6) {
          next[index + i] = d;
        }
      });
      setVerifyCodeDigits(next);
      setVerifyCodeError("");
      return;
    }
    const next = [...verifyCodeDigits] as [string, string, string, string, string, string];
    next[index] = value.replace(/\D/g, "").slice(0, 1);
    setVerifyCodeDigits(next);
    setVerifyCodeError("");
  }

  const asteriskClass = (value: string) =>
    showRequiredErrors && !value.trim()
      ? "text-input-error"
      : "text-foreground";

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

      <div
        className={
          signupStep === "verify"
            ? "relative z-10 w-full max-w-xl"
            : "relative z-10 w-full max-w-md"
        }
      >
        {signupStep === "verify"
          ? (
              /* メール確認コード入力画面 */
              <>
                <div className="mb-10 flex flex-col items-center">
                  <h2 className="mt-6 text-center text-3xl font-light tracking-wide">
                    メールアドレスを確認
                  </h2>
                </div>
                <p className="mb-8 text-center text-base font-light text-foreground">
                  <span className="break-all">{email}</span>
                  {" "}
                  に送信した確認コードを入力してください。
                </p>
                <form onSubmit={handleVerifySubmit} noValidate className="mb-8 space-y-8">
                  <div>
                    <div className="flex justify-center gap-3">
                      {([0, 1, 2, 3, 4, 5] as const).map(i => (
                        <Input
                          key={i}
                          id={`verify-code-${i}`}
                          name={`verifyCode-${i}`}
                          type="text"
                          inputMode="numeric"
                          autoComplete={i === 0 ? "one-time-code" : "off"}
                          maxLength={i === 0 ? 6 : 1}
                          value={verifyCodeDigits[i]}
                          onChange={(e) => {
                            const v = e.target.value;
                            setVerifyCodeDigit(i, v);
                            const digits = v.replace(/\D/g, "").slice(0, 6).split("");
                            if (digits.length > 1 && i + digits.length <= 6) {
                              setTimeout(() => document.getElementById(`verify-code-${Math.min(i + digits.length, 5)}`)?.focus(), 0);
                            }
                            else if (digits.length === 1 && i < 5) {
                              setTimeout(() => document.getElementById(`verify-code-${i + 1}`)?.focus(), 0);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Backspace" && !verifyCodeDigits[i] && i > 0) {
                              e.preventDefault();
                              const prev = document.getElementById(`verify-code-${i - 1}`) as HTMLInputElement | null;
                              prev?.focus();
                              requestAnimationFrame(() => prev?.setSelectionRange(prev.value.length, prev.value.length));
                            }
                            else if (e.key === "ArrowLeft" && i > 0) {
                              e.preventDefault();
                              const prev = document.getElementById(`verify-code-${i - 1}`) as HTMLInputElement | null;
                              prev?.focus();
                              requestAnimationFrame(() => prev?.setSelectionRange(prev.value.length, prev.value.length));
                            }
                            else if (e.key === "ArrowRight" && i < 5) {
                              e.preventDefault();
                              const next = document.getElementById(`verify-code-${i + 1}`) as HTMLInputElement | null;
                              next?.focus();
                              requestAnimationFrame(() => next?.setSelectionRange(next.value.length, next.value.length));
                            }
                          }}
                          className="h-16 w-14 shrink-0 p-0 text-center text-[3.5rem] leading-none tabular-nums"
                          aria-label={`確認コード ${i + 1} 桁目`}
                        />
                      ))}
                    </div>
                    {verifyCodeError && (
                      <p className="mt-2 text-center text-sm text-input-error">
                        {verifyCodeError}
                      </p>
                    )}
                    {resendMessage && !verifyCodeError && (
                      <p className="mt-2 text-center text-sm text-primary">
                        {resendMessage}
                      </p>
                    )}
                  </div>
                  <Ripple className="w-full">
                    <Button
                      type="submit"
                      variant="primaryAction"
                      disabled={verifySubmitPhase !== "idle"}
                      className="relative h-12 w-full overflow-hidden text-base"
                    >
                      <span className="inline-flex min-h-5 min-w-0 flex-1 items-center justify-center">
                        <span
                          className={
                            verifySubmitPhase === "exiting"
                              ? "block w-full animate-[slide-out-right_0.4s_cubic-bezier(0.33,1,0.68,1)_forwards]"
                              : verifySubmitPhase === "loading"
                                ? "block w-full translate-x-full"
                                : "block w-full"
                          }
                          onAnimationEnd={handleVerifyExitingAnimationEnd}
                        >
                          認証する
                          {" "}
                          <ArrowRight size={16} className="inline-block align-middle" />
                        </span>
                        <span
                          className={
                            verifySubmitPhase === "loading"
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
                <p className="text-center text-sm font-light text-foreground">
                  コードが届かない場合は
                  {" "}
                  <button
                    type="button"
                    className="text-link hover:opacity-80"
                    onClick={() => {
                      setResendMessage("");
                      setVerifyCodeError("");
                      void (async () => {
                        try {
                          const response = await fetch("/api/v1/auth/resend", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ email: email.trim() }),
                          });
                          if (!response.ok) {
                            let message = "再送信に失敗しました";
                            try {
                              const payload = await response.json();
                              if (payload?.message) {
                                message = payload.message as string;
                              }
                            }
                            catch {
                              // ignore json parse errors
                            }
                            throw new Error(message);
                          }
                          setResendMessage("確認コードを再送信しました");
                        }
                        catch (error) {
                          const message = error instanceof Error ? error.message : "再送信に失敗しました";
                          setVerifyCodeError(message);
                        }
                      })();
                    }}
                  >
                    再送信
                  </button>
                  してください。
                </p>
              </>
            )
          : signupStep === "password"
            ? (
                /* パスワード設定画面（OTP 認証完了後） */
                <>
                  <div className="mb-8 flex flex-col items-center">
                    <h2 className="mt-4 text-center text-2xl font-light tracking-wide">
                      パスワードを設定
                    </h2>
                  </div>
                  <p className="mb-6 text-center text-sm font-light text-foreground">
                    アカウント
                    {" "}
                    <span className="break-all">{email}</span>
                    {" "}
                    のパスワードを設定してください。
                  </p>
                  <form onSubmit={handlePasswordSubmit} noValidate className="space-y-6">
                    {passwordError && (
                      <p className="rounded-md border border-input-error/30 bg-input-error/10 px-3 py-2 text-sm text-input-error" role="alert">
                        {passwordError}
                      </p>
                    )}
                    <div>
                      <Label
                        htmlFor="password"
                        className="mb-2 block text-sm font-light tracking-wide text-foreground"
                      >
                        パスワード
                        <span className="text-foreground">*</span>
                      </Label>
                      <div className="relative">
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
                          aria-label={showPassword ? "パスワードを非表示" : "パスワードを表示"}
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
                                backgroundColor:
                                  i + 1 <= passwordStrength.level
                                    ? segmentColor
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
                      <p className="mt-1 text-xs font-light text-foreground">
                        パスワードの強度は少なくとも 15 文字、または数字と小文字を含む少なくとも 8 文字である必要があります。
                      </p>
                    </div>

                    <Ripple className="w-full">
                      <Button
                        type="submit"
                        variant="primaryAction"
                        disabled={passwordSubmitPhase !== "idle"}
                        className="relative w-full overflow-hidden"
                      >
                        <span className="inline-flex min-h-5 min-w-0 flex-1 items-center justify-center">
                          <span
                            className={
                              passwordSubmitPhase === "exiting"
                                ? "block w-full animate-[slide-out-right_0.4s_cubic-bezier(0.33,1,0.68,1)_forwards]"
                                : passwordSubmitPhase === "loading"
                                  ? "block w-full translate-x-full"
                                  : "block w-full"
                            }
                            onAnimationEnd={handlePasswordExitingAnimationEnd}
                          >
                            アカウントを作成
                            {" "}
                            <ArrowRight size={16} className="inline-block align-middle" />
                          </span>
                          <span
                            className={
                              passwordSubmitPhase === "loading"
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
                </>
              )
            : (
                <>
                  {/* サインアップフォーム */}
                  <div className="mb-8 flex flex-col items-center">
                    <h2 className="mt-4 text-center text-2xl font-light tracking-wide">
                      VODAIにサインアップ
                    </h2>
                  </div>

                  <form onSubmit={handleSubmit} noValidate className="mb-6 space-y-6">
                    {signupError && (
                      <p className="rounded-md border border-input-error/30 bg-input-error/10 px-3 py-2 text-sm text-input-error" role="alert">
                        {signupError}
                      </p>
                    )}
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

                    <Ripple className="w-full">
                      <Button
                        type="submit"
                        variant="primaryAction"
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
                            確認コードを送信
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

                    <OAuthButtons action="signup" redirectParam={redirectTo} />
                  </form>

                  <p className="text-center text-xs font-light text-foreground">
                    アカウントを作成することで、
                    <Link
                      href="/terms"
                      className="text-link hover:opacity-80"
                    >
                      利用規約
                    </Link>
                    に同意したことになります。プライバシーについての詳細は
                    <Link
                      href="/privacy"
                      className="text-link hover:opacity-80"
                    >
                      プライバシーポリシー
                    </Link>
                    をご覧ください。
                  </p>
                </>
              )}
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={null}>
      <SignupPageContent />
    </Suspense>
  );
}
