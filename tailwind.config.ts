import type { Config } from "tailwindcss"

const config: Config = {
  content: {
    relative: true,
    files: ["./index.html", "./src/**/*.{ts,tsx}"],
  },
  theme: {
    extend: {
      colors: {
        surface: {
          950: "#070A12",
          900: "#0B1020",
          850: "#111827",
          800: "#172033",
          700: "#253149",
        },
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(148,163,184,0.08), 0 24px 80px rgba(15,23,42,0.45)",
      },
    },
  },
  plugins: [],
}

export default config
