import DOMPurify from "dompurify";

const params = new URLSearchParams(location.search);
const reader = document.body.dataset;
const id = reader.arxivId ?? params.get("id") ?? "";
const heading = document.querySelector<HTMLHeadingElement>("#paper-title")!;
const openPdf = document.querySelector<HTMLAnchorElement>("#open-pdf")!;

const viewerSwitch = document.querySelector<HTMLAnchorElement>("#viewer-switch")!;

// Accept modern and legacy arXiv identifiers, including version suffixes.
if (/^(?:\d{4}\.\d{4,5}|[a-z][a-z.-]*\/\d{7})(?:v[1-9]\d*)?$/i.test(id)) {
  const title = reader.paperTitle || params.get("title")?.trim() || `arXiv:${id}`;
  heading.textContent = title;
  document.title = `${title} | Haojun Lu`;
  openPdf.href = `https://arxiv.org/pdf/${id}`;
  openPdf.hidden = false;

  if ((reader.format ?? params.get("format")) === "html") {
    const source = document.createElement("a");
    source.href = `https://arxiv.org/html/${id}`;
    source.textContent = "Read on arXiv";
    openPdf.after(source);
    heading.textContent = "Loading paper…";
    loadArticle(source.href).catch(() => {
      heading.textContent = "The HTML edition could not be loaded. Use Open PDF below.";
    });
  } else if (configurePdfViewer() === "native") {
    const pdf = document.createElement("object");
    pdf.type = "application/pdf";
    pdf.data = openPdf.href;
    pdf.setAttribute("aria-label", title);
    pdf.textContent = "Use the Open PDF link to read this paper.";
    viewerSwitch.after(pdf);
  } else {
    showPdfJs(openPdf.href, title);
  }
} else {
  heading.textContent = "A valid arXiv ID is required to open a paper.";
}

function configurePdfViewer() {
  const current = pdfViewer(params.get("viewer"), navigator);
  const url = new URL(location.href);
  url.searchParams.set("viewer", current === "native" ? "pdfjs" : "native");
  viewerSwitch.href = url.href;
  viewerSwitch.textContent = current === "native" ? "Switch to PDF.js" : "Switch to browser viewer";
  viewerSwitch.hidden = false;
  return current;
}

function pdfViewer(requested: string | null, device: Navigator): "native" | "pdfjs" {
  if (requested === "native" || requested === "pdfjs") return requested;
  // iPadOS can request desktop pages with a Macintosh user agent.
  const touchMac = /Macintosh/i.test(device.userAgent) && device.maxTouchPoints > 1;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(device.userAgent) || touchMac;
  return mobile ? "pdfjs" : "native";
}

async function showPdfJs(url: string, title: string) {
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = "Loading PDF…";
  viewerSwitch.after(status);
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error("PDF unavailable");
    // The generic viewer opens same-origin files. Keep this browser-local
    // copy alive while the viewer is open, including across back navigation.
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const filename = /(?:^|;)\s*filename\s*=\s*"?([\w.-]+\.pdf)"?\s*(?:;|$)/i.exec(disposition)?.[1]
      ?? await arxivPdfFilename(blob, id);
    const file = URL.createObjectURL(blob);
    // PDF.js reads the filename from the fragment, which is ignored when fetching the blob.
    const namedFile = `${file}#${filename}`;
    const frame = document.createElement("iframe");
    frame.className = "pdfjs-reader";
    frame.title = title;
    frame.src = `/assets/pdfjs/6.5.438/web/viewer.html?file=${encodeURIComponent(namedFile)}#zoom=page-width`;
    status.replaceWith(frame);
    window.addEventListener("pagehide", event => {
      if (!event.persisted) URL.revokeObjectURL(file);
    });
  } catch {
    status.textContent = "The PDF could not be loaded. Use Open PDF below.";
  }
}

async function arxivPdfFilename(blob: Blob, requestedId: string) {
  let versionedId = requestedId;
  if (!/v\d+$/i.test(requestedId)) {
    // arXiv's GenPDF includes its versioned identifier in the opening PDF metadata.
    const prefix = await blob.slice(0, 65536).text();
    const match = /\/arXivID\s*\(https?:\/\/arxiv\.org\/abs\/([^()\s]+)v([1-9]\d*)\)/i.exec(prefix);
    if (match?.[1] === requestedId) versionedId += `v${match[2]}`;
  }
  return `${versionedId.replace("/", "-")}.pdf`;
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
