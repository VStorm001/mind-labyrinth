(() => {
  "use strict";

  const ML = window.ML;
  const Engine = ML.Engine;
  const SAVE_KEY = "mind_labyrinth_v1";
  const PREF_KEY = "mind_labyrinth_prefs_v1";
  const BACKUP_KEY = "mind_labyrinth_corrupt_backup";

  let prefs = loadPrefs();
  let run = loadRun();
  let audioCtx = null;
  // Transient one-shot visual feedback consumed on next render
  let fx = { enemyDmg: 0, playerDmg: 0, shieldGain: 0 };

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
      return {
        theme: p.theme === "dark" ? "dark" : "light",
        soundOn: p.soundOn !== false,
        largeText: p.largeText === true
      };
    } catch {
      return { theme: "light", soundOn: true, largeText: false };
    }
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
      if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.deck) || !Array.isArray(parsed.floors)) {
        throw new Error("存檔結構異常");
      }
      return parsed;
    } catch {
      try { localStorage.setItem(BACKUP_KEY, raw.slice(0, 4000)); } catch {}
      return null;
    }
  }

  function saveRun() {
    if (!run) return;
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

  function sfx(kind) {
    try {
      if (navigator.vibrate && (kind === "play" || kind === "evolve" || kind === "win" || kind === "hit")) {
        navigator.vibrate(kind === "evolve" ? [15, 25, 15] : 10);
      }
    } catch {}
    const ctx = getAudio();
    if (!ctx) return;
    const tone = (f, d, t = "triangle", g = 0.035, delay = 0) => {
      try {
        const now = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = t;
        osc.frequency.setValueAtTime(f, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(g, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + d);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + d + 0.02);
      } catch {}
    };
    if (kind === "click") tone(300, 0.04, "triangle", 0.028);
    else if (kind === "play") { tone(440, 0.06, "triangle", 0.04); tone(587, 0.08, "triangle", 0.035, 0.04); }
    else if (kind === "hit") tone(190, 0.12, "square", 0.028);
    else if (kind === "evolve") { tone(523, 0.09, "triangle", 0.04); tone(659, 0.1, "triangle", 0.04, 0.06); tone(784, 0.16, "triangle", 0.045, 0.12); }
    else if (kind === "win") { tone(440, 0.1, "triangle", 0.04); tone(554, 0.1, "triangle", 0.04, 0.07); tone(659, 0.2, "triangle", 0.045, 0.14); }
    else if (kind === "lose") { tone(260, 0.16, "triangle", 0.04); tone(195, 0.24, "triangle", 0.04, 0.12); }
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", prefs.theme);
    document.documentElement.setAttribute("data-text", prefs.largeText ? "large" : "normal");
    document.getElementById("themeLabel").textContent = prefs.theme === "dark" ? "淺色" : "深色";
    document.getElementById("soundBtn").textContent = prefs.soundOn ? "🔊" : "🔇";
    const fontLbl = document.getElementById("fontLabel");
    if (fontLbl) fontLbl.textContent = prefs.largeText ? "標準" : "大字";
    const wFont = document.getElementById("welcomeFontBtn");
    if (wFont) wFont.textContent = prefs.largeText ? "字體：大字（點此切回標準）" : "字體：標準（點此切換大字）";
  }

  function toggleLargeText() {
    prefs.largeText = !prefs.largeText;
    savePrefs();
    applyTheme();
    sfx("click");
    toast(prefs.largeText ? "已切換為大字體版本" : "已切回標準字體");
  }

  function renderTelemetry() {
    applyTheme();
    if (!run) return;
    document.getElementById("deckCount").textContent = String(run.deck.length);
    document.getElementById("telHp").textContent = `${run.hp}/${run.maxHp}`;
    document.getElementById("telFloor").textContent = `${Math.min(5, run.floor + (run.screen === "victory" ? 0 : 1))}/5`;
    document.getElementById("telSeed").textContent = run.seed;
    document.getElementById("telEvo").textContent = String(run.evolvedLog.length);
  }

  function cardKindClass(def) {
    if (def.evolved) return "kind-quest";
    return ML.CARD_KIND?.[def.type]?.cls || "kind-skill";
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
    </svg>`
  };

  function cardQuestText(def) {
    if (!def.quest) return "";
    const cur = Math.min(def.quest.target, run?.stats[def.quest.stat] || 0);
    return `<span class="card-quest">★ ${escapeHtml(def.quest.label)} ${cur}/${def.quest.target}</span>`;
  }

  function renderCardInner(def, opts = {}) {
    const { isMini = false, hotkey = null, showInfo = false } = opts;
    const artKey = def.evolved ? "evolved" : (CARD_ART[def.type] ? def.type : "skill");
    const badge = def.badge ? `<span class="card-badge">${escapeHtml(def.badge)}</span>` : "";
    const infoBtn = showInfo
      ? `<span class="card-info-btn" data-info="${escapeHtml(def.id)}" role="button" tabindex="0" aria-label="查看${escapeHtml(def.name)}原理">?</span>`
      : "";
    const hk = hotkey !== null ? `<span class="hotkey-tag">${hotkey}</span>` : "";
    return `
      <span class="card-cost" aria-label="消耗 ${def.cost} 能量">${def.cost}</span>
      <div class="card-top">
        <span class="card-pillar-pill">${escapeHtml(def.pillar)} · ${escapeHtml(ML.PERMA_LABELS[def.pillar].name)}</span>
        ${infoBtn}
      </div>
      <div class="card-art">${CARD_ART[artKey]}</div>
      <div class="card-body">
        <div class="card-name">${escapeHtml(def.name)}</div>
        ${badge}
        <div class="card-desc">${escapeHtml(def.desc)}</div>
      </div>
      <div class="card-foot">
        ${!isMini ? cardQuestText(def) : ""}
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
    root.innerHTML = `
      <div class="ef-plate">
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">第 ${run.floor + 1} 層 / 共 5 層</span>
            <h2>點發光的關卡開始</h2>
          </div>
          <span class="ef-tag ef-tag-active">種子 ${escapeHtml(run.seed)}</span>
        </div>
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
                    const avail = fi === run.floor;
                    const eDef = (n.type === "combat" || n.type === "boss") ? ML.ENEMIES[n.enemyId] : null;
                    const icon = n.type === "boss" ? "👑" : n.type === "combat" ? (eDef?.icon || "⚔️") : n.type === "event" ? "❓" : "🛌";
                    const sub = eDef
                      ? `${eDef.name}（HP ${eDef.maxHp}）`
                      : n.type === "event"
                        ? (ML.EVENTS.find(e => e.id === n.eventId)?.title || n.label)
                        : "回 HP 或精簡牌組";
                    const tag = n.type === "boss" ? "首領戰" : n.type === "combat" ? "戰鬥" : n.type === "event" ? "事件抉擇" : "休息";
                    return `
                      <button type="button" class="map-node ${avail ? "available" : ""} ${visited ? "visited" : ""}" data-node="${n.id}" ${avail ? "" : "disabled"}>
                        <span class="node-type">${icon} ${tag}${visited ? " ✓" : ""}</span>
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
    root.querySelectorAll("[data-node]").forEach(btn => {
      btn.addEventListener("click", () => {
        sfx("click");
        Engine.enterNode(run, btn.dataset.node);
        saveRun();
        renderAll();
      });
    });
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

    const hasPlayable = c.hand.some(inst => c.energy >= (ML.CARDS[inst.id]?.cost ?? 99));

    let outcomeHtml = "";
    if (preview.allyKills) {
      outcomeHtml = `<span class="intent-outcome safe">🤝 夥伴這回合收尾！</span>`;
    } else if (intent.type === "buff") {
      outcomeHtml = `<span class="intent-outcome warn">⚠ 下回合起攻擊 +${intent.amount}</span>`;
    } else if (preview.netDmg > 0) {
      outcomeHtml = `<span class="intent-outcome danger">預計扣 ${preview.netDmg} HP</span>`;
    } else {
      outcomeHtml = `<span class="intent-outcome safe">✓ 護盾全擋${preview.allyBlock ? "（含夥伴）" : ""}</span>`;
    }

    const debuffChips = Object.entries(c.debuffs)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => {
        const di = ML.DEBUFF_INFO[k];
        return `<button type="button" class="stat-chip dash chip-btn" data-debuff="${k}" title="${escapeHtml(di.desc)}">${di.icon} ${escapeHtml(di.name)} ${v}（${escapeHtml(di.short)}）</button>`;
      })
      .join("");

    const powerChips = [
      c.powers.anchor > 0 ? `<span class="stat-chip kind-chip-power">✨ 定錨 ×${c.powers.anchor}</span>` : "",
      c.powers.long > 0 ? `<span class="stat-chip kind-chip-power">✨ 長期 ×${c.powers.long}</span>` : "",
      c.powers.focus > 0 ? `<span class="stat-chip kind-chip-power">✨ 取捨 ×${c.powers.focus}</span>` : ""
    ].join("");

    const curFx = fx;
    fx = { enemyDmg: 0, playerDmg: 0, shieldGain: 0 };

    root.innerHTML = `
      <div class="arena">
        <!-- 上半部：敵方戰場（電腦拖曳放開出牌區） -->
        <div class="enemy-panel ${curFx.enemyDmg > 0 ? "hit-shake" : ""}" id="enemyDropZone">
          <div class="drop-hint" aria-hidden="true">放開即可打出</div>
          <div class="enemy-stage-art">
            ${ENEMY_ART[c.enemyId] || ENEMY_ART.rumination}
          </div>
          <div class="enemy-info">
            <div class="enemy-head">
              <div>
                <span class="enemy-tag">${escapeHtml(eDef.tag)}</span>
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
              <div class="hp-track"><div class="hp-fill enemy-fill" style="width:${enemyHpPct}%"></div></div>
              <span class="hp-text">${c.enemyHp}/${c.enemyMaxHp}</span>
            </div>
          </div>
          ${curFx.enemyDmg > 0 ? `<span class="float-badge float-dmg">−${curFx.enemyDmg}</span>` : ""}
        </div>

        <!-- 玩家狀態（HP + 護盾 + 能量格 + 夥伴/負面/連段） -->
        <div class="player-hud ${curFx.playerDmg > 0 ? "hit-shake" : ""}">
          <div class="player-hp-row">
            <span class="hp-k">我 HP</span>
            <div class="hp-track"><div class="hp-fill player-fill" style="width:${playerHpPct}%"></div></div>
            <span class="hp-text">${run.hp}/${run.maxHp}</span>
            <span class="shield-pill ${curFx.shieldGain > 0 ? "shield-pulse" : ""}">🛡️ ${c.block}</span>
            ${curFx.playerDmg > 0 ? `<span class="float-badge float-self">−${curFx.playerDmg}</span>` : ""}
            ${curFx.shieldGain > 0 ? `<span class="float-badge float-shield">+${curFx.shieldGain}</span>` : ""}
          </div>
          <div class="p-badges">
            <span class="energy-pill" aria-label="能量 ${c.energy}/${maxEnergy}">⚡ <span class="e-pips">${energyPips}</span> <strong>${c.energy}</strong></span>
            ${c.combo >= 1 ? `<span class="stat-chip ${c.combo >= 2 ? "signal" : ""}">🔥 連段 ${c.combo}</span>` : ""}
            ${c.ally ? `<span class="stat-chip kind-chip-ally">🤝 ${escapeHtml(c.ally.name)}（${c.ally.turns}回合）</span>` : ""}
            ${debuffChips}
            ${powerChips}
          </div>
        </div>

        <!-- 單行精簡戰報 -->
        <div class="combat-log">${escapeHtml(run.lastLog[0] || "點一下手牌立即出牌")}</div>

        <!-- 手牌區：點一下立即打出（不跳版面） -->
        <div class="hand-grid" id="handGrid">
          ${c.hand.map((inst, idx) => {
            const def = ML.CARDS[inst.id];
            const playable = c.energy >= def.cost;
            return `
              <button type="button"
                class="play-card ${cardKindClass(def)} ${playable ? "" : "unplayable"} ${def.evolved ? "evolved" : ""}"
                data-uid="${inst.uid}"
                draggable="${playable ? "true" : "false"}"
                aria-label="第 ${idx + 1} 張：${escapeHtml(def.name)}，${def.cost} 能量，${escapeHtml(def.desc)}"
              >
                ${renderCardInner(def, { hotkey: idx + 1, showInfo: true })}
              </button>
            `;
          }).join("")}
        </div>

        <!-- 回合操作列 -->
        <div class="turn-bar">
          <div class="pile-meta">
            <span class="pile-info">第 ${c.turn} 回合 │ 抽牌 ${c.drawPile.length} │ 棄牌 ${c.discardPile.length}</span>
            <span class="pile-hint">${hasPlayable ? "點牌即出 · 點「?」看原理" : "能量已用完 → 按右側結束回合"}</span>
          </div>
          <button id="endTurnBtn" class="ef-btn ef-btn-lg ef-cut-btn ${hasPlayable ? "ef-btn-primary" : "btn-end-ready"}" type="button">
            ${hasPlayable ? "結束回合 →" : "結束回合（換敵人）→"}
          </button>
        </div>
      </div>
    `;

    // Single-tap / single-click play immediately
    root.querySelectorAll("[data-uid]").forEach(btn => {
      const uid = btn.dataset.uid;
      btn.addEventListener("click", (e) => {
        if (e.target.closest("[data-info]")) return;
        const inst = run.combat?.hand.find(x => x.uid === uid);
        if (!inst) return;
        const def = ML.CARDS[inst.id];
        if (run.combat.energy < def.cost) {
          toast("能量不足，按「結束回合」補滿能量。");
          sfx("hit");
          return;
        }
        executePlay(uid);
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
  }

  function executePlay(uid) {
    const res = Engine.playCard(run, uid);
    if (!res.ok) {
      toast(res.reason || "無法打出此牌");
      return;
    }
    fx = {
      enemyDmg: res.enemyHpDelta || 0,
      playerDmg: res.hpDelta < 0 ? Math.abs(res.hpDelta) : 0,
      shieldGain: res.blockDelta > 0 ? res.blockDelta : 0
    };
    if (res.evolved && res.evolved.length) {
      sfx("evolve");
      toast(`★ 卡牌進化：${res.evolved[0]}`, "evo");
    } else if (res.combatWon) {
      sfx("win");
      toast("突破成功！選 1 張新牌強化牌組", "win");
    } else {
      sfx("play");
    }
    saveRun();
    renderAll();
  }

  function executeEndTurn() {
    const res = Engine.endTurn(run);
    fx = { enemyDmg: 0, playerDmg: res.hpLost || 0, shieldGain: 0 };
    if (res.won) {
      sfx("win");
      toast("夥伴協戰擊破敵人！", "win");
    } else if (res.defeated) {
      sfx("lose");
    } else if (res.hpLost > 0) {
      sfx("hit");
    } else {
      sfx("click");
    }
    saveRun();
    renderAll();
  }

  function renderReward(root) {
    const counts = Engine.getDeckPillarCounts(run);
    root.innerHTML = `
      <div class="ef-plate">
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">突破成功！</span>
            <h2>選 1 張新牌加入牌組</h2>
          </div>
          <span class="ef-tag ef-tag-active">3 選 1</span>
        </div>
        <div class="pillar-summary">
          ${["P", "E", "R", "M", "A"].map(k => `<span class="stat-chip">${k} ${ML.PERMA_LABELS[k].name}: ${counts[k] || 0}</span>`).join("")}
        </div>
        <div class="reward-grid">
          ${run.rewardChoices.map(cid => {
            const def = ML.CARDS[cid];
            return `
              <button type="button" class="play-card ${cardKindClass(def)}" data-reward="${cid}">
                ${renderCardInner(def, { showInfo: false })}
                <span class="card-tip-inline">${escapeHtml(def.tip)}</span>
              </button>
            `;
          }).join("")}
        </div>
        <div class="modal-footer">
          <button id="skipRewardBtn" class="ef-btn ef-cut-btn" type="button">跳過（維持牌組精簡）</button>
        </div>
      </div>
    `;
    root.querySelectorAll("[data-reward]").forEach(btn => {
      btn.addEventListener("click", () => {
        sfx("win");
        const cid = btn.dataset.reward;
        Engine.pickReward(run, cid);
        toast(`已加入「${ML.CARDS[cid].name}」`);
        saveRun();
        renderAll();
      });
    });
    document.getElementById("skipRewardBtn").addEventListener("click", () => {
      sfx("click");
      Engine.pickReward(run, null);
      saveRun();
      renderAll();
    });
  }

  function renderEvent(root) {
    const ev = ML.EVENTS.find(e => e.id === run.currentEvent) || ML.EVENTS[0];
    root.innerHTML = `
      <div class="ef-plate">
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">❓ 隨機事件</span>
            <h2>${escapeHtml(ev.title)}</h2>
          </div>
          <span class="ef-tag">二選一</span>
        </div>
        <p style="font-size:15px;line-height:1.65;margin-bottom:12px;">${escapeHtml(ev.desc)}</p>
        <div class="option-stack">
          ${ev.options.map((o, i) => `
            <button type="button" class="choice-card" data-eopt="${i}">${escapeHtml(o.label)}</button>
          `).join("")}
        </div>
      </div>
    `;
    root.querySelectorAll("[data-eopt]").forEach(btn => {
      btn.addEventListener("click", () => {
        sfx("play");
        const note = Engine.resolveEventOption(run, Number(btn.dataset.eopt));
        toast(note || "已完成抉擇");
        saveRun();
        renderAll();
      });
    });
  }

  function renderRest(root) {
    root.innerHTML = `
      <div class="ef-plate">
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">🛌 休息點</span>
            <h2>短暫喘息</h2>
          </div>
          <span class="ef-tag ef-tag-active">REST</span>
        </div>
        <p style="font-size:15px;line-height:1.65;margin-bottom:12px;">迎戰死線風暴前，要回復體力還是精簡牌組？</p>
        <div class="option-stack">
          <button type="button" class="choice-card" data-rest="heal">❤️ 好好休息：回復 HP +14（目前 ${run.hp}/${run.maxHp}）</button>
          <button type="button" class="choice-card" data-rest="trim">🧹 整理牌組：移除 1 張基礎牌，更容易抽到核心牌</button>
        </div>
      </div>
    `;
    root.querySelectorAll("[data-rest]").forEach(btn => {
      btn.addEventListener("click", () => {
        sfx("win");
        Engine.resolveRest(run, btn.dataset.rest);
        toast(btn.dataset.rest === "heal" ? "已回復 HP +14" : "已移除 1 張基礎牌");
        saveRun();
        renderAll();
      });
    });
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
      ["P", "E", "R", "M", "A", "B"].map(k => `<span class="stat-chip">${k} ${ML.PERMA_LABELS[k].name}: ${counts[k] || 0}</span>`).join("");
    document.getElementById("deckGrid").innerHTML = run.deck
      .map(inst => {
        const def = ML.CARDS[inst.id];
        return `<div class="play-card ${cardKindClass(def)} ${def.evolved ? "evolved" : ""}" style="cursor:default;">${renderCardInner(def, { showInfo: true })}</div>`;
      })
      .join("");
    document.getElementById("deckGrid").querySelectorAll("[data-info]").forEach(el => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        openCardInfo(el.dataset.info);
      });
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
    else if (run.screen === "reward") renderReward(root);
    else if (run.screen === "event") renderEvent(root);
    else if (run.screen === "rest") renderRest(root);
    else if (run.screen === "victory") renderEnding(root, true);
    else renderEnding(root, false);
  }

  function startNewRun(seedStr) {
    fx = { enemyDmg: 0, playerDmg: 0, shieldGain: 0 };
    run = Engine.createRun(seedStr || Engine.randomSeedString());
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

    document.getElementById("startRunBtn").addEventListener("click", () => startNewRun(""));
    document.getElementById("resumeRunBtn").addEventListener("click", () => {
      document.getElementById("welcomeModal").classList.add("hidden");
      renderAll();
    });
    document.getElementById("newRunBtn").addEventListener("click", () => {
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
        if (e.key === "Escape") ["deckModal", "seedModal", "cardInfoModal"].forEach(id => document.getElementById(id).classList.add("hidden"));
        return;
      }
      if (e.key === "Escape") {
        ["deckModal", "seedModal", "cardInfoModal"].forEach(id => document.getElementById(id).classList.add("hidden"));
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
  if (run) renderTelemetry();
  registerSW();
})();
