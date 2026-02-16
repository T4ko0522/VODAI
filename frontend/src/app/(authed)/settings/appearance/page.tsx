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

export default function AppearancePage() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    queueMicrotask(() => setMounted(true));
  }, []);

  const currentTheme = (theme ?? "system") as ThemeValue;

  const handleValueChange = (value: string) => {
    setTheme(value as ThemeValue);
  };

  const themeDescription
    = mounted
      ? "ライト / ダーク / システム（OSの設定に従う）から選択できます。"
      : "ライト / ダーク / システムに合わせる";

  const content = (
    <>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">外観</h1>
        <p className="mt-2 text-base text-muted-foreground">
          テーマや表示の外観を設定します。
        </p>
      </div>

      <Card className="border-0 bg-transparent shadow-none">
        <CardHeader>
          <CardTitle className="text-xl">テーマ</CardTitle>
          <CardDescription className="text-base">
            {themeDescription}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {mounted
            ? (
                <>
                  <Label className="text-base text-muted-foreground">表示</Label>
                  <Tabs
                    value={currentTheme}
                    onValueChange={handleValueChange}
                    className="w-full"
                  >
                    <TabsList className="grid min-h-12 w-full max-w-md grid-cols-3 content-stretch items-stretch">
                      {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
                        <TabsTrigger
                          key={value}
                          value={value}
                          className="gap-2 text-base"
                        >
                          <Icon className="size-5 shrink-0" aria-hidden />
                          {label}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                </>
              )
            : (
                <div className="h-14 w-full max-w-md rounded-lg bg-muted" />
              )}
        </CardContent>
      </Card>
    </>
  );

  return (
    <div className="flex w-full flex-col items-center">
      <div className="w-full space-y-8 px-6">{content}</div>
    </div>
  );
}
