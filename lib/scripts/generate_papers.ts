import { existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { highlightedAuthors, papers, type Paper } from "../data/papers";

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

function paperLinks(paper: Paper, slug: string) {
  const links: string[] = [];
  for (const [label, url] of Object.entries(paper.links ?? {})) {
    const id = label === "arXiv" && url.match(/^https?:\/\/arxiv\.org\/abs\/([^?#]+?)(?:\/)?(?:[?#]|$)/i)?.[1];
    if (!id) {
      links.push(anchor(url, label));
      continue;
    }
    links.push(anchor(url, `arXiv:${id}`));
    for (const format of ["pdf", "html"]) {
      const label = format.toUpperCase();
      if (paper.links?.[label]) continue;
      const path = `/papers/${slug}/${format}/`;
      const title = escape(paper.title);
      const html = reader
        .replace("<!doctype html>", `<!doctype html>\n${marker}`)
        .replace(/<title>.*?<\/title>/, () =>
          `<title>${title} (${label}) | Haojun Lu</title>\n  <link rel="canonical" href="https://${escape(domain)}${path}">`)
        .replace('<body class="solarized">', () =>
          `<body class="solarized" data-arxiv-id="${escape(id)}" data-format="${format}" data-paper-title="${title}">`)
        .replace('<h1 id="paper-title">Paper reader</h1>', () => `<h1 id="paper-title">${title}</h1>`);
      generated.set(join(output, slug, format, "index.html"), html);
      links.push(anchor(path, label));
    }
  }
  return links;
}

const slugs = new Set<string>();
const entries = papers.map(paper => {
  const slug = paper.slug ?? paper.title.toLowerCase().normalize("NFKD")
    .replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slugs.has(slug)) {
    throw new Error(`Set a distinct URL-safe slug for "${paper.title}".`);
  }
  slugs.add(slug);
  const authors = paper.authors.map(name => highlightedAuthors.includes(name)
    ? `<strong>${escape(name)}</strong>` : escape(name)).join(", ");
  const byline = authors + (paper.year ? ` (${paper.year})` : "");
  const journal = paper.journal ? ` ${escape(paper.journal)}.` : "";
  const links = paperLinks(paper, slug);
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
