// The page in real browsers (Playwright, headless), per browser, viewport and colour scheme, each state
// screenshotted: the example; the two files chosen (a words-only TextGrid, an ARPAbet one that ends early, the tier
// selects); both files dropped at once; a 44.1 kHz stereo file (the browser's resampler) and an mp3; the TextGrid
// and wav downloads against the drawn tiers and the audio; play, a word, phone or pause heard alone, Space, zoom,
// help; the errors; no console errors and no request beyond the page's own server.
//   node test/browser.mjs [--browsers chromium webkit] [--out DIR] [--url URL]
// Node >= 20, playwright-core with its browsers (npx playwright-core install chromium-headless-shell webkit),
// ffmpeg on PATH for the mp3 (skipped without it).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright-core";
import { decodeText, parseTextGrid, textGrid } from "../js/textgrid.js";
import { parseWav } from "../js/wav.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); if (i < 0) return d; const v = []; for (let j = i + 1; j < argv.length && !argv[j].startsWith("--"); j++) v.push(argv[j]); return v; };
const browsers = opt("--browsers", ["chromium", "webkit"]), out = opt("--out", [join(tmpdir(), "textgrid-player-check")])[0];
const VIEWPORTS = { wide: { width: 1440, height: 1080 }, desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
mkdirSync(out, { recursive: true });

let PAGE = opt("--url", [null])[0], server = null;
if (!PAGE) {
  const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2", ".wav": "audio/wav" };
  server = createServer((req, res) => {
    let p = join(ROOT, normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)));
    if (p.endsWith("/")) p += "index.html";
    try { const b = readFileSync(p); res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" }); res.end(b); }
    catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  PAGE = `http://127.0.0.1:${server.address().port}/`;
}

// inputs
const media = mkdtempSync(join(tmpdir(), "textgrid-player-"));
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const EX = { wav: join(ROOT, "examples", "female-7850.wav"), grid: join(ROOT, "examples", "female-7850.TextGrid") };
const x0 = parseWav(buf(readFileSync(EX.wav))).samples, dur0 = x0.length / 16000;
const tg0 = parseTextGrid(readFileSync(EX.grid, "utf8"));
const labelled = (t) => t.intervals.filter((v) => v.label);
const words0 = labelled(tg0.tiers[0]), phones0 = labelled(tg0.tiers[1]);
function wav(path, x, sr, ch) {  // PCM16, the same samples on every channel
  const n = 2 * ch * x.length, b = Buffer.alloc(44 + n), w = (s, o) => b.write(s, o, "ascii");
  w("RIFF", 0); b.writeUInt32LE(36 + n, 4); w("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(ch, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(2 * ch * sr, 28); b.writeUInt16LE(2 * ch, 32); b.writeUInt16LE(16, 34); w("data", 36); b.writeUInt32LE(n, 40);
  x.forEach((v, i) => { for (let c = 0; c < ch; c++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32768))), 44 + 2 * (ch * i + c)); });
  writeFileSync(path, b);
  return path;
}
const up = Float32Array.from({ length: Math.round((x0.length * 44100) / 16000) }, (_, i) => {  // linear interpolation
  const t = (i * 16000) / 44100, k = Math.floor(t), f = t - k; return (x0[k] ?? 0) * (1 - f) + (x0[k + 1] ?? 0) * f;
});
const M = {
  wordsOnly: join(media, "words-only.TextGrid"),
  arpabet: join(ROOT, "test", "fixtures", "long.TextGrid"),
  stereo44: wav(join(media, "stereo44.wav"), up, 44100, 2),
  notAudio: join(media, "notes.txt"), badGrid: join(media, "bad.TextGrid"),
};
writeFileSync(M.wordsOnly, textGrid(tg0.xmax, [{ name: "words", items: words0.map((v) => ({ text: v.label, start: v.s, end: v.e })) }]));
writeFileSync(M.notAudio, "this is not audio\n");
writeFileSync(M.badGrid, 'File type = "ooTextFile"\nObject class = "TextGrid"\n0\n');
try { execFileSync("ffmpeg", ["-v", "error", "-y", "-i", EX.wav, "-ac", "2", "-ar", "44100", "-b:a", "128k", join(media, "stereo44.mp3")]); M.mp3 = join(media, "stereo44.mp3"); } catch { M.mp3 = null; }

const results = [];
let combo = "";
const check = (name, ok, detail = "") => { results.push({ combo, name, ok: !!ok, detail }); console.log(`${ok ? "ok  " : "FAIL"} ${combo} ${name}${detail ? `: ${detail}` : ""}`); };
const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol;

async function session(name, bt, vp, scheme, full) {
  combo = `${name}/${vp}${scheme === "dark" ? "/dark" : ""}`;
  const browser = await bt.launch(name === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] } : {});
  const context = await browser.newContext({ viewport: VIEWPORTS[vp], colorScheme: scheme, acceptDownloads: true });
  const page = await context.newPage(), errors = [], foreign = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => { const u = r.url(); if (!u.startsWith(PAGE) && !/^(blob|data):/.test(u)) foreign.push(u); });
  let shot = 0;
  const snap = async (state) => {
    await page.waitForTimeout(250);
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    if (h > VIEWPORTS[vp].height) await page.setViewportSize({ ...VIEWPORTS[vp], height: h });
    await page.screenshot({ path: join(out, `${name}_${vp}${scheme === "dark" ? "_dark" : ""}_${String(++shot).padStart(2, "0")}_${state}.png`) });
    if (h > VIEWPORTS[vp].height) await page.setViewportSize(VIEWPORTS[vp]);
  };
  const st = () => page.evaluate(() => {
    const q = (s) => document.querySelector(s), all = (s) => [...document.querySelectorAll(s)];
    const segs = (s) => all(`${s} .sp-seg`).map((e) => ({ text: e.firstChild.textContent, gap: e.classList.contains("gap"), left: parseFloat(e.style.left), width: parseFloat(e.style.width) }));
    const a = q(".sp audio"), clip = q(".sp-clip");
    return { error: q("#error").hidden ? null : q("#error").textContent, warn: q("#warn").hidden ? null : q("#warn").textContent,
      result: !!q(".sp-bar"), words: segs(".sp-words"), phones: segs(".sp-phones"), phoneRow: !!q(".sp-phones"), phoneAxis: !!q(".sp-ax-phones"),
      read: all(".sp-read .sp-w .sp-wt").map((e) => e.textContent), under: all(".sp-read .sp-wp i").map((e) => e.textContent), gapsRead: all(".sp-read .sp-g").length,
      source: q(".sp-source")?.textContent, clock: q(".sp-clock b")?.textContent, total: q(".sp-clock span")?.textContent, time: a?.currentTime, playing: !!q(".sp.playing"),
      clip: clip && clip.dataset.s !== undefined ? { s: +clip.dataset.s, e: +clip.dataset.e } : null, info: q(".sp-info")?.innerText.replace(/\s+/g, " "),
      sel: !!q(".sp-sel") && !q(".sp-sel").hidden, lane: q(".sp-lane")?.clientWidth, view: q(".sp-scroll")?.clientWidth, win: q('[data-zoom="win"]')?.textContent,
      audioName: q("#audio-name").textContent, gridName: q("#grid-name").textContent,
      overflow: document.documentElement.scrollWidth - innerWidth };
  });
  const rendered = (src) => page.waitForFunction((s) => document.querySelector(".sp-source")?.textContent.includes(s), src, { timeout: 30000 });
  const download = async (what) => { const [d] = await Promise.all([page.waitForEvent("download"), page.click(`a.sp-get[download$=".${what}"]`)]); return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) }; };
  const pick = async (sel, path) => { await page.setInputFiles(sel, path); await page.waitForTimeout(100); };
  const drawnMatches = (s, tier, segs) => {  // the drawn labelled cells = the tier's labelled intervals (times to 1 ms)
    const iv = labelled(tier), cells = segs.filter((c) => !c.gap);
    return iv.length === cells.length && iv.every((v, j) => near((cells[j].left * dur0) / 100, v.s) && near(((cells[j].left + cells[j].width) * dur0) / 100, Math.min(v.e, dur0)));
  };

  await page.goto(PAGE);
  await page.waitForLoadState("networkidle");
  let s = await st();
  check("empty page: nothing shown", !s.result && !s.error);
  await snap("empty");

  // the example
  await page.click("#example");
  await rendered("female-7850.TextGrid");
  s = await st();
  check("example: player shown, no warning", s.result && !s.warn && !s.error, s.source);
  check("example: source line names the TextGrid", s.source === "female-7850.TextGrid", s.source);
  check("example: the words in the text", s.read.join(" ") === words0.map((v) => v.label).join(" "), `${s.read.length} words`);
  check("example: phones under the words", s.under.join(" ") === phones0.map((v) => v.label).join(" "), `${s.under.length} phones`);
  check("example: word tier = TextGrid", drawnMatches(s, tg0.tiers[0], s.words), `${s.words.length} cells`);
  check("example: phone tier = TextGrid, pauses hatched", s.phoneRow && drawnMatches(s, tg0.tiers[1], s.phones) && s.phones.some((c) => c.gap), `${s.phones.length} cells`);
  check("example: length = audio", s.total === `/ ${dur0.toFixed(2)} s`, s.total);
  check("no horizontal page overflow", s.overflow <= 0, String(s.overflow));
  await page.mouse.move(1, 1);
  await snap("example");

  // downloads: the TextGrid = the drawn tiers; the wav = the audio
  const tgd = await download("TextGrid"), back = parseTextGrid(decodeText(buf(tgd.bytes)));
  check("TextGrid download = the shown tiers", tgd.name === "female-7850.TextGrid" && JSON.stringify(back) === JSON.stringify(tg0), tgd.name);
  const wd = await download("wav"), pw = parseWav(buf(wd.bytes));
  check("wav download = the audio", wd.name === "female-7850.wav" && pw.sr === 16000 && pw.samples.length === x0.length && pw.samples.every((v, i) => v === x0[i]), wd.name);

  // playback; a word, phone and pause heard alone
  await page.click(".sp-bar .sp-play");
  await page.waitForTimeout(800);
  s = await st();
  check("Play: clock moves", s.playing && s.time > 0.3 && Number(s.clock) > 0.3, `t ${s.time?.toFixed(2)}`);
  await page.click(".sp-bar .sp-play");
  await page.click(".sp-read .sp-w >> nth=4", { position: { x: 12, y: 10 } });
  await page.waitForTimeout(300);
  s = await st();
  check("click a word: heard alone and selected", s.clip && near(s.clip.s, words0[4].s, 1e-9) && near(s.clip.e, words0[4].e, 1e-9) && s.sel && s.info.includes(words0[4].label), `${JSON.stringify(s.clip)}; ${s.info}`);
  const playedWord = await page.evaluate(() => { const c = document.querySelector(".sp-clip"); return !c.paused || c.currentTime > 0; });
  check("the word's sound plays", playedWord);
  await snap("word");
  const pj = s.phones.findIndex((c) => !c.gap && c.left > 30);
  await page.click(`.sp-phones .sp-seg >> nth=${pj}`, { force: true });
  s = await st();
  check("click a phone: heard alone", s.clip && near(s.clip.s, (s.phones[pj].left * dur0) / 100) && /phone/i.test(s.info), s.info);
  await page.click(".sp-read .sp-g >> nth=0");
  s = await st();
  check("click a pause: heard alone", s.clip && s.clip.e > s.clip.s && /pause/i.test(s.info), s.info);
  await page.locator(".sp-ruler").scrollIntoViewIfNeeded();  // a click on the ruler clears the selection
  const ruler = await page.locator(".sp-ruler").boundingBox(), view = await page.locator(".sp-scroll").boundingBox();
  await page.mouse.click(view.x + 20, ruler.y + 5);
  await page.locator(".sp").focus();
  const sp0 = await st();
  await page.keyboard.press("Space"); await page.waitForTimeout(300);
  const sp1 = await st();
  await page.keyboard.press("Space"); await page.waitForTimeout(200);
  check("Space plays and pauses", sp1.playing && !(await st()).playing, `before: t ${sp0.time} sel ${sp0.sel}; after: t ${sp1.time} clip ${JSON.stringify(sp1.clip)}`);
  const lane0 = (await st()).lane;
  await page.click('[data-zoom="in"]');
  s = await st();
  check("− zooms in", s.lane > lane0, `${lane0} -> ${s.lane}`);
  await page.click('[data-zoom="fit"]');
  s = await st();
  check("fit shows the whole", Math.abs(s.lane - s.view) <= 1);
  await page.click(".sp-ask");
  check("? opens the help", await page.isVisible(".sp-help"));
  await page.keyboard.press("Escape");

  // the tier selects (the text above reads from them): phones off, then on again
  await page.selectOption("#phone-tier", "-1");
  await page.waitForFunction(() => !document.querySelector(".sp-phones"), null, { timeout: 30000 });
  s = await st();
  check("phone tier none: no phone row, no phones under words", !s.phoneRow && !s.phoneAxis && !s.under.length && s.read.length === words0.length);
  await page.selectOption("#phone-tier", "1");
  await page.waitForFunction(() => !!document.querySelector(".sp-phones"), null, { timeout: 30000 });
  check("phone tier back", (await st()).phoneRow);

  // a TextGrid with more tiers (Chinese labels, a point tier skipped): every interval tier is drawn
  await pick("#grid-file", join(ROOT, "test", "fixtures", "multi.TextGrid"));
  await rendered("multi.TextGrid");
  const rows = await page.$$eval(".sp-axis > div:not(.sp-ax-ruler):not(.sp-ax-wave):not(.sp-ax-spec)", (e) => e.map((x) => x.textContent));
  check("every interval tier has a row, in the TextGrid's naming", rows.join("|") === "说话人|词|音素|notes", rows.join("|"));
  check("the extra tiers' cells are drawn", (await page.$$eval(".sp-extra .sp-seg", (e) => e.length)) === 5);
  await page.click(".sp-extra .sp-seg >> nth=1");
  check("click a cell of another tier: heard and named", (await page.textContent(".sp-info")).includes("说话人"));
  await page.click("#example"); await rendered("female-7850.TextGrid");

  // the Chinese example: three tiers (clause, characters, pinyin), characters over their pinyin
  await page.click("#example-zh"); await rendered("zh-prompt.TextGrid");
  const zh = await page.evaluate(() => ({ read: [...document.querySelectorAll(".sp-wt")].map((e) => e.textContent).join(""), under: [...document.querySelectorAll(".sp-wp i")].map((e) => e.textContent).join(" "),
    rows: [...document.querySelectorAll(".sp-axis > div")].slice(3).map((e) => e.textContent).join("|") }));
  check("Chinese example: characters over initials and finals, four tier rows", zh.read === "希望你以后能够做的比我还好呦" && zh.under.startsWith("x ī w àng n ǐ") && zh.rows === "子句|汉字|拼音|声韵母", JSON.stringify(zh));
  await snap("example_zh");
  await page.click("#example"); await rendered("female-7850.TextGrid");

  if (full) {
    // a words-only TextGrid chosen
    await pick("#grid-file", M.wordsOnly);
    await rendered("words-only.TextGrid");
    s = await st();
    check("words-only TextGrid: words, no phone row", s.read.length === words0.length && !s.phoneRow && !s.under.length, `${s.read.length} words`);
    check("words-only: pauses in the text and the word tier", s.gapsRead > 0 && s.words.some((c) => c.gap), `${s.gapsRead} pauses`);
    await page.click(".sp-words .sp-seg:not(.gap) >> nth=2", { force: true });
    s = await st();
    check("words-only: a word in the tier heard alone", s.clip && near(s.clip.s, words0[2].s) && s.info.includes(words0[2].label), s.info);
    await page.click(".sp-read .sp-g >> nth=0");
    s = await st();
    check("words-only: a pause heard alone", s.clip && /pause/i.test(s.info), s.info);
    await page.mouse.move(1, 1);
    await snap("words_only");

    // ARPAbet phones, pause labels, a TextGrid shorter than the audio
    await pick("#grid-file", M.arpabet);
    await rendered("long.TextGrid");
    s = await st();
    check("TextGrid shorter than the audio: a warning, still shown", s.result && /1\.50 s.*8\.44 s/.test(s.warn ?? ""), s.warn);
    check("ARPAbet -> IPA, sil skipped", s.under.join(" ") === "s eɪ" && s.read.join("|") === 'say "hi"|item [2]: 3', `${s.read.join("|")} / ${s.under.join(" ")}`);
    await snap("arpabet_warning");

    // a 44.1 kHz stereo wav and an mp3: the browser's decoder and resampler
    for (const [k, f] of [["44.1 kHz stereo wav", M.stereo44], ["mp3", M.mp3]]) {
      if (!f) { check(`${k}: skipped (no ffmpeg)`, true); continue; }
      await pick("#grid-file", EX.grid);
      await pick("#audio-file", f);
      await page.waitForFunction((n) => document.querySelector("#audio-name").textContent.startsWith(n), f.split("/").pop(), { timeout: 30000 });
      await rendered("female-7850.TextGrid");
      s = await st();
      const secs = parseFloat(s.audioName.split("·")[1]);
      // an mp3 decoder may keep the encoder's priming and padding (WebKit: about 80 ms)
      check(`${k}: read as 16 kHz mono`, s.result && Math.abs(secs - dur0) < (k === "mp3" ? 0.1 : 0.01) && s.read.length === words0.length, `${s.audioName}; ${s.warn || "no warning"}`);
    }

    // both files dropped at once
    const drop = async (paths) => page.evaluate((files) => {
      const dt = new DataTransfer();
      for (const [n, b] of files) dt.items.add(new File([new Uint8Array(b)], n));
      document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, paths.map(([n, p]) => [n, [...readFileSync(p)]]));
    await drop([["dropped.TextGrid", M.wordsOnly], ["dropped.wav", EX.wav]]);
    await rendered("dropped.TextGrid");
    s = await st();
    check("both files dropped at once", s.result && s.audioName.startsWith("dropped.wav") && s.gridName === "dropped.TextGrid", `${s.audioName}; ${s.gridName}`);

    // errors
    await pick("#audio-file", M.notAudio);
    await page.waitForFunction(() => !document.querySelector("#error").hidden, null, { timeout: 30000 }).catch(() => {});
    s = await st();
    check("not audio: a message, the last result kept", /not a recording/.test(s.error ?? "") && s.result, s.error);
    await snap("error_not_audio");
    await pick("#grid-file", M.badGrid);
    s = await st();
    check("malformed TextGrid: a message", /Not a Praat TextGrid/.test(s.error ?? ""), s.error);
  }
  check("no request beyond the page's server", !foreign.length, foreign.slice(0, 3).join(" "));
  await browser.close();
  return errors;
}

for (const name of browsers) {
  const bt = { chromium, webkit }[name];
  for (const [vp, scheme, full] of [["wide", undefined, false], ["desktop", undefined, true], ["phone", undefined, true], ["desktop", "dark", false], ["phone", "dark", false]]) {
    const errors = await session(name, bt, vp, scheme, full);
    check("no console errors or warnings", !errors.length, errors.slice(0, 3).join(" | "));
  }
}
server?.close();
rmSync(media, { recursive: true, force: true });
const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length}/${results.length} checks passed${bad.length ? `; failed:\n${bad.map((r) => `  ${r.combo} ${r.name}: ${r.detail}`).join("\n")}` : ""}\nscreenshots in ${out}`);
process.exit(bad.length ? 1 : 0);
