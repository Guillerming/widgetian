// Local wallpaper playback. Images advance on a timer; videos advance when playback finishes.
import { h } from "../shared/dom.js";
import { mediaOrder } from "./playlist.js";
import { projectVideo } from "./video-projection.js";

const FADE_MS = 1800;
const LOAD_TIMEOUT_MS = 12000;
const kindOf = (mode) => mode === "images" ? "image" : "video";
const prefsOf = (settings) => {
  const kind = kindOf(settings.mode);
  return {
    kind,
    path: kind === "image" ? settings.imagesFolder : settings.videoPath,
    shuffle: settings[`${kind}Shuffle`],
    effect: settings[`${kind}Effect`],
    breathing: settings[`${kind}Breathing`],
    loop: kind === "image" || settings.videoLoop,
    muted: settings.videoMuted,
    paused: settings.videoPaused,
    projection: settings.videoProjection,
    rotate: settings.videoRotate,
    delay: settings.imageMinutes * 60 * 1000,
  };
};

export const createMediaWallpaper = (stage, api) => {
  let prefs;
  let files = [];
  let queue = [];
  let current;
  let pending;
  let timer;
  let generation = 0;
  let loading = false;
  const retiring = new Map();

  const setLook = (layer) => {
    layer.dataset.effect = prefs.effect;
    layer.dataset.breathe = String(prefs.breathing);
  };

  const setProjection = (media) => {
    if (!(media.element instanceof HTMLVideoElement)) return;
    if (prefs.projection === "360") {
      media.projection ??= projectVideo(media.element, media.motion);
      media.projection?.rotate(prefs.rotate);
    } else {
      media.projection?.dispose();
      media.projection = null;
    }
  };

  const release = ({ layer, element, projection }) => {
    projection?.dispose();
    if (element instanceof HTMLVideoElement) element.pause();
    element.removeAttribute("src");
    if (element instanceof HTMLVideoElement) element.load();
    layer.remove();
  };

  const stop = () => {
    generation += 1;
    clearTimeout(timer);
    pending?.cancel();
    if (current) release(current);
    for (const [media, timeout] of retiring) {
      clearTimeout(timeout);
      release(media);
    }
    retiring.clear();
    current = undefined;
    pending = undefined;
    loading = false;
    files = [];
    queue = [];
    prefs = undefined;
  };

  const schedule = () => {
    clearTimeout(timer);
    if (files.length > 1 && prefs.kind === "image") timer = setTimeout(advance, prefs.delay);
  };

  const present = (media) => {
    const old = current;
    current = media;
    setLook(media.layer);
    stage.append(media.layer);
    setProjection(media);
    stage.querySelector(".layer.empty")?.remove();
    if (old) {
      if (old.element instanceof HTMLVideoElement) old.element.pause();
      retiring.set(old, setTimeout(() => {
        release(old);
        retiring.delete(old);
      }, FADE_MS));
    }
    schedule();
  };

  const playVideo = (video, media, fail) => {
    video.muted = true;
    video.loop = prefs.loop && files.length === 1;
    video.addEventListener("ended", () => { if (current === media) advance(); });
    video.play().catch(fail);
  };

  function advance(attempts = files.length) {
    if (!prefs || pending || attempts <= 0) return;
    if (queue.length === 0 && prefs.loop) queue = mediaOrder(files, prefs.shuffle, current?.src);
    const src = queue.shift();
    if (!src) return;
    const run = generation;
    const video = prefs.kind === "video";
    const element = h(video ? "video" : "img", video ? { preload: "auto", playsInline: true, crossOrigin: "anonymous" } : { alt: "" });
    const motion = h("div", { class: "media-motion" }, element);
    const media = { element, motion, layer: h("div", { class: "layer media" }, motion), src, projection: null };
    const readyEvent = video ? "playing" : "load";
    const cleanup = () => {
      clearTimeout(timeout);
      element.removeEventListener(readyEvent, ready);
      element.removeEventListener("error", fail);
      pending = undefined;
    };
    const fail = () => {
      if (run !== generation || pending?.media !== media) return;
      cleanup();
      release(media);
      advance(attempts - 1);
      if (!current && !pending) stage.replaceChildren(h("div", { class: "layer empty" }));
      else if (current && !pending) schedule();
    };
    const ready = () => {
      if (run !== generation) return;
      cleanup();
      if (video) {
        element.muted = prefs.muted;
        element.addEventListener("error", () => {
          if (current === media && !pending) advance();
        }, { once: true });
      }
      present(media);
      if (video && prefs.paused) element.pause();
    };
    const timeout = setTimeout(fail, LOAD_TIMEOUT_MS);
    pending = { media, cancel: () => { cleanup(); release(media); } };
    element.addEventListener(readyEvent, ready, { once: true });
    element.addEventListener("error", fail, { once: true });
    element.src = src;
    if (video) {
      // Unmute when the new layer comes in, so two streams never play sound together.
      playVideo(element, media, fail);
    }
  }

  const start = async (next) => {
    stop();
    prefs = next;
    loading = true;
    stage.replaceChildren(h("div", { class: "layer empty" }));
    const run = generation;
    const result = await api.source(next.kind === "image" ? "images" : "videos", {}).catch(() => ({ media: [] }));
    if (run !== generation) return;
    loading = false;
    files = result.media;
    queue = mediaOrder(files, prefs.shuffle);
    advance();
  };

  const apply = (settings) => {
    const next = prefsOf(settings);
    const prior = prefs;
    if (prior?.kind !== next.kind || prior.path !== next.path) return start(next);
    prefs = next;
    if (loading) return;
    if (next.shuffle !== prior.shuffle) {
      const remaining = next.loop ? files.filter((src) => src !== current?.src && src !== pending?.media.src) : queue;
      queue = mediaOrder(remaining, next.shuffle);
    }
    if (current) {
      if (next.effect !== prior.effect || next.breathing !== prior.breathing) setLook(current.layer);
      if (current.element instanceof HTMLVideoElement) {
        if (next.projection !== prior.projection || next.rotate !== prior.rotate) setProjection(current);
        current.element.muted = next.muted;
        if (next.paused !== prior.paused) {
          if (next.paused) current.element.pause();
          else current.element.play().catch(() => {});
        }
        current.element.loop = next.loop && files.length === 1;
        if (next.loop && !prior.loop && current.element.ended) {
          if (current.element.loop) current.element.play().catch(() => {});
          else advance();
        }
      }
    }
    if (next.delay !== prior.delay) schedule();
  };

  return { apply, stop, next: () => advance() };
};
