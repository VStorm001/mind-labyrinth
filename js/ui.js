(() => {
  "use strict";

  const ML = window.ML;
  const Engine = ML.Engine;
  const Coop = ML.Coop;
  const SAVE_KEY = "mind_labyrinth_v1";
  const PREF_KEY = "mind_labyrinth_prefs_v1";
  const BACKUP_KEY = "mind_labyrinth_corrupt_backup";

  let prefs = loadPrefs();
  let run = loadRun();
  let audioCtx = null;
  let coopReady = false;
  let pendingReadySync = false;
  let lastHandledEventFloor = -1;
  let savedRealRun = null;
  let coopLastLog = "";
  let prefillRoomCode = "";
  let autoReadyTimer = null;
  let tutStep = -1; // -1 = inactive, 0..3 = guided tutorial step
  let selectedDiff = "normal";
  let selectedStarter = prefs.starterId || "tank";
  // Reward ("抽牌") transient UI state
  let rewardPickedIdx = [];
  let rewardPendingSwap = null; // { cardId, choiceIdx }
  let isLaunchingCard = false;
  let lastSeenEnemyHp = null;
  // Transient one-shot visual feedback consumed on next render
  function emptyFx() {
    return {
      enemyDmg: 0,
      enemyBlockDmg: 0,
      pierce: false,
      heavy: false,
      mateDmg: 0,
      enemyLunge: false,
      rageTriggered: false,
      playerDmg: 0,
      blockedAll: false,
      shieldGain: 0,
      healGain: 0,
      cleansed: 0,
      comboUp: 0,
      mateSupport: "",
      prevEnemyPct: null,
      prevPlayerPct: null
    };
  }
  let fx = emptyFx();

  const ICON_SOUND_ON = `<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>`;
  const ICON_SOUND_OFF = `<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/></svg>`;

  const TUT_STEPS = [
    { title: "教學 1/4：清負面狀態", text: "你帶著「反芻 1」「分心 1」。點「具體歸因」或 0 費「拉回此刻」把負面清掉。" },
    { title: "教學 2/4：擋住敵人攻擊", text: "看上方敵人「下一招」。點「深呼吸」加護盾，預計扣血會變成「護盾全擋」。" },
    { title: "教學 3/4：連段與夥伴", text: "點「切入最小步」疊連段，或點「開口求助」叫組員幫忙自動攻擊。" },
    { title: "教學 4/4：擊倒練習木人", text: "繼續出牌或按「結束回合」補能量，擊倒木人即完成教學（不影響存檔）。" }
  ];

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
      return {
        theme: p.theme === "dark" ? "dark" : "light",
        soundOn: p.soundOn !== false,
        largeText: p.largeText === true,
        tutorialDone: p.tutorialDone === true,
        starterId: ML.STARTER_DECKS?.[p.starterId] ? p.starterId : "tank"
      };
    } catch {
      return { theme: "light", soundOn: true, largeText: false, tutorialDone: false, starterId: "tank" };
    }
  }

  function renderTutorialBar() {
    const bar = document.getElementById("tutorialBar");
    if (!bar) return;
    if (tutStep < 0 || tutStep >= TUT_STEPS.length || !run?.isTutorial) {
      bar.classList.add("hidden");
      bar.innerHTML = "";
      document.body.classList.remove("has-tutorial");
      return;
    }
    const st = TUT_STEPS[tutStep];
    const isLast = tutStep === TUT_STEPS.length - 1;
    bar.classList.remove("hidden");
    document.body.classList.add("has-tutorial");
    bar.innerHTML = `
      <div class="tut-copy">
        <strong>${escapeHtml(st.title)}</strong>
        <span>${escapeHtml(st.text)}</span>
      </div>
      <div class="tut-actions">
        <button id="tutSkipBtn" class="tut-btn" type="button">跳過</button>
        <button id="tutNextBtn" class="tut-btn tut-primary" type="button">${isLast ? "完成" : "下一步"}</button>
      </div>
    `;
    document.getElementById("tutSkipBtn").addEventListener("click", exitTutorialStage);
    document.getElementById("tutNextBtn").addEventListener("click", () => {
      if (isLast) { tutStep = -1; renderTutorialBar(); }
      else { tutStep += 1; renderTutorialBar(); }
    });
  }

  function startTutorial() {
    if (!run?.isTutorial) savedRealRun = run;
    run = Engine.createTutorialRun();
    tutStep = 0;
    document.getElementById("welcomeModal")?.classList.add("hidden");
    document.getElementById("coopModal")?.classList.add("hidden");
    sfx("click");
    renderAll();
    renderTutorialBar();
  }

  function exitTutorialStage() {
    tutStep = -1;
    prefs.tutorialDone = true;
    savePrefs();
    renderTutorialBar();
    if (savedRealRun) {
      run = savedRealRun;
      savedRealRun = null;
      renderAll();
    } else {
      run = Engine.createRun(Engine.randomSeedString(), selectedStarter);
      saveRun();
      renderAll();
    }
    toast("已結束教學");
  }

  function renderStarterPickerHtml(curId, takenRoles = {}) {
    const list = Object.values(ML.STARTER_DECKS || {});
    const isCoopLocked = takenRoles && Object.keys(takenRoles).length > 0;
    return `
      <div class="starter-label">選擇職業（上限 10 張${isCoopLocked ? "・不可重複" : ""}）</div>
      <div class="starter-grid">
        ${list.map(s => {
          const takenBy = takenRoles ? takenRoles[s.id] : null;
          const locked = Boolean(takenBy);
          return `
            <button type="button" class="starter-btn ${curId === s.id ? "active" : ""} ${locked ? "role-locked" : ""}" data-starter="${s.id}" ${locked ? "disabled" : ""}>
              <strong><span class="starter-badge ${s.id}">${escapeHtml(s.icon)}</span>${escapeHtml(s.name)}</strong>
              <span class="starter-tag">${escapeHtml(s.tag)}</span>
              <span class="starter-desc">${escapeHtml(s.desc)}</span>
              ${locked ? `<span class="role-taken-tag">已選：${escapeHtml(takenBy.name)}</span>` : ""}
            </button>
          `;
        }).join("")}
      </div>
    `;
  }

  function bindStarterPicker(container, onChange, isCoopLobby = false) {
    if (!container) return;
    container.querySelectorAll("[data-starter]").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (btn.disabled) return;
        const nextRole = btn.dataset.starter;
        if (isCoopLobby && Coop?.isActive()) {
          const res = await Coop.setRole(nextRole);
          if (!res.ok) {
            toast(res.reason || "此職業已被選擇");
            if (onChange) onChange(selectedStarter);
            return;
          }
        }
        selectedStarter = nextRole;
        prefs.starterId = selectedStarter;
        savePrefs();
        sfx("click");
        if (onChange) onChange(selectedStarter);
      });
    });
  }

  function renderWelcomeStarters() {
    const el = document.getElementById("welcomeStarterPicker");
    if (!el) return;
    el.innerHTML = renderStarterPickerHtml(selectedStarter);
    bindStarterPicker(el, renderWelcomeStarters);
  }

  function renderDifficultyPicker(curDiff, disabled = false) {
    const list = Object.values(ML.DIFFICULTIES || {});
    return `
      <div class="diff-picker" aria-label="選擇戰鬥難度">
        ${list.map(d => `
          <button type="button" class="diff-btn ${curDiff === d.id ? "active" : ""}" data-diff="${d.id}" ${disabled ? "disabled" : ""}>
            <strong><span class="diff-dot ${d.id}" aria-hidden="true"></span>${escapeHtml(d.name)}</strong>
            <span>${escapeHtml(d.desc)}</span>
          </button>
        `).join("")}
      </div>
    `;
  }

  function savePrefs() {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch {}
  }

  function loadRun() {
    let raw = null;
    try { raw = localStorage.getItem(SAVE_KEY); } catch { return null; }
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || (parsed.v !== 1 && parsed.v !== 2) || !Array.isArray(parsed.deck) || !Array.isArray(parsed.floors)) {
        throw new Error("存檔結構異常");
      }
      return Engine.normalizeRun(parsed);
    } catch {
      try { localStorage.setItem(BACKUP_KEY, raw.slice(0, 4000)); } catch {}
      return null;
    }
  }

  function saveRun() {
    if (!run || run.isTutorial) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(run)); } catch {}
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(msg, kind = "") {
    const stack = document.getElementById("toastStack");
    const el = document.createElement("div");
    el.className = `toast ${kind ? "toast-" + kind : ""}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 2100);
  }

  // Mechanical Web Audio SFX
  function getAudio() {
    if (!prefs.soundOn) return null;
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        audioCtx = new AC();
      }
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch { return null; }
  }

  function sfx(kind, level = 0) {
    try {
      if (navigator.vibrate) {
        if (kind === "heavy" || kind === "rage") navigator.vibrate([18, 22, 18]);
        else if (kind === "evolve" || kind === "win") navigator.vibrate([14, 20, 14]);
        else if (kind === "hit") navigator.vibrate([26, 16, 12]);
        else if (kind === "attack" || kind === "break") navigator.vibrate(14);
        else if (kind === "play" || kind === "shield" || kind === "heal" || kind === "cleanse" || kind === "ally" || kind === "blocked") navigator.vibrate(9);
      }
    } catch {}
    const ctx = getAudio();
    if (!ctx) return;
    const tone = (f, d, t = "triangle", g = 0.04, delay = 0, slideTo = null) => {
      try {
        const now = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = t;
        osc.frequency.setValueAtTime(f, now);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + d);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(g, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + d);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + d + 0.025);
      } catch {}
    };
    const pitchBoost = Math.min(200, (level || 0) * 32);
    if (kind === "click") tone(310, 0.04, "triangle", 0.028);
    else if (kind === "play") { tone(440 + pitchBoost * 0.4, 0.06, "triangle", 0.04); tone(587 + pitchBoost * 0.5, 0.08, "triangle", 0.032, 0.04); }
    else if (kind === "attack") { tone(260 + pitchBoost * 0.3, 0.09, "sawtooth", 0.032, 0, 120); tone(160, 0.08, "square", 0.022, 0.02, 70); }
    else if (kind === "heavy") { tone(320 + pitchBoost * 0.3, 0.14, "sawtooth", 0.045, 0, 90); tone(120, 0.18, "square", 0.036, 0.03, 55); tone(660 + pitchBoost, 0.11, "triangle", 0.028, 0.04); }
    else if (kind === "break") { tone(880, 0.07, "triangle", 0.045, 0, 340); tone(520, 0.11, "square", 0.025, 0.03, 180); }
    else if (kind === "shield") { tone(340, 0.08, "sine", 0.04, 0, 480); tone(510, 0.12, "triangle", 0.035, 0.05); }
    else if (kind === "heal") { tone(523, 0.1, "sine", 0.04); tone(659, 0.12, "sine", 0.04, 0.06); tone(784, 0.16, "sine", 0.035, 0.12); }
    else if (kind === "cleanse") { tone(660, 0.08, "triangle", 0.038); tone(880, 0.13, "sine", 0.035, 0.05); }
    else if (kind === "ally") { tone(392, 0.08, "triangle", 0.038); tone(523, 0.12, "triangle", 0.038, 0.06); }
    else if (kind === "blocked") { tone(240, 0.08, "triangle", 0.045, 0, 360); }
    else if (kind === "rage") { tone(140, 0.25, "sawtooth", 0.045, 0, 75); tone(210, 0.22, "square", 0.03, 0.08, 110); }
    else if (kind === "hit") { tone(185, 0.13, "square", 0.036, 0, 95); }
    else if (kind === "evolve") { tone(523, 0.09, "triangle", 0.042); tone(659, 0.1, "triangle", 0.042, 0.06); tone(784, 0.18, "triangle", 0.048, 0.12); }
    else if (kind === "win") { tone(440, 0.1, "triangle", 0.042); tone(554, 0.1, "triangle", 0.042, 0.07); tone(659, 0.22, "triangle", 0.048, 0.14); }
    else if (kind === "lose") { tone(260, 0.16, "triangle", 0.04); tone(195, 0.24, "triangle", 0.04, 0.12); }
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", prefs.theme);
    document.documentElement.setAttribute("data-text", prefs.largeText ? "large" : "normal");
    document.getElementById("themeLabel").textContent = prefs.theme === "dark" ? "淺色" : "深色";
    const sBtn = document.getElementById("soundBtn");
    if (sBtn) sBtn.innerHTML = `${prefs.soundOn ? ICON_SOUND_ON : ICON_SOUND_OFF}<span>${prefs.soundOn ? "音效：開" : "音效：關"}</span>`;
    const fontLbl = document.getElementById("fontLabel");
    if (fontLbl) fontLbl.textContent = prefs.largeText ? "標準" : "大字";
    const wFont = document.getElementById("welcomeFontBtn");
    if (wFont) wFont.textContent = prefs.largeText ? "大字" : "標準字";
  }

  function toggleLargeText() {
    prefs.largeText = !prefs.largeText;
    savePrefs();
    applyTheme();
    sfx("click");
    toast(prefs.largeText ? "已切換大字" : "已切換標準字");
  }

  function renderTelemetry() {
    applyTheme();
    if (!run) return;
    document.getElementById("deckCount").textContent = `${run.deck.length}/${Engine.getDeckLimit()}`;
    document.getElementById("telHp").textContent = `${run.hp}/${run.maxHp}`;
    document.getElementById("telFloor").textContent = `${Math.min(5, run.floor + (run.screen === "victory" ? 0 : 1))}/5`;
    document.getElementById("telSeed").textContent = run.seed;
    document.getElementById("telEvo").textContent = String(run.evolvedLog.length);
  }

  function cardKindClass(def) {
    if (def.junk) return "kind-junk";
    if (def.epic) return "kind-epic";
    if (def.evolved) return "kind-quest";
    return ML.CARD_KIND?.[def.type]?.cls || "kind-skill";
  }

  function roleShortName(roleId) {
    if (!roleId) return "通用";
    return ML.STARTER_DECKS?.[roleId]?.shortName || roleId;
  }

  // Hand-crafted storybook SVG illustrations (Wildfrost-inspired bold ink lines)
  const ENEMY_ART = {
    rumination: `<svg viewBox="0 0 120 100" class="creature-svg" aria-hidden="true">
      <ellipse cx="60" cy="90" rx="30" ry="6" fill="rgba(0,0,0,0.28)"/>
      <g class="creature-bob">
        <circle cx="92" cy="24" r="5" fill="#C7D2FE" stroke="#2B211B" stroke-width="2.5"/>
        <circle cx="101" cy="14" r="3" fill="#E0E7FF" stroke="#2B211B" stroke-width="2"/>
        <path d="M28 66 C14 66 12 46 27 42 C26 24 46 15 61 24 C74 12 97 22 93 40 C108 44 106 67 90 67 C85 78 69 80 60 73 C49 81 33 78 28 66 Z" fill="#8B93C9" stroke="#2B211B" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M36 48 C40 31 64 26 76 38 C85 47 78 62 63 60 C51 58 46 47 54 40 C60 35 69 38 69 45" fill="none" stroke="#312E81" stroke-width="3.2" stroke-linecap="round"/>
        <circle cx="46" cy="54" r="4.5" fill="#2B211B"/><circle cx="72" cy="54" r="4.5" fill="#2B211B"/>
        <path d="M40 48 L52 51 M78 48 L66 51" stroke="#2B211B" stroke-width="2.8" stroke-linecap="round"/>
        <path d="M51 64 Q59 60 67 64" fill="none" stroke="#2B211B" stroke-width="2.8" stroke-linecap="round"/>
        <circle cx="38" cy="60" r="3.5" fill="#FDA4AF" opacity="0.7"/><circle cx="80" cy="60" r="3.5" fill="#FDA4AF" opacity="0.7"/>
      </g>
    </svg>`,
    notif: `<svg viewBox="0 0 120 100" class="creature-svg" aria-hidden="true">
      <ellipse cx="60" cy="90" rx="28" ry="6" fill="rgba(0,0,0,0.28)"/>
      <g class="creature-jitter">
        <path d="M18 32 L10 26 M20 46 L9 46 M102 32 L110 26 M100 46 L111 46" stroke="#FFD34E" stroke-width="3.5" stroke-linecap="round"/>
        <rect x="26" y="20" width="68" height="54" rx="16" fill="#60A5FA" stroke="#2B211B" stroke-width="3.5"/>
        <path d="M44 74 L38 86 L56 74 Z" fill="#60A5FA" stroke="#2B211B" stroke-width="3.5" stroke-linejoin="round"/>
        <rect x="34" y="28" width="52" height="38" rx="10" fill="#EFF6FF" stroke="#2B211B" stroke-width="2"/>
        <path d="M42 40 L52 44 L42 48 M78 40 L68 44 L78 48" fill="none" stroke="#2B211B" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M51 55 Q60 61 69 55" fill="none" stroke="#2B211B" stroke-width="3" stroke-linecap="round"/>
        <rect x="74" y="9" width="32" height="22" rx="11" fill="#EF4444" stroke="#2B211B" stroke-width="3"/>
        <text x="90" y="24" text-anchor="middle" font-size="11" font-weight="900" fill="#FFF" font-family="Saira, sans-serif">99+</text>
      </g>
    </svg>`,
    compare: `<svg viewBox="0 0 120 100" class="creature-svg" aria-hidden="true">
      <ellipse cx="60" cy="90" rx="28" ry="6" fill="rgba(0,0,0,0.28)"/>
      <g class="creature-bob">
        <path d="M60 14 L60 76 M44 78 L76 78" stroke="#D9941A" stroke-width="5" stroke-linecap="round"/>
        <path d="M60 14 L60 76 M44 78 L76 78" stroke="#2B211B" stroke-width="2" stroke-linecap="round"/>
        <g transform="rotate(-11 60 28)">
          <line x1="22" y1="28" x2="98" y2="28" stroke="#FFD34E" stroke-width="6" stroke-linecap="round"/>
          <line x1="22" y1="28" x2="98" y2="28" stroke="#2B211B" stroke-width="2.5" stroke-linecap="round"/>
          <line x1="26" y1="28" x2="22" y2="52" stroke="#2B211B" stroke-width="2.2"/>
          <line x1="26" y1="28" x2="34" y2="52" stroke="#2B211B" stroke-width="2.2"/>
          <path d="M16 52 Q28 62 40 52 Z" fill="#FDE68A" stroke="#2B211B" stroke-width="2.8"/>
          <circle cx="28" cy="46" r="8" fill="#FB923C" stroke="#2B211B" stroke-width="2.5"/>
          <line x1="94" y1="28" x2="86" y2="52" stroke="#2B211B" stroke-width="2.2"/>
          <line x1="94" y1="28" x2="102" y2="52" stroke="#2B211B" stroke-width="2.2"/>
          <path d="M80 52 Q94 62 108 52 Z" fill="#FDE68A" stroke="#2B211B" stroke-width="2.8"/>
          <circle cx="94" cy="42" r="12" fill="#A78BFA" stroke="#2B211B" stroke-width="2.5"/>
        </g>
        <circle cx="60" cy="24" r="14" fill="#FFF7D6" stroke="#2B211B" stroke-width="3.2"/>
        <circle cx="55" cy="22" r="2.6" fill="#2B211B"/><circle cx="65" cy="22" r="2.6" fill="#2B211B"/>
        <path d="M56 30 Q60 27 64 30" fill="none" stroke="#2B211B" stroke-width="2.4" stroke-linecap="round"/>
      </g>
    </svg>`,
    dump: `<svg viewBox="0 0 120 100" class="creature-svg" aria-hidden="true">
      <ellipse cx="60" cy="90" rx="30" ry="6" fill="rgba(0,0,0,0.28)"/>
      <g class="creature-bob">
        <rect x="26" y="48" width="66" height="32" rx="4" transform="rotate(-3 59 64)" fill="#86EFAC" stroke="#2B211B" stroke-width="3"/>
        <rect x="30" y="32" width="62" height="30" rx="4" transform="rotate(4 61 47)" fill="#FDE047" stroke="#2B211B" stroke-width="3"/>
        <rect x="32" y="16" width="56" height="32" rx="4" transform="rotate(-2 60 32)" fill="#FDBA74" stroke="#2B211B" stroke-width="3.2"/>
        <rect x="52" y="10" width="16" height="10" rx="3" fill="#94A3B8" stroke="#2B211B" stroke-width="2.5"/>
        <path d="M40 28 L80 28 M40 35 L68 35" stroke="#9A3412" stroke-width="2.5" stroke-linecap="round" opacity="0.5"/>
        <circle cx="48" cy="48" r="4" fill="#2B211B"/><circle cx="72" cy="48" r="4" fill="#2B211B"/>
        <circle cx="49.5" cy="46.5" r="1.2" fill="#FFF"/><circle cx="73.5" cy="46.5" r="1.2" fill="#FFF"/>
        <path d="M52 58 Q60 66 68 58" fill="none" stroke="#2B211B" stroke-width="3" stroke-linecap="round"/>
        <path d="M26 56 L14 48 M94 54 L106 44" stroke="#2B211B" stroke-width="4" stroke-linecap="round"/>
      </g>
    </svg>`,
    tutorial_dummy: `<svg viewBox="0 0 120 100" class="creature-svg" aria-hidden="true">
      <ellipse cx="60" cy="92" rx="28" ry="5.5" fill="rgba(0,0,0,0.28)"/>
      <g class="creature-bob">
        <rect x="54" y="64" width="12" height="24" rx="4" fill="#92400E" stroke="#2B211B" stroke-width="3"/>
        <circle cx="60" cy="44" r="28" fill="#FFFDF7" stroke="#2B211B" stroke-width="3.5"/>
        <circle cx="60" cy="44" r="20" fill="#EF4444" stroke="#2B211B" stroke-width="2.5"/>
        <circle cx="60" cy="44" r="12" fill="#FFFDF7" stroke="#2B211B" stroke-width="2.5"/>
        <circle cx="60" cy="44" r="5" fill="#FFD34E" stroke="#2B211B" stroke-width="2"/>
        <path d="M52 38 L55 41 M68 38 L65 41" stroke="#2B211B" stroke-width="2.5" stroke-linecap="round"/>
      </g>
    </svg>`,
    boss_deadline: `<svg viewBox="0 0 120 100" class="creature-svg boss-svg" aria-hidden="true">
      <ellipse cx="60" cy="92" rx="36" ry="7" fill="rgba(0,0,0,0.34)"/>
      <g class="creature-bob">
        <path d="M20 74 Q60 88 100 72" fill="none" stroke="#C084FC" stroke-width="7" stroke-linecap="round"/>
        <path d="M28 58 Q60 72 92 56" fill="none" stroke="#A855F7" stroke-width="8" stroke-linecap="round"/>
        <path d="M18 74 Q60 88 100 72 M28 58 Q60 72 92 56" fill="none" stroke="#2B211B" stroke-width="2" stroke-linecap="round"/>
        <path d="M32 22 L88 22 L70 50 L88 78 L32 78 L50 50 Z" fill="#FDE68A" stroke="#2B211B" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M40 28 L80 28 L64 49 L56 49 Z" fill="#FB923C"/>
        <path d="M54 58 L66 58 L78 74 L42 74 Z" fill="#F59E0B"/>
        <circle cx="60" cy="24" r="18" fill="#FFFDF7" stroke="#2B211B" stroke-width="3.5"/>
        <circle cx="60" cy="24" r="13" fill="none" stroke="#EF4444" stroke-width="2" stroke-dasharray="3 3"/>
        <path d="M60 15 L60 24 L68 27" fill="none" stroke="#2B211B" stroke-width="3" stroke-linecap="round"/>
        <circle cx="51" cy="48" r="4" fill="#FFD34E" stroke="#2B211B" stroke-width="2.2"/>
        <circle cx="69" cy="48" r="4" fill="#FFD34E" stroke="#2B211B" stroke-width="2.2"/>
        <path d="M14 26 L26 20 L28 32 Z" fill="#FFFDF7" stroke="#2B211B" stroke-width="2.2"/>
        <path d="M106 34 L94 28 L96 42 Z" fill="#FFFDF7" stroke="#2B211B" stroke-width="2.2"/>
      </g>
    </svg>`
  };

  const CARD_ART = {
    action: `<svg viewBox="0 0 64 44" aria-hidden="true">
      <circle cx="32" cy="22" r="18" fill="#FDE2DB" stroke="#2B211B" stroke-width="2"/>
      <path d="M20 33 L42 11 M37 11 L42 11 L42 16" fill="none" stroke="#C93B2E" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M22 25 L29 32" stroke="#2B211B" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M18 35 L25 28" stroke="#D9941A" stroke-width="3.5" stroke-linecap="round"/>
    </svg>`,
    skill: `<svg viewBox="0 0 64 44" aria-hidden="true">
      <circle cx="32" cy="22" r="18" fill="#DBEAFE" stroke="#2B211B" stroke-width="2"/>
      <path d="M32 9 L45 14 L43 26 C41 32 37 35 32 37 C27 35 23 32 21 26 L19 14 Z" fill="#3B82F6" stroke="#2B211B" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M32 15 L32 31 M25 22 L39 22" stroke="#FFFDF7" stroke-width="2.6" stroke-linecap="round"/>
    </svg>`,
    ally: `<svg viewBox="0 0 64 44" aria-hidden="true">
      <circle cx="32" cy="22" r="18" fill="#D1FAE5" stroke="#2B211B" stroke-width="2"/>
      <circle cx="26" cy="18" r="6" fill="#34D399" stroke="#2B211B" stroke-width="2.2"/>
      <circle cx="39" cy="19" r="5" fill="#FDE68A" stroke="#2B211B" stroke-width="2.2"/>
      <path d="M17 34 C18 26 34 26 35 34" fill="#10B981" stroke="#2B211B" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M33 34 C34 27 45 27 46 34" fill="#F59E0B" stroke="#2B211B" stroke-width="2.2" stroke-linecap="round"/>
    </svg>`,
    power: `<svg viewBox="0 0 64 44" aria-hidden="true">
      <circle cx="32" cy="22" r="18" fill="#EDE9FE" stroke="#2B211B" stroke-width="2"/>
      <path d="M32 8 L35.5 18 L46 22 L35.5 26 L32 36 L28.5 26 L18 22 L28.5 18 Z" fill="#A855F7" stroke="#2B211B" stroke-width="2.2" stroke-linejoin="round"/>
      <circle cx="32" cy="22" r="4" fill="#FFD34E" stroke="#2B211B" stroke-width="1.8"/>
    </svg>`,
    evolved: `<svg viewBox="0 0 64 44" aria-hidden="true">
      <circle cx="32" cy="22" r="18" fill="#FEF3C7" stroke="#2B211B" stroke-width="2"/>
      <path d="M18 30 L21 15 L29 22 L32 10 L35 22 L43 15 L46 30 Z" fill="#FFD34E" stroke="#2B211B" stroke-width="2.4" stroke-linejoin="round"/>
      <circle cx="32" cy="24" r="2.6" fill="#D9553B"/>
    </svg>`,
    junk: `<svg viewBox="0 0 64 44" aria-hidden="true">
      <circle cx="32" cy="22" r="18" fill="#E5E7EB" stroke="#4B5563" stroke-width="2"/>
      <path d="M22 14 L42 30 M42 14 L22 30" stroke="#6B7280" stroke-width="3.5" stroke-linecap="round"/>
    </svg>`
  };

  function cardQuestText(def) {
    if (!def.quest) return "";
    const cur = Math.min(def.quest.target, run?.stats[def.quest.stat] || 0);
    return `<span class="card-quest">任務 ${escapeHtml(def.quest.label)} ${cur}/${def.quest.target}</span>`;
  }

  function renderCardInner(def, opts = {}) {
    const { isMini = false, hotkey = null, showInfo = false, inst = null, extraTag = "" } = opts;
    const isUp = Boolean(inst?.upgraded);
    const artKey = def.junk ? "junk" : ((def.evolved || def.epic) ? "evolved" : (CARD_ART[def.type] ? def.type : "skill"));
    const displayName = isUp ? `${def.name}+` : def.name;
    const badge = def.badge ? `<span class="card-badge">${escapeHtml(def.badge)}${isUp ? " (+)" : ""}</span>` : "";
    const infoBtn = showInfo
      ? `<span class="card-info-btn" data-info="${escapeHtml(def.id)}" role="button" tabindex="0" aria-label="查看${escapeHtml(displayName)}原理">?</span>`
      : "";
    const hk = hotkey !== null ? `<span class="hotkey-tag">${hotkey}</span>` : "";
    const roleTag = extraTag
      ? extraTag
      : `<span class="card-role-tag">${escapeHtml(roleShortName(def.role))}</span>`;
    return `
      <span class="card-cost" aria-label="消耗 ${def.cost} 能量">${def.cost}</span>
      <div class="card-top">
        <span class="card-pillar-pill">${escapeHtml(def.pillar)} · ${escapeHtml(ML.PERMA_LABELS[def.pillar].name)}</span>
        ${infoBtn}
      </div>
      <div class="card-art">${CARD_ART[artKey]}</div>
      <div class="card-body">
        <div class="card-name">${escapeHtml(displayName)}</div>
        ${badge}
        <div class="card-desc">${escapeHtml(def.desc)}${isUp ? "（強化：數值 +3／抽牌 +1）" : ""}</div>
      </div>
      <div class="card-foot">
        ${!isMini ? (cardQuestText(def) || roleTag) : roleTag}
        ${hk}
      </div>
    `;
  }

  function openCardInfo(cardId) {
    const def = ML.CARDS[cardId];
    if (!def) return;
    const kindInfo = ML.CARD_KIND?.[def.type] || { label: "卡牌", icon: "◆" };
    document.getElementById("cardInfoMeta").textContent = `${kindInfo.icon} ${kindInfo.label} │ ${def.pillar} ${ML.PERMA_LABELS[def.pillar].name}`;
    document.getElementById("cardInfoTitle").textContent = `${def.name}（${def.cost} 費）`;
    const questHtml = def.quest
      ? `<div class="info-row"><strong>進化條件</strong><span>${escapeHtml(def.quest.label)}：${Math.min(def.quest.target, run?.stats[def.quest.stat] || 0)}/${def.quest.target}</span></div>`
      : "";
    document.getElementById("cardInfoBody").innerHTML = `
      <div class="info-row"><strong>效果</strong><span>${escapeHtml(def.desc)}</span></div>
      ${questHtml}
      <div class="ef-notice" style="margin-top:8px;">
        <strong>心理學原理</strong>
        <p>${escapeHtml(def.tip)}</p>
      </div>
    `;
    document.getElementById("cardInfoModal").classList.remove("hidden");
  }

  // ---------------------------------------------------------------------------
  // Screen renderers
  // ---------------------------------------------------------------------------
  function renderMap(root) {
    const isCoop = Boolean(Coop?.isActive());
    const isHost = !isCoop || Coop.isHost();
    const curDiff = isCoop ? (Coop.getRoom()?.difficulty || selectedDiff) : (run.difficulty || selectedDiff);
    const canPickDiff = isHost;
    root.innerHTML = `
      <div class="ef-plate">
        ${renderCoopBar()}
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">第 ${run.floor + 1} 層 / 共 5 層</span>
            <h2>${isHost ? "選擇關卡" : "等待房主開始戰鬥"}</h2>
          </div>
          <span class="ef-tag ef-tag-active">種子 ${escapeHtml(run.seed)}</span>
        </div>
        ${renderDifficultyPicker(curDiff, !canPickDiff)}
        ${(run.pendingDebuffs && (run.pendingDebuffs.ruminate > 0 || run.pendingDebuffs.distract > 0 || run.pendingDebuffs.critic > 0))
          ? `<div class="pending-debuff-banner">下戰攜帶事件負面：${Object.entries(run.pendingDebuffs).filter(([, v]) => v > 0).map(([k, v]) => `${ML.DEBUFF_INFO[k]?.name || k} ${v}`).join("、")}</div>`
          : ""}
        <div class="map-floors">
          ${run.floors.map((nodes, fi) => {
            const cls = ["map-row"];
            if (fi === run.floor) cls.push("current-floor");
            if (fi < run.floor) cls.push("past-floor");
            return `
              <div class="${cls.join(" ")}">
                <span class="map-floor-k">第${fi + 1}層</span>
                <div class="map-nodes">
                  ${nodes.map(n => {
                    const visited = run.visited.includes(n.id);
                    const avail = fi === run.floor && isHost;
                    const eDef = (n.type === "combat" || n.type === "boss") ? ML.ENEMIES[n.enemyId] : null;
                    const sub = eDef
                      ? `${eDef.name}（HP ${eDef.maxHp}）`
                      : n.type === "event"
                        ? (ML.EVENTS.find(e => e.id === n.eventId)?.title || n.label)
                        : "回 HP 或精簡牌組";
                    const tag = n.type === "boss" ? "首領戰" : n.type === "combat" ? "戰鬥" : n.type === "event" ? "事件抉擇" : "休息";
                    return `
                      <button type="button" class="map-node ${avail ? "available" : ""} ${visited ? "visited" : ""}" data-node="${n.id}" ${avail ? "" : "disabled"}>
                        <span class="node-type">${tag}${visited ? "（已過）" : ""}</span>
                        <span class="node-name">${escapeHtml(sub)}</span>
                      </button>
                    `;
                  }).join("")}
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;
    root.querySelectorAll("[data-diff]").forEach(btn => {
      btn.addEventListener("click", () => {
        selectedDiff = btn.dataset.diff;
        run.difficulty = selectedDiff;
        if (Coop?.isActive() && Coop.isHost()) Coop.hostSetDifficulty(selectedDiff);
        saveRun();
        renderAll();
      });
    });
    root.querySelectorAll("[data-node]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (Coop?.isActive() && !Coop.isHost()) {
          toast("僅房主可決定開始戰鬥");
          return;
        }
        sfx("click");
        if (Coop?.isActive() && Coop.isHost()) {
          const node = (run.floors[run.floor] || []).find(n => n.id === btn.dataset.node);
          if (node && (node.type === "combat" || node.type === "boss")) {
            run.visited.push(node.id);
            Coop.hostStartCombat(run.floor, ML.ENEMIES[node.enemyId], Coop.getRoom()?.difficulty || selectedDiff);
            return;
          }
        }
        Engine.enterNode(run, btn.dataset.node);
        saveRun();
        renderAll();
      });
    });
    bindCoopBarButtons();
  }

  function bindCoopBarButtons() {
    document.getElementById("coopEnterCombatBtn")?.addEventListener("click", () => {
      const room = Coop?.getRoom();
      if (room?.status === "combat" && room.combat) {
        enterCoopCombat(room);
      }
    });
    document.getElementById("coopUnreadyBtn")?.addEventListener("click", () => {
      if (!Coop?.isActive()) return;
      coopReady = false;
      Coop.syncPlayer({
        hp: run.hp,
        maxHp: run.maxHp,
        block: run.combat?.block || 0,
        combo: run.combat?.combo || 0,
        ready: false
      });
      renderAll();
    });
    document.getElementById("coopForceBtn")?.addEventListener("click", () => {
      if (Coop?.isActive() && Coop.isHost() && run.combat) {
        const room = Coop.getRoom();
        const eDef = ML.ENEMIES[room?.combat?.enemyId];
        const nextBlk = Engine.getEnemyStartBlock(eDef, room?.combat?.enemyHp || 1, room?.combat?.enemyMaxHp || 1);
        Coop.hostAdvanceRound((room?.combat?.intentIdx || 0) + 1, (room?.turn || 1) + 1, nextBlk);
      }
    });
    document.getElementById("coopHealBtn")?.addEventListener("click", () => {
      if (!Coop?.isActive() || !run?.combat || run.screen !== "combat" || coopReady) return;
      if (run.combat.energy < 1) {
        toast("能量不足（需要 1 能量才能幫隊友回血）");
        sfx("hit");
        return;
      }
      const target = Coop.getLowestHpTeammate();
      if (!target) {
        toast("目前沒有在線隊友可支援");
        return;
      }
      run.combat.energy -= 1;
      const myName = Coop.getSavedNick() || Coop.defaultNick();
      Coop.sendSupport("heal", 5, target.id);
      Coop.sendSupport("shield", 3, target.id);
      Coop.pushLog(`${myName} 花 1 能量幫 ${target.name} 回血 +5 HP 與護盾 +3`);
      sfx("win");
      const autoNow = shouldAutoReadyNow();
      if (autoNow) {
        coopReady = true;
        pendingReadySync = true;
        toast(`已補 ${target.name}，自動準備`);
      } else {
        toast(`已補 ${target.name} +5 HP、盾 +3`, "win");
      }
      saveRun();
      Coop.syncPlayer({
        hp: run.hp,
        maxHp: run.maxHp,
        block: run.combat.block,
        combo: run.combat.combo,
        ready: coopReady
      }).finally(() => { pendingReadySync = false; });
      renderAll();
    });
    document.querySelectorAll("[data-kick]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const pid = btn.dataset.kick;
        if (!pid) return;
        await Coop.kickPlayer(pid);
        sfx("click");
        renderAll();
      });
    });
  }

  function enterCoopCombat(room) {
    if (!room?.combat) return;
    const roomSeed = room.seed || Engine.randomSeedString();
    const floorIdx = room.floor || 0;
    if (!run || floorIdx === 0 || run.seed !== roomSeed) {
      const keepDeck = floorIdx > 0 && run?.deck;
      const keepHp = floorIdx > 0 && run?.hp;
      run = Engine.createRun(roomSeed, selectedStarter);
      if (keepDeck) {
        run.deck = keepDeck;
        run.hp = keepHp;
      }
    }
    run.floor = floorIdx;
    run.difficulty = room.difficulty || selectedDiff;
    coopReady = false;
    pendingReadySync = false;
    lastHandledEventFloor = -1;
    rewardPickedIdx = [];
    rewardPendingSwap = null;
    const eDef = ML.ENEMIES[room.combat.enemyId];
    const startBlk = typeof room.combat.enemyBlock === "number"
      ? room.combat.enemyBlock
      : Engine.getEnemyStartBlock(eDef, room.combat.enemyHp, room.combat.enemyMaxHp);
    Engine.startCombat(run, room.combat.enemyId, {
      enemyHp: room.combat.enemyHp,
      enemyMaxHp: room.combat.enemyMaxHp,
      enemyBlock: startBlk,
      enemyStr: room.combat.enemyStr || 0,
      intentIdx: room.combat.intentIdx || 0,
      difficulty: run.difficulty
    });
    document.getElementById("coopModal")?.classList.add("hidden");
    document.getElementById("welcomeModal")?.classList.add("hidden");
    toast(`協力戰鬥開始：「${room.combat.enemyName}」`, "win");
    saveRun();
    Coop.syncPlayer({
      role: run.role,
      hp: run.hp,
      maxHp: run.maxHp,
      block: run.combat?.block || 0,
      combo: run.combat?.combo || 0,
      ready: false
    });
    renderAll();
  }

  function renderCoopBar() {
    if (!Coop || !Coop.isActive()) return "";
    const room = Coop.getRoom();
    const code = Coop.getActiveCode();
    const mates = Coop.getTeammates();
    const myReady = coopReady;
    const isHost = Coop.isHost();
    const hasOnlineMate = mates.length > 0;
    const canQuickHeal = run.screen === "combat" && hasOnlineMate && !myReady && (run.combat?.energy || 0) >= 1;
    const chips = mates.map(m => {
      const lowCls = (m.hp / (m.maxHp || 40)) < 0.5 ? "low-hp" : "";
      const readyBadge = m.ready ? "就緒" : "出牌中";
      return `<span class="coop-mate ${lowCls}">
        <span class="coop-dot on"></span>
        ${m.role ? `<span class="role-badge-mini">${escapeHtml(roleShortName(m.role))}</span>` : ""}
        <strong>${escapeHtml(m.name)}</strong>
        <span class="ef-num">HP ${m.hp}/${m.maxHp}</span>
        <span>盾 ${m.block || 0}</span>
        <span class="coop-state ${m.ready ? "ready" : ""}">${readyBadge}</span>
        ${isHost ? `<button type="button" class="coop-mate-kick" data-kick="${escapeHtml(m.id)}" title="移除異常玩家">×</button>` : ""}
      </span>`;
    }).join("");
    const needEnterBtn = room?.status === "combat" && run?.screen !== "combat";
    return `
      <div class="coop-strip">
        <div class="coop-head-row">
          <span class="coop-room-tag">房號 <strong>${escapeHtml(code)}</strong>${isHost ? "（房主）" : ""}</span>
          <span class="coop-state ${myReady ? "ready" : ""}">${myReady ? "已就緒" : "出牌中"}</span>
          ${needEnterBtn ? `<button id="coopEnterCombatBtn" class="coop-mini-btn" type="button">進入戰鬥</button>` : ""}
          ${run.screen === "combat" && hasOnlineMate ? `<button id="coopHealBtn" class="coop-mini-btn heal-btn" type="button" ${canQuickHeal ? "" : "disabled"} title="花 1 能量幫低血隊友 +5 HP、盾 +3">補隊友（1 費）</button>` : ""}
          ${myReady && run.screen === "combat" ? `<button id="coopUnreadyBtn" class="coop-mini-btn" type="button">取消準備</button>` : ""}
          ${isHost && run.screen === "combat" ? `<button id="coopForceBtn" class="coop-mini-btn" type="button" title="強制結算本回合">強制結算</button>` : ""}
        </div>
        <div class="coop-mates">${chips || `<span class="muted-text">等待隊友加入 ${escapeHtml(code)}…</span>`}</div>
        ${coopLastLog ? `<div class="coop-log-line">${escapeHtml(coopLastLog)}</div>` : ""}
      </div>
    `;
  }

  function renderCoopModal() {
    const body = document.getElementById("coopBody");
    if (!body || !Coop) return;
    const configured = Coop.isConfigured();
    const active = Coop.isActive();

    if (active) {
      const code = Coop.getActiveCode();
      const room = Coop.getRoom();
      const myId = Coop.getPlayerId();
      const isActiveFn = (p) => (typeof Coop.isPlayerActive === "function" ? Coop.isPlayerActive(p) : p?.online !== false);
      const allPlayers = Object.entries(room?.players || {}).map(([pid, p]) => ({ id: pid, ...p, _active: isActiveFn(p) }));
      const activeCount = allPlayers.filter(p => p._active).length;
      const shareUrl = Coop.getShareUrl(code);
      const isHost = Coop.isHost();
      const isCombatLive = room?.status === "combat" && room?.combat;
      const curDiff = room?.difficulty || selectedDiff;
      const hostHint = isHost
        ? (isCombatLive
          ? `<div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button id="coopStartRunBtn" class="ef-btn" type="button">重開本戰</button>
              <button id="coopResumeBattleBtn" class="ef-btn ef-btn-primary" type="button">回到戰鬥 →</button>
            </div>`
          : `<button id="coopStartRunBtn" class="ef-btn ef-btn-primary ef-btn-lg" type="button">開始（${activeCount} 人）→</button>`)
        : (isCombatLive
          ? `<button id="coopResumeBattleBtn" class="ef-btn ef-btn-primary" type="button">加入戰鬥 →</button>`
          : `<p class="muted-text">等待房主開始…</p>`);
      body.innerHTML = `
        <div class="coop-room-card">
          <div>
            <span class="ef-eyebrow">房號（2–4 人）</span>
            <div class="coop-code-big ef-num">${escapeHtml(code)}</div>
          </div>
          <button id="coopCopyLinkBtn" class="ef-btn" type="button">複製連結</button>
        </div>
        <div class="coop-share-url"><code>${escapeHtml(shareUrl)}</code></div>
        ${renderDifficultyPicker(curDiff, !isHost)}
        <div id="coopStarterPicker" class="starter-wrap"></div>
        <div class="coop-player-list">
          ${allPlayers.map(p => `
            <div class="coop-player-row">
              <span class="coop-dot ${p._active ? "on" : ""}"></span>
              ${p.role ? `<span class="role-badge-mini">${escapeHtml(roleShortName(p.role))}</span>` : ""}
              <strong>${escapeHtml(p.name)}</strong>
              <span class="ef-tag">${p.id === room?.hostId ? "房主" : "隊員"}</span>
              <span class="muted-text" style="margin-left:auto;">${p._active ? "在線" : "逾時／離線"}</span>
              ${isHost && p.id !== myId ? `<button type="button" class="coop-kick-btn" data-modal-kick="${escapeHtml(p.id)}">移除</button>` : ""}
            </div>
          `).join("")}
        </div>
        <div class="modal-footer" style="justify-content:space-between;">
          <button id="coopLeaveBtn" class="ef-btn" type="button">離開房間</button>
          ${hostHint}
        </div>
      `;
      body.querySelectorAll("[data-modal-kick]").forEach(btn => {
        btn.addEventListener("click", async () => {
          await Coop.kickPlayer(btn.dataset.modalKick);
          sfx("click");
          renderCoopModal();
        });
      });
      document.getElementById("coopCopyLinkBtn")?.addEventListener("click", () => {
        try {
          navigator.clipboard.writeText(shareUrl);
          toast("已複製房間邀請連結！");
        } catch {
          toast(`請手動複製：${shareUrl}`);
        }
      });
      document.getElementById("coopLeaveBtn")?.addEventListener("click", async () => {
        await Coop.leaveRoom();
        coopReady = false;
        coopLastLog = "";
        updateCoopBtn();
        renderCoopModal();
        renderAll();
      });
      body.querySelectorAll("[data-diff]").forEach(btn => {
        btn.addEventListener("click", () => {
          selectedDiff = btn.dataset.diff;
          if (Coop.isHost()) Coop.hostSetDifficulty(selectedDiff);
          renderCoopModal();
        });
      });
      const csp = document.getElementById("coopStarterPicker");
      if (csp) {
        csp.innerHTML = renderStarterPickerHtml(selectedStarter, Coop.getTakenRoles(room));
        bindStarterPicker(csp, () => renderCoopModal(), true);
      }
      document.getElementById("coopResumeBattleBtn")?.addEventListener("click", () => {
        if (room?.status === "combat" && room.combat) {
          enterCoopCombat(room);
        }
      });
      document.getElementById("coopStartRunBtn")?.addEventListener("click", async () => {
        const seed = room?.seed || Engine.randomSeedString();
        const tmp = Engine.createRun(seed);
        const f0 = tmp.floors[0][0];
        const eDef = ML.ENEMIES[f0.enemyId];
        await Coop.hostStartCombat(0, eDef, room?.difficulty || selectedDiff);
        document.getElementById("coopModal").classList.add("hidden");
        document.getElementById("welcomeModal").classList.add("hidden");
      });
      return;
    }

    const nick = Coop.getSavedNick() || Coop.defaultNick();
    const joinVal = prefillRoomCode || Coop.getSavedRoom() || "";
    body.innerHTML = `
      <p class="muted-text">2～4 人共用敵血同時出牌，可互送護盾與回血。</p>
      ${configured ? `
        <div class="form-row">
          <label for="coopNickInput">暱稱</label>
          <input id="coopNickInput" type="text" maxlength="16" value="${escapeHtml(nick)}" placeholder="你的名字" />
        </div>
        <div class="coop-actions-grid">
          <div class="coop-box">
            <strong>開房</strong>
            <button id="coopCreateBtn" class="ef-btn ef-btn-primary" type="button">建立房間</button>
          </div>
          <div class="coop-box">
            <strong>加入</strong>
            <input id="coopCodeInput" type="text" maxlength="4" value="${escapeHtml(joinVal)}" placeholder="房號" style="text-transform:uppercase;" />
            <button id="coopJoinBtn" class="ef-btn" type="button">加入房間</button>
          </div>
        </div>
        <details class="coop-details">
          <summary>進階：更換或清除本機 Firebase 設定</summary>
          <div class="form-row">
            <textarea id="coopCfgInput" rows="4" placeholder='貼上 firebaseConfig JSON（僅儲存在本機瀏覽器）'></textarea>
          </div>
          <div style="display:flex;gap:8px;">
            <button id="coopSaveCfgBtn" class="ef-btn" type="button">儲存設定</button>
            <button id="coopClearCfgBtn" class="ef-btn" type="button">清除本機設定</button>
          </div>
        </details>
      ` : `
        <div class="ef-notice">
          <strong>尚未填入 Firebase 連線設定</strong>
          <p>單機版可繼續完整遊玩！若要啟用 2～4 人即時協力，請依 <code>FIREBASE_SETUP.md</code> 申請免費 Spark 專案，並貼上 <code>firebaseConfig</code>（可暫存在本機測試，或填入 <code>js/coop-config.js</code> 公開使用）。</p>
        </div>
        <div class="form-row">
          <label for="coopCfgInput">貼上 Firebase 設定 JSON（僅儲存在本機瀏覽器）</label>
          <textarea id="coopCfgInput" rows="5" placeholder='{ "apiKey": "...", "databaseURL": "...", "projectId": "..." }'></textarea>
        </div>
        <div class="modal-footer">
          <button id="coopSaveCfgBtn" class="ef-btn ef-btn-primary" type="button">儲存並啟用多人</button>
        </div>
      `}
    `;

    document.getElementById("coopSaveCfgBtn")?.addEventListener("click", () => {
      const res = Coop.saveLocalConfig(document.getElementById("coopCfgInput").value);
      if (!res.ok) {
        toast(res.reason);
        return;
      }
      toast("已儲存 Firebase 設定！重新點擊開房即可連線。");
      renderCoopModal();
    });
    document.getElementById("coopClearCfgBtn")?.addEventListener("click", () => {
      Coop.clearLocalConfig();
      toast("已清除本機 Firebase 設定");
      renderCoopModal();
    });
    document.getElementById("coopCreateBtn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (btn.disabled) return;
      btn.disabled = true;
      const oldLabel = btn.textContent;
      btn.textContent = "建立中…";
      const n = document.getElementById("coopNickInput").value;
      try {
        toast("正在建立房間…");
        const res = await Coop.createRoom(n, Engine.randomSeedString(), selectedStarter);
        if (res.ok) {
          sfx("win");
          toast(`已建立房間 ${res.code}`);
          updateCoopBtn();
          renderCoopModal();
        }
      } catch (err) {
        console.error("createRoom failed:", err);
        btn.disabled = false;
        btn.textContent = oldLabel;
        toast(`建立失敗：${err?.message || err}`);
      }
    });
    document.getElementById("coopJoinBtn")?.addEventListener("click", async () => {
      const n = document.getElementById("coopNickInput").value;
      const code = document.getElementById("coopCodeInput").value;
      try {
        const roleHp = ML.STARTER_DECKS?.[selectedStarter]?.maxHp || 40;
        const res = await Coop.joinRoom(code, n, run?.hp || roleHp, run?.maxHp || roleHp, selectedStarter);
        if (!res.ok) {
          toast(res.reason);
          return;
        }
        if (res.role && res.role !== selectedStarter) {
          selectedStarter = res.role;
          prefs.starterId = res.role;
          savePrefs();
          toast(`原職業已有人選，自動切換為「${ML.STARTER_DECKS?.[res.role]?.name || res.role}」`);
        } else {
          toast(`已加入房間 ${res.code}！`);
        }
        sfx("win");
        updateCoopBtn();
        renderCoopModal();
      } catch (e) {
        toast(`加入失敗：${e?.message || e}`);
      }
    });
  }

  function updateCoopBtn() {
    const lbl = document.getElementById("coopLabel");
    if (!lbl || !Coop) return;
    if (Coop.isActive()) {
      lbl.textContent = Coop.getActiveCode();
    } else {
      lbl.textContent = "多人";
    }
  }

  function wireCoop() {
    if (!Coop) return;
    Coop.setHandlers({
      onRoom: (room) => {
        updateCoopBtn();
        if (!room) return;
        const coopModal = document.getElementById("coopModal");
        if (coopModal && !coopModal.classList.contains("hidden")) {
          renderCoopModal();
        }
        const myId = Coop.getPlayerId();
        const myRemote = room.players?.[myId];
        // Never overwrite a local ready state while our own sync write is still in flight
        if (!pendingReadySync && run?.screen === "combat" && myRemote && typeof myRemote.ready === "boolean") {
          coopReady = myRemote.ready;
        }
        // Transition EVERY player (Host & ALL Guests!) into post-combat Prep (抽牌/強化/休息) -> Event when enemy dies OR room enters "prep"/"event"
        const enterBetweenFloorPrep = () => {
          if (autoReadyTimer) { clearTimeout(autoReadyTimer); autoReadyTimer = null; }
          coopReady = false;
          pendingReadySync = false;
          lastHandledEventFloor = room.floor;
          rewardPickedIdx = [];
          rewardPendingSwap = null;
          run.difficulty = room.difficulty || selectedDiff;
          const unfilled = Coop.getUnfilledRoles(room);
          const isBoss = run.combat && ML.ENEMIES[run.combat.enemyId]?.isBoss;
          if (run.combat) {
            Engine.finishCombatVictory(run, { withPostEvent: !isBoss, unfilledRoles: unfilled });
          } else {
            run.floor = room.floor;
            run.pendingPostEvent = true;
            run.rewardChoices = Engine.generateRewardChoices(run, unfilled);
            run.screen = "prep";
          }
          if (Coop.isHost() && room.status !== (isBoss ? "victory" : "prep")) {
            Coop.hostSetStatus(isBoss ? "victory" : "prep", run.floor);
          }
          sfx("win");
          toast(isBoss ? "隊伍突破死線風暴！恭喜通關！" : "突破成功！戰後整備 3 選 1（抽牌 / 強化 / 休息）", "win");
          saveRun();
          renderAll();
        };

        // Case A: Live enemy HP hits 0 while still in combat (also flash teammate damage!)
        if (run && run.screen === "combat" && run.combat && room.combat && room.combat.enemyId === run.combat.enemyId) {
          const prevHpLocal = lastSeenEnemyHp ?? run.combat.enemyHp;
          if (room.combat.enemyHp < prevHpLocal && fx.enemyDmg === 0) {
            fx.mateDmg = prevHpLocal - room.combat.enemyHp;
            fx.prevEnemyPct = Math.round((prevHpLocal / (room.combat.enemyMaxHp || 1)) * 100);
          }
          lastSeenEnemyHp = room.combat.enemyHp;
          run.combat.enemyHp = room.combat.enemyHp;
          run.combat.enemyMaxHp = room.combat.enemyMaxHp;
          if (typeof room.combat.enemyBlock === "number") {
            run.combat.enemyBlock = room.combat.enemyBlock;
          }
          run.combat.enemyStr = room.combat.enemyStr || 0;
          if (room.combat.enemyHp <= 0) {
            enterBetweenFloorPrep();
            return;
          }
          renderAll();
        }
        // Case B: Room already switched to "prep" or "event" (guarantees ALL Guests see prep + event too!)
        if (run && (room.status === "prep" || room.status === "event") && room.floor !== lastHandledEventFloor &&
            !["prep", "reward", "upgrade", "post_event", "coop_wait", "victory"].includes(run.screen)) {
          enterBetweenFloorPrep();
          return;
        }
        // Auto-advance round when host sees all ACTIVE (non-stale!) players ready in combat
        if (Coop.isHost() && run && run.screen === "combat" && run.combat && room.status === "combat") {
          const activePlayers = Coop.getActivePlayers(room);
          if (activePlayers.length > 0 && activePlayers.every(p => p.ready)) {
            const eDef = ML.ENEMIES[room.combat.enemyId];
            const nextBlk = Engine.getEnemyStartBlock(eDef, room.combat.enemyHp, room.combat.enemyMaxHp);
            Coop.hostAdvanceRound((room.combat.intentIdx || 0) + 1, (room.turn || 1) + 1, nextBlk);
          }
        }
        // Auto-start next floor combat when host sees all ACTIVE players finished post-combat prep & event
        if (Coop.isHost() && (room.status === "prep" || room.status === "event")) {
          const activePlayers = Coop.getActivePlayers(room);
          if (activePlayers.length > 0 && activePlayers.every(p => p.ready) && (room.floor || 0) < 5) {
            const tmpRun = run || Engine.createRun(room.seed || Engine.randomSeedString(), selectedStarter);
            const floorNodes = tmpRun.floors[room.floor] || [];
            const combatNode = floorNodes.find(n => n.type === "combat" || n.type === "boss") || tmpRun.floors[4][0];
            if (combatNode) {
              Coop.hostStartCombat(room.floor, ML.ENEMIES[combatNode.enemyId], room.difficulty || selectedDiff);
            }
          }
        }
      },
      onCombatStart: (room) => {
        enterCoopCombat(room);
      },
      onRoundAdvance: (room) => {
        if (!run || run.screen !== "combat" || !run.combat) return;
        coopReady = false;
        const prevPlayerPct = Math.round((run.hp / (run.maxHp || 1)) * 100);
        const beforeEnemy = run.combat.enemyHp;
        const prevIntent = Engine.getEnemyIntent(run.combat);
        const res = Engine.endTurn(run);
        if (run.combat && beforeEnemy > run.combat.enemyHp) {
          Coop.dealEnemyDamage(beforeEnemy - run.combat.enemyHp);
        }
        if (room.combat && run.combat) {
          run.combat.enemyHp = room.combat.enemyHp;
          lastSeenEnemyHp = room.combat.enemyHp;
          if (typeof room.combat.enemyBlock === "number") {
            run.combat.enemyBlock = room.combat.enemyBlock;
          }
          run.combat.intentIdx = room.combat.intentIdx || run.combat.intentIdx;
        }
        fx = emptyFx();
        fx.enemyLunge = true;
        fx.playerDmg = res.hpLost || 0;
        fx.blockedAll = Boolean(prevIntent.totalDmg > 0 && (res.hpLost || 0) === 0);
        fx.prevPlayerPct = prevPlayerPct;
        if (res.defeated) {
          if (Coop?.isActive()) {
            run.screen = "combat";
            coopReady = true;
            toast("已倒下，等隊友回血救起", "hit");
            sfx("lose");
          } else {
            sfx("lose");
            toast("HP 歸零", "hit");
          }
        } else if (res.hpLost > 0) {
          sfx("hit");
        } else if (fx.blockedAll) {
          sfx("blocked");
        } else {
          sfx("click");
        }
        saveRun();
        Coop.syncPlayer({ hp: run.hp, maxHp: run.maxHp, block: run.combat?.block || 0, combo: run.combat?.combo || 0, ready: false });
        renderAll();
      },
      onSupport: (sup) => {
        if (!run || !run.combat) return;
        const wasDown = run.hp <= 0;
        const note = Engine.applySupportBuff(run, sup.kind, sup.amount);
        if (note) {
          if (wasDown && run.hp > 0) coopReady = false;
          fx = emptyFx();
          fx.mateSupport = `${sup.fromName} ${note}`;
          if (sup.kind === "heal") fx.healGain = sup.amount || 4;
          else if (sup.kind === "cleanse") fx.cleansed = sup.amount || 1;
          else if (sup.kind === "shield" || sup.kind === "team_shield" || sup.kind === "acr") fx.shieldGain = sup.amount || 4;
          coopLastLog = `${sup.fromName} 支援：${note}`;
          toast(coopLastLog, "evo");
          sfx(sup.kind === "heal" ? "heal" : sup.kind === "cleanse" ? "cleanse" : "shield");
          saveRun();
          Coop.syncPlayer({ hp: run.hp, maxHp: run.maxHp, block: run.combat?.block || 0, combo: run.combat?.combo || 0, ready: coopReady });
          renderAll();
        }
      },
      onLog: (txt) => {
        coopLastLog = txt;
      },
      onError: (msg) => {
        toast(msg);
      }
    });

    // Detect invite URL ?room=XXXX -> AUTO-JOIN immediately!
    try {
      const params = new URLSearchParams(window.location.search);
      const rCode = params.get("room");
      if (rCode && /^[A-Za-z0-9]{4}$/.test(rCode)) {
        prefillRoomCode = rCode.toUpperCase();
        document.getElementById("welcomeModal")?.classList.add("hidden");
        document.getElementById("coopModal")?.classList.remove("hidden");
        if (Coop.isConfigured()) {
          const body = document.getElementById("coopBody");
          if (body) body.innerHTML = `<p class="muted-text" style="padding:18px 0;text-align:center;">正在自動加入房間 <strong>${escapeHtml(prefillRoomCode)}</strong>…</p>`;
          Coop.joinRoom(prefillRoomCode, Coop.getSavedNick() || Coop.defaultNick(), run?.hp || (ML.STARTER_DECKS?.[selectedStarter]?.maxHp || 40), run?.maxHp || (ML.STARTER_DECKS?.[selectedStarter]?.maxHp || 40), selectedStarter)
            .then((res) => {
              if (!res.ok) {
                toast(res.reason);
                renderCoopModal();
                return;
              }
              if (res.role && res.role !== selectedStarter) {
                selectedStarter = res.role;
                prefs.starterId = res.role;
                savePrefs();
                toast(`原職業已有人選，自動切換為「${ML.STARTER_DECKS?.[res.role]?.name || res.role}」`);
              } else {
                toast(`已直接加入房間 ${res.code}！`, "win");
              }
              sfx("win");
              updateCoopBtn();
              if (res.room?.status === "combat" && res.room?.combat) {
                enterCoopCombat(res.room);
              } else {
                renderCoopModal();
              }
            })
            .catch((e) => {
              toast(`自動加入失敗：${e?.message || e}`);
              renderCoopModal();
            });
        } else {
          renderCoopModal();
        }
      }
    } catch {}
  }

  function renderCombat(root) {
    const c = run.combat;
    const eDef = ML.ENEMIES[c.enemyId];
    const preview = Engine.previewIncoming(c);
    const intent = preview.intent;
    const enemyHpPct = Math.round((c.enemyHp / c.enemyMaxHp) * 100);
    const playerHpPct = Math.round((run.hp / run.maxHp) * 100);
    const maxEnergy = c.maxEnergy + c.powers.focus;
    const totalPips = Math.max(maxEnergy, c.energy);
    const energyPips = Array.from({ length: totalPips }, (_, i) =>
      `<span class="e-pip ${i < c.energy ? "on" : ""}" aria-hidden="true"></span>`
    ).join("");

    const isDowned = Coop?.isActive() && run.hp <= 0;
    const hasPlayable = !isDowned && c.hand.some(inst => c.energy >= (ML.CARDS[inst.id]?.cost ?? 99));

    let outcomeHtml = "";
    if (preview.allyKills) {
      outcomeHtml = `<span class="intent-outcome safe">夥伴這回合收尾</span>`;
    } else if (intent.type === "buff") {
      outcomeHtml = `<span class="intent-outcome warn">下回合起攻擊 +${intent.amount}</span>`;
    } else if (preview.netDmg > 0) {
      outcomeHtml = `<span class="intent-outcome danger">預計扣 ${preview.netDmg} HP</span>`;
    } else {
      outcomeHtml = `<span class="intent-outcome safe">護盾全擋${preview.allyBlock ? "（含夥伴）" : ""}</span>`;
    }

    const debuffChips = Object.entries(c.debuffs)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => {
        const di = ML.DEBUFF_INFO[k];
        return `<button type="button" class="stat-chip dash chip-btn" data-debuff="${k}" title="${escapeHtml(di.desc)}">${di.icon} ${escapeHtml(di.name)} ${v}（${escapeHtml(di.short)}）</button>`;
      })
      .join("");

    const powerChips = [
      c.powers.blueprint > 0 ? `<span class="stat-chip kind-chip-power">藍圖 ×${c.powers.blueprint}</span>` : "",
      c.powers.clarity > 0 ? `<span class="stat-chip kind-chip-power">頓悟 ×${c.powers.clarity}</span>` : "",
      c.powers.anchor > 0 ? `<span class="stat-chip kind-chip-power">定錨 ×${c.powers.anchor}</span>` : "",
      c.powers.long > 0 ? `<span class="stat-chip kind-chip-power">長期 ×${c.powers.long}</span>` : "",
      c.powers.focus > 0 ? `<span class="stat-chip kind-chip-power">取捨 ×${c.powers.focus}</span>` : ""
    ].join("");
    const handLimit = Engine.getHandLimit();
    const handFull = c.hand.length >= handLimit;

    const curFx = fx;
    fx = emptyFx();
    lastSeenEnemyHp = c.enemyHp;

    const enemyCls = [
      "enemy-panel",
      curFx.heavy ? "heavy-shake hit-heavy" : (curFx.enemyDmg > 0 || curFx.mateDmg > 0 ? "hit-shake hit-flash" : ""),
      curFx.enemyLunge ? "enemy-lunge" : "",
      curFx.rageTriggered ? "rage-flash" : ""
    ].filter(Boolean).join(" ");

    const playerCls = [
      "player-hud",
      curFx.playerDmg > 0 ? "hurt-flash" : (curFx.healGain > 0 ? "heal-glow" : (curFx.cleansed > 0 ? "cleanse-glow" : (curFx.shieldGain > 0 ? "shield-glow" : "")))
    ].filter(Boolean).join(" ");

    const enemyVfx = (curFx.enemyDmg > 0 || curFx.enemyBlockDmg > 0)
      ? `<div class="vfx-overlay" aria-hidden="true">${
          curFx.enemyBlockDmg > 0 && curFx.enemyDmg === 0
            ? `<div class="vfx-ring break"></div>`
            : `<svg class="vfx-slash" viewBox="0 0 120 120" fill="none"><path d="M18 102 L102 18" stroke="${curFx.pierce ? "#fbbf24" : "#ffffff"}" stroke-width="${curFx.heavy ? 12 : 8}" stroke-linecap="round"/><path d="M32 104 L108 32" stroke="${curFx.pierce ? "#f59e0b" : "#ef4444"}" stroke-width="5" stroke-linecap="round"/></svg>`
        }</div>`
      : "";

    const playerVfx = (curFx.healGain > 0 || curFx.cleansed > 0 || curFx.blockedAll)
      ? `<div class="vfx-overlay" aria-hidden="true"><div class="vfx-ring ${curFx.healGain > 0 ? "heal" : (curFx.cleansed > 0 ? "cleanse" : "")}"></div></div>`
      : "";

    const enemyPops = [
      curFx.rageTriggered ? `<span class="float-pop rage">狂暴階段</span>` : "",
      curFx.enemyBlockDmg > 0 ? `<span class="float-pop blkbrk">破盾 −${curFx.enemyBlockDmg}</span>` : "",
      curFx.enemyDmg > 0 ? `<span class="float-pop ${curFx.pierce ? "pierce" : "dmg"}">${curFx.pierce ? "穿透 " : ""}−${curFx.enemyDmg}</span>` : "",
      curFx.mateDmg > 0 ? `<span class="float-pop mate">隊友 −${curFx.mateDmg}</span>` : ""
    ].filter(Boolean).join("");

    const playerPops = [
      curFx.blockedAll ? `<span class="float-pop blocked">全擋</span>` : "",
      curFx.playerDmg > 0 ? `<span class="float-pop self">−${curFx.playerDmg}</span>` : "",
      curFx.healGain > 0 ? `<span class="float-pop heal">HP +${curFx.healGain}</span>` : "",
      curFx.shieldGain > 0 ? `<span class="float-pop shield">盾 +${curFx.shieldGain}</span>` : "",
      curFx.cleansed > 0 ? `<span class="float-pop cleanse">淨化 ${curFx.cleansed}</span>` : "",
      curFx.comboUp >= 2 ? `<span class="float-pop combo">連段 ×${curFx.comboUp}</span>` : "",
      curFx.mateSupport ? `<span class="float-pop mate">${escapeHtml(curFx.mateSupport)}</span>` : ""
    ].filter(Boolean).join("");

    const enemyGhostStart = curFx.prevEnemyPct !== null && curFx.prevEnemyPct > enemyHpPct ? curFx.prevEnemyPct : enemyHpPct;
    const playerGhostStart = curFx.prevPlayerPct !== null && curFx.prevPlayerPct > playerHpPct ? curFx.prevPlayerPct : playerHpPct;

    root.innerHTML = `
      <div class="arena">
        ${renderCoopBar()}
        <!-- 上半部：敵方戰場（電腦拖曳放開出牌區） -->
        <div class="${enemyCls}" id="enemyDropZone">
          <div class="drop-hint" aria-hidden="true">放開出牌</div>
          ${enemyVfx}
          <div class="enemy-stage-art">
            ${ENEMY_ART[c.enemyId] || ENEMY_ART.rumination}
          </div>
          <div class="enemy-info">
            <div class="enemy-head">
              <div>
                <span class="enemy-tag">${escapeHtml(eDef.tag)}</span>
                ${intent.inRage ? `<span class="rage-tag">狂暴階段</span>` : ""}
                <h2>${escapeHtml(c.enemyName)}</h2>
              </div>
              <div class="intent-box">
                <span class="intent-k">下一招</span>
                <strong class="intent-label">${escapeHtml(intent.label)}</strong>
                ${outcomeHtml}
              </div>
            </div>
            <p class="enemy-desc">${escapeHtml(eDef.desc)}</p>
            <div class="hp-bar-wrap">
              <span class="hp-k">敵 HP</span>
              <div class="hp-track"><div class="hp-ghost" data-ghost="${enemyHpPct}" style="width:${enemyGhostStart}%"></div><div class="hp-fill enemy-fill" style="width:${enemyHpPct}%"></div></div>
              <span class="hp-text">${c.enemyHp}/${c.enemyMaxHp}</span>
              ${c.enemyBlock > 0 ? `<span class="enemy-shield-pill">敵盾 ${c.enemyBlock}</span>` : ""}
            </div>
          </div>
          ${enemyPops ? `<div class="float-stack">${enemyPops}</div>` : ""}
        </div>

        <!-- 玩家狀態（HP + 護盾 + 能量格 + 夥伴/負面/連段） -->
        <div class="${playerCls}">
          ${playerVfx}
          <div class="player-hp-row">
            <span class="hp-k">我 HP</span>
            <div class="hp-track"><div class="hp-ghost" data-ghost="${playerHpPct}" style="width:${playerGhostStart}%"></div><div class="hp-fill player-fill" style="width:${playerHpPct}%"></div></div>
            <span class="hp-text">${run.hp}/${run.maxHp}</span>
            <span class="shield-pill ${curFx.shieldGain > 0 ? "shield-pulse" : ""}">護盾 ${c.block}</span>
            <span class="hand-limit-pill ${handFull ? "full" : ""}">手牌 ${c.hand.length}/${handLimit}</span>
          </div>
          ${playerPops ? `<div class="float-stack">${playerPops}</div>` : ""}
          <div class="p-badges">
            <span class="energy-pill" aria-label="能量 ${c.energy}/${maxEnergy}">能量 <span class="e-pips">${energyPips}</span> <strong>${c.energy}</strong></span>
            ${c.combo >= 1 ? `<span class="stat-chip ${c.combo >= 2 ? "signal" : ""} ${curFx.comboUp >= 2 ? "combo-pop" : ""}">連段 ${c.combo}</span>` : ""}
            ${c.ally ? `<span class="stat-chip kind-chip-ally">夥伴 ${escapeHtml(c.ally.name)}（${c.ally.turns} 回合）</span>` : ""}
            ${debuffChips}
            ${powerChips}
          </div>
        </div>

        <!-- 單行精簡戰報 -->
        ${isDowned ? `<div class="downed-banner">你已倒下！等待隊友按「補隊友 +5 HP」救你起來（自動就緒跳過本回合）</div>` : ""}
        <div class="combat-log">${escapeHtml(run.lastLog[0] || "點一下手牌立即出牌")}</div>

        <!-- 手牌區：點一下立即打出（不跳版面） -->
        <div class="hand-grid" id="handGrid">
          ${c.hand.map((inst, idx) => {
            const def = ML.CARDS[inst.id];
            const playable = !coopReady && c.energy >= def.cost;
            return `
              <button type="button"
                class="play-card ${cardKindClass(def)} ${playable ? "" : "unplayable"} ${def.evolved ? "evolved" : ""} ${inst.upgraded ? "upgraded-card" : ""}"
                data-uid="${inst.uid}"
                draggable="${playable ? "true" : "false"}"
                aria-label="第 ${idx + 1} 張：${escapeHtml(Engine.getCardDisplayName(inst))}，${def.cost} 能量，${escapeHtml(def.desc)}"
              >
                ${renderCardInner(def, { hotkey: idx + 1, showInfo: true, inst })}
              </button>
            `;
          }).join("")}
        </div>

        <!-- 回合操作列 -->
        <div class="turn-bar">
          <div class="pile-meta">
            <span class="pile-info">第 ${c.turn} 回合 │ 手牌 ${c.hand.length}/${handLimit} │ 抽牌 ${c.drawPile.length} │ 棄牌 ${c.discardPile.length}</span>
            <span class="pile-hint">${hasPlayable ? "點牌即出 · 點「?」看原理" : "能量已用完 → 按右側結束回合"}</span>
          </div>
          <button id="endTurnBtn" class="ef-btn ef-btn-lg ef-cut-btn ${hasPlayable && !coopReady ? "ef-btn-primary" : "btn-end-ready"}" type="button" ${coopReady ? "disabled" : ""}>
            ${coopReady
              ? "已準備，等待隊友…"
              : (Coop?.isActive()
                ? (hasPlayable ? "準備結束回合 →" : "準備好了（等隊友）→")
                : (hasPlayable ? "結束回合 →" : "結束回合（換敵人）→"))}
          </button>
        </div>
      </div>
    `;

    // Animate delayed ghost HP bars smoothly after paint
    if (enemyGhostStart > enemyHpPct || playerGhostStart > playerHpPct) {
      requestAnimationFrame(() => {
        root.querySelectorAll(".hp-ghost[data-ghost]").forEach(el => {
          el.style.width = `${el.dataset.ghost}%`;
        });
      });
    }

    // Single-tap / single-click play with crisp launch animation
    root.querySelectorAll("[data-uid]").forEach(btn => {
      const uid = btn.dataset.uid;
      btn.addEventListener("click", (e) => {
        if (e.target.closest("[data-info]")) return;
        if (isLaunchingCard) return;
        const inst = run.combat?.hand.find(x => x.uid === uid);
        if (!inst) return;
        const def = ML.CARDS[inst.id];
        if (run.combat.energy < def.cost) {
          toast("能量不足，按「結束回合」");
          sfx("hit");
          return;
        }
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
        if (reduce) {
          executePlay(uid);
          return;
        }
        isLaunchingCard = true;
        btn.classList.add("card-launching");
        setTimeout(() => {
          isLaunchingCard = false;
          executePlay(uid);
        }, 145);
      });

      btn.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", uid);
        document.getElementById("enemyDropZone")?.classList.add("dragging");
      });
      btn.addEventListener("dragend", () => {
        document.getElementById("enemyDropZone")?.classList.remove("dragging", "drag-over");
      });
    });

    // Info icon opens psychology principle modal without playing the card
    root.querySelectorAll("[data-info]").forEach(el => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        openCardInfo(el.dataset.info);
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.stopPropagation();
          e.preventDefault();
          openCardInfo(el.dataset.info);
        }
      });
    });

    // Tapping debuff chip explains rule immediately
    root.querySelectorAll("[data-debuff]").forEach(el => {
      el.addEventListener("click", () => {
        const di = ML.DEBUFF_INFO[el.dataset.debuff];
        if (di) toast(`${di.icon} ${di.name}：${di.desc}`);
      });
    });

    // Drop zone strictly on enemy field (above hand)
    const dropZone = document.getElementById("enemyDropZone");
    dropZone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropZone.classList.add("drag-over");
    });
    dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
    dropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropZone.classList.remove("dragging", "drag-over");
      const uid = e.dataTransfer.getData("text/plain");
      if (uid) executePlay(uid);
    });

    document.getElementById("endTurnBtn")?.addEventListener("click", executeEndTurn);
    bindCoopBarButtons();
  }

  function shouldAutoReadyNow() {
    if (!Coop?.isActive() || !run?.combat || run.screen !== "combat" || coopReady) return false;
    if (run.combat.energy > 0) return false;
    return !run.combat.hand.some(i => run.combat.energy >= (ML.CARDS[i.id]?.cost ?? 99));
  }

  function executePlay(uid) {
    if (coopReady) return;
    const prevInst = run.combat?.hand.find(x => x.uid === uid);
    const prevDef = prevInst ? ML.CARDS[prevInst.id] : null;
    const prevEnemyHp = run.combat?.enemyHp || 0;
    const prevEnemyMaxHp = run.combat?.enemyMaxHp || 1;
    const prevEnemyId = run.combat?.enemyId;
    const prevWasBossNormal = Boolean(prevEnemyId && ML.ENEMIES[prevEnemyId]?.isBoss && prevEnemyHp >= prevEnemyMaxHp * 0.5);
    const prevPlayerPct = Math.round((run.hp / (run.maxHp || 1)) * 100);
    const prevEnemyPct = Math.round((prevEnemyHp / prevEnemyMaxHp) * 100);
    const prevCombo = run.combat?.combo || 0;
    const prevDebSum = run.combat ? (run.combat.debuffs.ruminate + run.combat.debuffs.distract + run.combat.debuffs.critic) : 0;
    const res = Engine.playCard(run, uid);
    if (!res.ok) {
      toast(res.reason || "無法打出此牌");
      return;
    }

    let didAutoReady = false;
    // Co-op real-time sync & genuine R-card teamwork
    if (Coop?.isActive() && !run.isTutorial && prevDef) {
      // Restore enemy HP briefly to let atomic transaction compute exact shared HP
      if (run.combat && res.enemyBlockDelta > 0) {
        Coop.dealEnemyBlockDamage(res.enemyBlockDelta);
      }
      if (run.combat && res.enemyHpDelta > 0) {
        run.combat.enemyHp = Math.max(0, prevEnemyHp - res.enemyHpDelta);
        Coop.dealEnemyDamage(res.enemyHpDelta);
      } else if (res.combatWon && res.enemyHpDelta > 0) {
        Coop.dealEnemyDamage(res.enemyHpDelta);
      }
      Coop.recordLastPlay(prevDef.name);
      const myName = Coop.getSavedNick() || Coop.defaultNick();
      const room = Coop.getRoom();
      if (prevDef.id === "t_bastion") {
        Coop.sendSupport("team_shield", 6, "all");
        Coop.pushLog(`${myName} 展開「不倒防線」，全隊共享護盾 +6`);
        toast("全隊已獲得護盾 +6！", "win");
      } else if (prevDef.id === "t_guard") {
        const target = Coop.getLowestHpTeammate();
        if (target) {
          Coop.sendSupport("shield", 8, target.id);
          Coop.pushLog(`${myName} 用「守護支援」給 ${target.name} 護盾 +8`);
          toast(`已送出護盾 +8 給 ${target.name}！`, "win");
        }
      } else if (prevDef.id === "s_teamheal") {
        Coop.sendSupport("heal", 6, "all");
        Coop.pushLog(`${myName} 打出「全員調息」，全隊回復 HP +6`);
        toast("全隊已回復 HP +6！", "win");
      } else if (prevDef.id === "r_ask") {
        const target = Coop.getLowestHpTeammate();
        if (target) {
          Coop.sendSupport("shield", 6, target.id);
          Coop.sendSupport("cleanse", 1, target.id);
          Coop.sendSupport("heal", 4, target.id);
          Coop.pushLog(`${myName} 對 ${target.name} 送出「組員支援」（護盾 +6、淨化＋HP +4）`);
          toast(`已送出護盾、淨化與 HP +4 給 ${target.name}！`, "win");
        }
      } else if (prevDef.id === "r_acr") {
        const lp = room?.lastPlay;
        if (lp && lp.pid !== Coop.getPlayerId() && Date.now() - (lp.ts || 0) <= 15000) {
          Coop.sendSupport("acr", 4, lp.pid);
          Coop.sendSupport("heal", 4, lp.pid);
          Engine.applySupportBuff(run, "draw", 1);
          Engine.applySupportBuff(run, "heal", 4);
          Coop.pushLog(`${myName} 積極回應了 ${lp.name} 的「${lp.cardName}」！雙方獲得 HP +4 與支援`);
          toast(`積極回應 ${lp.name}！雙方 HP +4，你額外抽 1 張`, "evo");
        }
      } else if (prevDef.id === "p_savor") {
        const target = Coop.getLowestHpTeammate();
        if (target) {
          Coop.sendSupport("heal", 5, target.id);
          Coop.pushLog(`${myName} 分享「停留片刻」，幫 ${target.name} 回復 HP +5`);
          toast(`已幫 ${target.name} 回復 HP +5！`, "win");
        }
      } else if (prevDef.id === "epic_unity") {
        Coop.sendSupport("heal", 8, "all");
        Coop.sendSupport("team_shield", 6, "all");
        Coop.pushLog(`${myName} 打出「彼此托底」，全隊 HP +8 與護盾 +6`);
        toast("全隊已獲得 HP +8 與護盾 +6！", "evo");
      } else if (prevDef.id === "r_mentor") {
        Coop.sendSupport("team_shield", 3, "all");
        Coop.pushLog(`${myName} 請教前輩，全隊共享護盾 +3`);
      }

      if (res.combatWon && Coop.isHost()) {
        const isBossWin = prevDef && run.screen === "victory";
        lastHandledEventFloor = run.floor;
        Coop.hostSetStatus(isBossWin ? "victory" : "prep", run.floor);
      }
      // Synchronous, race-free auto-ready when energy hits 0 and no 0-cost cards remain!
      if (!res.combatWon && shouldAutoReadyNow()) {
        coopReady = true;
        pendingReadySync = true;
        didAutoReady = true;
      }
      Coop.syncPlayer({
        hp: run.hp,
        maxHp: run.maxHp,
        block: run.combat?.block || 0,
        combo: run.combat?.combo || 0,
        ready: coopReady
      }).finally(() => { pendingReadySync = false; });
    }

    const curCombo = run.combat?.combo || 0;
    const curDebSum = run.combat ? (run.combat.debuffs.ruminate + run.combat.debuffs.distract + run.combat.debuffs.critic) : 0;
    const cleansedCnt = Math.max(0, prevDebSum - curDebSum);
    const isPierceHit = Boolean(res.enemyHpDelta > 0 && (prevCombo >= 3 || ["t_counter", "r_boundary", "v_pierce"].includes(prevDef?.id)));
    const isRageNow = Boolean(prevWasBossNormal && run.combat && run.combat.enemyHp > 0 && run.combat.enemyHp < prevEnemyMaxHp * 0.5);
    const isHeavy = Boolean(res.enemyHpDelta >= 10 || isPierceHit);

    fx = emptyFx();
    fx.enemyDmg = res.enemyHpDelta || 0;
    fx.enemyBlockDmg = res.enemyBlockDelta || 0;
    fx.pierce = isPierceHit;
    fx.heavy = isHeavy;
    fx.rageTriggered = isRageNow;
    fx.playerDmg = res.hpDelta < 0 ? Math.abs(res.hpDelta) : 0;
    fx.healGain = res.hpDelta > 0 ? res.hpDelta : 0;
    fx.shieldGain = res.blockDelta > 0 ? res.blockDelta : 0;
    fx.cleansed = cleansedCnt;
    fx.comboUp = curCombo > prevCombo ? curCombo : 0;
    fx.prevEnemyPct = prevEnemyPct;
    fx.prevPlayerPct = prevPlayerPct;

    // Auto-advance unified tutorial guidance based on actual player actions!
    if (run.isTutorial && tutStep >= 0) {
      if (tutStep === 0 && (prevDef?.id === "p_attr" || prevDef?.id === "p_breathe")) {
        tutStep = 1;
      } else if (tutStep === 1 && res.blockDelta > 0) {
        tutStep = 2;
      } else if (tutStep === 2 && (prevDef?.type === "action" || prevDef?.type === "ally")) {
        tutStep = 3;
      }
    }

    if (res.evolved && res.evolved.length) {
      sfx("evolve", curCombo);
      toast(`卡牌進化：${res.evolved[0]}`, "evo");
    } else if (res.combatWon) {
      rewardPickedIdx = [];
      rewardPendingSwap = null;
      sfx("win");
      toast(run.isTutorial ? "教學完成" : (run.screen === "victory" ? "恭喜通關" : "突破成功"), "win");
    } else if (isRageNow) {
      sfx("rage");
      toast("死線風暴進入狂暴階段", "hit");
    } else if (didAutoReady) {
      sfx(isHeavy ? "heavy" : "play", curCombo);
      toast("能量已用完，自動準備");
    } else if (res.enemyBlockDelta > 0 && res.enemyHpDelta === 0) {
      sfx("break", curCombo);
    } else if (isHeavy) {
      sfx("heavy", curCombo);
    } else if (res.enemyHpDelta > 0) {
      sfx("attack", curCombo);
    } else if (cleansedCnt > 0) {
      sfx("cleanse", curCombo);
    } else if (res.hpDelta > 0) {
      sfx("heal", curCombo);
    } else if (prevDef?.type === "ally") {
      sfx("ally", curCombo);
    } else if (res.blockDelta > 0) {
      sfx("shield", curCombo);
    } else {
      sfx("play", curCombo);
    }
    saveRun();
    renderAll();
  }

  function executeEndTurn(isAuto = false) {
    if (autoReadyTimer) { clearTimeout(autoReadyTimer); autoReadyTimer = null; }
    if (Coop?.isActive()) {
      if (coopReady) return;
      coopReady = true;
      sfx("click");
      toast(isAuto ? "能量已用完，已自動進入準備！" : "已準備結束回合，等待隊友…");
      Coop.syncPlayer({
        hp: run.hp,
        maxHp: run.maxHp,
        block: run.combat?.block || 0,
        combo: run.combat?.combo || 0,
        ready: true
      });
      renderAll();
      return;
    }
    const prevPlayerPct = Math.round((run.hp / (run.maxHp || 1)) * 100);
    const prevIntent = run.combat ? Engine.getEnemyIntent(run.combat) : { totalDmg: 0 };
    const res = Engine.endTurn(run);
    fx = emptyFx();
    fx.enemyLunge = true;
    fx.playerDmg = res.hpLost || 0;
    fx.blockedAll = Boolean(prevIntent.totalDmg > 0 && (res.hpLost || 0) === 0);
    fx.prevPlayerPct = prevPlayerPct;
    if (res.won) {
      sfx("win");
      toast("夥伴擊破敵人", "win");
    } else if (res.defeated) {
      sfx("lose");
    } else if (res.hpLost > 0) {
      sfx("hit");
    } else if (fx.blockedAll) {
      sfx("blocked");
    } else {
      sfx("click");
    }
    saveRun();
    renderAll();
  }

  function proceedAfterPrep(note) {
    rewardPickedIdx = [];
    rewardPendingSwap = null;
    if (run.pendingPostEvent) {
      Engine.enterPostEvent(run);
      if (note) toast(note, "win");
      saveRun();
      renderAll();
    } else {
      if (!Coop?.isActive()) run.screen = "map";
      finishPostEvent(note);
    }
  }

  function renderPrep(root) {
    const deckLimit = Engine.getDeckLimit();
    const hpPct = run.hp / run.maxHp;
    const isLowHp = hpPct < 0.65;
    const healAmt = isLowHp ? 14 : 12;
    const upgradeable = run.deck.filter(inst => Engine.canUpgradeCard(run, inst));
    const hasJunk = run.deck.some(inst => ML.CARDS[inst.id]?.junk);
    const unfilled = Coop?.isActive() ? Coop.getUnfilledRoles() : [];
    const unfilledLabel = unfilled.length
      ? `（混入空缺職業：${unfilled.map(r => roleShortName(r)).join("／")}）`
      : "";

    const recHeal = isLowHp;
    const recDraw = !recHeal && (run.deck.length < deckLimit || hasJunk);
    const recUp = !recHeal && !recDraw && upgradeable.length > 0;

    root.innerHTML = `
      <div class="ef-plate">
        ${renderCoopBar()}
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">第 ${run.floor} 層突破</span>
            <h2>戰後整備</h2>
          </div>
          <span class="ef-tag ef-tag-active">HP ${run.hp}/${run.maxHp} · 牌庫 ${run.deck.length}/${deckLimit}</span>
        </div>
        <p class="muted-text">完成整備後會進入層間事件抉擇，接著挑戰第 ${Math.min(5, run.floor + 1)} 層。</p>
        <div class="prep-grid">
          <button type="button" class="prep-card ${recDraw ? "recommended" : ""}" id="prepDrawBtn">
            <span class="prep-rec-pill ${recDraw ? "" : "neutral"}">${recDraw ? (hasJunk ? "建議：替換干擾牌" : "建議：補齊牌庫") : "擴充／換牌"}</span>
            <strong>抽牌</strong>
            <p>一次抽 3 張候選牌，可選 1～2 張；超過 ${deckLimit} 張上限時可替換舊牌。${escapeHtml(unfilledLabel)}</p>
          </button>
          <button type="button" class="prep-card ${recUp ? "recommended" : ""}" id="prepUpgradeBtn" ${upgradeable.length === 0 ? "disabled" : ""}>
            <span class="prep-rec-pill ${recUp ? "" : "neutral"}">${upgradeable.length === 0 ? "本職卡已全滿" : (recUp ? "建議：強化核心" : `可強化 ${upgradeable.length} 張`)}</span>
            <strong>強化</strong>
            <p>選擇 1 張「${escapeHtml(roleShortName(run.role))}」本職卡升級（+3 攻／盾或 +1 抽牌）。</p>
          </button>
          <button type="button" class="prep-card ${recHeal ? "recommended" : ""}" id="prepRestBtn">
            <span class="prep-rec-pill ${recHeal ? "" : "neutral"}">${recHeal ? "建議：血量偏低" : "穩定續航"}</span>
            <strong>休息</strong>
            <p>回復 HP +${healAmt}（低於 65% HP 時額外 +2，目前 ${run.hp}/${run.maxHp}）。</p>
          </button>
        </div>
      </div>
    `;
    document.getElementById("prepDrawBtn")?.addEventListener("click", () => {
      sfx("click");
      if (!Array.isArray(run.rewardChoices) || !run.rewardChoices.length) {
        run.rewardChoices = Engine.generateRewardChoices(run, unfilled);
      }
      rewardPickedIdx = [];
      rewardPendingSwap = null;
      run.screen = "reward";
      saveRun();
      renderAll();
    });
    document.getElementById("prepUpgradeBtn")?.addEventListener("click", () => {
      sfx("click");
      run.screen = "upgrade";
      saveRun();
      renderAll();
    });
    document.getElementById("prepRestBtn")?.addEventListener("click", () => {
      sfx("win");
      const amt = Engine.restHeal(run);
      proceedAfterPrep(`已休息回復 HP +${amt}`);
    });
    bindCoopBarButtons();
  }

  function renderReward(root) {
    const deckLimit = Engine.getDeckLimit();
    const unfilled = Coop?.isActive() ? Coop.getUnfilledRoles() : [];
    if (!Array.isArray(run.rewardChoices) || !run.rewardChoices.length) {
      run.rewardChoices = Engine.generateRewardChoices(run, unfilled);
    }
    const counts = Engine.getDeckPillarCounts(run);
    const swapPanel = rewardPendingSwap ? (() => {
      const incoming = ML.CARDS[rewardPendingSwap.cardId];
      return `
        <div class="swap-panel">
          <div class="swap-head">
            <strong>牌庫已滿 ${deckLimit} 張：請點 1 張舊牌替換成「${escapeHtml(incoming?.name || rewardPendingSwap.cardId)}」</strong>
            <button id="cancelSwapBtn" class="ef-btn" type="button">取消此張</button>
          </div>
          <div class="swap-grid">
            ${run.deck.map(inst => {
              const def = ML.CARDS[inst.id];
              return `
                <button type="button" class="play-card ${cardKindClass(def)} ${inst.upgraded ? "upgraded-card" : ""}" data-swap="${inst.uid}">
                  ${renderCardInner(def, { isMini: true, inst, extraTag: `<span class="card-role-tag ${def.junk ? "up" : ""}">${def.junk ? "建議換掉" : "點此替換"}</span>` })}
                </button>
              `;
            }).join("")}
          </div>
        </div>
      `;
    })() : "";

    root.innerHTML = `
      <div class="ef-plate">
        ${renderCoopBar()}
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">抽牌</span>
            <h2>最多選 2 張</h2>
          </div>
          <span class="ef-tag ef-tag-active">已選 ${rewardPickedIdx.length}/2 · 牌庫 ${run.deck.length}/${deckLimit}</span>
        </div>
        <div class="reward-status-bar">
          ${["P", "E", "R", "M", "A"].map(k => `<span class="stat-chip">${k} ${ML.PERMA_LABELS[k].name}: ${counts[k] || 0}</span>`).join("")}
        </div>
        <div class="reward-grid">
          ${run.rewardChoices.map((cid, idx) => {
            const def = ML.CARDS[cid];
            const picked = rewardPickedIdx.includes(idx);
            const needSwap = !picked && run.deck.length >= deckLimit;
            const tag = picked
              ? `<span class="card-role-tag picked">已加入</span>`
              : `<span class="card-role-tag ${needSwap ? "up" : "ok"}">${escapeHtml(roleShortName(def.role))}${needSwap ? "・需換牌" : "・可加入"}</span>`;
            return `
              <button type="button" class="play-card ${cardKindClass(def)} ${picked ? "reward-picked" : ""}" data-reward-idx="${idx}" ${picked || rewardPickedIdx.length >= 2 ? "disabled" : ""}>
                ${renderCardInner(def, { showInfo: false, extraTag: tag })}
                <span class="card-tip-inline">${escapeHtml(def.tip)}</span>
              </button>
            `;
          }).join("")}
        </div>
        ${swapPanel}
        <div class="modal-footer" style="justify-content:space-between;">
          <button id="backToPrepBtn" class="ef-btn" type="button" ${rewardPickedIdx.length > 0 ? "disabled" : ""}>返回</button>
          <button id="finishRewardBtn" class="ef-btn ef-btn-primary ef-cut-btn" type="button">${rewardPickedIdx.length > 0 ? "完成 →" : "跳過 →"}</button>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-reward-idx]").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.rewardIdx);
        if (rewardPickedIdx.includes(idx) || rewardPickedIdx.length >= 2) return;
        const cid = run.rewardChoices[idx];
        if (run.deck.length >= deckLimit) {
          rewardPendingSwap = { cardId: cid, choiceIdx: idx };
          sfx("click");
          renderAll();
          return;
        }
        const res = Engine.addCardToDeck(run, cid);
        if (!res.ok) {
          toast(res.reason);
          return;
        }
        rewardPickedIdx.push(idx);
        sfx("win");
        toast(`已加入「${ML.CARDS[cid].name}」（${rewardPickedIdx.length}/2）`);
        if (rewardPickedIdx.length >= 2) {
          proceedAfterPrep(`已選入 2 張新牌，進入層間事件`);
          return;
        }
        saveRun();
        renderAll();
      });
    });

    document.getElementById("cancelSwapBtn")?.addEventListener("click", () => {
      rewardPendingSwap = null;
      sfx("click");
      renderAll();
    });

    root.querySelectorAll("[data-swap]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!rewardPendingSwap) return;
        const replaceUid = btn.dataset.swap;
        const { cardId, choiceIdx } = rewardPendingSwap;
        const res = Engine.addCardToDeck(run, cardId, replaceUid);
        rewardPendingSwap = null;
        if (!res.ok) {
          toast(res.reason || "替換失敗");
          renderAll();
          return;
        }
        rewardPickedIdx.push(choiceIdx);
        sfx("win");
        toast(`已用「${res.added}」替換「${res.replaced}」`);
        if (rewardPickedIdx.length >= 2) {
          proceedAfterPrep("已完成換牌，進入層間事件");
          return;
        }
        saveRun();
        renderAll();
      });
    });

    document.getElementById("backToPrepBtn")?.addEventListener("click", () => {
      if (rewardPickedIdx.length > 0) return;
      rewardPendingSwap = null;
      run.screen = "prep";
      sfx("click");
      renderAll();
    });
    document.getElementById("finishRewardBtn")?.addEventListener("click", () => {
      sfx("click");
      proceedAfterPrep(rewardPickedIdx.length > 0 ? "完成抽牌，進入層間事件" : "已跳過抽牌，進入層間事件");
    });
    bindCoopBarButtons();
  }

  function renderUpgrade(root) {
    root.innerHTML = `
      <div class="ef-plate">
        ${renderCoopBar()}
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">強化</span>
            <h2>選 1 張「${escapeHtml(roleShortName(run.role))}」卡升級</h2>
          </div>
          <span class="ef-tag ef-tag-active">僅限本職</span>
        </div>
        <p class="muted-text" style="margin-bottom:10px;">亮起可點的卡牌會獲得永久「+」（攻擊／護盾 +3，部分輔助卡改為抽牌 +1 或持續回合 +1）。</p>
        <div class="deck-grid">
          ${run.deck.map(inst => {
            const def = ML.CARDS[inst.id];
            const ok = Engine.canUpgradeCard(run, inst);
            let reason = "可強化";
            if (inst.upgraded) reason = "已強化";
            else if (def.junk) reason = "干擾卡";
            else if (def.epic || def.evolved) reason = "稀有／進化";
            else if (def.role !== run.role) reason = "非本職";
            return `
              <button type="button" class="play-card ${cardKindClass(def)} ${inst.upgraded ? "upgraded-card" : ""} ${ok ? "" : "upgrade-dimmed"}" data-upgrade="${inst.uid}" ${ok ? "" : "disabled"}>
                ${renderCardInner(def, { isMini: true, inst, extraTag: `<span class="card-role-tag ${ok ? "ok" : ""}">${reason}</span>` })}
              </button>
            `;
          }).join("")}
        </div>
        <div class="modal-footer" style="justify-content:flex-start;">
          <button id="cancelUpgradeBtn" class="ef-btn" type="button">返回</button>
        </div>
      </div>
    `;
    root.querySelectorAll("[data-upgrade]").forEach(btn => {
      btn.addEventListener("click", () => {
        const res = Engine.upgradeCard(run, btn.dataset.upgrade);
        if (!res.ok) {
          toast(res.reason || "無法強化此牌");
          return;
        }
        sfx("evolve");
        proceedAfterPrep(`已強化「${res.name}」！`);
      });
    });
    document.getElementById("cancelUpgradeBtn")?.addEventListener("click", () => {
      run.screen = "prep";
      sfx("click");
      renderAll();
    });
    bindCoopBarButtons();
  }

  function renderEnding(root, isWin) {
    const counts = Engine.getDeckPillarCounts(run);
    const mainPillar = ["P", "E", "R", "M", "A"].sort((a, b) => (counts[b] || 0) - (counts[a] || 0))[0];
    root.innerHTML = `
      <div class="ef-plate">
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">${isWin ? "通關成功" : "挑戰結束"} │ 種子 ${escapeHtml(run.seed)}</span>
            <h2>${isWin ? "已突破死線風暴！" : "HP 已歸零，再試一局？"}</h2>
          </div>
          <span class="ef-tag ${isWin ? "ef-tag-active" : ""}">${isWin ? "CLEAR" : "RETRY"}</span>
        </div>
        <div class="ef-tri-strip" aria-hidden="true" style="margin-bottom:12px;"><span></span><span></span><span></span></div>
        <div class="ef-notice">
          <strong>主力流派：${mainPillar} ${escapeHtml(ML.PERMA_LABELS[mainPillar].name)}</strong>
          <p>擊破敵人：${run.stats.wins} │ 淨化負面：${run.stats.cleansed} 層 │ 夥伴協戰：${run.stats.alliesUsed} 次 │ 常駐強化：${run.stats.powersPlayed} 次</p>
          <p>卡牌進化：${run.evolvedLog.length ? escapeHtml(run.evolvedLog.join("、")) : "尚未達成進化條件"}</p>
        </div>
        <div class="pillar-summary" style="margin-top:12px;">
          ${["P", "E", "R", "M", "A"].map(k => `<span class="stat-chip">${k}: ${counts[k] || 0}</span>`).join("")}
        </div>
        <div class="modal-footer">
          <button id="sameSeedRetryBtn" class="ef-btn ef-cut-btn" type="button">用同種子再挑戰</button>
          <button id="newSeedBtn" class="ef-btn ef-btn-primary ef-cut-btn" type="button">開新迷宮 →</button>
        </div>
      </div>
    `;
    document.getElementById("sameSeedRetryBtn").addEventListener("click", () => startNewRun(run.seed));
    document.getElementById("newSeedBtn").addEventListener("click", () => startNewRun(""));
  }

  function renderDeckModal() {
    if (!run) return;
    const counts = Engine.getDeckPillarCounts(run);
    document.getElementById("deckPillarBar").innerHTML =
      ["P", "E", "R", "M", "A", "B", "J"].map(k => `<span class="stat-chip">${k} ${ML.PERMA_LABELS[k].name}: ${counts[k] || 0}</span>`).join("");
    document.getElementById("deckGrid").innerHTML = run.deck
      .map(inst => {
        const def = ML.CARDS[inst.id];
        return `<div class="play-card ${cardKindClass(def)} ${def.evolved ? "evolved" : ""} ${inst.upgraded ? "upgraded-card" : ""}" style="cursor:default;">${renderCardInner(def, { showInfo: true, inst })}</div>`;
      })
      .join("");
    document.getElementById("deckGrid").querySelectorAll("[data-info]").forEach(el => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        openCardInfo(el.dataset.info);
      });
    });
  }

  function finishPostEvent(note) {
    if (Coop?.isActive()) {
      coopReady = true;
      run.screen = "coop_wait";
      toast(note ? `${note} — 已就緒，等待隊友…` : "已就緒，等待隊友…", "win");
      saveRun();
      Coop.syncPlayer({ hp: run.hp, maxHp: run.maxHp, block: 0, combo: 0, ready: true });
      renderAll();
    } else {
      toast(note || "準備迎戰下一層");
      saveRun();
      renderAll();
    }
  }

  function renderPostEvent(root) {
    const ev = ML.EVENTS.find(e => e.id === run.currentEvent) || ML.EVENTS[0];
    root.innerHTML = `
      <div class="ef-plate">
        ${renderCoopBar()}
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">層間事件</span>
            <h2>${escapeHtml(ev.title)}</h2>
          </div>
          <span class="ef-tag ef-tag-active">冒險 ／ 交換 ／ 跳過</span>
        </div>
        <p style="font-size:15px;line-height:1.65;margin-bottom:12px;">${escapeHtml(ev.desc)}</p>
        <div class="option-stack">
          ${ev.options.map((o, i) => `
            <button type="button" class="choice-card" data-peopt="${i}">${escapeHtml(o.label)}</button>
          `).join("")}
          <button type="button" class="choice-card skip-choice" data-pskip="1">跳過</button>
        </div>
      </div>
    `;
    root.querySelectorAll("[data-peopt]").forEach(btn => {
      btn.addEventListener("click", () => {
        sfx("play");
        const note = Engine.resolveEventOption(run, Number(btn.dataset.peopt), {
          stayOnScreen: Coop?.isActive()
        });
        finishPostEvent(note);
      });
    });
    root.querySelectorAll("[data-pskip]").forEach(btn => {
      btn.addEventListener("click", () => {
        sfx("click");
        const note = Engine.resolveEventOption(run, "skip", {
          stayOnScreen: Coop?.isActive()
        });
        finishPostEvent(note);
      });
    });
    bindCoopBarButtons();
  }

  function renderCoopWait(root) {
    const room = Coop?.getRoom();
    const curDiff = room?.difficulty || selectedDiff;
    const isHost = Coop?.isHost();
    root.innerHTML = `
      <div class="ef-plate">
        ${renderCoopBar()}
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">已就緒！</span>
            <h2>等待其他隊友完成戰後事件…</h2>
          </div>
          <span class="ef-tag ef-tag-active">下一層：第 ${Math.min(5, (room?.floor || run.floor) + 1)} 層</span>
        </div>
        <p class="muted-text" style="margin-bottom:10px;">全員完成選擇後會自動開始下一場戰鬥。${isHost ? "（房主可調整下一層難度）" : ""}</p>
        ${renderDifficultyPicker(curDiff, !isHost)}
        ${isHost ? `<div class="modal-footer"><button id="coopForceNextBtn" class="ef-btn ef-btn-primary" type="button">直接開始下一層 →</button></div>` : ""}
      </div>
    `;
    root.querySelectorAll("[data-diff]").forEach(btn => {
      btn.addEventListener("click", () => {
        selectedDiff = btn.dataset.diff;
        if (Coop.isHost()) Coop.hostSetDifficulty(selectedDiff);
        renderAll();
      });
    });
    document.getElementById("coopForceNextBtn")?.addEventListener("click", () => {
      if (!Coop?.isHost()) return;
      const fIdx = room?.floor ?? run.floor;
      const node = (run.floors[fIdx] || []).find(n => n.type === "combat" || n.type === "boss") || run.floors[4][0];
      if (node) Coop.hostStartCombat(fIdx, ML.ENEMIES[node.enemyId], room?.difficulty || selectedDiff);
    });
    bindCoopBarButtons();
  }

  function renderTutorialDone(root) {
    root.innerHTML = `
      <div class="ef-plate">
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">教學完成</span>
            <h2>選職業開始</h2>
          </div>
          <span class="ef-tag ef-tag-active">READY</span>
        </div>
        <div id="tutDoneStarterPicker" class="starter-wrap" style="margin-top:12px;"></div>
        <div class="modal-footer">
          <button id="tutStartRealBtn" class="ef-btn ef-btn-primary ef-btn-lg" type="button">開始挑戰 →</button>
        </div>
      </div>
    `;
    const sp = document.getElementById("tutDoneStarterPicker");
    if (sp) {
      sp.innerHTML = renderStarterPickerHtml(selectedStarter);
      bindStarterPicker(sp, () => renderTutorialDone(root));
    }
    document.getElementById("tutStartRealBtn").addEventListener("click", () => {
      tutStep = -1;
      prefs.tutorialDone = true;
      savePrefs();
      savedRealRun = null;
      renderTutorialBar();
      startNewRun("");
    });
  }

  function renderAll() {
    renderTelemetry();
    const root = document.getElementById("stageRoot");
    if (!run) {
      root.innerHTML = "";
      return;
    }
    if (run.screen === "map") renderMap(root);
    else if (run.screen === "combat") renderCombat(root);
    else if (run.screen === "prep") renderPrep(root);
    else if (run.screen === "reward") renderReward(root);
    else if (run.screen === "upgrade") renderUpgrade(root);
    else if (run.screen === "post_event") renderPostEvent(root);
    else if (run.screen === "coop_wait") renderCoopWait(root);
    else if (run.screen === "tutorial_done") renderTutorialDone(root);
    else if (run.screen === "victory") renderEnding(root, true);
    else renderEnding(root, false);
    if (run.isTutorial) renderTutorialBar();
  }

  function startNewRun(seedStr) {
    fx = emptyFx();
    lastSeenEnemyHp = null;
    rewardPickedIdx = [];
    rewardPendingSwap = null;
    savedRealRun = null;
    tutStep = -1;
    renderTutorialBar();
    run = Engine.createRun(seedStr || Engine.randomSeedString(), selectedStarter);
    run.difficulty = selectedDiff;
    saveRun();
    document.getElementById("welcomeModal").classList.add("hidden");
    document.getElementById("seedModal").classList.add("hidden");
    sfx("click");
    renderAll();
  }

  function bindGlobal() {
    applyTheme();
    if (run) {
      document.getElementById("resumeRunBtn").classList.remove("hidden");
    }

    document.getElementById("startRunBtn").addEventListener("click", () => {
      startNewRun("");
    });
    document.getElementById("startTutorialBtn")?.addEventListener("click", () => {
      startTutorial();
    });
    document.getElementById("tutBtn")?.addEventListener("click", () => {
      document.getElementById("menuModal")?.classList.add("hidden");
      startTutorial();
    });
    renderWelcomeStarters();
    document.getElementById("resumeRunBtn").addEventListener("click", () => {
      document.getElementById("welcomeModal").classList.add("hidden");
      renderAll();
    });
    document.getElementById("menuBtn")?.addEventListener("click", () => {
      document.getElementById("menuModal")?.classList.remove("hidden");
    });
    document.getElementById("newRunBtn").addEventListener("click", () => {
      document.getElementById("menuModal")?.classList.add("hidden");
      document.getElementById("seedInput").value = "";
      document.getElementById("seedModal").classList.remove("hidden");
    });
    document.getElementById("confirmNewRunBtn").addEventListener("click", () => {
      startNewRun(document.getElementById("seedInput").value);
    });
    document.getElementById("deckBtn").addEventListener("click", () => {
      renderDeckModal();
      document.getElementById("deckModal").classList.remove("hidden");
    });
    document.getElementById("soundBtn").addEventListener("click", () => {
      prefs.soundOn = !prefs.soundOn;
      savePrefs();
      applyTheme();
      if (prefs.soundOn) sfx("click");
    });
    document.getElementById("coopBtn").addEventListener("click", () => {
      renderCoopModal();
      document.getElementById("coopModal").classList.remove("hidden");
    });
    document.getElementById("fontBtn").addEventListener("click", toggleLargeText);
    document.getElementById("welcomeFontBtn").addEventListener("click", toggleLargeText);
    document.getElementById("themeBtn").addEventListener("click", () => {
      prefs.theme = prefs.theme === "dark" ? "light" : "dark";
      savePrefs();
      applyTheme();
    });
    document.querySelectorAll("[data-close]").forEach(btn => {
      btn.addEventListener("click", () => document.getElementById(btn.dataset.close).classList.add("hidden"));
    });

    window.addEventListener("keydown", (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") {
        if (e.key === "Escape") ["deckModal", "seedModal", "cardInfoModal", "coopModal", "menuModal"].forEach(id => document.getElementById(id)?.classList.add("hidden"));
        return;
      }
      if (e.key === "Escape") {
        ["deckModal", "seedModal", "cardInfoModal", "coopModal", "menuModal"].forEach(id => document.getElementById(id)?.classList.add("hidden"));
      } else if (e.key === "m" || e.key === "M") {
        prefs.soundOn = !prefs.soundOn;
        savePrefs();
        applyTheme();
      } else if (e.key === "f" || e.key === "F") {
        toggleLargeText();
      } else if (run && run.screen === "combat") {
        if (e.key === "e" || e.key === "E" || e.key === " ") {
          e.preventDefault();
          executeEndTurn();
        } else if (/^[1-8]$/.test(e.key)) {
          const idx = Number(e.key) - 1;
          const inst = run.combat.hand[idx];
          if (inst) executePlay(inst.uid);
        }
      }
    });
  }

  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  bindGlobal();
  wireCoop();
  if (run) renderTelemetry();
  registerSW();
})();
