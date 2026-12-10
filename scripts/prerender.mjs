#!/usr/bin/env node
/**
 * Bakes the first cards, the type chips and the generation options into
 * index.html so the page is useful at first paint, before app.js runs.
 * Content goes between <!--#name--> and <!--/name--> markers.
 *
 * Usage: npm run prerender  (pass --check to fail if index.html is stale)
 */
import { readFile, writeFile } from "node:fs/promises";
import {
  PRERENDER_COUNT,
  renderCard,
  renderGenerationOptions,
  renderTypeChips,
  TYPES,
} from "../assets/js/render.js";

const ROOT = new URL("../", import.meta.url);
const INDEX = new URL("index.html", ROOT);

/** @type {{ pokemon: import("../assets/js/render.js").Pokemon[], generations: import("../assets/js/render.js").Generation[] }} */
const data = JSON.parse(await readFile(new URL("data/pokemon.json", ROOT), "utf8"));
const original = await readFile(INDEX, "utf8");

/** @type {Record<string, string>} */
const blocks = {
  types: renderTypeChips(TYPES),
  generations: renderGenerationOptions(data.generations),
  count: `${data.pokemon.length} Pokémon`,
  cards: data.pokemon
    .slice(0, PRERENDER_COUNT)
    .map((p, index) => renderCard(p, index))
    .join(""),
};

let html = original;
for (const [name, content] of Object.entries(blocks)) {
  const pattern = new RegExp(`(<!--#${name}-->)[\\s\\S]*?(<!--/${name}-->)`);
  if (!pattern.test(html)) throw new Error(`Marker <!--#${name}--> not found in index.html`);
  html = html.replace(pattern, (_, open, close) => open + content + close);
}

// Keep the total in the title and meta tags in sync with the data.
html = html.replace(/\b\d{3,4}(?= Pokémon")/g, String(data.pokemon.length));
html = html.replace(/(<title>[^<]*?)\d{3,4}( Pokémon)/, `$1${data.pokemon.length}$2`);

if (process.argv.includes("--check")) {
  if (html !== original) {
    console.error("✖ index.html is out of date. Run `npm run prerender` and commit the result.");
    process.exit(1);
  }
  console.log("✔ index.html is up to date");
} else {
  await writeFile(INDEX, html);
  console.log(`✔ Prerendered ${PRERENDER_COUNT} cards into index.html`);
}
