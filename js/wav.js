// WAV files read and written as the training pipeline reads them (soundfile): integer samples divided by
// 2^(bits - 1), channels averaged. The page reads a WAV itself rather than through the browser's decoder, whose
// sample values can differ in the last bits.

// ArrayBuffer -> {sr, samples: Float32Array mono}, or null when not a PCM (8 to 32-bit integer, 32-bit float) WAV
export function parseWav(buf) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (p) => String.fromCharCode(...b.subarray(p, p + 4));
  if (b.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let p = 12, fmt = null;
  while (p + 8 <= b.length) {
    const id = tag(p), n = dv.getUint32(p + 4, true), body = p + 8;
    if (id === "fmt ") {
      let kind = dv.getUint16(body, true);
      if (kind === 0xfffe) kind = dv.getUint16(body + 24, true);  // WAVE_FORMAT_EXTENSIBLE: the subformat's tag
      fmt = { kind, ch: dv.getUint16(body + 2, true), sr: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) };
    }
    if (id === "data") {
      if (!fmt || !fmt.ch || !(fmt.kind === 1 && [8, 16, 24, 32].includes(fmt.bits) || fmt.kind === 3 && fmt.bits === 32)) return null;
      const step = fmt.bits / 8, frames = Math.floor(Math.min(n, b.length - body) / (step * fmt.ch)), out = new Float32Array(frames);
      const read = fmt.kind === 3 ? (o) => dv.getFloat32(o, true)
        : fmt.bits === 8 ? (o) => (b[o] - 128) / 128
        : fmt.bits === 16 ? (o) => dv.getInt16(o, true) / 32768
        : fmt.bits === 24 ? (o) => ((b[o] | b[o + 1] << 8 | b[o + 2] << 16) << 8 >> 8) / 8388608
        : (o) => dv.getInt32(o, true) / 2147483648;
      for (let i = 0; i < frames; i++) {
        let s = 0;
        for (let c = 0; c < fmt.ch; c++) s += read(body + (i * fmt.ch + c) * step);
        out[i] = s / fmt.ch;
      }
      return { sr: fmt.sr, samples: out };
    }
    p = body + n + (n & 1);
  }
  return null;
}

// Float32Array mono -> 16-bit PCM WAV bytes
export function encodeWav(x, sr) {
  const b = new ArrayBuffer(44 + 2 * x.length), dv = new DataView(b), put = (p, s) => { for (let i = 0; i < 4; i++) dv.setUint8(p + i, s.charCodeAt(i)); };
  put(0, "RIFF"); dv.setUint32(4, 36 + 2 * x.length, true); put(8, "WAVE"); put(12, "fmt "); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, sr, true); dv.setUint32(28, 2 * sr, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); put(36, "data"); dv.setUint32(40, 2 * x.length, true);
  for (let i = 0; i < x.length; i++) dv.setInt16(44 + 2 * i, Math.max(-32768, Math.min(32767, Math.round(x[i] * 32768))), true);
  return b;
}
