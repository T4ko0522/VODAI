"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

const REDIRECT_SECONDS = 10;

export default function Forbidden() {
  const router = useRouter();
  const [secondsLeft, setSecondsLeft] = useState(REDIRECT_SECONDS);

  // カウントダウンとリダイレクトを 1 つの effect に統合する。
  // 別 effect に分けるとレンダーをまたいで状態と効果が競合する。
  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          router.replace("/signin");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [router]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 px-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <h1 className="text-5xl font-semibold tracking-tight md:text-6xl">
          403 Forbidden
        </h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          認証の有効期限が切れているか、再度サインインしてください。
        </p>
        <p className="text-sm text-muted-foreground">
          {secondsLeft > 0
            ? `${secondsLeft}秒後に自動的にサインインへリダイレクトします。`
            : "リダイレクトしています…"}
        </p>
      </div>
      <Button variant="primaryAction" asChild>
        <Link href="/signin">今すぐサインインへ</Link>
      </Button>
    </div>
  );
}
