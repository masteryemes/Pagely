/* ---------- Lazy-loaded Kokoro TTS Adapter (via kokoro-js + ONNX) ---------- */
(function () {
  const MODEL_ID = "onnx-community/Kokoro-82M-ONNX";
  const DEFAULT_VOICE = "af_heart";

  let ttsInstance = null;
  let loadPromise = null;
  const audioCache = new Map();

  function notify(msg) {
    if (typeof window.setMsg === "function") window.setMsg(msg);
  }

  async function hasWebGPU() {
    if (!("gpu" in navigator)) return false;
    try {
      const adapter = await navigator.gpu.requestAdapter();
      return !!adapter;
    } catch (e) {
      return false;
    }
  }

  async function getEngine() {
    if (ttsInstance) return ttsInstance;
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
      notify("Loading Kokoro AI voice model (first time may take a moment)…");
      const { KokoroTTS } = await import("https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm");
      const useGPU = await hasWebGPU();

      ttsInstance = await KokoroTTS.from_pretrained(MODEL_ID, {
        dtype: useGPU ? "fp32" : "q8",
        device: useGPU ? "webgpu" : "wasm"
      });

      notify(`Kokoro AI voice ready (${useGPU ? "WebGPU" : "WASM"}).`);
      return ttsInstance;
    })().catch((err) => {
      loadPromise = null;
      throw err;
    });

    return loadPromise;
  }

  function makeCacheKey(text, voice, speed) {
    return `${voice}|${speed}|${text}`;
  }

  window.PagelyKokoro = {
    async speak(text, opts = {}) {
      const cleanText = String(text || "").trim();
      if (!cleanText) throw new Error("No text to synthesize.");

      const requestedVoice = opts.voice || DEFAULT_VOICE;
      const voice = /^[a-z]{2}_[a-z]+$/i.test(requestedVoice) ? requestedVoice : DEFAULT_VOICE;
      const speed = Number(opts.speed) || 1;
      const cacheKey = makeCacheKey(cleanText, voice, speed);

      if (audioCache.has(cacheKey)) {
        return audioCache.get(cacheKey);
      }

      const tts = await getEngine();
      notify("Generating AI narration…");

      const audio = await tts.generate(cleanText, { voice, speed });
      const blob = audio.toBlob();
      const url = URL.createObjectURL(blob);

      // Keep cache bounded
      if (audioCache.size > 40) {
        const oldestKey = audioCache.keys().next().value;
        URL.revokeObjectURL(audioCache.get(oldestKey));
        audioCache.delete(oldestKey);
      }
      audioCache.set(cacheKey, url);

      notify("");
      return url;
    },

    clearCache() {
      for (const url of audioCache.values()) {
        try { URL.revokeObjectURL(url); } catch (e) {}
      }
      audioCache.clear();
    }
  };
})();