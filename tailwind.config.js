/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['IBM Plex Sans', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        narrow: ['IBM Plex Sans Condensed', 'IBM Plex Sans', 'ui-sans-serif', 'sans-serif'],
      },
      colors: {
        // A tabulation register: white paper on a cool desk, fountain-pen blue
        // for what you act on, and the three inks an examiner marks with.
        ink: '#131A2B',
        paper: '#FFFFFF',
        desk: '#EDF0F5',
        line: '#D3D9E4',
        rule: '#E6EAF1',
        muted: '#566074',
        pen: '#1F3FA6',
        penbg: '#E9EEFB',
        ok: '#17694A',
        okbg: '#E5F3EB',
        danger: '#B3261E',
        dangerbg: '#FCEBE9',
        warn: '#8A5300',
        warnbg: '#FFF3D6',
      },
      borderRadius: {
        slip: '6px',
      },
    },
  },
  plugins: [],
};
