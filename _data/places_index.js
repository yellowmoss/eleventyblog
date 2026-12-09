import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_FILE = path.join(__dirname, "places_index.json");
const CONTENT_DIR = path.resolve(__dirname, ".."); // Change to path.resolve(__dirname, "../src") if needed
const USER_AGENT = "NotesAndPhotographsEleventy/1.0 (https://ssgvultan.pages.dev/)";

const SKIP_DIRS = new Set(["node_modules", "_site", ".git", ".github", "_data", "_includes", "_layouts"]);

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

async function collectMarkdownFiles(dir) {
  const files = [];
  let entries = [];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return files;
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        files.push(...(await collectMarkdownFiles(path.join(dir, entry.name))));
      }
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      files.push(path.join(dir, entry.name));
    }
  }

  return files;
}

function extractPlaceQidsFromFrontmatter(markdown) {
  const match = markdown.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return [];

  const fm = match[1];
  const qids = [];

  // Matches: place: Q90 or place: Q90, Q736742 or place: "Q90"
  const inlineMatch = fm.match(/^place\s*:\s*(.+)$/m);
  if (inlineMatch) {
    const rawVal = inlineMatch[1].trim().replace(/^["']|["']$/g, "");
    for (const part of rawVal.split(",")) {
      const qid = normalizeQid(part.replace(/^["']|["']$/g, ""));
      if (qid) qids.push(qid);
    }
  }

  // Matches YAML list syntax under place:
  // place:
  //   - Q90
  //   - Q736742
  const blockMatch = fm.match(/^place\s*:\s*\r?\n((?:\s*-\s*.+\r?\n?)+)/m);
  if (blockMatch) {
    const lines = blockMatch[1].split(/\r?\n/);
    for (const line of lines) {
      const itemMatch = line.match(/^\s*-\s*(.+)$/);
      if (itemMatch) {
        const qid = normalizeQid(itemMatch[1].trim().replace(/^["']|["']$/g, ""));
        if (qid) qids.push(qid);
      }
    }
  }

  return qids;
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
  let parsed = {};
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    parsed = JSON.parse(raw);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }

  const indexData = {};
  let changed = false;

  for (const [rawKey, rawEntry] of Object.entries(parsed)) {
    const qid = normalizeQid(rawKey);
    if (!qid) {
      changed = true;
      continue;
    }
    const entry = rawEntry && typeof rawEntry === "object" ? { ...rawEntry } : {};
    delete entry.id;
    delete entry.wikidata;
    indexData[qid] = entry;
  }

  // Discover any Q-IDs referenced in article frontmatter
  const mdFiles = await collectMarkdownFiles(CONTENT_DIR);
  const discoveredQids = new Set();
  for (const file of mdFiles) {
    const content = await fs.readFile(file, "utf8");
    for (const qid of extractPlaceQidsFromFrontmatter(content)) {
      discoveredQids.add(qid);
    }
  }

  for (const qid of discoveredQids) {
    if (!Object.prototype.hasOwnProperty.call(indexData, qid)) {
      indexData[qid] = {};
      changed = true;
    }
  }

  const qidsToFetch = [];
  for (const [qid, entry] of Object.entries(indexData)) {
    if (!hasCompletePlaceData(entry)) {
      qidsToFetch.push(qid);
    }
  }

  if (qidsToFetch.length > 0) {
    try {
      const fetched = await fetchWikidataEntities(qidsToFetch);

      for (const qid of qidsToFetch) {
        const entry = indexData[qid];
        const info = fetched[qid];
        if (!info) continue;

        if ((!entry.name || !entry.name.trim()) && info.name) {
          entry.name = info.name;
          changed = true;
        }
        if (typeof entry.lat !== "number" && typeof info.lat === "number") {
          entry.lat = info.lat;
          changed = true;
        }
        if (typeof entry.lon !== "number" && typeof info.lon === "number") {
          entry.lon = info.lon;
          changed = true;
        }
      }
    } catch (err) {
      console.warn(`[places_index] Could not fetch from Wikidata, using existing data: ${err.message}`);
    }
  }

  if (changed) {
    await fs.writeFile(DATA_FILE, JSON.stringify(indexData, null, 2) + "\n", "utf8");
  }

  return indexData;
}


