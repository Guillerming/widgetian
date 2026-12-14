// Main-process side of sensor-process.js: the same readings as mac-sensors.js, asked to a utility
// process so a native crash costs one reading instead of the whole app. The process starts with the
// first reading and again after it dies.

// A reading normally takes a few milliseconds; past this the process is stuck and is replaced.
export const READING_TIMEOUT_MS = 10 * 1000;

/**
 * @param {() => { postMessage(message: unknown): void, on(event: string, listener: Function): void, kill(): boolean }} start
 *   starts the sensor process (utilityProcess.fork in the app, a fake in tests)
 * @param {{ timeoutMs?: number, log?: (message: string) => void }} [options]
 */
export const createSensorClient = (start, { timeoutMs = READING_TIMEOUT_MS, log = console.error } = {}) => {
  let child = null;
  let nextId = 1;
  const pending = new Map();

  const settle = (id) => {
    const request = pending.get(id);
    if (!request) return null;
    pending.delete(id);
    clearTimeout(request.timer);
    return request;
  };

  const failAll = (message) => {
    for (const id of [...pending.keys()]) settle(id).reject(new Error(message));
  };

  const ensureChild = () => {
    if (child) return child;
    const started = start();
    started.on("message", ({ id, result, error }) => {
      const request = settle(id);
      if (!request) return;
      if (error) request.reject(new Error(error));
      else request.resolve(result);
    });
    started.on("exit", (code) => {
      if (child !== started) return;
      child = null;
      // Code 0 is the app quitting; anything else is a crash worth a line in the log.
      if (code !== 0) log(`sensors: the sensor process exited (code ${code}); it starts again with the next reading`);
      failAll("The sensor process stopped");
    });
    child = started;
    return started;
  };

  const ask = (kind, options = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const current = ensureChild();
      const timer = setTimeout(() => {
        if (!settle(id)) return;
        reject(new Error(`No ${kind} reading after ${timeoutMs} ms`));
        if (child !== current) return;
        child = null;
        failAll("The sensor process stopped answering");
        current.kill();
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      current.postMessage({ id, kind, ...options });
    });

  return {
    /** @param {RegExp} pattern @returns {Promise<{ name: string, celsius: number }[]>} */
    readTemperatures: (pattern) => ask("temperatures", { pattern: pattern.source }),
    /** @returns {Promise<{ name: string, path: string, total: number, free: number, readOnly: boolean, internal: boolean }[]>} */
    readVolumes: () => ask("volumes"),
  };
};

let client = null;

/** The app's shared client. Electron is imported lazily so the tests run in plain Node. */
export const sensorClient = async () => {
  if (client) return client;
  const electron = await import("electron");
  const utilityProcess = electron.utilityProcess ?? electron.default?.utilityProcess;
  const entry = decodeURIComponent(new URL("./sensor-process.js", import.meta.url).pathname);
  client = createSensorClient(() => {
    const child = utilityProcess.fork(entry, [], { serviceName: "Widgetian Sensors", stdio: "pipe" });
    // Its errors would otherwise be lost: the utility process has no console of its own.
    child.stderr?.on("data", (chunk) => process.stderr.write(`[sensors] ${chunk}`));
    child.stdout?.on("data", (chunk) => process.stdout.write(`[sensors] ${chunk}`));
    return child;
  });
  return client;
};
