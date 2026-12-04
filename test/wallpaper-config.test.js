import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { normalizeConfig } from "../src/shared/config.js";
import { DEFAULT_THEME_ID, gradientOf, gradientsOf } from "../src/shared/wallpaper-themes.js";
import { mediaOrder } from "../src/renderer/wallpaper/playlist.js";

const wallpaperOf = (wallpaper) => normalizeConfig({ wallpaper }).wallpaper;
const COLORS = ["#2c90dd", "#2931a8", "#3a2682", "#5d8dcb"];

describe("wallpaper modes", () => {
  test('"off" from older versions becomes "system"', () => {
    assert.equal(wallpaperOf({ mode: "off" }).mode, "system");
    assert.equal(wallpaperOf({ mode: "system" }).mode, "system");
  });
});

describe("custom gradients", () => {
  test("the single custom gradient of older versions becomes one named Custom, still in use", () => {
    const wallpaper = wallpaperOf({ theme: "custom", customColors: COLORS });
    assert.deepEqual(wallpaper.customThemes, [{ id: "custom", name: "Custom", colors: COLORS }]);
    assert.equal(wallpaper.theme, "custom");
    assert.equal(gradientOf(wallpaper, "custom").colors, wallpaper.customThemes[0].colors);
  });

  test("keeps several, drops broken ones and duplicates", () => {
    const wallpaper = wallpaperOf({
      theme: "custom-b",
      customThemes: [
        { id: "custom-a", name: "  Sea ", colors: COLORS },
        { id: "custom-b", name: "", colors: COLORS },
        { id: "custom-a", name: "Again", colors: COLORS },
        { id: "custom-c", name: "Bad", colors: ["red"] },
        { id: "../evil", name: "Bad id", colors: COLORS },
      ],
    });
    assert.deepEqual(wallpaper.customThemes.map(({ id, name }) => [id, name]), [["custom-a", "Sea"], ["custom-b", "Custom"]]);
    assert.equal(wallpaper.theme, "custom-b");
  });

  test("a theme that no longer exists falls back to the default", () => {
    assert.equal(wallpaperOf({ theme: "custom-gone", customThemes: [] }).theme, DEFAULT_THEME_ID);
  });
});

describe("hidden gradients", () => {
  test("only known ids are kept, once", () => {
    const wallpaper = wallpaperOf({ hiddenThemes: ["dark", "dark", "nope", "custom-a"], customThemes: [{ id: "custom-a", name: "A", colors: COLORS }] });
    assert.deepEqual(wallpaper.hiddenThemes, ["dark", "custom-a"]);
    const listed = gradientsOf(wallpaper);
    assert.equal(listed.find((theme) => theme.id === "dark").hidden, true);
    assert.equal(listed.find((theme) => theme.id === "custom-a").hidden, true);
    assert.equal(listed.find((theme) => theme.id === DEFAULT_THEME_ID).hidden, false);
  });
});

describe("images", () => {
  test("breathing blur is on unless turned off", () => {
    assert.equal(wallpaperOf({}).imageBreathing, true);
    assert.equal(wallpaperOf({ imageBreathing: false }).imageBreathing, false);
  });
});

describe("wallpaper videos", () => {
  test("supports a video path and keeps different settings from pictures", () => {
    const { wallpaper } = normalizeConfig({ wallpaper: { mode: "videos", videoPath: "/movies", videoLoop: false, videoMuted: false, imageShuffle: false } });
    assert.equal(wallpaper.mode, "videos");
    assert.equal(wallpaper.videoPath, "/movies");
    assert.equal(wallpaper.videoLoop, false);
    assert.equal(wallpaper.videoMuted, false);
    assert.equal(wallpaper.videoBreathing, true);
    assert.equal(wallpaper.imageShuffle, false);
  });

  test("shuffle keeps every file and avoids repeating the last one immediately", () => {
    const files = ["a", "b", "c"];
    assert.deepEqual(mediaOrder(files, false), files);
    const shuffled = mediaOrder(files, true, "b", () => 0);
    assert.notEqual(shuffled[0], "b");
    assert.deepEqual(shuffled.sort(), files);
  });

  test("defaults to flat projection and keeps rotation settings for spherical videos", () => {
    const wallpaper = (raw) => normalizeConfig({ wallpaper: raw }).wallpaper;
    assert.equal(wallpaper({}).videoProjection, "flat");
    assert.equal(wallpaper({ videoProjection: "360" }).videoProjection, "360");
    assert.equal(wallpaper({ videoProjection: "unsupported" }).videoProjection, "flat");
    assert.equal(wallpaper({}).videoRotate, true);
    assert.equal(wallpaper({ videoRotate: false }).videoRotate, false);
  });

  test("keeps local video paths from previews that also offered a YouTube player", () => {
    const { wallpaper } = normalizeConfig({ wallpaper: {
      mode: "videos", videoSource: "youtube", videoPath: "/clip.mp4",
      youtubeUrl: "https://youtu.be/rgCL4aMuqbg", youtubeRotate: false,
    } });
    assert.equal(wallpaper.mode, "videos");
    assert.equal(wallpaper.videoPath, "/clip.mp4");
    assert.equal(wallpaper.videoRotate, false);
    assert.equal(Object.hasOwn(wallpaper, "youtubeUrl"), false);
  });
});

test("Cloud Surfing settings use the original coverage and survive normalisation", () => {
  const defaults = normalizeConfig({ wallpaper: { mode: "cloud-surfing" } }).wallpaper;
  assert.equal(defaults.cloudTime, "sunset");
  assert.equal(defaults.cloudCycleMinutes, 180);
  assert.equal(defaults.cloudCoverage, 32);
  assert.equal(defaults.cloudControlsLocked, false);
  const changed = normalizeConfig({ wallpaper: { mode: "cloud-surfing", cloudTime: "cycle", cloudCycleMinutes: 240, cloudCoverage: 75, cloudControlsLocked: true } }).wallpaper;
  assert.equal(changed.mode, "cloud-surfing");
  assert.equal(changed.cloudTime, "cycle");
  assert.equal(changed.cloudCycleMinutes, 240);
  assert.equal(changed.cloudCoverage, 75);
  assert.equal(changed.cloudControlsLocked, true);
});

test("Cloud Surfing performance defaults and manual values are normalised", () => {
  const defaults = wallpaperOf({ mode: "cloud-surfing" });
  assert.equal(defaults.cloudAutoPerformance, true);
  assert.equal(defaults.cloudResolution, 25);
  assert.equal(defaults.cloudQuality, "low");
  assert.equal(defaults.cloudFps, 30);
  const manual = wallpaperOf({ cloudAutoPerformance: false, cloudResolution: 5, cloudQuality: "medium", cloudFps: 15 });
  assert.equal(manual.cloudAutoPerformance, false);
  assert.equal(manual.cloudResolution, 10);
  assert.equal(manual.cloudQuality, "medium");
  assert.equal(manual.cloudFps, 15);
});

test("video pause state can be saved independently of sound and loop", () => {
  const settings = wallpaperOf({ mode: "videos", videoPaused: true, videoMuted: false, videoLoop: true });
  assert.equal(settings.videoPaused, true);
  assert.equal(settings.videoMuted, false);
  assert.equal(settings.videoLoop, true);
});

test("Cloud Surfing supports local-time sync and a default-on vignette", () => {
  assert.equal(wallpaperOf({}).cloudVignette, true);
  const settings = wallpaperOf({ cloudTime: "sync", cloudVignette: false });
  assert.equal(settings.cloudTime, "sync");
  assert.equal(settings.cloudVignette, false);
});
