/* Text Lens — read text out of a photo, entirely in the browser.
   OCR engine: Tesseract.js (open source), loaded from a CDN with fallbacks.
   The photo itself is never uploaded anywhere. */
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

if (typeof module !== "undefined" && module.exports) {
  module.exports = { MODES: MODES, cleanText: cleanText, wordCount: wordCount, findContacts: findContacts };
}

/* ---------- browser app ---------- */
(function () {
  if (typeof document === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  var LIBS = [
    "https://cdn.jsdelivr.net/npm/tesseract.js@5.0.5/dist/tesseract.min.js",
    "https://unpkg.com/tesseract.js@5.0.5/dist/tesseract.min.js"
  ];
  var workerPromise = null;
  var currentImg = null; // HTMLImageElement

  function setStatus(msg) { $("status").textContent = msg || ""; }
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

  function getWorker() {
    if (!workerPromise) {
      workerPromise = loadLib().then(function () {
        return Tesseract.createWorker("eng", 1, {
          logger: function (m) {
            if (m.status === "recognizing text") setProgress(m.progress || 0);
            else if (m.status) setStatus(m.status.charAt(0).toUpperCase() + m.status.slice(1) + "…");
          }
        });
      });
    }
    return workerPromise;
  }

  function preprocess(img, modeKey) {
    var mode = MODES[modeKey] || MODES.document;
    var w = img.naturalWidth, h = img.naturalHeight;
    var scale = Math.min(1, mode.maxDim / Math.max(w, h));
    if (mode.upscaleTo && w * scale < mode.upscaleTo && w < mode.upscaleTo) {
      scale = Math.min(2.5, mode.upscaleTo / w);
    }
    var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
    var c = document.createElement("canvas"); c.width = cw; c.height = ch;
    var ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, cw, ch);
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

  function showImage(url) {
    var img = new Image();
    img.onload = function () {
      currentImg = img;
      var p = $("preview");
      p.src = url; p.style.display = "block";
      $("scanRow").style.display = "flex";
      setStatus("Photo ready — tap “Read the text”.");
    };
    img.onerror = function () { setStatus("That image could not be opened."); };
    img.src = url;
  }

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
      var snippet = it.text.replace(/\s+/g, " ").slice(0, 110);
      div.innerHTML = "";
      var t = document.createElement("div"); t.className = "t"; t.textContent = snippet;
      var d = document.createElement("div"); d.className = "d";
      d.textContent = new Date(it.ts).toLocaleString() + " · " + wordCount(it.text) + " words";
      div.appendChild(t); div.appendChild(d);
      div.onclick = function () { showResult(it.text, false); window.scrollTo({ top: 0, behavior: "smooth" }); };
      box.appendChild(div);
    });
  }

  function showResult(text, save) {
    $("resultCard").style.display = "block";
    $("result").value = text;
    $("resultMeta").textContent = wordCount(text) + " words · " + text.length + " characters — you can edit it before copying.";
    var chips = $("chips"); chips.innerHTML = "";
    findContacts(text).forEach(function (c) {
      var a = document.createElement("a");
      a.href = c.href; a.textContent = (c.type === "phone" ? "📞 " : c.type === "email" ? "✉️ " : "🔗 ") + c.value;
      if (c.type === "url") { a.target = "_blank"; a.rel = "noopener"; }
      chips.appendChild(a);
    });
    if (save) addHistory(text);
  }

  async function scan() {
    if (!currentImg) return;
    $("btnScan").disabled = true;
    setStatus("Loading the reading engine (first time only)…");
    setProgress(0.02);
    try {
      var worker = await getWorker();
      setStatus("Reading…");
      var canvas = preprocess(currentImg, $("modeSel").value);
      var res = await worker.recognize(canvas);
      var text = cleanText(res.data.text);
      hideProgress();
      if (!text) {
        setStatus("No text found in that photo. Try a closer, sharper shot, or the Signboard mode for signs.");
      } else {
        setStatus("Done ✅");
        showResult(text, true);
      }
    } catch (e) {
      hideProgress();
      setStatus(e.message || "Something went wrong while reading.");
    }
    $("btnScan").disabled = false;
  }

  /* wiring */
  var fileInput = $("fileInput");
  $("btnPick").onclick = function () { fileInput.click(); };
  $("dropZone").onclick = function () { fileInput.click(); };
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
  $("btnCopy").onclick = async function () {
    var t = $("result").value;
    try { await navigator.clipboard.writeText(t); $("btnCopy").textContent = "Copied ✅"; }
    catch (e) { $("result").select(); document.execCommand("copy"); $("btnCopy").textContent = "Copied ✅"; }
    setTimeout(function () { $("btnCopy").textContent = "Copy text"; }, 1600);
  };
  $("btnSpeak").onclick = function () {
    var t = $("result").value.trim();
    if (!t || !("speechSynthesis" in window)) return;
    speechSynthesis.cancel();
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
