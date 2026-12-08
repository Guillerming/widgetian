import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { emptiestColumn, createWidget, insertWidget, normalizeConfig } from "../src/shared/config.js";
import { levelFor, planFor } from "../src/main/desktop-icons-plan.js";
import { centeredBounds, displayConfig, drawsWallpaper, syncDisplayProfiles, updateDisplayConfig, widgetDisplays, widgetSources, widgetsBounds } from "../src/main/displays.js";
import { mergeSettings } from "../src/shared/settings-merge.js";
import { cleanRects, isInside } from "../src/main/hit-test.js";

const displays = [
  { id: 1, label: "Color LCD" },
  { id: 2, label: "LS24A600U" },
];
const idsFor = (general, list = displays) => widgetDisplays(list, 1, { display: "primary", displayId: 0, displayLabel: "", ...general }).map(({ id }) => id);

describe("widgetDisplays", () => {
  test("main, every or one display", () => {
    assert.deepEqual(idsFor({}), [1]);
    assert.deepEqual(idsFor({ display: "all" }), [1, 2]);
    assert.deepEqual(idsFor({ display: "one", displayId: 2, displayLabel: "LS24A600U" }), [2]);
  });

  test("a monitor that comes back with another id is found by its name", () => {
    assert.deepEqual(idsFor({ display: "one", displayId: 77, displayLabel: "LS24A600U" }), [2]);
    // The id now belongs to another monitor.
    assert.deepEqual(idsFor({ display: "one", displayId: 1, displayLabel: "LS24A600U" }), [2]);
  });

  test("the main display stands in for one that is not connected", () => {
    assert.deepEqual(idsFor({ display: "one", displayId: 2, displayLabel: "LS24A600U" }, [displays[0]]), [1]);
  });
});

describe("widgetsBounds", () => {
  test("goes from the menu bar to the bottom of the screen, behind the Dock", () => {
    const display = { bounds: { x: 0, y: 0, width: 1800, height: 1169 }, workArea: { x: 0, y: 39, width: 1800, height: 1066 } };
    assert.deepEqual(widgetsBounds(display), { x: 0, y: 39, width: 1800, height: 1130 });
  });

  test("works on a display above the main one and keeps clear of a side Dock", () => {
    const display = { bounds: { x: -351, y: -1440, width: 2560, height: 1440 }, workArea: { x: -281, y: -1415, width: 2490, height: 1415 } };
    assert.deepEqual(widgetsBounds(display), { x: -281, y: -1415, width: 2490, height: 1415 });
  });
});

test("only a configured local video opens a desktop wallpaper window", () => {
  assert.equal(drawsWallpaper({ mode: "videos", videoPath: "/sample.mp4" }), true);
  assert.equal(drawsWallpaper({ mode: "videos", videoPath: "" }), false);
  assert.equal(drawsWallpaper({ mode: "gradient" }), true);
});

describe("hit testing", () => {
  test("a point is inside a rectangle, edges included only at the start", () => {
    const rects = [{ x: 10, y: 10, width: 20, height: 20 }];
    assert.equal(isInside({ x: 10, y: 10 }, rects), true);
    assert.equal(isInside({ x: 30, y: 15 }, rects), false);
    assert.equal(isInside({ x: 15, y: 15 }, []), false);
  });

  test("malformed rectangles from a page are dropped", () => {
    assert.deepEqual(cleanRects("no"), []);
    assert.deepEqual(cleanRects([null, { x: 1 }, { x: 1, y: 1, width: NaN, height: 1 }]), []);
    assert.equal(cleanRects([{ x: 0, y: 0, width: 1, height: 1 }]).length, 1);
  });
});

describe("desktop icons", () => {
  test("the wallpaper goes over them only when they are to be hidden", () => {
    assert.equal(levelFor("wallpaper", { hideDesktopIcons: true }), "cover");
    assert.equal(levelFor("wallpaper", { hideDesktopIcons: false }), "wallpaper");
    assert.equal(levelFor("widgets", { hideDesktopIcons: true }), "widgets");
  });

  test("are hidden when wanted and shown again only if Widgetian hid them", () => {
    assert.equal(planFor({ wanted: true, hidden: false, ours: false }), "hide");
    assert.equal(planFor({ wanted: true, hidden: true, ours: false }), "nothing");
    assert.equal(planFor({ wanted: false, hidden: true, ours: true }), "show");
    assert.equal(planFor({ wanted: false, hidden: true, ours: false }), "nothing");
    assert.equal(planFor({ wanted: false, hidden: false, ours: true }), "nothing");
  });
});

describe("general and layout settings", () => {
  test("keep the chosen display and drop what no longer exists", () => {
    const config = normalizeConfig({ general: { display: "one", displayId: 2, displayLabel: "X", hideDesktopIcons: true }, layout: { minWidth: 500 } });
    assert.deepEqual([config.general.display, config.general.displayId, config.general.displayLabel], ["one", 2, "X"]);
    assert.equal(config.general.hideDesktopIcons, true);
    assert.equal(Object.hasOwn(config.layout, "minWidth"), false);
    assert.equal(normalizeConfig({ general: { hideDesktopIcons: "yes" } }).general.hideDesktopIcons, false);
  });

  test("a new widget goes where it is dropped, or to the emptiest column", () => {
    const config = normalizeConfig({
      layout: { columns: 2 },
      widgets: [{ id: "a", type: "clock", column: 1, order: 1 }, { id: "b", type: "todo", column: 1, order: 2 }],
    });
    assert.equal(emptiestColumn(config), 2);
    const inserted = insertWidget(config, createWidget("weather", 1, 1, "n"), 1, 1);
    const order = inserted.widgets.filter((widget) => widget.column === 1).sort((x, y) => x.order - y.order).map((widget) => widget.id);
    assert.deepEqual(order, ["a", "n", "b"]);
    assert.equal(insertWidget(config, createWidget("weather", 1, 1, "n"), 2).widgets.find((widget) => widget.id === "n").order, 1);
  });
});

describe("per-display configuration", () => {
  test("migrates the former widget target and shared wallpaper", () => {
    const legacy = normalizeConfig({
      general: { display: "one", displayId: 2, displayLabel: "LS24A600U" },
      layout: { columns: 3 },
      wallpaper: { mode: "images", imagesFolder: "/pictures" },
      widgets: [createWidget("clock", 2, 1, "clock")],
    });
    const first = syncDisplayProfiles(legacy, displays, 1);
    assert.deepEqual(displayConfig(first, 1).widgets, []);
    assert.deepEqual(displayConfig(first, 2).widgets.map(({ id }) => id), ["clock"]);
    assert.equal(displayConfig(first, 1).wallpaper.imagesFolder, "/pictures");
    assert.equal(displayConfig(first, 2).layout.columns, 3);
    assert.equal(Object.hasOwn(first.general, "display"), false);
  });

  test("separates edits, keeps disconnected profiles, and matches an unambiguous returning display", () => {
    const legacy = normalizeConfig({ general: { display: "all" }, widgets: [createWidget("todo", 1, 1, "todo")] });
    const first = syncDisplayProfiles(legacy, displays, 1);
    const edited = updateDisplayConfig(first, 2, (profile) => ({
      ...profile, widgets: [], layout: { ...profile.layout, columns: 1 },
    }));
    assert.equal(displayConfig(edited, 1).widgets[0].id, "todo");
    assert.equal(displayConfig(edited, 2).widgets.length, 0);
    const unplugged = syncDisplayProfiles(edited, [displays[0]], 1);
    const reconnected = syncDisplayProfiles(unplugged, [displays[0], { ...displays[1], id: 77 }, { id: 3, label: "New" }], 1);
    assert.equal(displayConfig(reconnected, 77).layout.columns, 1);
    assert.equal(displayConfig(reconnected, 3).wallpaper.mode, "system");
    assert.equal(displayConfig(reconnected, 3).widgets.length, 0);
  });

  test("edits from a stale window preserve unrelated shared settings and desktop widget state", () => {
    const before = normalizeConfig({ widgets: [createWidget("todo", 1, 1, "todo")] });
    const current = {
      ...before, general: { ...before.general, locale: "es" },
      widgets: [{ ...before.widgets[0], settings: { ...before.widgets[0].settings, items: [{ text: "Buy milk" }] } }],
    };
    const after = {
      ...before, general: { ...before.general, timeFormat: "12h" },
      widgets: [{ ...before.widgets[0], column: 2 }],
    };
    const merged = mergeSettings(current, before, after);
    assert.equal(merged.general.timeFormat, "12h");
    assert.equal(merged.general.locale, "es");
    assert.equal(merged.widgets[0].column, 2);
    assert.deepEqual(merged.widgets[0].settings.items, [{ text: "Buy milk" }]);
  });

  test("settings are centered on their display even if it is above or left of the primary", () => {
    const secondary = { workArea: { x: -1200, y: -300, width: 1200, height: 680 } };
    assert.deepEqual(centeredBounds(secondary, 1000, 740), { x: -1100, y: -300, width: 1000, height: 680 });
  });
});

test("linked screens share wallpaper changes while preserving their own widgets and layout", () => {
  const initial = syncDisplayProfiles(normalizeConfig({}), displays, 1);
  const configured = updateDisplayConfig(initial, 2, (profile) => ({
    ...profile, layout: { ...profile.layout, columns: 2 }, wallpaper: { ...profile.wallpaper, mode: "cloud-surfing", cloudTime: "sync" },
    general: { ...profile.general, linkScreens: true },
  }));
  assert.equal(displayConfig(configured, 1).wallpaper.mode, "cloud-surfing");
  assert.equal(displayConfig(configured, 1).wallpaper.cloudTime, "sync");
  assert.equal(displayConfig(configured, 2).layout.columns, 2);
  assert.notEqual(displayConfig(configured, 1).layout.columns, 2);
  const changed = updateDisplayConfig(configured, 1, (profile) => ({ ...profile, wallpaper: { ...profile.wallpaper, cloudTime: "noon" } }));
  assert.equal(displayConfig(changed, 2).wallpaper.cloudTime, "noon");
  const extended = syncDisplayProfiles(changed, [...displays, { id: 3, label: "Third" }], 1);
  assert.equal(displayConfig(extended, 3).wallpaper.cloudTime, "noon");
  const unlinked = updateDisplayConfig(changed, 2, (profile) => ({ ...profile, general: { ...profile.general, linkScreens: false }, wallpaper: { ...profile.wallpaper, cloudTime: "night" } }));
  assert.equal(displayConfig(unlinked, 1).wallpaper.cloudTime, "noon");
  assert.equal(displayConfig(unlinked, 2).wallpaper.cloudTime, "night");
});

describe("setups of screens", () => {
  const laptop = { id: 1, label: "Color LCD" };
  const home = { id: 2, label: "LS24A600U" };
  const office = { id: 3, label: "DELL U2720Q" };
  const withWidgets = (config, id, types) =>
    updateDisplayConfig(config, id, (profile) => ({ ...profile, widgets: types.map((type, i) => createWidget(type, 1, i + 1, `${type}-${id}`)) }));
  const types = (config, id) => displayConfig(config, id).widgets.map(({ type }) => type);

  test("each combination of screens keeps its own widgets and comes back", () => {
    let config = syncDisplayProfiles(normalizeConfig({}), [laptop, home], 1, 1);
    config = withWidgets(config, 1, ["clock"]);
    config = withWidgets(config, 2, ["weather"]);
    // A new setup starts from what the screen showed last time…
    config = syncDisplayProfiles(config, [home], 2, 2);
    assert.deepEqual(types(config, 2), ["weather"]);
    // …and then changes on its own.
    config = withWidgets(config, 2, ["todo"]);
    config = syncDisplayProfiles(config, [office], 3, 3);
    config = withWidgets(config, 3, ["music"]);
    config = syncDisplayProfiles(config, [laptop, home], 1, 4);
    assert.deepEqual(types(config, 1), ["clock"]);
    assert.deepEqual(types(config, 2), ["weather"]);
    config = syncDisplayProfiles(config, [home], 2, 5);
    assert.deepEqual(types(config, 2), ["todo"]);
    config = syncDisplayProfiles(config, [office], 3, 6);
    assert.deepEqual(types(config, 3), ["music"]);
  });

  test("a synced config is returned unchanged", () => {
    const config = syncDisplayProfiles(normalizeConfig({}), [laptop, home], 1, 1);
    assert.equal(syncDisplayProfiles(config, [laptop, home], 1, 2), config);
  });

  test("lists widgets left on screens that are not connected, once", () => {
    let config = syncDisplayProfiles(normalizeConfig({}), [laptop, home], 1, 1);
    config = withWidgets(config, 1, ["clock", "status"]);
    config = withWidgets(config, 2, ["weather"]);
    config = syncDisplayProfiles(config, [home], 2, 2);
    const sources = widgetSources(config, 2);
    assert.deepEqual(sources.map(({ screen }) => screen), ["Color LCD"]);
    assert.deepEqual(sources[0].widgets.map(({ type }) => type), ["clock", "status"]);
    assert.match(sources[0].setup, /Color LCD \+ LS24A600U/);
  });

  test("new setups start from profiles saved before setups existed", () => {
    const old = normalizeConfig({ displays: [
      { id: 2, label: "LS24A600U", widgets: [createWidget("weather", 1, 1, "w")] },
      { id: 1, label: "Color LCD", widgets: [createWidget("clock", 1, 1, "c")] },
    ] });
    const alone = syncDisplayProfiles(old, [laptop], 1, 1);
    assert.deepEqual(types(alone, 1), ["clock"]);
    const both = syncDisplayProfiles(alone, [laptop, home], 1, 2);
    assert.deepEqual(types(both, 1), ["clock"]);
    assert.deepEqual(types(both, 2), ["weather"]);
    assert.equal(widgetSources(alone, 1).find(({ screen }) => screen === "LS24A600U").setup, "Saved by an earlier version");
  });
});
