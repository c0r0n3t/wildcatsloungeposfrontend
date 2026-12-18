/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        caramel: "var(--caramel)",
        "caramel-hover": "var(--caramel-hover)",
        cobalt: "var(--cobalt)",
      },
    },
  },
  plugins: [],
}
