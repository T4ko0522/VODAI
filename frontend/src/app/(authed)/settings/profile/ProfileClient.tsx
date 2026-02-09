"use client";

import { Camera } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setProfile } from "@/features/auth/authSlice";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { AvatarCropDialog } from "./AvatarCropDialog";

const PLAN_LABELS: Record<string, string> = {
  free: "Free",
  pro: "Pro",
  enterprise: "Enterprise",
};

function withCacheBuster(url: string | null, updatedAt: string | null): string | null {
  if (!url || !updatedAt) {
    return url;
  }
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("t", updatedAt);
    return parsed.toString();
  }
  catch {
    return `${url}${url.includes("?") ? "&" : "?"}t=${encodeURIComponent(updatedAt)}`;
  }
}

export function ProfileClient() {
  const dispatch = useAppDispatch();
  const { user, profile } = useAppSelector(s => s.auth);
  const displayNameFallback = user?.user_metadata?.name ?? "";
  const avatarUrlFallback = user?.user_metadata?.avatar_url ?? null;

  const [userName, setUserName] = useState(profile?.user_name ?? "");
  const [displayName, setDisplayName] = useState(
    profile?.display_name ?? displayNameFallback,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [avatarSuccessMessage, setAvatarSuccessMessage] = useState<string | null>(null);
  const [cropDialogOpen, setCropDialogOpen] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);

  const currentPlan = profile?.plan ?? null;
  const baseAvatarUrl = profile?.avatar_url ?? avatarUrlFallback ?? null;
  const avatarSrc = withCacheBuster(baseAvatarUrl, profile?.updated_at ?? null);

  const handleAvatarCropComplete = async (blob: Blob) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setAvatarSuccessMessage(null);
    setAvatarUploading(true);
    try {
      const formData = new FormData();
      formData.append("avatar", blob, "avatar.jpg");
      const res = await fetch("/api/v1/profile/avatar", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.message ?? "アバターの更新に失敗しました");
        return;
      }
      if (data.profile) {
        dispatch(setProfile(data.profile));
      }
      setAvatarSuccessMessage("アバターを更新しました");
    }
    catch {
      setErrorMessage("通信エラーが発生しました");
    }
    finally {
      setAvatarUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setAvatarSuccessMessage(null);
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/v1/profile", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(userName.trim() && { user_name: userName.trim() }),
          display_name: displayName.trim() || null,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setErrorMessage(data.message ?? "更新に失敗しました");
        return;
      }

      if (data.profile) {
        dispatch(setProfile(data.profile));
      }
      setSuccessMessage("プロフィールを更新しました");
    }
    catch {
      setErrorMessage("通信エラーが発生しました");
    }
    finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(240px,320px)]">
        {/* 左: 公開情報 */}
        <section className="space-y-6" aria-labelledby="profile-public-heading">
          <div>
            <h2 id="profile-public-heading" className="text-lg font-medium">公開情報</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              他のユーザーに表示される情報です。ユーザー名は 3〜32 文字で一意である必要があります。
              <br />
              アバターをクリックして画像をアップロード・トリミングで変更できます。即時保存されます。
            </p>
          </div>

          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <button
              type="button"
              disabled={avatarUploading}
              onClick={() => setCropDialogOpen(true)}
              className="group relative size-36 shrink-0 overflow-hidden rounded-full border bg-muted transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 sm:size-60"
              aria-label="アバターを変更"
            >
              {avatarSrc
                ? (
                    <Image
                      src={avatarSrc}
                      alt=""
                      fill
                      className="object-cover"
                      unoptimized
                    />
                  )
                : (
                    <div className="flex size-full items-center justify-center text-4xl text-muted-foreground sm:text-5xl">
                      ?
                    </div>
                  )}
              <span
                className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 opacity-0 transition-opacity group-hover:opacity-100"
                aria-hidden
              >
                <Camera className="size-10 text-white sm:size-14" />
              </span>
            </button>
            <form onSubmit={handleSubmit} className="max-w-md min-w-0 flex-1 space-y-5">
              {avatarSuccessMessage && (
                <p className="text-base text-muted-foreground" role="status">
                  {avatarSuccessMessage}
                </p>
              )}
              <div className="space-y-2">
                <Label htmlFor="user_name" className="text-base">
                  ユーザーネーム
                </Label>
                <Input
                  id="user_name"
                  value={userName}
                  onChange={e => setUserName(e.target.value)}
                  placeholder={profile?.user_name ?? "username"}
                  minLength={3}
                  maxLength={32}
                  autoComplete="username"
                  className="h-11 text-base"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="display_name" className="text-base">
                  ディスプレイネーム
                </Label>
                <Input
                  id="display_name"
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                  placeholder={profile?.display_name ?? "displayname"}
                  autoComplete="name"
                  className="h-11 text-base"
                />
              </div>

              {errorMessage && (
                <p className="text-base text-destructive" role="alert">
                  {errorMessage}
                </p>
              )}
              {successMessage && (
                <p className="text-base text-muted-foreground" role="status">
                  {successMessage}
                </p>
              )}

              <Button type="submit" disabled={isSubmitting} size="lg" variant="primaryAction">
                {isSubmitting ? "更新中..." : "ユーザー名・ディスプレイ名を保存"}
              </Button>
            </form>
          </div>
        </section>

        {/* 右: プラン */}
        <section className="space-y-3 lg:border-l lg:border-border lg:pt-0 lg:pl-8" aria-labelledby="profile-plan-heading">
          <h2 id="profile-plan-heading" className="text-xl font-medium">プラン</h2>
          <p className="text-base text-muted-foreground">現在のサブスクリプション</p>
          {currentPlan
            ? (
                <Badge variant="secondary" className="px-3 py-1.5 text-base">
                  {PLAN_LABELS[currentPlan] ?? currentPlan}
                </Badge>
              )
            : (
                <p className="text-base text-muted-foreground">未設定</p>
              )}
        </section>
      </div>

      <AvatarCropDialog
        open={cropDialogOpen}
        onOpenChange={setCropDialogOpen}
        onCropComplete={handleAvatarCropComplete}
      />
    </>
  );
}
