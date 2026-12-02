import { normalizeConfig } from "../../../shared/config.js";
import { h } from "../../shared/dom.js";
import { row } from "../fields.js";
import { group, page } from "../kit.js";

const api = window.widgetian;

export const advancedPage = (ctx) => {
  const editor = h("textarea", { class: "json-editor", spellcheck: false, rows: 22, "aria-label": "config.json" }, JSON.stringify(ctx.config, null, 2));
  const message = h("p", { class: "help", role: "status" });
  const applyJson = () => {
    try {
      const raw = JSON.parse(editor.value);
      if (raw?.displays) throw new Error("Open config.json in an editor to change multiple displays.");
      const next = normalizeConfig({ general: raw?.general, displays: [{ ...raw, id: 0 }] });
      const { layout, wallpaper, widgets } = next.displays[0];
      ctx.update(() => ({ general: next.general, layout, wallpaper, widgets }));
      message.textContent = "Applied.";
    } catch (error) {
      message.textContent = `Not valid JSON: ${error.message}`;
    }
  };
  return page(
    "Advanced",
    "Edit this display and shared settings here. Open config.json to edit all displays in one file.",
    group("", row("config.json", h("button", { type: "button", class: "ghost", onClick: () => api.openConfigFile() }, "Open in editor"), { help: ctx.info.configFile })),
    h(
      "section",
      { class: "group" },
      h("h2", {}, "Edit as JSON"),
      editor,
      h(
        "div",
        { class: "page-actions" },
        message,
        h("button", { type: "button", class: "ghost", onClick: () => ctx.go("advanced") }, "Revert"),
        h("button", { type: "button", class: "primary", onClick: applyJson }, "Apply"),
      ),
    ),
    h("p", { class: "about" }, `Widgetian ${ctx.info.version}`),
  );
};
