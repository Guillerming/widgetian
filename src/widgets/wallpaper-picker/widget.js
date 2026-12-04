// The controls follow the wallpaper active on this display.
import { gradientsOf } from "../../shared/wallpaper-themes.js";
import { h, icon, replace } from "../../renderer/shared/dom.js";
import { card } from "../../renderer/shared/ui.js";

const swatchBackground = ([a, b, c, base]) => [
  `radial-gradient(circle at 22% 24%, ${a} 0, transparent 64%)`,
  `radial-gradient(circle at 82% 30%, ${b} 0, transparent 62%)`,
  `radial-gradient(circle at 38% 88%, ${c} 0, transparent 64%)`, base,
].join(", ");
const ICONS = {
  sunrise: "M3 18h18M5 15h14M8 15a4 4 0 0 1 8 0M12 3v4M5 8l2 2M19 8l-2 2",
  noon: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1",
  sunset: "M3 18h18M5 15h14M8 15a4 4 0 0 1 8 0M12 4v5M9.5 6.5 12 9l2.5-2.5",
  night: "M19 15.5A8 8 0 0 1 8.5 5a8 8 0 1 0 10.5 10.5Z",
  cycle: "M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5",
  sync: "M12 3a9 9 0 1 0 9 9M12 7v5l3 2M17 4h4v4M21 4l-3 3",
  play: "M8 5v14l11-7-11-7Z", pause: "M8 5v14M16 5v14",
  next: "M5 5v14l10-7L5 5ZM19 5v14",
  shuffle: "M16 4h4v4M4 19 20 4M20 16v4h-4M14.5 14.5 20 20M4 5l5 5",
  breathing: "M3 12c2-5 4-5 6 0s4 5 6 0 4-5 6 0",
};
const TIMES = [["sunrise", "Sunrise"], ["noon", "Noon"], ["sunset", "Sunset"], ["night", "Night"], ["cycle", "Day cycle"], ["sync", "Sync with local time"]];

export function mount(root, ctx) {
  const shell = card({ eyebrow: "Wallpaper", className: "wallpaper-picker" });
  root.append(shell.element);
  let wallpaper;
  const save = (values) => ctx.api.wallpaper.update(values).catch(() => shell.setAside("Couldn't save"));
  const control = (name, label, run, active = null) => h("button", {
    type: "button", class: "wp-icon", "aria-label": label, title: label,
    "aria-pressed": active === null ? null : String(active), onClick: run,
  }, icon(ICONS[name], { size: 19, stroke: 1.7 }));
  const next = () => ctx.api.wallpaper.command("next").catch(() => shell.setAside("Couldn't skip"));
  const gradient = () => {
    const themes = gradientsOf(wallpaper).filter((theme) => !theme.hidden || theme.id === wallpaper.theme);
    const current = themes.find((theme) => theme.id === wallpaper.theme);
    shell.setAside(current?.name ?? "Gradient");
    const swatches = h("div", { class: "swatches", role: "radiogroup", "aria-label": "Wallpaper theme" }, themes.map((theme) => h("button", {
      type: "button", role: "radio", class: "swatch", "aria-checked": String(theme.id === wallpaper.theme),
      "aria-label": theme.origin ? `${theme.name}, ${theme.origin}` : theme.name,
      style: { background: swatchBackground(theme.colors) },
      onMouseenter: () => shell.setAside(theme.name), onFocus: () => shell.setAside(theme.name),
      onClick: () => ctx.api.wallpaper.setTheme(theme.id).catch(() => shell.setAside("Couldn't save")),
    })));
    swatches.addEventListener("mouseleave", () => shell.setAside(current?.name ?? "Gradient"));
    return swatches;
  };
  const media = (video) => {
    const shuffle = video ? "videoShuffle" : "imageShuffle";
    const breathing = video ? "videoBreathing" : "imageBreathing";
    shell.setAside(video ? "Video" : "Photos");
    return h("div", { class: "wp-controls" },
      video ? control(wallpaper.videoPaused ? "play" : "pause", wallpaper.videoPaused ? "Play" : "Pause", () => save({ videoPaused: !wallpaper.videoPaused })) : null,
      control("next", "Next", next),
      control("shuffle", "Shuffle", () => save({ [shuffle]: !wallpaper[shuffle] }), wallpaper[shuffle]),
      control("breathing", "Breathing", () => save({ [breathing]: !wallpaper[breathing] }), wallpaper[breathing]));
  };
  const cloud = () => {
    shell.setAside("Cloud Surfing");
    return h("div", { class: "wp-controls", role: "group", "aria-label": "Time of day" }, TIMES.map(([value, label]) =>
      control(value, label, () => save({ cloudTime: value }), wallpaper.cloudTime === value)));
  };
  const apply = (config) => {
    wallpaper = config.wallpaper;
    root.hidden = wallpaper.mode === "system";
    if (root.hidden) return;
    replace(shell.body, wallpaper.mode === "gradient" ? gradient() : wallpaper.mode === "images" ? media(false) : wallpaper.mode === "videos" ? media(true) : cloud());
  };
  ctx.api.config.get().then(apply);
  ctx.onCleanup(ctx.api.config.onChange(apply));
}
