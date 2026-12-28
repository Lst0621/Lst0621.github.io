export interface Paper {
  title: string;
  authors: string[];
  slug?: string;
  year?: number;
  journal?: string;
  /** Search and link-preview text. Defaults to a sentence built from the other fields. */
  description?: string;
  links?: Record<string, string>;
  /**
   * Commit of the GitHub repository in the Lean link. Pins its lean_links.json, which maps
   * arXiv HTML element IDs to Lean source, and the source itself. Defaults to the latest commit.
   */
  leanCommit?: string;
  /** Mapping file kept elsewhere: a URL or a site path. Takes priority over leanCommit. */
  leanLinks?: string;
}

export const highlightedAuthors: readonly string[] = ["Haojun Lu"];

export const papers: Paper[] = [
  {
    title: "Probabilistic Metric Dimension of Graphs",
    authors: ["Jesse Geneson", "Haojun Lu", "Kyle Worley"],
    year: 2026,
    links: {
      arXiv: "https://arxiv.org/abs/2612.35538",
      "Lean 4 formalization": "https://github.com/Lst0621/prob_metric_dim_proof",
    },
    leanCommit: "1a472c2764c7d8b781c1ce32a701bec9c3642ba4",
  },
];

export function arxivId(url: string) {
  return url.match(/^https?:\/\/arxiv\.org\/abs\/([^?#]+?)(?:\/)?(?:[?#]|$)/i)?.[1];
}

export function paperSlug(paper: Paper) {
  return paper.slug ?? paper.title.toLowerCase().normalize("NFKD")
    .replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** Reader formats generated on this site: those of an arXiv paper without a link of its own. */
export function readerFormats(paper: Paper) {
  if (!arxivId(paper.links?.arXiv ?? "")) return [];
  return ["html", "pdf"].filter(format => !paper.links?.[format.toUpperCase()]);
}

export function readerPath(paper: Paper, format: string) {
  return `/papers/${paperSlug(paper)}/${format}/`;
}

/** The reader page search engines should index: HTML if there is one, otherwise PDF. */
export function mainReaderPath(paper: Paper) {
  const [format] = readerFormats(paper);
  return format && readerPath(paper, format);
}

export function leanLinksUrl(paper: Paper) {
  if (paper.leanLinks) return paper.leanLinks;
  const lean = Object.entries(paper.links ?? {}).find(([label]) => /^lean\b/i.test(label))?.[1];
  const repo = lean?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
  return repo && `https://raw.githubusercontent.com/${repo}/${paper.leanCommit ?? "HEAD"}/lean_links.json`;
}
