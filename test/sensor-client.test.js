import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { describe, test } from "node:test";
import { createSensorClient } from "../src/main/sources/sensor-client.js";

/** A stand-in for the utility process: records requests and lets the test answer or exit. */
const fakeProcess = () => {
  const process = new EventEmitter();
  process.sent = [];
  process.killed = false;
  process.postMessage = (message) => process.sent.push(message);
  process.kill = () => {
    process.killed = true;
    return true;
  };
  process.answer = (result) => process.emit("message", { id: process.sent.at(-1).id, result });
  return process;
};

const starter = () => {
  const started = [];
  return { started, start: () => started.push(fakeProcess()) && started.at(-1) };
};

const quiet = { log: () => {} };

describe("sensor client", () => {
  test("asks the process for temperatures with the pattern's source", async () => {
    const { started, start } = starter();
    const client = createSensorClient(start, quiet);
    const reading = client.readTemperatures(/^PMU tdie\d+$/);
    assert.deepEqual(started[0].sent[0], { id: 1, kind: "temperatures", pattern: "^PMU tdie\\d+$" });
    started[0].answer([{ name: "PMU tdie1", celsius: 41.5 }]);
    assert.deepEqual(await reading, [{ name: "PMU tdie1", celsius: 41.5 }]);
  });

  test("starts the process once and reuses it", async () => {
    const { started, start } = starter();
    const client = createSensorClient(start, quiet);
    const first = client.readVolumes();
    started[0].answer([]);
    await first;
    const second = client.readVolumes();
    started[0].answer([]);
    await second;
    assert.equal(started.length, 1);
  });

  test("an error from the process rejects that reading only", async () => {
    const { started, start } = starter();
    const client = createSensorClient(start, quiet);
    const reading = client.readVolumes();
    started[0].emit("message", { id: 1, error: "no volumes" });
    await assert.rejects(reading, /no volumes/);
  });

  test("a crash rejects pending readings and the next reading starts a new process", async () => {
    const { started, start } = starter();
    const client = createSensorClient(start, quiet);
    const lost = client.readTemperatures(/x/);
    started[0].emit("exit", 5);
    await assert.rejects(lost, /stopped/);
    const next = client.readTemperatures(/x/);
    assert.equal(started.length, 2);
    started[1].answer([]);
    assert.deepEqual(await next, []);
  });

  test("a process that stops answering is killed and replaced", async () => {
    const { started, start } = starter();
    const client = createSensorClient(start, { ...quiet, timeoutMs: 5 });
    await assert.rejects(client.readVolumes(), /No volumes reading/);
    assert.equal(started[0].killed, true);
    const next = client.readVolumes();
    assert.equal(started.length, 2);
    started[1].answer([]);
    assert.deepEqual(await next, []);
  });

  test("a late exit of a replaced process does not touch the new one", async () => {
    const { started, start } = starter();
    const client = createSensorClient(start, { ...quiet, timeoutMs: 5 });
    await assert.rejects(client.readVolumes());
    const next = client.readVolumes();
    started[0].emit("exit", 15);
    started[1].answer([{ name: "Disk" }]);
    assert.deepEqual(await next, [{ name: "Disk" }]);
  });
});
