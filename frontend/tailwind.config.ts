import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

const config: Config = {
  darkMode: "class", // darkクラスで切り替え
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/features/**/*.{ts,tsx}",
    "./src/pages/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: "var(--font-sans)",
        mono: "var(--font-mono)",
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
      },
      colors: {
        "background": "var(--color-background)",
        "foreground": "var(--color-foreground)",
        "card": "var(--color-card)",
        "card-foreground": "var(--color-card-foreground)",
        "popover": "var(--color-popover)",
        "popover-foreground": "var(--color-popover-foreground)",
        "primary": "var(--color-primary)",
        "primary-foreground": "var(--color-primary-foreground)",
        "secondary": "var(--color-secondary)",
        "secondary-foreground": "var(--color-secondary-foreground)",
        "muted": "var(--color-muted)",
        "muted-foreground": "var(--color-muted-foreground)",
        "accent": "var(--color-accent)",
        "accent-foreground": "var(--color-accent-foreground)",
        "destructive": "var(--color-destructive)",
        "success": "var(--color-success)",
        "success-foreground": "var(--color-success-foreground)",
        "warning": "var(--color-warning)",
        "warning-foreground": "var(--color-warning-foreground)",
        "input-error": "var(--color-input-error)",
        "input-foreground": "var(--color-input-foreground)",
        "input-placeholder": "var(--color-input-placeholder)",
        "border": "var(--color-border)",
        "input": "var(--color-input)",
        "ring": "var(--color-ring)",
        "sidebar": {
          "DEFAULT": "var(--color-sidebar)",
          "foreground": "var(--color-sidebar-foreground)",
          "primary": "var(--color-sidebar-primary)",
          "primary-foreground": "var(--color-sidebar-primary-foreground)",
          "accent": "var(--color-sidebar-accent)",
          "accent-foreground": "var(--color-sidebar-accent-foreground)",
          "border": "var(--color-sidebar-border)",
          "ring": "var(--color-sidebar-ring)",
        },
        "chart": {
          1: "var(--color-chart-1)",
          2: "var(--color-chart-2)",
          3: "var(--color-chart-3)",
          4: "var(--color-chart-4)",
          5: "var(--color-chart-5)",
        },
      },
    },
  },
  plugins: [
    // require("tailwindcss-animate"),
    plugin(({ addVariant }) => {
      // .darkクラス内のスタイル用カスタムバリアント
      addVariant("dark", "&:is(.dark *)");
    }),
  ],
};

export default config;
