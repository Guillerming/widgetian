// The windows Widgetian keeps on the desktop, one set per display:
//   wallpaper → full-screen, never clickable, under the Finder's icons or (to hide them) over them;
//   widgets   → from the menu bar to the bottom, above the icons, click-through except over a widget.
// syncDesktop() creates, moves and closes them to match the displays and the config.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BrowserWindow, screen } from "electron";
import { levelFor } from "./desktop-icons-plan.js";
import { centeredBounds, displayConfig, drawsWallpaper, widgetsBounds } from "./displays.js";
import { cleanRects } from "./hit-test.js";
import { pinToDesktop } from "./native.js";
import { trackPointer } from "./pointer.js";
import { APP_URL } from "./protocols.js";

const PRELOAD = path.join(path.dirname(fileURLToPath(import.meta.url)), "../preload/preload.cjs");

export const webPreferences = (extra = {}) => ({
  preload: PRELOAD,
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  spellcheck: false,
  ...extra,
});

/** key `${kind}:${displayId}` → BrowserWindow */
const desktopWindows = new Map();
const settingsWindows = new Map(); // one entry, key "settings"
const identifiers = new Map();
const sentConfig = new WeakMap();
let widgetsHidden = false;

const desktopWindowOptions = (bounds) => ({
  ...bounds,
  frame: false,
  transparent: true,
  backgroundColor: "#00000000",
  hasShadow: false,
  resizable: false,
  movable: false,
  minimizable: false,
  maximizable: false,
  fullscreenable: false,
  skipTaskbar: true,
  roundedCorners: false,
  enableLargerThanScreen: true,
  show: false,
});

const boundsFor = (kind, display) => (kind === "wallpaper" ? display.bounds : widgetsBounds(display));

const setLevel = (window, level) => {
  if (window.level === level) return;
  window.level = level;
  // Before ready-to-show it only has to be remembered.
  if (window.isVisible()) pinToDesktop(window, level);
};

const createDesktopWindow = (kind, display, level) => {
  const bounds = boundsFor(kind, display);
  const window = new BrowserWindow({
    ...desktopWindowOptions(bounds),
    focusable: kind === "widgets",
    // The first click on a widget presses it, instead of only activating the window.
    acceptFirstMouse: true,
    // Media keys resume the music without a click in the page, which Chromium would otherwise block.
    webPreferences: webPreferences({ backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required" }),
  });
  window.displayId = display.id;
  window.kind = kind;
  window.level = level;
  window.hotRects = [];
  window.isHot = false;
  window.isHovered = false;
  window.setIgnoreMouseEvents(true);
  window.loadURL(`${APP_URL}/renderer/${kind}/index.html?display=${display.id}`);
  window.once("ready-to-show", () => {
    pinToDesktop(window, window.level);
    if (kind !== "widgets" || !widgetsHidden) window.showInactive();
  });
  return window;
};

/** Which displays get which windows for this config. */
const wantedWindows = (config) => {
  return screen.getAllDisplays().flatMap((display) => {
    const { wallpaper, widgets } = displayConfig(config, display.id);
    return [
      ...(drawsWallpaper(wallpaper) ? [{ kind: "wallpaper", display }] : []),
      ...(widgets.length || wallpaper.mode === "cloud-surfing" ? [{ kind: "widgets", display }] : []),
    ];
  });
};

export const syncDesktop = (config) => {
  const keep = new Set();
  for (const { kind, display } of wantedWindows(config)) {
    const key = `${kind}:${display.id}`;
    const level = levelFor(kind, config.general);
    keep.add(key);
    const existing = desktopWindows.get(key);
    if (!existing || existing.isDestroyed()) desktopWindows.set(key, createDesktopWindow(kind, display, level));
    else {
      existing.setBounds(boundsFor(kind, display));
      setLevel(existing, level);
    }
  }
  for (const [key, window] of desktopWindows) {
    if (keep.has(key)) continue;
    if (!window.isDestroyed()) window.destroy();
    desktopWindows.delete(key);
  }
};

/** Every live renderer, for broadcasting config changes. */
export const allWindows = () =>
  [...desktopWindows.values(), ...settingsWindows.values()].filter((window) => window && !window.isDestroyed());

export const broadcast = (channel, payload) => {
  for (const window of allWindows()) window.webContents.send(channel, payload);
};

export const displayIdFor = (contents) => BrowserWindow.fromWebContents(contents)?.displayId ?? screen.getPrimaryDisplay().id;

export const broadcastConfig = (config) => {
  for (const window of allWindows()) {
    const scoped = displayConfig(config, window.displayId ?? screen.getPrimaryDisplay().id);
    const serialized = JSON.stringify(scoped);
    if (sentConfig.get(window) === serialized) continue;
    sentConfig.set(window, serialized);
    window.webContents.send("config:changed", scoped);
  }
};

export const reloadDesktop = () => {
  for (const window of desktopWindows.values()) if (!window.isDestroyed()) window.webContents.reload();
};

export const setWidgetsHidden = (hidden) => {
  widgetsHidden = hidden;
  for (const window of desktopWindows.values()) {
    if (window.isDestroyed() || window.kind !== "widgets") continue;
    if (hidden) window.hide();
    else window.showInactive();
  }
};

const widgetsWindows = () => [...desktopWindows.values()].filter((window) => window.kind === "widgets");

/** The page says where its widgets are; pointer.js makes the window clickable there. */
export const setHotRects = (webContents, rects) => {
  const window = BrowserWindow.fromWebContents(webContents);
  if (window?.kind === "widgets") window.hotRects = cleanRects(rects);
};

export const startPointerTracking = (getPoint) => trackPointer(widgetsWindows, getPoint);

export const sendWallpaperCommand = (id, command) => {
  const window = desktopWindows.get(`wallpaper:${id}`);
  if (window && !window.isDestroyed()) window.webContents.send("wallpaper:command", command);
};

export const displayName = (display) => display.label || `Display ${display.id}`;

const settingsTitle = (display) => {
  const name = displayName(display);
  const repeated = screen.getAllDisplays().filter((entry) => displayName(entry) === name).length > 1;
  return `Widgetian Settings · ${name}${repeated ? ` (#${display.id})` : ""}`;
};

const createSettings = (display, section, focus) => {
  const window = new BrowserWindow({
    ...centeredBounds(display, 1000, 740),
    minWidth: Math.min(780, display.workArea.width),
    minHeight: Math.min(540, display.workArea.height),
    title: settingsTitle(display),
    titleBarStyle: "hiddenInset",
    vibrancy: "sidebar",
    visualEffectState: "followWindow",
    backgroundColor: "#00000000",
    show: false,
    webPreferences: webPreferences(),
  });
  const title = settingsTitle(display);
  window.kind = "settings";
  window.displayId = display.id;
  window.on("page-title-updated", (event) => event.preventDefault());
  window.loadURL(`${APP_URL}/renderer/settings/index.html${section ? `#${encodeURIComponent(section)}` : ""}`);
  window.once("ready-to-show", () => focus ? window.show() : window.showInactive());
  window.once("closed", () => settingsWindows.delete("settings"));
  window.setTitle(title);
  return window;
};

/** Open one settings window; the selected display is independent of its position. */
export const openSettings = (section = "", focusId = null) => {
  const display = screen.getAllDisplays().find((entry) => entry.id === focusId) ?? screen.getPrimaryDisplay();
  let window = settingsWindows.get("settings");
  if (!window || window.isDestroyed()) {
    window = createSettings(display, section, true);
    settingsWindows.set("settings", window);
    return;
  }
  if (focusId !== null && window.displayId !== display.id) window.webContents.send("display:request-select", display.id);
  if (section) window.webContents.send("settings:section", section);
  window.show();
  window.focus();
};

export const availableDisplays = (id) => ({
  selected: id,
  displays: screen.getAllDisplays().map((display, _index, all) => ({
    id: display.id,
    label: `${displayName(display)}${all.filter((other) => displayName(other) === displayName(display)).length > 1 ? ` (#${display.id})` : ""}`,
  })),
});

export const selectSettingsDisplay = (contents, id) => {
  const window = BrowserWindow.fromWebContents(contents);
  if (window?.kind !== "settings") throw new Error("Only settings can choose a display.");
  const display = screen.getAllDisplays().find((entry) => entry.id === id);
  if (!display) throw new Error("This display is disconnected.");
  window.displayId = display.id;
  window.setTitle(settingsTitle(display));
  return availableDisplays(display.id);
};

export const syncSettingsDisplays = () => {
  const window = settingsWindows.get("settings");
  if (!window || window.isDestroyed()) return;
  const displays = screen.getAllDisplays();
  if (!displays.some((display) => display.id === window.displayId)) {
    window.webContents.send("display:request-select", screen.getPrimaryDisplay().id);
  }
  window.webContents.send("display:list-changed", availableDisplays(window.displayId));
};

export const settingsWindowFor = (contents) => {
  const window = BrowserWindow.fromWebContents(contents);
  return window?.kind === "settings" ? window : null;
};

export const displaySettingsTitle = (id) => {
  const display = screen.getAllDisplays().find((entry) => entry.id === id);
  return display ? settingsTitle(display) : "Widgetian Settings";
};

export const identifyDisplay = (id) => {
  const display = screen.getAllDisplays().find((entry) => entry.id === id);
  if (!display) return;
  identifiers.get(id)?.destroy();
  const window = new BrowserWindow({
    ...desktopWindowOptions(display.bounds),
    focusable: false,
    webPreferences: { sandbox: true },
  });
  identifiers.set(id, window);
  window.setIgnoreMouseEvents(true);
  window.setAlwaysOnTop(true, "screen-saver");
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  const label = settingsTitle(display).replace("Widgetian Settings · ", "");
  window.loadURL(`${APP_URL}/renderer/settings/identify.html?${new URLSearchParams({ label })}`);
  window.once("ready-to-show", () => window.showInactive());
  const timer = setTimeout(() => window.destroy(), 2200);
  window.once("closed", () => {
    clearTimeout(timer);
    identifiers.delete(id);
  });
};
