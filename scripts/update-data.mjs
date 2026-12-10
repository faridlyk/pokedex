#!/usr/bin/env node
/**
 * Downloads every Pokémon species from PokeAPI (a single GraphQL request)
 * and writes two compact JSON files that the site loads instead of
 * hitting the API from the browser:
 *
 *   data/pokemon.json  – everything needed for the grid, filters and stats.
 *   data/details.json  – genus, Pokédex entry and abilities (loaded lazily).
 *
 * Usage: npm run data
 */
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const ENDPOINT = "https://graphql.pokeapi.co/v1beta2";
const ENGLISH = 9;
const STAT_ORDER = ["hp", "attack", "defense", "special-attack", "special-defense", "speed"];
const DATA_DIR = fileURLToPath(new URL("../data/", import.meta.url));

const QUERY = /* GraphQL */ `
  query Pokedex {
    generation(order_by: { id: asc }) {
      id
      generationnames(where: { language_id: { _eq: ${ENGLISH} } }) { name }
      region { regionnames(where: { language_id: { _eq: ${ENGLISH} } }) { name } }
    }
    pokemonspecies(order_by: { id: asc }) {
      id
      name
      generation_id
      pokemonspeciesnames(where: { language_id: { _eq: ${ENGLISH} } }) { name genus }
      pokemonspeciesflavortexts(
        where: { language_id: { _eq: ${ENGLISH} } }
        order_by: { version_id: desc }
        limit: 1
      ) { flavor_text }
      pokemons(where: { is_default: { _eq: true } }) {
        height
        weight
        pokemontypes(order_by: { slot: asc }) { type { name } }
        pokemonstats { base_stat stat { name } }
        pokemonabilities(order_by: { slot: asc }) {
          is_hidden
          ability {
            name
            abilitynames(where: { language_id: { _eq: ${ENGLISH} } }) { name }
          }
        }
      }
    }
  }
`;

/**
 * Shape of the GraphQL response (only the fields we query).
 * @typedef {{ language_id?: number, name: string }} Named
 * @typedef {object} ApiForm
 * @property {number} height
 * @property {number} weight
 * @property {{ type: { name: string } }[]} pokemontypes
 * @property {{ base_stat: number, stat: { name: string } }[]} pokemonstats
 * @property {{ is_hidden: boolean, ability: { name: string, abilitynames: Named[] } }[]} pokemonabilities
 * @typedef {object} ApiSpecies
 * @property {number} id
 * @property {string} name
 * @property {number} generation_id
 * @property {{ name: string, genus: string }[]} pokemonspeciesnames
 * @property {{ flavor_text: string }[]} pokemonspeciesflavortexts
 * @property {ApiForm[]} pokemons
 * @typedef {object} ApiData
 * @property {{ id: number, generationnames: Named[], region: { regionnames: Named[] } | null }[]} generation
 * @property {ApiSpecies[]} pokemonspecies
 */

/** @param {number} attempt */
const wait = (attempt) => new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));

/** @returns {Promise<ApiData>} */
async function query() {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: QUERY }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const json = await res.json();
      if (json.errors) throw new Error(JSON.stringify(json.errors));
      return json.data;
    } catch (error) {
      if (attempt >= 3) throw error;
      console.warn(`Request failed (${/** @type {Error} */ (error).message}), retrying…`);
      await wait(attempt);
    }
  }
}

/** Flavor texts come from the games and contain hard line breaks, form feeds and soft hyphens. */
const cleanText = (/** @type {string} */ text) =>
  text
    .replace(/\u00ad\s*/g, "") // Soft hyphens.
    .replace(/[\s\f]+/g, " ")
    .trim();

/** Turns "mr-mime" into "Mr Mime" for the rare case where PokeAPI lacks an English name. */
const titleCase = (/** @type {string} */ slug) =>
  slug.replace(/(^|-)(\w)/g, (_, sep, chr) => (sep ? " " : "") + chr.toUpperCase());

/** Writes an array as JSON with one record per line: compact, yet readable in diffs. */
const toJsonLines = (/** @type {unknown[]} */ list) =>
  `[\n${list.map((item) => JSON.stringify(item)).join(",\n")}\n]`;

const data = await query();

const generations = data.generation.map((gen) => ({
  id: gen.id,
  name: gen.generationnames[0]?.name ?? `Generation ${gen.id}`,
  region: gen.region?.regionnames[0]?.name ?? "",
}));

const pokemon = [];
/** @type {Record<number, {genus: string, flavor: string, abilities: {name: string, hidden: boolean}[]}>} */
const details = {};

for (const species of data.pokemonspecies) {
  const form = species.pokemons[0];
  if (!form) throw new Error(`Species #${species.id} (${species.name}) has no default form`);

  const stats = STAT_ORDER.map((name) => {
    const stat = form.pokemonstats.find((s) => s.stat.name === name);
    if (!stat) throw new Error(`#${species.id} is missing the ${name} stat`);
    return stat.base_stat;
  });

  pokemon.push({
    id: species.id,
    name: species.pokemonspeciesnames[0]?.name ?? titleCase(species.name),
    gen: species.generation_id,
    types: form.pokemontypes.map((t) => t.type.name),
    height: form.height,
    weight: form.weight,
    stats,
  });

  details[species.id] = {
    genus: species.pokemonspeciesnames[0]?.genus ?? "",
    flavor: cleanText(species.pokemonspeciesflavortexts[0]?.flavor_text ?? ""),
    abilities: form.pokemonabilities.map((a) => ({
      name: a.ability.abilitynames[0]?.name ?? titleCase(a.ability.name),
      hidden: a.is_hidden,
    })),
  };
}

pokemon.forEach((p, index) => {
  if (p.id !== index + 1) throw new Error(`Expected #${index + 1} but found #${p.id}`);
});

await mkdir(DATA_DIR, { recursive: true });
await writeFile(
  `${DATA_DIR}pokemon.json`,
  `{"generations":${JSON.stringify(generations)},\n"pokemon":${toJsonLines(pokemon)}}\n`,
);
await writeFile(`${DATA_DIR}details.json`, `${JSON.stringify(details)}\n`);

console.log(`✔ ${pokemon.length} Pokémon across ${generations.length} generations written to data/`);
