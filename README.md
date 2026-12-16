# TextGrid player

Live: <https://textgrid-player.vercel.app/>

A static page that shows a recording and its Praat TextGrid in one player: the words in reading order with each
word's phones (IPA) and the pauses between them, an overview, the waveform, a wideband spectrogram and the word and
phone tiers, all following one playhead. Click a word, phone or pause to hear it alone; drag to select; zoom by a
window of seconds; keyboard shortcuts (press `?` in the player); wav and TextGrid download. The TextGrid can come
from any forced aligner (MFA and others) or be labelled by hand. Nothing is uploaded: the files are read in the
browser.

## Serve

```sh
python -m http.server 8000     # in this folder; open http://localhost:8000
```

The page loads only its own files (fonts included), so it works offline. Opening `index.html` from disk does not
work: browsers block ES modules on `file://`.

## Input

- **Recording**: a WAV at 16 kHz is read as is (8 to 32-bit integer or 32-bit float PCM, channels averaged); any other
  file the browser can decode (WAV at other rates, MP3, FLAC, Ogg, M4A, ...) is decoded and resampled to 16 kHz
  mono by the browser.
- **TextGrid**: Praat's text format, long (`item [1]:`, `intervals [1]:`) or short, in UTF-8 or UTF-16 with a byte-order
  mark (Windows-1252 if it is not valid UTF-8). Interval tiers only; point tiers (TextTiers) are skipped. Binary
  TextGrids are not read.
- Choose the files with the two buttons, drop both on the page at once, or press **try the example**.

## Conventions

- **Tiers**: every interval tier is drawn under the spectrogram with its own name, and each cell can be clicked and
  heard. The text above reads from two of them: the word tier and the phone tier, found by name first (words "word",
  "词" or "字"; phones "phone", "phon", "seg", "音素", "音节", "声韵" or "拼音", any case), then by structure (of two tiers
  whose word edges all lie on the other's edges, the finer is the phone tier), else the first tier alone. Labels in any
  script (UTF-8 or UTF-16) are shown as written.
- **Pauses**: an empty label or `sil`, `sp`, `spn`, `<eps>` (any case, surrounding spaces ignored) is a pause, not a
  word or phone. Adjacent pauses merge; on the word tier a pause is simply not a word.
- **Phones**: ARPAbet labels (with or without stress digits) are shown in IPA (General American, no stress marks);
  any other label, IPA included, is shown as it is.
- **Length**: the recording sets the length. If the TextGrid's end differs from it by more than 20 ms, a warning says
  so; intervals past the end of the recording are cut at it.
- **Downloads**: the wav is the 16 kHz mono signal as shown (16-bit PCM). The TextGrid holds every tier shown, with their
  original labels, on the recording's length, pauses as empty intervals.

## Browser support

Current Chrome, Edge, Firefox and Safari (ES modules, Web Audio's `OfflineAudioContext`, CSS masks).
Checked in Chromium 159 and WebKit 27.2 (Playwright's headless builds); Firefox is not covered by the test.

## Files

| file | content |
|---|---|
| `index.html`, `style.css`, `fonts.css`, `js/app.js` | the page: the two files, the tier selects, the example |
| `js/player.js` | the player (and a recording's small player) |
| `js/textgrid.js` | TextGrid reader (long and short text formats) and writer (long format) |
| `js/wav.js`, `js/fft.js` | WAV in and out; the FFT for the spectrogram |
| `examples/` | the example recording and its TextGrid |
| `fonts/` | Newsreader, Charis SIL, IBM Plex Sans and Mono (latin and latin-ext subsets, SIL Open Font License 1.1, `fonts/OFL.txt`) |
| `test/` | the reader's tests with their fixtures, and the browser check |

## Tests

```sh
node test/parse.mjs     # the TextGrid reader and writer; Node >= 18, no dependencies
npm ci && npx playwright-core install chromium-headless-shell webkit
node test/browser.mjs [--browsers chromium webkit] [--out DIR] [--url URL]     # Node >= 20; ffmpeg for the mp3 case
```

The browser check serves this folder (or checks `--url`) at 1440x1080, 1280x800 and 390x844, light and dark, and
saves a screenshot of each state: the example drawn as its TextGrid says, both downloads, playback, a word, phone and
pause heard alone, Space, zoom, help, the tier selects, a words-only TextGrid, an ARPAbet TextGrid that ends early,
a 44.1 kHz stereo WAV and an MP3, both files dropped at once, the errors, no console errors and no request beyond the
page's own server. Last run: 284/284 checks (Chromium and WebKit).

## Example

`examples/female-7850.wav` is utterance 7850_286674_000004_000001 of LibriTTS-R dev-clean (CC BY 4.0,
<https://www.openslr.org/141/>), 16 kHz mono. Its TextGrid is a forced alignment of the recording and its text
(words, IPA phones, 20 ms grid).

## Licence

Code: MIT (`LICENSE`). Fonts: SIL Open Font License 1.1 (`fonts/OFL.txt`). The example recording is LibriTTS-R (CC BY 4.0).
