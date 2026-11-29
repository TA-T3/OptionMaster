/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Vazirmatn"', "Tahoma", "system-ui", "sans-serif"],
        mono: ['"Vazirmatn"', "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      colors: {
        terminal: {
          canvas: "#0B0E14",
          surface: "#11161F",
          elevated: "#161C27",
          hairline: "#232B39",
          ink: "#E6EDF3",
          secondary: "#8B949E",
          muted: "#636E7B",
          bull: "#26A69A",
          bear: "#EF5350",
          accent: "#3B82F6",
          warn: "#D99B26",
        },
      },
    },
  },
  plugins: [],
};
