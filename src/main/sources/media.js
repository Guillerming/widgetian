// Local media for the music widget and the image wallpaper. Files are exposed to pages only as
// media://track/<token> and media://image/<token>, never as paths (see protocols.js).
//
// Song tags are read once with music-metadata and cached in music-library.json by path + mtime,
// so rescanning a large folder only reads new or changed files.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import { parseFile } from "music-metadata";
import { registerMedia } from "../protocols.js";
import { expandHome } from "./ai-usage.js";

const AUDIO = new Set([".mp3", ".m4a", ".aac", ".flac", ".wav", ".ogg", ".opus"]);
const IMAGES = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif"]);
const VIDEOS = new Set([".mp4", ".m4v", ".mov", ".webm", ".ogv"]);
const WALLPAPER_TYPES = { image: IMAGES, video: VIDEOS };
const LOGOS = new Set([...IMAGES, ".svg"]);
const MAX_FILES = 20000;
const TAG_READS_IN_PARALLEL = 8;

const tokenOf = (file) => createHash("sha1").update(file).digest("hex").slice(0, 16);

/** Files under `folder` (recursive) whose extension is in `extensions`, sorted by path. */
export const listFiles = async (folder, extensions) => {
  const root = path.resolve(expandHome(folder));
  const entries = await fs.promises.readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && extensions.has(path.extname(entry.name).toLowerCase()) && !entry.name.startsWith("."))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, MAX_FILES);
};

const cacheFile = () => path.join(app.getPath("userData"), "music-library.json");

const readCache = () => {
  try {
    return new Map(JSON.parse(fs.readFileSync(cacheFile(), "utf8")).map((track) => [track.path, track]));
  } catch {
    return new Map();
  }
};

const titleFromName = (file) => path.basename(file, path.extname(file)).replace(/_+/g, " ");

const readTags = async (file, stat) => {
  try {
    const { common, format } = await parseFile(file, { skipCovers: true, duration: false });
    return {
      path: file,
      mtime: stat.mtimeMs,
      title: common.title || titleFromName(file),
      artist: common.artist || common.albumartist || "",
      album: common.album || "",
      duration: format.duration ?? 0,
    };
  } catch {
    return { path: file, mtime: stat.mtimeMs, title: titleFromName(file), artist: "", album: "", duration: 0 };
  }
};

/** Runs `task` over `items` with at most `limit` in flight. */
const mapLimited = async (items, limit, task) => {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

const scans = new Map();
let saveCache = Promise.resolve();
const saveTracks = (tracks) => {
  const write = saveCache.then(async () => {
    const cache = readCache();
    for (const track of tracks) cache.set(track.path, track);
    await fs.promises.writeFile(cacheFile(), JSON.stringify([...cache.values()]));
  });
  saveCache = write.catch(() => {});
  return write;
};

const scanLibrary = async (folder) => {
  const files = await listFiles(folder, AUDIO);
  const cache = readCache();
  const tracks = await mapLimited(files, TAG_READS_IN_PARALLEL, async (file) => {
    const stat = await fs.promises.stat(file);
    const cached = cache.get(file);
    return cached && cached.mtime === stat.mtimeMs ? cached : readTags(file, stat);
  });
  await saveTracks(tracks);
  return tracks;
};

/** @param {{ folder: string }} params → { tracks: [{ id, title, artist, album, duration }] } */
export const readMusicLibrary = async ({ folder }) => {
  if (!folder) return { tracks: [], error: "Choose a music folder in Settings." };
  if (!scans.has(folder)) scans.set(folder, scanLibrary(folder).finally(() => scans.delete(folder)));
  let tracks;
  try {
    tracks = await scans.get(folder);
  } catch (error) {
    return { tracks: [], error: error.code === "ENOENT" ? "The music folder does not exist." : "Can't read the music folder." };
  }
  return {
    tracks: tracks.map((track) => {
      const id = tokenOf(track.path);
      registerMedia("track", id, track.path);
      return { id, title: track.title, artist: track.artist, album: track.album, duration: track.duration };
    }),
  };
};

/** A logo may be a picture anywhere on this Mac. @param {{ file: string }} params → { url } */
export const readLogo = async ({ file }) => {
  const resolved = path.resolve(expandHome(file));
  if (!LOGOS.has(path.extname(resolved).toLowerCase())) throw new Error("Not an image");
  const id = tokenOf(resolved);
  registerMedia("logo", id, resolved);
  return { url: `media://logo/${id}` };
};

const wallpaperFiles = async (location, wallpaperKind) => {
  const extensions = Object.hasOwn(WALLPAPER_TYPES, wallpaperKind) ? WALLPAPER_TYPES[wallpaperKind] : null;
  if (!extensions) throw new Error("Unknown wallpaper type.");
  if (!location) return [];
  const file = path.resolve(expandHome(location));
  const stat = await fs.promises.stat(file);
  if (stat.isDirectory()) return listFiles(file, extensions);
  if (stat.isFile() && extensions.has(path.extname(file).toLowerCase())) return [file];
  throw new Error("Unsupported wallpaper file.");
};

export const countWallpaper = async ({ location, wallpaperKind }) => {
  try {
    return { count: (await wallpaperFiles(location, wallpaperKind)).length };
  } catch (error) {
    return { count: 0, error: error.code === "ENOENT" ? "This file or folder does not exist." : error.code ? "Can’t read this file or folder." : error.message };
  }
};

/** Registers every file first, so another display's scan never invalidates active video streams. */
export const readWallpaperMedia = async ({ location, wallpaperKind }) => {
  try {
    const files = await wallpaperFiles(location, wallpaperKind);
    return {
      media: files.map((file) => {
        const id = tokenOf(file);
        registerMedia(wallpaperKind, id, file);
        return `media://${wallpaperKind}/${id}`;
      }),
    };
  } catch {
    return { media: [], error: "Can’t read the wallpaper file or folder." };
  }
};
