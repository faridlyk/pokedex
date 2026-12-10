/**
 * Pure rendering helpers shared by the browser (app.js) and the build
 * scripts (scripts/prerender.mjs), so prerendered and client-rendered
 * markup are always identical. No DOM access in this file.
 */

/**
 * @typedef {object} Pokemon
 * @property {number} id
 * @property {string} name
 * @property {number} gen
 * @property {string[]} types
 * @property {number} height  Decimetres.
 * @property {number} weight  Hectograms.
 * @property {number[]} stats [hp, attack, defense, special-attack, special-defense, speed]
 *
 * @typedef {object} Generation
 * @property {number} id
 * @property {string} name
 * @property {string} region
 *
 * @typedef {object} PokemonDetails
 * @property {string} genus
 * @property {string} flavor
 * @property {{ name: string, hidden: boolean }[]} abilities
 */

export const TYPES = /** @type {const} */ ([
  "normal",
  "fire",
  "water",
  "grass",
  "electric",
  "ice",
  "fighting",
  "poison",
  "ground",
  "flying",
  "psychic",
  "bug",
  "rock",
  "ghost",
  "dragon",
  "dark",
  "steel",
  "fairy",
]);

export const STAT_LABELS = ["HP", "Attack", "Defense", "Sp. Atk", "Sp. Def", "Speed"];

/** Number of cards baked into index.html so they paint before any JavaScript runs. */
export const PRERENDER_COUNT = 30;

/** Cards (in DOM order) whose images load eagerly; they are above the fold on most screens. */
const EAGER_IMAGES = 12;

const ARTWORK_BASE =
  "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/";

/** Full-size (475px PNG) official artwork, used for the detail view and as a legacy fallback. */
export const artworkUrl = (/** @type {number} */ id) => `${ARTWORK_BASE}${id}.png`;

/** Self-hosted 240px AVIF thumbnail. */
export const thumbUrl = (/** @type {number} */ id) => `img/pokemon/${id}.avif`;

export const formatId = (/** @type {number} */ id) => `#${String(id).padStart(3, "0")}`;

export const formatHeight = (/** @type {number} */ dm) => `${(dm / 10).toFixed(1)} m`;

export const formatWeight = (/** @type {number} */ hg) => `${(hg / 10).toFixed(1)} kg`;

export const capitalize = (/** @type {string} */ text) => text.charAt(0).toUpperCase() + text.slice(1);

export const statTotal = (/** @type {Pokemon} */ p) => p.stats.reduce((sum, value) => sum + value, 0);

/** @type {Record<string, string>} */
const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export const escapeHtml = (/** @type {string} */ text) => text.replace(/[&<>"']/g, (chr) => ESCAPES[chr]);

/** @param {string[]} types */
export const renderTypes = (types) =>
  `<ul class="types">${types.map((t) => `<li class="type t-${t}">${capitalize(t)}</li>`).join("")}</ul>`;

/**
 * `<picture>` with the AVIF thumbnail; browsers without AVIF support fall back to the original PNG.
 * @param {number} id
 * @param {{ className: string, size: number, loading?: "eager" | "lazy", priority?: boolean }} options
 */
export const renderPicture = (id, { className, size, loading = "lazy", priority = false }) =>
  `<picture><source srcset="${thumbUrl(id)}" type="image/avif">` +
  `<img class="${className}" src="${artworkUrl(id)}" alt="" width="${size}" height="${size}" ` +
  `loading="${loading}" decoding="async"${priority ? ' fetchpriority="high"' : ""}></picture>`;

/**
 * @param {Pokemon} p
 * @param {number} index Position in the initial grid; drives image loading priority.
 */
export function renderCard(p, index) {
  const name = escapeHtml(p.name);
  const id = formatId(p.id);
  return (
    `<li class="card t-${p.types[0]}" data-id="${p.id}">` +
    `<a class="card-link" href="?pokemon=${p.id}">` +
    `<span class="card-watermark" aria-hidden="true">${id}</span>` +
    `<span class="card-art">${renderPicture(p.id, {
      className: "card-img",
      size: 120,
      loading: index < EAGER_IMAGES ? "eager" : "lazy",
      priority: index < 4,
    })}</span>` +
    `<span class="card-id">${id}</span>` +
    `<h2 class="card-name">${name}</h2>` +
    renderTypes(p.types) +
    `<span class="card-meta"><span>${formatHeight(p.height)}</span><span>${formatWeight(p.weight)}</span></span>` +
    "</a></li>"
  );
}

/** @param {readonly string[]} types */
export const renderTypeChips = (types) =>
  [
    '<button type="button" class="chip chip-all" data-type="" aria-pressed="true">All types</button>',
    ...types.map(
      (t) =>
        `<button type="button" class="chip t-${t}" data-type="${t}" aria-pressed="false">${capitalize(t)}</button>`,
    ),
  ].join("");

/** @param {Generation[]} generations */
export const renderGenerationOptions = (generations) =>
  [
    '<option value="">All generations</option>',
    ...generations.map(
      (g) =>
        `<option value="${g.id}">${escapeHtml(g.name)}${g.region ? ` · ${escapeHtml(g.region)}` : ""}</option>`,
    ),
  ].join("");

/** "Gen I · Kanto" */
const formatGeneration = (/** @type {Pokemon} */ p, /** @type {Generation | undefined} */ g) =>
  g ? [g.name.replace("Generation", "Gen"), g.region].filter(Boolean).join(" · ") : `Gen ${p.gen}`;

/** Colour band for a base stat, used by the detail view bars. */
const statLevel = (/** @type {number} */ value) =>
  value < 50 ? "low" : value < 80 ? "mid" : value < 110 ? "good" : "high";

/**
 * Body of the detail dialog. `details` is null while data/details.json is loading.
 * @param {Pokemon} p
 * @param {PokemonDetails | null} details
 * @param {Generation | undefined} generation
 */
export function renderDetail(p, details, generation) {
  const name = escapeHtml(p.name);
  const loading = '<span class="skeleton" aria-hidden="true"></span>';
  const abilities = details
    ? details.abilities
        .map((a) => `<li>${escapeHtml(a.name)}${a.hidden ? ' <span class="badge">Hidden</span>' : ""}</li>`)
        .join("")
    : `<li>${loading}</li>`;
  const stats = p.stats
    .map(
      (value, i) =>
        `<div class="stat stat-${statLevel(value)}"><dt>${STAT_LABELS[i]}</dt><dd>` +
        `<span class="stat-value">${value}</span>` +
        `<span class="stat-bar"><span data-value="${value}"></span></span></dd></div>`,
    )
    .join("");

  return (
    `<header class="detail-hero t-${p.types[0]}">` +
    `<span class="detail-watermark" aria-hidden="true">${formatId(p.id)}</span>` +
    renderPicture(p.id, { className: "detail-img", size: 240, loading: "eager", priority: true }) +
    "</header>" +
    '<div class="detail-content">' +
    `<p class="detail-id">${formatId(p.id)}</p>` +
    `<h2 class="detail-name" id="detail-title">${name}</h2>` +
    `<p class="detail-genus">${details ? escapeHtml(details.genus) : loading}</p>` +
    renderTypes(p.types) +
    `<p class="detail-flavor">${details ? escapeHtml(details.flavor) : loading}</p>` +
    '<dl class="detail-facts">' +
    `<div><dt>Height</dt><dd>${formatHeight(p.height)}</dd></div>` +
    `<div><dt>Weight</dt><dd>${formatWeight(p.weight)}</dd></div>` +
    `<div><dt>Generation</dt><dd>${escapeHtml(formatGeneration(p, generation))}</dd></div>` +
    `<div><dt>Abilities</dt><dd><ul class="abilities">${abilities}</ul></dd></div>` +
    "</dl>" +
    '<h3 class="detail-subtitle">Base stats</h3>' +
    `<dl class="stats">${stats}<div class="stat stat-total"><dt>Total</dt><dd><span class="stat-value">${statTotal(p)}</span></dd></div></dl>` +
    "</div>"
  );
}
