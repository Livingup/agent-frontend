import type { Config } from "tailwindcss"

const config: Config = {
  content: {
    relative: true,
    files: ["./index.html", "./src/**/*.{ts,tsx}"],
  },
  theme: {
    extend: {
      colors: {
        app: {
          bg: "rgb(var(--app-bg) / <alpha-value>)",
          shell: "rgb(var(--app-shell) / <alpha-value>)",
          rail: "rgb(var(--app-rail) / <alpha-value>)",
          surface: "rgb(var(--app-surface) / <alpha-value>)",
          "surface-muted": "rgb(var(--app-surface-muted) / <alpha-value>)",
          "surface-hover": "rgb(var(--app-surface-hover) / <alpha-value>)",
          selected: "rgb(var(--app-selected) / <alpha-value>)",
          "selected-strong": "rgb(var(--app-selected-strong) / <alpha-value>)",
          border: "rgb(var(--app-border) / <alpha-value>)",
          "border-strong": "rgb(var(--app-border-strong) / <alpha-value>)",
          primary: "rgb(var(--app-text-primary) / <alpha-value>)",
          secondary: "rgb(var(--app-text-secondary) / <alpha-value>)",
          muted: "rgb(var(--app-text-muted) / <alpha-value>)",
          subtle: "rgb(var(--app-text-subtle) / <alpha-value>)",
          accent: "rgb(var(--app-accent) / <alpha-value>)",
          "accent-hover": "rgb(var(--app-accent-hover) / <alpha-value>)",
          "accent-muted": "rgb(var(--app-accent-muted) / <alpha-value>)",
        },
        terminal: {
          bg: "#0d0f10",
          fg: "#e2e8f0",
        },
        surface: {
          950: "#070A12",
          900: "#0B1020",
          850: "#111827",
          800: "#172033",
          700: "#253149",
        },
      },
      boxShadow: {
        card: "0 14px 38px rgba(15,23,42,0.07)",
        "card-soft": "0 10px 28px rgba(15,23,42,0.04)",
        glow: "0 14px 38px rgba(15,23,42,0.07)",
      },
    },
  },
  plugins: [],
}

export default config
