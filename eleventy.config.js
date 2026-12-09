import fs from "node:fs";
import path from "node:path";
import { DateTime } from "luxon";

const configDir = path.dirname(new URL(import.meta.url).pathname);

function loadPlacesIndex() {
  const candidates = [
    path.join(configDir, "_data/places_index.json"),
    path.join(configDir, "data/places_index.json"),
    path.resolve("_data/places_index.json"),
    path.resolve("data/places_index.json")
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, "utf8"));
    }
  }
  return {};
}

function stripNonContent(html = "") {
  return String(html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export default function (eleventyConfig) {
  eleventyConfig.ignores.add("README.md");
  eleventyConfig.ignores.add("places-json.njk");
  eleventyConfig.addPassthroughCopy({ public: "/" });

  eleventyConfig.addGlobalData("places_index", () => loadPlacesIndex());

  eleventyConfig.addFilter("isoDate", (dateObj) => {
    if (!dateObj) return "";
    return DateTime.fromJSDate(new Date(dateObj), { zone: "utc" }).toISO();
  });

  eleventyConfig.addFilter("readableDate", (dateObj) => {
    if (!dateObj) return "";
    return DateTime.fromJSDate(new Date(dateObj), { zone: "utc" }).toFormat("d LLL yyyy");
  });

  eleventyConfig.addFilter("dictmerge", (a, b) => ({ ...a, ...b }));

  eleventyConfig.addFilter("wordCount", (text = "") => {
    const cleaned = stripNonContent(text);
    if (!cleaned) return 0;
    return cleaned.split(/\s+/).length;
  });

  eleventyConfig.addFilter("plainSummary", (html = "", maxLen = 160) => {
    const cleaned = stripNonContent(html);
    if (cleaned.length <= maxLen) return cleaned;
    return cleaned.slice(0, maxLen).trim();
  });

  eleventyConfig.amendLibrary("md", (md) => {
    const defaultImageRule =
      md.renderer.rules.image ||
      ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

    md.renderer.rules.image = (tokens, idx, options, env, self) => {
      const token = tokens[idx];
      const title = token.attrGet("title");

      token.attrSet("class", "md-photo");
      token.attrSet("loading", "lazy");
      token.attrSet("decoding", "async");

      const imgHtml = defaultImageRule(tokens, idx, options, env, self);
      const src = token.attrGet("src") || "";
      const titleAttr = title ? ` title="${md.utils.escapeHtml(title)}"` : "";
      return `<a href="${md.utils.escapeHtml(src)}" class="glightbox md-photo-link"${titleAttr}>${imgHtml}</a>`;
    };
  });

  eleventyConfig.addCollection("articles", (collectionApi) => {
    return collectionApi
      .getFilteredByGlob("articles/*.md")
      .filter((item) => !item.page.inputPath.endsWith("index.md"))
      .sort((a, b) => b.date - a.date);
  });

  eleventyConfig.addCollection("placesGrouped", (collectionApi) => {
    const grouped = {};
    for (const item of collectionApi.getAll()) {
      const rawPlace = item.data?.place;
      if (!rawPlace) continue;

      const keys = String(rawPlace)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

      const title =
        item.data.title ||
        item.fileSlug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

      for (const key of keys) {
        grouped[key] ??= [];
        grouped[key].push({ title, url: item.url });
      }
    }

    const sorted = {};
    for (const key of Object.keys(grouped).sort()) {
      sorted[key] = grouped[key].sort((a, b) => a.title.localeCompare(b.title));
    }
    return sorted;
  });

  return {
    dir: {
      input: ".",
      includes: "_includes",
      data: "_data",
      output: "_site"
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk"
  };
}
