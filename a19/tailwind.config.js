/** @type {import('tailwindcss').Config} */

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        background: {
          primary: "#0a0e1a",
          secondary: "#1a1e2e",
          tertiary: "#252a3f",
        },
        fluid: {
          primary: "#00d4ff",
          secondary: "#0099cc",
          accent: "#00ffff",
          deep: "#004466",
        },
        accent: {
          glow: "#00d4ff",
          border: "rgba(0, 212, 255, 0.3)",
          bg: "rgba(26, 30, 46, 0.85)",
        },
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'monospace'],
        display: ['Space Grotesk', 'system-ui', 'sans-serif'],
      },
      animation: {
        'pulse-glow': 'pulse-glow 2s ease-in-out infinite',
        'float': 'float 3s ease-in-out infinite',
      },
      keyframes: {
        'pulse-glow': {
          '0%, 100%': { boxShadow: '0 0 5px #00d4ff, 0 0 10px rgba(0, 212, 255, 0.3)' },
          '50%': { boxShadow: '0 0 15px #00d4ff, 0 0 30px rgba(0, 212, 255, 0.5)' },
        },
        'float': {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-5px)' },
        },
      },
      backdropBlur: {
        xs: '2px',
      },
    },
  },
  plugins: [],
};
