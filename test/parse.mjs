// The TextGrid reader on the fixtures (long, short, UTF-16 LE/BE, TextTiers skipped) and the example, and the
// writer read back.   node test/parse.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeText, parseTextGrid, textGrid } from "../js/textgrid.js";

const here = (p) => new URL(p, import.meta.url);
const read = (p) => { const b = readFileSync(here(p)); return parseTextGrid(decodeText(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); };
const iv = (tier) => tier.intervals.map(({ s, e, label }) => [s, e, label]);
let n = 0;
const test = (name, f) => { f(); n++; console.log(`ok   ${name}`); };

test("long format: labels with quotes and digits, two tiers", () => {
  const tg = read("fixtures/long.TextGrid");
  assert.equal(tg.xmin, 0); assert.equal(tg.xmax, 1.5);
  assert.deepEqual(tg.tiers.map((t) => [t.name, t.xmin, t.xmax]), [["words", 0, 1.5], ["phones", 0, 1.5]]);
  assert.deepEqual(iv(tg.tiers[0]), [[0, 0.2, ""], [0.2, 0.7, 'say "hi"'], [0.7, 1.3, "item [2]: 3"], [1.3, 1.5, "sil"]]);
  assert.deepEqual(iv(tg.tiers[1]), [[0, 0.2, "sil"], [0.2, 0.45, "S"], [0.45, 1.5, "EY1"]]);
});
test("short format: a TextTier skipped", () => {
  const tg = read("fixtures/short.TextGrid");
  assert.deepEqual(tg.tiers.map((t) => t.name), ["Word", "phones"]);
  assert.deepEqual(iv(tg.tiers[0]), [[0, 0.75, "hello"], [0.75, 1.5, "world"]]);
  assert.deepEqual(iv(tg.tiers[1]), [[0, 1.5, "h"]]);
});
for (const e of ["le", "be"]) test(`UTF-16 ${e.toUpperCase()} with BOM, CRLF: non-ASCII names and labels, a TextTier skipped`, () => {
  const tg = read(`fixtures/utf16${e}.TextGrid`);
  assert.equal(tg.xmax, 0.9);
  assert.deepEqual(tg.tiers.map((t) => t.name), ["Wörter", "segments"]);
  assert.deepEqual(iv(tg.tiers[0]), [[0, 0.4, "straße"], [0.4, 0.9, "日本"]]);
  assert.deepEqual(iv(tg.tiers[1]), [[0, 0.4, "ʃ"], [0.4, 0.9, "ɑː"]]);
});
test("UTF-8 with BOM; Windows-1252 when not UTF-8", () => {
  const text = readFileSync(here("fixtures/short.TextGrid"), "utf8").replace('"hello"', '"héllo"');
  const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from(text, "utf8")]);
  assert.equal(parseTextGrid(decodeText(bom.buffer)).tiers[0].intervals[0].label, "héllo");
  const latin = Uint8Array.from(Buffer.from(text, "latin1"));
  assert.equal(parseTextGrid(decodeText(latin.buffer)).tiers[0].intervals[0].label, "héllo");
});
test("no tiers; malformed input throws", () => {
  assert.deepEqual(parseTextGrid('File type = "ooTextFile"\nObject class = "TextGrid"\nxmin = 0\nxmax = 2\ntiers? <absent>\n').tiers, []);
  assert.throws(() => parseTextGrid("hello"), /Not a Praat TextGrid/);
  assert.throws(() => parseTextGrid('File type = "ooTextFile"\nObject class = "Pitch 1"\n'), /object class/);
  assert.throws(() => parseTextGrid(readFileSync(here("fixtures/long.TextGrid"), "utf8").split("\n").slice(0, 30).join("\n")), /missing/);
});
test("the example: 30 words and 104 phones over 8.44 s", () => {
  const tg = read("../examples/female-7850.TextGrid");
  assert.equal(tg.xmax, 8.44);
  assert.deepEqual(tg.tiers.map((t) => t.name), ["words", "phones"]);
  assert.equal(tg.tiers[0].intervals.filter((v) => v.label).length, 30);
  assert.equal(tg.tiers[1].intervals.filter((v) => v.label).length, 104);
  for (const t of tg.tiers) t.intervals.forEach((v, i) => assert.equal(v.s, i ? t.intervals[i - 1].e : 0));
});
test("the writer, read back", () => {
  const items = [{ text: 'a "b"', start: 0.1, end: 0.5 }, { text: "ʃ", start: 0.5, end: 0.8 }];
  const tg = parseTextGrid(textGrid(1, [{ name: "words", items }, { name: "phones", items: [] }]));
  assert.deepEqual(iv(tg.tiers[0]), [[0, 0.1, ""], [0.1, 0.5, 'a "b"'], [0.5, 0.8, "ʃ"], [0.8, 1, ""]]);
  assert.deepEqual(iv(tg.tiers[1]), [[0, 1, ""]]);
  const ex = readFileSync(here("../examples/female-7850.TextGrid"), "utf8"), back = parseTextGrid(ex);
  const again = textGrid(back.xmax, back.tiers.map((t) => ({ name: t.name, items: t.intervals.filter((v) => v.label).map((v) => ({ text: v.label, start: v.s, end: v.e })) })));
  assert.equal(again, ex);
});
console.log(`\n${n} tests passed`);
