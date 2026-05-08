"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

export const ThemeToggle = () => {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    queueMicrotask(() => setMounted(true));
  }, []);

  const isDark = theme === "dark";

  return (
    <button
      type="button"
      aria-label="Toggle theme"
      className="rounded-md bg-muted p-2 text-foreground transition hover:bg-muted/80"
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      {!mounted ? <SunIcon /> : (isDark ? <MoonIcon /> : <SunIcon />)}
    </button>
  );
};
