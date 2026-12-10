const isPublicBuild = (process.env.BUILD_TARGET || "private").toLowerCase() === "public";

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

function isValidDraftFlag(rawDraft) {
  return typeof rawDraft === "boolean";
}

function isArticleValid(data) {
  const hasTitle = typeof data?.title === "string" && data.title.trim().length > 0;
  const parsedDate = parseArticleDate(data?.date);
  const hasValidDraft = isValidDraftFlag(data?.draft);
  return Boolean(hasTitle && parsedDate && hasValidDraft);
}

export default {
  layout: "base.njk",
  backUrl: "/articles/",
  draft: true,
  eleventyComputed: {
    date: (data) => parseArticleDate(data?.date) ?? undefined,
    permalink: (data) => {
      if (!isArticleValid(data)) {
        return false;
      }
      if (isPublicBuild && data.draft === true) {
        return false;
      }
      const slug = data.page?.fileSlug || data.page?.filePathStem?.split("/")[2];
      if (!slug) return false;
      return `/articles/${slug}/index.html`;
    }
  }
};
