// The wallpaper window (one per display, under the Finder's icons):
//   gradient → an animated mesh gradient (Paper Shaders) that cross-fades between themes;
//   images and videos → a local file or folder with a configurable transition.
import { gradientOf } from "../../shared/wallpaper-themes.js";
import { h } from "../shared/dom.js";
import { blendUniforms, easeInOutCubic, lerp } from "./blend.js";
import { createMediaWallpaper } from "./media.js";
import { meshUniforms } from "./mesh.js";
import { ShaderMount } from "./vendor/paper-shaders/shader-mount.js";
import { meshGradientFragmentShader } from "./vendor/paper-shaders/shaders/mesh-gradient.js";

const api = window.widgetian;
const TRANSITION_MS = 1600;
const MAX_PIXEL_COUNT = 1200 * 1200 * 2;
const stage = document.getElementById("stage");

const media = createMediaWallpaper(stage, api);
let wallpaper = null;
let onBattery = false;
let cloud = null;
let cloudTimer = null;
let vignette = null;
let tilt = null;
window.addEventListener("deviceorientation", (event) => {
  if (Number.isFinite(event.gamma)) tilt = Math.max(-1, Math.min(1, event.gamma / 30));
});
const stopCloud = () => {
  clearInterval(cloudTimer);
  cloudTimer = null;
  cloud?.remove();
  cloud = null;
  vignette = null;
};
const sendCloud = () => cloud?.contentWindow?.postMessage({ type: "widgetian-config", settings: wallpaper }, "app://widgetian");
const startCloud = () => {
  cloud = document.createElement("iframe");
  cloud.className = "layer cloud";
  cloud.title = "Cloud Surfing";
  cloud.src = "./vendor/cloud-surfing/index.html?fps=30&gi=0&speed=50&auto=0&q=low&maxmp=0.4";
  cloud.addEventListener("load", sendCloud);
  vignette = h("div", { class: "layer cloud-vignette", hidden: !wallpaper.cloudVignette });
  stage.replaceChildren(cloud, vignette);
  cloudTimer = setInterval(async () => {
    if (!cloud || wallpaper.cloudControlsLocked) return;
    try {
      const pointer = await api.wallpaper.pointer();
      cloud?.contentWindow?.postMessage({ type: "widgetian-steer", value: tilt ?? pointer }, "app://widgetian");
    } catch (error) { console.error("Cloud Surfing pointer", error); }
  }, 100);
};

// ---------- gradient ----------
let shader = null;
/** What is on screen right now (mid-transition values included). */
let shown = null;
let frame = 0;

const themeOf = (settings) => gradientOf(settings, settings.theme);

const speedFactor = (settings) => (settings.pauseOnBattery && onBattery ? 0 : settings.speed);

/** Uniforms and speed for the wallpaper settings. */
const shaderTarget = (settings) => {
  const { colors, motion } = themeOf(settings);
  return { uniforms: meshUniforms(colors, motion), speed: motion.speed * speedFactor(settings) };
};

const startGradient = (settings) => {
  const target = shaderTarget(settings);
  const element = h("div", { class: "layer shader" });
  stage.replaceChildren(element);
  shader = new ShaderMount(
    element,
    meshGradientFragmentShader,
    target.uniforms,
    { alpha: false, antialias: true, preserveDrawingBuffer: false },
    target.speed,
    0,
    1,
    MAX_PIXEL_COUNT,
  );
  shown = target;
};

const fadeGradient = (settings) => {
  const from = shown;
  const to = shaderTarget(settings);
  const instant = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  const step = (now) => {
    const progress = instant ? 1 : Math.min(1, (now - start) / TRANSITION_MS);
    const eased = easeInOutCubic(progress);
    shown = { uniforms: blendUniforms(from.uniforms, to.uniforms, eased), speed: lerp(from.speed, to.speed, eased) };
    shader?.setUniforms(shown.uniforms);
    shader?.setSpeed(shown.speed);
    if (progress < 1) frame = requestAnimationFrame(step);
  };
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(step);
};

const stopGradient = () => {
  cancelAnimationFrame(frame);
  shader?.dispose();
  shader = null;
  shown = null;
};

const apply = (next) => {
  const previous = wallpaper;
  wallpaper = next;
  if (next.mode === "cloud-surfing") {
    stopGradient();
    media.stop();
    if (!cloud) startCloud();
    else { vignette.hidden = !next.cloudVignette; sendCloud(); }
    return;
  }
  stopCloud();
  if (next.mode === "gradient") {
    if (shader) {
      const gradientOptions = ({ theme, customThemes, speed, pauseOnBattery }) => JSON.stringify([theme, customThemes, speed, pauseOnBattery]);
      if (gradientOptions(previous) !== gradientOptions(next)) fadeGradient(next);
      return;
    }
    media.stop();
    return startGradient(next);
  }
  stopGradient();
  if (next.mode === "images" || next.mode === "videos") return media.apply(next);
  media.stop();
  return stage.replaceChildren();
};

const start = async () => {
  const [config, info] = await Promise.all([api.config.get(), api.appInfo()]);
  onBattery = info.onBattery;
  api.config.onChange((next) => apply(next.wallpaper));
  api.wallpaper.onCommand((command) => { if (command === "next" && ["images", "videos"].includes(wallpaper?.mode)) media.next(); });
  await apply(config.wallpaper);
  api.wallpaper.onBattery((value) => {
    onBattery = value;
    if (wallpaper?.mode === "gradient" && shader) fadeGradient(wallpaper);
  });
};

start().catch((error) => console.error("Wallpaper failed", error));
