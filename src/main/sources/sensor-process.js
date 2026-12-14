// Runs in an Electron utility process, not in the main process: mac-sensors.js calls macOS through
// koffi, and a bad native call aborts the whole process. Widgetian 0.5.0 and 0.5.1 quit that way
// (CFRelease called with NULL) whenever the display switched off; here only this process dies and
// sensor-client.js starts a new one for the next reading.
import { readTemperatures, readVolumes } from "./mac-sensors.js";

const READERS = {
  temperatures: ({ pattern }) => readTemperatures(new RegExp(pattern)),
  volumes: () => readVolumes(),
};

// One reading at a time: overlapping koffi calls gain nothing and are one more thing to go wrong.
let queue = Promise.resolve();

process.parentPort.on("message", ({ data }) => {
  const { id, kind, ...options } = data;
  queue = queue.then(async () => {
    try {
      const reader = READERS[kind];
      if (!reader) throw new Error(`Unknown sensor reading "${kind}"`);
      process.parentPort.postMessage({ id, result: await reader(options) });
    } catch (error) {
      process.parentPort.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  });
});
