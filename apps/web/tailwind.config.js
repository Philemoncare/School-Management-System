/**
 * Design tokens for the SchooMA web application.
 *
 * Semantic colours resolve to CSS custom properties (see src/app/globals.css)
 * so the palette can be re-themed without rebuilding. They are declared as
 * `rgb(<channels> / <alpha-value>)` rather than plain `var(--x)` so Tailwind
 * opacity modifiers (`bg-muted/60`, `border-border/60`) keep working.
 *
 * The brand palettes (forest, terracotta, sage, ivory, warm, charcoal,
 * success, warning, danger, info) are intentionally left as literal hex: they
 * are referenced by several hundred pages and are not part of the themable
 * semantic layer.
 */

/** Semantic colour token backed by a CSS variable. */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        forest: {
          50: '#F2F7F3',
          100: '#E3EEE6',
          200: '#C7DCCD',
          300: '#A2C4AC',
          400: '#74A084',
          500: '#4E7F61',
          600: '#35664C',
          700: '#174D3C',
          800: '#10382D',
          900: '#0B2A22',
          950: '#061A15',
        },
        terracotta: {
          50: '#FCF3EF',
          100: '#F8E3DA',
          200: '#F0C7B8',
          300: '#E5A48E',
          400: '#D88469',
          500: '#C66A4A',
          600: '#AE5438',
          700: '#8F422C',
          800: '#733726',
          900: '#5E3023',
          950: '#331811',
        },
        sage: {
          50: '#F5F8F5',
          100: '#EAF1EA',
          200: '#DCE8DD',
          300: '#C3D6C6',
          400: '#A4BFA9',
          500: '#83A58A',
          600: '#66896E',
          700: '#516F58',
          800: '#435A49',
          900: '#394B3E',
          950: '#1D291F',
        },
        ivory: {
          50: '#FDFCF8',
          100: '#F8F6F0',
          200: '#F1EDE2',
          300: '#E9E3D3',
          400: '#DCD4BE',
        },
        warm: {
          50: '#FAF9F5',
          100: '#F3F1EA',
          200: '#E5E1D8',
          300: '#D4CEC1',
          400: '#A9A49A',
          500: '#777A73',
          600: '#5F625C',
          700: '#4B4E49',
          800: '#3A3D39',
          900: '#2C2F2C',
          950: '#1E211F',
        },
        charcoal: {
          50: '#F6F6F5',
          100: '#E8E9E7',
          200: '#D1D3D0',
          300: '#AEB1AD',
          400: '#858985',
          500: '#666B66',
          600: '#4F544F',
          700: '#3B403C',
          800: '#2E332F',
          900: '#252A27',
          950: '#171B19',
        },
        success: {
          50: '#EEF7F1',
          100: '#D9EEE0',
          200: '#B5DDC4',
          300: '#86C4A0',
          400: '#56A77C',
          500: '#388A60',
          600: '#2F7D5B',
          700: '#276348',
          800: '#214F3B',
          900: '#1D4232',
          950: '#0E241B',
        },
        warning: {
          50: '#FBF6EA',
          100: '#F5EACD',
          200: '#EBD49E',
          300: '#DEB967',
          400: '#D2A13F',
          500: '#C0872E',
          600: '#A66B25',
          700: '#85511F',
          800: '#6E441F',
          900: '#5D3A1D',
          950: '#35200C',
        },
        danger: {
          50: '#FCF1F0',
          100: '#FAE1DF',
          200: '#F4C8C4',
          300: '#EBA39D',
          400: '#DE756C',
          500: '#CE4F45',
          600: '#B3443D',
          700: '#963831',
          800: '#7D302B',
          900: '#682C28',
          950: '#391311',
        },
        info: {
          50: '#F0F6F6',
          100: '#DDECEC',
          200: '#BFDADA',
          300: '#95C0C1',
          400: '#6FA2A4',
          500: '#55888B',
          600: '#466F72',
          700: '#3C5B5E',
          800: '#354C4E',
          900: '#2F4143',
          950: '#1A2729',
        },

        // Themable semantic layer.
        background: token('background'),
        foreground: token('foreground'),
        card: token('card'),
        'card-foreground': token('card-foreground'),
        popover: token('popover'),
        'popover-foreground': token('popover-foreground'),
        primary: token('primary'),
        'primary-foreground': token('primary-foreground'),
        secondary: token('secondary'),
        'secondary-foreground': token('secondary-foreground'),
        muted: token('muted'),
        'muted-foreground': token('muted-foreground'),
        accent: token('accent'),
        'accent-foreground': token('accent-foreground'),
        destructive: token('destructive'),
        'destructive-foreground': token('destructive-foreground'),
        border: token('border'),
        input: token('input'),
        ring: token('ring'),
      },

      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'sans-serif',
        ],
        display: ['Fraunces', '"Instrument Serif"', 'Georgia', 'serif'],
        mono: [
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Consolas',
          'monospace',
        ],
      },

      /**
       * Type scale. Only the steps the design system actually uses are added;
       * Tailwind's own `xs`/`sm`/`base`/`lg`/`xl`/`2xl` are left untouched so
       * existing pages keep their current rendering.
       *
       * Standard: 12px meta, 14px UI body, 16px emphasis, 20px+ headings.
       */
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
        '3xs': ['0.625rem', { lineHeight: '0.875rem' }],
      },

      /**
       * Radius scale. `control` is for interactive elements (buttons, inputs),
       * `surface` for containers (cards, tables, panels) and overlays (modals,
       * popovers). Tailwind's own radius utilities are unchanged.
       */
      borderRadius: {
        control: '0.5rem',
        surface: '0.75rem',
        '2xl': '0.75rem',
        '3xl': '0.875rem',
        '4xl': '1rem',
      },

      /**
       * Elevation. The legacy `xs`/`soft`/`panel` shadows are kept for
       * backwards compatibility; new work uses the semantic `surface`,
       * `overlay` and `popover` steps. Tailwind's default `sm`/`md`/`lg`/`xl`
       * are deliberately NOT overridden so existing pages are unaffected.
       */
      boxShadow: {
        xs: '0 1px 2px 0 rgb(37 42 39 / 0.04)',
        soft: '0 3px 12px -8px rgb(37 42 39 / 0.16)',
        panel: '0 18px 45px -24px rgb(16 56 45 / 0.32)',
        surface: '0 1px 2px 0 rgb(37 42 39 / 0.05)',
        raised:
          '0 4px 12px -4px rgb(37 42 39 / 0.10), 0 2px 4px -2px rgb(37 42 39 / 0.05)',
        overlay:
          '0 16px 40px -12px rgb(16 56 45 / 0.22), 0 4px 10px -4px rgb(37 42 39 / 0.08)',
        popover:
          '0 8px 24px -6px rgb(37 42 39 / 0.16), 0 2px 6px -2px rgb(37 42 39 / 0.06)',
      },

      /**
       * Stacking order. Previously the app mixed arbitrary values
       * (z-[99999], z-[200000], z-[100000]); shared components now use this
       * ordered scale so overlays can never end up beneath page chrome.
       */
      zIndex: {
        raised: '10',
        sticky: '30',
        drawer: '60',
        overlay: '100',
        modal: '110',
        popover: '120',
        select: '130',
        tooltip: '140',
        command: '160',
        toast: '170',
      },

      spacing: {
        4.5: '1.125rem',
        5.5: '1.375rem',
        6.5: '1.625rem',
        7.5: '1.875rem',
        8.5: '2.125rem',
        9.5: '2.375rem',
        10.5: '2.625rem',
        11.5: '2.875rem',
        sidebar: '16rem',
        'sidebar-collapsed': '4.5rem',
        topbar: '4rem',
      },

      maxWidth: {
        /** Shared page-content width, so every portal lines up. */
        content: '90rem',
      },

      screens: {
        '3xl': '1920px',
      },

      keyframes: {
        'schoolma-enter': {
          from: { opacity: '0', transform: 'translateY(8px) scale(0.985)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'schoolma-fade': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'schoolma-slide': {
          from: { opacity: '0', transform: 'translateY(14px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'schoolma-enter': 'schoolma-enter 0.35s cubic-bezier(0.16, 1, 0.3, 1) both',
        'schoolma-fade': 'schoolma-fade 0.4s ease-out both',
        'schoolma-slide': 'schoolma-slide 0.45s cubic-bezier(0.16, 1, 0.3, 1) both',
        'fade-in': 'schoolma-fade 0.4s ease-out both',
        'slide-up': 'schoolma-slide 0.5s cubic-bezier(0.16, 1, 0.3, 1) both',
      },
    },
  },
  plugins: [],
};
