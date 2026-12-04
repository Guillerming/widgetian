import { IMAGE_EFFECTS } from "../../../shared/config.js";
import { DEFAULT_THEME_ID, MAX_CUSTOM_THEMES, gradientOf, gradientsOf } from "../../../shared/wallpaper-themes.js";
import { h, icon, replace } from "../../shared/dom.js";
import { ICONS } from "../../shared/ui.js";
import { row, segmented, select, toggle } from "../fields.js";
import { group, numberBox, page, updatePart } from "../kit.js";

const api = window.widgetian;

const swatchBackground = ([first, second, third, base]) =>
  [
    `radial-gradient(circle at 22% 24%, ${first} 0, transparent 64%)`,
    `radial-gradient(circle at 82% 30%, ${second} 0, transparent 62%)`,
    `radial-gradient(circle at 38% 88%, ${third} 0, transparent 64%)`,
    base,
  ].join(", ");

const EFFECT_LABELS = { none: "Cross-fade", dim: "Dim", blur: "Blur", drift: "Slow drift" };
// Each effect brings its own way of changing pictures.
const EFFECT_HELP = {
  none: "Cross-fades between files.",
  dim: "Each new file fades in from dark.",
  blur: "Each new file comes into focus as it appears.",
  drift: "The next file zooms out slightly as it appears, then slowly drifts.",
};

const newThemeId = () => `custom-${Math.random().toString(36).slice(2, 10)}`;

/** A gradient card: pick it, or hide it (hidden ones stay here, dimmed, but are offered nowhere else). */
const themeCard = (theme, settings, set) => {
  const current = settings.theme === theme.id;
  const toggleHidden = () =>
    set(
      {
        hiddenThemes: theme.hidden
          ? settings.hiddenThemes.filter((id) => id !== theme.id)
          : [...settings.hiddenThemes, theme.id],
      },
      { structural: true },
    );
  return h(
    "div",
    { class: "theme-item", dataset: { hidden: String(theme.hidden) } },
    h(
      "button",
      {
        type: "button",
        class: "theme-card",
        role: "radio",
        "aria-checked": String(current),
        "aria-disabled": theme.hidden ? "true" : null,
        title: theme.hidden ? "Hidden: show it to use it" : null,
        onClick: () => !theme.hidden && !current && set({ theme: theme.id }, { structural: true }),
      },
      h("span", { class: "theme-swatch", style: { background: swatchBackground(theme.colors) } }),
      h("strong", {}, theme.name),
      theme.origin ? h("small", {}, theme.origin) : null,
    ),
    // The gradient in use cannot be hidden: pick another first.
    current
      ? null
      : h(
          "button",
          {
            type: "button",
            class: "theme-hide",
            title: theme.hidden ? "Show" : "Hide",
            "aria-label": `${theme.hidden ? "Show" : "Hide"} ${theme.name}`,
            "aria-pressed": String(theme.hidden),
            onClick: toggleHidden,
          },
          icon(theme.hidden ? ICONS.eyeOff : ICONS.eye, { size: 14, stroke: 1.8 }),
        ),
  );
};

/** Name, colours and delete for the user's own gradient that is in use. */
const customRows = (ctx, theme, set) => {
  const change = (values, options) =>
    set(
      { customThemes: ctx.config.wallpaper.customThemes.map((entry) => (entry.id === theme.id ? { ...entry, ...values } : entry)) },
      options,
    );
  const setColor = (index, color) => change({ colors: theme.colors.map((other, at) => (at === index ? color : other)) });
  const colorInput = (color, index) =>
    h("input", { type: "color", value: color, "aria-label": `Colour ${index + 1}`, onChange: (event) => setColor(index, event.target.value) });
  const remove = () => {
    if (!window.confirm(`Delete the gradient “${theme.name}”?`)) return;
    const { customThemes, hiddenThemes } = ctx.config.wallpaper;
    set(
      {
        theme: DEFAULT_THEME_ID,
        customThemes: customThemes.filter((entry) => entry.id !== theme.id),
        hiddenThemes: hiddenThemes.filter((id) => id !== theme.id),
      },
      { structural: true },
    );
  };
  return [
    row(
      "Name",
      h("input", {
        type: "text",
        value: theme.name,
        maxLength: 40,
        spellcheck: false,
        onChange: (event) => change({ name: event.target.value.trim() || "Custom" }, { structural: true }),
      }),
    ),
    row("Colours", h("div", { class: "color-row" }, theme.colors.map(colorInput)), { help: "Four colours, blended into a slowly moving mesh." }),
    row("", h("button", { type: "button", class: "ghost danger small", onClick: remove }, "Delete gradient")),
  ];
};

const gradientGroup = (ctx, set) => {
  const settings = ctx.config.wallpaper;
  const themes = gradientsOf(settings);
  const current = gradientOf(settings, settings.theme);
  const addTheme = () => {
    const theme = { id: newThemeId(), name: `Custom ${settings.customThemes.length + 1}`, colors: [...current.colors] };
    set({ customThemes: [...ctx.config.wallpaper.customThemes, theme], theme: theme.id }, { structural: true });
  };
  const canAdd = settings.customThemes.length < MAX_CUSTOM_THEMES;
  return group(
    "Gradient",
    h(
      "div",
      { class: "theme-grid", role: "radiogroup", "aria-label": "Gradient" },
      themes.map((theme) => themeCard(theme, settings, set)),
      canAdd
        ? h(
            "button",
            { type: "button", class: "theme-new", title: "A new gradient, starting from the colours of the one in use", onClick: addTheme },
            icon(ICONS.plus, { size: 16, stroke: 2 }),
            "New gradient",
          )
        : null,
    ),
    h("p", { class: "help" }, "Hidden gradients stay here but the Wallpaper picker widget no longer offers them."),
    ...(current.custom && current.id === settings.theme ? customRows(ctx, current, set) : []),
    row(
      "Movement",
      h("input", { type: "range", min: 0, max: 2, step: 0.1, value: settings.speed, onChange: (event) => set({ speed: Number(event.target.value) }) }),
      { help: "From still to twice the theme's own speed." },
    ),
    row("Pause on battery", toggle(settings.pauseOnBattery, (pauseOnBattery) => set({ pauseOnBattery })), {
      help: "Keeps the gradient still while the Mac runs on battery.",
    }),
  );
};

const sourceField = (kind, path, set) => {
  const video = kind === "video";
  const label = video ? "video" : "picture";
  const status = h("p", { class: "help", role: "status" });
  let revision = 0;
  const show = async (location) => {
    const run = ++revision;
    if (!location) return replace(status, `Choose a ${label} or a folder.`);
    replace(status, `Looking for ${label}s…`);
    const { count, error } = await api.source("count-wallpaper", { location, wallpaperKind: kind }).catch((problem) => ({ error: problem.message }));
    if (run === revision) replace(status, error ?? (count === 1 ? `1 ${label}.` : `${count} ${label}s.`));
  };
  const change = (location) => {
    input.value = location;
    set(location);
    show(location);
  };
  const browse = async (choose) => {
    try {
      const selection = await choose();
      if (selection) change(selection);
    } catch (error) {
      replace(status, error.message);
    }
  };
  const button = (text, choose) => h("button", { type: "button", class: "ghost small", onClick: () => browse(choose) }, text);
  const input = h("input", { type: "text", value: path, spellcheck: false, "aria-label": "File or folder path", onChange: () => change(input.value.trim()) });
  show(path);
  return row("File or folder", h("div", {},
    h("div", { class: "with-button" }, input, button("File…", video ? api.chooseVideo : api.chooseImage), button("Folder…", () => api.chooseFolder(input.value))),
    status,
  ));
};

const projectionModes = [
  { value: "flat", label: "Flat" },
  { value: "360", label: "360°" },
];

const mediaGroup = (settings, set, kind) => {
  const video = kind === "video";
  const path = video ? "videoPath" : "imagesFolder";
  const effect = `${kind}Effect`;
  const shuffle = `${kind}Shuffle`;
  const breathing = `${kind}Breathing`;
  return group(
    video ? "Local video" : "Images",
    sourceField(kind, settings[path], (value) => set({ [path]: value })),
    video ? row("Projection", segmented(settings.videoProjection, projectionModes, (videoProjection) => {
      set({ videoProjection }, { structural: true });
    }, "Video projection"), { help: "Choose 360° for equirectangular videos." }) : null,
    video && settings.videoProjection === "360" ? row("Rotate camera", toggle(settings.videoRotate, (videoRotate) => set({ videoRotate })), {
      help: "Slowly turns the view while the video plays.",
    }) : null,
    video
      ? row("Sound", toggle(!settings.videoMuted, (sound) => set({ videoMuted: !sound })))
      : row("Change every", numberBox(settings.imageMinutes, 1, 1440, (imageMinutes) => set({ imageMinutes })), { help: "Minutes." }),
    video ? row("Loop", toggle(settings.videoLoop, (videoLoop) => set({ videoLoop })), { help: "Repeat the file or folder." }) : null,
    row("Shuffle", toggle(settings[shuffle], (value) => set({ [shuffle]: value })), { help: "Randomise the order of files in the folder." }),
    row(
      "Transition",
      select(
        settings[effect],
        IMAGE_EFFECTS.map((value) => ({ value, label: EFFECT_LABELS[value] })),
        (value) => set({ [effect]: value }, { structural: true }),
      ),
      { help: EFFECT_HELP[settings[effect]] },
    ),
    row("Breathing", toggle(settings[breathing], (value) => set({ [breathing]: value })), {
      help: "The background slowly zooms in and out. Dim and Blur also vary in intensity.",
    }),
  );
};

const cloudGroup = (settings, set) => group(
  "Cloud Surfing",
  h("p", { class: "help" }, "Cloud Surfing by ", h("a", { href: "#", onClick: (event) => { event.preventDefault(); api.openExternal("https://github.com/Aureliengmz/cloud-surfing"); } }, "Aurélien · GitHub")),
  row("Time of day", select(settings.cloudTime, [
    { value: "sunrise", label: "Sunrise" }, { value: "noon", label: "Noon" },
    { value: "sunset", label: "Sunset" }, { value: "night", label: "Night" },
    { value: "cycle", label: "Cycle" }, { value: "sync", label: "Sync with local time" },
  ], (cloudTime) => set({ cloudTime }, { structural: true }))),
  settings.cloudTime === "cycle" ? row("Cycle duration", numberBox(settings.cloudCycleMinutes, 1, 1440, (cloudCycleMinutes) => set({ cloudCycleMinutes })), { help: "Minutes for a full day. Default: 180 minutes." }) : null,
  row("Cloud coverage", h("input", { type: "range", min: 0, max: 100, step: 1, value: settings.cloudCoverage, onChange: (event) => set({ cloudCoverage: Number(event.target.value) }) }), { help: `${settings.cloudCoverage}% · original default: 32%.` }),
  row("Vignette", toggle(settings.cloudVignette, (cloudVignette) => set({ cloudVignette })), { help: "Softly darkens the edges to help widgets stand out." }),
  row("Lock controls", toggle(settings.cloudControlsLocked, (cloudControlsLocked) => set({ cloudControlsLocked })), { help: "When unlocked, the mouse steers gently." }),
  row("Automatic performance", toggle(settings.cloudAutoPerformance, (cloudAutoPerformance) => set({ cloudAutoPerformance }, { structural: true })), { help: "Adjusts rendering resolution to aim for 30 FPS. Actual performance depends on your Mac and other apps." }),
  !settings.cloudAutoPerformance ? row("Resolution", h("input", { type: "range", min: 10, max: 100, step: 5, value: settings.cloudResolution, onChange: (event) => set({ cloudResolution: Number(event.target.value) }, { structural: true }) }), { help: `${settings.cloudResolution}% of the original pixel budget.` }) : null,
  !settings.cloudAutoPerformance ? row("Cloud quality", select(settings.cloudQuality, ["low", "medium", "high"].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })), (cloudQuality) => set({ cloudQuality }))) : null,
  !settings.cloudAutoPerformance ? row("Frame limit", select(String(settings.cloudFps), [15, 24, 30].map((value) => ({ value: String(value), label: `${value} FPS` })), (cloudFps) => set({ cloudFps: Number(cloudFps) }))) : null,
);

export const wallpaperPage = (ctx) => {
  const settings = ctx.config.wallpaper;
  const { mode } = settings;
  const set = (values, options) => updatePart(ctx, "wallpaper", values, options);
  const modes = [
    { value: "system", label: "System" },
    { value: "gradient", label: "Gradient" },
    { value: "images", label: "Images" },
    { value: "videos", label: "Videos" },
    { value: "cloud-surfing", label: "Cloud Surfing" },
  ];
  return page(
    "Wallpaper",
    "Choose what this display shows behind its widgets.",
    ctx.displays.displays.length > 1 ? group("", row("Link screens", toggle(ctx.config.general.linkScreens, (linkScreens) => updatePart(ctx, "general", { linkScreens }, { structural: true })), { help: "Use the selected screen's wallpaper on every screen." })) : null,
    group("", row("Wallpaper", segmented(mode, modes, (next) => set({ mode: next }, { structural: true }), "Wallpaper"))),
    mode === "gradient" ? gradientGroup(ctx, set) : null,
    mode === "images" ? mediaGroup(settings, set, "image") : null,
    mode === "videos" ? mediaGroup(settings, set, "video") : null,
    mode === "cloud-surfing" ? cloudGroup(settings, set) : null,
  );
};
