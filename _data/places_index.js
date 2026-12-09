import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_FILE = path.join(__dirname, "places_index.json");
const USER_AGENT = "NotesAndPhotographsEleventy/1.0 (https://ssgvultan.pages.dev/)";

function normalizeQid(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().toUpperCase();
  return /^Q\d+$/.test(trimmed) ? trimmed : "";
}

function hasCompletePlaceData(entry) {
  return (
    typeof entry?.name === "string" &&
    entry.name.trim().length > 0 &&
    typeof entry?.lat === "number" &&
    Number.isFinite(entry.lat) &&
    typeof entry?.lon === "number" &&
    Number.isFinite(entry.lon)
  );
}

function extractCoordsFromP625(entity) {
  const claims = entity?.claims?.P625;
  if (!Array.isArray(claims) || claims.length === 0) return null;

  const preferred = claims.find((c) => c.rank === "preferred") || claims[0];
  const val = preferred?.mainsnak?.datavalue?.value;
  if (!val || typeof val.latitude !== "number" || typeof val.longitude !== "number") {
    return null;
  }

  return { lat: val.latitude, lon: val.longitude };
}

async function fetchWikidataEntities(qids) {
  const results = {};
  const chunkSize = 50;

  for (let i = 0; i < qids.length; i += chunkSize) {
    const batch = qids.slice(i, i + chunkSize);
    const url = new URL("https://www.wikidata.org/w/api.php");
    url.searchParams.set("action", "wbgetentities");
    url.searchParams.set("format", "json");
    url.searchParams.set("props", "labels|claims");
    url.searchParams.set("languages", "en");
    url.searchParams.set("ids", batch.join("|"));

    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json"
      }
    });

    if (!res.ok) {
      throw new Error(`Wikidata request failed (${res.status} ${res.statusText})`);
    }

    const json = await res.json();
    const entities = json?.entities || {};

    for (const qid of batch) {
      const entity = entities[qid];
      if (!entity || entity.missing !== undefined) continue;

      const name = entity.labels?.en?.value || null;
      const coords = extractCoordsFromP625(entity);

      results[qid] = {
        name,
        lat: coords ? coords.lat : null,
        lon: coords ? coords.lon : null
      };
    }
  }

  return results;
}

export default async function () {
  const raw = await fs.readFile(DATA_FILE, "utf8");
  const parsed = JSON.parse(raw);

  const indexData = {};
  for (const [rawKey, rawEntry] of Object.entries(parsed)) {
    const qid = normalizeQid(rawKey) || normalizeQid(rawEntry?.wikidata);
    if (!qid) continue;

    const entry = rawEntry && typeof rawEntry === "object" ? { ...rawEntry } : {};
    delete entry.id;
    delete entry.wikidata;
    indexData[qid] = entry;
  }

  const qidsToFetch = [];
  for (const [qid, entry] of Object.entries(indexData)) {
    if (!hasCompletePlaceData(entry)) {
      qidsToFetch.push(qid);
    }
  }

  if (qidsToFetch.length === 0) {
    return indexData;
  }

  let fetched = {};
  try {
    fetched = await fetchWikidataEntities(qidsToFetch);
  } catch (err) {
    console.warn(`[places_index] Could not fetch from Wikidata, using existing data: ${err.message}`);
    return indexData;
  }

  let updated = false;

  for (const qid of qidsToFetch) {
    const entry = indexData[qid];
    const info = fetched[qid];
    if (!info) continue;

    if ((!entry.name || !entry.name.trim()) && info.name) {
      entry.name = info.name;
      updated = true;
    }
    if (typeof entry.lat !== "number" && typeof info.lat === "number") {
      entry.lat = info.lat;
      updated = true;
    }
    if (typeof entry.lon !== "number" && typeof info.lon === "number") {
      entry.lon = info.lon;
      updated = true;
    }
  }

  if (updated) {
    await fs.writeFile(DATA_FILE, JSON.stringify(indexData, null, 2) + "\n", "utf8");
  }

  return indexData;
}


