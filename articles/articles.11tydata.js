// /articles/articles.11tydata.js
export default {
  layout: "base.njk",
  backUrl: "/articles/",
  permalink: "/articles/{{ page.filePathStem.split('/')[1] }}/index.html"
};
