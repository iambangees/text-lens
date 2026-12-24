/* Text Lens — read text out of a photo, entirely in the browser.
   OCR engine: Tesseract.js (open source), loaded from a CDN with fallbacks.
   The photo itself is never uploaded anywhere.
   v2: live camera scanning, crop box, dual-pass reads (raw + cleaned)
   keeping the higher-confidence result, best-quality language data. */
"use strict";

/* ---------- pure helpers (also exported for tests) ---------- */
var MODES = {
  document: { contrast: 1.15, threshold: 0,    maxDim: 2200, upscaleTo: 0 },
  sign:     { contrast: 1.35, threshold: 0.55, maxDim: 2400, upscaleTo: 1600 },
  screen:   { contrast: 1.0,  threshold: 0,    maxDim: 2200, upscaleTo: 0 }
};

function cleanText(t) {
  return String(t || "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function wordCount(t) {
  var m = String(t || "").trim().match(/\S+/g);
  return m ? m.length : 0;
}

function findContacts(text) {
  var out = [], seen = {};
  function push(type, value, href) {
    var k = type + ":" + value.toLowerCase();
    if (seen[k]) return; seen[k] = 1;
    out.push({ type: type, value: value, href: href });
  }
  var mailRe = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi, m;
  var masked = text;
  while ((m = mailRe.exec(text))) {
    push("email", m[0], "mailto:" + m[0]);
    masked = masked.slice(0, m.index) + " ".repeat(m[0].length) + masked.slice(m.index + m[0].length);
  }
  var urlRe = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+\.[a-z]{2,}(?:\.[a-z]{2,})?(?:\/[^\s]*)?/gi;
  while ((m = urlRe.exec(masked))) {
    var v = m[0].replace(/[.,;:!?)]+$/, "");
    if (/@/.test(v)) continue;
    push("url", v, /^https?:\/\//i.test(v) ? v : "https://" + v);
  }
  var phoneRe = /\+?\d[\d\s-]{7,}\d/g;
  while ((m = phoneRe.exec(text))) {
    var digits = m[0].replace(/\D/g, "");
    if (digits.length >= 9 && digits.length <= 15) {
      var val = m[0].trim();
      push("phone", val, "tel:" + (val.startsWith("+") ? "+" : "") + digits);
    }
  }
  return out.slice(0, 12);
}

/* a and b: {text, confidence} — higher confidence wins; ties go to more text */
function pickBetter(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (b.confidence > a.confidence) return b;
  if (b.confidence === a.confidence && (b.text || "").length > (a.text || "").length) return b;
  return a;
}

/* frac {x,y,w,h} in 0..1 → pixel rect inside a w×h image, clamped, min 24px */
function fracToSource(frac, w, h) {
  var fx = Math.max(0, Math.min(0.97, frac.x || 0));
  var fy = Math.max(0, Math.min(0.97, frac.y || 0));
  var fw = Math.max(0.03, Math.min(1 - fx, frac.w || 1));
  var fh = Math.max(0.03, Math.min(1 - fy, frac.h || 1));
  var sx = Math.round(fx * w), sy = Math.round(fy * h);
  var sw = Math.max(24, Math.round(fw * w)), sh = Math.max(24, Math.round(fh * h));
  if (sx + sw > w) sw = w - sx;
  if (sy + sh > h) sh = h - sy;
  return { sx: sx, sy: sy, sw: sw, sh: sh };
}


/* ---------- live selectable overlay helpers (v3) ---------- */
/* Tesseract word -> {text, confidence, bbox:{x0,y0,x1,y1}} in OCR-image px.
   Accepts data.words or the blocks>paragraphs>lines>words tree (v5). */
function collectRawWords(data) {
  var out = [], seen = {};
  function add(w) {
    if (!w || !w.bbox || !String(w.text || "").trim()) return;
    var b = w.bbox;
    if (!(b.x1 > b.x0 && b.y1 > b.y0)) return;
    var k = [w.text, b.x0, b.y0, b.x1, b.y1].join("|");
    if (seen[k]) return; seen[k] = 1;
    out.push({ text: String(w.text).trim(),
      confidence: typeof w.confidence === "number" ? w.confidence : 0,
      bbox: { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 } });
  }
  function walk(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node.words) && node.words.length &&
        node.words[0] && node.words[0].bbox && !node.words[0].lines) node.words.forEach(add);
    ["blocks", "paragraphs", "lines"].forEach(function (k) {
      if (Array.isArray(node[k])) node[k].forEach(walk);
    });
  }
  if (data) walk(data);
  return out;
}

/* Reading order: group into lines by vertical overlap, left-to-right inside. */
function normalizeWords(data) {
  var words = collectRawWords(data).slice();
  words.sort(function (a, b) {
    var ay = (a.bbox.y0 + a.bbox.y1) / 2, by = (b.bbox.y0 + b.bbox.y1) / 2;
    return ay - by || a.bbox.x0 - b.bbox.x0;
  });
  var lines = [];
  words.forEach(function (w) {
    var cy = (w.bbox.y0 + w.bbox.y1) / 2, h = w.bbox.y1 - w.bbox.y0, placed = null;
    for (var i = 0; i < lines.length; i++) {
      var L = lines[i];
      if (Math.abs(cy - L.cy) <= Math.max(h, L.h) * 0.6) { placed = L; break; }
    }
    if (!placed) { placed = { cy: cy, h: h, words: [] }; lines.push(placed); }
    placed.words.push(w);
    placed.cy = (placed.cy * (placed.words.length - 1) + cy) / placed.words.length;
    placed.h = Math.max(placed.h, h);
  });
  lines.sort(function (a, b) { return a.cy - b.cy; });
  var out = [];
  lines.forEach(function (L, li) {
    L.words.sort(function (a, b) { return a.bbox.x0 - b.bbox.x0; });
    L.words.forEach(function (w) { w.id = out.length; w.line = li; out.push(w); });
  });
  return out;
}

/* Map an OCR-image box onto the displayed element, honouring object-fit.
   cover: scale to fill, centre-crop overflow. contain: letterbox. */
function mapBoxToDisplay(box, srcW, srcH, dispW, dispH, fit) {
  if (!srcW || !srcH || !dispW || !dispH) return null;
  var scale = fit === "contain" ? Math.min(dispW / srcW, dispH / srcH)
                                : Math.max(dispW / srcW, dispH / srcH);
  var offX = (dispW - srcW * scale) / 2, offY = (dispH - srcH * scale) / 2;
  var left = box.x0 * scale + offX, top = box.y0 * scale + offY;
  var width = (box.x1 - box.x0) * scale, height = (box.y1 - box.y0) * scale;
  var visible = left + width > 0 && top + height > 0 && left < dispW && top < dispH;
  return { left: left, top: top, width: width, height: height, scale: scale, visible: visible };
}

function isLowConfidence(conf) { return typeof conf === "number" && conf < 70; }

/* Inclusive id range in reading order (drag either direction). */
function rangeIds(a, b) {
  var lo = Math.min(a, b), hi = Math.max(a, b), out = [];
  for (var i = lo; i <= hi; i++) out.push(i);
  return out;
}

/* Selected words -> text, newline where the line changes. */
function selectionText(words, ids) {
  var set = {};
  (ids || []).forEach(function (id) { set[id] = 1; });
  var picked = (words || []).filter(function (w) { return set[w.id]; });
  var out = "", lastLine = null;
  picked.forEach(function (w) {
    if (lastLine === null) out = w.text;
    else out += (w.line !== lastLine ? "\n" : " ") + w.text;
    lastLine = w.line;
  });
  return out;
}

function allWordsText(words) {
  return selectionText(words, (words || []).map(function (w) { return w.id; }));
}

/* 0..1 similarity of two reads — used for the honest steady/scanning status. */
function textSimilarity(a, b) {
  var A = String(a || "").toLowerCase().split(/\s+/).filter(Boolean);
  var B = String(b || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!A.length || !B.length) return 0;
  var set = {}; A.forEach(function (w) { set[w] = 1; });
  var hit = B.filter(function (w) { return set[w]; }).length;
  return hit / Math.max(A.length, B.length);
}

/* Nearest word id to a display point (expanded hit area), or -1. */
function nearestWordId(displayBoxes, x, y, pad) {
  pad = pad == null ? 14 : pad;
  var best = -1, bestD = Infinity;
  (displayBoxes || []).forEach(function (d) {
    if (!d || !d.visible) return;
    var dx = x < d.left ? d.left - x : x > d.left + d.width ? x - (d.left + d.width) : 0;
    var dy = y < d.top ? d.top - y : y > d.top + d.height ? y - (d.top + d.height) : 0;
    var dist = Math.hypot(dx, dy);
    if (dist <= pad && dist < bestD) { bestD = dist; best = d.id; }
  });
  return best;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { MODES: MODES, cleanText: cleanText, wordCount: wordCount,
    findContacts: findContacts, pickBetter: pickBetter, fracToSource: fracToSource,
    collectRawWords: collectRawWords, normalizeWords: normalizeWords,
    mapBoxToDisplay: mapBoxToDisplay, isLowConfidence: isLowConfidence,
    rangeIds: rangeIds, selectionText: selectionText, allWordsText: allWordsText,
    textSimilarity: textSimilarity, nearestWordId: nearestWordId };
}

/* ---------- browser app ---------- */
(function () {
  if (typeof document === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  var IC = window.TextLensIcons;
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  /* Hydrate static [data-icon] placeholders from the registry. */
  document.querySelectorAll("[data-icon]").forEach(function (el) {
    el.innerHTML = IC.icon(el.dataset.icon, +(el.dataset.iconSize || 20), el.dataset.iconCls || "");
  });
  $("cropHandle").innerHTML = IC.icon("crop", 20);
  $("cropHint").innerHTML = IC.icon("crop", 16) +
    "<span>Tip: drag the box over just the text — cropping close is the biggest accuracy win there is.</span>";
  var LIBS = [
    "https://cdn.jsdelivr.net/npm/tesseract.js@5.0.5/dist/tesseract.min.js",
    "https://unpkg.com/tesseract.js@5.0.5/dist/tesseract.min.js"
  ];
  var BEST_LANG = "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int";
  var workerPromise = null;
  var currentImg = null;
  var cropFrac = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
  var ocrChain = Promise.resolve();

  function setStatus(msg, iconName) {
    $("status").innerHTML = msg ? IC.icon(iconName || "info", 16) + "<span>" + esc(msg) + "</span>" : "";
  }
  function setProgress(p) {
    $("bar").style.display = "block";
    $("barFill").style.width = Math.round(p * 100) + "%";
  }
  function hideProgress() { $("bar").style.display = "none"; $("barFill").style.width = "0%"; }

  function loadLib(i) {
    i = i || 0;
    return new Promise(function (resolve, reject) {
      if (typeof Tesseract !== "undefined") return resolve();
      if (i >= LIBS.length) return reject(new Error("The reading engine could not be loaded — check your connection and try again."));
      var s = document.createElement("script");
      s.src = LIBS[i];
      s.onload = function () { resolve(); };
      s.onerror = function () { loadLib(i + 1).then(resolve, reject); };
      document.head.appendChild(s);
    });
  }

  function logger(m) {
    if (m.status === "recognizing text") setProgress(m.progress || 0);
    else if (m.status) setStatus(m.status.charAt(0).toUpperCase() + m.status.slice(1) + "…");
  }

  function getWorker() {
    if (!workerPromise) {
      workerPromise = loadLib()
        .then(function () {
          return Tesseract.createWorker("eng", 1, { langPath: BEST_LANG, gzip: true, logger: logger })
            .then(function (w) { window.__tlData = "best"; return w; })
            .catch(function () {
              return Tesseract.createWorker("eng", 1, { logger: logger })
                .then(function (w) { window.__tlData = "default"; return w; });
            });
        })
        .catch(function (e) { workerPromise = null; throw e; });
    }
    return workerPromise;
  }

  /* serialize OCR jobs — the worker handles one at a time */
  function runOcr(canvas) {
    var job = ocrChain.then(function () {
      return getWorker().then(function (worker) { return worker.recognize(canvas); });
    });
    ocrChain = job.then(function () {}, function () {});
    return job;
  }

  function scaleCanvas(src, maxDim) {
    var w = src.width, h = src.height;
    var s = Math.min(1, maxDim / Math.max(w, h));
    if (s === 1) return src;
    var c = document.createElement("canvas");
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  function preprocess(src, modeKey) {
    var mode = MODES[modeKey] || MODES.document;
    var w = src.width, h = src.height;
    var scale = Math.min(1, mode.maxDim / Math.max(w, h));
    if (mode.upscaleTo && w * scale < mode.upscaleTo && w < mode.upscaleTo) {
      scale = Math.min(2.5, mode.upscaleTo / w);
    }
    var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
    var c = document.createElement("canvas"); c.width = cw; c.height = ch;
    var ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, cw, ch);
    if (mode.contrast !== 1 || mode.threshold) {
      var data = ctx.getImageData(0, 0, cw, ch), px = data.data;
      var f = mode.contrast, t = mode.threshold ? mode.threshold * 255 : 0;
      for (var i = 0; i < px.length; i += 4) {
        var g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        g = Math.max(0, Math.min(255, (g - 128) * f + 128));
        if (t) g = g < t ? 0 : 255;
        px[i] = px[i + 1] = px[i + 2] = g;
      }
      ctx.putImageData(data, 0, 0);
    }
    return c;
  }

  /* the cropped region of the current photo, at natural resolution */
  function sourceCanvas() {
    var r = fracToSource(cropFrac, currentImg.naturalWidth, currentImg.naturalHeight);
    var c = document.createElement("canvas");
    c.width = r.sw; c.height = r.sh;
    c.getContext("2d").drawImage(currentImg, r.sx, r.sy, r.sw, r.sh, 0, 0, r.sw, r.sh);
    return c;
  }

  /* ---------- crop box ---------- */
  function paintCrop() {
    var wrap = $("previewWrap"), box = $("cropBox");
    if (!wrap.clientWidth) return;
    box.style.left = (cropFrac.x * 100) + "%";
    box.style.top = (cropFrac.y * 100) + "%";
    box.style.width = (cropFrac.w * 100) + "%";
    box.style.height = (cropFrac.h * 100) + "%";
  }
  function resetCrop() { cropFrac = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 }; paintCrop(); }

  (function initCrop() {
    var box = $("cropBox"), drag = null;
    box.addEventListener("pointerdown", function (e) {
      var wrap = $("previewWrap").getBoundingClientRect();
      drag = {
        resize: e.target === $("cropHandle"),
        x: e.clientX, y: e.clientY,
        wrapW: wrap.width, wrapH: wrap.height,
        start: { x: cropFrac.x, y: cropFrac.y, w: cropFrac.w, h: cropFrac.h }
      };
      box.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    box.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var dx = (e.clientX - drag.x) / drag.wrapW;
      var dy = (e.clientY - drag.y) / drag.wrapH;
      if (drag.resize) {
        cropFrac.w = Math.max(0.08, Math.min(1 - drag.start.x, drag.start.w + dx));
        cropFrac.h = Math.max(0.08, Math.min(1 - drag.start.y, drag.start.h + dy));
      } else {
        cropFrac.x = Math.max(0, Math.min(1 - drag.start.w, drag.start.x + dx));
        cropFrac.y = Math.max(0, Math.min(1 - drag.start.h, drag.start.y + dy));
      }
      paintCrop();
    });
    ["pointerup", "pointercancel"].forEach(function (ev) {
      box.addEventListener(ev, function () { drag = null; });
    });
    window.addEventListener("resize", paintCrop);
  })();

  function showImage(url) {
    var img = new Image();
    img.onload = function () {
      currentImg = img;
      var p = $("preview");
      p.src = url;
      $("previewWrap").style.display = "block";
      $("scanRow").style.display = "flex";
      $("cropHint").style.display = "block";
      requestAnimationFrame(resetCrop);
      setStatus("Photo ready — drag the box over the text, then tap “Read the text”.");
    };
    img.onerror = function () { setStatus("That image could not be opened."); };
    img.src = url;
  }

  /* ---------- results & history ---------- */
  function addHistory(text) {
    try {
      var key = "tl-history-v1";
      var list = JSON.parse(localStorage.getItem(key) || "[]");
      list.unshift({ text: text, ts: Date.now() });
      localStorage.setItem(key, JSON.stringify(list.slice(0, 20)));
      renderHistory();
    } catch (e) { /* storage unavailable */ }
  }

  function renderHistory() {
    var list = [];
    try { list = JSON.parse(localStorage.getItem("tl-history-v1") || "[]"); } catch (e) {}
    $("histCard").style.display = list.length ? "block" : "none";
    var box = $("histList"); box.innerHTML = "";
    list.forEach(function (it) {
      var div = document.createElement("div");
      div.className = "item";
      var body = document.createElement("div"); body.style.flex = "1";
      var t = document.createElement("div"); t.className = "t";
      t.textContent = it.text.replace(/\s+/g, " ").slice(0, 110);
      var d = document.createElement("div"); d.className = "d";
      d.textContent = new Date(it.ts).toLocaleString() + " · " + wordCount(it.text) + " words";
      body.appendChild(t); body.appendChild(d);
      div.innerHTML = IC.icon("fileText", 19);
      div.appendChild(body);
      div.onclick = function () { showResult(it.text, false); window.scrollTo({ top: 0, behavior: "smooth" }); };
      box.appendChild(div);
    });
  }

  function showResult(text, save, confidence) {
    $("resultCard").style.display = "block";
    $("result").value = text;
    var meta = wordCount(text) + " words · " + text.length + " characters";
    if (typeof confidence === "number") meta += " · read with " + Math.round(confidence) + "% confidence";
    meta += " — you can edit it before copying.";
    $("resultMeta").innerHTML = IC.icon("type", 15) + "<span>" + esc(meta) + "</span>";
    var chips = $("chips"); chips.innerHTML = "";
    findContacts(text).forEach(function (c) {
      var a = document.createElement("a");
      a.href = c.href;
      a.innerHTML = IC.icon(c.type === "phone" ? "phone" : c.type === "email" ? "mail" : "link", 15) +
        "<span>" + esc(c.value) + "</span>";
      if (c.type === "url") { a.target = "_blank"; a.rel = "noopener"; }
      chips.appendChild(a);
    });
    if (save) addHistory(text);
  }

  /* ---------- photo scan: dual pass, keep the confident read ---------- */
  async function scan() {
    if (!currentImg) return;
    $("btnScan").disabled = true;
    setStatus("Loading the reading engine (first time only)…");
    setProgress(0.02);
    try {
      var src = sourceCanvas();
      var mode = $("modeSel").value;
      setStatus("Reading — pass 1 of 2 (cleaned-up)…");
      var r1 = await runOcr(preprocess(src, mode));
      setStatus("Reading — pass 2 of 2 (raw photo)…");
      var r2 = await runOcr(scaleCanvas(src, 2200));
      var best = pickBetter(
        { text: cleanText(r1.data.text), confidence: r1.data.confidence || 0 },
        { text: cleanText(r2.data.text), confidence: r2.data.confidence || 0 }
      );
      hideProgress();
      if (!best.text) {
        setStatus("No text found in that photo. Try cropping closer, a sharper shot, or the Signboard mode for signs.");
      } else {
        setStatus("Done — text is below.", "checkCircle");
        showResult(best.text, true, best.confidence);
      }
    } catch (e) {
      hideProgress();
      setStatus(e.message || "Something went wrong while reading.");
    }
    $("btnScan").disabled = false;
  }

  /* ---------- live camera: selectable text overlay (v3) ----------
     Owner idea 2026-12-24: the camera reads what you point at, nothing is
     copied for you — press and hold a word, drag to select exactly what you
     trust, then copy. OCR still runs underneath (that is how the words are
     found), but you verify every word in place before it goes anywhere. */
  var live = { stream: null, timer: null, busy: false, text: "", confidence: 0,
    words: [], srcW: 0, srcH: 0, selected: [], frozen: false, lastText: "" };

  function liveStatus(msg, iconName) {
    $("liveStatus").innerHTML = msg ? IC.icon(iconName || "video", 16) + "<span>" + esc(msg) + "</span>" : "";
  }

  function paintWords() {
    var overlay = $("wordOverlay"), wrap = $("liveWrap");
    overlay.innerHTML = "";
    var dw = wrap.clientWidth, dh = wrap.clientHeight;
    if (!dw || !dh || !live.words.length) { updateSelBar(); return; }
    var style = $("liveStyleSel").value;
    live.displayBoxes = live.words.map(function (w) {
      var d = mapBoxToDisplay(w.bbox, live.srcW, live.srcH, dw, dh, "cover");
      if (d) d.id = w.id;
      return d;
    });
    live.words.forEach(function (w, i) {
      var d = live.displayBoxes[i];
      if (!d || !d.visible) return;
      var el = document.createElement("div");
      el.className = "word-box style-" + style +
        (isLowConfidence(w.confidence) ? " low" : "") +
        (live.selected.indexOf(w.id) >= 0 ? " selected" : "");
      el.dataset.id = w.id;
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", "0");
      el.setAttribute("aria-label", w.text + (isLowConfidence(w.confidence)
        ? " (uncertain read, " + Math.round(w.confidence) + "% confidence)" : ""));
      el.title = w.text + " · " + Math.round(w.confidence) + "%";
      el.style.left = d.left + "px"; el.style.top = d.top + "px";
      el.style.width = Math.max(10, d.width) + "px";
      el.style.height = Math.max(14, d.height) + "px";
      var tag = document.createElement("span");
      tag.className = "word-tag"; tag.textContent = w.text;
      el.appendChild(tag);
      overlay.appendChild(el);
    });
    updateSelBar();
  }

  function setSelected(ids) {
    live.selected = ids.slice();
    document.querySelectorAll("#wordOverlay .word-box").forEach(function (el) {
      el.classList.toggle("selected", live.selected.indexOf(+el.dataset.id) >= 0);
    });
    updateSelBar();
  }

  function updateSelBar() {
    var bar = $("selBar"), n = live.selected.length;
    bar.style.display = live.words.length ? "block" : "none";
    var text = selectionText(live.words, live.selected);
    $("selInfo").innerHTML = IC.icon("highlighter", 16) + "<span>" +
      esc(n ? n + (n === 1 ? " word" : " words") + " selected" :
        live.words.length + " words found — press and hold a word, drag to select") + "</span>";
    $("selPreview").textContent = text;
    $("selPreview").style.display = text ? "block" : "none";
    ["btnSelCopy", "btnSelSpeak", "btnSelShare", "btnSelClear"].forEach(function (id) {
      $(id).disabled = !n;
    });
    $("btnCopyAll").disabled = !live.words.length;
  }

  async function copyText(text, btn) {
    if (!text) return false;
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      var ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta);
      ta.select(); try { document.execCommand("copy"); } catch (e2) {}
      ta.remove();
    }
    if (btn) {
      var old = btn.innerHTML;
      btn.classList.add("copied");
      btn.innerHTML = IC.icon("check", 18) + '<span class="btn-label">Copied</span>';
      setTimeout(function () { btn.classList.remove("copied"); btn.innerHTML = old; }, 1600);
    }
    return true;
  }

  function speakText(text) {
    if (!text || !("speechSynthesis" in window)) return;
    if (speechSynthesis.speaking) { speechSynthesis.cancel(); return; }
    speechSynthesis.speak(new SpeechSynthesisUtterance(text.slice(0, 1200)));
  }

  /* Freeze the current frame so boxes stop moving while you select. */
  function freezeFrame(auto) {
    var video = $("liveVideo"), cv = $("freezeCanvas");
    if (video.videoWidth) {
      cv.width = video.videoWidth; cv.height = video.videoHeight;
      cv.getContext("2d").drawImage(video, 0, 0);
      cv.style.display = "block";
    }
    live.frozen = true;
    if (live.timer) { clearTimeout(live.timer); live.timer = null; }
    $("btnFreeze").innerHTML = IC.icon("play", 18) + '<span class="btn-label">Resume live</span>';
    liveStatus(auto ? "Frozen so the words hold still — drag to select, then Copy."
                    : "Frozen. Select the words you want, or resume live.", "pause");
  }

  function resumeLive() {
    $("freezeCanvas").style.display = "none";
    live.frozen = false;
    $("btnFreeze").innerHTML = IC.icon("pause", 18) + '<span class="btn-label">Freeze frame</span>';
    liveStatus("Scanning… point at printed text and hold steady.");
    scheduleLive(300);
  }

  function scheduleLive(delay) {
    if (!live.stream || live.frozen) return;
    if (live.timer) clearTimeout(live.timer);
    live.timer = setTimeout(liveTick, delay == null ? 1400 : delay);
  }

  async function liveTick() {
    if (!live.stream || live.busy || live.frozen) return;
    var video = $("liveVideo");
    if (video.readyState < 2 || !video.videoWidth) { scheduleLive(600); return; }
    live.busy = true;
    liveStatus("Scanning…");
    try {
      var vw = video.videoWidth, vh = video.videoHeight;
      var scale = Math.min(1, 1280 / Math.max(vw, vh));
      var c = document.createElement("canvas");
      c.width = Math.round(vw * scale); c.height = Math.round(vh * scale);
      c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
      var processed = preprocess(c, "document");
      var res = await runOcr(processed);
      if (!live.frozen && live.stream) {
        var words = normalizeWords(res.data);
        var text = words.length ? allWordsText(words) : cleanText(res.data.text);
        live.words = words;
        live.srcW = processed.width; live.srcH = processed.height;
        live.text = text;
        live.confidence = res.data.confidence || 0;
        if (live.selected.length && !words.length) live.selected = [];
        paintWords();
        var box = $("liveText");
        box.style.display = text ? "block" : "none";
        box.textContent = text;
        if (!words.length) {
          liveStatus("Looking… no words yet. Get closer, add light, hold steady.");
        } else if (textSimilarity(text, live.lastText) > 0.75) {
          liveStatus("Steady — press and hold a word to select it.", "checkCircle");
        } else {
          liveStatus("Words found — hold steady a moment for a cleaner read.");
        }
        live.lastText = text;
      }
    } catch (e) { /* keep the loop alive */ }
    live.busy = false;
    scheduleLive();
  }

  async function startLive() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      liveStatus("Live camera is not available in this browser — pick a photo above instead, it reads the same way.", "info");
      $("btnPick").focus();
      return;
    }
    try {
      live.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false
      });
    } catch (e) {
      if (e && e.name === "NotAllowedError") liveStatus("Camera permission was denied — pick a photo above instead, it reads the same way.", "info");
      else if (e && e.name === "NotFoundError") liveStatus("No camera found on this device — pick a photo above instead.", "info");
      else liveStatus("The camera could not be started — pick a photo above instead.", "info");
      $("btnPick").focus();
      return;
    }
    $("liveVideo").srcObject = live.stream;
    $("liveWrap").style.display = "block";
    $("liveRow").style.display = "flex";
    $("liveOpts").style.display = "flex";
    $("btnLive").disabled = true;
    live.frozen = false; live.selected = []; live.words = []; live.lastText = "";
    liveStatus("Loading the reading engine (first time only)…");
    getWorker().then(function () {
      liveStatus("Scanning… point at printed text and hold steady.");
      scheduleLive(400);
    }).catch(function (e) { liveStatus(e.message, "info"); stopLive(); });
  }

  function stopLive() {
    if (live.timer) { clearTimeout(live.timer); live.timer = null; }
    if (live.stream) { live.stream.getTracks().forEach(function (t) { t.stop(); }); live.stream = null; }
    live.frozen = false; live.words = []; live.selected = [];
    $("freezeCanvas").style.display = "none";
    $("wordOverlay").innerHTML = "";
    $("liveWrap").style.display = "none";
    $("liveRow").style.display = "none";
    $("liveOpts").style.display = "none";
    $("selBar").style.display = "none";
    $("btnLive").disabled = false;
  }

  /* Press-hold + drag selection (touch and mouse), tap = single word.
     Holding freezes the frame first so the boxes cannot drift mid-drag. */
  (function initSelection() {
    var overlay = $("wordOverlay"), press = null;
    function wordAt(e) {
      var r = $("liveWrap").getBoundingClientRect();
      return nearestWordId(live.displayBoxes || [], e.clientX - r.left, e.clientY - r.top, 18);
    }
    function activate() {
      if (!press || press.active || press.anchor < 0) return;
      press.active = true;
      if (live.stream && !live.frozen) freezeFrame(true);
      if (navigator.vibrate) navigator.vibrate(12);
      setSelected([press.anchor]);
    }
    overlay.addEventListener("pointerdown", function (e) {
      var id = wordAt(e);
      press = { anchor: id, x: e.clientX, y: e.clientY, t: Date.now(), active: false,
        timer: setTimeout(activate, 260) };
      try { overlay.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    overlay.addEventListener("pointermove", function (e) {
      if (!press) return;
      var moved = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      if (!press.active && moved > 14 && press.anchor >= 0) activate();
      if (press.active) {
        var id = wordAt(e);
        if (id >= 0) setSelected(rangeIds(press.anchor, id));
      }
    });
    function endPress(e) {
      if (!press) return;
      clearTimeout(press.timer);
      var quick = Date.now() - press.t < 260 &&
        Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 14;
      if (!press.active && quick) {
        if (press.anchor >= 0) setSelected([press.anchor]);
        else setSelected([]);
      }
      press = null;
    }
    overlay.addEventListener("pointerup", endPress);
    overlay.addEventListener("pointercancel", function () {
      if (press) clearTimeout(press.timer);
      press = null;
    });
    overlay.addEventListener("keydown", function (e) {
      var el = e.target.closest ? e.target.closest(".word-box") : null;
      if (el && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        setSelected([+el.dataset.id]);
      }
    });
    window.addEventListener("resize", function () { if (live.words.length) paintWords(); });
  })();

  /* Test hook: fixture words over a synthetic page (browser tests). */
  window.__tlLive = {
    showFixture: function (words, srcW, srcH, dataUrl) {
      $("liveWrap").style.display = "block";
      $("liveRow").style.display = "flex";
      $("liveOpts").style.display = "flex";
      if (dataUrl) {
        var img = new Image();
        img.onload = function () {
          var cv = $("freezeCanvas");
          cv.width = img.naturalWidth; cv.height = img.naturalHeight;
          cv.getContext("2d").drawImage(img, 0, 0);
          cv.style.display = "block";
          live.words = normalizeWords({ words: words });
          live.srcW = srcW; live.srcH = srcH;
          live.text = allWordsText(live.words);
          live.selected = []; live.frozen = true;
          paintWords();
        };
        img.src = dataUrl;
      } else {
        live.words = normalizeWords({ words: words });
        live.srcW = srcW; live.srcH = srcH;
        live.text = allWordsText(live.words);
        live.selected = []; live.frozen = true;
        paintWords();
      }
    },
    getSelection: function () {
      return { ids: live.selected.slice(), text: selectionText(live.words, live.selected),
        words: live.words.length };
    }
  };

  /* ---------- wiring ---------- */
  var fileInput = $("fileInput");
  $("btnPick").onclick = function () { fileInput.click(); };
  $("dropZone").onclick = function () { fileInput.click(); };
  $("dropZone").addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener("change", function () {
    if (fileInput.files && fileInput.files[0]) showImage(URL.createObjectURL(fileInput.files[0]));
    fileInput.value = "";
  });
  ["dragover", "dragenter"].forEach(function (ev) {
    $("dropZone").addEventListener(ev, function (e) { e.preventDefault(); $("dropZone").classList.add("drag"); });
  });
  ["dragleave", "drop"].forEach(function (ev) {
    $("dropZone").addEventListener(ev, function (e) { e.preventDefault(); $("dropZone").classList.remove("drag"); });
  });
  $("dropZone").addEventListener("drop", function (e) {
    if (e.dataTransfer && e.dataTransfer.files.length) showImage(URL.createObjectURL(e.dataTransfer.files[0]));
  });
  $("btnSample").onclick = function () { showImage("sample.jpg"); };
  $("btnScan").onclick = scan;
  $("btnCropReset").onclick = resetCrop;
  $("btnLive").onclick = startLive;
  $("btnStopLive").onclick = function () { stopLive(); liveStatus("Camera stopped."); };
  $("btnFreeze").onclick = function () { live.frozen ? resumeLive() : freezeFrame(false); };
  $("btnCopyAll").onclick = function () { copyText(allWordsText(live.words) || live.text, $("btnCopyAll")); };
  $("btnSelCopy").onclick = function () { copyText(selectionText(live.words, live.selected), $("btnSelCopy")); };
  $("btnSelSpeak").onclick = function () { speakText(selectionText(live.words, live.selected)); };
  $("btnSelClear").onclick = function () { setSelected([]); };
  $("btnSelShare").onclick = async function () {
    var text = selectionText(live.words, live.selected);
    if (!text) return;
    if (navigator.share) { try { await navigator.share({ text: text }); return; } catch (e) {} }
    copyText(text, $("btnSelShare"));
    liveStatus("Sharing is not available here — selection copied instead.", "info");
  };
  $("liveStyleSel").addEventListener("change", paintWords);
  $("btnUseLive").onclick = function () {
    var chosen = live.selected.length ? selectionText(live.words, live.selected) : live.text;
    if (chosen) { showResult(chosen, true, live.confidence); stopLive(); liveStatus("Saved below.", "checkCircle"); }
  };
  $("btnCopy").onclick = async function () {
    var t = $("result").value;
    var btn = $("btnCopy");
    try { await navigator.clipboard.writeText(t); }
    catch (e) { $("result").select(); document.execCommand("copy"); }
    btn.classList.add("copied");
    btn.innerHTML = IC.icon("check", 18) + '<span class="btn-label">Copied</span>';
    setTimeout(function () {
      btn.classList.remove("copied");
      btn.innerHTML = IC.icon("copy", 18) + '<span class="btn-label">Copy text</span>';
    }, 1600);
  };
  $("btnSpeak").onclick = function () {
    var t = $("result").value.trim();
    if (!t || !("speechSynthesis" in window)) return;
    if (speechSynthesis.speaking) { speechSynthesis.cancel(); return; }
    speechSynthesis.speak(new SpeechSynthesisUtterance(t.slice(0, 1200)));
  };
  $("btnSave").onclick = function () {
    var blob = new Blob([$("result").value], { type: "text/plain" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "text-lens.txt"; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  };
  $("btnClearHist").onclick = function () {
    try { localStorage.removeItem("tl-history-v1"); } catch (e) {}
    renderHistory();
  };
  renderHistory();
})();
