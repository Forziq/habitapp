// Renders the PNG app icons from public/icons/icon.svg.
import sharp from "sharp";
import { readFile } from "node:fs/promises";

const dir = new URL("../public/icons/", import.meta.url);
const svg = await readFile(new URL("icon.svg", dir));

for (const [file, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["apple-touch-icon.png", 180]]) {
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(new URL(file, dir).pathname);
}

// Maskable: full-bleed background with the icon shrunk into the safe zone.
const inner = await sharp(svg, { density: 384 }).resize(360, 360).png().toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: "#007aff" } })
  .composite([{ input: inner, gravity: "centre" }])
  .png()
  .toFile(new URL("maskable-512.png", dir).pathname);
