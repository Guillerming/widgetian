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

// A setup is the set of screens connected at once (laptop alone, laptop + monitor, the office
// monitor alone…). Each one remembers its own profile per screen, tagged with the same `setup` key;
// the profiles of the setup in use come first in config.displays.

// Profiles saved before setups existed: no one knows which screens they were used with.
const LEGACY_SETUP = "legacy";

const newSetupKey = () => `setup-${Math.random().toString(36).slice(2, 10)}`;

/** Profiles grouped by setup, in config order. */
export const setupsOf = (profiles) => {
  const groups = new Map();
  for (const profile of profiles) groups.set(profile.setup, [...(groups.get(profile.setup) ?? []), profile]);
  return [...groups.values()];
};

const activeProfiles = (config) => config.displays.filter((entry) => entry.setup === config.displays[0]?.setup);

/**
 * profile index for each display, or null: by ID (and the same name when both have one) first,
 * then by an unambiguous name, because IDs can change when a monitor is plugged back in.
 */
const matchDisplays = (profiles, displays) => {
  const used = new Set();
  const found = displays.map((display) => {
    const index = profiles.findIndex(({ id, label }, i) => !used.has(i) && id === display.id && (!label || !display.label || label === display.label));
    if (index >= 0) used.add(index);
    return index >= 0 ? index : null;
  });
  return found.map((index, position) => {
    if (index !== null) return index;
    const { label } = displays[position];
    const byLabel = profiles.flatMap((entry, i) => entry.label === label && !used.has(i) ? [i] : []);
    if (!label || byLabel.length !== 1 || displays.filter((entry) => entry.label === label).length !== 1) return null;
    used.add(byLabel[0]);
    return byLabel[0];
  });
};

/** The remembered setup with exactly these screens, preferring ID matches, then the latest used. */
const findSetup = (setups, displays) => {
  let best = null;
  for (const profiles of setups) {
    if (profiles.length !== displays.length) continue;
    const matches = matchDisplays(profiles, displays);
    if (matches.includes(null)) continue;
    const score = matches.filter((index, position) => profiles[index].id === displays[position].id).length;
    const seen = Math.max(...profiles.map((entry) => entry.seen ?? 0));
    if (!best || score > best.score || (score === best.score && seen > best.seen)) best = { profiles, matches, score, seen };
  }
  return best;
};

/** What a screen showed the last time it was used, in any setup: a new setup starts from it. */
const latestProfileOf = (profiles, display) => {
  const latest = (list) => list.reduce((found, entry) => (!found || (entry.seen ?? 0) > (found.seen ?? 0) ? entry : found), null);
  return latest(profiles.filter(({ id, label }) => id === display.id && (!label || !display.label || label === display.label)))
    ?? (display.label ? latest(profiles.filter(({ label }) => label === display.label)) : null);
};

const legacyProfiles = (config, displays, primaryId) => {
  const active = widgetDisplays(displays, primaryId, config.general);
  const { general, layout, wallpaper, widgets } = config;
  const setup = newSetupKey();
  const profiles = displays.map(({ id, label }) => ({
    id, label, setup, layout, wallpaper, widgets: active.some((display) => display.id === id) ? widgets : [],
  }));
  // Preserve the intended setup when the chosen screen is unplugged during migration.
  if (general.display === "one" && general.displayLabel && !displays.some(({ label }) => label === general.displayLabel)
    && !displays.some(({ id }) => id === general.displayId)) {
    profiles.push({ id: general.displayId, label: general.displayLabel, setup: newSetupKey(), layout, wallpaper, widgets });
  }
  return normalizeConfig({ general, displays: profiles });
};

/**
 * Picks (or creates) the setup for the connected displays and puts its profiles first.
 * Profiles saved before setups existed are kept together as the "legacy" setup: new setups start
 * from them like from any other profile of the same screen.
 */
export const syncDisplayProfiles = (config, displays, primaryId, now = Date.now()) => {
  if (!displays.length) return config;
  const base = config.displays ? config : legacyProfiles(config, displays, primaryId);
  const tagged = base.displays.map((entry) => (entry.setup ? entry : { ...entry, setup: LEGACY_SETUP }));
  const found = findSetup(setupsOf(tagged), displays);
  let current;
  if (found) {
    // Follow a screen whose ID changed.
    current = found.profiles.map((entry) => {
      const position = found.matches.indexOf(found.profiles.indexOf(entry));
      return entry.id === displays[position].id ? entry : { ...entry, id: displays[position].id };
    });
  } else {
    const setup = newSetupKey();
    const shared = base.general.linkScreens ? (activeProfiles({ displays: tagged })[0]?.wallpaper ?? null) : null;
    current = displays.map((display) => {
      const seed = latestProfileOf(tagged, display);
      const { layout, wallpaper, widgets } = structuredClone(seed ?? { wallpaper: { mode: "system" }, widgets: [] });
      return { id: display.id, label: display.label, setup, layout, wallpaper: structuredClone(shared ?? wallpaper), widgets };
    });
  }
  const setup = current[0].setup;
  if (tagged[0]?.setup !== setup) current = current.map((entry) => ({ ...entry, seen: now }));
  const ordered = [...current, ...tagged.filter((entry) => entry.setup !== setup)];
  if (config.displays && ordered.length === config.displays.length && ordered.every((entry, i) => entry === config.displays[i])) return config;
  return normalizeConfig({ ...base, displays: ordered });
};

const currentProfile = (config, id) => activeProfiles(config).find((entry) => entry.id === id);

export const displayConfig = (config, id) => {
  if (!config.displays) return config;
  const { layout, wallpaper, widgets } = currentProfile(config, id) ?? config.displays[0] ?? normalizeConfig(null);
  return { general: config.general, layout, wallpaper, widgets };
};

export const updateDisplayConfig = (config, id, update) => {
  if (!config.displays) return update(config);
  const target = currentProfile(config, id);
  if (!target) throw new Error("This display is disconnected.");
  const { general, layout, wallpaper, widgets } = update(displayConfig(config, id));
  const profiles = config.displays.map((entry) => {
    if (entry === target) return { ...entry, layout, wallpaper, widgets };
    if (general.linkScreens && entry.setup === target.setup) return { ...entry, wallpaper: structuredClone(wallpaper) };
    return entry;
  });
  return { ...config, general, displays: profiles };
};

const setupName = (profiles) => profiles.map(({ label }) => label || "Unnamed screen").join(" + ");
const widgetsKey = (widgets) => JSON.stringify(widgets.map(({ type, settings }) => [type, settings]));

/**
 * Widgets a screen could bring in: those of every other remembered profile, the other connected
 * screens first, then the other setups from the latest used. Identical lists are listed once.
 */
export const widgetSources = (config, id) => {
  if (!config.displays) return [];
  const target = currentProfile(config, id);
  const setups = setupsOf(config.displays);
  const listed = new Set([widgetsKey(target?.widgets ?? [])]);
  const sources = [];
  const ordered = [setups[0], ...setups.slice(1).sort((a, b) => Math.max(...b.map((e) => e.seen ?? 0)) - Math.max(...a.map((e) => e.seen ?? 0)))];
  for (const profiles of ordered) {
    for (const profile of profiles) {
      const key = widgetsKey(profile.widgets);
      if (profile === target || !profile.widgets.length || listed.has(key)) continue;
      listed.add(key);
      sources.push({
        screen: profile.label || "Unnamed screen",
        setup: profiles === setups[0] ? "Connected now"
          : profiles[0].setup === LEGACY_SETUP ? "Saved by an earlier version"
          : profiles.length === 1 ? "When it was the only screen" : `Setup: ${setupName(profiles)}`,
        seen: profile.seen ?? 0,
        widgets: profile.widgets,
      });
    }
  }
  return sources;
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
