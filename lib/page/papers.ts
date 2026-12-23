import { highlightedAuthors, papers, type Paper } from "../data/papers";

function renderPaper(paper: Paper, highlight: readonly string[]): HTMLParagraphElement {
  const entry = document.createElement("p");
  paper.authors.forEach((name, index) => {
    if (index > 0) entry.append(", ");
    if (highlight.includes(name)) {
      const author = document.createElement("strong");
      author.textContent = name;
      entry.append(author);
    } else {
      entry.append(name);
    }
  });

  if (paper.year) entry.append(` (${paper.year})`);
  const title = document.createElement("em");
  title.textContent = paper.title;
  entry.append(". ", title, ".");
  if (paper.journal) entry.append(` ${paper.journal}.`);

  for (const [label, url] of Object.entries(paper.links ?? {})) {
    const link = document.createElement("a");
    link.href = url;
    const arxivId = url.match(/^https?:\/\/arxiv\.org\/abs\/([^?#]+?)(?:\/)?(?:[?#]|$)/i)?.[1];
    link.textContent = arxivId && label === "arXiv" ? `[arXiv:${arxivId}]` : `[${label}]`;
    entry.append(" ", link);
    if (arxivId && label === "arXiv" && !paper.links?.PDF) {
      const reader = document.createElement("a");
      const params = new URLSearchParams({ id: arxivId, title: paper.title });
      reader.href = `/paper/?${params}`;
      reader.textContent = "[PDF]";
      entry.append(" ", reader);
    }
  }
  return entry;
}

const entries = papers.map(paper => renderPaper(paper, highlightedAuthors));
document.getElementById("papers")?.replaceChildren(...entries);
