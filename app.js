/* =========================================================
   1. FIREBASE YAPILANDIRMASI VE ANİMASYON HIZI
   ========================================================= */
const firebaseConfig = {
  apiKey: "AIzaSyCHa4EbU1HqbRkvD3HT_NhBqCjPw61FZAI",
  authDomain: "mangalagidek.firebaseapp.com",
  databaseURL: "https://mangalagidek-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "mangalagidek",
  storageBucket: "mangalagidek.firebasestorage.app",
  messagingSenderId: "1028219693191",
  appId: "1:1028219693191:web:797dc79f35b737adeb7022"
};

// Tek bir taşın kuyudan kuyuya uçuş süresi (ms). Yavaşlatmak için büyüt (örn: 320).
const ANIM_STEP_MS = 280;

/* =========================================================
   FIREBASE BAŞLATMA
   ========================================================= */
let db = null;
const isFirebaseConfigured =
  firebaseConfig.apiKey && !firebaseConfig.apiKey.includes("BURAYA");

if (isFirebaseConfigured && typeof firebase !== "undefined") {
  firebase.initializeApp(firebaseConfig);
  db = firebase.database();
}

/* =========================================================
   OYUN DURUMU
   ========================================================= */
const INITIAL_BOARD = [4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0];

const gameState = {
  mode: "offline",
  roomCode: null,
  myRole: 1,
  roomStatus: "playing",
  board: [...INITIAL_BOARD],
  currentPlayer: 1,
  isAnimating: false,
  isSubmitting: false,
  gameOver: false,
  gemTheme: "musgravite",
  soundEnabled: true,
  lastProcessedMoveId: 0,
  lastResetToken: 0,
};

let activeRoomRef = null;
let latestRoomSnapshot = null;

// DOM Elemanları
const boardEl = document.getElementById("board");
const pitElements = document.querySelectorAll(".pit, .store");
const turnBadgeEl = document.getElementById("turnBadge");
const turnTextEl = document.getElementById("turnText");
const eventToastEl = document.getElementById("eventToast");
const soundBtn = document.getElementById("soundBtn");
const rulesBtn = document.getElementById("rulesBtn");
const closeRulesBtn = document.getElementById("closeRulesBtn");
const resetBtn = document.getElementById("resetBtn");
const rulesModal = document.getElementById("rulesModal");
const winModal = document.getElementById("winModal");
const winTitleEl = document.getElementById("winTitle");
const winScoreEl = document.getElementById("winScore");
const playAgainBtn = document.getElementById("playAgainBtn");
const themeButtons = document.querySelectorAll(".chip");

// Lobi ve Oda Elemanları
const lobbyOverlay = document.getElementById("lobbyOverlay");
const createRoomBtn = document.getElementById("createRoomBtn");
const roomCodeInput = document.getElementById("roomCodeInput");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const offlineModeBtn = document.getElementById("offlineModeBtn");
const lobbyErrorEl = document.getElementById("lobbyError");
const roomBanner = document.getElementById("roomBanner");
const roomCodeDisplay = document.getElementById("roomCodeDisplay");
const roleTag = document.getElementById("roleTag");
const copyLinkBtn = document.getElementById("copyLinkBtn");
const leaveRoomBtn = document.getElementById("leaveRoomBtn");
const topSideLabel = document.getElementById("topSideLabel");
const bottomSideLabel = document.getElementById("bottomSideLabel");
const storeTitleP1 = document.getElementById("storeTitleP1");
const storeTitleP2 = document.getElementById("storeTitleP2");

/* =========================================================
   KRİSTAL TAŞ SESLERİ (WEB AUDIO API)
   ========================================================= */
let audioCtx = null;

function ensureAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) audioCtx = new AudioContextClass();
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
}

function playGemClink(step = 0) {
  if (!gameState.soundEnabled) return;
  ensureAudioContext();
  if (!audioCtx) return;

  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  const baseFreq = 920 + (step % 6) * 65 + Math.random() * 40;

  osc.type = "triangle";
  osc.frequency.setValueAtTime(baseFreq, now);
  osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.35, now + 0.045);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.11, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);

  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.095);
}

function playSpecialChime() {
  if (!gameState.soundEnabled) return;
  ensureAudioContext();
  if (!audioCtx) return;

  [880, 1108.73, 1318.51].forEach((freq, i) => {
    const now = audioCtx.currentTime + i * 0.07;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.1, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  });
}

/* =========================================================
   YARDIMCI FONKSİYONLAR VE ANİMASYON EFEKTLERİ
   ========================================================= */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isOwnPit(index, player) {
  return player === 1 ? index >= 0 && index <= 5 : index >= 7 && index <= 12;
}

function isOpponentPit(index, player) {
  return player === 1 ? index >= 7 && index <= 12 : index >= 0 && index <= 5;
}

function getOwnStore(player) {
  return player === 1 ? 6 : 13;
}

function getNextIndex(index, player) {
  let next = (index + 1) % 14;
  if (player === 1 && next === 13) next = 0;
  if (player === 2 && next === 6) next = 7;
  return next;
}

function setToast(message, isSpecial = false) {
  eventToastEl.textContent = message;
  eventToastEl.classList.toggle("special", isSpecial);
}

function flashSlot(index, className, duration = 450) {
  const el = document.querySelector(`[data-index="${index}"]`);
  if (!el) return;
  el.classList.add(className);
  setTimeout(() => el.classList.remove(className), duration);
}

function spawnRipple(index, isSpecial = false) {
  const el = document.querySelector(`[data-index="${index}"]`);
  if (!el) return;
  const ripple = document.createElement("span");
  ripple.className = isSpecial ? "crystal-ripple special" : "crystal-ripple";
  el.appendChild(ripple);
  setTimeout(() => ripple.remove(), isSpecial ? 700 : 540);
}

function getGemClass(slotIndex, stoneIndex) {
  if (gameState.gemTheme === "musgravite") return "gem-musgravite";
  if (gameState.gemTheme === "ruby") return "gem-ruby";
  return (slotIndex + stoneIndex) % 2 === 0 ? "gem-musgravite" : "gem-ruby";
}

function getPlayerLabel(player) {
  if (gameState.mode === "offline") return `${player}. Oyuncu`;
  return player === gameState.myRole ? "Sen" : "Rakip";
}

// Kuyudan kuyuya kavisli taş uçuşu (PC ve Mobil uyumlu)
function flyGem(fromIdx, toIdx, options = {}) {
  const {
    duration = ANIM_STEP_MS,
    gemClass = "gem-musgravite",
    isCapture = false,
    jitter = 0,
  } = options;

  const fromEl = document.querySelector(`[data-index="${fromIdx}"]`);
  const toEl = document.querySelector(`[data-index="${toIdx}"]`);
  if (!fromEl || !toEl) return Promise.resolve();

  const fromRect = fromEl.getBoundingClientRect();
  const toRect = toEl.getBoundingClientRect();

  const jx1 = (Math.random() - 0.5) * jitter;
  const jy1 = (Math.random() - 0.5) * jitter;
  const jx2 = (Math.random() - 0.5) * jitter;
  const jy2 = (Math.random() - 0.5) * jitter;

  const x0 = fromRect.left + fromRect.width / 2 + jx1;
  const y0 = fromRect.top + fromRect.height / 2 + jy1;
  const x2 = toRect.left + toRect.width / 2 + jx2;
  const y2 = toRect.top + toRect.height / 2 + jy2;

  // Parabolik yay yüksekliği
  const dist = Math.hypot(x2 - x0, y2 - y0);
  const arcHeight = Math.min(75, Math.max(26, dist * 0.24));
  const x1 = (x0 + x2) / 2;
  const y1 = (y0 + y2) / 2 - arcHeight;

  const gem = document.createElement("span");
  gem.className = `gem flying-gem ${gemClass}${isCapture ? " capture-gem" : ""}`;
  document.body.appendChild(gem);

  const startRot = Math.floor(Math.random() * 90);
  const endRot = startRot + (isCapture ? 220 : 120);

  // Bezier eğrisi boyunca 5 nokta
  const keyframes = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const inv = 1 - t;
    const x = inv * inv * x0 + 2 * inv * t * x1 + t * t * x2;
    const y = inv * inv * y0 + 2 * inv * t * y1 + t * t * y2;
    const scale = 1 + Math.sin(t * Math.PI) * (isCapture ? 0.45 : 0.34);
    const rot = startRot + (endRot - startRot) * t;
    return {
      transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(${scale.toFixed(2)}) rotate(${rot.toFixed(0)}deg)`,
    };
  });

  return new Promise((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      gem.remove();
      resolve();
    };

    if (typeof gem.animate === "function") {
      const anim = gem.animate(keyframes, {
        duration,
        easing: "cubic-bezier(0.25, 0.46, 0.45, 0.94)",
        fill: "forwards",
      });
      anim.onfinish = done;
      anim.oncancel = done;
      setTimeout(done, duration + 100);
    } else {
      done();
    }
  });
}

// Hazineye küme hâlinde taş çekme animasyonu
async function flyCaptureBurst(sources, targetStoreIdx) {
  const flights = [];
  let delayCounter = 0;

  for (const src of sources) {
    const visualGems = Math.min(src.count, 9);
    for (let i = 0; i < visualGems; i++) {
      const delay = delayCounter * 42;
      delayCounter++;
      const gemClass = getGemClass(src.fromIdx, i);
      flights.push(
        (async () => {
          if (delay > 0) await sleep(delay);
          await flyGem(src.fromIdx, targetStoreIdx, {
            duration: 430,
            gemClass,
            isCapture: true,
            jitter: 22,
          });
        })()
      );
    }
  }

  await Promise.all(flights);
}

/* =========================================================
   SAF MANGALA KURAL MOTORU
   ========================================================= */
function computeMoveResult(startBoard, player, pitIndex) {
  const b = [...startBoard];
  const stones = b[pitIndex];
  let curr = pitIndex;
  let remaining = 0;

  if (stones === 1) {
    b[pitIndex] = 0;
    remaining = 1;
  } else {
    b[pitIndex] = 1;
    remaining = stones - 1;
  }

  for (let i = 1; i <= remaining; i++) {
    curr = getNextIndex(curr, player);
    b[curr] += 1;
  }

  const lastIdx = curr;
  const ownStore = getOwnStore(player);
  let extraTurn = false;
  let captureType = null;
  let capturedCount = 0;

  if (lastIdx === ownStore) {
    extraTurn = true;
  } else if (isOpponentPit(lastIdx, player) && b[lastIdx] % 2 === 0) {
    capturedCount = b[lastIdx];
    b[ownStore] += capturedCount;
    b[lastIdx] = 0;
    captureType = "even";
  } else if (isOwnPit(lastIdx, player) && b[lastIdx] === 1) {
    const opp = 12 - lastIdx;
    if (b[opp] > 0) {
      capturedCount = b[opp] + 1;
      b[ownStore] += capturedCount;
      b[lastIdx] = 0;
      b[opp] = 0;
      captureType = "empty";
    }
  }

  const p1Left = b.slice(0, 6).reduce((a, x) => a + x, 0);
  const p2Left = b.slice(7, 13).reduce((a, x) => a + x, 0);
  let gameOver = false;

  if (p1Left === 0 || p2Left === 0) {
    if (p1Left === 0 && p2Left > 0) {
      for (let i = 7; i <= 12; i++) b[i] = 0;
      b[6] += p2Left;
    } else if (p2Left === 0 && p1Left > 0) {
      for (let i = 0; i <= 5; i++) b[i] = 0;
      b[13] += p1Left;
    }
    gameOver = true;
  }

  const nextPlayer = gameOver || extraTurn ? player : player === 1 ? 2 : 1;

  return {
    nextBoard: b,
    nextPlayer,
    extraTurn,
    captureType,
    capturedCount,
    lastIdx,
    gameOver,
  };
}

/* =========================================================
   TAHTA ÇİZİMİ VE PERSPEKTİF
   ========================================================= */
function updatePerspective() {
  const isFlipped = gameState.mode === "online" && gameState.myRole === 2;
  boardEl.classList.toggle("flipped", isFlipped);

  if (gameState.mode === "offline") {
    topSideLabel.textContent = "2. OYUNCU";
    bottomSideLabel.textContent = "1. OYUNCU";
    storeTitleP1.textContent = "1. Hazine";
    storeTitleP2.textContent = "2. Hazine";
  } else if (gameState.myRole === 1) {
    topSideLabel.textContent = "RAKİP (2. OYUNCU)";
    bottomSideLabel.textContent = "SEN (1. OYUNCU)";
    storeTitleP1.textContent = "Senin Hazinen";
    storeTitleP2.textContent = "Rakip Hazine";
  } else {
    topSideLabel.textContent = "RAKİP (1. OYUNCU)";
    bottomSideLabel.textContent = "SEN (2. OYUNCU)";
    storeTitleP1.textContent = "Rakip Hazine";
    storeTitleP2.textContent = "Senin Hazinen";
  }
}

function canUserPlayNow() {
  if (gameState.isAnimating || gameState.isSubmitting || gameState.gameOver) return false;
  if (gameState.mode === "offline") return true;
  return gameState.roomStatus === "playing" && gameState.currentPlayer === gameState.myRole;
}

function renderBoard(justLandedIdx = -1) {
  const userCanPlay = canUserPlayNow();

  pitElements.forEach((slotEl) => {
    const idx = Number(slotEl.dataset.index);
    const count = gameState.board[idx];
    const isStore = slotEl.classList.contains("store");

    slotEl.querySelector(".pit-count").textContent = count;

    if (!isStore) {
      const activeOwner = gameState.mode === "online" ? gameState.myRole : gameState.currentPlayer;
      const playable = userCanPlay && isOwnPit(idx, activeOwner) && count > 0;
      slotEl.classList.toggle("playable", playable);
      slotEl.disabled = !playable;
    }

    const stonesArea = slotEl.querySelector(".stones-area");
    const renderKey = `${count}-${gameState.gemTheme}`;

    // Değişmeyen kuyuları yeniden çizme (titreşimi önler)
    if (stonesArea.dataset.renderKey !== renderKey) {
      stonesArea.dataset.renderKey = renderKey;
      stonesArea.innerHTML = "";

      const maxVisual = isStore ? 32 : 16;
      const visibleCount = Math.min(count, maxVisual);

      for (let i = 0; i < visibleCount; i++) {
        const gem = document.createElement("span");
        const isNewest = idx === justLandedIdx && i === visibleCount - 1;
        gem.className = `gem ${getGemClass(idx, i)}${isNewest ? " newly-added" : ""}`;

        if (!isStore) {
          const angle = i * 2.39996 + idx * 0.7;
          const radius = i === 0 ? 0 : Math.min(31, 10.5 * Math.sqrt(i));
          const x = 50 + radius * Math.cos(angle);
          const y = 50 + radius * Math.sin(angle);
          const rot = ((idx * 37 + i * 53) % 360) + "deg";
          gem.style.left = `${x}%`;
          gem.style.top = `${y}%`;
          gem.style.transform = `translate(-50%, -50%) rotate(${rot})`;
        } else {
          const rot = ((idx * 19 + i * 41) % 360) + "deg";
          gem.style.transform = `rotate(${rot})`;
        }

        stonesArea.appendChild(gem);
      }
    }
  });

  if (gameState.gameOver) {
    turnTextEl.textContent = "Oyun Bitti";
    turnBadgeEl.classList.remove("waiting");
  } else if (gameState.mode === "online" && gameState.roomStatus === "waiting") {
    turnTextEl.textContent = "Rakip Bekleniyor...";
    turnBadgeEl.classList.add("waiting");
  } else if (gameState.mode === "online") {
    const myTurn = gameState.currentPlayer === gameState.myRole;
    turnTextEl.textContent = myTurn ? "Sıra Sende!" : "Rakibin Hamlesi Bekleniyor...";
    turnBadgeEl.classList.toggle("waiting", !myTurn);
  } else {
    turnTextEl.textContent = `Sıra: ${gameState.currentPlayer}. Oyuncu`;
    turnBadgeEl.classList.remove("waiting");
  }
}

/* =========================================================
   ANİMASYON MOTORU (UÇAN TAŞ + ÇEKİM + IŞIK HALKASI)
   ========================================================= */
async function animateMove(startBoard, player, pitIndex) {
  gameState.isAnimating = true;
  gameState.board = [...startBoard];

  const stones = gameState.board[pitIndex];
  let curr = pitIndex;
  let remaining = 0;

  if (stones === 1) {
    gameState.board[pitIndex] = 0;
    remaining = 1;
    renderBoard();
    flashSlot(pitIndex, "active-step", 240);
  } else {
    gameState.board[pitIndex] = 1;
    remaining = stones - 1;
    playGemClink(0);
    renderBoard(pitIndex);
    spawnRipple(pitIndex);
    flashSlot(pitIndex, "active-step", 260);
    await sleep(110);
  }

  // Taşları kuyu kuyu havadan uçurarak dağıt
  for (let step = 1; step <= remaining; step++) {
    const fromIdx = curr;
    const nextIdx = getNextIndex(curr, player);

    await flyGem(fromIdx, nextIdx, {
      duration: ANIM_STEP_MS,
      gemClass: getGemClass(pitIndex, step),
    });

    curr = nextIdx;
    gameState.board[curr] += 1;
    playGemClink(step);
    renderBoard(curr);
    spawnRipple(curr);
    flashSlot(curr, "active-step", Math.max(260, ANIM_STEP_MS + 60));
  }

  const result = computeMoveResult(startBoard, player, pitIndex);
  const ownStore = getOwnStore(player);
  const who = getPlayerLabel(player);

  if (result.extraTurn) {
    playSpecialChime();
    spawnRipple(ownStore, true);
    flashSlot(ownStore, "special-flash", 750);
    setToast(`Son taş hazinede! ${who} tekrar oynuyor ✨`, true);
  } else if (result.captureType === "even") {
    await sleep(160);
    const captured = result.capturedCount;
    gameState.board[result.lastIdx] = 0;
    renderBoard();
    playSpecialChime();
    flashSlot(result.lastIdx, "special-flash", 650);

    await flyCaptureBurst([{ fromIdx: result.lastIdx, count: captured }], ownStore);

    gameState.board[ownStore] += captured;
    renderBoard(ownStore);
    spawnRipple(ownStore, true);
    flashSlot(ownStore, "special-flash", 700);
    setToast(`Çift yapıldı! ${who} +${captured} taş topladı 💎`, true);
  } else if (result.captureType === "empty") {
    await sleep(160);
    const opp = 12 - result.lastIdx;
    const oppCount = gameState.board[opp];
    gameState.board[result.lastIdx] = 0;
    gameState.board[opp] = 0;
    renderBoard();
    playSpecialChime();
    flashSlot(result.lastIdx, "special-flash", 650);
    flashSlot(opp, "special-flash", 650);

    await flyCaptureBurst(
      [
        { fromIdx: result.lastIdx, count: 1 },
        { fromIdx: opp, count: oppCount },
      ],
      ownStore
    );

    gameState.board[ownStore] += result.capturedCount;
    renderBoard(ownStore);
    spawnRipple(ownStore, true);
    flashSlot(ownStore, "special-flash", 700);
    setToast(`Boş kuyu hamlesi! ${who} +${result.capturedCount} taş aldı 💎`, true);
  } else {
    const nextWho = getPlayerLabel(result.nextPlayer);
    setToast(
      gameState.mode === "online"
        ? result.nextPlayer === gameState.myRole
          ? "Hamle sırası sende!"
          : "Rakibin hamlesi bekleniyor..."
        : `Sıra ${nextWho} tarafına geçti.`
    );
  }

  // Oyun sonu: Kalan rakip taşlarını hazineye süpür
  if (result.gameOver) {
    await sleep(220);
    const p1Left = gameState.board.slice(0, 6).reduce((a, x) => a + x, 0);
    const p2Left = gameState.board.slice(7, 13).reduce((a, x) => a + x, 0);

    if (p1Left === 0 && p2Left > 0) {
      const sources = [];
      for (let i = 7; i <= 12; i++) {
        if (gameState.board[i] > 0) {
          sources.push({ fromIdx: i, count: gameState.board[i] });
          gameState.board[i] = 0;
        }
      }
      renderBoard();
      await flyCaptureBurst(sources, 6);
      spawnRipple(6, true);
    } else if (p2Left === 0 && p1Left > 0) {
      const sources = [];
      for (let i = 0; i <= 5; i++) {
        if (gameState.board[i] > 0) {
          sources.push({ fromIdx: i, count: gameState.board[i] });
          gameState.board[i] = 0;
        }
      }
      renderBoard();
      await flyCaptureBurst(sources, 13);
      spawnRipple(13, true);
    }

    gameState.board = [...result.nextBoard];
    gameState.gameOver = true;
    gameState.isAnimating = false;
    renderBoard();
    showWinScreen();
    return result;
  }

  gameState.board = [...result.nextBoard];
  gameState.currentPlayer = result.nextPlayer;
  gameState.isAnimating = false;
  renderBoard();
  return result;
}

/* =========================================================
   HAMLE TETİKLEME (SIRA KİLİDİ)
   ========================================================= */
async function handlePitClick(pitIndex) {
  if (!canUserPlayNow()) return;

  const player = gameState.mode === "online" ? gameState.myRole : gameState.currentPlayer;
  if (!isOwnPit(pitIndex, player) || gameState.board[pitIndex] === 0) return;

  if (gameState.mode === "offline") {
    await animateMove(gameState.board, player, pitIndex);
    return;
  }

  gameState.isSubmitting = true;
  renderBoard();

  const prevBoard = [...gameState.board];
  const result = computeMoveResult(prevBoard, player, pitIndex);
  const nextMoveId = gameState.lastProcessedMoveId + 1;

  try {
    await activeRoomRef.update({
      board: result.nextBoard,
      currentPlayer: result.nextPlayer,
      status: result.gameOver ? "finished" : "playing",
      moveCount: nextMoveId,
      lastMove: {
        id: nextMoveId,
        player,
        pitIndex,
        prevBoard,
      },
    });
  } catch (err) {
    console.error(err);
    setToast("Bağlantı hatası! Hamle gönderilemedi.", true);
    gameState.isSubmitting = false;
    renderBoard();
  }
}

/* =========================================================
   FIREBASE ODA KURMA, KATILMA VE CANLI DİNLEME
   ========================================================= */
function generateRoomCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function attachRoomListener(roomCode) {
  if (activeRoomRef) activeRoomRef.off();
  activeRoomRef = db.ref(`rooms/${roomCode}`);

  activeRoomRef.on("value", async (snap) => {
    const data = snap.val();
    if (!data) return;
    latestRoomSnapshot = data;

    if (data.resetToken && data.resetToken !== gameState.lastResetToken) {
      gameState.lastResetToken = data.resetToken;
      gameState.lastProcessedMoveId = 0;
      gameState.board = [...data.board];
      gameState.currentPlayer = data.currentPlayer;
      gameState.roomStatus = data.status;
      gameState.gameOver = false;
      gameState.isSubmitting = false;
      gameState.isAnimating = false;
      winModal.classList.add("hidden");
      setToast("Yeni el başladı!", true);
      renderBoard();
      return;
    }

    const prevStatus = gameState.roomStatus;
    gameState.roomStatus = data.status;

    if (prevStatus === "waiting" && data.status === "playing") {
      playSpecialChime();
      setToast("Rakip odaya katıldı! Oyun başlıyor.", true);
    }

    if (data.lastMove && data.lastMove.id === gameState.lastProcessedMoveId + 1) {
      if (gameState.isAnimating) return;
      gameState.lastProcessedMoveId = data.lastMove.id;
      await animateMove(data.lastMove.prevBoard, data.lastMove.player, data.lastMove.pitIndex);
      gameState.isSubmitting = false;

      if (latestRoomSnapshot && latestRoomSnapshot.moveCount > gameState.lastProcessedMoveId) {
        syncDirectlyToSnapshot(latestRoomSnapshot);
      } else {
        renderBoard();
      }
      return;
    }

    if (!gameState.isAnimating) {
      syncDirectlyToSnapshot(data);
    }
  });
}

function syncDirectlyToSnapshot(data) {
  gameState.board = [...data.board];
  gameState.currentPlayer = data.currentPlayer;
  gameState.roomStatus = data.status;
  gameState.gameOver = data.status === "finished";
  gameState.lastProcessedMoveId = data.moveCount || 0;
  gameState.lastResetToken = data.resetToken || 0;
  gameState.isSubmitting = false;

  if (gameState.roomStatus === "waiting") {
    setToast("Oda kodunu veya davet linkini arkadaşına gönder.", true);
  } else if (gameState.gameOver) {
    showWinScreen();
  }
  renderBoard();
}

async function createOnlineRoom() {
  lobbyErrorEl.textContent = "";
  if (!db) {
    lobbyErrorEl.textContent = "Firebase bağlantısı bulunamadı.";
    return;
  }

  createRoomBtn.disabled = true;
  createRoomBtn.textContent = "Oda Kuruluyor...";

  try {
    let code = generateRoomCode();
    for (let i = 0; i < 5; i++) {
      const existing = await db.ref(`rooms/${code}`).once("value");
      if (!existing.exists()) break;
      code = generateRoomCode();
    }

    const resetToken = Date.now();
    await db.ref(`rooms/${code}`).set({
      status: "waiting",
      board: [...INITIAL_BOARD],
      currentPlayer: 1,
      moveCount: 0,
      lastMove: null,
      resetToken,
      createdAt: resetToken,
    });

    enterOnlineSession(code, 1, resetToken);
  } catch (err) {
    console.error(err);
    lobbyErrorEl.textContent = "Oda kurulamadı. Firebase kurallarını veya internetini kontrol et.";
  } finally {
    createRoomBtn.disabled = false;
    createRoomBtn.textContent = "Yeni Oda Kur";
  }
}

async function joinOnlineRoom(codeInput) {
  lobbyErrorEl.textContent = "";
  const code = String(codeInput || "").trim();

  if (!db) {
    lobbyErrorEl.textContent = "Firebase bağlantısı bulunamadı.";
    return;
  }
  if (!/^\d{4}$/.test(code)) {
    lobbyErrorEl.textContent = "Lütfen 4 haneli geçerli bir oda kodu gir.";
    return;
  }

  joinRoomBtn.disabled = true;
  try {
    const ref = db.ref(`rooms/${code}`);
    const snap = await ref.once("value");

    if (!snap.exists()) {
      lobbyErrorEl.textContent = "Bu kodda bir oda bulunamadı.";
      return;
    }

    const data = snap.val();
    const saved = getSavedSession();

    if (saved && saved.roomCode === code) {
      enterOnlineSession(code, saved.role, data.resetToken || 0);
      return;
    }

    if (data.status !== "waiting") {
      lobbyErrorEl.textContent = "Bu oda dolu veya oyun çoktan başlamış.";
      return;
    }

    await ref.update({ status: "playing" });
    enterOnlineSession(code, 2, data.resetToken || 0);
  } catch (err) {
    console.error(err);
    lobbyErrorEl.textContent = "Odaya katılınamadı. Bağlantını kontrol et.";
  } finally {
    joinRoomBtn.disabled = false;
  }
}

function enterOnlineSession(code, role, resetToken) {
  gameState.mode = "online";
  gameState.roomCode = code;
  gameState.myRole = role;
  gameState.lastProcessedMoveId = 0;
  gameState.lastResetToken = resetToken;

  sessionStorage.setItem("mangala_session", JSON.stringify({ roomCode: code, role }));
  lobbyOverlay.classList.add("hidden");
  roomBanner.classList.remove("hidden");
  roomCodeDisplay.textContent = code;
  roleTag.textContent = role === 1 ? "1. Oyuncu" : "2. Oyuncu";

  updatePerspective();
  attachRoomListener(code);
}

function getSavedSession() {
  try {
    return JSON.parse(sessionStorage.getItem("mangala_session") || "null");
  } catch {
    return null;
  }
}

function leaveRoom() {
  if (activeRoomRef) {
    activeRoomRef.off();
    activeRoomRef = null;
  }
  sessionStorage.removeItem("mangala_session");
  gameState.mode = "offline";
  gameState.roomCode = null;
  gameState.myRole = 1;
  gameState.board = [...INITIAL_BOARD];
  gameState.currentPlayer = 1;
  gameState.gameOver = false;
  gameState.isAnimating = false;
  gameState.isSubmitting = false;

  roomBanner.classList.add("hidden");
  winModal.classList.add("hidden");
  lobbyOverlay.classList.remove("hidden");
  updatePerspective();
  renderBoard();
}

/* =========================================================
   OYUN SONU VE YENİDEN BAŞLATMA
   ========================================================= */
function showWinScreen() {
  const p1Score = gameState.board[6];
  const p2Score = gameState.board[13];
  playSpecialChime();

  if (p1Score === p2Score) {
    winTitleEl.textContent = "Berabere!";
  } else if (gameState.mode === "online") {
    const iWon = (p1Score > p2Score && gameState.myRole === 1) || (p2Score > p1Score && gameState.myRole === 2);
    winTitleEl.textContent = iWon ? "Tebrikler, Kazandın!" : "Rakip Kazandı!";
  } else {
    winTitleEl.textContent = p1Score > p2Score ? "1. Oyuncu Kazandı!" : "2. Oyuncu Kazandı!";
  }

  winScoreEl.textContent = `${p1Score} — ${p2Score}`;
  setToast(`Oyun sona erdi. Skor: ${p1Score} - ${p2Score}`, true);
  winModal.classList.remove("hidden");
}

async function resetGame() {
  if (gameState.mode === "online" && activeRoomRef) {
    await activeRoomRef.update({
      status: gameState.roomStatus === "waiting" ? "waiting" : "playing",
      board: [...INITIAL_BOARD],
      currentPlayer: 1,
      moveCount: 0,
      lastMove: null,
      resetToken: Date.now(),
    });
    return;
  }

  gameState.board = [...INITIAL_BOARD];
  gameState.currentPlayer = 1;
  gameState.isAnimating = false;
  gameState.gameOver = false;
  winModal.classList.add("hidden");
  setToast("Yeni oyun başladı. 1. Oyuncu parlayan kuyularından birini seçsin.");
  renderBoard();
}

/* =========================================================
   OLAY DİNLEYİCİLERİ VE BAŞLANGIÇ KONTROLÜ
   ========================================================= */
document.querySelectorAll(".pit").forEach((pitEl) => {
  pitEl.addEventListener("click", () => handlePitClick(Number(pitEl.dataset.index)));
});

createRoomBtn.addEventListener("click", createOnlineRoom);
joinRoomBtn.addEventListener("click", () => joinOnlineRoom(roomCodeInput.value));
roomCodeInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") joinOnlineRoom(roomCodeInput.value);
});

offlineModeBtn.addEventListener("click", () => {
  gameState.mode = "offline";
  lobbyOverlay.classList.add("hidden");
  roomBanner.classList.add("hidden");
  updatePerspective();
  resetGame();
});

copyLinkBtn.addEventListener("click", async () => {
  const shareUrl = `${window.location.origin}${window.location.pathname}?oda=${gameState.roomCode}`;
  const textToCopy = window.location.protocol === "file:" ? gameState.roomCode : shareUrl;
  try {
    await navigator.clipboard.writeText(textToCopy);
    copyLinkBtn.textContent = window.location.protocol === "file:" ? "Kod Kopyalandı ✓" : "Link Kopyalandı ✓";
    setTimeout(() => (copyLinkBtn.textContent = "Davet Linki Kopyala"), 1800);
  } catch {
    setToast(`Oda Kodu: ${gameState.roomCode}`, true);
  }
});

leaveRoomBtn.addEventListener("click", leaveRoom);

themeButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    themeButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    gameState.gemTheme = btn.dataset.theme;
    renderBoard();
  });
});

soundBtn.addEventListener("click", () => {
  gameState.soundEnabled = !gameState.soundEnabled;
  soundBtn.textContent = gameState.soundEnabled ? "🔊" : "🔇";
});

rulesBtn.addEventListener("click", () => rulesModal.classList.remove("hidden"));
closeRulesBtn.addEventListener("click", () => rulesModal.classList.add("hidden"));
rulesModal.addEventListener("click", (e) => {
  if (e.target === rulesModal) rulesModal.classList.add("hidden");
});

resetBtn.addEventListener("click", resetGame);
playAgainBtn.addEventListener("click", resetGame);

(function initFromUrl() {
  updatePerspective();
  renderBoard();

  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get("oda");
  if (urlRoom && /^\d{4}$/.test(urlRoom)) {
    roomCodeInput.value = urlRoom;
    if (db) joinOnlineRoom(urlRoom);
  }
})();