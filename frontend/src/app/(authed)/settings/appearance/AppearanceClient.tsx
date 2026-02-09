"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type ThemeValue = "system" | "light" | "dark";

const THEME_OPTIONS: { value: ThemeValue, label: string, icon: typeof Sun }[] = [
  { value: "system", label: "システム", icon: Monitor },
  { value: "light", label: "ライト", icon: Sun },
  { value: "dark", label: "ダーク", icon: Moon },
];

export function AppearanceClient() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    queueMicrotask(() => setMounted(true));
  }, []);

  const currentTheme = (theme ?? "system") as ThemeValue;

  const handleValueChange = (value: string) => {
    setTheme(value as ThemeValue);
  };

  if (!mounted) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">外観</h1>
          <p className="mt-1 text-muted-foreground">
            テーマや表示の外観を設定します。
          </p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>テーマ</CardTitle>
            <CardDescription>ライト / ダーク / システムに合わせる</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-9 w-full max-w-md rounded-lg bg-muted" />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">外観</h1>
        <p className="mt-1 text-muted-foreground">
          テーマや表示の外観を設定します。
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>テーマ</CardTitle>
          <CardDescription>
            ライト / ダーク / システム（OSの設定に従う）から選択できます。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Label className="text-muted-foreground">表示</Label>
          <Tabs
            value={currentTheme}
            onValueChange={handleValueChange}
            className="w-full"
          >
            <TabsList className="grid w-full max-w-md grid-cols-3">
              {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
                <TabsTrigger key={value} value={value} className="gap-2">
                  <Icon className="size-4 shrink-0" aria-hidden />
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
