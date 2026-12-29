/* Squeeze — batch image compressor. Pure core (formatting, dimensions, CRC32, ZIP writer) first, then UI. */

/*PURE-START*/
const MIME = { webp: "image/webp", jpeg: "image/jpeg", png: "image/png" };
const EXT = { "image/webp": ".webp", "image/jpeg": ".jpg", "image/png": ".png" };

function formatBytes(n) {
 if (!Number.isFinite(n) || n < 0) return "—";
 if (n < 1024) return n + " B";
 const kb = n / 1024;
 if (kb < 1024) return (kb < 10 ? kb.toFixed(2) : kb.toFixed(1)) + " KB";
 const mb = kb / 1024;
 if (mb < 1024) return (mb < 10 ? mb.toFixed(2) : mb.toFixed(1)) + " MB";
 return (mb / 1024).toFixed(2) + " GB";
}
function savingsPercent(orig, newSize) {
 if (!orig || orig <= 0) return 0;
 return Math.round((1 - newSize / orig) * 100);
}
function clampQuality(q) {
 const n = Math.round(Number(q));
 if (!Number.isFinite(n)) return 80;
 return Math.max(1, Math.min(100, n));
}
function computeTargetDimensions(w, h, maxDim) {
 const mw = Math.max(1, Math.round(Number(w) || 1));
 const mh = Math.max(1, Math.round(Number(h) || 1));
 const m = Number(maxDim);
 if (!m || m <= 0) return { w: mw, h: mh };
 const cap = Math.floor(m);
 if (Math.max(mw, mh) <= cap) return { w: mw, h: mh };
 const s = cap / Math.max(mw, mh);
 return { w: Math.max(1, Math.round(mw * s)), h: Math.max(1, Math.round(mh * s)) };
}
function outputFilename(name, mime) {
 const ext = EXT[mime] || ".bin";
 let base = String(name === undefined || name === null ? "image" : name).replace(/\.[^.\/\\]+$/, "");
 if (!base) base = "image";
 return base + ext;
}
function uniqueNames(names) {
 const seen = new Map();
 return names.map(name => {
  const count = (seen.get(name) || 0) + 1;
  seen.set(name, count);
  if (count === 1) return name;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) + "-" + count + name.slice(dot) : name + "-" + count;
 });
}
function dosDateTime(date) {
 const d = date instanceof Date ? date : new Date(date);
 let y = d.getFullYear();
 if (y < 1980) y = 1980;
 const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
 const dateBits = (((y - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
 return { time, date: dateBits };
}
function crc32(bytes) {
 let crc = 0xFFFFFFFF;
 for (let i = 0; i < bytes.length; i++) {
  crc ^= bytes[i];
  for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
 }
 return (crc ^ 0xFFFFFFFF) >>> 0;
}
/* Minimal ZIP writer — STORE method (no compression; images are already compressed). */
function buildZip(files, date) {
 const enc = new TextEncoder();
 const { time, date: dt } = dosDateTime(date || new Date());
 const u16 = v => [v & 255, (v >> 8) & 255];
 const u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
 const parts = [];
 const central = [];
 let offset = 0;
 for (const f of files) {
  const nameB = enc.encode(f.name);
  const data = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
  const crc = crc32(data);
  const local = new Uint8Array([].concat(
   [0x50, 0x4b, 0x03, 0x04], u16(20), u16(0x0800), u16(0), u16(time), u16(dt),
   u32(crc), u32(data.length), u32(data.length), u16(nameB.length), u16(0)
  ));
  parts.push(local, nameB, data);
  central.push(new Uint8Array([].concat(
   [0x50, 0x4b, 0x01, 0x02], u16(20), u16(20), u16(0x0800), u16(0), u16(time), u16(dt),
   u32(crc), u32(data.length), u32(data.length), u16(nameB.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset)
  )), nameB);
  offset += local.length + nameB.length + data.length;
 }
 let cdSize = 0;
 for (const c of central) cdSize += c.length;
 const tail = new Uint8Array([].concat(
  [0x50, 0x4b, 0x05, 0x06], u16(0), u16(0), u16(files.length), u16(files.length), u32(cdSize), u32(offset), u16(0)
 ));
 const total = new Uint8Array(offset + cdSize + tail.length);
 let p = 0;
 for (const c of parts) { total.set(c, p); p += c.length; }
 for (const c of central) { total.set(c, p); p += c.length; }
 total.set(tail, p);
 return total;
}
/*PURE-END*/

/* ============================== UI ============================== */
(function () {
 const $ = id => document.getElementById(id);
 const dropZone = $("dropZone"), fileInput = $("fileInput"), controls = $("controls"), grid = $("grid");
 const emptyHint = $("emptyHint"), summary = $("summary"), zipBtn = $("zipBtn"), clearBtn = $("clearBtn");
 const fmtSeg = $("fmtSeg"), qRange = $("qRange"), qVal = $("qVal"), maxDimSel = $("maxDim");
 const modal = $("modal"), cmpStage = $("cmpStage"), cmpTop = $("cmpTop"), cmpTopImg = $("cmpTopImg");
 const cmpBottom = $("cmpBottom"), cmpBar = $("cmpBar");

 const settings = { format: "webp", quality: 80, maxDim: 0 };
 let entries = [];
 let nextId = 0;
 let cmpEntry = null;
 let cmpFrac = 0.5;
 let draggingCmp = false;
 let reprocessTimer = null;

 const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

 async function decodeImage(file) {
  if (typeof createImageBitmap === "function") {
   try {
    const bmp = await createImageBitmap(file);
    return { width: bmp.width, height: bmp.height, bitmap: bmp };
   } catch (_) {}
  }
  const url = URL.createObjectURL(file);
  try {
   const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("decode failed")); i.src = url; });
   return { width: img.naturalWidth, height: img.naturalHeight, bitmap: img };
  } finally {
   setTimeout(() => URL.revokeObjectURL(url), 15000);
  }
 }

 async function doEncode(e, snap) {
  const dims = computeTargetDimensions(e.origW, e.origH, snap.maxDim);
  const mime = MIME[snap.format];
  const cv = document.createElement("canvas");
  cv.width = dims.w; cv.height = dims.h;
  const ctx = cv.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (snap.format === "jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, dims.w, dims.h); }
  ctx.drawImage(e.bitmap, 0, 0, dims.w, dims.h);
  const q = snap.format === "png" ? undefined : clampQuality(snap.quality) / 100;
  const blob = await new Promise(res => cv.toBlob(res, mime, q));
  if (!blob) { e.status = "error"; e.error = "Could not encode image"; return; }
  if (e.newUrl) URL.revokeObjectURL(e.newUrl);
  e.blob = blob;
  e.newUrl = URL.createObjectURL(blob);
  e.newSize = blob.size;
  e.newW = dims.w; e.newH = dims.h;
  e.newMime = blob.type || mime;
  e.outName = outputFilename(e.name, e.newMime);
  e.fmt = snap.format;
  e.q = snap.format === "png" ? null : clampQuality(snap.quality);
  e.status = "ready";
 }

 async function encodeEntry(e, snap) {
  if (!e.bitmap) return;
  if (e.busy) { e.dirty = snap; return; }
  e.busy = true;
  e.status = "processing";
  renderGrid(); updateSummary();
  try { await doEncode(e, snap); }
  catch (err) { e.status = "error"; e.error = "Encode failed"; }
  finally { e.busy = false; if (e.status === "processing") e.status = e.blob ? "ready" : "error"; }
  renderGrid(); updateSummary();
  if (e.dirty) { const s = e.dirty; e.dirty = null; encodeEntry(e, s); }
 }

 function addFiles(fileList) {
  let added = 0;
  for (const f of fileList || []) {
   const isImage = (f.type && f.type.startsWith("image/")) || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name || "");
   if (!isImage) continue;
   const e = {
    id: ++nextId, name: f.name || ("pasted-" + nextId + ".png"), origUrl: URL.createObjectURL(f),
    origSize: f.size, origW: 0, origH: 0, status: "loading", busy: false, dirty: null
   };
   entries.push(e);
   added++;
   decodeImage(f).then(info => {
    e.bitmap = info.bitmap;
    e.origW = info.width; e.origH = info.height;
    return encodeEntry(e, { format: settings.format, quality: settings.quality, maxDim: settings.maxDim });
   }).catch(() => {
    e.status = "error"; e.error = "Could not read image";
    renderGrid(); updateSummary();
   });
  }
  if (added) { renderGrid(); updateVisibility(); updateSummary(); }
  fileInput.value = "";
 }

 function reprocessAll() {
  const snap = { format: settings.format, quality: settings.quality, maxDim: settings.maxDim };
  for (const e of entries) if (e.bitmap) encodeEntry(e, snap);
 }
 function scheduleReprocess() {
  clearTimeout(reprocessTimer);
  reprocessTimer = setTimeout(reprocessAll, 170);
 }

 function cardHTML(e) {
  const ready = e.status === "ready";
  const saved = ready ? savingsPercent(e.origSize, e.newSize) : 0;
  let badge = "";
  if (ready) badge = `<span class="save-badge ${saved < 0 ? "worse" : ""}">${saved >= 0 ? "−" + saved + "%" : "+" + Math.abs(saved) + "%"}</span>`;
  let state = "";
  if (e.status === "loading") state = `<div class="thumb-state">Reading…</div>`;
  else if (e.status === "processing") state = `<div class="thumb-state"><span class="spinner"></span>Compressing…</div>`;
  else if (e.status === "error") state = `<div class="thumb-state err">${esc(e.error || "Failed")}</div>`;
  const sizes = ready
   ? `${formatBytes(e.origSize)} <span class="arr">→</span> <b>${formatBytes(e.newSize)}</b>`
   : `${formatBytes(e.origSize)} <span class="arr">→</span> <b>…</b>`;
  const dimsTxt = ready
   ? `${e.origW}×${e.origH} → ${e.newW}×${e.newH} · ${e.newMime.split("/")[1].toUpperCase()}${e.q ? " " + e.q + "%" : ""}`
   : (e.origW ? `${e.origW}×${e.origH}` : "…");
  return `<article class="icard" data-id="${e.id}">
   <div class="thumb checker"><img src="${e.origUrl}" alt="" loading="lazy">${badge}${state}</div>
   <div class="ibody">
    <h4 title="${esc(e.name)}">${esc(e.name)}</h4>
    <div class="isizes">${sizes}</div>
    <div class="idims">${esc(dimsTxt)}</div>
    <div class="iactions">
     <button class="btn sm" data-act="compare" type="button" ${ready ? "" : "disabled"}>🔍 Compare</button>
     <button class="btn sm" data-act="download" type="button" ${ready ? "" : "disabled"} title="Download squeezed image">⬇</button>
     <button class="icon-btn" data-act="remove" type="button" title="Remove" aria-label="Remove image">✕</button>
    </div>
   </div>
  </article>`;
 }

 function renderGrid() {
  grid.innerHTML = entries.map(cardHTML).join("");
 }

 function updateSummary() {
  const ready = entries.filter(e => e.status === "ready");
  const totalOrig = entries.reduce((s, e) => s + (e.origSize || 0), 0);
  const totalNew = ready.reduce((s, e) => s + (e.newSize || 0), 0);
  const allDone = entries.length > 0 && ready.length === entries.length;
  const saved = ready.length ? savingsPercent(totalOrig, totalNew) : 0;
  let html = `<span class="chip"><b>${entries.length}</b> image${entries.length === 1 ? "" : "s"}</span>`;
  html += `<span class="chip"><b>${formatBytes(totalOrig)}</b> → <b>${formatBytes(totalNew)}</b></span>`;
  if (ready.length) {
   html += saved >= 0
    ? `<span class="chip good">saved <b>${saved}%</b> (${formatBytes(Math.max(0, totalOrig - totalNew))})</span>`
    : `<span class="chip warn">${Math.abs(saved)}% bigger</span>`;
  }
  if (entries.length && !allDone) html += `<span class="chip">compressing…</span>`;
  summary.innerHTML = html;
  zipBtn.disabled = ready.length === 0;
 }

 function updateVisibility() {
  const has = entries.length > 0;
  controls.hidden = !has;
  grid.hidden = !has;
  emptyHint.hidden = has;
  dropZone.classList.toggle("compact", has);
  $("dropTitle").textContent = has ? "Add more images" : "Drop images here";
 }

 function downloadEntry(e) {
  if (!e || e.status !== "ready" || !e.newUrl) return;
  const a = document.createElement("a");
  a.href = e.newUrl;
  a.download = e.outName;
  document.body.appendChild(a); a.click(); a.remove();
 }

 async function downloadZip() {
  const ready = entries.filter(e => e.status === "ready" && e.blob);
  if (!ready.length) return;
  const old = zipBtn.textContent;
  zipBtn.disabled = true; zipBtn.textContent = "Building ZIP…";
  try {
   const names = uniqueNames(ready.map(e => e.outName));
   const files = [];
   for (let i = 0; i < ready.length; i++) {
    const buf = await ready[i].blob.arrayBuffer();
    files.push({ name: names[i], data: new Uint8Array(buf) });
   }
   const bytes = buildZip(files, new Date());
   const blob = new Blob([bytes], { type: "application/zip" });
   const url = URL.createObjectURL(blob);
   const a = document.createElement("a");
   const d = new Date();
   a.href = url;
   a.download = "squeeze-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + ".zip";
   document.body.appendChild(a); a.click(); a.remove();
   setTimeout(() => URL.revokeObjectURL(url), 8000);
  } catch (err) {
   console.error(err);
  } finally {
   zipBtn.disabled = false; zipBtn.textContent = old;
  }
 }

 /* ---------- compare modal ---------- */
 function syncTopWidth() {
  cmpTopImg.style.width = cmpStage.clientWidth + "px";
 }
 function setCmpPos(frac) {
  cmpFrac = Math.max(0, Math.min(1, frac));
  const w = cmpStage.clientWidth;
  const x = cmpFrac * w;
  cmpTop.style.width = x + "px";
  cmpBar.style.left = x + "px";
 }
 function openCompare(e) {
  if (!e || e.status !== "ready" || !e.newUrl) return;
  cmpEntry = e;
  $("mTitle").textContent = e.name;
  cmpBottom.src = e.origUrl;
  cmpTopImg.src = e.newUrl;
  $("mNewLabel").textContent = `Squeezed · ${formatBytes(e.newSize)} · ${e.newW}×${e.newH}`;
  $("mOrigLabel").textContent = `Original · ${formatBytes(e.origSize)} · ${e.origW}×${e.origH}`;
  const saved = savingsPercent(e.origSize, e.newSize);
  $("mMeta").textContent = `${e.outName} · ${e.newMime.split("/")[1].toUpperCase()}${e.q ? " " + e.q + "%" : " lossless"} · ${saved >= 0 ? "saved " + saved + "%" : Math.abs(saved) + "% bigger"}`;
  modal.hidden = false;
  requestAnimationFrame(() => { syncTopWidth(); setCmpPos(0.5); });
 }
 function closeCompare() { modal.hidden = true; cmpEntry = null; }

 cmpStage.addEventListener("pointerdown", e => {
  draggingCmp = true;
  try { cmpStage.setPointerCapture(e.pointerId); } catch (_) {}
  const r = cmpStage.getBoundingClientRect();
  setCmpPos((e.clientX - r.left) / r.width);
 });
 cmpStage.addEventListener("pointermove", e => {
  if (!draggingCmp) return;
  const r = cmpStage.getBoundingClientRect();
  setCmpPos((e.clientX - r.left) / r.width);
 });
 const endCmpDrag = () => { draggingCmp = false; };
 cmpStage.addEventListener("pointerup", endCmpDrag);
 cmpStage.addEventListener("pointercancel", endCmpDrag);
 $("mClose").addEventListener("click", closeCompare);
 $("mDownload").addEventListener("click", () => downloadEntry(cmpEntry));
 modal.addEventListener("click", e => { if (e.target === modal) closeCompare(); });
 window.addEventListener("keydown", e => { if (e.key === "Escape" && !modal.hidden) closeCompare(); });
 window.addEventListener("resize", () => { if (!modal.hidden) { syncTopWidth(); setCmpPos(cmpFrac); } });

 /* ---------- wiring ---------- */
 grid.addEventListener("click", e => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const card = btn.closest(".icard");
  if (!card) return;
  const e2 = entries.find(x => x.id === Number(card.dataset.id));
  if (!e2) return;
  const act = btn.dataset.act;
  if (act === "compare") openCompare(e2);
  else if (act === "download") downloadEntry(e2);
  else if (act === "remove") {
   if (e2.newUrl) URL.revokeObjectURL(e2.newUrl);
   if (e2.origUrl) URL.revokeObjectURL(e2.origUrl);
   entries = entries.filter(x => x.id !== e2.id);
   renderGrid(); updateVisibility(); updateSummary();
  }
 });

 dropZone.addEventListener("click", () => fileInput.click());
 dropZone.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
 fileInput.addEventListener("change", () => addFiles(fileInput.files));

 window.addEventListener("dragover", e => { e.preventDefault(); dropZone.classList.add("over"); });
 window.addEventListener("dragleave", e => { if (!e.relatedTarget) dropZone.classList.remove("over"); });
 window.addEventListener("drop", e => {
  e.preventDefault();
  dropZone.classList.remove("over");
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
 });
 window.addEventListener("paste", e => {
  const items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  const files = [];
  for (const it of items) {
   if (it.kind === "file" && it.type && it.type.startsWith("image/")) {
    const f = it.getAsFile();
    if (f) {
     const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg").replace("svg+xml", "svg");
     files.push(new File([f], "pasted-" + Date.now() + "-" + (files.length + 1) + "." + ext, { type: f.type }));
    }
   }
  }
  if (files.length) { e.preventDefault(); addFiles(files); }
 });

 fmtSeg.addEventListener("click", e => {
  const b = e.target.closest("button[data-fmt]");
  if (!b) return;
  settings.format = b.dataset.fmt;
  [...fmtSeg.children].forEach(x => x.classList.toggle("active", x === b));
  $("qRange").disabled = settings.format === "png";
  $("qVal").textContent = settings.format === "png" ? "lossless" : settings.quality + "%";
  scheduleReprocess();
 });
 qRange.addEventListener("input", () => {
  settings.quality = clampQuality(qRange.value);
  qVal.textContent = settings.quality + "%";
  scheduleReprocess();
 });
 maxDimSel.addEventListener("change", () => {
  settings.maxDim = Number(maxDimSel.value) || 0;
  scheduleReprocess();
 });
 zipBtn.addEventListener("click", downloadZip);
 clearBtn.addEventListener("click", () => {
  for (const e of entries) {
   if (e.newUrl) URL.revokeObjectURL(e.newUrl);
   if (e.origUrl) URL.revokeObjectURL(e.origUrl);
   if (e.bitmap && typeof e.bitmap.close === "function") { try { e.bitmap.close(); } catch (_) {} }
  }
  entries = [];
  if (!modal.hidden) closeCompare();
  renderGrid(); updateVisibility(); updateSummary();
 });

 updateVisibility();
 updateSummary();
})();
