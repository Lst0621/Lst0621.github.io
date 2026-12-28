import { existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  arxivId, highlightedAuthors, mainReaderPath, paperSlug, papers, readerFormats, readerPath, type Paper,
} from "../data/papers";

// npm runs this script from lib/.
const root = resolve("..");
const output = join(root, "papers");
const domain = readFileSync(join(root, "CNAME"), "utf8").trim();
const reader = readFileSync(join(root, "paper/index.html"), "utf8");
const generated = new Map<string, string>();
const marker = "<!-- Generated from lib/data/papers.ts -->";

function escape(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function anchor(href: string, label: string) {
  return `<a href="${escape(href)}">${escape(label)}</a>`;
}

function fill(html: string, from: string | RegExp, to: string) {
  const found = typeof from === "string" ? html.includes(from) : from.test(html);
  if (!found) throw new Error(`Missing ${from} in paper/index.html.`);
  return html.replace(from, () => to);
}

function describe(paper: Paper, id: string) {
  if (paper.description) return paper.description;
  const authors = new Intl.ListFormat("en-US").format(paper.authors);
  const lean = Object.keys(paper.links ?? {}).find(label => /^lean\b/i.test(label));
  return `${paper.title}, by ${authors}${paper.year ? ` (${paper.year})` : ""}. `
    + `Read arXiv:${id} in HTML or PDF${lean ? `, with links to the ${lean}` : ""}.`;
}

function metadata(paper: Paper, id: string, format: string) {
  const title = `${paper.title} (${format.toUpperCase()}) | Haojun Lu`;
  const url = `https://${domain}${mainReaderPath(paper)}`;
  const description = describe(paper, id);
  const article = {
    "@context": "https://schema.org",
    "@type": "ScholarlyArticle",
    headline: paper.title,
    description,
    author: paper.authors.map(name => ({ "@type": "Person", name })),
    datePublished: paper.year?.toString(),
    url,
    sameAs: paper.links?.arXiv,
  };
  return [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}">`,
    `<link rel="canonical" href="${escape(url)}">`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:title" content="${escape(paper.title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    `<meta property="og:url" content="${escape(url)}">`,
    `<script type="application/ld+json">${JSON.stringify(article).replaceAll("<", "\\u003c")}</script>`,
  ].join("\n  ");
}

function readerPage(paper: Paper, id: string, format: string) {
  const title = escape(paper.title);
  const byline = escape(paper.authors.join(", ")) + (paper.year ? ` (${paper.year})` : "");
  const links = Object.entries(paper.links ?? {})
    .filter(([label]) => label !== "HTML" && label !== "PDF")
    .map(([label, url]) => anchor(url, label === "arXiv" ? `arXiv:${id}` : label));
  let html = fill(reader, "<!doctype html>", `<!doctype html>\n${marker}`);
  html = fill(html, /<title>.*?<\/title>/, metadata(paper, id, format));
  html = fill(html, '<body class="solarized">',
    `<body class="solarized" data-arxiv-id="${escape(id)}" data-format="${format}" data-paper-title="${title}">`);
  html = fill(html, '<h1 id="paper-title">Paper reader</h1>',
    `<h1 id="paper-title">${title}</h1>\n      <p>${byline}</p>`);
  const back = '<a href="/#papers">Back to papers</a>';
  return fill(html, back, [back, ...links].join("\n    "));
}

function paperLinks(paper: Paper) {
  const links: string[] = [];
  for (const [label, url] of Object.entries(paper.links ?? {})) {
    const id = label === "arXiv" && arxivId(url);
    if (!id) {
      links.push(anchor(url, label));
      continue;
    }
    links.push(anchor(url, `arXiv:${id}`));
    for (const format of readerFormats(paper).reverse()) {
      const path = readerPath(paper, format);
      generated.set(join(root, path, "index.html"), readerPage(paper, id, format));
      links.push(anchor(path, format.toUpperCase()));
    }
  }
  return links;
}

const slugs = new Set<string>();
const entries = papers.map(paper => {
  const slug = paperSlug(paper);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slugs.has(slug)) {
    throw new Error(`Set a distinct URL-safe slug for "${paper.title}".`);
  }
  slugs.add(slug);
  const authors = paper.authors.map(name => highlightedAuthors.includes(name)
    ? `<strong>${escape(name)}</strong>` : escape(name)).join(", ");
  const byline = authors + (paper.year ? ` (${paper.year})` : "");
  const journal = paper.journal ? ` ${escape(paper.journal)}.` : "";
  const links = paperLinks(paper);
  return `<p>${byline}. <em>${escape(paper.title)}</em>.${journal} ${links.map(link => `[${link}]`).join(" ")}</p>`;
});

const homePath = join(root, "index.html");
const home = readFileSync(homePath, "utf8");
const region = /<!-- generated papers -->[\s\S]*?<!-- end generated papers -->/;
if (!region.test(home)) throw new Error("Missing generated papers markers in index.html.");
mkdirSync(output, { recursive: true });
for (const [path, html] of generated) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, html);
}
writeFileSync(homePath, home.replace(region, () => [
  "<!-- generated papers -->", ...entries, "<!-- end generated papers -->",
].join("\n")));

for (const dir of readdirSync(output, { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  const paperDir = join(output, dir.name);
  for (const format of ["pdf", "html"]) {
    const dir = join(paperDir, format);
    const path = join(dir, "index.html");
    if (generated.has(path) || !existsSync(path)) continue;
    if (readFileSync(path, "utf8").startsWith(`<!doctype html>\n${marker}\n`)) {
      unlinkSync(path);
      if (!readdirSync(dir).length) rmdirSync(dir);
    }
  }
  if (!readdirSync(paperDir).length) rmdirSync(paperDir);
}
