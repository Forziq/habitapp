// Renders the PNG app icons from public/icons/icon.svg. The picture fills the square: iOS rounds the corners
// itself, and the mark stays inside the part Android's masks always show.
import sharp from "sharp";
import { readFile } from "node:fs/promises";

const dir = new URL("../public/icons/", import.meta.url);
const svg = await readFile(new URL("icon.svg", dir));

for (const [file, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["maskable-512.png", 512], ["apple-touch-icon.png", 180]]) {
  await sharp(svg, { density: 384 }).resize(size, size).flatten({ background: "#edf0f6" }).png().toFile(new URL(file, dir).pathname);
}
