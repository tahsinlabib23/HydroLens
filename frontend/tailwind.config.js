/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontSize: {
        // smallest size in the app: 12.5px instead of Tailwind's 12px (dense panels stay readable)
        xs: ['0.8125rem', { lineHeight: '1.25rem' }],
        '2xs': ['0.75rem', { lineHeight: '1.1rem' }],
      },
      colors: {
        ink: { DEFAULT: '#14211c', soft: '#334155', muted: '#526173' },
        surface: { DEFAULT: '#ffffff', sunk: '#f4f7f5', line: '#dfe6e2' },
        brand: {
          50: '#eff7f4',
          100: '#d7ece5',
          500: '#0f766e',
          600: '#0e5f4d',
          700: '#0a4a3c',
        },
        char: {
          500: '#d96b43',
          600: '#c93e2e',
        },
        canal: {
          500: '#0f7e94',
          600: '#0e7490',
        },
      },
    },
  },
  plugins: [],
};
