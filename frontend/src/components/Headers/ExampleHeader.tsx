"use client";

import * as Switch from "@radix-ui/react-switch";
import { motion } from "framer-motion";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

export function ExampleHeader() {
  const { theme, setTheme, systemTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // クライアントマウント検知（hydration 対策）
    // eslint-disable-next-line react-hooks-extra/no-direct-set-state-in-use-effect
    setMounted(true);
  }, []);

  const current = theme === "system" ? systemTheme : theme;

  return (
    <motion.header
      initial={{ y: -50, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="
        fixed top-0 left-0 z-50 w-full border-b border-border bg-background/60
        backdrop-blur-md
      "
    >
      <div className="
        mx-auto flex max-w-6xl items-center justify-between px-6 py-3
      "
      >
        <h1 className="text-lg font-semibold tracking-tight text-foreground">
          🌗 Next UI Theme Demo
        </h1>

        <div className="flex items-center gap-4">
          {/* Light */}
          <button
            onClick={() => mounted && setTheme("light")}
            className={`
              rounded-full p-2 transition
              hover:bg-muted
              ${
    mounted && current === "light" ? "bg-muted" : ""
    }
            `}
          >
            <Sun size={18} />
          </button>

          {/* Dark */}
          <button
            onClick={() => mounted && setTheme("dark")}
            className={`
              rounded-full p-2 transition
              hover:bg-muted
              ${
    mounted && current === "dark" ? "bg-muted" : ""
    }
            `}
          >
            <Moon size={18} />
          </button>

          {/* System */}
          <button
            onClick={() => mounted && setTheme("system")}
            className={`
              rounded-full p-2 transition
              hover:bg-muted
              ${
    mounted && theme === "system" ? "bg-muted" : ""
    }
            `}
          >
            <Monitor size={18} />
          </button>

          <div className="mx-2 h-6 w-px bg-border" />

          {/* Radix Switch with hydration-safe guard */}
          <label className="flex items-center gap-2 text-sm">
            <span>Dark</span>

            {mounted && (
              <Switch.Root
                checked={current === "dark"}
                onCheckedChange={v => setTheme(v ? "dark" : "light")}
                className="
                  relative h-[25px] w-[42px] rounded-full bg-muted
                  transition-colors
                  data-[state=checked]:bg-primary
                "
              >
                <Switch.Thumb className="
                  block size-[21px] translate-x-0 transform rounded-full
                  bg-background shadow-sm transition-transform duration-200
                  data-[state=checked]:translate-x-[17px]
                "
                />
              </Switch.Root>
            )}
          </label>
        </div>
      </div>
    </motion.header>
  );
}
