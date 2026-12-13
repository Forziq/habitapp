// Renders the PNG app icons from public/icons/icon.svg.
import sharp from "sharp";
import { readFile } from "node:fs/promises";

const dir = new URL("../public/icons/", import.meta.url);
const svg = await readFile(new URL("icon.svg", dir));

const BACKGROUND = "#08716b";

for (const [file, size] of [["icon-192.png", 192], ["icon-512.png", 512]]) {
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(new URL(file, dir).pathname);
}

// Full-bleed: iOS rounds the corners itself, and Android masks keep the icon inside their safe zone.
for (const [file, size, inner] of [["apple-touch-icon.png", 180, 180], ["maskable-512.png", 512, 410]]) {
  const icon = await sharp(svg, { density: 384 }).resize(inner, inner).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BACKGROUND } })
    .composite([{ input: icon, gravity: "centre" }])
    .flatten({ background: BACKGROUND })
    .png()
    .toFile(new URL(file, dir).pathname);
}
