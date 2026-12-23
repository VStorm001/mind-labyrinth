(() => {
  "use strict";

  const ML = window.ML;
  const Engine = ML.Engine;
  const SAVE_KEY = "mind_labyrinth_v1";
  const PREF_KEY = "mind_labyrinth_prefs_v1";
  const BACKUP_KEY = "mind_labyrinth_corrupt_backup";

  let prefs = loadPrefs();
  let run = loadRun();
  let selectedCardUid = null;
  let audioCtx = null;

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
      return { theme: p.theme === "dark" ? "dark" : "light", soundOn: p.soundOn !== false };
    } catch {
      return { theme: "light", soundOn: true };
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

  function toast(msg) {
    const stack = document.getElementById("toastStack");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 2200);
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
    document.getElementById("themeLabel").textContent = prefs.theme === "dark" ? "淺色" : "深色";
    document.getElementById("soundBtn").textContent = prefs.soundOn ? "🔊" : "🔇";
  }

  function renderTelemetry() {
    applyTheme();
    if (!run) return;
    document.getElementById("deckCount").textContent = String(run.deck.length);
    document.getElementById("telHp").textContent = `${run.hp}/${run.maxHp}`;
    document.getElementById("telFloor").textContent = `${String(Math.min(5, run.floor + (run.screen === "victory" ? 0 : 1))).padStart(2, "0")}/05`;
    document.getElementById("telSeed").textContent = run.seed;
    document.getElementById("telEvo").textContent = String(run.evolvedLog.length);
  }

  function cardQuestText(def) {
    if (!def.quest) return "";
    const cur = Math.min(def.quest.target, run?.stats[def.quest.stat] || 0);
    return `<span class="card-quest">${escapeHtml(def.quest.label)} ${cur}/${def.quest.target}</span>`;
  }

  function renderCardInner(def, isMini = false) {
    return `
      <div class="card-top">
        <span class="card-cost">${def.cost}</span>
        <span class="card-pillar">${escapeHtml(def.pillar)} │ ${escapeHtml(ML.PERMA_LABELS[def.pillar].name)}</span>
      </div>
      <div>
        <div class="card-name">${escapeHtml(def.name)}</div>
        <div class="card-desc">${escapeHtml(def.desc)}</div>
      </div>
      ${!isMini ? cardQuestText(def) : ""}
    `;
  }

  // ---------------------------------------------------------------------------
  // Screen renderers
  // ---------------------------------------------------------------------------
  function renderMap(root) {
    root.innerHTML = `
      <div class="ef-plate">
        <div class="plate-head">
          <div>
            <span class="ef-eyebrow">// LABYRINTH MAP │ ${escapeHtml(run.seed)}</span>
            <h2>選擇第 ${run.floor + 1} 層路徑</h2>
          </div>
          <span class="ef-tag ef-tag-active">FLOOR 0${run.floor + 1}/05</span>
        </div>
        <div class="map-floors">
          ${run.floors.map((nodes, fi) => {
            const cls = ["map-row"];
            if (fi === run.floor) cls.push("current-floor");
            if (fi < run.floor) cls.push("past-floor");
            return `
              <div class="${cls.join(" ")}">
                <span class="map-floor-k">F0${fi + 1}</span>
                <div class="map-nodes">
                  ${nodes.map(n => {
                    const visited = run.visited.includes(n.id);
                    const avail = fi === run.floor;
                    const sub = n.type === "combat" || n.type === "boss"
                      ? ML.ENEMIES[n.enemyId].name
                      : n.type === "event"
                        ? (ML.EVENTS.find(e => e.id === n.eventId)?.title || n.label)
                        : "回復餘裕或精簡牌組";
                    const tag = n.type === "boss" ? "BOSS" : n.type === "combat" ? "COMBAT" : n.type === "event" ? "EVENT" : "REST";
                    return `
                      <button type="button" class="map-node ${avail ? "available" : ""} ${visited ? "visited" : ""}" data-node="${n.id}" ${avail ? "" : "disabled"}>
                        <span class="node-type">// ${tag}${visited ? " │ 已通過" : ""}</span>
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
        selectedCardUid = null;
        Engine.enterNode(run, btn.dataset.node);
        saveRun();
        renderAll();
      });
    });
  }

  function renderCombat(root) {
    const c = run.combat;
    const eDef = ML.ENEMIES[c.enemyId];
    const intent = Engine.getEnemyIntent(c);
    const hpPct = Math.round((c.enemyHp / c.enemyMaxHp) * 100);
    const selInst = c.hand.find(x => x.uid === selectedCardUid);
    const selDef = selInst ? ML.CARDS[selInst.id] : null;

    const debuffChips = Object.entries(c.debuffs)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `<span class="stat-chip dash" title="${escapeHtml(ML.DEBUFF_INFO[k].desc)}">${escapeHtml(ML.DEBUFF_INFO[k].name)} ${v}</span>`)
      .join("");

    const powerChips = [
      c.powers.anchor > 0 ? `<span class="stat-chip ink">價值定錨 ×${c.powers.anchor}</span>` : "",
      c.powers.long > 0 ? `<span class="stat-chip ink">長期視角 ×${c.powers.long}</span>` : "",
      c.powers.focus > 0 ? `<span class="stat-chip ink">清楚取捨 ×${c.powers.focus}</span>` : ""
    ].join("");

    root.innerHTML = `
      <div class="arena" id="dropArena">
        <div class="enemy-panel">
          <div>
            <div class="enemy-name-row">
              <span class="ef-tag">${escapeHtml(eDef.tag)}</span>
              <h2>${escapeHtml(c.enemyName)}</h2>
            </div>
            <p class="enemy-desc">${escapeHtml(eDef.desc)}</p>
          </div>
          <div class="intent-box">
            <span>NEXT INTENT</span>
            ${escapeHtml(intent.label)}
          </div>
          <div class="hp-bar-wrap">
            <div class="hp-track"><div class="hp-fill" style="width:${hpPct}%"></div></div>
            <span class="hp-text">${c.enemyHp}/${c.enemyMaxHp}</span>
          </div>
        </div>

        <div class="player-strip">
          <div class="p-badges">
            <span class="stat-chip signal">精力 ${c.energy}/${c.maxEnergy + c.powers.focus}</span>
            <span class="stat-chip">緩衝 ${c.block}</span>
            <span class="stat-chip ${c.combo >= 2 ? "signal" : ""}">連段 ${c.combo}</span>
            ${c.ally ? `<span class="stat-chip ink">夥伴 ${escapeHtml(c.ally.name)} (${c.ally.turns}T)</span>` : ""}
            ${debuffChips}
            ${powerChips}
          </div>
          <span class="pile-info">回合 ${String(c.turn).padStart(2, "0")} │ 抽 ${c.drawPile.length} │ 棄 ${c.discardPile.length}</span>
        </div>

        <div class="combat-log">${escapeHtml(run.lastLog[0] || "選擇手牌或拖曳至此打出")}</div>

        ${selDef ? `
          <div class="selected-bar">
            <div class="selected-copy">
              <strong>${escapeHtml(selDef.name)}（${selDef.cost} 費）— ${escapeHtml(selDef.desc)}</strong>
              <span class="selected-tip">原理：${escapeHtml(selDef.tip)}</span>
            </div>
            <div style="display:flex;gap:6px;">
              <button id="cancelSelBtn" class="ef-btn ef-cut-btn" type="button">取消</button>
              <button id="confirmPlayBtn" class="ef-btn ef-btn-primary ef-cut-btn" type="button" ${c.energy < selDef.cost ? "disabled" : ""}>打出</button>
            </div>
          </div>
        ` : ""}

        <div class="hand-grid" id="handGrid">
          ${c.hand.map((inst, idx) => {
            const def = ML.CARDS[inst.id];
            const playable = c.energy >= def.cost;
            const isSel = inst.uid === selectedCardUid;
            return `
              <button type="button"
                class="play-card ${isSel ? "selected" : ""} ${playable ? "" : "unplayable"} ${def.evolved ? "evolved" : ""}"
                data-uid="${inst.uid}"
                draggable="${playable ? "true" : "false"}"
                aria-label="第 ${idx + 1} 張：${escapeHtml(def.name)}，${def.cost} 費，${escapeHtml(def.desc)}"
              >
                ${renderCardInner(def)}
              </button>
            `;
          }).join("")}
        </div>

        <div class="turn-bar">
          <span class="pile-info">手機：點選兩次出牌 │ 電腦：點擊／拖曳至此區／鍵盤 1–8、E 結束回合</span>
          <button id="endTurnBtn" class="ef-btn ef-btn-primary ef-cut-btn" type="button">結束回合 →</button>
        </div>
      </div>
    `;

    // Card click / tap-twice-to-play + desktop drag
    root.querySelectorAll("[data-uid]").forEach(btn => {
      const uid = btn.dataset.uid;
      btn.addEventListener("click", () => {
        const inst = run.combat?.hand.find(x => x.uid === uid);
        if (!inst) return;
        const def = ML.CARDS[inst.id];
        if (run.combat.energy < def.cost) {
          toast("當日精力不足，可先結束回合。");
          sfx("hit");
          return;
        }
        if (selectedCardUid === uid) {
          executePlay(uid);
        } else {
          selectedCardUid = uid;
          sfx("click");
          renderAll();
        }
      });

      btn.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", uid);
        selectedCardUid = uid;
      });
    });

    const arena = document.getElementById("dropArena");
    arena.addEventListener("dragover", (e) => {
      e.preventDefault();
      arena.classList.add("drag-over");
    });
    arena.addEventListener("dragleave", () => arena.classList.remove("drag-over"));
    arena.addEventListener("drop", (e) => {
      e.preventDefault();
      arena.classList.remove("drag-over");
      const uid = e.dataTransfer.getData("text/plain");
      if (uid) executePlay(uid);
    });

    document.getElementById("cancelSelBtn")?.addEventListener("click", () => {
      selectedCardUid = null;
      renderAll();
    });
    document.getElementById("confirmPlayBtn")?.addEventListener("click", () => {
      if (selectedCardUid) executePlay(selectedCardUid);
    });
    document.getElementById("endTurnBtn")?.addEventListener("click", executeEndTurn);
  }

  function executePlay(uid) {
    const res = Engine.playCard(run, uid);
    if (!res.ok) {
      toast(res.reason || "無法打出此牌");
      return;
    }
    selectedCardUid = null;
    if (res.evolved && res.evolved.length) {
      sfx("evolve");
      toast(`卡牌進化：${res.evolved[0]}`);
    } else if (res.combatWon) {
      sfx("win");
      toast("壓力節點已突破！");
    } else {
      sfx("play");
    }
    saveRun();
    renderAll();
  }

  function executeEndTurn() {
    selectedCardUid = null;
    const beforeHp = run.hp;
    const res = Engine.endTurn(run);
    if (res.won) {
      sfx("win");
      toast("夥伴協助突破壓力節點！");
    } else if (res.defeated) {
      sfx("lose");
    } else if (run.hp < beforeHp) {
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
            <span class="ef-eyebrow">// NODE CLEARED │ REWARD</span>
            <h2>突破成功！選擇 1 張新牌加入牌組</h2>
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
              <button type="button" class="play-card" data-reward="${cid}">
                ${renderCardInner(def)}
                <span class="selected-tip">${escapeHtml(def.tip)}</span>
              </button>
            `;
          }).join("")}
        </div>
        <div class="modal-footer">
          <button id="skipRewardBtn" class="ef-btn ef-cut-btn" type="button">跳過（維持精簡牌組）</button>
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
            <span class="ef-eyebrow">// RANDOM EVENT</span>
            <h2>${escapeHtml(ev.title)}</h2>
          </div>
          <span class="ef-tag">抉擇</span>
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
            <span class="ef-eyebrow">// RECOVERY NODE</span>
            <h2>短暫喘息</h2>
          </div>
          <span class="ef-tag ef-tag-active">REST</span>
        </div>
        <p style="font-size:15px;line-height:1.65;margin-bottom:12px;">在迎戰死線風暴前，你要怎麼運用這段休息空檔？</p>
        <div class="option-stack">
          <button type="button" class="choice-card" data-rest="heal">好好休息：回復心理餘裕 +14（目前 ${run.hp}/${run.maxHp}）</button>
          <button type="button" class="choice-card" data-rest="trim">整理習慣：移除 1 張基礎牌，提高核心牌抽牌率</button>
        </div>
      </div>
    `;
    root.querySelectorAll("[data-rest]").forEach(btn => {
      btn.addEventListener("click", () => {
        sfx("win");
        Engine.resolveRest(run, btn.dataset.rest);
        toast(btn.dataset.rest === "heal" ? "已回復心理餘裕 +14" : "已精簡 1 張基礎牌");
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
            <span class="ef-eyebrow">// ${isWin ? "LABYRINTH CLEARED" : "RUN ENDED"} │ ${escapeHtml(run.seed)}</span>
            <h2>${isWin ? "已突破死線風暴" : "心理餘裕已耗盡"}</h2>
          </div>
          <span class="ef-tag ${isWin ? "ef-tag-active" : ""}">${isWin ? "CLEAR" : "RETRY"}</span>
        </div>
        <div class="ef-tri-strip" aria-hidden="true" style="margin-bottom:12px;"><span></span><span></span><span></span></div>
        <div class="ef-notice">
          <strong>本局構築傾向：${mainPillar} ${escapeHtml(ML.PERMA_LABELS[mainPillar].name)}</strong>
          <p>擊破壓力節點：${run.stats.wins} │ 淨化負面：${run.stats.cleansed} 層 │ 夥伴協戰：${run.stats.alliesUsed} 次 │ 啟動 M 核心：${run.stats.powersPlayed} 次</p>
          <p>卡牌進化紀錄：${run.evolvedLog.length ? escapeHtml(run.evolvedLog.join("、")) : "尚未達成進化條件"}</p>
        </div>
        <div class="pillar-summary" style="margin-top:12px;">
          ${["P", "E", "R", "M", "A"].map(k => `<span class="stat-chip">${k}: ${counts[k] || 0}</span>`).join("")}
        </div>
        <div class="modal-footer">
          <button id="sameSeedRetryBtn" class="ef-btn ef-cut-btn" type="button">用同種子再挑戰</button>
          <button id="newSeedBtn" class="ef-btn ef-btn-primary ef-cut-btn" type="button">開啟新迷宮 →</button>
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
        return `<div class="play-card ${def.evolved ? "evolved" : ""}" style="cursor:default;">${renderCardInner(def)}</div>`;
      })
      .join("");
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
    selectedCardUid = null;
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
        if (e.key === "Escape") ["deckModal", "seedModal"].forEach(id => document.getElementById(id).classList.add("hidden"));
        return;
      }
      if (e.key === "Escape") {
        selectedCardUid = null;
        ["deckModal", "seedModal"].forEach(id => document.getElementById(id).classList.add("hidden"));
        renderAll();
      } else if (e.key === "m" || e.key === "M") {
        prefs.soundOn = !prefs.soundOn;
        savePrefs();
        applyTheme();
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
