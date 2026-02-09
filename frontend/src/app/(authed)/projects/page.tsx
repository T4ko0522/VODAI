"use client";

import { FolderKanban, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export default function ProjectsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            プロジェクト
          </h1>
          <p className="mt-1 text-muted-foreground">
            動画編集プロジェクトの一覧です。新規作成やアーカイブはここから行えます。
          </p>
        </div>
        <Button type="button" variant="success" className="shrink-0 gap-2">
          <Plus className="size-4" aria-hidden />
          新規作成
        </Button>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <Input
          type="search"
          placeholder="プロジェクトを検索…"
          className="max-w-sm"
          aria-label="プロジェクトを検索"
        />
        <Tabs defaultValue="active" className="w-full sm:w-auto">
          <TabsList>
            <TabsTrigger value="active">アクティブ</TabsTrigger>
            <TabsTrigger value="archived">アーカイブ</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* API 連携後: プロジェクトありなら grid でカード一覧、なしなら下の空状態を表示 */}
      <Card className="border-dashed">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <FolderKanban className="size-5 text-muted-foreground" aria-hidden />
            プロジェクトがありません
          </CardTitle>
          <CardDescription>
            「新規作成」からプロジェクトを作成すると、ここに一覧が表示されます。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="success" className="gap-2">
            <Plus className="size-4" aria-hidden />
            新規作成
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
