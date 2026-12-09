import { DateTime } from "luxon";

export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy({ public: "/" });

  // Format ISO dates and human display dates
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
    const cleaned = String(text).replace(/<[^>]*>/g, " ").trim();
    if (!cleaned) return 0;
    return cleaned.split(/\s+/).length;
  });

  // Wrap Markdown images in GLightbox links (replaces Hugo's render-image.html)
  eleventyConfig.amendLibrary("md", (md) => {
    const defaultImageRule =
      md.renderer.rules.image ||
      ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

    md.renderer.rules.image = (tokens, idx, options, env, self) => {
      const token = tokens[idx];
      const src = token.attrGet("src") || "";
      const alt = token.content || "";
      const title = token.attrGet("title");

      token.attrSet("class", "md-photo");
      token.attrSet("loading", "lazy");
      token.attrSet("decoding", "async");

      const imgHtml = defaultImageRule(tokens, idx, options, env, self);
      const titleAttr = title ? ` title="${md.utils.escapeHtml(title)}"` : "";
      return `<a href="${md.utils.escapeHtml(src)}" class="glightbox md-photo-link"${titleAttr}>${imgHtml}</a>`;
    };
  });

  // Collection of content pages in /articles/ (excluding index pages)
  eleventyConfig.addCollection("articles", (collectionApi) => {
    return collectionApi
      .getFilteredByGlob("articles/*.md")
      .filter((item) => !item.page.inputPath.endsWith("index.md"))
      .sort((a, b) => b.date - a.date);
  });

  // Group all content pages by frontmatter `place` (replaces home.placesjson.json)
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
