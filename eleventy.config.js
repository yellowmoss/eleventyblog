import fs from "node:fs";
import path from "node:path";
import Image from "@11ty/eleventy-img";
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

function resolveSourceImage(src, pageInputPath) {
  if (!src || /^https?:\/\//i.test(src)) return null;

  if (src.startsWith("/")) {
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

async function createSquareThumbnail(src, item, size = 120, suffix = "sq") {
  const sourceFile = resolveSourceImage(src, item.inputPath);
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
    const items = collectionApi
      .getFilteredByGlob("articles/*/*.md")
      .sort((a, b) => b.date - a.date);

    for (const item of items) {
      let thumb240 = null;
      const firstImgSrc = extractFirstImageSrc(item);
      if (firstImgSrc) {
        const cacheKey = `240::${item.inputPath}::${firstImgSrc}`;
        if (thumbCache.has(cacheKey)) {
          thumb240 = thumbCache.get(cacheKey);
        } else {
          thumb240 = await createSquareThumbnail(firstImgSrc, item, 240, "sq240");
          thumbCache.set(cacheKey, thumb240);
        }
      }
      item.data.thumb240 = thumb240;
    }

    return items;
  });

  eleventyConfig.addCollection("placesGrouped", async (collectionApi) => {
    const grouped = {};
    const thumbCache = new Map();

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

      let thumb = null;
      const firstImgSrc = extractFirstImageSrc(item);
      if (firstImgSrc) {
        const cacheKey = `120::${item.inputPath}::${firstImgSrc}`;
        if (thumbCache.has(cacheKey)) {
          thumb = thumbCache.get(cacheKey);
        } else {
          thumb = await createSquareThumbnail(firstImgSrc, item, 120, "sq");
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

