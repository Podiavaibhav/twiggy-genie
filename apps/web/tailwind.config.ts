import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "var(--tg-bg)",
        elevated: "var(--tg-bg-elevated)",
        soft: "var(--tg-bg-soft)",
        cream: "var(--tg-cream)",
        "cream-strong": "var(--tg-cream-strong)",
        accent: "var(--tg-accent)",
        "accent-soft": "var(--tg-accent-soft)",
        muted: "var(--tg-muted)",
        "muted-strong": "var(--tg-muted-strong)",
        success: "var(--tg-success)",
        warning: "var(--tg-warning)",
        danger: "var(--tg-danger)",
      },
      borderColor: {
        DEFAULT: "var(--tg-border)",
        strong: "var(--tg-border-strong)",
      },
      fontFamily: {
        editorial: ["var(--font-editorial)", "Gelasio", "Georgia", "serif"],
        ui: ["var(--font-ui)", "Inter", "Arial", "sans-serif"],
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        panel: "var(--radius-panel)",
      },
      boxShadow: {
        panel: "var(--shadow-panel)",
      },
      maxWidth: {
        content: "var(--content-max)",
      },
      screens: {
        xs: "420px",
      },
    },
  },
  plugins: [],
};
export default config;
