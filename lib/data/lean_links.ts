import { arxivId, leanLinksUrl, papers } from "./papers";

export interface LeanMap {
  /** Versioned arXiv ID whose HTML element IDs are used in links. */
  paper: string;
  /** Base URL of the Lean sources. */
  source: string;
  /** Element ID to source location, relative to source. */
  links: Record<string, string>;
}

const unversioned = (id: string) => id.replace(/v\d+$/i, "");

/** Load the Lean mapping for an arXiv ID, or undefined if none applies to that version. */
export async function loadLeanMap(id: string): Promise<LeanMap | undefined> {
  const paper = papers.find(({ links }) => unversioned(arxivId(links?.arXiv ?? "") ?? "") === unversioned(id));
  const url = paper && leanLinksUrl(paper);
  if (!url) return undefined;
  try {
    const response = await fetch(url, { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const map: LeanMap = await response.json();
    if (map.paper === id || unversioned(map.paper) === id) return { ...map, source: atSameCommit(map.source, url) };
    console.warn(`${url} maps ${map.paper}, not ${id}`);
  } catch (error) {
    console.warn(`Could not load ${url}`, error);
  }
  return undefined;
}

/** Point source at the commit or branch the mapping URL names, if both are in one GitHub repository. */
function atSameCommit(source: string, url: string) {
  const [, repo, ref] = url.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\//) ?? [];
  const blob = `https://github.com/${repo}/blob/`;
  return ref && source.startsWith(blob) ? source.replace(/\/blob\/[^/]+\//, () => `/blob/${ref}/`) : source;
}

export function addLeanLinks(article: HTMLElement, { source, links }: LeanMap) {
  for (const [id, target] of Object.entries(links)) {
    const block = article.querySelector(`#${CSS.escape(id)}`);
    const title = block?.querySelector(":scope > .ltx_title");
    const url = new URL(target, source);
    if (!block || !title || !/^https?:$/.test(url.protocol)) {
      console.warn(`Skipped Lean link for ${id}`);
      continue;
    }
    const link = document.createElement("a");
    link.className = "lean-source";
    link.href = url.href;
    link.textContent = "Lean";
    link.setAttribute("aria-label", `Lean source for ${label(block, title)}`);
    title.append(" ", link);
  }
}

function label(block: Element, title: Element) {
  const tag = (element: Element) => element.querySelector(".ltx_tag")?.textContent?.trim();
  if (!block.matches(".ltx_proof")) return tag(title) || title.textContent?.trim() || block.id;
  let statement = block.previousElementSibling;
  while (statement && !statement.matches(".ltx_theorem")) statement = statement.previousElementSibling;
  return `proof of ${statement && tag(statement) || block.id}`;
}
