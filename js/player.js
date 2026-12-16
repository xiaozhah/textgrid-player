// The result player: the read text with its phones underneath, an overview, the waveform, a wideband
// spectrogram and the word and phone tiers, all on the TextGrid's timings and following one playhead (the
// audio element's clock). A long recording is read a window at a time. Also the small player of a recording.
import { fft } from "./fft.js";
import { encodeWav } from "./wav.js";

export const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-play" d="M8 5.2v13.6L19 12z"/><path class="i-pause" d="M6.5 5h3.8v14H6.5zm7.2 0h3.8v14h-3.8z"/></svg>';
const WINDOWS = [1, 2, 3, 5, 8, 12, 20, 30];  // s
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const play = (a) => a.play().catch(() => {});

// one sound in the page at a time
let sounding = null;
function exclusive(audio) { audio.addEventListener("play", () => { if (sounding && sounding !== audio) sounding.pause(); sounding = audio; }); }
export const pauseAll = () => sounding?.pause();

// ARPAbet -> IPA (General American; stress is not marked)
const IPA = { AA: "ɑ", AE: "æ", AH: "ʌ", AH0: "ə", AO: "ɔ", AW: "aʊ", AY: "aɪ", B: "b", CH: "tʃ", D: "d", DH: "ð", EH: "ɛ",
  ER: "ɝ", ER0: "ɚ", EY: "eɪ", F: "f", G: "ɡ", HH: "h", IH: "ɪ", IY: "i", JH: "dʒ", K: "k", L: "l", M: "m", N: "n", NG: "ŋ",
  OW: "oʊ", OY: "ɔɪ", P: "p", R: "ɹ", S: "s", SH: "ʃ", T: "t", TH: "θ", UH: "ʊ", UW: "u", V: "v", W: "w", Y: "j", Z: "z", ZH: "ʒ" };
export const ipa = (p) => IPA[p] ?? IPA[p.replace(/\d$/, "")] ?? p;

// the min/max envelope as one polygon, stretched by its box
export function wave(x, cols, cls = "") {
  cols = Math.max(2, Math.min(cols, Math.floor(x.length / 16)));
  const n = Math.max(1, Math.floor(x.length / cols)), top = [], low = [];
  let peak = 1e-6;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  for (let i = 0; i < cols; i++) {
    let lo = 0, hi = 0;
    for (let j = i * n, e = Math.min(x.length, j + n); j < e; j++) { lo = Math.min(lo, x[j]); hi = Math.max(hi, x[j]); }
    top.push(`${i},${(50 - (48 * hi) / peak).toFixed(1)}`); low.push(`${i},${(50 - (48 * lo) / peak).toFixed(1)}`);
  }
  return `<svg class="${cls}" viewBox="0 0 ${cols - 1} 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="${top.join(" ")} ${low.reverse().join(" ")}"/></svg>`;
}

// a recording's small player: play, the waveform (click to seek), its length
export function mini(el, x, sr, url) {
  const dur = x.length / sr;
  el.classList.add("sp-mini");
  el.innerHTML = `<audio preload="auto"></audio><button type="button" class="sp-play" aria-label="Play the recording">${ICON}</button>`
    + `<div class="sp-wave">${wave(x, 240)}${wave(x, 240, "sp-played")}</div><span>${dur.toFixed(1)} s</span>`;
  const audio = el.querySelector("audio"), played = el.querySelector(".sp-played"), box = el.querySelector(".sp-wave");
  audio.src = url; exclusive(audio);
  let raf = 0;
  const paint = () => {
    played.style.clipPath = `inset(0 ${100 - 100 * clamp(audio.currentTime / dur, 0, 1)}% 0 0)`;
    if (!audio.paused) raf = requestAnimationFrame(paint);
  };
  for (const ev of ["play", "pause", "ended", "seeked"]) audio.addEventListener(ev, () => {
    if (ev === "ended") audio.currentTime = 0;
    el.classList.toggle("playing", !audio.paused); cancelAnimationFrame(raf); paint();
  });
  el.querySelector(".sp-play").onclick = () => (audio.paused ? play(audio) : audio.pause());
  box.onclick = (e) => { const r = box.getBoundingClientRect(); audio.currentTime = dur * clamp((e.clientX - r.left) / r.width, 0, 1); play(audio); };
  return audio;
}

// wideband spectrogram (8 ms Hann, 2.5 ms hop, pre-emphasised, 55 dB below its loudest cell), 0 to sr/2 on a
// linear axis, as a PNG whose alpha is the level: the page inks it through a mask in either colour scheme
async function spectrogram(x, sr) {
  const n = Math.round(0.008 * sr), N = 1 << Math.ceil(Math.log2(n)), hop = Math.floor(sr / 400), bins = n / 2 + 1, h = n / 2;
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = i ? x[i] - 0.97 * x[i - 1] : x[0];
  const frames = 1 + Math.floor(y.length / hop), db = new Float32Array(frames * bins), re = new Float64Array(N), im = new Float64Array(N);
  const win = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  const at = (i) => { const L = y.length; i = Math.abs(i); return L > 1 ? y[i >= L ? Math.max(0, 2 * L - 2 - i) : i] : y[0] || 0; };  // reflect
  let top = -Infinity;
  for (let f = 0; f < frames; f++) {
    if (f % 2000 === 1999) await new Promise((r) => setTimeout(r));  // the page stays live on long files
    re.fill(0); im.fill(0);
    for (let i = 0; i < n; i++) re[i] = at(f * hop - h + i) * win[i];
    fft(re, im);
    for (let k = 0; k < bins; k++) { const v = 10 * Math.log10(Math.max(re[k] * re[k] + im[k] * im[k], 1e-10)); db[f * bins + k] = v; if (v > top) top = v; }
  }
  top = Math.max(top, -45);  // digital silence (the -100 dB floor) stays blank
  const cv = document.createElement("canvas");
  cv.width = frames; cv.height = bins;
  const g = cv.getContext("2d"), img = g.createImageData(frames, bins);
  for (let f = 0; f < frames; f++) for (let k = 0; k < bins; k++) {
    const level = clamp((db[f * bins + k] - top) / 55 + 1, 0, 1);
    img.data[((bins - 1 - k) * frames + f) * 4 + 3] = Math.round(255 * level ** 1.4);
  }
  g.putImageData(img, 0, 0);
  return URL.createObjectURL(await new Promise((r) => cv.toBlob(r)));
}

const HELP = '<dl class="sp-help" hidden>'
  + "<dt><kbd>Space</kbd></dt><dd>play or pause; the selection, if any</dd>"
  + "<dt>click a word, phone or pause</dt><dd>hear and select it</dd>"
  + "<dt>drag the waveform or spectrogram</dt><dd>select; a click clears</dd>"
  + "<dt><kbd>Shift</kbd> click</dt><dd>select from the last click</dd>"
  + "<dt>drag the ruler</dt><dd>scrub</dd>"
  + "<dt>drag the overview</dt><dd>move the window</dd>"
  + "<dt>swipe or pinch on the tracks</dt><dd>zoom in or out</dd>"
  + "<dt>the <kbd>&minus;</kbd> <kbd>+</kbd> buttons</dt><dd>fewer, more seconds in the window</dd>"
  + "<dt><kbd>I</kbd></dt><dd>zoom in: a shorter window</dd>"
  + "<dt><kbd>O</kbd></dt><dd>zoom out: a longer window</dd>"
  + "<dt><kbd>A</kbd></dt><dd>show all; again, the window</dd>"
  + "<dt><kbd>N</kbd></dt><dd>zoom to the selection</dd></dl>";

let current = null;  // the player the keys go to
const urls = [];  // the last player's object URLs, let go with it

// el: the container; d: {x (mono), sr, dur, name, words: [{label, word (label without its punctuation), s, e, ipa}],
// phones: [{label (IPA, "" a pause), s, e}], hasPhones, textGrid, source}. Without a phone tier (hasPhones false)
// phones holds only the pauses, drawn in the word tier, and no phones show under the words.
export async function player(el, d) {
  const { x, sr, dur, words, phones, hasPhones, extra = [] } = d, eps = 1e-6;
  const order = d.order ?? ["w", ...(hasPhones ? ["p"] : []), ...extra.map((_, i) => `x${i}`)];
  for (const u of urls.splice(0)) URL.revokeObjectURL(u);
  const kinds = { w: [], p: [], g: [] }, xkeys = extra.map((_, i) => `x${i}`), xname = Object.fromEntries(extra.map((t, i) => [`x${i}`, t.name]));
  extra.forEach((t, i) => { kinds[`x${i}`] = t.cells.map((c) => ({ k: `x${i}`, s: c.s, e: c.e, label: c.label, els: [] })); });
  for (const w of words) kinds.w.push({ k: "w", s: w.s, e: w.e, label: w.label, ipa: w.ipa, els: [] });
  for (const p of phones) kinds[p.label ? "p" : "g"].push({ k: p.label ? "p" : "g", s: p.s, e: p.e, label: p.label, els: [] });
  const ref = (g) => `data-k="${g.k}" data-i="${kinds[g.k].indexOf(g)}"`;
  const pos = (g) => `left:${(100 * g.s) / dur}%;width:${(100 * (g.e - g.s)) / dur}%`;

  // the text as typed, each word over its phones (with the word's punctuation), pauses between words to length
  let read = "", pi = 0;
  kinds.w.forEach((w, i) => {
    const gap = i && kinds.g.find((g) => g.s >= kinds.w[i - 1].e - eps && g.e <= w.s + eps);
    if (gap) { const ms = Math.round(1000 * (gap.e - gap.s)); read += `<span class="sp-g" ${ref(gap)} style="--w:${Math.min(64, 6 + ms / 8).toFixed(0)}px"><i></i><small>${ms} ms</small></span>`; }
    const own = [];
    while (pi < kinds.p.length && kinds.p[pi].s < w.e - eps) own.push(kinds.p[pi++]);
    const k = words[i].label.indexOf(words[i].word), pre = k > 0 ? words[i].label.slice(0, k) : "", post = k >= 0 ? words[i].label.slice(k + words[i].word.length) : "";
    read += `<span class="sp-w" ${ref(w)}><span class="sp-wt">${esc(w.label)}</span>${hasPhones ? `<span class="sp-wp">${esc(pre)}${own.map((p) => `<i ${ref(p)}>${esc(p.label)}</i>`).join("")}${esc(post)}</span>` : ""}</span>`;
  });
  const cell = (g) => `<div class="sp-seg${g.k === "g" ? " gap" : ""}" ${ref(g)} style="${pos(g)}"><span>${esc(g.label)}</span></div>`;
  const bounds = [...new Set(kinds.w.flatMap((w) => [w.s, w.e]))].map((t) => `<i style="left:${(100 * t) / dur}%"></i>`).join("");
  const khz = [];
  for (let k = 2; k <= (sr - 1) / 2000; k += 2) khz.push(`<span style="top:${(100 - (100 * k) / (sr / 2000)).toFixed(1)}%">${k}</span>`);
  const ms = kinds.g.filter((g) => g.s > eps && g.e < dur - eps).map((g) => 1000 * (g.e - g.s));
  const pct = (q) => { const s = [...ms].sort((a, b) => a - b), i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
  const spread = ms.length > 1 ? `· ${pct(0.05).toFixed(0)}&ndash;${pct(0.95).toFixed(0)} ms` : ms.length ? `· ${ms[0].toFixed(0)} ms` : "";
  const wavUrl = URL.createObjectURL(new Blob([encodeWav(x, sr)], { type: "audio/wav" }));
  const tgUrl = URL.createObjectURL(new Blob([d.textGrid], { type: "text/plain" }));
  urls.push(wavUrl, tgUrl);
  const speeds = [0.5, 0.75, 1].map((r) => `<button type="button" data-rate="${r}"${r === 1 ? ' class="on"' : ""}>${r}&times;</button>`).join("");
  el.innerHTML = `<div class="sp" tabindex="0" aria-label="Alignment player">`
    + `<audio preload="auto" src="${wavUrl}"></audio><audio class="sp-clip"></audio>`
    + `<div class="sp-bar"><button type="button" class="sp-play" aria-label="Play or pause">${ICON}</button>`
    + `<div class="sp-clock"><b>0.00</b><span>/ ${dur.toFixed(2)} s</span></div><div class="sp-grow"></div>`
    + `<div class="sp-set" role="group" aria-label="Speed">${speeds}</div>`
    + '<div class="sp-set" role="group" aria-label="Zoom"><button type="button" data-zoom="fit" data-key="a" aria-label="Show all">fit</button>'
    + '<button type="button" data-zoom="in" data-key="i" aria-label="Fewer seconds: a shorter window, zoom in">&minus;</button>'
    + '<button type="button" data-zoom="win" aria-label="A window that turns like a page"></button>'
    + '<button type="button" data-zoom="out" data-key="o" aria-label="More seconds: a longer window, zoom out">+</button></div>'
    + `<button type="button" class="sp-ask" aria-label="Keys and mouse">?</button>${HELP}</div>`
    + `<div class="sp-read" data-size="${words.length <= 40 ? "m" : "s"}">${read}</div>`
    + `<div class="sp-over"><div class="sp-win"></div>${wave(x, 800)}<i></i></div>`
    + '<div class="sp-scope"><div class="sp-axis"><div class="sp-ax-ruler">s</div><div class="sp-ax-wave"></div>'
    + `<div class="sp-ax-spec">${khz.join("")}<em>kHz</em></div>${order.map((k) => k === "w" ? `<div class="sp-ax-words">${esc(d.wordName)}</div>` : k === "p" ? `<div class="sp-ax-phones">${esc(d.phoneName)}</div>` : `<div class="sp-ax-x">${esc(xname[k])}</div>`).join("")}</div>`
    + '<div class="sp-scroll"><div class="sp-lane"><div class="sp-ruler"></div>'
    + `<div class="sp-seek"><div class="sp-wave">${wave(x, Math.min(300 * Math.max(1, Math.round(dur)), 12000))}</div>`
    + `<div class="sp-spec"><div></div></div><div class="sp-bounds">${bounds}</div><div class="sp-band"></div><div class="sp-sel" hidden></div></div>`
    + order.map((k) => k === "w" ? `<div class="sp-tier sp-words">${(hasPhones ? kinds.w : [...kinds.w, ...kinds.g].sort((a, b) => a.s - b.s)).map(cell).join("")}</div>`
      : k === "p" ? `<div class="sp-tier sp-phones">${[...kinds.p, ...kinds.g].sort((a, b) => a.s - b.s).map(cell).join("")}</div>`
      : `<div class="sp-tier sp-extra">${kinds[k].map(cell).join("")}</div>`).join("")
    + '<div class="sp-hover"><span></span></div><div class="sp-cursor"></div></div></div></div>'
    + '<div class="sp-info"></div>'
    + `<div class="sp-foot"><dl><div title="pauses inside the recording; 5th&ndash;95th percentile of their lengths"><dt>pauses</dt><dd>${ms.length} <small>${spread}</small></dd></div></dl>`
    + `<div class="sp-grow"></div><a class="sp-get" href="${wavUrl}" download="${esc(d.name)}.wav">wav</a>`
    + `<a class="sp-get" href="${tgUrl}" download="${esc(d.name)}.TextGrid">TextGrid</a></div>`
    + `<p class="sp-source">${esc(d.source)}</p></div>`;

  const box = el.firstChild, $ = (s) => box.querySelector(s);
  for (const e of box.querySelectorAll("[data-k]")) { const g = kinds[e.dataset.k][+e.dataset.i]; g.els.push(e); e.g = g; }
  const audio = $("audio"), clip = $(".sp-clip"), scroll = $(".sp-scroll"), lane = $(".sp-lane"), readEl = $(".sp-read");
  const info = $(".sp-info"), ruler = $(".sp-ruler"), clock = $(".sp-clock b"), band = $(".sp-band"), hover = $(".sp-hover");
  const over = $(".sp-over"), win = $(".sp-win"), help = $(".sp-help"), chosen = $(".sp-sel"), lines = box.querySelectorAll(".sp-cursor, .sp-over i");
  const fitB = $('[data-zoom="fit"]'), pane = $('[data-zoom="win"]');
  exclusive(audio); exclusive(clip);
  spectrogram(x, sr).then((u) => { urls.push(u); $(".sp-spec div").style.setProperty("--spec", `url(${u})`); });

  const now = { w: -1, p: -1, g: -1 };
  let alone = null, hot = null, shown = "", under = [];
  const sizes = WINDOWS.filter((s, k) => !k || s < dur);
  let size = 0, whole = false, fitted = 0, follow = true, left = 0, grab = 0, sel = null, from = NaN, anchor = null, resume = false, raf = 0;

  const at = (list, t) => {  // the item of a sorted list at time t, or -1
    let lo = 0, hi = list.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (t < list[m].s) hi = m - 1; else if (t >= list[m].e) lo = m + 1; else return m; }
    return -1;
  };
  const time = () => (clip.paused || !alone ? audio.currentTime : Math.min(alone.s + clip.currentTime, alone.e - 1e-3));
  const inView = () => { const px = (lane.clientWidth * time()) / dur; return px >= scroll.scrollLeft && px <= scroll.scrollLeft + scroll.clientWidth; };

  // the selection: made of cells (their cells and phones marked), or a dragged time span (none marked)
  const choose = (s, tier = null) => {
    sel = s; chosen.hidden = !sel;
    box.classList.toggle("selecting", !!sel);
    const ipaToo = tier?.matches(".sp-phones");
    for (const list of Object.values(kinds)) for (const g of list) for (const e of g.els)
      e.classList.toggle("sel", !!tier && g.s >= sel.s - 1e-3 && g.e <= sel.e + 1e-3 && (tier.contains(e) || (ipaToo && !!e.closest(".sp-wp"))));
    if (sel) { chosen.style.left = `${(100 * sel.s) / dur}%`; chosen.style.width = `${(100 * (sel.e - sel.s)) / dur}%`; }
  };
  const mark = (k, t) => {
    const list = kinds[k], i = at(list, t);
    if (now[k] !== i) {
      if (now[k] >= 0) for (const e of list[now[k]].els) e.classList.remove("now");
      if (i >= 0) for (const e of list[i].els) e.classList.add("now");
      now[k] = i;
    }
    if (i >= 0) { const g = list[i], p = clamp((t - g.s) / (g.e - g.s), 0, 1); for (const e of g.els) e.style.setProperty("--p", `${100 * p}%`); }
    return list[i];
  };
  const field = (name, g, cls, extra = "") => `<div><span>${name}</span>` + (g
    ? `<b class="${cls}">${esc(g.label) || "&#8203;"}</b>${extra}<u>${g.s.toFixed(2)}&ndash;${g.e.toFixed(2)} s &middot; ${Math.round(1000 * (g.e - g.s))} ms</u>`
    : `<b class="${cls}">&mdash;</b>`) + "</div>";
  const inspect = () => {  // under the pointer, else under the playhead
    const [word, phone, gap] = under, hx = hot && xname[hot.k] ? hot : null, w = hot?.k === "w" ? hot : word, pg = hot && hot.k !== "w" && !hx ? hot : phone || gap;
    const html = field("word", w, "serif", w?.ipa ? `<i>/${esc(w.ipa)}/</i>` : "") + field(pg && !pg.label || !hasPhones ? "pause" : "phone", pg, "ipa") + (hx ? field(esc(xname[hx.k]), hx, "serif") : "");
    if (html !== shown) info.innerHTML = shown = html;
  };
  const paint = (ev) => {
    if (ev === "play" || ev === "seeking") follow = true;
    const t = clamp(time(), 0, dur), xp = `${(100 * t) / dur}%`;
    for (const l of lines) l.style.left = xp;
    clock.textContent = t.toFixed(2);
    under = ["w", "p", "g"].map((k) => mark(k, t));
    for (const k of xkeys) mark(k, t);
    const [word] = under;
    for (const g of kinds.w) g.els[0].classList.toggle("read", t >= g.e);
    band.style.opacity = word ? 1 : 0;
    if (word) { band.style.left = `${(100 * word.s) / dur}%`; band.style.width = `${(100 * (word.e - word.s)) / dur}%`; }
    inspect();
    if (follow && !inView()) scroll.scrollLeft = (lane.clientWidth * t) / dur - 0.05 * scroll.clientWidth;
    else follow = inView();
    if (audio.paused || !word) return;
    const e = word.els[0], top = e.offsetTop - readEl.offsetTop;  // a long text scrolls with the reading
    if (top < readEl.scrollTop || top + e.offsetHeight > readEl.scrollTop + readEl.clientHeight) readEl.scrollTop = top - e.offsetHeight;
  };
  const timeAt = (e) => {  // within the view: a drag past its edge turns no page
    const r = lane.getBoundingClientRect(), v = scroll.getBoundingClientRect();
    return clamp((dur * (clamp(e.clientX, v.left, v.right - 1) - r.left)) / r.width, 0, dur);
  };
  const sync = () => {  // the overview's window is the view
    left = scroll.scrollLeft / lane.clientWidth;
    win.style.left = `${100 * left}%`; win.style.width = `${(100 * scroll.clientWidth) / lane.clientWidth}%`;
  };
  const pan = (e) => { const r = over.getBoundingClientRect(); scroll.scrollLeft = (lane.clientWidth * (e.clientX - r.left - grab)) / r.width; };

  // labels show only where they read well, 3 px clear of both boundaries: a phone at full size or not at all; a
  // word shrinks to fit, down to 5/8
  const segs = [...lane.querySelectorAll(".sp-seg")];
  let widths = [];
  const layout = () => {
    sync();
    const px = lane.clientWidth / dur;
    segs.forEach((e, i) => {
      const scale = Math.min(1, ((e.g.e - e.g.s) * px - 7) / widths[i]), fits = scale >= (e.g.k === "w" ? 0.625 : 1);
      e.classList.toggle("tight", !fits);
      e.style.fontSize = fits && scale < 1 ? `${100 * scale}%` : "";
    });
    const major = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 30].find((s) => s * px >= 64) || 60, places = major < 0.1 ? 2 : major < 1 ? 1 : 0;
    let html = "";
    for (let i = 0; (i * major) / 5 < dur; i++) {
      const t = (i * major) / 5, xp = (100 * t) / dur;
      html += i % 5 ? `<i style="left:${xp}%"></i>` : `<span style="left:${xp}%">${t.toFixed(places)}</span>`;
    }
    ruler.innerHTML = html;
  };
  const measure = () => {
    for (const e of segs) { e.classList.remove("tight"); e.style.fontSize = ""; }
    widths = segs.map((e) => e.firstChild.offsetWidth);
    layout();
  };
  const view = () => {  // the whole, or a window that turns like a page
    const w = scroll.clientWidth, off = inView() ? (lane.clientWidth * time()) / dur - scroll.scrollLeft : w / 2;
    const anchorAt = (scroll.scrollLeft + off) / lane.clientWidth, secs = fitted || sizes[size];
    lane.style.width = whole ? "100%" : `${100 * Math.max(1, dur / secs)}%`;
    scroll.scrollLeft = anchorAt * lane.clientWidth - off;
    fitB.classList.toggle("on", whole); pane.classList.toggle("on", !whole);
    pane.textContent = `${fitted ? secs.toFixed(secs < 10 ? 2 : 1) : secs} s`;
    layout();
  };
  const zooms = {  // − a shorter window, + a longer one; + past the longest shows the whole, − from the whole the window
    in() { if (whole) whole = false; else size = Math.max(0, size - 1); },
    out() { if (size + 1 < sizes.length && !whole) size++; else whole = true; },
    win() { whole = false; },
    fit() { whole = !whole; },
  };

  // a span heard alone: a sound of its own, cut from the 16-bit wav, so it ends where the span does
  const pcm = encodeWav(x, sr);
  const solo = (g, rest) => {
    const a = clamp(Math.round(g.s * sr), 0, x.length), b = clamp(Math.round(g.e * sr), a, x.length);
    const wav = new Uint8Array(44 + 2 * (b - a));
    wav.set(new Uint8Array(pcm, 0, 44)); wav.set(new Uint8Array(pcm, 44 + 2 * a, 2 * (b - a)), 44);
    const dv = new DataView(wav.buffer); dv.setUint32(4, 36 + 2 * (b - a), true); dv.setUint32(40, 2 * (b - a), true);
    if (clip.src) URL.revokeObjectURL(clip.src);
    alone = g;
    clip.src = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
    clip.playbackRate = audio.playbackRate; clip.dataset.s = g.s; clip.dataset.e = g.e;
    audio.pause(); audio.currentTime = rest;
    play(clip);
  };
  const sp = {
    toggle() {
      if (!clip.paused) return clip.pause();
      if (!audio.paused) return audio.pause();
      if (sel) return solo(sel, sel.s);
      if (audio.currentTime >= dur - 0.02) audio.currentTime = 0;
      play(audio);
    },
    span(e, ev) {  // a cell is heard and selected; Shift selects from the last one
      const g = e.g;
      if (ev.shiftKey && anchor) {
        choose({ s: Math.min(anchor.s, g.s), e: Math.max(anchor.e, g.e) }, anchor.tier);
        clip.pause(); audio.pause(); audio.currentTime = sel.s;
        return paint();
      }
      const tier = e.closest(".sp-tier") || $(g.k === "w" || !hasPhones ? ".sp-words" : ".sp-phones");
      anchor = { s: g.s, e: g.e, tier }; from = g.s;
      choose(anchor, tier);
      solo(g, g.e - 1e-3);
    },
    from(ev) {  // a click between the typed words plays on from the next one
      const next = [...readEl.querySelectorAll(".sp-w, .sp-g")].find((e) => {
        const r = (e.querySelector(".sp-wt") || e).getBoundingClientRect();
        return r.top > ev.clientY || (r.bottom >= ev.clientY && r.left >= ev.clientX);
      });
      if (!next) return;
      choose(null); clip.pause(); audio.currentTime = next.g.s; play(audio);
    },
    fill() {  // zoom to the selection
      if (!sel) return;
      fitted = Math.max(0.1, sel.e - sel.s); whole = false; view();
      scroll.scrollLeft = (lane.clientWidth * sel.s) / dur;
    },
    point(e) {  // the cell under the pointer
      const g = e?.g;
      if (g === hot) return;
      if (hot) for (const o of hot.els) o.classList.remove("hot");
      hot = g;
      if (hot) for (const o of hot.els) o.classList.add("hot");
      inspect();
    },
    // a press places the playhead; a drag over the tracks of 3 px and 20 ms or more selects; Shift selects from
    // the press before
    scrub(ev, press, onRuler) {
      clip.pause();
      const t = timeAt(ev);
      if (onRuler) from = NaN; else if (press && !ev.shiftKey) from = t;
      if (press) resume = !audio.paused;
      const far = Math.abs(t - from) >= Math.max(0.02, (3 * dur) / lane.clientWidth);
      choose(far ? { s: Math.min(from, t), e: Math.max(from, t) } : null);
      if (sel) audio.pause(); else if (resume) play(audio);
      audio.currentTime = sel ? sel.s : t;
      paint();
    },
    help(on) { help.hidden = on === undefined ? !help.hidden : !on; },
  };
  box.sp = sp;

  // events, on the player's own parts
  $(".sp-play").onclick = () => sp.toggle();
  for (const b of box.querySelectorAll("[data-rate]")) b.onclick = () => {
    audio.playbackRate = clip.playbackRate = +b.dataset.rate;
    for (const o of box.querySelectorAll("[data-rate]")) o.classList.toggle("on", o === b);
  };
  for (const b of box.querySelectorAll("[data-zoom]")) {
    b.title = b.getAttribute("aria-label") + (b.dataset.key ? ` (${b.dataset.key.toUpperCase()})` : "");
    b.onclick = () => { fitted = 0; zooms[b.dataset.zoom](); view(); };
  }
  $(".sp-ask").onclick = () => sp.help();
  const edge = (e, ev) => { const r = e.getBoundingClientRect(), pad = parseFloat(getComputedStyle(e).paddingLeft); return ev.clientX < r.left + pad || ev.clientX > r.right - pad; };
  box.addEventListener("click", (ev) => {
    const e = ev.target.closest("[data-k]");
    if (e) return e.matches(".sp-w") && edge(e, ev) ? sp.from(ev) : sp.span(e, ev);
    if (ev.target.closest(".sp-read")) sp.from(ev);
  });
  box.addEventListener("mouseover", (ev) => sp.point(ev.target.closest("[data-k]")));
  lane.addEventListener("mousemove", (ev) => { const t = timeAt(ev); hover.style.left = `${(100 * t) / dur}%`; hover.firstChild.textContent = t.toFixed(2); });
  scroll.addEventListener("scroll", () => { sync(); follow = inView(); });
  for (const part of [$(".sp-seek"), ruler, over]) {
    part.addEventListener("pointerdown", (ev) => {
      part.setPointerCapture(ev.pointerId); ev.preventDefault();
      box.focus({ preventScroll: true }); current = box;
      box.classList.toggle("scrubbing", part !== over);
      if (part === over) {
        const r = win.getBoundingClientRect();
        grab = ev.clientX >= r.left && ev.clientX <= r.right ? ev.clientX - r.left : r.width / 2;
        pan(ev);
      } else sp.scrub(ev, true, part === ruler);
    });
    part.addEventListener("pointermove", (ev) => { if (part.hasPointerCapture(ev.pointerId)) part === over ? pan(ev) : sp.scrub(ev); });
  }
  for (const end of ["pointerup", "pointercancel"]) box.addEventListener(end, () => box.classList.remove("scrubbing"));
  scroll.addEventListener("wheel", (ev) => {  // up or down, or a pinch: a shorter or longer window
    if (Math.abs(ev.deltaY) <= Math.abs(ev.deltaX)) return;
    ev.preventDefault();
    const secs = whole ? dur : fitted || sizes[size];
    fitted = Math.min(dur, Math.max(0.1, secs * Math.exp(ev.deltaY * 0.005))); whole = false; view();
  }, { passive: false });
  box.addEventListener("focusin", () => { current = box; });
  for (const a of [audio, clip]) for (const ev of ["play", "pause", "ended", "seeking", "seeked"]) a.addEventListener(ev, () => {
    if (ev === "ended" && a === audio) audio.currentTime = 0;  // played to the end: back to the start
    box.classList.toggle("playing", !audio.paused || !clip.paused);
    if (ev === "play") {
      cancelAnimationFrame(raf);
      const tick = () => { paint(); if (!a.paused && a.isConnected) raf = requestAnimationFrame(tick); };
      raf = requestAnimationFrame(tick);
    }
    paint(ev);
  });
  new ResizeObserver(() => { scroll.scrollLeft = left * lane.clientWidth; layout(); }).observe(scroll);

  measure();
  document.fonts?.ready.then(() => box.isConnected && measure());
  // the window opens at the length nearest 180 px/s and 2 s or more; a recording of little more than that whole
  const ideal = Math.max(2, scroll.clientWidth / 180), near = (list) => list.reduce((a, b) => (Math.abs(Math.log(b / ideal)) < Math.abs(Math.log(a / ideal)) ? b : a));
  size = sizes.indexOf(near(sizes)); whole = dur < 1.5 * near(WINDOWS);
  view(); scroll.scrollLeft = 0;
  current = box;
  paint();
  if (box.getBoundingClientRect().top > innerHeight) box.scrollIntoView({ behavior: "smooth" });
  return box;
}

// the keys go to the last player used
document.addEventListener("keydown", (e) => {
  const el = e.target;
  if (e.altKey || e.ctrlKey || e.metaKey || !current?.isConnected) return;
  if (e.key === "Escape") return current.sp.help(false);
  const mine = current.contains(el), k = e.key.toLowerCase();
  if (k === "?" && mine) { e.preventDefault(); return current.sp.help(); }
  const b = mine && (k === "n" || current.querySelector(`[data-key="${CSS.escape(k)}"]`));
  if (b) { e.preventDefault(); return b === true ? current.sp.fill() : b.click(); }
  if (el.closest("input, textarea, select, [contenteditable]")) return;
  if (el.closest("button, a, label") && !mine) return;
  if (e.code !== "Space") return;
  e.preventDefault();
  current.sp.toggle();
});
document.addEventListener("pointerdown", (e) => { if (!e.target.closest?.(".sp-help, .sp-ask")) current?.sp.help(false); });
