export {};

interface Destination {
  name: string;
  url: string;
}

const form = document.querySelector<HTMLFormElement>("#launcher-form")!;
const query = document.querySelector<HTMLTextAreaElement>("#launcher-text")!;
const customPrefixes = document.querySelector<HTMLTextAreaElement>("#custom-prefixes")!;
const groups = [...form.querySelectorAll<HTMLFieldSetElement>(".destination-groups fieldset")].map((group) => ({
  name: group.querySelector("h2")!.textContent!.trim(),
  button: group.querySelector<HTMLButtonElement>(".group-toggle")!,
  choices: [...group.querySelectorAll<HTMLInputElement>('input[name="destination"]')],
}));
const choices = groups.flatMap((group) => group.choices);
const openButton = document.querySelector<HTMLButtonElement>("#open-tabs")!;
const status = document.querySelector<HTMLParagraphElement>("#launcher-status")!;
const blockedTabs = document.querySelector<HTMLDivElement>("#blocked-tabs")!;
const blockedLinks = document.querySelector<HTMLUListElement>("#blocked-links")!;
const launcherOrigin = document.querySelector<HTMLElement>("#launcher-origin")!;

if (window.location.origin !== "null") launcherOrigin.textContent = window.location.origin;

let remaining: Destination[] = [];
let total = 0;

function enteredPrefixes(): string[] {
  return customPrefixes.value.split("\n").map((line) => line.trim()).filter(Boolean);
}

function tabCount(count: number): string {
  return count === 1 ? "1 tab" : `${count} tabs`;
}

function updateForm(): void {
  remaining = [];
  total = 0;
  const count = choices.filter((choice) => choice.checked).length + enteredPrefixes().length;
  openButton.textContent = count ? `Open ${tabCount(count)}` : "Open tabs";
  for (const group of groups) {
    const action = group.choices.every((choice) => choice.checked) ? "Deselect all" : "Select all";
    group.button.textContent = action;
    group.button.setAttribute("aria-label", `${action} in ${group.name}`);
  }
  query.setCustomValidity("");
  customPrefixes.setCustomValidity("");
  status.textContent = "";
  blockedLinks.replaceChildren();
  blockedTabs.hidden = true;
}

function openTab(destination: Destination): boolean {
  // Open synchronously to associate the tab with the click or keyboard shortcut.
  const tab = window.open("about:blank", "_blank");
  if (!tab) return false;

  tab.opener = null;
  tab.location.replace(destination.url);
  return true;
}

function showResults(): void {
  const blocked = remaining.length;
  const opened = total - blocked;
  openButton.textContent = blocked
    ? `Open ${blocked} remaining ${blocked === 1 ? "tab" : "tabs"}`
    : `Open ${tabCount(total)}`;
  const openedMessage = opened ? `Opened ${tabCount(opened)}.` : "";
  const blockedMessage = blocked ? `Your browser blocked ${tabCount(blocked)}.` : "";
  status.textContent = [openedMessage, blockedMessage].filter(Boolean).join(" ");

  blockedTabs.hidden = blocked === 0;
  blockedLinks.replaceChildren();
  for (const destination of remaining) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.textContent = destination.name;
    link.href = destination.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (openTab(destination)) {
        remaining = remaining.filter((pending) => pending !== destination);
        showResults();
        (blockedLinks.querySelector("a") ?? openButton).focus();
      }
    });
    item.append(link);
    blockedLinks.append(item);
  }
}

form.addEventListener("input", updateForm);
window.addEventListener("pageshow", updateForm);

for (const group of groups) {
  group.button.addEventListener("click", () => {
    const selectAll = group.choices.some((choice) => !choice.checked);
    for (const choice of group.choices) choice.checked = selectAll;
    updateForm();
  });
}

form.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
    event.preventDefault();
    if (!event.repeat) form.requestSubmit();
  }
});

form.addEventListener("submit", (event) => {
  event.preventDefault();

  if (remaining.length) {
    remaining = remaining.filter((destination) => !openTab(destination));
    showResults();
    return;
  }

  updateForm();

  if (!query.value.trim()) {
    query.setCustomValidity("Enter text to open in the selected tabs.");
    query.reportValidity();
    return;
  }

  const encodedText = encodeURIComponent(query.value);
  const destinations: Destination[] = choices
    .filter((choice) => choice.checked)
    .map((choice) => ({
      name: choice.labels![0].textContent!.trim(),
      url: choice.value + encodedText,
    }));

  for (const prefix of enteredPrefixes()) {
    if (!/^https?:\/\//i.test(prefix) || !URL.canParse(prefix)) {
      customPrefixes.setCustomValidity("Enter a full HTTP or HTTPS URL on each line.");
      customPrefixes.reportValidity();
      return;
    }

    const url = new URL(prefix);
    destinations.push({ name: url.hostname, url: url.href + encodedText });
  }

  if (destinations.length === 0) {
    status.textContent = "Select a destination or enter a custom URL prefix.";
    return;
  }

  total = destinations.length;
  remaining = destinations.filter((destination) => !openTab(destination));
  showResults();
});
