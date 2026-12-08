/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Luminous Sunlit Pacific Northwest Rainforest Palette (never pitch-black!)
        canopy: '#10261C',
        understory: '#153124',
        'understory-lift': '#1D4030',
        'forest-floor': '#0E2219',
        ivory: '#F3F7F0',
        sage: '#B7CEC0',
        moss: '#72D196',
        stream: '#7DC5D4',
        sunlight: '#F0BD6E',
        rust: '#EC7D68',
      },
      fontFamily: {
        display: ['"Newsreader"', 'Georgia', '"Times New Roman"', 'serif'],
        sans: ['"Instrument Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"Martian Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: {
        arch: '6px',
        vessel: '14px',
      },
    },
  },
  plugins: [],
};
