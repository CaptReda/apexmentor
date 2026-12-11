// Renders the APEX app icons from an inline SVG. Run with: npm run icons
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const out = path.join(process.cwd(), "public", "icons");

/** @param {{ rounded: boolean, inset: number }} o */
function svg({ rounded, inset }) {
  const s = 512;
  const r = rounded ? 112 : 0;
  // Scale the peak glyph toward the centre so maskable / iOS crops never clip it.
  const k = 1 - inset;
  const p = (x, y) => [(s / 2 + (x - 256) * k).toFixed(1), (s / 2 + (y - 256) * k).toFixed(1)];
  const pt = (x, y) => p(x, y).join(",");
  const [bx1, by1] = p(186, 300);
  const [bx2, by2] = p(326, 300);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <defs>
    <radialGradient id="glow" cx="50%" cy="34%" r="70%">
      <stop offset="0" stop-color="#2a2620"/>
      <stop offset="1" stop-color="#07070a"/>
    </radialGradient>
    <linearGradient id="peak" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fbf7ec"/>
      <stop offset="1" stop-color="#cfc6ae"/>
    </linearGradient>
  </defs>
  <rect width="${s}" height="${s}" rx="${r}" fill="url(#glow)"/>
  <polyline points="${pt(118, 372)} ${pt(256, 130)} ${pt(394, 372)}" fill="none" stroke="url(#peak)" stroke-width="${46 * k}" stroke-linecap="round" stroke-linejoin="round"/>
  <line x1="${bx1}" y1="${by1}" x2="${bx2}" y2="${by2}" stroke="#3ddc97" stroke-width="${30 * k}" stroke-linecap="round"/>
</svg>`;
}

await mkdir(out, { recursive: true });
const jobs = [
  { file: "icon-192.png", size: 192, rounded: true, inset: 0 },
  { file: "icon-512.png", size: 512, rounded: true, inset: 0 },
  { file: "maskable-512.png", size: 512, rounded: false, inset: 0.22 },
  // iOS applies its own corner mask, so the touch icon is square and full-bleed.
  { file: "apple-touch-icon.png", size: 180, rounded: false, inset: 0.08 },
  { file: "badge-96.png", size: 96, rounded: false, inset: 0.1 },
  // Native iPhone app icon (square; iOS masks the corners).
  { file: "../../ios/APEXMentor/Assets.xcassets/AppIcon.appiconset/icon-1024.png", size: 1024, rounded: false, inset: 0.08, opaque: true },
];
for (const j of jobs) {
  // Flattened: App Store icons must not have an alpha channel.
  const img = sharp(Buffer.from(svg(j))).resize(j.size, j.size);
  await (j.opaque ? img.flatten({ background: "#0a0a0b" }) : img).png().toFile(path.join(out, j.file));
  console.log("wrote", j.file);
}
