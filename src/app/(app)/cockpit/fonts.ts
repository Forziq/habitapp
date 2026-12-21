import localFont from "next/font/local";

const lexend = localFont({
  src: "../../../../node_modules/@fontsource-variable/lexend/files/lexend-latin-wght-normal.woff2",
  weight: "100 900",
  display: "swap",
});
const dmMono = localFont({
  src: [
    { path: "../../../../node_modules/@fontsource/dm-mono/files/dm-mono-latin-400-normal.woff2", weight: "400" },
    { path: "../../../../node_modules/@fontsource/dm-mono/files/dm-mono-latin-500-normal.woff2", weight: "500" },
  ],
  display: "swap",
  adjustFontFallback: false,
});

/** The faces lifeos.css asks for, for the whole screen: its bars and sheets sit outside the page. */
export const lifeosFonts = `:root{--font-lexend:${lexend.style.fontFamily};--font-dm-mono:${dmMono.style.fontFamily}}`;
