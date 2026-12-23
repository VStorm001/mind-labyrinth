/* ==========================================================================
   心智迷宮 Mind Labyrinth — Firebase Realtime Database 多人協力模組
   2～4 人即時協力推塔（同時出牌制、原子交易扣血、互送支援與斷線偵測）
   未設定 Firebase 時保持優雅降級，不影響單機遊玩。
   ========================================================================== */
(() => {
  "use strict";

  const ML = (window.ML = window.ML || {});
  const CFG_KEY = "mind_labyrinth_firebase_cfg";
  const PID_KEY = "mind_labyrinth_coop_pid";
  const NICK_KEY = "mind_labyrinth_coop_nick";
  const ROOM_KEY = "mind_labyrinth_coop_room";
  const FB_VER = "10.14.1";
  const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const ROLE_ORDER = ["tank", "support", "vanguard", "tactician"];
  const HEARTBEAT_MS = 15000;
  const STALE_MS = 60000;

  let db = null;
  let sdkPromise = null;
  let roomRef = null;
  let activeCode = null;
  let activeListener = null;
  let heartbeatTimer = null;
  let visibilityBound = false;
  let lastRoom = null;
  let seenSupports = new Set();
  let seenLogs = new Set();
  let lastRoundToken = 0;
  let lastCombatId = 0;
  let advancingFromToken = -1;
  let handlers = {
    onRoom: () => {},
    onSupport: () => {},
    onRoundAdvance: () => {},
    onCombatStart: () => {},
    onLog: () => {},
    onError: () => {}
  };

  function getPlayerId() {
    try {
      let id = localStorage.getItem(PID_KEY);
      if (!id || id.length < 6) {
        id = "p_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
        localStorage.setItem(PID_KEY, id);
      }
      return id;
    } catch {
      return "p_" + Math.random().toString(36).slice(2, 12);
    }
  }

  function getSavedNick() {
    try { return localStorage.getItem(NICK_KEY) || ""; } catch { return ""; }
  }

  function defaultNick() {
    const pid = getPlayerId();
    return `旅人-${pid.slice(-2).toUpperCase()}`;
  }

  function saveNick(nick) {
    const clean = String(nick || "").trim().slice(0, 16) || defaultNick();
    try { localStorage.setItem(NICK_KEY, clean); } catch {}
    return clean;
  }

  function getSavedRoom() {
    try { return localStorage.getItem(ROOM_KEY) || ""; } catch { return ""; }
  }

  function setSavedRoom(code) {
    try {
      if (code) localStorage.setItem(ROOM_KEY, code);
      else localStorage.removeItem(ROOM_KEY);
    } catch {}
  }

  function isValidConfig(cfg) {
    return Boolean(cfg && cfg.apiKey && cfg.databaseURL && cfg.projectId);
  }

  function getConfig() {
    if (isValidConfig(ML.FIREBASE_CONFIG)) return ML.FIREBASE_CONFIG;
    try {
      const raw = localStorage.getItem(CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (isValidConfig(parsed)) return parsed;
      }
    } catch {}
    return null;
  }

  // Safe parser accepting either strict JSON or pasted JS object literal (no eval!)
  function parseConfigText(rawText) {
    const txt = String(rawText || "").trim();
    if (!txt) return null;
    try {
      const direct = JSON.parse(txt);
      if (isValidConfig(direct)) return direct;
    } catch {}
    const obj = {};
    const keys = ["apiKey", "authDomain", "databaseURL", "projectId", "storageBucket", "messagingSenderId", "appId"];
    for (const k of keys) {
      const m = txt.match(new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`));
      if (m) obj[k] = m[1].trim();
    }
    return isValidConfig(obj) ? obj : null;
  }

  function saveLocalConfig(rawText) {
    const parsed = parseConfigText(rawText);
    if (!parsed) return { ok: false, reason: "設定缺少 apiKey、databaseURL 或 projectId" };
    try { localStorage.setItem(CFG_KEY, JSON.stringify(parsed)); } catch {}
    return { ok: true, config: parsed };
  }

  function clearLocalConfig() {
    try { localStorage.removeItem(CFG_KEY); } catch {}
  }

  function withTimeout(promise, ms, label = "連線逾時") {
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label}（超過 ${Math.round(ms / 1000)} 秒）`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === "1" || window.firebase) {
          resolve();
          return;
        }
        existing.addEventListener("load", () => resolve(), { once: true });
        existing.addEventListener("error", () => reject(new Error(`無法載入 ${src}`)), { once: true });
        return;
      }
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => {
        s.dataset.loaded = "1";
        resolve();
      };
      s.onerror = () => reject(new Error(`無法載入 ${src}`));
      document.head.appendChild(s);
    });
  }

  function ensureFirebase() {
    if (db) {
      try { db.goOnline(); } catch {}
      return Promise.resolve(db);
    }
    const cfg = getConfig();
    if (!cfg) return Promise.reject(new Error("尚未設定 Firebase"));
    if (sdkPromise) return sdkPromise;
    sdkPromise = withTimeout(
      Promise.resolve()
        .then(() => loadScript(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-app-compat.js`))
        .then(() => loadScript(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-database-compat.js`))
        .then(() => {
          if (!window.firebase.apps.length) {
            window.firebase.initializeApp(cfg);
          }
          db = window.firebase.database();
          try { db.goOnline(); } catch {}
          return db;
        }),
      10000,
      "載入 Firebase 逾時"
    ).catch((err) => {
      sdkPromise = null;
      throw err;
    });
    return sdkPromise;
  }

  async function restJson(path, method = "GET", body = null, timeoutMs = 4000) {
    const cfg = getConfig();
    if (!cfg?.databaseURL) throw new Error("缺少 databaseURL");
    const url = `${cfg.databaseURL.replace(/\/$/, "")}/${path}.json`;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, {
        method,
        headers: body !== null ? { "Content-Type": "application/json" } : undefined,
        body: body !== null ? JSON.stringify(body) : undefined,
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function generateRoomCode() {
    let out = "";
    for (let i = 0; i < 4; i++) {
      out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    return out;
  }

  function scaleEnemyHp(baseHp, playerCount, difficulty = "normal") {
    const n = Math.max(1, Math.min(4, Number(playerCount) || 1));
    const mult = ML.DIFFICULTIES?.[difficulty]?.hpMult || 1.0;
    return Math.round(baseHp * (1 + 0.7 * (n - 1)) * mult);
  }

  function getShareUrl(code) {
    const c = code || activeCode || "";
    const base = window.location.origin + window.location.pathname;
    return c ? `${base}?room=${encodeURIComponent(c)}` : base;
  }

  function serverNow() {
    return window.firebase?.database?.ServerValue?.TIMESTAMP || Date.now();
  }

  function setHandlers(next) {
    handlers = { ...handlers, ...next };
  }

  function detachListener() {
    if (roomRef && activeListener) {
      roomRef.off("value", activeListener);
    }
    roomRef = null;
    activeListener = null;
  }

  function subscribeRoom(code) {
    detachListener();
    const myId = getPlayerId();
    roomRef = db.ref(`rooms/${code}`);
    activeListener = roomRef.on(
      "value",
      (snap) => {
        const room = snap.val();
        if (!room) {
          lastRoom = null;
          handlers.onRoom(null);
          return;
        }
        const prevCombat = lastRoom?.combat;
        const nextCombat = room.combat;
        lastRoom = room;

        // Detect combat start / new floor enemy via unique combatId (works identically for Host & Guests!)
        if (room.status === "combat" && nextCombat) {
          const cid = nextCombat.combatId || `${room.floor}_${nextCombat.enemyId}`;
          const isNewBattle = cid !== lastCombatId;
          if (isNewBattle) {
            lastCombatId = cid;
            lastRoundToken = nextCombat.roundToken || 1;
            advancingFromToken = -1;
            handlers.onCombatStart(room);
          } else if (nextCombat.roundToken > lastRoundToken) {
            // Synchronized round advance from host (fires identically on Host & Guests!)
            lastRoundToken = nextCombat.roundToken;
            advancingFromToken = -1;
            handlers.onRoundAdvance(room);
          }
        }

        // Deliver newly arrived supports targeted at me or whole team
        if (room.supports) {
          const entries = Object.entries(room.supports);
          for (const [sid, sup] of entries) {
            if (seenSupports.has(sid)) continue;
            seenSupports.add(sid);
            // Ignore stale supports created before joining (only deliver recent ones or during active play)
            if (sup && sup.fromId !== myId && (!sup.toId || sup.toId === myId || sup.toId === "all")) {
              handlers.onSupport(sup, sid);
            }
          }
        }

        // Surface newest log line
        if (room.logs) {
          const entries = Object.entries(room.logs).sort((a, b) => (a[1]?.ts || 0) - (b[1]?.ts || 0));
          for (const [lid, entry] of entries) {
            if (seenLogs.has(lid)) continue;
            seenLogs.add(lid);
            if (entry?.text) handlers.onLog(entry.text);
          }
        }

        handlers.onRoom(room);
      },
      (err) => {
        handlers.onError(err?.message || "連線同步失敗");
      }
    );
  }

  function isValidRole(r) {
    return ROLE_ORDER.includes(r);
  }

  function isPlayerActive(p) {
    if (!p || p.online === false) return false;
    if (typeof p.lastSeen === "number" && Date.now() - p.lastSeen > STALE_MS) return false;
    return true;
  }

  function getActivePlayers(roomOverride) {
    const r = roomOverride || lastRoom;
    if (!r?.players) return [];
    return Object.entries(r.players)
      .filter(([, p]) => isPlayerActive(p))
      .map(([pid, p]) => ({ id: pid, ...p }));
  }

  function sendHeartbeat() {
    if (!activeCode || !db) return;
    const myId = getPlayerId();
    db.ref(`rooms/${activeCode}/players/${myId}`).update({
      online: true,
      lastSeen: serverNow()
    }).catch(() => {});
  }

  function startHeartbeat() {
    stopHeartbeat();
    heartbeatTimer = setInterval(sendHeartbeat, HEARTBEAT_MS);
    if (!visibilityBound && typeof document !== "undefined") {
      visibilityBound = true;
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden && activeCode && db) sendHeartbeat();
      });
    }
  }

  function stopHeartbeat() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function getTakenRoles(roomOverride) {
    const r = roomOverride || lastRoom;
    const out = {};
    if (!r?.players) return out;
    const myId = getPlayerId();
    for (const [pid, p] of Object.entries(r.players)) {
      if (pid === myId || !isPlayerActive(p)) continue;
      if (p?.role && isValidRole(p.role)) {
        out[p.role] = { id: pid, name: p.name || "隊友" };
      }
    }
    return out;
  }

  function getUnfilledRoles(roomOverride) {
    const r = roomOverride || lastRoom;
    if (!r?.players) return [];
    const filled = new Set();
    for (const p of Object.values(r.players)) {
      if (isPlayerActive(p) && p?.role && isValidRole(p.role)) {
        filled.add(p.role);
      }
    }
    return ROLE_ORDER.filter(role => !filled.has(role));
  }

  function pickFirstFreeRole(preferred, existingPlayers, myId) {
    const taken = new Set();
    for (const [pid, p] of Object.entries(existingPlayers || {})) {
      if (pid === myId || !isPlayerActive(p)) continue;
      if (p?.role && isValidRole(p.role)) taken.add(p.role);
    }
    if (isValidRole(preferred) && !taken.has(preferred)) return preferred;
    return ROLE_ORDER.find(r => !taken.has(r)) || "tank";
  }

  async function registerPresence(code, nick, hp, maxHp, roleId) {
    const myId = getPlayerId();
    const role = isValidRole(roleId) ? roleId : "tank";
    const pRef = db.ref(`rooms/${code}/players/${myId}`);
    await pRef.update({
      name: nick,
      role,
      hp: hp ?? (ML.STARTER_DECKS?.[role]?.maxHp || 40),
      maxHp: maxHp ?? (ML.STARTER_DECKS?.[role]?.maxHp || 40),
      block: 0,
      combo: 0,
      ready: false,
      online: true,
      joinedAt: serverNow(),
      lastSeen: serverNow()
    });
    try {
      pRef.onDisconnect().update({ online: false, lastSeen: serverNow() });
    } catch {}
  }

  async function setRole(roleId) {
    if (!isActive() || !isValidRole(roleId)) return { ok: false, reason: "無效職業" };
    const taken = getTakenRoles();
    if (taken[roleId]) {
      return { ok: false, reason: `「${ML.STARTER_DECKS?.[roleId]?.shortName || roleId}」已由 ${taken[roleId].name} 選擇` };
    }
    const myId = getPlayerId();
    const roleMaxHp = ML.STARTER_DECKS?.[roleId]?.maxHp || 40;
    const payload = {
      role: roleId,
      lastSeen: serverNow()
    };
    if (lastRoom?.status === "lobby") {
      payload.hp = roleMaxHp;
      payload.maxHp = roleMaxHp;
    }
    await db.ref(`rooms/${activeCode}/players/${myId}`).update(payload);
    return { ok: true, role: roleId };
  }

  async function createRoom(nickname, seed, roleId = "tank") {
    const nick = saveNick(nickname);
    const myId = getPlayerId();
    const role = isValidRole(roleId) ? roleId : "tank";
    const roleHp = ML.STARTER_DECKS?.[role]?.maxHp || 40;
    const nowTs = Date.now();
    let code = generateRoomCode();

    // Fast HTTPS REST collision check (never hangs Safari WebSocket; skips on timeout)
    try {
      for (let i = 0; i < 3; i++) {
        const existing = await restJson(`rooms/${code}/hostId`, "GET", null, 1500);
        if (!existing) break;
        code = generateRoomCode();
      }
    } catch {}

    seenSupports = new Set();
    seenLogs = new Set();
    lastRoundToken = 0;
    lastCombatId = 0;
    advancingFromToken = -1;

    const initial = {
      hostId: myId,
      createdAt: nowTs,
      seed: String(seed || `MAZE-${1000 + Math.floor(Math.random() * 9000)}`).slice(0, 14),
      status: "lobby",
      floor: 0,
      turn: 0,
      players: {
        [myId]: {
          name: nick,
          role,
          hp: roleHp,
          maxHp: roleHp,
          block: 0,
          combo: 0,
          ready: false,
          online: true,
          joinedAt: nowTs,
          lastSeen: nowTs
        }
      }
    };

    // Write via HTTPS REST first (instant & immune to iOS Safari suspended WebSocket!),
    // then ensure Firebase SDK attaches live listener for real-time updates.
    try {
      await restJson(`rooms/${code}`, "PUT", initial, 6000);
    } catch (restErr) {
      await ensureFirebase();
      await withTimeout(db.ref(`rooms/${code}`).set(initial), 8000, "建立房間逾時");
    }

    lastRoom = initial;
    activeCode = code;
    setSavedRoom(code);

    // Attach SDK realtime listener in background (never block room UI on slow Safari WS handshake)
    ensureFirebase()
      .then(() => {
        if (activeCode !== code) return;
        subscribeRoom(code);
        startHeartbeat();
        try {
          db.ref(`rooms/${code}/players/${myId}`).onDisconnect().update({ online: false, lastSeen: serverNow() });
        } catch {}
        pushLog(`${nick}（${ML.STARTER_DECKS?.[role]?.shortName || role}）開啟房間 ${code}`, code).catch(() => {});
      })
      .catch((err) => {
        console.warn("Firebase live listener delayed:", err);
      });

    return { ok: true, code, role, room: lastRoom };
  }

  async function joinRoom(rawCode, nickname, playerHp = 40, playerMaxHp = 40, preferredRole = "tank") {
    const code = String(rawCode || "").trim().toUpperCase().slice(0, 4);
    if (!/^[A-Z0-9]{4}$/.test(code)) {
      return { ok: false, reason: "請輸入 4 碼英數房號" };
    }
    await ensureFirebase();
    const nick = saveNick(nickname);
    const myId = getPlayerId();
    const snap = await db.ref(`rooms/${code}`).once("value");
    const room = snap.val();
    if (!room) {
      return { ok: false, reason: `找不到房間 ${code}` };
    }
    const existingPlayers = room.players || {};
    const activeCount = Object.values(existingPlayers).filter(p => isPlayerActive(p)).length;
    if (!existingPlayers[myId] && activeCount >= 4) {
      return { ok: false, reason: "房間已滿（上限 4 人）" };
    }

    const assignedRole = pickFirstFreeRole(preferredRole, existingPlayers, myId);
    const roleMaxHp = ML.STARTER_DECKS?.[assignedRole]?.maxHp || playerMaxHp || 40;
    const useHp = room.status === "lobby" ? roleMaxHp : Math.min(playerHp || roleMaxHp, roleMaxHp);
    const useMaxHp = room.status === "lobby" ? roleMaxHp : (playerMaxHp || roleMaxHp);

    // Mark historical supports/logs as already seen on join
    seenSupports = new Set(Object.keys(room.supports || {}));
    seenLogs = new Set(Object.keys(room.logs || {}));
    // Reset lastCombatId = 0 so joining an already-started combat enters it immediately!
    lastCombatId = 0;
    lastRoundToken = 0;
    advancingFromToken = -1;

    await registerPresence(code, nick, useHp, useMaxHp, assignedRole);
    await pushLog(`${nick}（${ML.STARTER_DECKS?.[assignedRole]?.shortName || assignedRole}）加入隊伍`, code);

    activeCode = code;
    setSavedRoom(code);
    subscribeRoom(code);
    startHeartbeat();
    return { ok: true, code, role: assignedRole, room };
  }

  async function kickPlayer(targetPid) {
    if (!isActive() || !isHost() || !targetPid || targetPid === getPlayerId()) return false;
    const targetName = lastRoom?.players?.[targetPid]?.name || "玩家";
    try {
      await db.ref(`rooms/${activeCode}/players/${targetPid}`).remove();
      await pushLog(`房主已移除「${targetName}」`);
      return true;
    } catch {
      try {
        await db.ref(`rooms/${activeCode}/players/${targetPid}`).update({
          online: false,
          ready: false,
          lastSeen: 0
        });
        return true;
      } catch {
        return false;
      }
    }
  }

  async function leaveRoom() {
    stopHeartbeat();
    if (!activeCode || !db) {
      activeCode = null;
      lastRoom = null;
      setSavedRoom("");
      detachListener();
      return;
    }
    const myId = getPlayerId();
    const code = activeCode;
    detachListener();
    try {
      await db.ref(`rooms/${code}/players/${myId}`).remove();
    } catch {
      try {
        await db.ref(`rooms/${code}/players/${myId}`).update({
          online: false,
          ready: false,
          lastSeen: serverNow()
        });
      } catch {}
    }
    activeCode = null;
    lastRoom = null;
    lastRoundToken = 0;
    lastCombatId = 0;
    advancingFromToken = -1;
    setSavedRoom("");
    handlers.onRoom(null);
  }

  function isActive() {
    return Boolean(activeCode && db);
  }

  function isHost() {
    return Boolean(lastRoom && lastRoom.hostId === getPlayerId());
  }

  function getRoom() {
    return lastRoom;
  }

  function getActiveCode() {
    return activeCode;
  }

  function getTeammates() {
    if (!lastRoom?.players) return [];
    const myId = getPlayerId();
    return Object.entries(lastRoom.players)
      .filter(([pid, p]) => pid !== myId && isPlayerActive(p))
      .map(([pid, p]) => ({ id: pid, ...p }));
  }

  function getLowestHpTeammate() {
    const mates = getTeammates();
    if (!mates.length) return null;
    mates.sort((a, b) => (a.hp / (a.maxHp || 40)) - (b.hp / (b.maxHp || 40)));
    return mates[0];
  }

  async function syncPlayer(snap) {
    if (!isActive()) return;
    const myId = getPlayerId();
    const payload = {
      hp: Math.max(0, Math.min(100, Math.round(snap.hp || 0))),
      maxHp: Math.max(1, Math.min(100, Math.round(snap.maxHp || 40))),
      block: Math.max(0, Math.min(200, Math.round(snap.block || 0))),
      combo: Math.max(0, Math.min(99, Math.round(snap.combo || 0))),
      ready: Boolean(snap.ready),
      online: true,
      lastSeen: serverNow()
    };
    if (snap.role && isValidRole(snap.role)) {
      payload.role = snap.role;
    }
    try {
      await db.ref(`rooms/${activeCode}/players/${myId}`).update(payload);
    } catch {}
  }

  // Atomic transaction prevents race conditions when multiple players attack at once
  async function dealEnemyDamage(amount) {
    if (!isActive() || amount <= 0) return null;
    const hpRef = db.ref(`rooms/${activeCode}/combat/enemyHp`);
    try {
      const res = await hpRef.transaction((cur) => {
        if (typeof cur !== "number") return cur;
        return Math.max(0, cur - Math.round(amount));
      });
      return res.snapshot ? res.snapshot.val() : null;
    } catch {
      return null;
    }
  }

  async function dealEnemyBlockDamage(amount) {
    if (!isActive() || amount <= 0) return null;
    const blkRef = db.ref(`rooms/${activeCode}/combat/enemyBlock`);
    try {
      const res = await blkRef.transaction((cur) => {
        if (typeof cur !== "number") return cur;
        return Math.max(0, cur - Math.round(amount));
      });
      return res.snapshot ? res.snapshot.val() : null;
    } catch {
      return null;
    }
  }

  async function bumpEnemyStr(amount) {
    if (!isActive() || amount <= 0) return;
    const ref = db.ref(`rooms/${activeCode}/combat/enemyStr`);
    try {
      await ref.transaction((cur) => Math.min(50, (typeof cur === "number" ? cur : 0) + amount));
    } catch {}
  }

  async function recordLastPlay(cardName) {
    if (!isActive()) return;
    const myId = getPlayerId();
    const nick = saveNick(getSavedNick());
    try {
      await db.ref(`rooms/${activeCode}/lastPlay`).set({
        pid: myId,
        name: nick,
        cardName: String(cardName || "").slice(0, 24),
        ts: Date.now()
      });
    } catch {}
  }

  async function sendSupport(kind, amount, toId = "all") {
    if (!isActive()) return;
    const myId = getPlayerId();
    const nick = saveNick(getSavedNick());
    try {
      const ref = db.ref(`rooms/${activeCode}/supports`).push();
      seenSupports.add(ref.key);
      await ref.set({
        fromId: myId,
        fromName: nick,
        toId: toId || "all",
        kind,
        amount: Math.max(0, Math.min(50, Math.round(amount || 0))),
        ts: Date.now()
      });
    } catch {}
  }

  async function pushLog(text, overrideCode) {
    const code = overrideCode || activeCode;
    if (!code || !db) return;
    try {
      const ref = db.ref(`rooms/${code}/logs`).push();
      seenLogs.add(ref.key);
      await ref.set({
        text: String(text || "").slice(0, 120),
        ts: Date.now()
      });
    } catch {}
  }

  async function hostStartCombat(floorIdx, enemyDef, difficulty = "normal") {
    if (!isActive() || !isHost()) return;
    const players = lastRoom?.players || {};
    const activeCount = Math.max(1, Object.values(players).filter(p => isPlayerActive(p)).length);
    const diff = ML.DIFFICULTIES?.[difficulty] || ML.DIFFICULTIES?.normal || { id: "normal", name: "輕鬆", hpMult: 1, strBonus: 0 };
    const maxHp = scaleEnemyHp(enemyDef.maxHp, activeCount, diff.id);
    const startBlock = ML.Engine?.getEnemyStartBlock
      ? ML.Engine.getEnemyStartBlock(enemyDef, maxHp, maxHp)
      : (enemyDef.startBlock || 0);
    const combatId = Date.now();
    // Do NOT pre-set lastCombatId or lastRoundToken — let Firebase echo trigger BOTH Host & Guests identically!
    const updates = {
      status: "combat",
      floor: floorIdx,
      turn: 1,
      difficulty: diff.id,
      combat: {
        combatId,
        enemyId: enemyDef.id,
        enemyName: enemyDef.name,
        enemyHp: maxHp,
        enemyMaxHp: maxHp,
        enemyBlock: startBlock,
        enemyStr: diff.strBonus || 0,
        intentIdx: 0,
        roundToken: 1
      }
    };
    for (const pid of Object.keys(players)) {
      updates[`players/${pid}/ready`] = false;
    }
    await db.ref(`rooms/${activeCode}`).update(updates);
    await pushLog(`隊伍（${activeCount} 人・${diff.name}）遭遇「${enemyDef.name}」HP ${maxHp}${startBlock > 0 ? `（敵盾 ${startBlock}）` : ""}`);
  }

  async function hostSetDifficulty(difficulty) {
    if (!isActive() || !isHost()) return;
    if (!ML.DIFFICULTIES?.[difficulty]) return;
    await db.ref(`rooms/${activeCode}`).update({ difficulty });
  }

  async function hostAdvanceRound(enemyIntentIdx, nextTurn, nextEnemyBlock) {
    if (!isActive() || !isHost() || !lastRoom?.combat) return;
    const curToken = lastRoom.combat.roundToken || 1;
    if (advancingFromToken === curToken) return; // guard against duplicate writes
    advancingFromToken = curToken;
    const nextToken = curToken + 1;
    // Do NOT pre-set lastRoundToken — let Firebase echo fire onRoundAdvance identically on Host & Guests!
    const players = lastRoom.players || {};
    const updates = {
      turn: nextTurn,
      "combat/intentIdx": enemyIntentIdx,
      "combat/roundToken": nextToken
    };
    if (typeof nextEnemyBlock === "number") {
      updates["combat/enemyBlock"] = Math.max(0, Math.min(200, Math.round(nextEnemyBlock)));
    }
    for (const pid of Object.keys(players)) {
      updates[`players/${pid}/ready`] = false;
    }
    try {
      await db.ref(`rooms/${activeCode}`).update(updates);
    } catch (e) {
      advancingFromToken = -1;
      throw e;
    }
  }

  async function hostSetStatus(status, nextFloor) {
    if (!isActive() || !isHost()) return;
    const updates = { status };
    if (typeof nextFloor === "number") updates.floor = nextFloor;
    const players = lastRoom?.players || {};
    for (const pid of Object.keys(players)) {
      updates[`players/${pid}/ready`] = false;
    }
    await db.ref(`rooms/${activeCode}`).update(updates);
  }

  ML.Coop = {
    getPlayerId,
    getSavedNick,
    defaultNick,
    saveNick,
    getSavedRoom,
    getConfig,
    saveLocalConfig,
    clearLocalConfig,
    isConfigured: () => Boolean(getConfig()),
    ensureFirebase,
    createRoom,
    joinRoom,
    leaveRoom,
    kickPlayer,
    isActive,
    isHost,
    isPlayerActive,
    getActivePlayers,
    getRoom,
    getActiveCode,
    getTeammates,
    getLowestHpTeammate,
    getTakenRoles,
    getUnfilledRoles,
    setRole,
    syncPlayer,
    dealEnemyDamage,
    dealEnemyBlockDamage,
    bumpEnemyStr,
    recordLastPlay,
    sendSupport,
    pushLog,
    hostStartCombat,
    hostAdvanceRound,
    hostSetDifficulty,
    hostSetStatus,
    scaleEnemyHp,
    getShareUrl,
    setHandlers
  };
})();
