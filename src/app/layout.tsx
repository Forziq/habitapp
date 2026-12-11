import type { Metadata, Viewport } from "next";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import "./globals.css";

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

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-GB" className="h-full">
      <body className="min-h-full">
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
