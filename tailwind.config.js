/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Pretendard Variable"',
          'Pretendard',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Apple SD Gothic Neo"',
          '"Malgun Gothic"',
          '"Segoe UI"',
          'sans-serif',
        ],
      },
      colors: {
        ulysses: {
          accent: '#6DBBCA',
          accentDark: '#6E9CA6',
          paper: '#FFFFFF',
          sidebar: '#F3F3F3',
          sheet: '#F8F8F8',
          darkPaper: '#1B1C1F',
          darkSidebar: '#121316',
          darkSheet: '#16171A',
        },
      },
    },
  },
  plugins: [],
};
