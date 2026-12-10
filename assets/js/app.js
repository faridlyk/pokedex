import { artworkUrl, PRERENDER_COUNT, renderCard, renderDetail, statTotal } from "./render.js";

/** @typedef {import("./render.js").Pokemon} Pokemon */
/** @typedef {import("./render.js").Generation} Generation */
/** @typedef {import("./render.js").PokemonDetails} PokemonDetails */
/** @typedef {{ q: string, type: string, gen: string, sort: string }} Filters */

const DATA_URL = new URL("../../data/pokemon.json", import.meta.url);
const DETAILS_URL = new URL("../../data/details.json", import.meta.url);
const DEFAULT_SORT = "id";

/** @template {HTMLElement} T @param {string} selector @returns {T} */
const $ = (selector) => /** @type {T} */ (document.querySelector(selector));

const grid = /** @type {HTMLUListElement} */ ($("#grid"));
const count = $("#count");
const empty = $("#empty");
const search = /** @type {HTMLInputElement} */ ($("#search"));
const typeFilter = $("#type-filter");
const generationSelect = /** @type {HTMLSelectElement} */ ($("#generation"));
const sortSelect = /** @type {HTMLSelectElement} */ ($("#sort"));
const dialog = /** @type {HTMLDialogElement} */ ($("#detail"));
const dialogBody = $("#detail-body");
const toTop = $("#to-top");

/** @type {Pokemon[]} */
let pokemon = [];
/** @type {Map<number, Generation>} */
let generations = new Map();
/** @type {Map<number, HTMLLIElement>} */
const cards = new Map();
/** Pokémon currently shown, in display order (drives prev/next in the dialog). */
let visible = /** @type {Pokemon[]} */ ([]);
/** @type {Record<string, PokemonDetails> | null} */
let details = null;
/** @type {Promise<void> | null} */
let detailsRequest = null;
/** @type {Pokemon | null} */
let current = null;

/* ---------------------------------------------------------------- Filters */

/** Lowercase, accent-free and alphanumeric only, so "mr mime" matches "Mr. Mime" and "flabebe" matches "Flabébé". */
const normalize = (/** @type {string} */ text) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "") // Strip combining accents left by NFD.
    .toLowerCase()
    .replace(/[^a-z0-9♀♂]/g, "");

/** @type {Map<number, string>} */
const searchIndex = new Map();

/** @returns {Filters} */
function readFilters() {
  const params = new URLSearchParams(location.search);
  return {
    q: params.get("q") ?? "",
    type: params.get("type") ?? "",
    gen: params.get("gen") ?? "",
    sort: params.get("sort") ?? DEFAULT_SORT,
  };
}

/** @type {Filters} */
let filters = readFilters();

const collator = new Intl.Collator("en", { sensitivity: "base" });

/** @type {Record<string, (a: Pokemon, b: Pokemon) => number>} */
const SORTERS = {
  id: (a, b) => a.id - b.id,
  name: (a, b) => collator.compare(a.name, b.name),
  total: (a, b) => statTotal(a) - statTotal(b) || a.id - b.id,
  height: (a, b) => a.height - b.height || a.id - b.id,
  weight: (a, b) => a.weight - b.weight || a.id - b.id,
};

/** @param {Filters} f */
function query(f) {
  const raw = f.q.trim().replace(/^#/, "");
  const number = /^\d+$/.test(raw) ? String(Number(raw)) : null;
  const text = normalize(raw);
  const gen = Number(f.gen);

  const result = pokemon.filter(
    (p) =>
      (!f.type || p.types.includes(f.type)) &&
      (!gen || p.gen === gen) &&
      (!raw || (number ? String(p.id).startsWith(number) : searchIndex.get(p.id)?.includes(text))),
  );

  const descending = f.sort.startsWith("-");
  const compare = SORTERS[f.sort.replace("-", "")] ?? SORTERS.id;
  return result.sort(descending ? (a, b) => compare(b, a) : compare);
}

function syncControls() {
  if (document.activeElement !== search) search.value = filters.q;
  generationSelect.value = filters.gen;
  sortSelect.value = SORTERS[filters.sort.replace("-", "")] ? filters.sort : DEFAULT_SORT;
  for (const chip of typeFilter.querySelectorAll("button")) {
    chip.setAttribute("aria-pressed", String(chip.dataset.type === filters.type));
  }
}

/* ------------------------------------------------------------- Rendering */

/**
 * Cards are added as the user scrolls (infinite scroll) instead of creating all 1000+ up front:
 * less work at startup, a far smaller DOM and less memory on phones.
 */
const PAGE_SIZE = 48;
let painted = 0;
const sentinel = $("#sentinel");
const observer = new IntersectionObserver((entries) => entries[0]?.isIntersecting && paintMore(), {
  rootMargin: "0px 0px 1500px 0px",
});

/**
 * Returns the card element for each Pokémon, parsing the missing ones in a single pass.
 * @param {Pokemon[]} list
 */
function cardsFor(list) {
  const missing = list.filter((p) => !cards.has(p.id));
  if (missing.length) {
    const template = document.createElement("template");
    template.innerHTML = missing.map((p) => renderCard(p, PRERENDER_COUNT)).join("");
    for (const li of template.content.children) {
      cards.set(Number(/** @type {HTMLElement} */ (li).dataset.id), /** @type {HTMLLIElement} */ (li));
    }
  }
  return list.map((p) => /** @type {HTMLLIElement} */ (cards.get(p.id)));
}

/** Re-observing makes the observer report again, so tall screens keep filling up. */
function watchSentinel() {
  observer.unobserve(sentinel);
  if (painted < visible.length) observer.observe(sentinel);
}

function paint() {
  const first = cardsFor(visible.slice(0, PAGE_SIZE));
  const children = grid.children;
  // When the cards on screen (e.g. the prerendered ones) are already a prefix of the list, keep them.
  const isPrefix = children.length <= first.length && [...children].every((child, i) => child === first[i]);
  if (isPrefix) grid.append(...first.slice(children.length));
  else grid.replaceChildren(...first);
  painted = first.length;
  watchSentinel();
}

function paintMore() {
  const next = cardsFor(visible.slice(painted, painted + PAGE_SIZE));
  grid.append(...next);
  painted += next.length;
  watchSentinel();
}

function render() {
  syncControls();
  if (!pokemon.length) return; // Data still loading; prerendered cards stay in place.

  const next = query(filters);
  const unchanged = next.length === visible.length && next.every((p, i) => p === visible[i]);
  visible = next;
  if (!unchanged) paint();

  const total = pokemon.length;
  count.textContent = next.length === total ? `${total} Pokémon` : `${next.length} of ${total} Pokémon`;
  empty.hidden = next.length > 0;
}

/** Pending debounced URL update (Safari throttles history updates while typing). */
let urlTimer = 0;

function flushUrl() {
  clearTimeout(urlTimer);
  urlTimer = 0;
  const params = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(filters)) {
    if (value && !(key === "sort" && value === DEFAULT_SORT)) params.set(key, value);
    else params.delete(key);
  }
  const qs = params.toString();
  history.replaceState(history.state, "", qs ? `?${qs}` : location.pathname);
}

function writeUrl() {
  clearTimeout(urlTimer);
  urlTimer = window.setTimeout(flushUrl, 250);
}

/** @param {Partial<Filters>} patch */
function setFilters(patch) {
  filters = { ...filters, ...patch };
  render();
  writeUrl();
  // Keep the results in view when the user changes filters deep in the list.
  const top = grid.getBoundingClientRect().top + scrollY - 160;
  if (scrollY > top) scrollTo({ top, behavior: "instant" });
}

/* ----------------------------------------------------------------- Detail */

function loadDetails() {
  detailsRequest ??= fetch(DETAILS_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((json) => {
      details = json;
    })
    .catch((error) => {
      detailsRequest = null; // Allow a retry on the next open.
      console.error("Could not load Pokémon details", error);
    });
  return detailsRequest;
}

function renderCurrent() {
  if (!current) return;
  const p = current;
  dialogBody.innerHTML = renderDetail(p, details?.[p.id] ?? null, generations.get(p.gen));
  dialog.className = `detail t-${p.types[0]}`;

  // Bar widths are set through the CSSOM so the page works under a strict CSP.
  for (const bar of dialogBody.querySelectorAll(".stat-bar > span")) {
    const value = Number(/** @type {HTMLElement} */ (bar).dataset.value);
    /** @type {HTMLElement} */ (bar).style.setProperty("--value", String(Math.min(value / 200, 1)));
  }

  // Swap in the full-size artwork once it has downloaded (skipped on Save-Data).
  const connection = /** @type {{ connection?: { saveData?: boolean } }} */ (navigator).connection;
  if (!connection?.saveData) {
    const hiRes = new Image();
    hiRes.src = artworkUrl(p.id);
    hiRes
      .decode()
      .then(() => {
        if (current !== p) return;
        dialogBody.querySelector(".detail-hero source")?.remove();
      })
      .catch(() => {});
  }

  const index = visible.indexOf(p);
  for (const button of dialog.querySelectorAll("[data-nav]")) {
    const target = visible[index + Number(/** @type {HTMLElement} */ (button).dataset.nav)];
    /** @type {HTMLButtonElement} */ (button).disabled = !target;
    button.setAttribute(
      "aria-label",
      `${Number(/** @type {HTMLElement} */ (button).dataset.nav) < 0 ? "Previous" : "Next"}${target ? `: ${target.name}` : ""}`,
    );
  }
}

/**
 * @param {number} id
 * @param {"push" | "replace" | "none"} historyMode
 */
function openDetail(id, historyMode) {
  const p = pokemon[id - 1];
  if (!p) return;
  current = p;
  renderCurrent();
  if (!details) loadDetails().then(() => current === p && renderCurrent());

  if (historyMode !== "none") {
    if (urlTimer) flushUrl(); // The list entry must hold the current filters before we push.
    const params = new URLSearchParams(location.search);
    params.set("pokemon", String(id));
    const url = `?${params}`;
    if (historyMode === "push") history.pushState({ detail: true }, "", url);
    else history.replaceState(history.state, "", url);
  }
  document.title = `${p.name} — Pokédex`;
  if (!dialog.open) dialog.showModal();
}

const baseTitle = document.title;

function onDialogClose() {
  current = null;
  document.title = baseTitle;
  const params = new URLSearchParams(location.search);
  if (!params.has("pokemon")) return;
  // Undo our own history entry so Back doesn't reopen the dialog; otherwise just clean the URL.
  if (history.state?.detail) history.back();
  else {
    params.delete("pokemon");
    const qs = params.toString();
    history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
  }
}

/** @param {number} step */
function navigate(step) {
  if (!current) return;
  const target = visible[visible.indexOf(current) + step];
  if (target) openDetail(target.id, "replace");
}

/* ----------------------------------------------------------------- Events */

function bindEvents() {
  search.addEventListener("input", () => setFilters({ q: search.value }));

  typeFilter.addEventListener("click", (event) => {
    const chip = /** @type {HTMLElement} */ (event.target).closest("button");
    if (!chip) return;
    const type = chip.dataset.type ?? "";
    // Clicking the active type again clears it.
    setFilters({ type: type === filters.type ? "" : type });
  });

  generationSelect.addEventListener("change", () => setFilters({ gen: generationSelect.value }));
  sortSelect.addEventListener("change", () => setFilters({ sort: sortSelect.value }));

  $("#reset").addEventListener("click", () => {
    setFilters({ q: "", type: "", gen: "" });
    search.focus();
  });

  grid.addEventListener("click", (event) => {
    const mouse = /** @type {MouseEvent} */ (event);
    if (mouse.button !== 0 || mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey) return;
    const card = /** @type {HTMLElement | null} */ (
      /** @type {HTMLElement} */ (event.target).closest(".card")
    );
    if (!card || !pokemon.length) return;
    event.preventDefault();
    openDetail(Number(card.dataset.id), "push");
  });

  // Warm up details.json as soon as the user shows intent to open a card.
  grid.addEventListener("pointerover", () => pokemon.length && loadDetails(), { once: true });
  grid.addEventListener("focusin", () => pokemon.length && loadDetails(), { once: true });

  dialog.addEventListener("close", onDialogClose);
  dialog.addEventListener("click", (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (target === dialog || target.closest("[data-close]")) dialog.close();
    const nav = target.closest("[data-nav]");
    if (nav) navigate(Number(/** @type {HTMLElement} */ (nav).dataset.nav));
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") navigate(-1);
    if (event.key === "ArrowRight") navigate(1);
  });

  addEventListener("popstate", () => {
    filters = readFilters();
    render();
    const id = Number(new URLSearchParams(location.search).get("pokemon"));
    if (id) openDetail(id, "none");
    else if (dialog.open) dialog.close();
  });

  addEventListener("keydown", (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (event.key === "/" && !dialog.open && !target.matches("input, select, textarea")) {
      event.preventDefault();
      search.focus();
      search.select();
    }
  });

  toTop.addEventListener("click", () => {
    scrollTo({ top: 0 });
    search.focus({ preventScroll: true });
  });
  const showToTop = () => {
    toTop.hidden = scrollY < innerHeight * 1.5;
  };
  addEventListener("scroll", showToTop, { passive: true });
  showToTop();
}

/* ------------------------------------------------------------------- Init */

async function init() {
  syncControls();
  bindEvents();

  const res = await fetch(DATA_URL);
  if (!res.ok) throw new Error(`Could not load ${DATA_URL}: HTTP ${res.status}`);
  const data = await res.json();
  pokemon = data.pokemon;
  generations = new Map(data.generations.map((/** @type {Generation} */ g) => [g.id, g]));
  for (const p of pokemon) searchIndex.set(p.id, normalize(p.name));

  // Adopt the prerendered cards; the rest are created on demand while painting.
  for (const li of grid.querySelectorAll(":scope > .card")) {
    cards.set(Number(/** @type {HTMLElement} */ (li).dataset.id), /** @type {HTMLLIElement} */ (li));
  }
  render(); // Also applies any filter the user picked while the data was loading.

  const id = Number(new URLSearchParams(location.search).get("pokemon"));
  if (id) openDetail(id, "none");
}

init().catch((error) => {
  console.error(error);
  count.textContent = "Couldn’t load the Pokédex. Check your connection and reload the page.";
});

if ("serviceWorker" in navigator && location.protocol === "https:") {
  addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((error) => console.warn("Service worker:", error));
  });
}
