/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx,ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        'cyan': {
          400: '#00d4ff',
          500: '#00b4d8',
          600: '#0096c7',
        },
        'gray': {
          800: '#1e293b',
          900: '#0f172a',
          950: '#0a0a0f',
        },
      },
    },
  },
  plugins: [],
};
