// Display profiles and placement. All functions take display information as data.
import { normalizeConfig } from "../shared/config.js";

/**
 * Display ids can change when a monitor is plugged back in, so the chosen one is matched by id and
 * then by name. If it is not connected, the main display stands in until it comes back.
 * @param {{ id: number, label: string }[]} displays
 * @param {number} primaryId
 * @param {{ display: "primary" | "all" | "one", displayId: number, displayLabel: string }} general
 */
export const widgetDisplays = (displays, primaryId, general) => {
  if (general.display === "all") return displays;
  const primary = displays.filter((display) => display.id === primaryId);
  if (general.display !== "one") return primary;
  const byId = displays.filter((display) => display.id === general.displayId);
  if (byId.length > 0 && (!general.displayLabel || byId[0].label === general.displayLabel)) return byId;
  const byLabel = displays.filter((display) => general.displayLabel && display.label === general.displayLabel).slice(0, 1);
  if (byLabel.length > 0) return byLabel;
  return byId.length > 0 ? byId : primary;
};

/**
 * The widgets window: as wide as the work area (clear of a side Dock and the menu bar) but down to
 * the real bottom of the screen, so the signature sits on the screen's margin and not on the Dock's.
 */
export const widgetsBounds = ({ bounds, workArea }) => ({
  x: workArea.x,
  y: workArea.y,
  width: workArea.width,
  height: bounds.y + bounds.height - workArea.y,
});

/** Match the last known ID first, then an unambiguous label among unmatched displays. */
export const syncDisplayProfiles = (config, displays, primaryId) => {
  if (!displays.length) return config;
  if (!config.displays) {
    const active = widgetDisplays(displays, primaryId, config.general);
    const { general, layout, wallpaper, widgets } = config;
    const profiles = displays.map(({ id, label }) => ({
      id, label, layout, wallpaper, widgets: active.some((display) => display.id === id) ? widgets : [],
    }));
    // Preserve the intended setup when the chosen screen is unplugged during migration.
    if (general.display === "one" && general.displayLabel && !displays.some(({ label }) => label === general.displayLabel)
      && !displays.some(({ id }) => id === general.displayId)) {
      profiles.push({ id: general.displayId, label: general.displayLabel, layout, wallpaper, widgets });
    }
    return normalizeConfig({ general, displays: profiles });
  }

  const profiles = [...config.displays];
  const matched = new Set();
  const unmatched = [];
  for (const display of displays) {
    const index = profiles.findIndex(({ id, label }, i) => !matched.has(i) && id === display.id && (!label || !display.label || label === display.label));
    if (index < 0) unmatched.push(display);
    else matched.add(index);
  }
  for (const { id, label } of unmatched) {
    const byLabel = profiles.flatMap((entry, index) => entry.label === label && !matched.has(index) ? [index] : []);
    if (label && byLabel.length === 1 && unmatched.filter((entry) => entry.label === label).length === 1) {
      const index = byLabel[0];
      profiles[index] = { ...profiles[index], id };
      matched.add(index);
    } else {
      profiles.push({ id, label, wallpaper: config.general.linkScreens ? structuredClone(profiles[0]?.wallpaper ?? { mode: "system" }) : { mode: "system" }, widgets: [] });
      matched.add(profiles.length - 1);
    }
  }
  // An unplugged screen and a newly connected one can temporarily share the last known ID.
  // Put connected profiles first so renderer lookups always pick the connected screen.
  const ordered = [...profiles.filter((_entry, i) => matched.has(i)), ...profiles.filter((_entry, i) => !matched.has(i))];
  if (ordered.length === config.displays.length && ordered.every((entry, i) => entry === config.displays[i])) return config;
  return normalizeConfig({ ...config, displays: ordered });
};

export const displayConfig = (config, id) => {
  if (!config.displays) return config;
  const { layout, wallpaper, widgets } = config.displays.find((entry) => entry.id === id) ?? config.displays[0] ?? normalizeConfig(null);
  return { general: config.general, layout, wallpaper, widgets };
};

export const updateDisplayConfig = (config, id, update) => {
  if (!config.displays) return update(config);
  const index = config.displays.findIndex((entry) => entry.id === id);
  if (index < 0) throw new Error("This display is disconnected.");
  const { general, layout, wallpaper, widgets } = update(displayConfig(config, id));
  const profiles = [...config.displays];
  profiles[index] = { ...profiles[index], layout, wallpaper, widgets };
  if (general.linkScreens) {
    for (let i = 0; i < profiles.length; i++) {
      if (i !== index) profiles[i] = { ...profiles[i], wallpaper: structuredClone(wallpaper) };
    }
  }
  return { ...config, general, displays: profiles };

};

/** A desktop video needs a configured local source. */
export const drawsWallpaper = ({ mode, videoPath }) =>
  mode !== "system" && (mode !== "videos" || Boolean(videoPath));

export const centeredBounds = ({ workArea }, maxWidth, maxHeight) => {
  const width = Math.min(maxWidth, workArea.width);
  const height = Math.min(maxHeight, workArea.height);
  return {
    x: workArea.x + Math.floor((workArea.width - width) / 2),
    y: workArea.y + Math.floor((workArea.height - height) / 2),
    width,
    height,
  };
};
