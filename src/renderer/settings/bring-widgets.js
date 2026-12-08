// "Bring widgets from other setups": copies widgets (with their settings) that live on screens
// that are not connected now, or on the other connected screens, onto the screen being edited.
import { CATALOG } from "../../shared/catalog.js";
import { createWidget, insertWidget } from "../../shared/config.js";
import { h, icon } from "../shared/dom.js";
import { ICONS } from "../shared/ui.js";
import { ownName } from "./kit.js";

const api = window.widgetian;

const copyOf = (widget) => ({ ...createWidget(widget.type), settings: structuredClone(widget.settings) });

const sameWidget = (a, b) => a.type === b.type && JSON.stringify(a.settings) === JSON.stringify(b.settings);

/** Not if an identical copy is already here, or a single-instance type already on this screen. */
const canBring = (config, widget) =>
  Object.hasOwn(CATALOG, widget.type)
  && !config.widgets.some((entry) => sameWidget(entry, widget))
  && (CATALOG[widget.type].multiple || !config.widgets.some((entry) => entry.type === widget.type));

const bring = (ctx, widgets) =>
  ctx.update((config) => widgets.filter((widget) => canBring(config, widget)).reduce((next, widget) => {
    const column = Math.min(Math.max(1, widget.column), next.layout.columns);
    return insertWidget(next, copyOf(widget), column);
  }, config), { structural: true });

const sourceBox = (ctx, source) => {
  const known = source.widgets.filter((widget) => Object.hasOwn(CATALOG, widget.type));
  const missing = known.filter((widget) => canBring(ctx.config, widget));
  return h(
    "div",
    { class: "bring-source" },
    h("div", { class: "bring-head" },
      h("span", {}, h("strong", {}, source.screen), h("small", {}, source.setup)),
      h("button", { type: "button", class: "ghost small", disabled: missing.length === 0, onClick: () => bring(ctx, missing) },
        missing.length ? `Bring all (${missing.length})` : "All here")),
    h("div", { class: "palette" }, known.map((widget) => {
      const allowed = canBring(ctx.config, widget);
      const name = ownName(widget);
      return h("button", {
        type: "button",
        class: "palette-tile",
        disabled: !allowed,
        title: allowed ? "Copy it to this screen, with its settings" : "Already on this screen",
        onClick: () => bring(ctx, [widget]),
      }, icon(ICONS.plus, { size: 12, stroke: 2.2 }), CATALOG[widget.type].name, name ? h("small", {}, ` · ${name}`) : null);
    })),
  );
};

export const bringWidgets = (ctx) => {
  const box = h("div", { class: "bring-list" });
  const element = h(
    "section",
    { class: "group", "aria-label": "Bring widgets from other setups", hidden: true },
    h("h2", {}, "Bring widgets from other setups"),
    box,
    h("p", { class: "help" }, "Widgetian remembers the widgets of each combination of screens. Copy the ones you set up somewhere else to this screen; the original stays where it was."),
  );
  api.widgetSources().then((sources) => {
    if (!sources.length) return;
    box.append(...sources.map((source) => sourceBox(ctx, source)));
    element.hidden = false;
  }).catch(() => {});
  return element;
};
