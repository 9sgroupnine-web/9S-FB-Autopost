/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: {
          canvas: '#131312',
          rail: '#191917',
          card: '#201F1D',
          card2: '#262522',
          border: '#33312D',
          ink: '#EFECE6',
          muted: '#9A968E'
        },
        copper: {
          DEFAULT: '#DE6B3F',
          hover: '#EA7E54',
          soft: '#362119'
        },
        sage: {
          DEFAULT: '#4DB896',
          soft: '#173028',
          border: '#265043'
        },
        amberwarm: {
          DEFAULT: '#E5A94C',
          soft: '#332615',
          border: '#543D1E'
        },
        brick: {
          DEFAULT: '#E06262',
          soft: '#361C1C',
          border: '#5A2B2B'
        },
        steel: {
          DEFAULT: '#80A9DE',
          soft: '#1C2736',
          border: '#2D4059'
        }
      }
    }
  },
  plugins: []
}
