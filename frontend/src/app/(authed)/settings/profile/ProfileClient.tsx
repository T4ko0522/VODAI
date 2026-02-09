"use client";

import Image from "next/image";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  const avatarSrc = profile?.avatar_url ?? avatarUrlFallback ?? null;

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
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">プロフィール</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          アカウント情報の表示と編集
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>公開情報</CardTitle>
          <CardDescription>
            他のユーザーに表示される情報です。ユーザー名は 3〜32 文字で一意である必要があります。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center gap-4">
            <div className="relative size-20 shrink-0 overflow-hidden rounded-full border bg-muted">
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
                    <div className="flex size-full items-center justify-center text-2xl text-muted-foreground">
                      ?
                    </div>
                  )}
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm text-muted-foreground">
                アバターは画像をアップロードしてトリミングで設定できます。変更は即時保存されます。
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={avatarUploading}
                onClick={() => setCropDialogOpen(true)}
              >
                {avatarUploading ? "更新中..." : "アバターを変更"}
              </Button>
              {avatarSuccessMessage && (
                <p className="text-sm text-muted-foreground" role="status">
                  {avatarSuccessMessage}
                </p>
              )}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="user_name">ユーザーネーム</Label>
              <Input
                id="user_name"
                value={userName}
                onChange={e => setUserName(e.target.value)}
                placeholder={profile?.user_name ?? "username"}
                minLength={3}
                maxLength={32}
                autoComplete="username"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="display_name">ディスプレイネーム</Label>
              <Input
                id="display_name"
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                placeholder={profile?.display_name ?? "displayname"}
                autoComplete="name"
              />
            </div>

            {errorMessage && (
              <p className="text-sm text-destructive" role="alert">
                {errorMessage}
              </p>
            )}
            {successMessage && (
              <p className="text-sm text-muted-foreground" role="status">
                {successMessage}
              </p>
            )}

            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "更新中..." : "ユーザー名・ディスプレイ名を保存"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>プラン</CardTitle>
          <CardDescription>現在のサブスクリプション</CardDescription>
        </CardHeader>
        <CardContent>
          {currentPlan
            ? (
                <Badge variant="secondary">
                  {PLAN_LABELS[currentPlan] ?? currentPlan}
                </Badge>
              )
            : (
                <p className="text-sm text-muted-foreground">未設定</p>
              )}
        </CardContent>
      </Card>

      <AvatarCropDialog
        open={cropDialogOpen}
        onOpenChange={setCropDialogOpen}
        onCropComplete={handleAvatarCropComplete}
      />
    </div>
  );
}
