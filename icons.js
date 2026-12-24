/* Text Lens icon registry — custom SVG icons, zero emoji UI (UMD). */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.TextLensIcons = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* Bangees icon system — hand-drawn inline SVG registry.
     24px grid, 1.8 stroke, rounded caps/joins, currentColor.
     Same system as the hub / CutLab v2. */
  var F = ' fill="currentColor" stroke="none"';
  var ICONS = {
    scanText: '<circle cx="10.8" cy="10.8" r="6.6"/><path d="m20.6 20.6-4.9-4.9"/><path d="M7.6 8.6h6.4M7.6 11.4h4.4M7.6 14.2h5.4"/>',
    camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2L9.2 4.8A1.6 1.6 0 0 1 10.6 4h2.8a1.6 1.6 0 0 1 1.4.8L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5Z"/><circle cx="12" cy="13" r="3.6"/><path d="M18.6 10h.01" stroke-width="2.6"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.4"/><circle cx="9" cy="9.5" r="1.8"/><path d="m4.5 17.5 4.8-4.8 3.4 3.4 2.8-2.8 4 4"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2.4"/><path d="m16 10.6 5-3v8.8l-5-3"/>',
    crop: '<path d="M6.5 2.8v13.7a1.5 1.5 0 0 0 1.5 1.5h13.2"/><path d="M2.8 6.5h13.7a1.5 1.5 0 0 1 1.5 1.5v13.2"/>',
    reset: '<path d="M4.5 9.5A8 8 0 1 1 4 14"/><path d="M4.2 4.8v4.9h4.9"/>',
    copy: '<rect x="9" y="9" width="11.5" height="11.5" rx="2.2"/><path d="M5.5 15H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 3h9A1.5 1.5 0 0 1 15.5 4.5V5"/>',
    check: '<path d="m4.5 12.5 5 5L19.5 6.5"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.4 12.4 2.5 2.5 4.8-5.2"/>',
    volume: '<path d="M4 9.5v5h3.4L12.5 19V5L7.4 9.5Z"/><path d="M15.8 9.4a4 4 0 0 1 0 5.2M18.4 6.8a7.6 7.6 0 0 1 0 10.4"/>',
    download: '<path d="M12 3.5v11"/><path d="m7.2 10.4 4.8 4.8 4.8-4.8"/><path d="M4 17.5V19a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-1.5"/>',
    history: '<path d="M4.5 9.5A8 8 0 1 1 4 14"/><path d="M4.2 4.8v4.9h4.9"/><path d="M12 8v4.4l3 1.8"/>',
    trash: '<path d="M4.5 6.5h15M9.5 6V4.2A1.2 1.2 0 0 1 10.7 3h2.6a1.2 1.2 0 0 1 1.2 1.2V6"/><path d="M6.5 6.5l.9 12.2A1.8 1.8 0 0 0 9.2 20.5h5.6a1.8 1.8 0 0 0 1.8-1.8l.9-12.2"/><path d="M10 10.5v6M14 10.5v6"/>',
    phone: '<path d="M5.2 3.8h3.6l1.7 4.6-2.2 1.7a12.6 12.6 0 0 0 5.6 5.6l1.7-2.2 4.6 1.7v3.6a2 2 0 0 1-2.1 2A17.4 17.4 0 0 1 3.2 5.9a2 2 0 0 1 2-2.1Z"/>',
    mail: '<rect x="3" y="5.5" width="18" height="13" rx="2.4"/><path d="m4 7.5 8 6 8-6"/>',
    link: '<path d="M10.2 13.8a4.4 4.4 0 0 0 6.2 0l2.8-2.8a4.4 4.4 0 1 0-6.2-6.2l-1.5 1.5"/><path d="M13.8 10.2a4.4 4.4 0 0 0-6.2 0L4.8 13a4.4 4.4 0 1 0 6.2 6.2l1.5-1.5"/>',
    fileText: '<path d="M6.5 2.8h7L18.5 8v12.2a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 20.2V4.3A1.5 1.5 0 0 1 6.5 2.8Z"/><path d="M13.5 2.8V8h5"/><path d="M8.6 12.6h6.8M8.6 16h4.6"/>',
    signpost: '<path d="M12 21.5V9"/><path d="M5.5 4.2h11l2.8 2.4-2.8 2.4h-11Z"/><path d="M8.5 20.8h7"/>',
    monitor: '<rect x="3" y="4.5" width="18" height="12.5" rx="2.4"/><path d="M9.5 20.8h5M12 17v3.8"/>',
    shield: '<path d="M12 3 5 5.4v5.4c0 4.6 2.9 8.2 7 10.2 4.1-2 7-5.6 7-10.2V5.4Z"/><path d="m8.8 11.8 2.3 2.3 4.2-4.6"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7"/><path d="M12 15v2.2"/>',
    sparkles: '<path d="M11 3.5l1.7 5 5 1.7-5 1.7L11 17l-1.7-5.1-5-1.7 5-1.7Z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z"/>',
    arrowRight: '<path d="M4 12h15"/><path d="m13.5 6 6 6-6 6"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2.4"/>',
    wand: '<path d="m5 19 9.5-9.5"/><path d="M16.5 3.5l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9Z"/><path d="M19.5 12.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z"/><path d="M6.5 3.8l.5 1.4 1.4.5-1.4.5-.5 1.4L6 6.2l-1.4-.5L6 5.2Z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.8h.01" stroke-width="2.6"/>',
    type: '<path d="M5 6.5V4h14v2.5"/><path d="M12 4v16"/><path d="M9 20h6"/>',
    share: '<circle cx="6" cy="12" r="2.6"/><circle cx="17.5" cy="5.5" r="2.6"/><circle cx="17.5" cy="18.5" r="2.6"/><path d="m8.3 10.8 6.9-4M8.3 13.2l6.9 4"/>',
    play: '<path d="M7 4.8v14.4a1 1 0 0 0 1.5.9l11-7.2a1 1 0 0 0 0-1.7l-11-7.3A1 1 0 0 0 7 4.8Z"/>',
    pause: '<rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    highlighter: '<path d="m13.5 4.5 6 6L12 18H6.5v-5.5Z"/><path d="m11 7 6 6"/><path d="M4 21h16"/>',
    hand: '<path d="M8 12.5V6a1.6 1.6 0 0 1 3.2 0v4.5V4.8a1.6 1.6 0 0 1 3.2 0v5.7V6a1.6 1.6 0 0 1 3.2 0v7c0 4.4-2.8 7.5-6.6 7.5-3 0-4.7-1.4-6.3-4L3.2 13c-.5-1 .1-2.1 1.2-2.2.7-.1 1.3.3 1.8.9L8 14"/>',
    layers: '<path d="m12 3.5 9 4.7-9 4.7-9-4.7Z"/><path d="m3.8 12.5 8.2 4.3 8.2-4.3"/><path d="m3.8 16.7 8.2 4.3 8.2-4.3"/>'
  };

  function icon(name, size, cls) {
    var body = ICONS[name] || ICONS.info;
    size = size || 20;
    return '<svg class="ic' + (cls ? " " + cls : "") + '" width="' + size +
      '" height="' + size + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      body + "</svg>";
  }

  return { ICONS: ICONS, icon: icon };
});
