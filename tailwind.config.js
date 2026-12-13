/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        'canvas-dark': '#211B2E',
        'card-dark': '#2C243D',
        'accent-lime': '#B7F36B',
        'accent-purple': '#9A78F5',
        'accent-coral': '#FF8B68',
        'accent-yellow': '#FFD66B',
        'off-white': '#F8F7FA',
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        brutal: '4px 4px 0px #000000',
        'brutal-sm': '2px 2px 0px #000000',
        'brutal-lg': '6px 6px 0px #000000',
      },
      keyframes: {
        'pop-in': {
          '0%': { opacity: '0', transform: 'translateY(10px) scale(0.97)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0px) rotate(-3deg)' },
          '50%': { transform: 'translateY(-4px) rotate(-1deg)' },
        },
      },
      animation: {
        'pop-in': 'pop-in 0.28s cubic-bezier(0.22, 1, 0.36, 1) forwards',
        float: 'float 3.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
