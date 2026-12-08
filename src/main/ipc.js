// What pages may ask the main process for. Pages are sandboxed and see only window.widgetian
// (preload.cjs); every request is checked here before it touches the disk, the shell or the network.
import { app, BrowserWindow, clipboard, dialog, ipcMain, powerMonitor, screen, shell } from "electron";
import { updateWidgetSettings } from "../shared/config.js";
import { mergeSettings } from "../shared/settings-merge.js";
import { displayConfig, updateDisplayConfig, widgetSources } from "./displays.js";
import { gradientsOf } from "../shared/wallpaper-themes.js";
import { PRODUCT } from "./product.js";
import { resourceFile } from "./resources.js";
import { readSource, defaultClaudeLimitsFile } from "./sources/index.js";
import { readStatusBlock, testScript } from "./sources/status.js";
import { canHideDesktopIcons } from "./desktop-icons.js";
import { checkForUpdates, installUpdate, updateState } from "./updater.js";
import { availableDisplays, displayIdFor, displaySettingsTitle, identifyDisplay, openSettings, selectSettingsDisplay, sendWallpaperCommand, setHotRects, settingsWindowFor } from "./windows.js";

const SELF_SAVING_TYPES = new Set(["todo"]);
const MAX_ACTION_LENGTH = 100;
/** Sources that take a path: only the settings window, where the user typed it, may ask for them. */
const SETTINGS_SOURCES = new Set(["count-wallpaper"]);

const widgetSettings = (config, widgetId, type) => {
  const widget = config.widgets.find((entry) => entry.id === widgetId && entry.type === type);
  if (!widget) throw new Error("Unknown widget");
  return widget.settings;
};

const statusBlock = (config, widgetId, blockId) => {
  const block = widgetSettings(config, widgetId, "status").blocks.find((entry) => entry.id === blockId);
  if (!block) throw new Error("Unknown block");
  return block;
};

/**
 * Sources that run commands, read folders or fetch configured addresses take their parameters from
 * config.json, by widget id, never from the page: what runs is only ever what the user configured.
 */
const CONFIGURED_SOURCES = {
  "status-block": (config, { widgetId, blockId }) => ({ widgetId, block: statusBlock(config, widgetId, blockId) }),
  logo: (config, { widgetId }) => ({ file: widgetSettings(config, widgetId, "status").logo }),
  calendar: (config, { widgetId }) => {
    const { calendars, daysAhead } = widgetSettings(config, widgetId, "calendar");
    return { calendars, daysAhead };
  },
  music: (config, { widgetId }) => ({ folder: widgetSettings(config, widgetId, "music").folder }),
  ai: (config, { widgetId }) => {
    const { claude, codex, claudeLive, claudeLimitsFile } = widgetSettings(config, widgetId, "ai");
    return { claude, codex, claudeLive, claudeLimitsFile };
  },
  images: (config) => ({ location: config.wallpaper.imagesFolder, wallpaperKind: "image" }),
  videos: (config) => ({ location: config.wallpaper.videoPath, wallpaperKind: "video" }),
};

export const resolveSourceParams = (config, name, params) =>
  Object.hasOwn(CONFIGURED_SOURCES, name) ? CONFIGURED_SOURCES[name](config, params) : params;

/** The Claude Code statusLine command: Widgetian's own binary running resources/claude-statusline.cjs. */
const statuslineCommand = () => {
  const script = resourceFile("claude-statusline.cjs");
  const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
  return `ELECTRON_RUN_AS_NODE=1 ${quote(process.execPath)} ${quote(script)} ${quote(defaultClaudeLimitsFile())}`;
};

const requireSettings = (event) => {
  const window = settingsWindowFor(event.sender);
  if (!window) throw new Error("Only a settings window can do that.");
  return window;
};

const isWebUrl = (value) => {
  try {
    return ["https:", "http:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

/** Errors cross IPC as plain messages; the page decides how to show them. */
const handle = (channel, listener) =>
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return { ok: true, value: await listener(event, ...args) };
    } catch (error) {
      return { ok: false, error: error?.message ?? String(error) };
    }
  });

/**
 * @param {{ store: import("./config-store.js").ConfigStore }} deps
 */
export const registerIpc = ({ store }) => {
  const scoped = (event, config = store.get()) => displayConfig(config, displayIdFor(event.sender));
  const updateScoped = (event, update) =>
    scoped(event, store.update((config) => updateDisplayConfig(config, displayIdFor(event.sender), update)));
  const statusKey = (event, widgetId) => `${displayIdFor(event.sender)}/${widgetId}`;

  handle("config:get", (event) => scoped(event));
  handle("wallpaper:pointer", (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window?.kind !== "wallpaper") throw new Error("Only wallpaper windows can read the pointer.");
    const { x, width } = window.getBounds();
    const point = screen.getCursorScreenPoint();
    const bounds = window.getBounds();
    if (point.x < x || point.x >= x + width || point.y < bounds.y || point.y >= bounds.y + bounds.height) return 0;
    return (point.x - x) / width * 2 - 1;
  });

  handle("config:save", (event, before, after) => {
    requireSettings(event);
    return updateScoped(event, (current) => mergeSettings(current, before, after));
  });

  // Desktop widgets may only save their own state, in their own display's config.
  handle("widget:save-settings", (event, widgetId, settings) => updateScoped(event, (config) => {
    const widget = config.widgets.find((entry) => entry.id === widgetId);
    if (!widget) throw new Error("Unknown widget");
    if (!SELF_SAVING_TYPES.has(widget.type)) throw new Error("This widget's settings are changed in Settings.");
    return updateWidgetSettings(config, widgetId, () => settings);
  }));

  const requireWallpaperWidget = (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window?.kind !== "widgets" || !scoped(event).widgets.some((widget) => widget.type === "wallpaper-picker")) throw new Error("Only the wallpaper widget can do that.");
  };
  const widgetWallpaperKeys = new Set(["imagesFolder", "imageMinutes", "imageEffect", "imageShuffle", "imageBreathing", "videoPath", "videoMuted", "videoLoop", "videoShuffle", "videoEffect", "videoBreathing", "videoProjection", "videoRotate", "videoPaused", "cloudCoverage", "cloudTime"]);
  handle("wallpaper:update", (event, values) => {
    requireWallpaperWidget(event);
    if (!values || typeof values !== "object" || Object.keys(values).some((key) => !widgetWallpaperKeys.has(key))) throw new Error("Invalid wallpaper setting.");
    return updateScoped(event, (config) => ({ ...config, wallpaper: { ...config.wallpaper, ...values } }));
  });
  handle("wallpaper:command", (event, action) => {
    requireWallpaperWidget(event);
    if (action !== "next" || !["images", "videos"].includes(scoped(event).wallpaper.mode)) throw new Error("Invalid wallpaper action.");
    const config = scoped(event);
    const ids = config.general.linkScreens ? screen.getAllDisplays().map((display) => display.id) : [displayIdFor(event.sender)];
    for (const id of ids) sendWallpaperCommand(id, action);
  });

  handle("wallpaper:set-theme", (event, themeId) => updateScoped(event, (config) => {
    const theme = gradientsOf(config.wallpaper).find((entry) => entry.id === themeId);
    if (!theme || theme.hidden) throw new Error("Unknown theme");
    return { ...config, wallpaper: { ...config.wallpaper, mode: "gradient", theme: themeId } };
  }));

  handle("source:read", (event, name, params, options) => {
    const source = String(name);
    if (SETTINGS_SOURCES.has(source)) requireSettings(event);
    const resolved = resolveSourceParams(scoped(event), source, params ?? {});
    if (source === "status-block") resolved.widgetId = statusKey(event, resolved.widgetId);
    return readSource(source, resolved, options ?? {});
  });

  // A click in a script block: runs the configured script again, telling it what was clicked.
  handle("status:action", (event, widgetId, blockId, action) => {
    const block = statusBlock(scoped(event), widgetId, blockId);
    if (block.type !== "script") throw new Error("Only scripts have actions.");
    return readStatusBlock({ widgetId: statusKey(event, widgetId), block, action: String(action ?? "").slice(0, MAX_ACTION_LENGTH) });
  });

  handle("status:test-script", (event, code) => {
    requireSettings(event);
    return testScript(code);
  });

  const requireWallpaperChooser = (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window?.kind === "settings") return window;
    requireWallpaperWidget(event);
    return window;
  };

  handle("dialog:choose-image", async (event) => {
    const window = requireWallpaperChooser(event);
    const result = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "svg", "webp", "avif", "gif"] }],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  handle("dialog:choose-video", async (event) => {
    const window = requireWallpaperChooser(event);
    const result = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      filters: [{ name: "Videos", extensions: ["mp4", "m4v", "mov", "webm", "ogv"] }],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  handle("dialog:choose-folder", async (event, defaultPath) => {
    const window = requireWallpaperChooser(event);
    const start = typeof defaultPath === "string" && defaultPath ? defaultPath.replace(/^~(?=\/)/, app.getPath("home")) : undefined;
    const result = await dialog.showOpenDialog(window, {
      properties: ["openDirectory", "createDirectory"],
      defaultPath: start,
    });
    return result.canceled ? null : result.filePaths[0];
  });

  handle("shell:open-external", (_event, url) => {
    if (!isWebUrl(url)) throw new Error("Only web links can be opened.");
    return shell.openExternal(url);
  });

  handle("shell:open-config", (event) => {
    requireSettings(event);
    return shell.openPath(store.file);
  });

  // Always the Desktop folder: pages cannot choose what gets opened.
  handle("finder:open-desktop", async () => {
    const problem = await shell.openPath(app.getPath("desktop"));
    if (problem) throw new Error(problem);
    return true;
  });

  handle("clipboard:write", (_event, text) => {
    clipboard.writeText(String(text ?? ""));
    return true;
  });

  handle("settings:open", (event, section) => {
    openSettings(typeof section === "string" ? section : "", displayIdFor(event.sender));
    return true;
  });

  handle("display:list", (event) => {
    requireSettings(event);
    return availableDisplays(displayIdFor(event.sender));
  });
  handle("display:select", (event, id) => {
    requireSettings(event);
    const displays = selectSettingsDisplay(event.sender, id);
    return { ...displays, config: scoped(event) };
  });
  handle("display:widget-sources", (event) => {
    requireSettings(event);
    return widgetSources(store.get(), displayIdFor(event.sender));
  });
  handle("display:identify", (event) => {
    requireSettings(event);
    identifyDisplay(displayIdFor(event.sender));
  });

  handle("update:state", () => updateState());

  handle("update:check", (event) => {
    requireSettings(event);
    return checkForUpdates();
  });

  // Quits the app when it installs: only from the settings window, where the user clicked.
  handle("update:install", (event) => {
    requireSettings(event);
    return installUpdate();
  });

  handle("app:info", (event) => ({
    statuslineCommand: statuslineCommand(),
    version: app.getVersion(),
    configFile: store.file,
    claudeLimitsFile: defaultClaudeLimitsFile(),
    executable: process.execPath,
    isPackaged: app.isPackaged,
    onBattery: powerMonitor.isOnBatteryPower(),
    productPage: PRODUCT.page,
    settingsTitle: displaySettingsTitle(displayIdFor(event.sender)),
    canHideDesktopIcons: canHideDesktopIcons(),
  }));

  ipcMain.on("desktop:hot-rects", (event, rects) => setHotRects(event.sender, rects));
};
