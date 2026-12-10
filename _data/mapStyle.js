import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CACHE_FILE = path.join(__dirname, ".cache-liberty-style.json");
const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export default async function () {
  try {
    const cached = await fs.readFile(CACHE_FILE, "utf8");
    return JSON.parse(cached);
  } catch {
    // Cache miss: fetch once during build
  }

  try {
    const res = await fetch(STYLE_URL, {
      headers: { Accept: "application/json" }
    });
    if (!res.ok) return STYLE_URL;

    const json = await res.json();
    await fs.writeFile(CACHE_FILE, JSON.stringify(json), "utf8");
    return json;
  } catch {
    return STYLE_URL;
  }
}
