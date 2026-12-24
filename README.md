# Text Lens

Snap any text — paper, receipts, signboards, billboards — and copy it out as text you can use.

**Live:** https://iambangees.github.io/text-lens/

## How it works

- Pick or take a photo; the page reads the text with [Tesseract.js](https://tesseract.projectnaptha.com/) (open-source OCR) running entirely in the browser — the photo is never uploaded anywhere.
- Three photo modes tune the image clean-up before reading: Document (gentle contrast), Signboard / billboard (strong contrast + threshold + upscale for small text), Screenshot (untouched).
- **v2:** a draggable crop box (the biggest accuracy win for far-away text), dual-pass reads — every scan runs on both the cleaned-up image and the raw photo and keeps the higher-confidence result, with the score shown — and the best-quality English language data.
- **v3 — live selectable text (owner idea, 2026-12-24):** point the camera at a page and words get boxes where they sit. Nothing is copied for you: press and hold a word (the frame freezes so boxes hold still), drag across exactly the words you trust, then Copy / Read aloud / Share. Tap = one word, Copy-all for everything, amber boxes flag uncertain reads (<70% confidence) to check against the page, three box styles, freeze/resume, honest Scanning/Steady status. OCR re-reads roughly every 1–3s depending on the phone — it is not instant, and printed text still reads far better than handwriting. Camera denied falls back to photo pick.
- The result is editable, with one-tap copy, read-aloud, .txt download, and tappable links / emails / phone numbers detected in the text.
- Recent scans are kept on the device (localStorage, last 20).
- Honest limits, stated on the page: printed text reads best; handwriting is weak; blurry or far-away text reads worse. The OCR engine (a few MB) downloads once from a CDN, then is cached.

## Layout

- `site/` — the whole app (static, no build step): `index.html`, `app.js`, `sw.js`, PWA manifest + icons, `sample.jpg` (the built-in demo sign).
- Pure helpers in `app.js` (`cleanText`, `wordCount`, `findContacts`, mode config) are exported for Node unit tests.

Part of the Bangees family of small web tools.
