/* ---------- Google Sign-In + Per-User IndexedDB Shelf ---------- */
// Replace with your Web OAuth Client ID from Google Cloud Console
// (Authorized JavaScript origins: e.g. https://<username>.github.io)
const GOOGLE_CLIENT_ID = "YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com";
const DB_NAME = "pagely_shelf_db";
const STORE_NAME = "books";
const SESSION_KEY = "pagely_google_user";

let googleUser = null;
let shelfDB = null;
let shelfList = [];
let tokenClient = null;

function decodeJwtPayload(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part));
  } catch (e) {
    return null;
  }
}

function openShelfDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "uidKey" });
        store.createIndex("ownerId", "ownerId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getAllBooksForUser(ownerId) {
  return new Promise((resolve, reject) => {
    if (!shelfDB || !ownerId) return resolve([]);
    const tx = shelfDB.transaction(STORE_NAME, "readonly");
    const idx = tx.objectStore(STORE_NAME).index("ownerId");
    const req = idx.getAll(ownerId);
    req.onsuccess = () => {
      const list = (req.result || []).sort((a, b) => (b.created || 0) - (a.created || 0));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

function putBookRecord(record) {
  return new Promise((resolve, reject) => {
    const tx = shelfDB.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function deleteBookRecord(uidKey) {
  return new Promise((resolve, reject) => {
    const tx = shelfDB.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(uidKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function setGoogleUser(profile) {
  googleUser = profile;
  if (profile) {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(profile));
  } else {
    sessionStorage.removeItem(SESSION_KEY);
  }
  updateAuthUI();
  if (googleUser) {
    shelfList = await getAllBooksForUser(googleUser.id);
  } else {
    shelfList = [];
  }
  drawShelf();
}

function updateAuthUI() {
  const si = $("si");
  const so = $("so");
  const badge = $("userBadge");
  if (googleUser) {
    si.hidden = true;
    so.hidden = false;
    badge.hidden = false;
    badge.innerHTML = (googleUser.picture ? `<img src="${googleUser.picture}" alt="">` : "") +
      `<span>${googleUser.name || googleUser.email || "Google User"}</span>`;
  } else {
    si.hidden = false;
    so.hidden = true;
    badge.hidden = true;
    badge.innerHTML = "";
  }
}

function triggerGoogleSignIn() {
  if (!GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID.startsWith("YOUR_GOOGLE_CLIENT_ID")) {
    setMsg("Set GOOGLE_CLIENT_ID in shelf.js with your Google Cloud OAuth Client ID for GitHub Pages.");
    return;
  }
  if (window.google?.accounts?.oauth2) {
    if (!tokenClient) {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: "openid email profile",
        callback: async (resp) => {
          if (resp.error) {
            setMsg("Google sign-in failed: " + resp.error);
            return;
          }
          try {
            const infoRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
              headers: { Authorization: "Bearer " + resp.access_token }
            });
            const info = await infoRes.json();
            await setGoogleUser({
              id: info.sub,
              name: info.name,
              email: info.email,
              picture: info.picture
            });
            setMsg("Signed in as " + (info.name || info.email) + ".");
          } catch (e) {
            setMsg("Couldn't fetch Google profile: " + e.message);
          }
        }
      });
    }
    tokenClient.requestAccessToken();
  } else {
    setMsg("Google Sign-In script is still loading. Please try again in a moment.");
  }
}

async function signOutGoogle() {
  if (window.google?.accounts?.id) {
    try { google.accounts.id.disableAutoSelect(); } catch (e) {}
  }
  await setGoogleUser(null);
  setMsg("Signed out of Google.");
}

async function initShelf() {
  shelfDB = await openShelfDB();
  const savedSession = sessionStorage.getItem(SESSION_KEY);
  if (savedSession) {
    try {
      await setGoogleUser(JSON.parse(savedSession));
    } catch (e) {
      await setGoogleUser(null);
    }
  } else {
    drawShelf();
  }

  if (window.google?.accounts?.id && GOOGLE_CLIENT_ID && !GOOGLE_CLIENT_ID.startsWith("YOUR_GOOGLE_CLIENT_ID")) {
    google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: async (res) => {
        const p = decodeJwtPayload(res.credential);
        if (p?.sub) {
          await setGoogleUser({
            id: p.sub,
            name: p.name,
            email: p.email,
            picture: p.picture
          });
        }
      }
    });
    const gBtn = $("g_id_signin");
    if (gBtn) {
      google.accounts.id.renderButton(gBtn, { theme: "outline", size: "medium" });
      $("si").hidden = true;
    }
  }
}

function drawShelf() {
  const g = $("shelfGrid");
  g.innerHTML = "";
  const note = (t) => {
    const p = document.createElement("p");
    p.textContent = t;
    p.style.color = "var(--muted)";
    g.append(p);
  };

  if (!googleUser) {
    note("Sign in with Google to save flipbooks to your personal shelf.");
    return;
  }
  if (!shelfList.length) {
    note("No saved books yet. Open a file, then press 💾 Save to shelf.");
    return;
  }

  shelfList.forEach((b) => {
    const c = document.createElement("div");
    const t = document.createElement("b");
    const s = document.createElement("small");
    const r = document.createElement("div");
    c.className = "bk";
    r.className = "row";
    t.textContent = String(b.title || "Untitled").replace(/_/g, " ");
    s.textContent = `${b.n} pages · ${new Date(b.created).toLocaleDateString()}`;

    const mk = (label, fn) => {
      const btn = document.createElement("button");
      btn.textContent = label;
      btn.onclick = fn;
      r.append(btn);
    };

    mk("Open", () => openShelfBook(b));
    mk("Export JSON", () => downloadBookJSON(b));
    mk("Delete", async (e) => {
      if (!b._c) {
        b._c = 1;
        e.target.textContent = "Confirm?";
        setTimeout(() => { b._c = 0; e.target.textContent = "Delete"; }, 3000);
        return;
      }
      await deleteBookRecord(b.uidKey);
      shelfList = await getAllBooksForUser(googleUser.id);
      drawShelf();
      setMsg("Deleted from shelf.");
    });

    c.append(t, s, r);
    g.append(c);
  });
}

async function saveBookToShelf() {
  if (!pages.length) return;
  if (!googleUser) {
    setMsg("Please sign in with Google first to save books to your shelf.");
    triggerGoogleSignIn();
    return;
  }

  setMsg("Saving to your Google shelf…");
  setProg(0.25);
  try {
    const small = await Promise.all(pages.map(shrink));
    const slug = (bookTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "book") +
      "-" + Math.random().toString(36).slice(2, 7);
    const record = {
      uidKey: `${googleUser.id}:${slug}`,
      id: slug,
      ownerId: googleUser.id,
      title: bookTitle,
      n: pages.length,
      r: ratio,
      p: small,
      t: texts,
      b: boxes,
      h: hs,
      created: Date.now()
    };
    await putBookRecord(record);
    shelfList = await getAllBooksForUser(googleUser.id);
    drawShelf();
    setMsg("Saved to your shelf.");
  } catch (e) {
    setMsg("Couldn't save to shelf: " + (e.message || e));
  }
  setProg(null);
}

function openShelfBook(b) {
  ratio = b.r || (PH / PW);
  texts = b.t || [];
  boxes = b.b || [];
  hs = b.h || [];
  bookTitle = b.title || "flipbook";
  build(b.p || []);
  resetStageScroll();
  setMsg("Opened " + bookTitle.replace(/_/g, " ") + ".");
}

function downloadBookJSON(b) {
  const blob = new Blob([JSON.stringify({
    title: b.title,
    r: b.r,
    p: b.p,
    t: b.t,
    b: b.b,
    h: b.h
  })], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${b.title || "flipbook"}.pagely.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$("sv").onclick = saveBookToShelf;
$("si").onclick = triggerGoogleSignIn;
$("so").onclick = signOutGoogle;
window.addEventListener("load", () => {
  initShelf();
});