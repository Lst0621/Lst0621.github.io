import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { mainReaderPath, papers } from "../data/papers";
import { sections } from "../page/pages";

// npm runs this from lib/. Only the homepage, its visible registry entries and one reader page per paper are in scope.
const root = resolve("..");
const home = new URL(`https://${readFileSync(join(root, "CNAME"), "utf8").trim()}/`);
const locations = new Set([home.href]);

for (const paper of papers) {
  const path = mainReaderPath(paper);
  if (path) locations.add(new URL(path, home).href);
}

for (const section of sections) {
  if (section.showOnIndex === false) continue;
  for (const page of section.pages) {
    const url = new URL(page.url, home);
    if (url.origin !== home.origin) continue;
    url.hash = "";
    const path = join(root, decodeURIComponent(url.pathname));
    const stat = statSync(path, { throwIfNoEntry: false });
    if (stat?.isDirectory()) {
      if (!statSync(join(path, "index.html"), { throwIfNoEntry: false })?.isFile()) continue;
      if (!url.pathname.endsWith("/")) url.pathname += "/";
    } else if (!stat?.isFile()) {
      continue;
    }
    url.pathname = url.pathname.replace(/\/index\.html$/, "/");
    locations.add(url.href);
  }
}

const entries = [...locations].map(url => {
  const escaped = url.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `  <url><loc>${escaped}</loc></url>`;
});
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...entries,
  '</urlset>',
  '',
].join('\n');
writeFileSync(join(root, "sitemap.xml"), sitemap);
writeFileSync(join(root, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${home.href}sitemap.xml\n`);
console.log(`Generated sitemap.xml with ${locations.size} URLs and robots.txt.`);
