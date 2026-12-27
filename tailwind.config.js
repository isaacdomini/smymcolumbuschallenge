/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
    "./hooks/**/*.{js,ts,jsx,tsx}",
    "./*.{js,ts,jsx,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        // Warm charcoal / slate surfaces built around the Selah logo charcoal (#2B343D)
        gray: {
          50: '#FBF8F2',
          100: '#F6F1E8',
          200: '#E8E1D5',
          300: '#D4CCC0',
          400: '#B3ABA0',
          500: '#8C857B',
          600: '#646C74',
          700: '#3E4852',
          800: '#2B343D',
          900: '#20272E',
          950: '#171C21',
        },
        zinc: {
          50: '#FBF8F2',
          100: '#F6F1E8',
          200: '#E7E0D4',
          300: '#D3CBC0',
          400: '#B1A99E',
          500: '#8A837A',
          600: '#5F676F',
          700: '#3C4650',
          800: '#2C353E',
          900: '#21282F',
          950: '#171C21',
        },
        // Warm amber / gold accents built around the logo amber (#D88424).
        // Wordle "present" tiles and the Connections yellow category keep their
        // original yellow via fixed hex classes.
        yellow: {
          50: '#FDF6EC',
          100: '#FBEBD3',
          200: '#F6D7A8',
          300: '#F2C27A',
          400: '#F0B35E',
          500: '#E9A24A',
          600: '#D88424',
          700: '#B86A1C',
          800: '#8F5116',
          900: '#6E3E12',
          950: '#3F230A',
        },
        selah: {
          ivory: '#FFFCF5',
          terracotta: '#D2592E',
          amber: '#D88424',
          charcoal: '#2B343D',
        },
      },
    },
  },
  plugins: [],
  darkMode: 'class',
}
