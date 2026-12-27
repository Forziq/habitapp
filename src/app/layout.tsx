import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { accentStyle } from "@/lib/accent";
import { getAppearance } from "@/server/queries";
import "./globals.css";

const lexend = localFont({
  src: "../../node_modules/@fontsource-variable/lexend/files/lexend-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-lexend",
  display: "swap",
});
const dmMono = localFont({
  src: [
    { path: "../../node_modules/@fontsource/dm-mono/files/dm-mono-latin-400-normal.woff2", weight: "400" },
    { path: "../../node_modules/@fontsource/dm-mono/files/dm-mono-latin-500-normal.woff2", weight: "500" },
  ],
  variable: "--font-dm-mono",
  display: "swap",
  adjustFontFallback: false,
});

/** Launch images from scripts/generate-splash.ts, one per device and appearance. */
const SPLASH_DEVICES = [
  { name: "se", width: 375, height: 667, ratio: 2 },
  { name: "iphone-15", width: 390, height: 844, ratio: 3 },
  { name: "iphone-16", width: 393, height: 852, ratio: 3 },
  { name: "iphone-16-pro", width: 402, height: 874, ratio: 3 },
  { name: "iphone-16-plus", width: 430, height: 932, ratio: 3 },
  { name: "iphone-16-pro-max", width: 440, height: 956, ratio: 3 },
];

const startupImage = SPLASH_DEVICES.flatMap(({ name, width, height, ratio }) =>
  (["light", "dark"] as const).map((scheme) => ({
    url: `/splash/${name}-${scheme}.png`,
    media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait) and (prefers-color-scheme: ${scheme})`,
  })),
);

export const metadata: Metadata = {
  title: "Life OS",
  description: "Habits, tasks, classes and trades in one place",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon.svg", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Life OS", statusBarStyle: "black-translucent", startupImage },
};

const GROUND = { light: "#edf0f6", graphite: "#070a12", black: "#000000" };

/** Colours the status bar like the page, following the theme setting or the device. */
export async function generateViewport(): Promise<Viewport> {
  const { theme, darkStyle } = await getAppearance();
  const dark = GROUND[darkStyle];
  return {
    viewportFit: "cover",
    themeColor:
      theme === "system"
        ? [
            { media: "(prefers-color-scheme: light)", color: GROUND.light },
            { media: "(prefers-color-scheme: dark)", color: dark },
          ]
        : theme === "dark"
          ? dark
          : GROUND.light,
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { theme, darkStyle, motion, pageMotion, accent, neutralResults } = await getAppearance();
  return (
    <html
      lang="en-GB"
      className={`h-full ${lexend.variable} ${dmMono.variable}`}
      data-theme={theme}
      data-dark={darkStyle}
      data-motion={motion}
      data-page-motion={pageMotion}
      data-results={neutralResults ? "neutral" : "colour"}
    >
      <body className="min-h-full">
        {/* Before the content, so the saved accent is there from the first paint. */}
        <style id="accent-style">{accentStyle(accent)}</style>
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
