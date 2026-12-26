export interface Paper {
  title: string;
  authors: string[];
  slug?: string;
  year?: number;
  journal?: string;
  links?: Record<string, string>;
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
  },
];
