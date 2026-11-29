/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Vazirmatn FD"', '"Vazirmatn"', "Tahoma", "system-ui", "sans-serif"],
        mono: ['"Vazirmatn FD"', '"Vazirmatn"', "Tahoma", "system-ui", "sans-serif"],
      },
      colors: {
        terminal: {
          canvas: "#040710",
          surface: "#0E1422",
          elevated: "#141C2E",
          recessed: "#080C17",
          hairline: "#1E293B",
          borderHover: "#283548",
          ink: "#F8FAFC",
          secondary: "#90A1B9",
          muted: "#64748B",
          bull: "#00D294",
          bear: "#FF667F",
          accent: "#00D294",
          teal: "#2DD4BF",
          indigo: "#625FFF",
          warn: "#F59E0B",
        },
      },
    },
  },
  plugins: [],
};
