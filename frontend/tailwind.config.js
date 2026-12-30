/**
 * HydroLens design tokens. The palette comes from the river itself: deep water for the ground, foam for text,
 * teal for actions, amber for places, and one fixed colour for each direction of change.
 * @type {import('tailwindcss').Config}
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Plus Jakarta Sans Variable'", "'Plus Jakarta Sans'", "'Noto Sans Bengali'", 'system-ui', "'Segoe UI'", 'sans-serif'],
      },
      fontSize: {
        // smallest running text in the app is 13px; 12px is for captions next to a mark
        xs: ['0.8125rem', { lineHeight: '1.25rem' }],
        '2xs': ['0.75rem', { lineHeight: '1.1rem' }],
      },
      colors: {
        // grounds, from the page upwards
        abyss: '#04100f',
        deep: '#071a1d',
        tide: '#0c2629',
        shoal: '#143338',
        // text
        foam: '#f4f8f7',
        mist: '#b7c8c6',
        haze: '#8fa5a3',
        // lines
        line: 'rgba(255, 255, 255, 0.14)',
        hair: 'rgba(255, 255, 255, 0.08)',
        // actions
        accent: { DEFAULT: '#00a9b7', strong: '#1cc9b4', soft: 'rgba(0, 169, 183, 0.14)', ink: '#03211d', text: '#53d5dc' },
        // places and anything waiting for a person
        place: { DEFAULT: '#f5a623', soft: 'rgba(245, 166, 35, 0.14)', ink: '#2a1a00', text: '#ffc563' },
        // water that became land / land that became water: never used for anything else
        loss: { DEFAULT: '#ff5a4e', soft: 'rgba(255, 90, 78, 0.16)', text: '#ff9188' },
        gain: { DEFAULT: '#38b6ff', soft: 'rgba(56, 182, 255, 0.16)', text: '#86d2ff' },
        // char sand, river silt, water plants
        sand: { DEFAULT: '#d8c199', deep: '#a98b5d', soft: 'rgba(216, 193, 153, 0.12)' },
        leaf: { DEFAULT: '#7cc98a', soft: 'rgba(124, 201, 138, 0.14)' },
        coral: '#ff6f42',
      },
      transitionTimingFunction: { river: 'cubic-bezier(.32,.72,0,1)' },
      boxShadow: {
        dock: '0 18px 50px rgba(0, 0, 0, 0.45)',
        sheet: '0 40px 120px rgba(0, 0, 0, 0.6)',
        cta: '0 12px 36px rgba(23, 184, 166, 0.35)',
      },
    },
  },
  plugins: [],
};
