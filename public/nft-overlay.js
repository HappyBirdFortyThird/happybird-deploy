(() => {
  const STORAGE_KEY = "happybird_chain_v1";
  const CODE_KEY = "happybird_unlocked_code";
  const STATE_STEP = 25;
  const MAX_STATE = 50;

  function loadChain() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); } catch { return []; }
  }
  function saveChain(chain) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chain));
  }
  async function sha256Hex(input) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  function rollTraits(seedHex, kind, value) {
    const byteAt = (i) => parseInt(seedHex.slice(i, i + 2), 16) || 0;
    const rarities = ["Common", "Uncommon", "Rare", "Mythic", "Silmaril"];
    const tier = kind === "state" && value >= MAX_STATE ? 4 : Math.min(3, byteAt(0) % 4);
    return {
      kind, value,
      rarity: rarities[tier],
      frame: ["Brass", "Obsidian", "Chrome", "Prism", "Earendil"][tier],
      tint: ["Clear", "Haze", "Storm", "Aurora"][byteAt(2) % 4],
      seed: seedHex.slice(0, 12)
    };
  }
  function captureCanvas() {
    const frameCanvas = document.querySelector("#game-frame")?.contentDocument?.querySelector("canvas") || document.querySelector("canvas");
    if (!frameCanvas) return null;
    try { return frameCanvas.toDataURL("image/png"); } catch { return null; }
  }
  async function appendReceipt(kind, value, score) {
    const chain = loadChain();
    const prevHash = chain.length ? chain[chain.length - 1].hash : "0".repeat(64);
    const height = chain.length + 1;
    const timestamp = new Date().toISOString();
    const imageDataUrl = captureCanvas();
    const imageHash = imageDataUrl ? await sha256Hex(imageDataUrl) : "no-canvas";
    const traits = rollTraits(await sha256Hex(`${height}:${kind}:${value}:${imageHash}`), kind, value);
    const body = { height, kind, value, score, timestamp, imageHash, traits, prevHash };
    const hash = await sha256Hex(JSON.stringify(body));
    const entry = { ...body, hash, imageDataUrl };
    chain.push(entry);
    saveChain(chain);
    window.__HAPPYBIRD_CHAIN__ = chain;

    const code = localStorage.getItem(CODE_KEY);
    if (code) {
      fetch("/nft/receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, receipt: body, hash })
      }).catch(() => {});
    }
    return entry;
  }
  function exportNotepadChain() {
    const chain = loadChain();
    const lines = chain.map(({ imageDataUrl, ...rest }) => JSON.stringify(rest));
    const blob = new Blob([lines.join("\n") + (lines.length ? "\n" : "")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `happybird-chain-${Date.now()}.jsonl.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }
  function openReceiptModal(entry) {
    document.getElementById("hb-nft-modal")?.remove();
    const modal = document.createElement("div");
    modal.id = "hb-nft-modal";
    modal.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:99999;display:grid;place-items:center;padding:16px;font-family:monospace;color:#fff;";
    modal.innerHTML = `
      <div style="max-width:360px;width:100%;background:#111;border:1px solid #444;padding:14px;border-radius:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong>#${entry.height} • ${entry.traits.rarity}</strong>
          <button id="hb-nft-close" style="background:#222;color:#fff;border:1px solid #555;cursor:pointer;">X</button>
        </div>
        ${entry.imageDataUrl ? `<img src="${entry.imageDataUrl}" style="width:100%;border:1px solid #333;margin-bottom:8px;" />` : ""}
        <div style="font-size:11px;line-height:1.4;word-break:break-all;">
          <div>Type: ${entry.kind} (${entry.value}) | Score: ${entry.score}</div>
          <div>Frame: ${entry.traits.frame} | Tint: ${entry.traits.tint}</div>
          <div>Hash: ${entry.hash.slice(0, 24)}...</div>
        </div>
        <button id="hb-nft-export" style="width:100%;margin-top:10px;padding:7px;background:#1f2937;color:#fff;border:1px solid #555;cursor:pointer;">
          Export Notepad Chain (.jsonl.txt)
        </button>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelector("#hb-nft-close").onclick = () => modal.remove();
    modal.querySelector("#hb-nft-export").onclick = exportNotepadChain;
  }
  function openVault() {
    const chain = loadChain();
    if (!chain.length) return alert("No milestone receipts yet. Hit a 25-pt state or new high score.");
    openReceiptModal(chain[chain.length - 1]);
  }

  let chain = loadChain();
  let unlockedStates = new Set(chain.filter((x) => x.kind === "state").map((x) => x.value));
  let bestScore = Math.max(0, ...chain.filter((x) => x.kind === "highscore").map((x) => x.score));
  let lastReceipt = chain[chain.length - 1] || null;

  async function onScore(score) {
    if (typeof score !== "number" || score <= 0) return;
    const stateFloor = Math.min(MAX_STATE, Math.floor(score / STATE_STEP));
    if (stateFloor >= 1 && !unlockedStates.has(stateFloor)) {
      unlockedStates.add(stateFloor);
      lastReceipt = await appendReceipt("state", stateFloor, score);
    }
    if (score > bestScore) {
      bestScore = score;
      lastReceipt = await appendReceipt("highscore", score, score);
    }
  }
  function onGameOver(score) {
    if (lastReceipt && score >= 10) openReceiptModal(lastReceipt);
  }

  window.HappyBirdChain = { loadChain, exportNotepadChain, openReceiptModal, openVault, onScore, onGameOver };
})();
