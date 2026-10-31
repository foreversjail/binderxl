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
        serif: [
          '" Ridibatang"',
          '"Noto Serif KR"',
          'Georgia',
          '"Batang"',
          'serif',
        ],
        mono: [
          '"JetBrains Mono"',
          '"D2Coding"',
          'ui-monospace',
          'SFMono-Regular',
          'monospace',
        ],
      },
      colors: {
        ulysses: {
          accent: '#007AFF',
          accentDark: '#3898FF',
          paper: '#FBFBF9',
          sidebar: '#F3F3F0',
          sheet: '#F8F8F6',
          darkPaper: '#1B1C1E',
          darkSidebar: '#141517',
          darkSheet: '#17181A',
        },
      },
    },
  },
  plugins: [],
};
