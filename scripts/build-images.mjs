#!/usr/bin/env node
/**
 * Builds the optimized images the site serves itself:
 *
 *   img/pokemon/{id}.avif  – 240×240 thumbnails of the official artwork
 *                            (~7 KB each instead of ~140 KB PNGs).
 *   assets/icons/*         – favicon, Apple touch icon and PWA icons.
 *
 * Existing thumbnails are kept; pass --force to rebuild them all.
 * Usage: npm run images [-- --force]
 */
import { access, mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { artworkUrl } from "../assets/js/render.js";

const ROOT = new URL("../", import.meta.url);
const OUT_DIR = fileURLToPath(new URL("img/pokemon/", ROOT));
const ICON_DIR = fileURLToPath(new URL("assets/icons/", ROOT));
const ICON_SOURCE = `${ICON_DIR}icon-512.png`;
const SIZE = 240;
const CONCURRENCY = 12;
const force = process.argv.includes("--force");

const exists = (/** @type {string} */ path) =>
  access(path).then(
    () => true,
    () => false,
  );

/** @param {string} url */
async function download(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      if (attempt >= 3) throw new Error(`${url}: ${/** @type {Error} */ (error).message}`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

/** @param {number} id */
async function buildThumbnail(id) {
  const file = `${OUT_DIR}${id}.avif`;
  if (!force && (await exists(file))) return false;
  const png = await download(artworkUrl(id));
  await sharp(png)
    .trim({ threshold: 0 })
    .resize(SIZE, SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .avif({ quality: 55, effort: 6 })
    .toFile(file);
  return true;
}

async function buildThumbnails() {
  const { pokemon } = JSON.parse(await readFile(new URL("data/pokemon.json", ROOT), "utf8"));
  await mkdir(OUT_DIR, { recursive: true });

  const queue = pokemon.map((/** @type {{id: number}} */ p) => p.id);
  let built = 0;
  let done = 0;
  const worker = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      if (await buildThumbnail(id)) built++;
      if (++done % 100 === 0) console.log(`  ${done}/${pokemon.length}`);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log(`✔ Thumbnails ready (${built} built, ${pokemon.length - built} already up to date)`);
}

async function buildIcons() {
  const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
  const white = { r: 255, g: 255, b: 255, alpha: 1 };
  const icon = (/** @type {number} */ size, /** @type {number} */ padding, background = transparent) =>
    sharp(ICON_SOURCE)
      .resize(size - padding * 2, size - padding * 2, { fit: "contain", background: transparent })
      .extend({ top: padding, bottom: padding, left: padding, right: padding, background })
      .flatten(background === transparent ? false : { background })
      .png({ compressionLevel: 9, palette: true });

  await Promise.all([
    icon(32, 0).toFile(`${ICON_DIR}favicon-32.png`),
    icon(192, 0).toFile(`${ICON_DIR}icon-192.png`),
    // iOS fills transparency with black, so the touch icon gets a solid background.
    icon(180, 18, white).toFile(`${ICON_DIR}apple-touch-icon.png`),
    // Maskable icons must keep their content inside the central 80% "safe zone".
    icon(512, 72, white).toFile(`${ICON_DIR}icon-maskable-512.png`),
  ]);
  console.log("✔ Icons ready");
}

/** 1200×630 social preview (Open Graph / Twitter card). Kept if it already exists. */
async function buildOgImage() {
  const file = fileURLToPath(new URL("assets/og-image.png", ROOT));
  if (!force && (await exists(file))) return;

  const featured = [
    { id: 6, size: 420, left: 730, top: 120 },
    { id: 25, size: 290, left: 920, top: 320 },
    { id: 1, size: 250, left: 660, top: 370 },
  ];
  const artwork = await Promise.all(
    featured.map(async ({ id, size, left, top }) => ({
      input: await sharp(await download(artworkUrl(id)))
        .resize(size, size)
        .toBuffer(),
      left,
      top,
    })),
  );
  const background = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
      <defs>
        <radialGradient id="glow" cx="78%" cy="60%" r="60%">
          <stop offset="0" stop-color="#ff7a59"/><stop offset="1" stop-color="#b3200b"/>
        </radialGradient>
      </defs>
      <rect width="1200" height="630" fill="url(#glow)"/>
      <circle cx="960" cy="380" r="300" fill="#fff" opacity="0.08"/>
      <text x="80" y="300" font-family="Rubik, Arial, Helvetica, sans-serif" font-size="104"
            font-weight="800" fill="#fff" letter-spacing="-3">Pokédex</text>
      <text font-family="Rubik, Arial, Helvetica, sans-serif" font-size="38" fill="#fff" opacity="0.92">
        <tspan x="84" y="372">All 1025 Pokémon.</tspan>
        <tspan x="84" y="422">Search, filter, explore.</tspan>
      </text>
    </svg>`);
  const logo = await sharp(ICON_SOURCE).resize(120, 120).toBuffer();

  await sharp(background)
    .composite([{ input: logo, left: 84, top: 110 }, ...artwork])
    .png({ compressionLevel: 9, palette: true })
    .toFile(file);
  console.log("✔ Social preview image ready");
}

await buildIcons();
await buildOgImage();
await buildThumbnails();
