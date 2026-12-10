# Pokédex

A fast, accessible Pokédex with all **1025 Pokémon**, from Kanto to Paldea. Search by name or number, filter by type and generation, sort by stats, and open any Pokémon for its Pokédex entry, abilities and base stats.

**[Open the Pokédex →](https://faridlyk.github.io/pokedex/)**

[![Pokédex preview](assets/og-image.png)](https://faridlyk.github.io/pokedex/)

## Features

- **Instant search** by name or number (`25`, `#025`, `mr mime` and `flabebe` all work). Press <kbd>/</kbd> to focus it.
- **Filters** by type and generation, and **sorting** by number, name, base stat total, height or weight.
- **Detail view** with Pokédex entry, genus, abilities (hidden ones marked) and base stat bars. Use <kbd>←</kbd> / <kbd>→</kbd> to browse and <kbd>Esc</kbd> to close.
- **Shareable URLs**: filters and the open Pokémon live in the URL (e.g. [`?type=dragon&pokemon=149`](https://faridlyk.github.io/pokedex/?type=dragon&pokemon=149)), and the browser's Back button closes the detail view.
- **Light and dark themes** that follow the system setting.
- **Installable and offline-ready** (PWA with a service worker).
- **Accessible**: semantic HTML, keyboard navigation, visible focus, WCAG AA colour contrast and reduced-motion support.

## Performance

Lighthouse (mobile, simulated slow 4G): **100** Performance · **100** Accessibility · **100** Best Practices · **100** SEO — First Contentful Paint 0.8 s, Largest Contentful Paint 1.0 s, Total Blocking Time 0 ms, Cumulative Layout Shift 0.

|                          | v1 (fetching PokeAPI in the browser) | v2 (this version) |
| ------------------------ | ------------------------------------ | ----------------- |
| First card on screen     | ~780 ms                              | **~90 ms**        |
| Pokémon available at 20s | 96 of 1025                           | **1025 of 1025**  |
| Requests at 20s          | 197 (and still going)                | **20**            |
| Data transferred         | 14.8 MB at 20 s (~150 MB in total)   | **0.19 MB**       |

How:

- **No API calls at runtime.** A build script downloads everything from PokeAPI with one GraphQL query and stores it as a 24 KB (gzipped) JSON file. Pokédex entries and abilities live in a second file that is only fetched when the detail view is about to open.
- **Optimized images.** The official artwork is served as self-hosted 240 px AVIF thumbnails (~7 KB each instead of ~140 KB PNGs), lazy-loaded, with explicit dimensions. Browsers without AVIF support fall back to the original PNG.
- **Prerendered HTML.** The first 30 cards are baked into `index.html`, so they paint before any JavaScript runs (the page also works without JavaScript).
- **Infinite scroll.** Cards are created as you scroll rather than all at once, keeping the DOM small; `content-visibility` skips rendering of off-screen cards.
- **No framework, no runtime dependencies.** About 8 KB of vanilla ES modules and 5 KB of CSS (gzipped), a self-hosted subset of the Rubik font with metric-matched fallback (no layout shift when it loads), and preloads for every critical resource.
- **Service worker.** Thumbnails are cached forever and the app works offline; HTML, CSS, JS and data are network-first so a new deploy is picked up immediately.

## Project structure

```
index.html              Page markup (cards, type chips and generations are prerendered into it)
sw.js                   Service worker
manifest.webmanifest    PWA manifest
assets/
  css/styles.css        All styles (design tokens, light/dark themes)
  js/app.js             Search, filters, infinite scroll, detail dialog, URL state
  js/render.js          Pure HTML templates shared by the browser and the build scripts
  fonts/                Rubik (Latin subset, variable weight)
  icons/                Favicon, Apple touch icon and PWA icons
data/
  pokemon.json          Name, types, generation, height, weight and base stats
  details.json          Genus, Pokédex entry and abilities (loaded on demand)
img/pokemon/            240 px AVIF thumbnails, one per Pokémon
scripts/
  update-data.mjs       Fetches data/ from the PokeAPI GraphQL endpoint
  build-images.mjs      Builds the thumbnails, icons and social preview image
  prerender.mjs         Injects the first cards into index.html
```

## Development

Requires [Node.js](https://nodejs.org/) 20 or newer (only for development; the site itself has no build step).

```bash
npm install
npm run dev        # http://localhost:5173
npm run check      # lint + type-check + verify index.html is up to date
npm run format     # auto-format and fix lint issues
```

The JavaScript is type-checked by TypeScript through JSDoc comments, so it runs in the browser as written.

### Updating the data

When new Pokémon are released and PokeAPI has them, run:

```bash
npm run update
```

This refreshes `data/`, builds thumbnails for any new Pokémon (existing ones are kept; add `-- --force` to `npm run images` to rebuild them all) and re-prerenders `index.html`. Commit the result. If you change `assets/js/render.js`, run `npm run prerender` so the prerendered HTML matches.

## Deployment

The repository root is the website, so GitHub Pages serves it as-is from the `main` branch: no build step or workflow is needed. `.nojekyll` tells Pages to skip Jekyll processing.

After changing the service worker's caching strategy, bump `VERSION` in `sw.js` to clear old caches.

## Credits

- Data and artwork from [PokeAPI](https://pokeapi.co/).
- Code by [faridlyk](https://github.com/faridlyk), released under the [MIT License](LICENSE).

Pokémon and Pokémon character names are trademarks of Nintendo, Creatures Inc. and GAME FREAK inc. This is an unofficial fan project, not affiliated with or endorsed by them.
