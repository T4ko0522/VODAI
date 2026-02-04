"use client";

import { useSearchParams } from "next/navigation";
import { GitHubIcon, GoogleIcon } from "@/components/icons";
import { Ripple } from "@/components/motion/ripple";
import { Button } from "@/components/ui/button";

const OAUTH_START = {
  google: "/api/v1/auth/oauth/google",
  github: "/api/v1/auth/oauth/github",
} as const;

/** リダイレクト先として許可するパスのみ返す（相対パス・// 禁止） */
function useRedirectParam(): string {
  const r = useSearchParams().get("redirect");
  if (typeof r !== "string" || !r.startsWith("/") || r.startsWith("//")) {
    return "/";
  }
  return r;
}

type OAuthAction = "signin" | "signup";

const LABELS: Record<OAuthAction, { google: string, github: string }> = {
  signin: { google: "Googleでサインイン", github: "GitHubでサインイン" },
  signup: { google: "Googleでサインアップ", github: "GitHubでサインアップ" },
};

type OAuthButtonsProps = {
  /** ボタンラベルに使う文言（サインイン / サインアップ） */
  action?: OAuthAction
};

export function OAuthButtons({ action = "signin" }: OAuthButtonsProps) {
  const labels = LABELS[action];
  const redirectParam = useRedirectParam();

  return (
    <>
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
          <Button variant="outline" className="w-full" asChild>
            <a href={`${OAUTH_START.google}?redirect=${encodeURIComponent(redirectParam)}`}>
              <GoogleIcon className="mr-2 size-5" />
              {labels.google}
            </a>
          </Button>
        </Ripple>
        <Ripple className="w-full">
          <Button variant="outline" className="w-full" asChild>
            <a href={`${OAUTH_START.github}?redirect=${encodeURIComponent(redirectParam)}`}>
              <GitHubIcon className="mr-2 size-5" />
              {labels.github}
            </a>
          </Button>
        </Ripple>
      </div>
    </>
  );
}
