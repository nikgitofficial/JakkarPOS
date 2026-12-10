import type { Config } from 'tailwindcss';
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 50: '#f8f7f7', 100: '#f0eeee', 200: '#e2dede', 300: '#c6c0c0', 400: '#948c8c', 500: '#6f6767', 600: '#554e4e', 700: '#403a3a', 800: '#2a2525', 900: '#1a1616' },
        brand: { 50: '#fff1f1', 100: '#ffdede', 500: '#ec1c1c', 600: '#d90b0b', 700: '#b30606', 800: '#8f0808' },
      },
      fontFamily: { sans: ['ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'] },
    },
  },
  plugins: [],
} satisfies Config;
