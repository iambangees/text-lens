/* Text Lens — unit tests: OCR helpers + icon registry / zero emoji UI.
   Run: node test-unit.js */
const A = require("./site/app.js");
const IC = require("./site/icons.js");
const fs = require("fs");

let pass = 0, fail = 0;
function log(name, ok, extra) {
  if (ok) pass++; else fail++;
  console.log((ok ? "PASS" : "FAIL") + " — " + name + (extra ? " :: " + extra : ""));
}

/* ---------- helpers ---------- */
log("cleanText trims + collapses blank lines", A.cleanText("  a  \n\n\n\nb \n") === "a\n\nb");
log("wordCount counts words", A.wordCount("one two  three") === 3 && A.wordCount("") === 0);
const contacts = A.findContacts("Call 0803 123 4567, mail help@example.com, see www.example.com/x");
log("findContacts finds phone/email/url", contacts.length === 3 &&
  contacts.some(c => c.type === "phone") && contacts.some(c => c.type === "email") &&
  contacts.some(c => c.type === "url"), JSON.stringify(contacts));
log("findContacts dedupes", A.findContacts("a@b.com a@b.com").length === 1);
log("pickBetter keeps higher confidence",
  A.pickBetter({ text: "x", confidence: 40 }, { text: "y", confidence: 80 }).text === "y");
log("pickBetter tie goes to more text",
  A.pickBetter({ text: "x", confidence: 50 }, { text: "longer", confidence: 50 }).text === "longer");
const r = A.fracToSource({ x: 0.1, y: 0.2, w: 0.5, h: 0.5 }, 1000, 800);
log("fracToSource maps fractions to pixels", r.sx === 100 && r.sy === 160 && r.sw === 500 && r.sh === 400, JSON.stringify(r));
const r2 = A.fracToSource({ x: 0.99, y: 0.99, w: 0.9, h: 0.9 }, 100, 100);
log("fracToSource clamps inside image", r2.sx + r2.sw <= 100 && r2.sy + r2.sh <= 100, JSON.stringify(r2));
log("three scan modes defined", ["document", "sign", "screen"].every(k => A.MODES[k]));

/* ---------- icon registry / zero emoji UI ---------- */
const iconNames = Object.keys(IC.ICONS);
log("icon registry substantial (>= 20)", iconNames.length >= 20, iconNames.length + " icons");
for (const need of ["camera", "video", "crop", "copy", "volume", "download", "history", "scanText"]) {
  log("icon present: " + need, !!IC.ICONS[need]);
}
log("icon() renders svg with viewBox", /<svg[^>]+viewBox="0 0 24 24"/.test(IC.icon("camera", 20)));
log("icon() falls back for unknown name", IC.icon("nope-nope", 20).includes("<svg"));
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
for (const f of ["site/index.html", "site/app.js", "site/icons.js"]) {
  log("no emoji in " + f, !EMOJI.test(fs.readFileSync(f, "utf8")));
}
const html = fs.readFileSync("site/index.html", "utf8");
const usedIcons = [...html.matchAll(/data-icon="([A-Za-z]+)"/g)].map(m => m[1]);
log("every data-icon in index.html is registered",
  usedIcons.length >= 10 && usedIcons.every(n => IC.ICONS[n]), [...new Set(usedIcons)].join(","));
const appJs = fs.readFileSync("site/app.js", "utf8");
const appIcons = [...appJs.matchAll(/IC\.icon\("([A-Za-z]+)"/g)].map(m => m[1]);
log("every IC.icon() in app.js is registered",
  appIcons.length >= 5 && appIcons.every(n => IC.ICONS[n]), [...new Set(appIcons)].join(","));
log("sw caches icons.js", fs.readFileSync("site/sw.js", "utf8").includes("./icons.js"));
log("index registers service worker", html.includes("serviceWorker.register"));


/* ---------- live selectable overlay (v3) ---------- */
const fixture = { words: [
  { text: "Hello", confidence: 96, bbox: { x0: 40, y0: 40, x1: 160, y1: 84 } },
  { text: "Lagos", confidence: 91, bbox: { x0: 180, y0: 40, x1: 300, y1: 84 } },
  { text: "market", confidence: 52, bbox: { x0: 320, y0: 42, x1: 460, y1: 86 } },
  { text: "opens", confidence: 88, bbox: { x0: 40, y0: 120, x1: 160, y1: 164 } },
  { text: "daily", confidence: 93, bbox: { x0: 180, y0: 120, x1: 290, y1: 164 } },
  { text: "  ", confidence: 99, bbox: { x0: 0, y0: 0, x1: 10, y1: 10 } },
]};
const words = A.normalizeWords(fixture);
log("normalizeWords drops blanks, reading order", words.length === 5 &&
  words.map(w => w.text).join(" ") === "Hello Lagos market opens daily");
log("normalizeWords assigns lines", words[0].line === 0 && words[3].line === 1);
const tree = { blocks: [{ paragraphs: [{ lines: [{ words: [
  { text: "Tree", confidence: 90, bbox: { x0: 0, y0: 0, x1: 50, y1: 20 } },
  { text: "form", confidence: 85, bbox: { x0: 60, y0: 0, x1: 110, y1: 20 } },
] }] }] }] };
log("collectRawWords walks blocks tree", A.normalizeWords(tree).map(w => w.text).join(" ") === "Tree form");
log("selectionText joins with line breaks",
  A.selectionText(words, [0, 1, 3, 4]) === "Hello Lagos\nopens daily");
log("selectionText empty is empty", A.selectionText(words, []) === "");
log("allWordsText full read", A.allWordsText(words) === "Hello Lagos market\nopens daily");
log("rangeIds either direction", A.rangeIds(3, 1).join(",") === "1,2,3" && A.rangeIds(2, 2).join() === "2");
log("low confidence threshold", A.isLowConfidence(52) && !A.isLowConfidence(88) && !A.isLowConfidence(70));
/* cover mapping: 1000x500 source into 400x500 display crops sides */
const cov = A.mapBoxToDisplay({ x0: 400, y0: 100, x1: 600, y1: 200 }, 1000, 500, 400, 500, "cover");
log("mapBox cover centres + scales", cov.scale === 1 && cov.left === 100 && cov.top === 100 && cov.width === 200, JSON.stringify(cov));
const cropped = A.mapBoxToDisplay({ x0: 0, y0: 100, x1: 100, y1: 200 }, 1000, 500, 400, 500, "cover");
log("mapBox cover marks cropped-out invisible", cropped.visible === false, JSON.stringify(cropped));
const cont = A.mapBoxToDisplay({ x0: 0, y0: 0, x1: 1000, y1: 500 }, 1000, 500, 400, 500, "contain");
log("mapBox contain letterboxes", cont.scale === 0.4 && cont.top === 150 && cont.height === 200, JSON.stringify(cont));
log("mapBox guards zero dims", A.mapBoxToDisplay({ x0: 0, y0: 0, x1: 1, y1: 1 }, 0, 0, 10, 10) === null);
log("textSimilarity steady vs changed",
  A.textSimilarity("hello lagos market", "hello lagos market") === 1 &&
  A.textSimilarity("hello lagos", "completely different words here") === 0);
const boxes = words.map(w => Object.assign(
  A.mapBoxToDisplay(w.bbox, 640, 260, 640, 260, "cover"), { id: w.id }));
log("nearestWordId hits word", A.nearestWordId(boxes, 220, 60, 18) === 1);
log("nearestWordId misses far point", A.nearestWordId(boxes, 620, 250, 10) === -1);
for (const need of ["share", "play", "pause", "x", "highlighter", "hand", "layers"]) {
  log("icon present: " + need, !!IC.ICONS[need]);
}
log("sw is network-first v9", (() => { const sw = fs.readFileSync("site/sw.js", "utf8");
  return sw.includes("textlens-v9") && sw.indexOf("fetch(e.request)") < sw.indexOf("caches.match"); })());
log("live overlay markup present", ["wordOverlay", "freezeCanvas", "selBar", "btnSelCopy",
  "btnCopyAll", "liveStyleSel", "btnFreeze"].every(id => html.includes('id="' + id + '"')));

console.log("\n" + pass + "/" + (pass + fail) + " unit tests passed");
process.exit(fail ? 1 : 0);
