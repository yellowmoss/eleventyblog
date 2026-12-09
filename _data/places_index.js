import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Match your actual JSON filename in _data/

const DATA_FILE = path.join(__dirname, "places_index.json");
const CONTENT_DIR = path.resolve(__dirname, "..");
const USER_AGENT = "NotesAndPhotographsEleventy/1.0 (https://ssgvultan.pages.dev/)";
const TARGET_LANGS = ["en", "fr", "el"];

const SKIP_DIRS = new Set([
  "node_modules",
  "_site",
  ".git",
  ".github",
  "_data",
  "_includes",
  "_layouts"
]);

function normalizeQid(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().toUpperCase();
  return /^Q\d+$/.test(trimmed) ? trimmed : "";
}

function isCompleteEntry(entry) {
  const hasCoords =
    typeof entry?.lat === "number" &&
    Number.isFinite(entry.lat) &&
    typeof entry?.lon === "number" &&
    Number.isFinite(entry.lon);

  const hasNames =
    entry?.names &&
    typeof entry.names === "object" &&
    typeof entry.names.en === "string" &&
    entry.names.en.trim().length > 0 &&
    typeof entry.names.fr === "string" &&
    entry.names.fr.trim().length > 0 &&
    typeof entry.names.el === "string" &&
    entry.names.el.trim().length > 0;

  return Boolean(hasCoords && hasNames);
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

function extractPlaceQids(markdown) {
  const match = markdown.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return [];

  const fm = match[1];
  const qids = [];

  const inlineMatch = fm.match(/^place\s*:\s*(.+)$/m);
  if (inlineMatch) {
    const rawVal = inlineMatch[1].trim().replace(/^["']|["']$/g, "");
    for (const part of rawVal.split(",")) {
      const qid = normalizeQid(part.replace(/^["']|["']$/g, ""));
      if (qid) qids.push(qid);
    }
  }

  const blockMatch = fm.match(/^place\s*:\s*\r?\n((?:\s*-\s*.+\r?\n?)+)/m);
  if (blockMatch) {
    for (const line of blockMatch[1].split(/\r?\n/)) {
      const itemMatch = line.match(/^\s*-\s*(.+)$/);
      if (itemMatch) {
        const qid = normalizeQid(itemMatch[1].trim().replace(/^["']|["']$/g, ""));
        if (qid) qids.push(qid);
      }
    }
  }

  return qids;
}

function extractCoords(entity) {
  const claims = entity?.claims?.P625;
  if (!Array.isArray(claims) || claims.length === 0) return null;

  const preferred = claims.find((c) => c.rank === "preferred") || claims[0];
  const val = preferred?.mainsnak?.datavalue?.value;
  if (!val || typeof val.latitude !== "number" || typeof val.longitude !== "number") {
    return null;
  }

  return { lat: val.latitude, lon: val.longitude };
}

async function fetchFromWikidata(qids) {
  const results = {};
  const chunkSize = 50;

  for (let i = 0; i < qids.length; i += chunkSize) {
    const batch = qids.slice(i, i + chunkSize);
    const url = new URL("https://www.wikidata.org/w/api.php");
    url.searchParams.set("action", "wbgetentities");
    url.searchParams.set("format", "json");
    url.searchParams.set("props", "labels|claims");
    url.searchParams.set("languages", TARGET_LANGS.join("|"));
    url.searchParams.set("ids", batch.join("|"));

    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json"
      }
    });

    if (!res.ok) {
      throw new Error(`Wikidata error ${res.status} ${res.statusText}`);
    }

    const json = await res.json();
    const entities = json?.entities || {};

    for (const qid of batch) {
      const entity = entities[qid];
      if (!entity || entity.missing !== undefined) continue;

      const labels = entity.labels || {};
      const coords = extractCoords(entity);

      results[qid] = {
        names: {
          en: labels.en?.value || null,
          fr: labels.fr?.value || null,
          el: labels.el?.value || null
        },
        lat: coords ? coords.lat : null,
        lon: coords ? coords.lon : null
      };
    }
  }

  return results;
}

export default async function () {
  let diskData = {};
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    diskData = JSON.parse(raw);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }

  const indexData = {};
  for (const [rawKey, rawEntry] of Object.entries(diskData)) {
    const qid = normalizeQid(rawKey);
    if (!qid) continue;

    const entry = rawEntry && typeof rawEntry === "object" ? { ...rawEntry } : {};
    delete entry.id;
    delete entry.wikidata;

    const existingNames = entry.names && typeof entry.names === "object" ? entry.names : {};
    entry.names = {
      en: existingNames.en || entry.name || null,
      fr: existingNames.fr || null,
      el: existingNames.el || null
    };
    entry.name = entry.names.en || entry.name || null;

    indexData[qid] = entry;
  }

  const mdFiles = await collectMarkdownFiles(CONTENT_DIR);
  const referencedQids = new Set();
  for (const file of mdFiles) {
    const text = await fs.readFile(file, "utf8");
    for (const qid of extractPlaceQids(text)) {
      referencedQids.add(qid);
    }
  }

  for (const qid of referencedQids) {
    if (!Object.prototype.hasOwnProperty.call(indexData, qid)) {
      indexData[qid] = {
        name: null,
        names: { en: null, fr: null, el: null },
        lat: null,
        lon: null
      };
    }
  }

  const missingQids = Object.entries(indexData)
    .filter(([, entry]) => !isCompleteEntry(entry))
    .map(([qid]) => qid);

  if (missingQids.length === 0) {
    console.log("[places-index] Using cached data; 0 Wikidata API calls made.");
    return indexData;
  }

  let wroteFile = false;
  try {
    console.log(`[places-index] Fetching missing Q-IDs from Wikidata: ${missingQids.join(", ")}`);
    const fetched = await fetchFromWikidata(missingQids);

    for (const qid of missingQids) {
      const entry = indexData[qid];
      const info = fetched[qid];
      if (!info) continue;

      for (const lang of TARGET_LANGS) {
        if (!entry.names[lang] && info.names?.[lang]) {
          entry.names[lang] = info.names[lang];
          wroteFile = true;
        }
      }

      const bestName = entry.names.en || info.names?.en || info.names?.fr || info.names?.el || null;
      if (!entry.name && bestName) {
        entry.name = bestName;
        wroteFile = true;
      }

      if (typeof entry.lat !== "number" && typeof info.lat === "number") {
        entry.lat = info.lat;
        wroteFile = true;
      }

      if (typeof entry.lon !== "number" && typeof info.lon === "number") {
        entry.lon = info.lon;
        wroteFile = true;
      }
    }
  } catch (err) {
    console.warn(`[places-index] Wikidata lookup skipped due to error: ${err.message}`);
  }

  if (wroteFile) {
    await fs.writeFile(DATA_FILE, JSON.stringify(indexData, null, 2) + "\n", "utf8");
    console.log(`[places-index] Updated ${DATA_FILE}`);
  }

  return indexData;
}

