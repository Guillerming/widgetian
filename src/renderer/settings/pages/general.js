import { row, segmented, select, toggle } from "../fields.js";
import { group, page, updatePart } from "../kit.js";

const LOCALES = [
  "ar", "bg-BG", "ca-ES", "cs-CZ", "da-DK", "de-AT", "de-CH", "de-DE", "el-GR", "en-AU", "en-CA", "en-GB", "en-IE", "en-IN",
  "en-US", "es-419", "es-AR", "es-CL", "es-CO", "es-ES", "es-MX", "eu-ES", "fi-FI", "fr-BE", "fr-CA", "fr-CH", "fr-FR",
  "gl-ES", "he-IL", "hi-IN", "hr-HR", "hu-HU", "id-ID", "it-IT", "ja-JP", "ko-KR", "nb-NO", "nl-BE", "nl-NL", "pl-PL",
  "pt-BR", "pt-PT", "ro-RO", "ru-RU", "sk-SK", "sl-SI", "sv-SE", "th-TH", "tr-TR", "uk-UA", "vi-VN", "zh-CN", "zh-TW",
];

const languageName = (tag) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "language", languageDisplay: "standard" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
};

const sampleDate = (tag) => {
  try {
    return new Intl.DateTimeFormat(tag || undefined, { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  } catch {
    return "";
  }
};

const localeOptions = (current) => {
  const tags = current && !LOCALES.includes(current) ? [...LOCALES, current] : LOCALES;
  const named = tags.map((value) => ({ value, label: languageName(value) })).sort((a, b) => a.label.localeCompare(b.label));
  return [{ value: "", label: `This Mac's: ${languageName(navigator.language)}` }, ...named];
};

export const generalPage = (ctx) => {
  const settings = ctx.config.general;
  const set = (values, options) => updatePart(ctx, "general", values, options);
  const timeFormats = [
    { value: "24h", label: "24-hour" },
    { value: "12h", label: "12-hour" },
  ];
  const iconsHelp = [
    "While Widgetian is open. Your files stay in the Desktop folder; the Finder widget opens it.",
    ctx.config.wallpaper.mode === "system" ? "With the system's wallpaper, macOS shows them again when you click the desktop." : "",
  ].join(" ").trim();
  return page(
    "General",
    "Settings shared across all displays.",
    group(
      "",
      row("Open at login", toggle(settings.openAtLogin, (openAtLogin) => set({ openAtLogin })), {
        help: "Starts Widgetian when you log in to this Mac.",
      }),
      row("Time format", segmented(settings.timeFormat, timeFormats, (timeFormat) => set({ timeFormat }, { structural: true }), "Time format")),
      row("Language for dates", select(settings.locale, localeOptions(settings.locale), (locale) => set({ locale }, { structural: true })), {
        help: `Example: ${sampleDate(settings.locale)}`,
      }),
    ),
    group(
      "Desktop",
      row("Hide desktop icons", toggle(settings.hideDesktopIcons, (hideDesktopIcons) => set({ hideDesktopIcons }), { disabled: !ctx.info.canHideDesktopIcons }), {
        help: ctx.info.canHideDesktopIcons ? iconsHelp : "Needs macOS 14 or later.",
      }),
    ),
  );
};
