import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        sans: ['"Public Sans"', "system-ui", "-apple-system", "sans-serif"],
        display: ['"Zilla Slab"', "Georgia", "serif"],
        mono: ["ui-monospace", "Consolas", "monospace"],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        binding: {
          DEFAULT: "hsl(var(--binding))",
          foreground: "hsl(var(--binding-foreground))",
        },
        ledger: {
          rule: "hsl(var(--ledger-rule))",
          margin: "hsl(var(--ledger-margin))",
          wash: "hsl(var(--ledger-wash))",
          zebra: "hsl(var(--ledger-zebra))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
          thread: "hsl(var(--sidebar-thread))",
        },
        // Soft UI (index.css): the thin lit rim round a sheet, and the frosted desk behind a dialog.
        // Whole colours with their own alpha, so they take no opacity modifier.
        edge: "var(--neu-edge)",
        scrim: "var(--scrim)",
      },
      // The type scale, set a step below Tailwind's defaults (2026-11-30: the user asked for
      // slightly smaller type throughout). Body text (text-sm) is 13px.
      fontSize: {
        xs: ["0.71875rem", { lineHeight: "1rem" }], // 11.5px
        sm: ["0.8125rem", { lineHeight: "1.25rem" }], // 13px
        base: ["0.9375rem", { lineHeight: "1.5rem" }], // 15px
        lg: ["1.0625rem", { lineHeight: "1.625rem" }], // 17px
        xl: ["1.1875rem", { lineHeight: "1.75rem" }], // 19px
        "2xl": ["1.375rem", { lineHeight: "1.875rem" }], // 22px
        "3xl": ["1.75rem", { lineHeight: "2.125rem" }], // 28px
        "4xl": ["2.125rem", { lineHeight: "2.5rem" }], // 34px
      },
      // Soft UI (index.css): raised xs/sm/md/lg, pressed in (inner), held down (press, and
      // press-fill on a coloured button), and the header bar's shadow below.
      boxShadow: {
        'xs': 'var(--shadow-xs)',
        'sm': 'var(--shadow-sm)',
        'md': 'var(--shadow-md)',
        'lg': 'var(--shadow-lg)',
        'inner': 'var(--shadow-inner)',
        'press': 'var(--shadow-press)',
        'press-fill': 'var(--shadow-press-fill)',
        'bar': 'var(--shadow-bar)',
      },
      borderRadius: {
        xl: "calc(var(--radius) + 0.5rem)",
        lg: "var(--radius)",
        md: "calc(var(--radius) * 0.75)",
        sm: "calc(var(--radius) * 0.5)",
      },
      keyframes: {
        "accordion-down": {
          from: {
            height: "0",
          },
          to: {
            height: "var(--radix-accordion-content-height)",
          },
        },
        "accordion-up": {
          from: {
            height: "var(--radix-accordion-content-height)",
          },
          to: {
            height: "0",
          },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
