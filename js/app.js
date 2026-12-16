// The page: a recording and a Praat TextGrid (chosen, dropped, or the example) shown in js/player.js.
import { ipa, mini, pauseAll, player } from "./player.js";
import { decodeText, parseTextGrid, textGrid } from "./textgrid.js";
import { parseWav } from "./wav.js";

const SR = 16000, SLACK = 0.02, eps = 1e-6;
const PAUSE = /^(|sil|sp|spn|<eps>)$/i;  // labels that mark a pause, not a word or phone
const EXAMPLES = { example: ["female-7850.wav", "female-7850.TextGrid"], "example-zh": ["zh-prompt.wav", "zh-prompt.TextGrid"] };
const $ = (id) => document.getElementById(id);
const wordSel = $("word-tier"), phoneSel = $("phone-tier");
let audio = null, grid = null, audioJob = 0, gridJob = 0;  // audio: {x, name, url, file}; grid: {tg, file}

const say = (el, msg) => { el.textContent = msg; el.hidden = !msg; };
const fail = (msg) => say($("error"), msg);
const stem = (name) => name.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "-") || "recording";

// any file -> 16 kHz mono: a WAV at 16 kHz read as is, anything else by the browser's decoder and resampler
// (channels averaged)
async function decode(buf) {
  const w = parseWav(buf);
  if (w && w.sr === SR) return w.samples;
  const ab = await new OfflineAudioContext(1, 1, SR).decodeAudioData(buf);
  const x = new Float32Array(ab.length);
  for (let c = 0; c < ab.numberOfChannels; c++) { const d = ab.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / ab.numberOfChannels; }
  return x;
}

// each loader returns true when its file was read and is still the latest; the caller then shows the pair
async function loadAudio(file) {
  const job = ++audioJob;
  $("audio-name").textContent = "one moment"; fail("");
  let x = null;
  try { x = await decode(await file.arrayBuffer()); } catch { x = null; }
  if (job !== audioJob) return false;
  if (!x || !x.length) { $("audio-name").textContent = ""; fail(x ? `${file.name}: no sound in it.` : `${file.name}: not a recording the browser can read.`); return false; }
  pauseAll();
  if (audio) URL.revokeObjectURL(audio.url);
  audio = { x, name: stem(file.name), url: URL.createObjectURL(file), file: file.name };
  $("audio-name").textContent = `${file.name} · ${(x.length / SR).toFixed(2)} s`;
  mini($("audio-preview"), x, SR, audio.url);
  $("audio-preview").hidden = false;
  return true;
}

async function loadGrid(file) {
  const job = ++gridJob;
  fail("");
  let tg;
  try { tg = parseTextGrid(decodeText(await file.arrayBuffer())); } catch (e) { if (job === gridJob) fail(`${file.name}: ${e.message}`); return false; }
  if (job !== gridJob) return false;
  if (!tg.tiers.length) { fail(`${file.name}: no interval tiers.`); return false; }
  grid = { tg, file: file.name };
  $("grid-name").textContent = file.name;
  const [w, p] = pickTiers(tg.tiers);
  const opts = tg.tiers.map((t, k) => `<option value="${k}">${t.name.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`) || `tier ${k + 1}`}</option>`).join("");
  wordSel.innerHTML = opts; phoneSel.innerHTML = `<option value="-1">none</option>${opts}`;
  wordSel.value = String(w); phoneSel.value = String(p);
  $("tiers").hidden = false;
  return true;
}
wordSel.onchange = phoneSel.onchange = () => show();
// words and phones by name (English or Chinese); failing that, by structure: the phone tier is the finer of two tiers
// whose word edges all lie on its edges; failing that, the first tier and no phones
const WORD = /word|词|字/i, PHONE = /phone|phon|seg|音素|声韵/i, SYLLABLE = /音节|拼音/i;
function pickTiers(tiers) {
  let w = tiers.findIndex((t) => WORD.test(t.name)), p = tiers.findIndex((t, k) => k !== w && PHONE.test(t.name));
  if (p < 0) p = tiers.findIndex((t, k) => k !== w && SYLLABLE.test(t.name));
  if (w >= 0 && p >= 0) return [w, p];
  const units = (t) => t.intervals.filter((v) => !PAUSE.test(v.label.trim()));
  const edges = (t) => new Set(units(t).flatMap((v) => [v.s.toFixed(3), v.e.toFixed(3)]));
  let best = null;
  tiers.forEach((a, i) => tiers.forEach((b, j) => {
    if (i === j || (w >= 0 && j !== w) || (p >= 0 && i !== p) || units(a).length <= units(b).length || !units(b).length) return;
    const ea = edges(a);
    if ([...edges(b)].every((e) => ea.has(e)) && (!best || units(b).length > best[2])) best = [j, i, units(b).length];
  }));
  return best ? [best[0], best[1]] : [Math.max(0, w), p];
}

// the TextGrid's tiers -> the player: the words and phones read from the two picked tiers, every other tier drawn as it is
function show() {
  if (!audio || !grid) return;
  const { x } = audio, { tg } = grid, dur = x.length / SR;
  const wt = tg.tiers[+wordSel.value], pt = tg.tiers[+phoneSel.value] ?? null;
  const off = Math.abs(tg.xmax - dur) > SLACK;
  say($("warn"), off ? `The TextGrid runs to ${tg.xmax.toFixed(2)} s, the recording to ${dur.toFixed(2)} s; shown on the recording's length.` : "");
  const clip = (tier) => tier.intervals.filter((v) => v.s < dur - eps && v.e > v.s)
    .map((v) => ({ s: Math.max(0, v.s), e: Math.min(v.e, dur), label: v.label.trim() })).sort((a, b) => a.s - b.s);
  const words = clip(wt).filter((v) => !PAUSE.test(v.label)).map((v) => ({ label: v.label, word: v.label, s: v.s, e: v.e }));
  // phones cover the whole recording: the phone tier's (pauses "", holes as pauses), else the gaps between words
  const phones = [], pause = (s, e) => { if (e <= s + eps) return; const last = phones.at(-1); if (last && !last.label && last.e >= s - eps) last.e = e; else phones.push({ label: "", s, e }); };
  let t = 0;
  for (const v of pt ? clip(pt) : words) {
    const s = Math.max(v.s, t);
    pause(t, v.s);
    if (pt && PAUSE.test(v.label)) pause(s, v.e);
    else if (pt && v.e > s) phones.push({ label: ipa(v.label), raw: v.label, s, e: v.e });
    t = Math.max(t, v.e);
  }
  pause(t, dur);
  for (const w of words) w.ipa = phones.filter((p) => p.label && p.s >= w.s - eps && p.e <= w.e + eps).map((p) => p.label).join("");
  const extra = tg.tiers.filter((t) => t !== wt && t !== pt).map((t) => ({ name: t.name, cells: clip(t) }));
  let xi = 0;
  const order = tg.tiers.map((t) => (t === wt ? "w" : t === pt ? "p" : `x${xi++}`));  // the rows, as the TextGrid orders its tiers
  const kept = tg.tiers.map((t) => t === wt ? { name: t.name, items: words.map((w) => ({ text: w.label, start: w.s, end: w.e })) }
    : t === pt ? { name: t.name, items: phones.filter((p) => p.label).map((p) => ({ text: p.raw, start: p.s, end: p.e })) }
    : { name: t.name, items: clip(t).filter((v) => v.label).map((v) => ({ text: v.label, start: v.s, end: v.e })) });
  const source = grid.file;
  player($("player"), { x, sr: SR, dur, name: audio.name, words, phones, hasPhones: !!pt, wordName: wt.name, phoneName: pt?.name, extra, order, textGrid: textGrid(dur, kept), source });
}

// the pickers, a drop of either or both files, the example
$("audio-pick").onclick = () => $("audio-file").click();
$("grid-pick").onclick = () => $("grid-file").click();
const isGrid = async (f) => /\.textgrid$/i.test(f.name) || decodeText(await f.slice(0, 64).arrayBuffer()).includes("ooTextFile");
const load = async (files) => { if ((await Promise.all(files.map(async (f) => (await isGrid(f) ? loadGrid : loadAudio)(f)))).some(Boolean)) show(); };
for (const id of ["audio-file", "grid-file"]) $(id).addEventListener("change", (e) => { load([...e.target.files]); e.target.value = ""; });
let over = 0;
const veil = (on) => document.body.classList.toggle("drop", on);
document.addEventListener("dragenter", (e) => { if (e.dataTransfer.types.includes("Files")) veil(++over > 0); });
document.addEventListener("dragleave", (e) => { if (e.dataTransfer.types.includes("Files")) veil(--over > 0); });
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault(); over = 0; veil(false);
  load([...e.dataTransfer.files].slice(0, 2));
});
for (const [id, [wav, tgFile]] of Object.entries(EXAMPLES)) $(id).onclick = async () => {
  fail("");
  try {
    const get = async (n) => { const r = await fetch(`examples/${n}`); if (!r.ok) throw new Error(`${n}: ${r.status}`); return new File([await r.blob()], n); };
    await load(await Promise.all([get(wav), get(tgFile)]));
  } catch (err) { fail(`The example could not be loaded: ${err.message || err}`); }
};
