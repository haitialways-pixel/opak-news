#!/usr/bin/env node
// Builds per-story share cards (dist/og/<id>.png) and per-story HTML (dist/story/<id>.html) with OG tags.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { execFileSync as execFileSyncRaw } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://opaknews.com";
// CACHE-BEGIN
// OG share-image cache: rendered PNGs are kept in og-cache/ (outside dist/, which vite build wipes)
// under a SHA-256 key built from the ImageMagick command, the content of every input file it reads,
// and the rendering environment (this script's rendering code, the logo, fonts, fontconfig and
// ImageMagick version). Any change to a headline, brief, palette, template, logo or font changes the
// key, so a stale image is never reused. Text measurements (convert ... info:) are cached the same way.
import crypto from "node:crypto";
const ogCacheDir = path.join(root, "og-cache");
fs.mkdirSync(ogCacheDir, { recursive: true });
const sha256 = (d) => crypto.createHash("sha256").update(d).digest("hex");
const fileSha = (f) => { try { return sha256(fs.readFileSync(f)); } catch { return "missing"; } };
const isPng = (f) => { try { const b = fs.readFileSync(f); return b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && b.subarray(-8, -4).toString("latin1") === "IEND"; } catch { return false; } };
// Only the fonts used by the cards affect their cache keys. Installing unrelated fonts
// or changing file timestamps must not redraw every image.
const fontRun = (cmd, args) => { try { return execFileSyncRaw(cmd, args, { maxBuffer: 4 * 1024 * 1024 }).toString(); } catch { return ""; } };
const fontHashes = new Map();
const fontHash = (f) => { if (!fontHashes.has(f)) fontHashes.set(f, f ? fileSha(f) : "missing"); return fontHashes.get(f); };
const resolvedFonts = new Map();
function resolveFont(pattern) {
  if (resolvedFonts.has(pattern)) return resolvedFonts.get(pattern);
  const fields = ["file", "index", "family", "style", "weight", "slant", "width", "size", "pixelsize", "antialias", "hinting", "hintstyle", "autohint", "rgba", "lcdfilter", "embolden", "dpi", "scale", "fontvariations", "matrix"];
  const settings = fontRun("fc-match", ["-f", fields.map((k) => "%{" + k + "}").join("|"), "--", pattern]);
  const [file = "", index = "0"] = settings.split("|");
  const value = { file, index, fingerprint: sha256([settings, fontHash(file)].join("\0")) };
  resolvedFonts.set(pattern, value);
  return value;
}
const fontPatterns = new Map([
  ["Gelasio", "Gelasio"],
  ["Gelasio Bold", "Gelasio:weight=bold"],
  ["DejaVu Sans", "DejaVu Sans"],
  ["DejaVu Sans Bold", "DejaVu Sans:weight=bold"],
  ["DejaVu Sans Oblique", "DejaVu Sans:slant=italic"],
  ["Noto Color Emoji", "Noto Color Emoji"],
  ["sans-serif", "sans-serif"],
]);
const normalizeFont = (name) => name.replace(/\s+\d+(?:\.\d+)?$/, "").trim();
function fontPattern(name) {
  if (!fontPatterns.has(name)) fontPatterns.set(name, name.replace(/[:\\,-]/g, (c) => "\\" + c));
  return fontPatterns.get(name);
}
const coverages = new Map();
const fallbackCache = new Map();
function fallbackFor(name, ch) {
  const id = name + "\0" + ch;
  if (fallbackCache.has(id)) return fallbackCache.get(id);
  let result = "";
  if (!/[\s\p{Cc}]/u.test(ch)) {
    const pattern = fontPattern(name);
    const f = resolveFont(pattern);
    const fid = f.file + "|" + f.index;
    if (!coverages.has(fid)) {
      const raw = f.file ? fontRun("fc-query", ["-i", String((Number(f.index) || 0) & 0xffff), "-f", "%{charset}", f.file]).trim() : "";
      coverages.set(fid, raw ? raw.split(/\s+/).map((part) => { const [a, b = a] = part.split("-"); return [parseInt(a, 16), parseInt(b, 16)]; }) : []);
    }
    const ranges = coverages.get(fid), cp = ch.codePointAt(0);
    let lo = 0, hi = ranges.length - 1, covered = false;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cp < ranges[mid][0]) hi = mid - 1;
      else if (cp > ranges[mid][1]) lo = mid + 1;
      else { covered = true; break; }
    }
    if (!covered) result = name + ":" + cp.toString(16) + ":" + resolveFont(pattern + ":charset=" + cp.toString(16)).fingerprint;
  }
  fallbackCache.set(id, result);
  return result;
}
function fallbackFonts(cmd, args) {
  const result = new Set();
  const scan = (name, text) => { for (const ch of text) { const f = fallbackFor(name, ch); if (f) result.add(f); } };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (cmd === "montage" && a === "-label" && typeof args[i + 1] === "string") {
      scan("sans-serif", args[i + 1]);
      scan("DejaVu Sans", args[i + 1]);
    }
    if (typeof a !== "string" || !a.startsWith("pango:")) continue;
    const stack = ["sans-serif"];
    for (const token of a.slice(6).match(/<[^>]*>|[^<]+/g) || []) {
      if (token.startsWith("<")) {
        if (token.startsWith("</")) { if (stack.length > 1) stack.pop(); }
        else { const font = token.match(/\bfont="([^"]+)"/); stack.push(font ? normalizeFont(font[1]) : stack[stack.length - 1]); }
      } else {
        scan(stack[stack.length - 1], token.replace(/&(amp|lt|gt|quot);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[e]));
      }
    }
  }
  return [...result].sort();
}
const renderingSource = fs.readFileSync(fileURLToPath(import.meta.url), "utf8").replace(/\/\/ CACHE-BEGIN[\s\S]*?\/\/ CACHE-END\n/, "")
  .replace('import { execFileSync as execFileSyncRaw } from "node:child_process";', 'import { execFileSync } from "node:child_process";');
const renderEnv = (() => {
  // Exclude HTML-only page generation from the image template fingerprint.
  let template = renderingSource;
  const htmlStart = template.indexOf('  for (const L of CREOLE_HIDDEN ? ["fr"] : ["fr", "ht"]) {');
  const contact = template.indexOf("// Contact sheet: one labeled portrait card per section");
  if (htmlStart >= 0 && contact > htmlStart) template = template.slice(0, htmlStart) + template.slice(contact);
  const shells = template.indexOf("// Static shells for the home, archives, and section pages");
  if (shells >= 0) template = template.slice(0, shells);
  for (const m of template.matchAll(/font="([^"]+)"/g)) {
    if (!m[1].includes("$")) fontPattern(normalizeFont(m[1]));
  }
  const parts = ["og-cache-v2", sha256(template), fileSha(path.join(root, "scripts/og-logo-lg.png")), fontRun("convert", ["-version"])];
  for (const [name, pattern] of fontPatterns) parts.push(name, resolveFont(pattern).fingerprint);
  return sha256(parts.join("\0"));
})();
// Reuse entries from the previous cache format when that exact rendering environment still exists.
let legacyRenderEnv;
const migrationDone = path.join(ogCacheDir, "migrated-v2");
const migrationComplete = fs.existsSync(migrationDone);
function getLegacyRenderEnv() {
  if (migrationComplete) return "migration-complete";
if (legacyRenderEnv) return legacyRenderEnv;
legacyRenderEnv = (() => {
  const parts = ["og-cache-v1"];
  // Hash the rendering code only, ignoring this cache block, so cache-only edits keep the cache valid.
  const src = fs.readFileSync(fileURLToPath(import.meta.url), "utf8").replace(/\/\/ CACHE-BEGIN[\s\S]*?\/\/ CACHE-END\n/, "")
    .replace('import { execFileSync as execFileSyncRaw } from "node:child_process";', 'import { execFileSync } from "node:child_process";');
  parts.push(sha256(src), fileSha(path.join(root, "scripts/og-logo-lg.png")));
  const tryRun = (cmd, args) => { try { return execFileSyncRaw(cmd, args).toString(); } catch { return "unavailable"; } };
  parts.push(tryRun("convert", ["-version"]));
  for (const font of ["Gelasio", "Gelasio Bold", "DejaVu Sans", "DejaVu Sans Bold", "DejaVu Sans Oblique", "Noto Color Emoji"]) {
    const m = tryRun("fc-match", ["-f", "%{file}", font]).trim();
    parts.push(font, m, m ? fileSha(m) : "missing");
  }
  for (const d of ["/etc/fonts", "/usr/share/fonts", "/usr/local/share/fonts", path.join(process.env.HOME || "", ".fonts"), path.join(process.env.HOME || "", ".config/fontconfig")]) {
    const walk = (dir) => { let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of ents.sort((a, b) => a.name.localeCompare(b.name))) { const f = path.join(dir, e.name);
        if (e.isDirectory()) walk(f); else { let st; try { st = fs.statSync(f); } catch { continue; } parts.push(f, String(st.size), String(st.mtimeMs)); } } };
    walk(d);
  }
  return sha256(parts.join("\0"));
})();
return legacyRenderEnv;
}
const legacyProducedKey = new Map();
function migrateCache(from, to) { try { fs.rmSync(to, { force: true }); fs.linkSync(from, to); } catch { fs.copyFileSync(from, to); } }
// One-time seed: PNGs left in dist/og by an earlier build (saved to og-cache/seed before vite wiped dist)
// may be reused, but only when the story data, topics, config, logo and rendering code are exactly the
// ones recorded when the seed was saved, and only for the final file of each image (never the
// intermediate landscape base, which is later overwritten by the teaser pass).
const seedDir = path.join(ogCacheDir, "seed");
const seedOk = (() => {
  try {
    const man = JSON.parse(fs.readFileSync(path.join(seedDir, "manifest.json"), "utf8"));
    if (man.renderEnv !== renderEnv && man.renderEnv !== getLegacyRenderEnv()) return false;
    for (const [f, h] of Object.entries(man.inputs)) if (fileSha(path.join(root, f)) !== h) return false;
    return true;
  } catch { return false; }
})();
const producedKey = new Map(); // absolute output path -> cache key of the image written there
const ogStats = { hit: 0, seeded: 0, rendered: 0, measureHit: 0, measureMiss: 0 };
const seedFile = (name) => { const f = path.join(seedDir, name); return seedOk && isPng(f) ? f : null; };
function execFileSync(cmd, args, opts) {
  if (cmd !== "convert" && cmd !== "montage") return execFileSyncRaw(cmd, args, opts);
  if (args.includes("info:")) {
    const key = sha256(["measure", renderEnv, cmd, JSON.stringify(args), JSON.stringify(fallbackFonts(cmd, args))].join("\0"));
    const f = path.join(ogCacheDir, "m-" + key);
    if (fs.existsSync(f)) { ogStats.measureHit++; return fs.readFileSync(f); }
    const legacyFile = migrationComplete ? "" : path.join(ogCacheDir, "m-" + sha256(["measure", getLegacyRenderEnv(), cmd, JSON.stringify(args)].join("\0")));
    if (fs.existsSync(legacyFile)) { migrateCache(legacyFile, f); ogStats.measureHit++; return fs.readFileSync(f); }
    const out = execFileSyncRaw(cmd, args, opts);
    fs.writeFileSync(f, out); ogStats.measureMiss++;
    return out;
  }
  const outPath = path.resolve(String(args[args.length - 1]));
  const base = path.basename(outPath);
  const intermediate = cmd === "convert" && args.includes("mpr:base");
  // Input files: the logo, and images read back (previous pass output, montage tiles). Use the cache key
  // of an image produced earlier in this run, since PNG bytes can carry a timestamp.
  const inputs = [];
  const legacyInputs = [];
  args.slice(0, -1).forEach((a, i) => {
    if (typeof a !== "string" || a.startsWith("-") || a.startsWith("pango:") || a.startsWith("mpr:") || a.startsWith("xc:") || a.startsWith("gradient:")) return;
    const abs = path.resolve(a);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return;
    const value = producedKey.get(abs) ?? fileSha(abs);
    inputs.push(i, value);
    legacyInputs.push(i, producedKey.has(abs) ? (legacyProducedKey.get(abs) ?? ((v) => () => v)(producedKey.get(abs))) : value);
  });
  // The contact sheet uses a different temporary directory on every build; its tile contents are hashed above.
  const keyArgs = args.slice(0, -1).map((a) => cmd === "montage" && typeof a === "string" && /^\/tmp\/ogpal-[^/]+\/[^/]+\.png$/.test(a) ? "ogpal:" + path.basename(a) : a);
  const key = sha256(["render", renderEnv, cmd, JSON.stringify(keyArgs), JSON.stringify(inputs), JSON.stringify(fallbackFonts(cmd, args))].join("\0"));
  const cached = path.join(ogCacheDir, key + ".png");
  let legacyKey;
  const getLegacyKey = () => legacyKey ?? (legacyKey = sha256(["render", getLegacyRenderEnv(), cmd, JSON.stringify(args.slice(0, -1)), JSON.stringify(legacyInputs.map((v) => typeof v === "function" ? v() : v))].join("\0")));
  const inDistOg = path.dirname(outPath) === path.join(root, "dist", "og");
  if (!migrationComplete && !isPng(cached)) {
    const legacyFile = path.join(ogCacheDir, getLegacyKey() + ".png");
    if (isPng(legacyFile)) migrateCache(legacyFile, cached);
  }
  if (!migrationComplete) legacyProducedKey.set(outPath, getLegacyKey);
  if (isPng(cached)) { fs.copyFileSync(cached, outPath); producedKey.set(outPath, key); ogStats.hit++; return Buffer.alloc(0); }
  if (seedOk && inDistOg && !intermediate) {
    const sf = seedFile(base);
    if (sf) { fs.copyFileSync(sf, outPath); fs.copyFileSync(sf, cached); producedKey.set(outPath, key); ogStats.seeded++; return Buffer.alloc(0); }
  }
  if (seedOk && inDistOg && intermediate && seedFile(base)) {
    // Final landscape image is in the seed; the teaser pass below will copy it, so skip the base render.
    producedKey.set(outPath, "seed-base:" + base); legacyProducedKey.delete(outPath); ogStats.seeded++; return Buffer.alloc(0);
  }
  if (seedOk && cmd === "convert" && path.basename(path.dirname(outPath)).startsWith("ogpal-") && seedFile("_palette.png")) {
    // Palette contact sheet comes from the seed, so its tiles are not needed.
    producedKey.set(outPath, "seed-tile:" + base); legacyProducedKey.delete(outPath); ogStats.seeded++; return Buffer.alloc(0);
  }
  const res = execFileSyncRaw(cmd, args, opts);
  if (isPng(outPath)) { fs.copyFileSync(outPath, cached); producedKey.set(outPath, key); }
  ogStats.rendered++;
  return res;
}
let buildCompleted = false;
process.on("beforeExit", () => { buildCompleted = true; });
process.on("exit", (code) => {
  if (code === 0 && buildCompleted && !migrationComplete) fs.writeFileSync(migrationDone, "OG cache v2\n");
  console.log("OG cache: " + ogStats.hit + " reused, " + ogStats.seeded + " seeded, " + ogStats.rendered + " rendered; measurements " + ogStats.measureHit + " cached, " + ogStats.measureMiss + " computed" + (seedOk ? " (seed active)" : "")); });
// CACHE-END
const load = async (f, n) => { const o = await build({ entryPoints: [path.join(root, f)], bundle: true, write: false, format: "esm", platform: "node" });
  return (await import("data:text/javascript;base64," + Buffer.from(o.outputFiles[0].text).toString("base64")))[n]; };
// Mirrors CREOLE_HIDDEN in src/config.ts: while true, no Creole pages are generated and
// every /ht/... path gets a static page that redirects to its French equivalent.
const CREOLE_HIDDEN = /export const CREOLE_HIDDEN\s*=\s*true/.test(fs.readFileSync(path.join(root, "src/config.ts"), "utf8"));
const stories = (await load("src/data/stories.ts", "STORIES")).filter((s) => !s.isSample);
const topics = await load("src/data/topics.ts", "TOPICS");
const dist = path.join(root, "dist");
fs.mkdirSync(path.join(dist, "og"), { recursive: true }); fs.mkdirSync(path.join(dist, "story"), { recursive: true });
const tpl = fs.readFileSync(path.join(dist, "index.html"), "utf8");
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/%/g, "%%");
const escH = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Per-section card palette. bg = solid color or [top, bottom] gradient; light palettes use dark text.
const DARKTXT = { head: "#111111", teaser: "#222222", url: "#222222", more: "#111111" };
const LIGHTTXT = { head: "#ffffff", teaser: "#d6deea", url: "#8fa3bd", more: "#ffffff" };
const PALETTE = {
  politics:       { bg: "#0b1f33", label: "#8fb3ff", rule: "#22384f", ...LIGHTTXT },
  governance:     { bg: "#0d3b3f", label: "#7fe0d6", rule: "#245256", ...LIGHTTXT },
  justice:        { bg: "#2a1446", label: "#c9a8ff", rule: "#41295f", ...LIGHTTXT },
  opinion:        { bg: "#1c1917", label: "#e7d5b5", rule: "#3f3a36", ...LIGHTTXT },
  development:    { bg: "#4b5320", label: "#e3eb9a", rule: "#636b36", ...LIGHTTXT },
  tech:           { bg: "#4fb3f2", label: "#08304f", rule: "#2f8fcc", ...DARKTXT },
  commerce:       { bg: "#f5c400", label: "#4a3800", rule: "#c99f00", ...DARKTXT },
  economy:        { bg: "#f5c400", label: "#4a3800", rule: "#c99f00", ...DARKTXT },
  security:       { bg: "#b3001b", label: "#ffc2c2", rule: "#c2404f", ...LIGHTTXT, url: "#ffb3b3", teaser: "#ffe5e5" },
  society:        { bg: "#8ed16f", label: "#174d0a", rule: "#6aae4c", ...DARKTXT },
  "moise-trials": { bg: "#4a0f1c", label: "#ffa3b4", rule: "#642634", ...LIGHTTXT },
  sports:         { bg: "#e85d04", label: "#fff1c2", rule: "#ff8a3d", ...LIGHTTXT, teaser: "#fff4ea", url: "#ffe0c7" },
  gossip:         { bg: ["#c2007a", "#ff6a00"], label: "#fff3a0", rule: "#ffd1e6", ...LIGHTTXT, teaser: "#ffffff", url: "#fff0d6" },
};
const bgArgs = (P, size) => Array.isArray(P.bg) ? ["-size", size, `gradient:${P.bg[0]}-${P.bg[1]}`] : ["-size", size, `xc:${P.bg}`];
const DEFAULT_PAL = PALETTE.politics; // Need to Know / breaking fallback: original navy
const logo = path.join(root, "scripts/og-logo-lg.png");
const mh = (m, w) => +execFileSync("convert", ["-background", "none", "-size", `${w}x`, `pango:${m}`, "-format", "%h", "info:"]).toString();
// Portrait 1080x1350 (4:5) card for phone feeds
function portrait(P, sec, h, b, out) { const W = 960; let ph = 64; while (ph > 38 && mh(`<span font="Gelasio Bold ${ph}">${esc(h)}</span>`, W) > 400) ph -= 3;
    const phh = mh(`<span font="Gelasio Bold ${ph}">${esc(h)}</span>`, W);
    const ty = 390 + phh + 45, troom = 1175 - ty;
    let ts = 41; while (ts > 31 && mh(`<span font="DejaVu Sans ${ts}">${esc(b)}</span>`, W) > troom) ts -= 2;
    let pt = b; while (pt.length > 20 && mh(`<span font="DejaVu Sans ${ts}">${esc(pt)}</span>`, W) > troom) pt = pt.slice(0, -12).replace(/\s+\S*$/, "").replace(/[\s,;:.…]+$/, "") + "…";
    execFileSync("convert", [...bgArgs(P, "1080x1350"),
      "(", "-size", "1080x14", "xc:#00209f", ")", "-geometry", "+0+0", "-composite",
      "(", "-size", "1080x14", "xc:#d21034", ")", "-geometry", "+0+14", "-composite",
      "(", "-background", "none", "-size", `${W}x`, `pango:<span font="DejaVu Sans Bold 24" foreground="${P.label}" letter_spacing="2500">${esc(sec.toUpperCase())}</span>`, ")", "-geometry", "+60+300", "-composite",
      "(", logo, "-resize", "x140", ")", "-geometry", "+60+64", "-composite",
      "(", "-background", "none", `pango:<span font="Gelasio Bold 60" foreground="${P.head}">Opak News</span>`, ")", "-geometry", "+272+92", "-composite",
      "(", "-size", "960x2", `xc:${P.rule}`, ")", "-geometry", "+60+246", "-composite",
      "(", "-size", "90x5", "xc:#d21034", ")", "-geometry", "+60+355", "-composite",
      "(", "-background", "none", "-size", `${W}x`, `pango:<span font="Gelasio Bold ${ph}" foreground="${P.head}">${esc(h)}</span>`, ")", "-geometry", "+60+390", "-composite",
      "(", "-background", "none", "-size", `${W}x`, `pango:<span font="DejaVu Sans ${ts}" foreground="${P.teaser}">${esc(pt)}</span>`, ")", "-geometry", `+60+${ty}`, "-composite",
      "(", "-background", "none", `pango:<span font="DejaVu Sans Bold 21" foreground="${P.more}">Lire la suite <span font="Noto Color Emoji">👇🏼</span></span>`, ")", "-geometry", "+790+1188", "-composite",
      "(", "-size", "960x2", `xc:${P.rule}`, ")", "-geometry", "+60+1225", "-composite",
      "(", "-background", "none", "-size", "800x", `pango:<span font="DejaVu Sans 24" foreground="${P.url}">opaknews.com</span>`, ")", "-geometry", "+60+1262", "-composite",
      out]);
}
// Verbatim quote split across N portrait cards (same font size on each, k/N marker, "Lire la suite" on last only)
function quoteCards(P, sec, h, q, id) { const W = 960, QF = "DejaVu Sans Oblique 36";
  const qm = (t) => `<span font="${QF}">${esc(t)}</span>`;
  const hh = mh(`<span font="Gelasio Bold 52">${esc(h)}</span>`, W);
  const room1 = 1170 - (390 + hh + 40), roomN = 1170 - 390;
  const words = q.text.replace(/\n\n+/g, " \n\n ").split(" ").filter(Boolean); const pages = []; let cur = [];
  const txt = (a) => a.join(" ").replace(/ ?\n\n ?/g, "\n\n").trim();
  for (const w of words) { const room = pages.length ? roomN : room1; const t = [...cur, w];
    if (cur.length && mh(qm("« " + txt(t) + " »"), W) > room) { pages.push(txt(cur)); cur = w === "\n\n" ? [] : [w]; } else cur = t; }
  if (cur.length) pages.push(txt(cur)); const N = pages.length, outs = [];
  pages.forEach((pg, i) => { const out = path.join(dist, "og", `${id}-quote-${i + 1}.png`); const qy = i === 0 ? 390 + hh + 40 : 390;
    const shown = (i === 0 ? "« " : "… ") + pg + (i === N - 1 ? " »\n— " + q.author : " …");
    execFileSync("convert", [...bgArgs(P, "1080x1350"),
      "(", "-size", "1080x14", "xc:#00209f", ")", "-geometry", "+0+0", "-composite",
      "(", "-size", "1080x14", "xc:#d21034", ")", "-geometry", "+0+14", "-composite",
      "(", "-background", "none", "-size", `${W}x`, `pango:<span font="DejaVu Sans Bold 24" foreground="${P.label}" letter_spacing="2500">${esc(sec.toUpperCase())}</span>`, ")", "-geometry", "+60+300", "-composite",
      "(", "-background", "none", `pango:<span font="DejaVu Sans Bold 28" foreground="${P.label}">${i + 1}/${N}</span>`, ")", "-geometry", "+960+296", "-composite",
      "(", logo, "-resize", "x140", ")", "-geometry", "+60+64", "-composite",
      "(", "-background", "none", `pango:<span font="Gelasio Bold 60" foreground="${P.head}">Opak News</span>`, ")", "-geometry", "+272+92", "-composite",
      "(", "-size", "960x2", `xc:${P.rule}`, ")", "-geometry", "+60+246", "-composite",
      "(", "-size", "90x5", "xc:#d21034", ")", "-geometry", "+60+355", "-composite",
      ...(i === 0 ? ["(", "-background", "none", "-size", `${W}x`, `pango:<span font="Gelasio Bold 52" foreground="${P.head}">${esc(h)}</span>`, ")", "-geometry", "+60+390", "-composite"] : []),
      "(", "-background", "none", "-size", `${W}x`, `pango:<span font="${QF}" foreground="${P.teaser}">${esc(shown)}</span>`, ")", "-geometry", `+60+${qy}`, "-composite",
      ...(i === N - 1 ? ["(", "-background", "none", `pango:<span font="DejaVu Sans Bold 21" foreground="${P.more}">Lire la suite <span font="Noto Color Emoji">👇🏼</span></span>`, ")", "-geometry", "+790+1188", "-composite"] : []),
      "(", "-size", "960x2", `xc:${P.rule}`, ")", "-geometry", "+60+1225", "-composite",
      "(", "-background", "none", "-size", "800x", `pango:<span font="DejaVu Sans 24" foreground="${P.url}">opaknews.com</span>`, ")", "-geometry", "+60+1262", "-composite",
      out]); outs.push(out); });
  return outs; }
for (const s of stories) {
  const secBase = topics.find((t) => t.id === s.topic)?.label.fr ?? "";
  const sec = s.isOpinion ? (secBase ? `Opinion  ·  ${secBase}` : "Opinion") : secBase;
  const P = PALETTE[s.topic] ?? DEFAULT_PAL;
  const h = s.headline.fr, b = s.brief.fr;
  const mh = (m, w) => +execFileSync("convert", ["-background", "none", "-size", `${w}x`, `pango:${m}`, "-format", "%h", "info:"]).toString();
  let hs = 54; while (hs > 36 && mh(`<span font="Gelasio Bold ${hs}">${esc(h)}</span>`, 1080) > 190) hs -= 4;
  const room = 560 - (250 + mh(`<span font="Gelasio Bold ${hs}">${esc(h)}</span>`, 1080));
  let bt = b; while (bt.length > 20 && mh(`<span font="DejaVu Sans 23">${esc(bt)}</span>`, 940) > room) bt = bt.slice(0, -12).replace(/\s+\S*$/, "").replace(/[\s,;:.…]+$/, "") + "…";
  const png = path.join(dist, "og", `${s.id}.png`);
  execFileSync("convert", [...bgArgs(P, "1200x630"),
    "(", "-size", "1200x10", "xc:#00209f", ")", "-geometry", "+0+0", "-composite",
    "(", "-size", "1200x10", "xc:#d21034", ")", "-geometry", "+0+10", "-composite",
    "(", "-background", "none", "-size", "980x", `pango:<span font="DejaVu Sans Bold 19" foreground="${P.label}" letter_spacing="2000">${esc(sec.toUpperCase())}</span>`, ")", "-geometry", "+60+172", "-composite",
    "(", logo, "-resize", "x110", ")", "-geometry", "+60+38", "-composite",
    "(", "-background", "none", `pango:<span font="Gelasio Bold 44" foreground="${P.head}">Opak News</span>`, ")", "-geometry", "+228+66", "-composite",
    "(", "-background", "none", "-size", "1080x", `pango:<span font="Gelasio Bold ${hs}" foreground="${P.head}">${esc(h)}</span>`, ")", "-geometry", "+60+215", "-composite",
    "-write", "mpr:base", "+delete", "mpr:base", png]);
  // measure headline height to place teaser
  const hh = +execFileSync("convert", ["-background", "none", "-size", "1080x", `pango:<span font="Gelasio Bold ${hs}">${esc(h)}</span>`, "-format", "%h", "info:"]).toString();
  execFileSync("convert", [png,
    "(", "-background", "none", "-size", "940x", `pango:<span font="DejaVu Sans 23" foreground="${P.teaser}">${esc(bt)}</span>`, ")", "-geometry", `+60+${245 + hh}`, "-composite",
    "(", "-background", "none", "-size", "900x", `pango:<span font="DejaVu Sans 18" foreground="${P.url}">opaknews.com</span>`, ")", "-geometry", "+60+580", "-composite",
    png]);
  portrait(P, sec, h, b, path.join(dist, "og", `${s.id}-portrait.png`));
  if (s.quote) console.log("quote cards:", quoteCards(P, sec, h, s.quote, s.id).join(" "));
  for (const L of CREOLE_HIDDEN ? ["fr"] : ["fr", "ht"]) {
    const hL = s.headline[L] || s.headline.fr, bL = s.brief[L] || s.brief.fr;
    const rel = L === "ht" ? `/ht/story/${s.id}` : `/story/${s.id}`;
    const url = `${SITE}${rel}`, img = `${SITE}/og/${s.id}.png`;
    const alt = `${SITE}${L === "ht" ? `/story/${s.id}` : `/ht/story/${s.id}`}`;
    const meta = `<meta property="og:type" content="article" /><meta property="og:site_name" content="Opak News" /><meta property="og:locale" content="${L === "ht" ? "ht_HT" : "fr_FR"}" />
    <meta property="og:url" content="${url}" /><meta property="og:title" content="${escH(hL)}" /><meta property="og:description" content="${escH(bL)}" />
    <meta property="og:image" content="${img}" /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" /><meta name="twitter:title" content="${escH(hL)}" /><meta name="twitter:description" content="${escH(bL)}" /><meta name="twitter:image" content="${img}" />
    <link rel="canonical" href="${url}" />${CREOLE_HIDDEN ? "" : `<link rel="alternate" hreflang="${L === "ht" ? "fr" : "ht"}" href="${alt}" />`}
    <meta name="description" content="${escH(bL)}" /><title>${escH(hL)} | Opak News</title>`;
    const html = tpl.replace(/<html lang="[^"]*">/, `<html lang="${L}">`).replace(/<meta property="og:[^>]*>\s*/g, "").replace(/<meta name="twitter:[^>]*>\s*/g, "")
      .replace(/<meta\s+name="description"[\s\S]*?\/>\s*/, "").replace(/<title>.*?<\/title>/, meta);
    const dir = L === "ht" ? path.join(dist, "ht", "story") : path.join(dist, "story");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${s.id}.html`), html);
  }
}
// Contact sheet: one labeled portrait card per section
{ const tmp = fs.mkdtempSync("/tmp/ogpal-"); const files = [];
  for (const [id, P] of Object.entries(PALETTE)) {
    const st = stories.find((x) => x.topic === id);
    const sec = topics.find((t) => t.id === id)?.label.fr ?? id;
    const f = path.join(tmp, `${id}.png`);
    portrait(P, sec, st?.headline.fr ?? "Exemple de titre pour cette rubrique", st?.brief.fr ?? "Exemple de chapeau pour montrer la couleur et le contraste du texte sur cette carte.", f);
    files.push("-label", `${id}  ${Array.isArray(P.bg) ? P.bg.join("→") : P.bg}`, f); }
  execFileSync("montage", [...files, "-tile", "5x", "-geometry", "432x540+16+16", "-pointsize", "22", "-background", "#ffffff", path.join(dist, "og", "_palette.png")]);
  fs.rmSync(tmp, { recursive: true }); }
// Static shells for the home, archives, and section pages (lang + title + canonical).
function writeShell(rel, lang, title, description, altRel) {
  const url = `${SITE}${rel === "/" ? "" : rel}`;
  const alt = `${SITE}${altRel === "/" ? "" : altRel}`;
  const meta = `<meta property="og:type" content="website" /><meta property="og:site_name" content="Opak News" /><meta property="og:locale" content="${lang === "ht" ? "ht_HT" : "fr_FR"}" />
    <meta property="og:url" content="${url}" /><meta property="og:title" content="${escH(title)}" /><meta property="og:description" content="${escH(description)}" />
    <meta property="og:image" content="${SITE}/opak-logo-1024.png" /><meta property="og:image:width" content="1024" /><meta property="og:image:height" content="1024" />
    <meta name="twitter:card" content="summary" /><meta name="twitter:title" content="${escH(title)}" /><meta name="twitter:description" content="${escH(description)}" /><meta name="twitter:image" content="${SITE}/opak-logo-1024.png" />
    <link rel="canonical" href="${url}" />${CREOLE_HIDDEN ? "" : `<link rel="alternate" hreflang="${lang === "ht" ? "fr" : "ht"}" href="${alt}" />`}
    <meta name="description" content="${escH(description)}" /><title>${escH(title)}</title>`;
  const html = tpl.replace(/<html lang="[^"]*">/, `<html lang="${lang}">`).replace(/<meta property="og:[^>]*>\s*/g, "").replace(/<meta name="twitter:[^>]*>\s*/g, "")
    .replace(/<meta\s+name="description"[\s\S]*?\/>\s*/, "").replace(/<title>.*?<\/title>/, meta);
  const dir = path.join(dist, rel === "/" ? "" : rel.replace(/^\//, ""));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), html);
}
const desc = {
  fr: "L'actualité haïtienne, courte et claire.",
  ht: "Nouvel Ayiti Kout e klè.",
};
writeShell("/", "fr", "Opak News", desc.fr, "/ht");
if (!CREOLE_HIDDEN) writeShell("/ht", "ht", "Opak News", desc.ht, "/");
writeShell("/archives", "fr", "Archives | Opak News", desc.fr, "/ht/archives");
if (!CREOLE_HIDDEN) writeShell("/ht/archives", "ht", "Achiv | Opak News", desc.ht, "/archives");
for (const topic of topics) {
  writeShell(`/${topic.slug.fr}`, "fr", `${topic.label.fr} | Opak News`, desc.fr, `/ht/${topic.slug.ht}`);
  if (!CREOLE_HIDDEN) writeShell(`/ht/${topic.slug.ht}`, "ht", `${topic.label.ht} | Opak News`, desc.ht, `/${topic.slug.fr}`);
}
function patchRedirectShell(rel, destUrl) {
  const f = path.join(dist, rel.replace(/^\//, ""), "index.html");
  let html = fs.readFileSync(f, "utf8");
  if (!html.includes('http-equiv="refresh"')) {
    html = html.replace("<head>", `<head>\n    <meta http-equiv="refresh" content="0;url=${destUrl}" />`);
  }
  html = html.replace(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${destUrl}" />`);
  fs.writeFileSync(f, html);
}
function writeRedirect(rel, lang, destRel, title, altRel) {
  writeShell(rel, lang, title, desc[lang], altRel);
  patchRedirectShell(rel, `${SITE}${destRel}`);
}
const justice = topics.find((t) => t.id === "justice");
if (justice) {
  writeRedirect("/opinion", "fr", `/${justice.slug.fr}`, `${justice.label.fr} | Opak News`, `/ht/${justice.slug.ht}`);
  if (!CREOLE_HIDDEN) writeRedirect("/ht/opinyon", "ht", `/ht/${justice.slug.ht}`, `${justice.label.ht} | Opak News`, `/${justice.slug.fr}`);
}
const economy = topics.find((t) => t.id === "economy");
if (economy) {
  writeRedirect("/commerce", "fr", `/${economy.slug.fr}`, `${economy.label.fr} | Opak News`, `/ht/${economy.slug.ht}`);
  if (!CREOLE_HIDDEN) writeRedirect("/ht/komes", "ht", `/ht/${economy.slug.ht}`, `${economy.label.ht} | Opak News`, `/${economy.slug.fr}`);
  writeRedirect("/developpement", "fr", `/${economy.slug.fr}`, `${economy.label.fr} | Opak News`, `/ht/${economy.slug.ht}`);
  if (!CREOLE_HIDDEN) writeRedirect("/ht/devlopman", "ht", `/ht/${economy.slug.ht}`, `${economy.label.ht} | Opak News`, `/${economy.slug.fr}`);
}
console.log(`OG: ${stories.length} cards + pages; section shells written`);

// Creole hidden: static redirect pages for every old Creole URL, pointing at the French equivalent.
if (CREOLE_HIDDEN) {
  const redirectPage = (file, destRel) => {
    const dest = `${SITE}${destRel === "/" ? "/" : destRel}`;
    const html = `<!doctype html>\n<html lang="fr">\n  <head>\n    <meta charset="UTF-8" />\n    <meta http-equiv="refresh" content="0;url=${dest}" />\n    <link rel="canonical" href="${dest}" />\n    <meta name="robots" content="noindex" />\n    <title>Opak News</title>\n    <script>location.replace(${JSON.stringify(destRel)} + location.search + location.hash);</script>\n  </head>\n  <body>\n    <p><a href="${dest}">Opak News</a></p>\n  </body>\n</html>\n`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, html);
  };
  const ht = path.join(dist, "ht");
  fs.rmSync(ht, { recursive: true, force: true });
  redirectPage(path.join(ht, "index.html"), "/");
  redirectPage(path.join(ht, "archives", "index.html"), "/archives");
  const alias = { opinyon: "justice", komes: "economy", devlopman: "economy" };
  for (const t of topics) redirectPage(path.join(ht, t.slug.ht, "index.html"), `/${t.slug.fr}`);
  for (const [slug, id] of Object.entries(alias)) {
    const t = topics.find((x) => x.id === id);
    if (t) redirectPage(path.join(ht, slug, "index.html"), `/${t.slug.fr}`);
  }
  for (const s of stories) {
    redirectPage(path.join(ht, "story", `${s.id}.html`), `/story/${s.id}`);
    redirectPage(path.join(ht, "story", s.id, "index.html"), `/story/${s.id}`);
  }
  console.log(`OG: Creole hidden, ${stories.length} /ht/story redirects + section redirects written`);
}
