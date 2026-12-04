// The settings window: a sidebar of sections and a page per section. Every change is saved to
// config.json shortly after it happens (no Save button); the desktop updates live.
import { mergeSettings } from "../../shared/settings-merge.js";
import { h, replace } from "../shared/dom.js";
import { SECTIONS, renderSection, sidebarSection } from "./sections.js";

const api = window.widgetian;
const SAVED_LABEL_MS = 1600;

const sidebar = document.getElementById("sidebar");
const content = document.getElementById("content");
const saveState = document.getElementById("save-state");

let config = null;
let info = null;
let section = decodeURIComponent(location.hash.slice(1)) || "layout";
let lastSaved;
let saving = false;
let incoming = null;
let savedTimer = null;
let displays = { selected: null, displays: [] };
let switching = false;
let saveFailed = false;

const showSaveState = (text) => {
  saveState.textContent = text;
  clearTimeout(savedTimer);
  if (text === "Saved") {
    savedTimer = setTimeout(() => {
      saveState.textContent = "";
    }, SAVED_LABEL_MS);
  }
};

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

const save = async () => {
  if (saving || same(lastSaved, config)) return;
  saving = true;
  saveFailed = false;
  showSaveState("Saving…");
  try {
    while (!same(lastSaved, config)) {
      const sent = config;
      const saved = await api.config.save(lastSaved, sent);
      lastSaved = incoming ?? saved;
      incoming = null;
      config = mergeSettings(lastSaved, sent, config);
    }
    showSaveState("Saved");
  } catch (error) {
    saveFailed = true;
    showSaveState(`Could not save (${error.message})`);
  } finally {
    saving = false;
  }
};

const update = (change, { structural = false } = {}) => {
  config = change(config);
  void save();
  if (structural) renderPage();
};

const go = (next) => {
  section = next;
  history.replaceState(null, "", `#${encodeURIComponent(next)}`);
  renderSidebar();
  renderPage();
  content.scrollTop = 0;
};

const ctx = {
  get config() {
    return config;
  },
  get info() {
    return info;
  },
  get displays() {
    return displays;
  },
  update,
  go,
};

const navItem = ({ id, label, apart }) =>
  h(
    "li",
    { class: apart ? "apart" : null },
    h("button", { type: "button", class: "nav-item", "aria-current": sidebarSection(section) === id ? "page" : null, onClick: () => go(id) }, label),
  );

function renderSidebar() {
  replace(
    sidebar,
    h("div", { class: "brand" }, h("span", { class: "brand-mark", "aria-hidden": "true" }), "Widgetian"),
    h("nav", { "aria-label": "Settings" }, h("ul", {}, SECTIONS.map(navItem))),
  );
}

/** Redraws the page without losing the place. */
function renderPage() {
  const { scrollTop } = content;
  replace(content, renderSection(ctx, section));
  content.scrollTop = scrollTop;
}

const isTyping = () => content.contains(document.activeElement) && document.activeElement !== document.body;

const start = async () => {
  [config, info] = await Promise.all([api.config.get(), api.appInfo()]);
  lastSaved = config;
  const selector = document.getElementById("display-selector");
  const showDisplays = (value) => {
    displays = value;
    replace(selector, value.displays.map(({ id, label }) => h("option", { value: String(id), selected: id === value.selected }, label)));
    selector.hidden = value.displays.length < 2;
  };
  const selectDisplay = async (id) => {
    if (switching || id === displays.selected) return;
    switching = true;
    selector.disabled = true;
    content.inert = true;
    try {
      // Do not let an in-flight save land on the newly selected screen.
      while (saving) await new Promise((resolve) => setTimeout(resolve, 25));
      if (!same(lastSaved, config)) await save();
      if (saveFailed) { showDisplays(displays); return; }
      const next = await api.selectDisplay(id);
      config = next.config;
      lastSaved = config;
      incoming = null;
      showDisplays(next);
      renderPage();
    } catch (error) {
      showSaveState(`Could not change screen (${error.message})`);
      showDisplays(displays);
    } finally { selector.disabled = false; content.inert = false; switching = false; }
  };
  showDisplays(await api.listDisplays());
  selector.addEventListener("change", () => { void selectDisplay(Number(selector.value)); });
  document.getElementById("identify-display").addEventListener("click", () => {
    api.identifyDisplay().catch((error) => showSaveState(error.message));
  });
  api.onDisplaysChanged((value) => { showDisplays(value); renderPage(); });
  api.onDisplaySelectRequested((id) => { void selectDisplay(id); });
  renderSidebar();
  renderPage();

  // Changes made elsewhere (the desktop, a text editor): adopt them unless they are our own echo.
  api.config.onChange((next) => {
    if (saving) {
      incoming = next;
      return;
    }
    if (same(next, lastSaved)) return;
    config = mergeSettings(next, lastSaved, config);
    lastSaved = next;
    if (!isTyping()) renderPage();
  });
  api.config.onInvalid((message) => showSaveState(`config.json has an error (${message})`));
  api.onSettingsSection((next) => go(next));
};

start().catch((error) => replace(content, h("p", { class: "help" }, `Settings could not load: ${error.message}`)));
