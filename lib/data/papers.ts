export interface Paper {
  title: string;
  authors: string[];
  slug?: string;
  year?: number;
  journal?: string;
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

export function leanLinksUrl(paper: Paper) {
  if (paper.leanLinks) return paper.leanLinks;
  const lean = Object.entries(paper.links ?? {}).find(([label]) => /^lean\b/i.test(label))?.[1];
  const repo = lean?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
  return repo && `https://raw.githubusercontent.com/${repo}/${paper.leanCommit ?? "HEAD"}/lean_links.json`;
}
