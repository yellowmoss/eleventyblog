import fs from "node:fs";
import path from "node:path";
import Image from "@11ty/eleventy-img";
import { DateTime } from "luxon";

const configDir = path.dirname(new URL(import.meta.url).pathname);
const buildTarget = (process.env.BUILD_TARGET || "private").toLowerCase();
const isPublicBuild = buildTarget === "public";

const W3C_COLORS = new Set([
  "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige", "bisque", "black",
  "blanchedalmond", "blue", "blueviolet", "brown", "burlywood", "cadetblue", "chartreuse",
  "chocolate", "coral", "cornflowerblue", "cornsilk", "crimson", "cyan", "darkblue",
  "darkcyan", "darkgoldenrod", "darkgray", "darkgreen", "darkgrey", "darkkhaki",
  "darkmagenta", "darkolivegreen", "darkorange", "darkorchid", "darkred", "darksalmon",
  "darkseagreen", "darkslateblue", "darkslategray", "darkslategrey", "darkturquoise",
  "darkviolet", "deeppink", "deepskyblue", "dimgray", "dimgrey", "dodgerblue", "firebrick",
  "floralwhite", "forestgreen", "fuchsia", "gainsboro", "ghostwhite", "gold", "goldenrod",
  "gray", "green", "greenyellow", "grey", "honeydew", "hotpink", "indianred", "indigo",
  "ivory", "khaki", "lavender", "lavenderblush", "lawngreen", "lemonchiffon", "lightblue",
  "lightcoral", "lightcyan", "lightgoldenrodyellow", "lightgray", "lightgreen", "lightgrey",
  "lightpink", "lightsalmon", "lightseagreen", "lightskyblue", "lightslategray",
  "lightslategrey", "lightsteelblue", "lightyellow", "lime", "limegreen", "linen",
  "magenta", "maroon", "mediumaquamarine", "mediumblue", "mediumorchid", "mediumpurple",
  "mediumseagreen", "mediumslateblue", "mediumspringgreen", "mediumturquoise",
  "mediumvioletred", "midnightblue", "mintcream", "mistyrose", "moccasin", "navajowhite",
  "navy", "oldlace", "olive", "olivedrab", "orange", "orangered", "orchid", "palegoldenrod",
  "palegreen", "paleturquoise", "palevioletred", "papayawhip", "peachpuff", "peru", "pink",
  "plum", "powderblue", "purple", "rebeccapurple", "red", "rosybrown", "royalblue",
  "saddlebrown", "salmon", "sandybrown", "seagreen", "seashell", "sienna", "silver",
  "skyblue", "slateblue", "slategray", "slategrey", "snow", "springgreen", "steelblue",
  "tan", "teal", "thistle", "tomato", "turquoise", "violet", "wheat", "white", "whitesmoke",
  "yellow", "yellowgreen"
]);

function sanitizeBannerColor(rawColor) {
  const val = String(rawColor || "").trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(val)) return val;
  const lower = val.toLowerCase();
  return W3C_COLORS.has(lower) ? lower : "skyblue";
}

function loadMysiteConfig() {
  const candidates = [
    path.resolve("_data/mysiteConfig.json"),
    path.resolve("site-config.json"),
    path.join(configDir, "_data/mysiteConfig.json"),
    path.join(configDir, "site-config.json"),
    path.resolve("../site-config.json"),
    path.resolve("mysite/site-config.json"),
    path.join(configDir, "../site-config.json")
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
        console.log(`[site-config] Loaded ${filePath}: ${JSON.stringify(parsed)}`);
        return parsed;
      } catch (err) {
        console.warn(`[site-config] Failed parsing ${filePath}: ${err.message}`);
      }
    }
  }

  console.log(`[site-config] Not found (cwd=${process.cwd()}, configDir=${configDir}); using defaults`);
  return { defaultLang: "en", bannerColor: "skyblue" };
}

function resolveOutputDir(dir, results) {
  const cliOutArg = process.argv.find((arg) => arg.startsWith("--output="));
  if (cliOutArg) {
    return path.resolve(cliOutArg.slice("--output=".length));
  }
  const cliOutIdx = process.argv.indexOf("--output");
  if (cliOutIdx !== -1 && process.argv[cliOutIdx + 1]) {
    return path.resolve(process.argv[cliOutIdx + 1]);
  }

  const firstOut = results?.[0]?.outputPath;
  if (firstOut) {
    const normalized = path.resolve(firstOut);
    for (const marker of ["_site_public", "_site_private", "_site"]) {
      const markerSuffix = `${path.sep}${marker}${path.sep}`;
      const idx = normalized.lastIndexOf(markerSuffix);
      if (idx !== -1) {
        return normalized.slice(0, idx + marker.length + 1);
      }
    }
  }

  return path.resolve(dir?.output || "_site");
}

function buildBannerSvg(rawColor) {
  const fill = sanitizeBannerColor(rawColor);
  return `<svg xmlns='http://www.w3.org/2000/svg'  width='44' height='44' viewBox='0 0 200 200'>
<rect fill='#ffffff' width='200' height='200'/>
<polygon  fill='${fill}' fill-opacity='1' points='100 0 0 100 100 100 100 200 200 100 200 0'/></svg>
`;
}

function writeBannerSvg(outputDir, rawColor) {
  if (!outputDir) return;
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, "banner.svg"), buildBannerSvg(rawColor), "utf8");
}

function parseArticleDate(rawDate) {
  if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
    return rawDate;
  }

  if (typeof rawDate === "number" && Number.isInteger(rawDate)) {
    const s = String(rawDate);
    if (/^\d{8}$/.test(s)) {
      const year = Number(s.slice(0, 4));
      const month = Number(s.slice(4, 6));
      const day = Number(s.slice(6, 8));
      const d = new Date(Date.UTC(year, month - 1, day));
      if (
        d.getUTCFullYear() === year &&
        d.getUTCMonth() === month - 1 &&
        d.getUTCDate() === day
      ) {
        return d;
      }
    }
    return null;
  }

  if (typeof rawDate === "string") {
    const trimmed = rawDate.trim();
    if (/^\d{8}$/.test(trimmed)) {
      return parseArticleDate(Number(trimmed));
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, day] = trimmed.split("-").map(Number);
      const d = new Date(Date.UTC(y, m - 1, day));
      if (d.getUTCFullYear() === y && d.getUTCMonth() === m - 1 && d.getUTCDate() === day) {
        return d;
      }
      return null;
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

function isValidArticleData(data) {
  if (!data) return false;
  const hasTitle = typeof data.title === "string" && data.title.trim().length > 0;
  const hasDate = Boolean(parseArticleDate(data.date));
  const hasDraft = typeof data.draft === "boolean";
  return hasTitle && hasDate && hasDraft;
}

function shouldIncludeInTarget(data) {
  if (!isValidArticleData(data)) return false;
  if (isPublicBuild && data.draft === true) return false;
  return true;
}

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

function resolveSourceImage(src, pageInputPath) {
  if (!src || /^https?:\/\//i.test(src)) return null;

  if (src.startsWith("/")) {
    const cwdPublicCandidate = path.resolve("public", src.slice(1));
    if (fs.existsSync(cwdPublicCandidate)) return cwdPublicCandidate;

    const publicCandidate = path.join(configDir, "public", src);
    if (fs.existsSync(publicCandidate)) return publicCandidate;

    const rootCandidate = path.join(configDir, src);
    if (fs.existsSync(rootCandidate)) return rootCandidate;
    return null;
  }

  if (pageInputPath) {
    const cwdPageDir = path.dirname(path.resolve(pageInputPath));
    const cwdCandidate = path.resolve(cwdPageDir, src);
    if (fs.existsSync(cwdCandidate)) return cwdCandidate;

    const configPageDir = path.dirname(path.resolve(configDir, pageInputPath));
    const configCandidate = path.resolve(configPageDir, src);
    if (fs.existsSync(configCandidate)) return configCandidate;
  }

  const fallbackArticlesCandidate = path.resolve(configDir, "articles", src);
  if (fs.existsSync(fallbackArticlesCandidate)) return fallbackArticlesCandidate;

  return null;
}

function extractFirstImageSrc(item) {
  let rawText = item?.rawInput || "";
  if (!rawText && item?.inputPath) {
    const diskCandidates = [
      path.resolve(item.inputPath),
      path.resolve(configDir, item.inputPath)
    ];
    for (const candidate of diskCandidates) {
      if (fs.existsSync(candidate)) {
        rawText = fs.readFileSync(candidate, "utf8");
        break;
      }
    }
  }

  const body = String(rawText).replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*(?:\r?\n|$)/, "");

  const mdMatch = body.match(/!\[[^\]]*\]\(\s*<?([^)\s]+)>?(?:\s+"[^"]*")?\s*\)/);
  if (mdMatch?.[1]) return mdMatch[1].trim();

  const htmlMatch = body.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i);
  if (htmlMatch?.[1]) return htmlMatch[1].trim();

  return null;
}

function resolveFallbackSquareImage() {
  const candidates = [
    path.resolve("public/fallback-240.jpg"),
    path.join(configDir, "public/fallback-240.jpg"),
    path.resolve("public/default-thumb.jpg"),
    path.join(configDir, "public/default-thumb.jpg"),
    path.resolve("public/circle.svg"),
    path.join(configDir, "public/circle.svg")
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) return filePath;
  }
  return null;
}

async function createSquareThumbnail(src, item, size = 120, suffix = "sq", useFallback = false) {
  let sourceFile = src ? resolveSourceImage(src, item.inputPath) : null;
  if (!sourceFile && useFallback) {
    sourceFile = resolveFallbackSquareImage();
  }
  if (!sourceFile || !item.outputPath) return null;

  const ext = path.extname(sourceFile).toLowerCase() || ".jpg";
  const baseName = path.basename(sourceFile, ext);
  const format = ext === ".png" ? "png" : ext === ".webp" ? "webp" : "jpeg";

  const outDir = path.dirname(item.outputPath);
  const urlBase = item.url.endsWith("/") ? item.url : `${path.dirname(item.url)}/`;

  fs.mkdirSync(outDir, { recursive: true });

  const metadata = await Image(sourceFile, {
    widths: [size],
    formats: [format],
    sharpOptions: {
      fit: "cover",
      position: "centre"
    },
    sharpJpegOptions: { quality: 82 },
    sharpWebpOptions: { quality: 82 },
    outputDir: outDir,
    urlPath: urlBase,
    filenameFormat: (_id, _src, width, fmt) => `${baseName}-${width}w-${suffix}.${fmt}`
  });

  const variants = metadata[format] || metadata.jpeg || Object.values(metadata).flat();
  return variants[0]?.url || null;
}

export default function (eleventyConfig) {
  eleventyConfig.ignores.add("README.md");
  eleventyConfig.ignores.add("eleventysite_src/**");
  eleventyConfig.ignores.add("eleventyblog_src/**");
  eleventyConfig.ignores.add("mysite/**");
  eleventyConfig.ignores.add("_site/**");
  eleventyConfig.ignores.add("_site_public/**");
  eleventyConfig.ignores.add("_site_private/**");
  eleventyConfig.addPassthroughCopy({ public: "/" });

  eleventyConfig.addGlobalData("places_index", () => loadPlacesIndex());
  eleventyConfig.addGlobalData("mysiteConfig", () => loadMysiteConfig());

  eleventyConfig.on("eleventy.after", ({ dir, results }) => {
    const outDir = resolveOutputDir(dir, results);
    const cfg = loadMysiteConfig();
    const fill = sanitizeBannerColor(cfg.bannerColor);
    writeBannerSvg(outDir, fill);
    console.log(`[banner.svg] Wrote fill="${fill}" to ${path.join(outDir, "banner.svg")}`);
  });

  eleventyConfig.addFilter("isoDate", (dateObj) => {
    const parsed = parseArticleDate(dateObj);
    if (!parsed) return "";
    return DateTime.fromJSDate(parsed, { zone: "utc" }).toISO();
  });

  eleventyConfig.addFilter("readableDate", (dateObj) => {
    const parsed = parseArticleDate(dateObj);
    if (!parsed) return "";
    return DateTime.fromJSDate(parsed, { zone: "utc" }).toFormat("d LLL yyyy");
  });

  eleventyConfig.addFilter("dictmerge", (a, b) => ({ ...a, ...b }));

  eleventyConfig.addFilter("wordCount", (text = "") => {
    const cleaned = stripNonContent(text);
    if (!cleaned) return 0;
    return cleaned.split(/\s+/).length;
  });

  eleventyConfig.addFilter("plainSummary", (html = "", maxLen = 119) => {
    const limit = Math.min(Number(maxLen) || 119, 119);
    const cleaned = stripNonContent(html);
    if (cleaned.length <= limit) return cleaned;

    const textLimit = Math.max(1, limit - 3);
    const slice = cleaned.slice(0, textLimit);
    const lastSpace = slice.lastIndexOf(" ");
    const cut = lastSpace > 0 ? slice.slice(0, lastSpace) : slice;
    return `${cut.replace(/[.,;:\s-]+$/g, "").trim()}...`;
  });

  eleventyConfig.addFilter("plainText", (html = "") => {
    return String(html)
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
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

  eleventyConfig.addTransform("glightbox-resize-images", async function (content, outputPath) {
    if (!outputPath || !outputPath.endsWith(".html") || !content.includes("md-photo")) {
      return content;
    }

    const outDir = path.dirname(outputPath);
    const outUrlDir = this.page?.url || "/";
    const linkPattern =
      /<a\b([^>]*class="[^"]*\bmd-photo-link\b[^"]*"[^>]*)>\s*<img\b([^>]*)>\s*<\/a>/gi;

    const matches = [...content.matchAll(linkPattern)];
    if (!matches.length) return content;

    let updated = content;

    for (const match of matches) {
      const [fullMatch, aAttrs, imgAttrs] = match;
      const srcMatch = imgAttrs.match(/\bsrc="([^"]+)"/i);
      if (!srcMatch) continue;

      const rawSrc = srcMatch[1];
      const sourceFile = resolveSourceImage(rawSrc, this.page?.inputPath);
      if (!sourceFile) continue;

      const ext = path.extname(sourceFile).toLowerCase() || ".jpg";
      const baseName = path.basename(sourceFile, ext);
      const origFilename = `${baseName}-orig${ext}`;
      const origDiskPath = path.join(outDir, origFilename);
      const origUrl = `${outUrlDir.endsWith("/") ? outUrlDir : `${outUrlDir}/`}${origFilename}`;

      fs.mkdirSync(outDir, { recursive: true });
      fs.copyFileSync(sourceFile, origDiskPath);

      const format = ext === ".png" ? "png" : ext === ".webp" ? "webp" : "jpeg";
      const metadata = await Image(sourceFile, {
        widths: [640],
        formats: [format],
        sharpJpegOptions: { quality: 85 },
        sharpWebpOptions: { quality: 85 },
        outputDir: outDir,
        urlPath: outUrlDir.endsWith("/") ? outUrlDir : `${outUrlDir}/`,
        filenameFormat: (_id, _src, width, fmt) => `${baseName}-${width}w.${fmt}`
      });

      const variants = metadata[format] || metadata.jpeg || Object.values(metadata).flat();
      const displayVariant = variants[0];
      if (!displayVariant) continue;

      const newAAttrs = aAttrs.includes("href=")
        ? aAttrs.replace(/\bhref="[^"]*"/i, `href="${origUrl}"`)
        : `${aAttrs} href="${origUrl}"`;

      let newImgAttrs = imgAttrs.replace(/\bsrc="[^"]*"/i, `src="${displayVariant.url}"`);
      if (/\bwidth="[^"]*"/i.test(newImgAttrs)) {
        newImgAttrs = newImgAttrs.replace(/\bwidth="[^"]*"/i, `width="${displayVariant.width}"`);
      } else {
        newImgAttrs += ` width="${displayVariant.width}"`;
      }
      if (/\bheight="[^"]*"/i.test(newImgAttrs)) {
        newImgAttrs = newImgAttrs.replace(/\bheight="[^"]*"/i, `height="${displayVariant.height}"`);
      } else {
        newImgAttrs += ` height="${displayVariant.height}"`;
      }

      const replacement = `<a${newAAttrs}><img${newImgAttrs}></a>`;
      updated = updated.replace(fullMatch, replacement);
    }

    return updated;
  });

  eleventyConfig.addCollection("articles", async (collectionApi) => {
    const thumbCache = new Map();
    const validItems = collectionApi
      .getFilteredByGlob("articles/*/*.md")
      .filter((item) => shouldIncludeInTarget(item.data))
      .sort((a, b) => parseArticleDate(b.data.date) - parseArticleDate(a.data.date));

    for (const item of validItems) {
      let thumb240 = null;
      const firstImgSrc = extractFirstImageSrc(item);
      const cacheKey = `240::${item.inputPath}::${firstImgSrc || "__fallback__"}`;
      if (thumbCache.has(cacheKey)) {
        thumb240 = thumbCache.get(cacheKey);
      } else {
        thumb240 = await createSquareThumbnail(firstImgSrc, item, 240, "sq240", true);
        thumbCache.set(cacheKey, thumb240);
      }
      item.data.thumb240 = thumb240;
    }

    return validItems;
  });

  eleventyConfig.addCollection("placesGrouped", async (collectionApi) => {
    const grouped = {};
    const thumbCache = new Map();

    for (const item of collectionApi.getAll()) {
      const isArticle = item.inputPath?.replace(/\\/g, "/").includes("/articles/");
      if (isArticle && !shouldIncludeInTarget(item.data)) continue;

      const rawPlace = item.data?.place;
      if (!rawPlace) continue;

      const keys = String(rawPlace)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (!keys.length) continue;

      const title =
        item.data.title ||
        item.fileSlug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

      let thumb = null;
      const firstImgSrc = extractFirstImageSrc(item);
      if (firstImgSrc) {
        const cacheKey = `120::${item.inputPath}::${firstImgSrc}`;
        if (thumbCache.has(cacheKey)) {
          thumb = thumbCache.get(cacheKey);
        } else {
          thumb = await createSquareThumbnail(firstImgSrc, item, 120, "sq", false);
          thumbCache.set(cacheKey, thumb);
        }
      }

      for (const key of keys) {
        grouped[key] ??= [];
        grouped[key].push({ title, url: item.url, thumb });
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
