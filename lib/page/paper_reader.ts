import DOMPurify from "dompurify";

const params = new URLSearchParams(location.search);
const id = params.get("id") ?? "";
const heading = document.querySelector<HTMLHeadingElement>("#paper-title")!;
const openPdf = document.querySelector<HTMLAnchorElement>("#open-pdf")!;

// Accept modern and legacy arXiv identifiers, including version suffixes.
if (/^(?:\d{4}\.\d{4,5}|[a-z][a-z.-]*\/\d{7})(?:v[1-9]\d*)?$/i.test(id)) {
  const title = params.get("title")?.trim() || `arXiv:${id}`;
  heading.textContent = title;
  document.title = `${title} | Haojun Lu`;
  openPdf.href = `https://arxiv.org/pdf/${id}`;
  openPdf.hidden = false;

  if (params.get("format") === "html") {
    const source = document.createElement("a");
    source.href = `https://arxiv.org/html/${id}`;
    source.textContent = "Read on arXiv";
    openPdf.after(source);
    heading.textContent = "Loading paper…";
    loadArticle(source.href).catch(() => {
      heading.textContent = "The HTML edition could not be loaded. Use Open PDF below.";
    });
  } else {
    const pdf = document.createElement("object");
    pdf.type = "application/pdf";
    pdf.data = openPdf.href;
    pdf.setAttribute("aria-label", title);
    pdf.textContent = "Use the Open PDF link to read this paper.";
    heading.after(pdf);
  }
} else {
  heading.textContent = "A valid arXiv ID is required to open a paper.";
}

async function loadArticle(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Article unavailable");
  const fragment = DOMPurify.sanitize(await response.text(), {
    RETURN_DOM_FRAGMENT: true,
    USE_PROFILES: { html: true, mathMl: true },
    FORBID_TAGS: ["style", "form", "input", "button", "audio", "video", "source"],
    FORBID_ATTR: ["style", "srcset"],
  });
  const content = fragment.querySelector("article");
  if (!content?.classList.contains("ltx_document")) throw new Error("Article missing");
  for (const link of content.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = link.getAttribute("href")!;
    if (!href.startsWith("#")) link.href = new URL(href, response.url).href;
  }
  for (const image of content.querySelectorAll<HTMLImageElement>("img[src]")) {
    image.src = new URL(image.getAttribute("src")!, response.url).href;
  }
  document.title = `${content.querySelector("h1")?.textContent || `arXiv:${id}`} | Haojun Lu`;
  heading.replaceWith(content);
  addContents(content);
  document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

function addContents(article: HTMLElement) {
  const panel = document.createElement("details");
  panel.className = "contents";
  const summary = document.createElement("summary");
  summary.textContent = "Contents";
  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", "Paper sections");
  for (const section of article.querySelectorAll(":scope > .ltx_abstract, :scope > .ltx_section:has(> .ltx_title .ltx_tag_section), :scope > .ltx_bibliography")) {
    const label = section.querySelector(".ltx_title")?.textContent;
    if (!section.id || !label) continue;
    const link = document.createElement("a");
    link.href = `#${section.id}`;
    link.textContent = label;
    nav.append(link);
  }
  if (!nav.childElementCount) return;
  panel.append(summary, nav);
  const wide = matchMedia("(min-width: 68rem)");
  panel.open = wide.matches;
  wide.addEventListener("change", event => { panel.open = event.matches; });
  document.querySelector("main")!.before(panel);
}
