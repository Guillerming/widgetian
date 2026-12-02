// Merge just the edits made in one settings window into the latest saved profile.
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const merge = (current, before, after) => {
  if (same(before, after)) return current;
  if (!object(current) || !object(before) || !object(after)) return after;
  const result = { ...current };
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (same(before[key], after[key])) continue;
    if (Object.hasOwn(after, key)) {
      Object.defineProperty(result, key, {
        value: merge(Object.hasOwn(current, key) ? current[key] : undefined, before[key], after[key]),
        enumerable: true, configurable: true, writable: true,
      });
    } else {
      delete result[key];
    }
  }
  return result;
};

export const mergeSettings = (current, before, after) => {
  const { widgets: existing, ...profile } = current;
  const { widgets: previous, ...oldFields } = before;
  const { widgets: edited, ...newFields } = after;
  const oldWidgets = new Map(previous.map((widget) => [widget.id, widget]));
  const edits = new Map(edited.map((widget) => [widget.id, widget]));
  const widgets = existing
    .filter((widget) => !oldWidgets.has(widget.id) || edits.has(widget.id))
    .map((widget) => edits.has(widget.id) ? merge(widget, oldWidgets.get(widget.id), edits.get(widget.id)) : widget);
  const existingIds = new Set(existing.map((widget) => widget.id));
  widgets.push(...edited.filter((widget) => !oldWidgets.has(widget.id) && !existingIds.has(widget.id)));
  return { ...merge(profile, oldFields, newFields), widgets };
};
