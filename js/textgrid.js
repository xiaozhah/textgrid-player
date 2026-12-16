// Praat TextGrid in and out. Reading: the long ("item [1]:", "intervals [1]:") and short text formats, UTF-8 or
// UTF-16 with a byte-order mark; IntervalTiers kept, TextTiers skipped. Writing: the long format.

// bytes -> text: UTF-16 by its byte-order mark, else UTF-8 (a leading BOM dropped), else Windows-1252
export function decodeText(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(b); } catch { return new TextDecoder("windows-1252").decode(b); }
}

// Both formats are the same sequence of numbers, strings and flags; the long one only adds labels ("xmin =",
// "item [2]:", "intervals: size =") and Praat allows "!" comments. Labels are words and bracketed indices, read
// whole so that their digits never pass for numbers.
const TOKEN = /"((?:[^"]|"")*)"|<(\w+)>|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)|![^\n]*|\[[^\]\n]*\]|[A-Za-z_][\w?]*\??|\S/g;

// text -> {xmin, xmax, tiers: [{name, xmin, xmax, intervals: [{s, e, label}]}]}; throws on anything else
export function parseTextGrid(text) {
  const toks = [];
  for (const m of text.matchAll(TOKEN)) {
    if (m[1] !== undefined) toks.push({ str: m[1].replace(/""/g, '"') });
    else if (m[2] !== undefined) toks.push({ flag: m[2] });
    else if (m[3] !== undefined) toks.push({ num: Number(m[3]) });
  }
  let i = 0;
  const fail = (what) => { throw new Error(`Not a Praat TextGrid in text format: ${what}`); };
  const string = (what) => { const t = toks[i++]; if (t?.str === undefined) fail(`${what} missing`); return t.str; };
  const number = (what) => { const t = toks[i++]; if (t?.num === undefined || !Number.isFinite(t.num)) fail(`${what} missing`); return t.num; };
  if (!string("file type").startsWith("ooTextFile")) fail("file type");
  if (string("object class") !== "TextGrid") fail("object class");
  const xmin = number("xmin"), xmax = number("xmax"), tiers = [];
  const flag = toks[i++]?.flag;
  if (flag === "absent") return { xmin, xmax, tiers };
  if (flag !== "exists") fail("tiers? <exists>");
  const n = number("number of tiers");
  for (let k = 0; k < n; k++) {
    const cls = string(`tier ${k + 1} class`), name = string(`tier ${k + 1} name`), a = number(`tier ${k + 1} xmin`), b = number(`tier ${k + 1} xmax`), m = number(`tier ${k + 1} size`);
    if (cls === "TextTier") { for (let j = 0; j < m; j++) { number("point time"); string("point mark"); } continue; }
    if (cls !== "IntervalTier") fail(`tier class "${cls}"`);
    const intervals = [];
    for (let j = 0; j < m; j++) {
      const s = number(`interval ${j + 1} xmin`), e = number(`interval ${j + 1} xmax`), label = string(`interval ${j + 1} text`);
      intervals.push({ s, e, label });
    }
    tiers.push({ name, xmin: a, xmax: b, intervals });
  }
  return { xmin, xmax, tiers };
}

const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
const num = (x) => String(Math.round(x * 1e6) / 1e6);

// tiers [{name, items: [{text, start, end}]}] -> TextGrid text; gaps become empty intervals
export function textGrid(xmax, tiers) {
  const out = ['File type = "ooTextFile"', 'Object class = "TextGrid"', "", "xmin = 0", `xmax = ${num(xmax)}`, "tiers? <exists>", `size = ${tiers.length}`, "item []:"];
  tiers.forEach((tier, k) => {
    const iv = [];
    let t = 0;
    for (const it of tier.items) {
      if (it.start > t) iv.push([t, it.start, ""]);
      iv.push([it.start, it.end, it.text]); t = it.end;
    }
    if (t < xmax) iv.push([t, xmax, ""]);
    out.push(`    item [${k + 1}]:`, '        class = "IntervalTier"', `        name = ${q(tier.name)}`, "        xmin = 0", `        xmax = ${num(xmax)}`, `        intervals: size = ${iv.length}`);
    iv.forEach(([a, b, s], i) => out.push(`        intervals [${i + 1}]:`, `            xmin = ${num(a)}`, `            xmax = ${num(b)}`, `            text = ${q(s)}`));
  });
  return out.join("\n") + "\n";
}
