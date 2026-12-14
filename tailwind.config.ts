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
      // MSO Ledger (2026-12-08): Hanken Grotesk for headings and headline figures, Encode Sans
      // for everything else, Source Code Pro for CNIC, phone and cheque numbers. All bundled.
      fontFamily: {
        sans: ['"Encode Sans"', "system-ui", "-apple-system", "sans-serif"],
        body: ['"Encode Sans"', "system-ui", "-apple-system", "sans-serif"],
        label: ['"Encode Sans"', "system-ui", "-apple-system", "sans-serif"],
        display: ['"Hanken Grotesk"', "system-ui", "sans-serif"],
        headline: ['"Hanken Grotesk"', "system-ui", "sans-serif"],
        mono: ['"Source Code Pro"', "ui-monospace", "Consolas", "monospace"],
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
          soft: "hsl(var(--destructive-soft))",
          "soft-foreground": "hsl(var(--destructive-soft-foreground))",
        },
        // Money meaning only: success = in / paid / present; warning = pending / on leave /
        // coming up; destructive = overdue / loss / delete. "soft" is the tinted chip or row.
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
          soft: "hsl(var(--success-soft))",
          "soft-foreground": "hsl(var(--success-soft-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
          soft: "hsl(var(--warning-soft))",
          "soft-foreground": "hsl(var(--warning-soft-foreground))",
        },
        // The seal's own colours, the same in both themes: navy fills (the open nav row, the
        // binding) and gold for attention borders and washes.
        seal: {
          DEFAULT: "hsl(217 52% 29.4%)",
          gold: "hsl(36 79.9% 53.1%)",
        },
        // The colour in force (index.css "Colours by area"): the page's, or the card's when a
        // `tone-…` class sets one. `text-tone` icons and accents, `text-tone-ink` text on its
        // tints, `bg-tone-soft` / `bg-tone-wash` tints, `bg-tone-fill` a solid fill with white
        // text, `border-tone-line` a hairline in the colour.
        tone: {
          DEFAULT: "hsl(var(--t))",
          ink: "hsl(var(--t-ink))",
          sub: "hsl(var(--t-sub))",
          soft: "hsl(var(--t-soft))",
          wash: "hsl(var(--t-wash))",
          fill: "hsl(var(--t-fill))",
          line: "hsl(var(--t) / 0.32)",
        },
        // The inside of a text field.
        field: "hsl(var(--field))",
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
      // The type scale. The named sizes are MSO Ledger's (they carry their own weight); the
      // plain ones are kept for older markup and sit on the same steps. Body text is 13px.
      fontSize: {
        xs: ["0.75rem", { lineHeight: "1rem" }], // 12px
        sm: ["0.8125rem", { lineHeight: "1.1875rem" }], // 13px
        base: ["0.9375rem", { lineHeight: "1.375rem" }], // 15px
        lg: ["1.0625rem", { lineHeight: "1.5rem" }], // 17px
        xl: ["1.125rem", { lineHeight: "1.5rem" }], // 18px
        "2xl": ["1.5rem", { lineHeight: "1.875rem" }], // 24px
        "3xl": ["1.75rem", { lineHeight: "2.125rem" }], // 28px
        "4xl": ["2.25rem", { lineHeight: "2.625rem" }], // 36px
        "display-lg": ["36px", { lineHeight: "42px", letterSpacing: "-0.5px", fontWeight: "700" }],
        "headline-lg": ["24px", { lineHeight: "30px", letterSpacing: "-0.25px", fontWeight: "700" }],
        "headline-md": ["18px", { lineHeight: "24px", letterSpacing: "0px", fontWeight: "600" }],
        "title-md": ["15px", { lineHeight: "20px", letterSpacing: "0px", fontWeight: "600" }],
        "body-md": ["13px", { lineHeight: "19px", letterSpacing: "0px", fontWeight: "400" }],
        "body-sm": ["12px", { lineHeight: "16px", letterSpacing: "0px", fontWeight: "400" }],
        "label-lg": ["13px", { lineHeight: "18px", letterSpacing: "0.1px", fontWeight: "600" }],
        "label-sm": ["11px", { lineHeight: "15px", letterSpacing: "0.2px", fontWeight: "600" }],
        "mono-sm": ["12px", { lineHeight: "16px", letterSpacing: "0px", fontWeight: "500" }],
      },
      // Flat (index.css): xs, sm, inner, press and bar are now no shadow at all; md, lg and xl
      // are the one crisp shadow of things that float (menus, popovers, dialogs, toasts).
      boxShadow: {
        'xl': 'var(--shadow-lg)',
        'xs': 'var(--shadow-xs)',
        'sm': 'var(--shadow-sm)',
        'md': 'var(--shadow-md)',
        'lg': 'var(--shadow-lg)',
        'inner': 'var(--shadow-inner)',
        'press': 'var(--shadow-press)',
        'press-fill': 'var(--shadow-press-fill)',
        'bar': 'var(--shadow-bar)',
      },
      // Crisp corners: 4px for inputs, badges and buttons (sm, md); 6px for cards, tables and
      // dialogs (DEFAULT, lg); 12px only for the odd large surface.
      borderRadius: {
        xl: "12px",
        lg: "var(--radius)",
        DEFAULT: "var(--radius)",
        md: "4px",
        sm: "4px",
      },
      spacing: {
        "sidebar-w": "228px",
        "header-h": "52px",
      },
      transitionDuration: {
        "state-change": "100ms",
        "surface-enter": "180ms",
        "surface-exit": "120ms",
      },
      keyframes: {
        "float": {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%": { transform: "translateY(-6px)" },
        },
        "spin-slow": {
          from: { transform: "rotate(0deg)" },
          to: { transform: "rotate(360deg)" },
        },
        "float-spin": {
          "0%":   { transform: "translateY(0px) rotate(0deg)" },
          "25%":  { transform: "translateY(-6px) rotate(90deg)" },
          "50%":  { transform: "translateY(0px) rotate(180deg)" },
          "75%":  { transform: "translateY(-6px) rotate(270deg)" },
          "100%": { transform: "translateY(0px) rotate(360deg)" },
        },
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
        "float-spin": "float-spin 6s ease-in-out infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
