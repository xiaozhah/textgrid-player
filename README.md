# TextGrid player

Live: <https://textgrid-player.vercel.app/>

Load a recording and its Praat TextGrid (from MFA or any aligner, or labelled by hand) and see and hear every tier on
the waveform and spectrogram. Click a word, phone or pause to play it alone. Static page; nothing is uploaded.

```sh
python -m http.server 8000     # open http://localhost:8000 (ES modules do not load from file://)
```

## Input

- **Recording**: any audio the browser can decode; resampled to 16 kHz mono.
- **TextGrid**: Praat text format, long or short, UTF-8 or UTF-16. Interval tiers only.
- Pick the two files, drop both on the page, or try the English or Chinese example.

## Tiers

All interval tiers are drawn under the spectrogram, in the TextGrid's order. The text above the player reads from a word tier and a phone
tier, chosen by name (`word`, `词`, `字`; `phone`, `seg`, `音素`, `声韵`; failing those `音节`, `拼音`) or by structure, and changeable in the two
selects. Empty labels and `sil`, `sp`, `spn`, `<eps>` are pauses. ARPAbet phones are shown in IPA; other labels as
written. The downloaded TextGrid holds every tier.

## Tests

```sh
node test/parse.mjs                  # TextGrid reader and writer
npm ci && node test/browser.mjs      # headless Chromium and WebKit (Playwright); Node >= 20
```

## Examples and licence

Code: MIT. Fonts: SIL Open Font License 1.1 (`fonts/OFL.txt`).

- `examples/female-7850.*`: LibriTTS-R dev-clean utterance 7850_286674_000004_000001 (CC BY 4.0,
  <https://www.openslr.org/141/>), aligned to its text.
- `examples/zh-prompt.*`: the zero-shot prompt of CosyVoice (`asset/zero_shot_prompt.wav`, Apache-2.0,
  <https://github.com/FunAudioLLM/CosyVoice>), aligned with MFA (Mandarin) and split to characters; tiers: clause,
  characters, pinyin, initials and finals.
