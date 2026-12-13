import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { getAppearance } from "@/server/queries";
import "./globals.css";

const instrumentSans = localFont({
  src: "../../node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2",
  weight: "400 700",
  variable: "--font-instrument",
  display: "swap",
});
const martianMono = localFont({
  src: "../../node_modules/@fontsource-variable/martian-mono/files/martian-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-martian",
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
  title: "Habit",
  description: "Habit tracker and task planner",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon.svg", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Habit", statusBarStyle: "black-translucent", startupImage },
};

const GROUND = { light: "#edf0f2", graphite: "#0b0f11", black: "#000000" };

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
  const { theme, darkStyle, motion } = await getAppearance();
  return (
    <html
      lang="en-GB"
      className={`h-full ${instrumentSans.variable} ${martianMono.variable}`}
      data-theme={theme}
      data-dark={darkStyle}
      data-motion={motion}
    >
      <body className="min-h-full">
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
