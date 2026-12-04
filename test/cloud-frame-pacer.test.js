import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const scope = {};
runInNewContext(readFileSync(new URL("../src/renderer/wallpaper/vendor/cloud-surfing/frame-pacer.js", import.meta.url), "utf8"), scope);

test("frame pacing reaches 30 FPS on both 60 Hz and 75 Hz displays", () => {
  for (const refresh of [60, 75, 120]) {
    const pacer = scope.createWidgetianFramePacer();
    let rendered = 0;
    for (let frame = 0; frame < refresh * 10; frame++) if (pacer.shouldRender(frame * 1000 / refresh, 30)) rendered++;
    assert.ok(Math.abs(rendered - 300) <= 1, `${refresh} Hz produced ${rendered} frames`);
  }
});

test("frame pacing resynchronizes after a pause or change of limit", () => {
  const pacer = scope.createWidgetianFramePacer();
  assert.equal(pacer.shouldRender(0, 30), true);
  assert.equal(pacer.shouldRender(10, 30), false);
  assert.equal(pacer.shouldRender(5000, 30), true);
  assert.equal(pacer.shouldRender(5001, 15), true);
  assert.equal(pacer.shouldRender(5002, 15), false);
});
