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

if (typeof module !== "undefined" && module.exports) {
  module.exports = { MODES: MODES, cleanText: cleanText, wordCount: wordCount,
    findContacts: findContacts, pickBetter: pickBetter, fracToSource: fracToSource };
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

  /* ---------- live camera scan ---------- */
  var live = { stream: null, timer: null, busy: false, text: "", confidence: 0 };

  function liveStatus(msg, iconName) {
    $("liveStatus").innerHTML = msg ? IC.icon(iconName || "video", 16) + "<span>" + esc(msg) + "</span>" : "";
  }

  async function liveTick() {
    if (!live.stream || live.busy) return;
    var video = $("liveVideo");
    if (video.readyState < 2 || !video.videoWidth) return;
    live.busy = true;
    try {
      var vw = video.videoWidth, vh = video.videoHeight;
      var c = document.createElement("canvas");
      c.width = Math.round(vw * 0.8); c.height = Math.round(vh * 0.56);
      c.getContext("2d").drawImage(video, vw * 0.1, vh * 0.22, vw * 0.8, vh * 0.56, 0, 0, c.width, c.height);
      var res = await runOcr(preprocess(c, "document"));
      var text = cleanText(res.data.text);
      if (text && text !== live.text) {
        live.text = text;
        live.confidence = res.data.confidence || 0;
        var box = $("liveText");
        box.style.display = "block";
        box.textContent = text;
        liveStatus("Reading live — hold steady, or tap “Use this text”.");
      } else if (!text) {
        liveStatus("Looking… aim the box at printed text and hold steady.");
      }
    } catch (e) { /* keep the loop alive */ }
    live.busy = false;
  }

  async function startLive() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      liveStatus("Live camera is not available in this browser — you can still pick a photo instead.");
      return;
    }
    try {
      live.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" }, audio: false
      });
    } catch (e) {
      if (e && e.name === "NotAllowedError") liveStatus("Camera permission was denied — you can still pick a photo instead.");
      else if (e && e.name === "NotFoundError") liveStatus("No camera found on this device — you can still pick a photo instead.");
      else liveStatus("The camera could not be started — you can still pick a photo instead.");
      return;
    }
    $("liveVideo").srcObject = live.stream;
    $("liveWrap").style.display = "block";
    $("liveRow").style.display = "flex";
    $("btnLive").disabled = true;
    liveStatus("Loading the reading engine (first time only)…");
    getWorker().then(function () {
      liveStatus("Looking… aim the box at printed text and hold steady.");
      live.timer = setInterval(liveTick, 2400);
    }).catch(function (e) { liveStatus(e.message); stopLive(); });
  }

  function stopLive() {
    if (live.timer) { clearInterval(live.timer); live.timer = null; }
    if (live.stream) { live.stream.getTracks().forEach(function (t) { t.stop(); }); live.stream = null; }
    $("liveWrap").style.display = "none";
    $("liveRow").style.display = "none";
    $("btnLive").disabled = false;
  }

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
  $("btnUseLive").onclick = function () {
    if (live.text) { showResult(live.text, true, live.confidence); stopLive(); liveStatus("Saved below.", "checkCircle"); }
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
