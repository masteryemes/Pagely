const $ = (id) => document.getElementById(id);
const PW = 900, PH = 1273; // A-series ratio canvas
let flip = null, pages = [], ratio = PH / PW, zoom = 1, timer = null, texts = [], boxes = [], hs = [], editing = false, pending = null, bookTitle = "flipbook";

try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
} catch (e) {}

function setMsg(t) { $("msg").textContent = t; }
function setProg(p) {
  const b = $("prog");
  b.style.display = p == null ? "none" : "block";
  if (p != null) b.firstChild.style.width = (p * 100) + "%";
}

function resetStageScroll() {
  const st = $("stage");
  if (st) {
    st.scrollTop = 0;
    st.scrollLeft = 0;
  }
}

const shrink = (s) => new Promise((r) => {
  const im = new Image();
  im.onload = () => {
    const w = Math.min(800, im.naturalWidth);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = Math.round(w * im.naturalHeight / im.naturalWidth);
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
    r(c.toDataURL("image/jpeg", .72));
  };
  im.onerror = () => r(s);
  im.src = s;
});

/* ---------- Text -> page images ---------- */
function textPages(text, title) {
  const out = [], pad = 90, lh = 34, maxW = PW - pad * 2;
  texts = [title];
  boxes = [[]];
  let pt = "", pb = [];
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = PW; c.height = PH;
    const x = c.getContext("2d");
    x.fillStyle = "#ffffff"; x.fillRect(0, 0, PW, PH);
    x.fillStyle = "#151515"; x.textBaseline = "top";
    return [c, x];
  };
  let [c, x] = mk();
  x.fillStyle = "#1E90FF"; x.fillRect(0, 0, PW, 14);
  x.fillStyle = "#151515"; x.font = "bold 64px Georgia,serif";
  let ty = PH * 0.34;
  wrap(x, title, maxW, 64 * 1.2).forEach((l) => { x.fillText(l, pad, ty); ty += 78; });
  x.font = "26px Georgia,serif"; x.fillStyle = "#28282B";
  x.fillText("Flipbook · " + new Date().toLocaleDateString(), pad, ty + 20);
  out.push(c.toDataURL("image/jpeg", .9));

  [c, x] = mk();
  let y = pad; x.font = "26px Georgia,serif"; let n = 1;
  const done = () => {
    x.fillStyle = "#55555c"; x.font = "20px Georgia,serif";
    x.fillText(String(n++), PW / 2 - 6, PH - 60);
    texts.push(pt); boxes.push(pb); pt = ""; pb = [];
    out.push(c.toDataURL("image/jpeg", .9));
    [c, x] = mk(); y = pad; x.font = "26px Georgia,serif";
  };

  text.split(/\n/).forEach((par) => {
    const isH = /^#{1,3}\s/.test(par);
    const p = par.replace(/^#{1,3}\s/, "");
    x.font = isH ? "bold 36px Georgia,serif" : "26px Georgia,serif";
    const lines = p.trim() === "" ? [""] : wrap(x, p, maxW);
    lines.forEach((l) => {
      if (y > PH - pad - 50) done();
      x.font = isH ? "bold 36px Georgia,serif" : "26px Georgia,serif";
      x.fillStyle = isH ? "#151515" : "#28282B";
      pt += l + " ";
      x.fillText(l, pad, y);
      pb.push({ s: l, x: pad / PW, y: (y - 2) / PH, w: x.measureText(l).width / PW, h: (isH ? 44 : lh) / PH });
      y += isH ? 50 : lh;
    });
    y += isH ? 6 : 8;
  });
  if (y > pad + 20) done();
  return out;
}

function wrap(x, t, w) {
  const words = t.split(/\s+/), lines = [];
  let cur = "";
  words.forEach((wd) => {
    const test = cur ? cur + " " + wd : wd;
    if (x.measureText(test).width > w && cur) { lines.push(cur); cur = wd; }
    else cur = test;
  });
  if (cur) lines.push(cur);
  return lines;
}

/* ---------- Loaders ---------- */
async function loadPDF(file) {
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const n = Math.min(pdf.numPages, 1000), out = [];
  texts = []; boxes = [];

  const isMobile = window.innerWidth <= 640;
  const isLarge = n > (isMobile ? 150 : 300);
  const targetW = isLarge ? 750 : 1100;
  const jpgQuality = isLarge ? 0.72 : 0.85;

  for (let i = 1; i <= n; i++) {
    const pg = await pdf.getPage(i), base = pg.getViewport({ scale: 1 });
    const vp = pg.getViewport({ scale: targetW / base.width });
    const c = document.createElement("canvas");
    c.width = vp.width;
    c.height = vp.height;

    await pg.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    const tc = await pg.getTextContent();

    texts.push(tc.items.map((t) => t.str).join(" "));
    boxes.push(tc.items.filter((t) => t.str.trim()).map((t) => {
      const m = pdfjsLib.Util.transform(vp.transform, t.transform), fh = Math.hypot(m[2], m[3]);
      return {
        s: t.str,
        x: m[4] / vp.width,
        y: (m[5] - fh * 0.85) / vp.height,
        w: t.width * vp.scale / vp.width,
        h: fh * 1.05 / vp.height
      };
    }));

    out.push(c.toDataURL("image/jpeg", jpgQuality));

    // Release canvas backing memory promptly on big PDFs
    c.width = 0;
    c.height = 0;

    setProg(i / n);
    setMsg(`Rendering page ${i} of ${n}…`);
    if (i === 1) ratio = vp.height / vp.width;
  }
  return out;
}

const readURL = (f) => new Promise((r) => {
  const fr = new FileReader();
  fr.onload = () => r(fr.result);
  fr.readAsDataURL(f);
});

async function loadImages(files) {
  texts = []; boxes = [];
  const out = [];
  for (let i = 0; i < files.length; i++) {
    const u = await readURL(files[i]);
    out.push(u);
    setProg((i + 1) / files.length);
    if (i === 0) {
      await new Promise((r) => {
        const im = new Image();
        im.onload = () => { ratio = im.naturalHeight / im.naturalWidth; r(); };
        im.src = u;
      });
    }
  }
  return out;
}

async function handle(files) {
  files = [...files];
  if (!files.length) return;
  const f = files[0], ext = f.name.split(".").pop().toLowerCase(), title = f.name.replace(/\.[^.]+$/, "");
  setProg(0);
  setMsg("Reading " + f.name + "…");
  bookTitle = title.replace(/[^\w-]+/g, "_") || "flipbook";
  try {
    let pgs;
    if (f.type.startsWith("image/") || files.every((x) => x.type.startsWith("image/"))) {
      pgs = await loadImages(files.filter((x) => x.type.startsWith("image/")));
    } else if (ext === "pdf") {
      pgs = await loadPDF(f);
    } else if (ext === "docx") {
      const r = await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() });
      ratio = PH / PW;
      pgs = textPages(r.value, title);
    } else if (["txt", "md", "markdown"].includes(ext)) {
      ratio = PH / PW;
      pgs = textPages(await f.text(), title);
    } else {
      throw new Error("Unsupported file type: ." + ext);
    }
    hs = [];
    build(pgs);
    resetStageScroll();
    setMsg(`Done: ${pgs.length} pages. Drag a page corner or use the arrow keys.`);
  } catch (e) {
    console.error(e);
    setMsg("Couldn’t open that file: " + e.message);
  }
  setProg(null);
}

/* ---------- Flipbook ---------- */
function build(p) {
  pages = p;
  clearInterval(timer);
  if (typeof reading !== "undefined" && reading) stopRead();
  $("auto").textContent = "▷ Auto";
  if (flip) { try { flip.destroy(); } catch (e) {} }

  const fresh = document.createElement("div");
  fresh.id = "book";
  $("zoom").replaceChildren(fresh);

  // Compute page dimensions that ALWAYS fit completely inside #stage
  const stage = $("stage");
  const isMobile = window.innerWidth <= 640;
  const availW = Math.max(240, (stage.clientWidth || window.innerWidth) - (isMobile ? 20 : 40));
  const availH = Math.max(320, (stage.clientHeight || window.innerHeight * 0.68) - (isMobile ? 20 : 40));

  // In portrait (single page) use full availW; in landscape (2-page spread) halve availW
  const maxPageW = isMobile ? availW : availW / 2;
  const W = Math.floor(Math.min(maxPageW, availH / ratio));
  const H = Math.floor(W * ratio);

  fresh.innerHTML = pages.map((s, i) => `<div class="pg" data-i="${i}"><img src="${s}" alt=""><div class="sh" data-i="${i}"></div><div class="hl"></div></div>`).join("");
  flip = new St.PageFlip(fresh, {
    width: W,
    height: H,
    size: "fixed", // prevents StPageFlip from expanding taller than #stage
    showCover: true,
    maxShadowOpacity: .5,
    drawShadow: true,
    flippingTime: +$("spd").value,
    usePortrait: true,
    mobileScrollSupport: false
  });

  flip.loadFromHTML(fresh.querySelectorAll(".pg"));
  flip.on("flip", upd);
  flip.on("init", upd);
  renderHS();

  const sl = $("slider");
  sl.max = pages.length;
  sl.value = 1;
  $("thumbs").innerHTML = pages.map((s, i) => `<img src="${s}" data-i="${i}" alt="Page ${i + 1}">`).join("");
  upd();
}

function upd() {
  if (!flip) return;
  const i = flip.getCurrentPageIndex(), n = pages.length;
  $("slider").value = i + 1;
  $("pn").textContent = (i === 0 || (i === n - 1 && n % 2 === 0) ? `Page ${i + 1}` : `Pages ${i + 1}–${Math.min(i + 2, n)}`) + " / " + n;

  const thumbs = $("thumbs");
  thumbs.querySelectorAll("img").forEach((t) => {
    t.classList.toggle("cur", +t.dataset.i === i || (+t.dataset.i === i + 1 && i > 0));
  });

  // Scroll ONLY the thumbnail strip horizontally — never scroll the main page window
  const cur = thumbs.querySelector("img.cur");
  if (cur) {
    const targetLeft = cur.offsetLeft - (thumbs.clientWidth / 2) + (cur.clientWidth / 2);
    thumbs.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }
}

function go(f) { if (flip) f(flip); }

/* ---------- Controls ---------- */
$("next").onclick = () => go((f) => f.flipNext());
$("prev").onclick = () => go((f) => f.flipPrev());
$("first").onclick = () => go((f) => f.flip(0));
$("last").onclick = () => go((f) => f.flip(pages.length - 1));
$("slider").oninput = (e) => go((f) => f.turnToPage(+e.target.value - 1));
$("thumbs").onclick = (e) => { if (e.target.dataset.i !== undefined) go((f) => f.flip(+e.target.dataset.i)); };
$("th").onclick = () => $("thumbs").classList.toggle("hide");

const setZ = (z) => {
  zoom = Math.max(.6, Math.min(2.2, z));
  $("zoom").style.transform = `scale(${zoom})`;
  $("stage").style.overflow = zoom > 1 ? "auto" : "hidden";
};
$("zi").onclick = () => setZ(zoom + .2);
$("zo").onclick = () => setZ(zoom - .2);

$("auto").onclick = () => {
  if (timer) {
    clearInterval(timer);
    timer = null;
    $("auto").textContent = "▷ Auto";
    return;
  }
  $("auto").textContent = "❚❚ Stop";
  timer = setInterval(() => {
    if (!flip) return;
    if (flip.getCurrentPageIndex() >= pages.length - 2) flip.flip(0);
    else flip.flipNext();
  }, 2600);
};

$("fs").onclick = () => {
  const v = $("viewer");
  try {
    document.fullscreenElement ? document.exitFullscreen() : v.requestFullscreen();
  } catch (e) {}
};

$("bg").oninput = (e) => { $("stage").style.background = e.target.value; $("viewer").style.background = e.target.value; };
$("spd").onchange = () => {
  if (pages.length) {
    const i = flip.getCurrentPageIndex();
    build(pages);
    flip.turnToPage(i);
  }
};
$("theme").onclick = () => {
  const r = document.documentElement;
  const d = r.dataset.theme === "dark" || (!r.dataset.theme && matchMedia("(prefers-color-scheme:dark)").matches);
  r.dataset.theme = d ? "light" : "dark";
  $("stage").style.background = "";
  $("viewer").style.background = "";
};

addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT") return;
  if (e.key === "ArrowRight") go((f) => f.flipNext());
  if (e.key === "ArrowLeft") go((f) => f.flipPrev());
});

$("file").onchange = (e) => handle(e.target.files);
const dz = $("drop");
["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("on"); }));
["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("on"); }));
dz.addEventListener("drop", (e) => handle(e.dataTransfer.files));
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => { e.preventDefault(); if (!dz.contains(e.target)) handle(e.dataTransfer.files); });

/* ---------- Sample ---------- */
const sample = `# Welcome to Pagely
Drop a PDF, Word file, text file, or a set of images above and this viewer turns it into a realistic page-turning flipbook.

# Try it out
Drag a page corner to flip, click the edges, use the slider, or press the arrow keys. Tap the thumbnails to jump to any page.

# Controls
Zoom in and out with the plus and minus buttons. Auto-play flips through the book hands-free. Fullscreen gives a clean reading mode, and the backdrop colour picker lets you match your brand.

# Privacy
Files are processed entirely in your browser, and your saved shelf lives per Google account in your browser storage.

Happy publishing!`;

function loadSample() {
  hs = [];
  ratio = PH / PW;
  build(textPages(sample, "Your First Flipbook"));
  resetStageScroll();
  setMsg("Sample loaded. Upload your own file to replace it.");
}

/* ---------- Hotspots ---------- */
function embedEl(u) {
  const yt = u.match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/), vm = u.match(/vimeo\.com\/(\d+)/);
  let e;
  if (yt || vm) {
    e = document.createElement("iframe");
    e.src = yt ? "https://www.youtube.com/embed/" + yt[1] + "?autoplay=1" : "https://player.vimeo.com/video/" + vm[1];
    e.allow = "autoplay; fullscreen";
    e.allowFullscreen = true;
    e.style.cssText = "width:100%;aspect-ratio:16/9;border:0";
  } else if (/\.(mp4|webm|ogg)(\?|$)/i.test(u)) {
    e = document.createElement("video");
    e.src = u; e.controls = true; e.autoplay = true;
    e.style.cssText = "width:100%";
  }
  return e;
}

function openHS(h) {
  if (h.t === "link") { window.open(h.u, "_blank", "noopener"); return; }
  const c = $("pc"), a = $("po");
  c.innerHTML = ""; a.style.display = "none";
  if (h.t === "note") {
    const p = document.createElement("p");
    p.textContent = h.u;
    c.append(p);
  } else {
    const e = embedEl(h.u);
    if (e) c.append(e);
    a.href = h.u;
    a.style.display = "";
  }
  $("pop").classList.add("on");
}

function rectOf(s, e) {
  const b = s.b;
  return {
    x: (Math.min(s.x, e.clientX) - b.left) / b.width * 100,
    y: (Math.min(s.y, e.clientY) - b.top) / b.height * 100,
    w: Math.abs(e.clientX - s.x) / b.width * 100,
    h: Math.abs(e.clientY - s.y) / b.height * 100
  };
}

function initDraw(l, i) {
  let s = null, r = null;
  ["mousedown", "touchstart"].forEach((n) => l.addEventListener(n, (e) => { if (editing) e.stopPropagation(); }));
  l.onpointerdown = (e) => {
    if (!editing || e.target !== l) return;
    s = { x: e.clientX, y: e.clientY, b: l.getBoundingClientRect() };
    r = document.createElement("div"); r.className = "hs draw";
    l.append(r); l.setPointerCapture(e.pointerId);
  };
  l.onpointermove = (e) => {
    if (!s) return;
    const q = rectOf(s, e);
    r.style.cssText = `left:${q.x}%;top:${q.y}%;width:${q.w}%;height:${q.h}%`;
  };
  l.onpointerup = (e) => {
    if (!s) return;
    const q = rectOf(s, e);
    r.remove(); s = null;
    if (q.w > 3 && q.h > 2) {
      pending = { p: i, ...q };
      $("ht").value = "link"; $("hu").value = ""; $("hu").placeholder = "https://…";
      $("dlg").classList.add("on");
    }
  };
}

function renderHS() {
  $("book").classList.toggle("editing", editing);
  document.querySelectorAll("#book .pg").forEach((pg) => {
    const i = +pg.dataset.i;
    const l = pg.querySelector(".hl");
    if (!l) return;
    if (!l._d) { l._d = 1; initDraw(l, i); }
    l.querySelectorAll(".hs").forEach((n) => n.remove());
    hs.filter((h) => h.p === i).forEach((h) => {
      const d = document.createElement("div");
      d.className = "hs";
      d.style.cssText = `left:${h.x}%;top:${h.y}%;width:${h.w}%;height:${h.h}%`;
      d.title = h.t === "note" ? h.u : h.t === "video" ? "Play video" : h.u;
      d.textContent = h.t === "video" ? "▶" : h.t === "note" ? "i" : "↗";
      d.onmousedown = d.ontouchstart = (e) => e.stopPropagation();
      if (editing) {
        const b = document.createElement("b");
        b.textContent = "✕";
        b.onclick = (ev) => { ev.stopPropagation(); hs = hs.filter((z) => z !== h); renderHS(); };
        d.append(b);
      }
      d.onclick = () => { if (!editing) openHS(h); };
      l.append(d);
    });
  });
}

$("ed").onclick = () => {
  editing = !editing;
  $("ed").textContent = editing ? "✓ Done" : "✎ Hotspots";
  $("ed").classList.toggle("pri", editing);
  renderHS();
  setMsg(editing ? "Drag on any page to draw a hotspot. Click ✕ on a hotspot to delete it." : "");
};
$("ht").onchange = () => { $("hu").placeholder = $("ht").value === "note" ? "Text to show…" : "https://…"; };
$("hc").onclick = () => { $("dlg").classList.remove("on"); pending = null; };
$("hk").onclick = () => {
  const t = $("ht").value, u = $("hu").value.trim();
  if (!u || (t !== "note" && !/^https:\/\//i.test(u))) {
    $("hu").value = "";
    $("hu").placeholder = t === "note" ? "Enter some text" : "Enter a full https:// address";
    return;
  }
  hs.push({ ...pending, t, u });
  pending = null;
  $("dlg").classList.remove("on");
  renderHS();
};
$("px").onclick = () => { $("pop").classList.remove("on"); $("pc").innerHTML = ""; };

/* ---------- Search ---------- */
function paintHL(q) {
  document.querySelectorAll(".sh").forEach((l) => {
    l.innerHTML = "";
    if (!q) return;
    (boxes[+l.dataset.i] || []).forEach((b) => {
      const t = b.s.toLowerCase();
      let k = t.indexOf(q);
      while (k >= 0) {
        const d = document.createElement("i");
        d.style.cssText = "left:" + (b.x + b.w * k / t.length) * 100 + "%;top:" + b.y * 100 + "%;width:" + b.w * q.length / t.length * 100 + "%;height:" + b.h * 100 + "%";
        l.append(d);
        k = t.indexOf(q, k + q.length);
      }
    });
  });
}

function search() {
  const q = $("q").value.trim().toLowerCase(), R = $("res");
  R.innerHTML = ""; paintHL(q);
  document.querySelectorAll("#thumbs img").forEach((t) => t.classList.remove("hit"));
  if (!texts.some((t) => t && t.trim())) { $("qc").textContent = "No searchable text in this book (scanned images need OCR)."; return; }
  if (!q) { $("qc").textContent = ""; return; }
  let n = 0;
  texts.forEach((t, i) => {
    const k = t.toLowerCase().indexOf(q);
    if (k < 0) return;
    n++;
    const b = document.createElement("button"), s = Math.max(0, k - 40), pg = document.createElement("b"), m = document.createElement("mark");
    pg.textContent = "Page " + (i + 1) + ": ";
    m.textContent = t.slice(k, k + q.length);
    b.append(pg, "…" + t.slice(s, k), m, t.slice(k + q.length, k + q.length + 70) + "…");
    b.onclick = () => { if (flip) flip.flip(i); };
    R.append(b);
    const th = document.querySelector('#thumbs img[data-i="' + i + '"]');
    if (th) th.classList.add("hit");
  });
  $("qc").textContent = n ? n + " page" + (n > 1 ? "s" : "") + " found" : "No matches";
}
$("qb").onclick = search;
$("q").onkeydown = (e) => { if (e.key === "Enter") search(); };

/* ---------- Read aloud ---------- */
let reading = false, tok = 0, currentAudio = null;

let voicePollTimer = null;

function loadVoices() {
  const sel = $("vc");
  if (!sel) return;

  if (!("speechSynthesis" in window)) {
    sel.innerHTML = '<option value="default">Default device voice</option>';
    return;
  }

  const vs = speechSynthesis.getVoices() || [];
  if (!vs.length) {
    if (!sel.options.length) {
      sel.innerHTML = '<option value="default">Default device voice (loading…)</option>';
    }
    return;
  }

  const prevVal = sel.value;
  sel.innerHTML = '<option value="default">Default device voice</option>';
  vs.forEach((v, i) => {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = `${v.name} (${v.lang})`;
    sel.append(o);
  });

  if (prevVal && [...sel.options].some((o) => o.value === prevVal)) {
    sel.value = prevVal;
  } else {
    const pre = (navigator.language || "en").slice(0, 2).toLowerCase();
    const k = vs.findIndex((v) => (v.lang || "").toLowerCase().startsWith(pre));
    if (k >= 0) sel.value = String(k);
  }
}

function startVoiceDiscovery() {
  if (($("ttsEngine")?.value || "browser") !== "browser") return;
  loadVoices();
  clearInterval(voicePollTimer);
  let attempts = 0;
  voicePollTimer = setInterval(() => {
    attempts++;
    loadVoices();
    const hasRealVoices = (speechSynthesis.getVoices?.() || []).length > 0;
    if (hasRealVoices || attempts >= 12) {
      clearInterval(voicePollTimer);
      voicePollTimer = null;
    }
  }, 400);
}

if ("speechSynthesis" in window) {
  startVoiceDiscovery();
  speechSynthesis.addEventListener("voiceschanged", loadVoices);
}

$("vc")?.addEventListener("pointerdown", () => {
  if (($("ttsEngine")?.value || "browser") === "browser") startVoiceDiscovery();
});

const KOKORO_VOICES = [
  ["af_heart", "Heart (US Female)"],
  ["af_bella", "Bella (US Female)"],
  ["af_nicole", "Nicole (US Female)"],
  ["am_adam", "Adam (US Male)"],
  ["am_michael", "Michael (US Male)"],
  ["bf_emma", "Emma (UK Female)"],
  ["bm_george", "George (UK Male)"]
];

function refreshVoiceList() {
  const engine = $("ttsEngine")?.value || "browser";
  const sel = $("vc");
  if (!sel) return;

  if (engine === "kokoro") {
    sel.innerHTML = "";
    KOKORO_VOICES.forEach(([id, label]) => {
      const o = document.createElement("option");
      o.value = id;
      o.textContent = label;
      sel.append(o);
    });
  } else {
    loadVoices();
  }
}

$("ttsEngine")?.addEventListener("change", () => {
  if (reading) stopRead();
  refreshVoiceList();
});

if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }

function stopRead() {
  reading = false;
  tok++;
  try { speechSynthesis.cancel(); } catch (e) {}
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.src = "";
    } catch (e) {}
    currentAudio = null;
  }
  $("rd").textContent = "🔊 Read";
  $("rd").classList.remove("pri");
}

function getCurrentPageNarrationText() {
  if (!flip) return "";
  const i = flip.getCurrentPageIndex(), n = pages.length;
  let t = texts[i] || "";
  if (i > 0 && i + 1 < n && flip.getOrientation() === "landscape") {
    t += " " + (texts[i + 1] || "");
  }
  return t.trim();
}

function speakBrowserSentences(text, onDone) {
  const my = tok;
  const parts = (text.match(/[^.!?]+[.!?]*\s*/g) || []).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) { onDone(); return; }

  let k = 0;
  const step = () => {
    if (!reading || my !== tok) return;
    if (k >= parts.length) { onDone(); return; }
    const u = new SpeechSynthesisUtterance(parts[k++]);
    const rawIdx = $("vc")?.value;
    const voices = speechSynthesis.getVoices?.() || [];
    const v = rawIdx !== "default" ? voices[+rawIdx] : null;
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    }
    u.rate = +$("rs").value;
    u.onend = step;
    u.onerror = (e) => { if (e.error !== "interrupted" && e.error !== "canceled") stopRead(); };
    speechSynthesis.speak(u);
  };
  step();
}

async function playNarration(text, onDone) {
  const my = tok;
  const engine = $("ttsEngine")?.value || "browser";

  if (engine === "kokoro" && window.PagelyKokoro?.speak) {
    try {
      const audioUrl = await window.PagelyKokoro.speak(text, {
        voice: $("vc").value,
        speed: +$("rs").value
      });
      if (!reading || my !== tok) return;
      const audio = new Audio(audioUrl);
      currentAudio = audio;
      audio.onended = () => { currentAudio = null; if (reading && my === tok) onDone(); };
      audio.onerror = () => { currentAudio = null; if (reading && my === tok) onDone(); };
      await audio.play();
      return;
    } catch (e) {
      if (!reading || my !== tok) return;
      setMsg("AI voice unavailable, falling back to browser voice.");
    }
  }

  speakBrowserSentences(text, onDone);
}

function speakPage() {
  if (!reading || !flip) return;
  const my = ++tok;
  const prevIndex = flip.getCurrentPageIndex();
  const text = getCurrentPageNarrationText();

  const advance = () => {
    if (!reading || my !== tok) return;
    flip.flipNext();
    setTimeout(() => {
      if (!reading || my !== tok) return;
      flip.getCurrentPageIndex() === prevIndex ? stopRead() : speakPage();
    }, 1100);
  };

  if (!text) { advance(); return; }
  playNarration(text, advance);
}

$("rd").onclick = () => {
  if (reading) { stopRead(); return; }
  const hasText = texts.some((t) => t && t.trim());
  const hasKokoro = $("ttsEngine")?.value === "kokoro" && !!window.PagelyKokoro?.speak;
  if (!hasText) { setMsg("This book has no text to read (scanned images need OCR)."); return; }
  if (!hasKokoro && !("speechSynthesis" in window)) { setMsg("Read aloud isn’t supported in this browser."); return; }
  reading = true;
  $("rd").textContent = "⏹ Stop";
  $("rd").classList.add("pri");
  speakPage();
};

/* ---------- Export standalone HTML ---------- */
const HS_CSS = ".sh{position:absolute;inset:0;pointer-events:none}.sh i{position:absolute;background:rgba(30,144,255,.32);mix-blend-mode:multiply;border-radius:2px}.hl{position:absolute;inset:0;pointer-events:none}.hs{position:absolute;pointer-events:auto;border:2px solid #1E90FF;background:rgba(30,144,255,.18);border-radius:6px;display:flex;align-items:center;justify-content:center;color:#1E90FF;font-weight:700;cursor:pointer}.modal{position:fixed;inset:0;background:rgba(21,21,21,.62);display:none;align-items:center;justify-content:center;z-index:50;padding:20px}.modal.on{display:flex}.card{background:#ffffff;color:#151515;border-radius:14px;padding:18px;width:min(760px,100%);display:flex;flex-direction:column;gap:10px}.row{display:flex;gap:8px;justify-content:flex-end;align-items:center}#res{max-height:140px;overflow:auto;background:#ffffff}#res:empty{display:none}#res button{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid #dce5f2;border-radius:0;color:#151515}mark{background:#1E90FF;color:#ffffff}";
const EXP_CSS = "body{margin:0;height:100dvh;display:flex;flex-direction:column;background:#eef6ff;color:#151515;font:14px system-ui,sans-serif}#s{flex:1;display:flex;align-items:center;justify-content:center;padding:14px;overflow:auto}#book{filter:drop-shadow(0 12px 28px rgba(21,21,21,.22))}.pg{background:#ffffff;overflow:hidden}.pg img{width:100%;height:100%;object-fit:contain;display:block;pointer-events:none}.bar{display:flex;gap:8px;align-items:center;padding:8px 12px;background:#ffffff;border-top:1px solid #dce5f2}button{font:inherit;padding:6px 12px;border:1px solid #dce5f2;background:#ffffff;color:#151515;border-radius:8px;cursor:pointer}button:hover{border-color:#1E90FF;color:#1E90FF}#q{flex:1;min-width:100px;padding:6px 10px;border:1px solid #dce5f2;border-radius:8px;font:inherit;color:#151515}" + HS_CSS;
const EXP_BODY = '<div id="s"><div id="book"></div></div><div class="bar"><button id="pv">◀</button><span id="pn"></span><button id="nx">▶</button><input id="q" placeholder="Search…"><button id="qb">Go</button><span id="qc"></span><button id="fs">⛶</button></div><div id="res"></div><div id="pop" class="modal"><div class="card"><div id="pc"></div><div class="row"><a id="po" target="_blank" rel="noopener">Open in new tab</a><button id="px">Close</button></div></div></div>';

function viewer() {
  const D = JSON.parse($("d").textContent), bk = $("book"), W = 480, H = Math.round(W * D.r);
  texts = D.t; boxes = D.b || [];
  bk.innerHTML = D.p.map((s, i) => '<div class="pg" data-i="' + i + '"><img src="' + s + '"><div class="sh" data-i="' + i + '"></div><div class="hl"></div></div>').join("");
  const f = new St.PageFlip(bk, { width: W, height: H, size: "stretch", minWidth: 240, maxWidth: 760, minHeight: 240 * D.r, maxHeight: 760 * D.r, showCover: true, maxShadowOpacity: .5, mobileScrollSupport: false });
  f.loadFromHTML(bk.querySelectorAll(".pg")); flip = f;
  const upd = () => {
    $("pn").textContent = (f.getCurrentPageIndex() + 1) + " / " + D.p.length;
    const st = $("s"); if (st) { st.scrollTop = 0; st.scrollLeft = 0; }
  };
  f.on("flip", upd); upd();
  bk.querySelectorAll(".hl").forEach((l) => D.h.filter((h) => h.p === +l.parentNode.dataset.i).forEach((h) => {
    const d = document.createElement("div");
    d.className = "hs";
    d.style.cssText = "left:" + h.x + "%;top:" + h.y + "%;width:" + h.w + "%;height:" + h.h + "%";
    d.textContent = h.t === "video" ? "▶" : h.t === "note" ? "i" : "↗";
    d.onmousedown = d.ontouchstart = (e) => e.stopPropagation();
    d.onclick = () => openHS(h);
    l.append(d);
  }));
  $("pv").onclick = () => f.flipPrev();
  $("nx").onclick = () => f.flipNext();
  $("fs").onclick = () => { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch (e) {} };
  $("qb").onclick = search;
  $("q").onkeydown = (e) => { if (e.key === "Enter") search(); };
  $("px").onclick = () => { $("pop").classList.remove("on"); $("pc").innerHTML = ""; };
  addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT") return;
    if (e.key === "ArrowRight") f.flipNext();
    if (e.key === "ArrowLeft") f.flipPrev();
  });
}

async function exportHTML() {
  if (!pages.length) return;
  try {
    const small = await Promise.all(pages.map(shrink));
    const json = JSON.stringify({ p: small, r: ratio, h: hs, t: texts, b: boxes }).replace(/</g, "\\u003c");
    const html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + bookTitle + '</title><style>' + EXP_CSS + '</style></head><body>' + EXP_BODY + '<script type="application/json" id="d">' + json + '<\/script><script src="https://cdn.jsdelivr.net/npm/page-flip@2.0.7/dist/js/page-flip.browser.js"><\/script><script>let texts=[],flip=null,boxes=[];const $=id=>document.getElementById(id);' + embedEl + ";" + openHS + ";" + search + ";" + paintHL + ";(" + viewer + ")()<\/script></body></html>";
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = bookTitle + "-flipbook.html";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    setMsg("Exported " + bookTitle + "-flipbook.html.");
  } catch (e) {
    setMsg("Export failed: " + ((e && e.message) || "unknown error"));
  }
}

$("exp").onclick = exportHTML;
$("demo").onclick = loadSample;
window.addEventListener("load", () => { if (!pages.length) loadSample(); });
