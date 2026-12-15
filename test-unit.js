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

console.log("\n" + pass + "/" + (pass + fail) + " unit tests passed");
process.exit(fail ? 1 : 0);
