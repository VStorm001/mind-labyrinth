(() => {
  "use strict";

  const ML = (window.ML = window.ML || {});

  // ---------------------------------------------------------------------------
  // Deterministic Seeded PRNG (Mulberry32)
  // ---------------------------------------------------------------------------
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || "MAZE");
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function makeRng(seedNum) {
    let a = seedNum >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function randomSeedString() {
    const n = 1000 + Math.floor(Math.random() * 9000);
    return `MAZE-${n}`;
  }

  // ---------------------------------------------------------------------------
  // Run creation & 5-floor branching maze
  // ---------------------------------------------------------------------------
  function createRun(seedInput, starterId = "cleanse") {
    const seed = String(seedInput || randomSeedString()).trim().toUpperCase().slice(0, 14) || randomSeedString();
    const rng = makeRng(hashSeed(seed));
    const enemyPool = shuffle(["rumination", "notif", "compare", "dump"], rng);
    const eventPool = shuffle(ML.EVENTS.map(e => e.id), rng);

    const floors = [
      [{ id: "f1a", type: "combat", enemyId: enemyPool[0], label: "壓力遭遇" }],
      [
        { id: "f2a", type: "combat", enemyId: enemyPool[1], label: "壓力遭遇" },
        { id: "f2b", type: "event", eventId: eventPool[0], label: "互助事件" }
      ],
      [
        { id: "f3a", type: "combat", enemyId: enemyPool[2], label: "壓力遭遇" },
        { id: "f3b", type: "rest", label: "短暫喘息" }
      ],
      [
        { id: "f4a", type: "event", eventId: eventPool[1], label: "價值抉擇" },
        { id: "f4b", type: "combat", enemyId: enemyPool[3], label: "進階壓力" }
      ],
      [{ id: "f5a", type: "boss", enemyId: "boss_deadline", label: "死線風暴" }]
    ];

    const starter = ML.STARTER_DECKS?.[starterId]?.cards || ML.STARTER_DECK;
    let nextUid = 1;
    const deck = starter.map(cid => ({ uid: `c${nextUid++}`, id: cid }));

    return {
      v: 1,
      seed,
      starterId: ML.STARTER_DECKS?.[starterId] ? starterId : "cleanse",
      rngState: hashSeed(seed) ^ 0x9e3779b9,
      nextUid,
      screen: "map", // "map" | "combat" | "reward" | "post_event" | "event" | "rest" | "victory" | "defeat" | "tutorial_done"
      floor: 0,      // next floor index to choose (0..4)
      visited: [],   // chosen node ids
      floors,
      hp: 40,
      maxHp: 40,
      deck,
      stats: { comboPlays: 0, cleansed: 0, wins: 0, powersPlayed: 0, alliesUsed: 0 },
      evolvedLog: [],
      rewardChoices: [],
      currentEvent: null,
      difficulty: "normal",
      pendingDebuffs: { ruminate: 0, distract: 0, critic: 0 },
      pendingPostEvent: false,
      combat: null,
      lastLog: []
    };
  }

  function createTutorialRun() {
    const r = createRun("TUT-01", "cleanse");
    r.isTutorial = true;
    let uid = 100;
    const handCards = ["e_minstep", "base_buf", "p_attr", "r_ask", "p_breathe"];
    const drawCardsList = ["base_push", "e_channel", "p_notice", "base_buf", "base_push"];
    r.deck = [...handCards, ...drawCardsList].map(id => ({ uid: `t${uid++}`, id }));
    r.combat = {
      enemyId: "tutorial_dummy",
      enemyName: ML.ENEMIES.tutorial_dummy.name,
      enemyHp: 22,
      enemyMaxHp: 22,
      enemyStr: 0,
      intentIdx: 0,
      turn: 1,
      energy: 3,
      maxEnergy: 3,
      block: 0,
      combo: 0,
      debuffs: { ruminate: 1, distract: 1, critic: 0 },
      ally: null,
      powers: { anchor: 0, long: 0, focus: 0, clarity: 0 },
      drawPile: drawCardsList.map((id, i) => ({ uid: `td${i}`, id })),
      hand: handCards.map((id, i) => ({ uid: `th${i}`, id })),
      discardPile: [],
      exhaustPile: [],
      turnEvents: []
    };
    r.screen = "combat";
    r.lastLog = ["教學關卡開始！先點「具體歸因」或「拉回此刻」體驗清負面，再打「切入最小步」與「開口求助」"];
    return r;
  }

  function nextRand(run) {
    const rng = makeRng(run.rngState);
    const val = rng();
    run.rngState = (run.rngState + 0x9e3779b9) >>> 0;
    return val;
  }

  function getRunRng(run) {
    return () => nextRand(run);
  }

  function getCardDef(cardInstance) {
    return ML.CARDS[cardInstance.id];
  }

  function addCardToDeck(run, cardId) {
    if (!ML.CARDS[cardId]) return null;
    const inst = { uid: `c${run.nextUid++}`, id: cardId };
    run.deck.push(inst);
    return inst;
  }

  function checkEvolutions(run) {
    const newly = [];
    const checkList = (arr) => {
      if (!arr) return;
      for (const inst of arr) {
        const def = ML.CARDS[inst.id];
        if (def && def.quest) {
          const val = run.stats[def.quest.stat] || 0;
          if (val >= def.quest.target) {
            const oldName = def.name;
            inst.id = def.quest.evolveTo;
            const newName = ML.CARDS[inst.id].name;
            newly.push(`${oldName} → ${newName}`);
          }
        }
      }
    };
    checkList(run.deck);
    if (run.combat) {
      checkList(run.combat.hand);
      checkList(run.combat.drawPile);
      checkList(run.combat.discardPile);
      checkList(run.combat.exhaustPile);
    }
    for (const msg of newly) {
      if (!run.evolvedLog.includes(msg)) run.evolvedLog.push(msg);
    }
    return newly;
  }

  // ---------------------------------------------------------------------------
  // Combat engine
  // ---------------------------------------------------------------------------
  function drawCards(run, count) {
    const c = run.combat;
    const rng = getRunRng(run);
    for (let i = 0; i < count; i++) {
      if (c.hand.length >= 8) break;
      if (c.drawPile.length === 0) {
        if (c.discardPile.length === 0) break;
        c.drawPile = shuffle(c.discardPile, rng);
        c.discardPile = [];
      }
      c.hand.push(c.drawPile.pop());
    }
  }

  function pushLog(run, msg) {
    run.lastLog.unshift(msg);
    if (run.lastLog.length > 5) run.lastLog.pop();
  }

  function startCombat(run, enemyId, opts = {}) {
    const eDef = ML.ENEMIES[enemyId] || ML.ENEMIES.rumination;
    const diff = ML.DIFFICULTIES?.[opts.difficulty || run.difficulty] || { hpMult: 1, strBonus: 0 };
    const rng = getRunRng(run);
    const drawPile = shuffle(run.deck.map(x => ({ ...x })), rng);
    const maxHp = typeof opts.enemyMaxHp === "number" && opts.enemyMaxHp > 0
      ? opts.enemyMaxHp
      : Math.round(eDef.maxHp * (diff.hpMult || 1));
    const curHp = typeof opts.enemyHp === "number" ? Math.max(0, Math.min(maxHp, opts.enemyHp)) : maxHp;
    const pd = run.pendingDebuffs || {};
    const startDebuffs = {
      ruminate: pd.ruminate || 0,
      distract: pd.distract || 0,
      critic: pd.critic || 0
    };
    run.pendingDebuffs = { ruminate: 0, distract: 0, critic: 0 };
    run.combat = {
      enemyId: eDef.id,
      enemyName: eDef.name,
      enemyHp: curHp,
      enemyMaxHp: maxHp,
      enemyStr: typeof opts.enemyStr === "number" ? opts.enemyStr : (diff.strBonus || 0),
      intentIdx: opts.intentIdx || 0,
      turn: 1,
      energy: 3,
      maxEnergy: 3,
      block: 0,
      combo: 0,
      debuffs: startDebuffs,
      ally: null, // { name, turns, dmg, block, cleanseCritic }
      powers: { anchor: 0, long: 0, focus: 0, clarity: 0 },
      drawPile,
      hand: [],
      discardPile: [],
      exhaustPile: [],
      turnEvents: []
    };
    run.screen = "combat";
    run.lastLog = [`遭遇「${eDef.name}」${diff.strBonus > 0 ? `（${diff.name}難度）` : ""}`];
    drawCards(run, 5);
    return run;
  }

  function applySupportBuff(run, kind, amount = 0) {
    const c = run.combat;
    if (!c) return "";
    if (kind === "shield" || kind === "team_shield" || kind === "acr") {
      const add = Math.max(0, amount || 4);
      c.block += add;
      return `護盾 +${add}`;
    }
    if (kind === "cleanse") {
      const cl = cleanseDebuffs(run, Math.max(1, amount || 1));
      return cl > 0 ? `淨化 ${cl} 層負面` : "目前無負面狀態";
    }
    if (kind === "heal") {
      const add = Math.max(0, amount || 4);
      const wasDown = run.hp <= 0 || run.screen === "defeat";
      const before = run.hp;
      run.hp = Math.min(run.maxHp, Math.max(0, run.hp) + add);
      const real = run.hp - before;
      if (wasDown && run.hp > 0 && c.enemyHp > 0) {
        run.screen = "combat";
        return `隊友救起復活！HP +${real}`;
      }
      return real > 0 ? `回復 HP +${real}` : "HP 已滿";
    }
    if (kind === "draw") {
      drawCards(run, Math.max(1, amount || 1));
      return `抽 ${Math.max(1, amount || 1)} 張牌`;
    }
    return "";
  }

  function dealProgress(run, baseAmount) {
    const c = run.combat;
    let amt = baseAmount;
    if (c.debuffs.critic > 0) {
      amt = Math.floor(amt * 0.7);
      c.debuffs.critic = Math.max(0, c.debuffs.critic - 1);
    }
    c.enemyHp = Math.max(0, c.enemyHp - amt);
    return amt;
  }

  function cleanseDebuffs(run, maxLayers) {
    const c = run.combat;
    let removed = 0;
    for (const k of ["ruminate", "distract", "critic"]) {
      while (removed < maxLayers && c.debuffs[k] > 0) {
        c.debuffs[k] -= 1;
        removed += 1;
      }
    }
    if (removed > 0) {
      run.stats.cleansed += removed;
      if (c.powers.long > 0) {
        const bonus = 4 * c.powers.long * removed;
        c.enemyHp = Math.max(0, c.enemyHp - bonus);
        pushLog(run, `長期視角：淨化額外攻擊 ${bonus}`);
      }
    }
    return removed;
  }

  function triggerAlly(run, times = 1) {
    const c = run.combat;
    if (!c.ally) return 0;
    let totalDmg = 0;
    for (let i = 0; i < times; i++) {
      if (c.ally.dmg > 0) {
        totalDmg += dealProgress(run, c.ally.dmg);
      }
      if (c.ally.block > 0) {
        c.block += c.ally.block;
      }
      if (c.ally.cleanseCritic && c.debuffs.critic > 0) {
        c.debuffs.critic = Math.max(0, c.debuffs.critic - 1);
        run.stats.cleansed += 1;
      }
      if (c.powers.long > 0) {
        const b = 4 * c.powers.long;
        c.enemyHp = Math.max(0, c.enemyHp - b);
        totalDmg += b;
      }
      run.stats.alliesUsed += 1;
    }
    return totalDmg;
  }

  function getEnemyIntent(combat) {
    const eDef = ML.ENEMIES[combat.enemyId];
    const base = eDef.intents[combat.intentIdx % eDef.intents.length];
    if (base.type === "attack") {
      const dmg = base.dmg + combat.enemyStr;
      return { ...base, dmg, totalDmg: dmg, label: `攻擊 ${dmg}` };
    }
    if (base.type === "multiAttack") {
      const dmg = base.dmg + combat.enemyStr;
      return { ...base, dmg, totalDmg: dmg * base.hits, label: `連擊 ${dmg}×${base.hits}` };
    }
    if (base.type === "debuffAttack") {
      const dmg = base.dmg + combat.enemyStr;
      return { ...base, dmg, totalDmg: dmg, label: `攻擊 ${dmg} ＋ ${ML.DEBUFF_INFO[base.debuff].name} ${base.stacks}` };
    }
    return { ...base, totalDmg: 0 };
  }

  function previewIncoming(combat) {
    const intent = getEnemyIntent(combat);
    const allyBlock = combat.ally ? combat.ally.block : 0;
    const allyDmg = combat.ally ? combat.ally.dmg + (combat.powers.long * 4) : 0;
    const allyKills = combat.ally && allyDmg >= combat.enemyHp;
    const effectiveBlock = combat.block + allyBlock;
    const rawDmg = allyKills ? 0 : intent.totalDmg;
    const netDmg = Math.max(0, rawDmg - effectiveBlock);
    return {
      intent,
      rawDmg,
      effectiveBlock,
      allyBlock,
      allyKills: Boolean(allyKills),
      netDmg,
      debuffName: intent.debuff ? ML.DEBUFF_INFO[intent.debuff].name : null,
      debuffStacks: intent.stacks || 0
    };
  }

  function playCard(run, cardUid) {
    const c = run.combat;
    if (!c || run.screen !== "combat") return { ok: false, reason: "非戰鬥狀態" };
    const handIdx = c.hand.findIndex(x => x.uid === cardUid);
    if (handIdx === -1) return { ok: false, reason: "找不到手牌" };
    const inst = c.hand[handIdx];
    const def = ML.CARDS[inst.id];
    if (!def) return { ok: false, reason: "無效卡牌" };
    if (c.energy < def.cost) return { ok: false, reason: "能量不足" };

    const beforeEnemyHp = c.enemyHp;
    const beforeBlock = c.block;
    const beforeHp = run.hp;

    c.energy -= def.cost;
    c.hand.splice(handIdx, 1);

    if (c.combo >= 2) run.stats.comboPlays += 1;
    const intent = getEnemyIntent(c);
    const hasDebuff = c.debuffs.ruminate > 0 || c.debuffs.distract > 0 || c.debuffs.critic > 0;
    let summary = `${def.name}`;

    switch (def.id) {
      case "base_push": {
        const d = dealProgress(run, 6);
        summary += `：攻擊 ${d}`;
        break;
      }
      case "base_buf":
        c.block += 6;
        summary += "：護盾 +6";
        break;
      case "p_breathe": {
        const had = c.debuffs.distract;
        c.debuffs.distract = 0;
        if (had > 0) run.stats.cleansed += had;
        drawCards(run, 1);
        summary += had > 0 ? `：清除分心，抽 1` : "：抽 1";
        break;
      }
      case "p_notice":
        drawCards(run, 2);
        if (hasDebuff) c.block += 4;
        summary += hasDebuff ? "：抽 2，護盾 +4" : "：抽 2";
        break;
      case "p_attr": {
        const cl = cleanseDebuffs(run, 2);
        c.block += 6;
        summary += cl > 0 ? `：淨化 ${cl} 層，護盾 +6` : "：護盾 +6";
        break;
      }
      case "p_savor":
        c.block += 8;
        run.hp = Math.min(run.maxHp, run.hp + 4);
        drawCards(run, 1);
        summary += "：護盾 +8，HP +4，抽 1";
        break;
      case "e_minstep": {
        const d = dealProgress(run, 5);
        c.combo += 1;
        summary += `：攻擊 ${d}，連段 +1`;
        break;
      }
      case "e_channel": {
        const d = dealProgress(run, 5 + c.combo * 2);
        if (c.combo >= 2) drawCards(run, 1);
        summary += `：攻擊 ${d}${c.combo >= 2 ? "，抽 1" : ""}`;
        break;
      }
      case "e_protect":
        c.block += 6;
        c.combo += 1;
        if (c.debuffs.distract > 0) {
          c.debuffs.distract -= 1;
          run.stats.cleansed += 1;
        }
        summary += "：護盾 +6，連段 +1";
        break;
      case "e_chain":
        if (c.combo >= 1) {
          c.energy += 1;
          c.combo += 1;
          summary += "：能量 +1，連段 +1";
        } else {
          summary += "：連段未達 1，無額外效果";
        }
        break;
      case "r_ask":
        c.ally = { name: "組員", turns: 2, dmg: 4, block: 0, cleanseCritic: true };
        summary += "：召喚組員（2 回合）";
        break;
      case "r_acr": {
        c.block += 5;
        if (c.ally) {
          c.ally.turns += 1;
          const ad = triggerAlly(run, 2);
          summary += `：護盾 +5，夥伴觸發 ×2（攻擊 +${ad}）`;
        } else {
          summary += "：護盾 +5";
        }
        break;
      }
      case "r_boundary": {
        c.block += 8;
        if (intent.type === "debuffAttack" || intent.type === "debuff") {
          const d = dealProgress(run, 5);
          summary += `：護盾 +8，反擊 ${d}`;
        } else {
          summary += "：護盾 +8";
        }
        break;
      }
      case "r_mentor":
        drawCards(run, 1);
        c.ally = { name: "前輩", turns: 2, dmg: 3, block: 4, cleanseCritic: false };
        summary += "：抽 1，召喚前輩（2 回合）";
        break;
      case "m_anchor":
        c.powers.anchor += 1;
        run.stats.powersPlayed += 1;
        summary += "：常駐啟動（每回合護盾+4、連段+1）";
        break;
      case "m_long":
        c.powers.long += 1;
        run.stats.powersPlayed += 1;
        summary += "：常駐啟動（淨化/夥伴額外攻擊+4）";
        break;
      case "m_focus":
        c.powers.focus += 1;
        c.block += 4;
        run.stats.powersPlayed += 1;
        summary += "：護盾 +4，常駐抽牌+1、能量+1";
        break;
      case "a_draft": {
        const d = dealProgress(run, 6);
        summary += `：攻擊 ${d}`;
        break;
      }
      case "a_draft_plus": {
        const d = dealProgress(run, 11);
        c.combo += 1;
        drawCards(run, 1);
        summary += `：攻擊 ${d}，連段 +1，抽 1`;
        break;
      }
      case "a_habit":
        c.block += 6;
        summary += "：護盾 +6";
        break;
      case "a_habit_plus": {
        c.block += 10;
        const cl = cleanseDebuffs(run, 1);
        const d = dealProgress(run, 3);
        summary += `：護盾 +10，淨化 ${cl}，攻擊 ${d}`;
        break;
      }
      case "a_break": {
        drawCards(run, 1);
        const d = dealProgress(run, 3);
        summary += `：抽 1，攻擊 ${d}`;
        break;
      }
      case "a_break_plus":
        drawCards(run, 2);
        c.energy += 1;
        summary += "：抽 2，能量 +1";
        break;
      case "epic_flow":
        c.energy += 2;
        drawCards(run, 3);
        c.combo += 2;
        summary += "：能量 +2，抽 3，連段 +2";
        break;
      case "epic_unity": {
        c.block += 12;
        const cl = cleanseDebuffs(run, 2);
        summary += `：護盾 +12，淨化 ${cl} 層`;
        break;
      }
      case "epic_clarity":
        c.powers.clarity = (c.powers.clarity || 0) + 1;
        run.stats.powersPlayed += 1;
        summary += "：常駐啟動（每回合攻擊4、護盾+4、抽1）";
        break;
    }

    // 每次打出非基礎牌都會增加連段（E 類效果明顯）
    if (def.pillar !== "B" && def.id !== "e_minstep" && def.id !== "e_protect" && def.id !== "e_chain" && def.id !== "a_draft_plus") {
      c.combo += 1;
    }

    if (def.exhaust || def.type === "power") {
      c.exhaustPile.push(inst);
    } else {
      c.discardPile.push(inst);
    }

    const evolved = checkEvolutions(run);
    pushLog(run, summary);

    const enemyHpDelta = beforeEnemyHp - c.enemyHp;
    const blockDelta = c.block - beforeBlock;
    const hpDelta = run.hp - beforeHp;

    let combatWon = false;
    if (c.enemyHp <= 0) {
      combatWon = true;
      finishCombatVictory(run);
    }
    return { ok: true, summary, evolved, combatWon, enemyHpDelta, blockDelta, hpDelta };
  }

  function finishCombatVictory(run, opts = {}) {
    if (run.isTutorial || ML.ENEMIES[run.combat.enemyId]?.isTutorial) {
      run.combat = null;
      run.screen = "tutorial_done";
      run.rewardChoices = [];
      run.pendingPostEvent = false;
      return [];
    }
    const isBoss = ML.ENEMIES[run.combat.enemyId]?.isBoss;
    const diff = ML.DIFFICULTIES?.[run.difficulty] || { epicChance: 0.08, postHeal: 0 };
    run.stats.wins += 1;
    const evolved = checkEvolutions(run);
    if (diff.postHeal > 0) {
      run.hp = Math.min(run.maxHp, run.hp + diff.postHeal);
    }
    run.combat = null;
    run.floor += 1;
    if (isBoss) {
      run.screen = "victory";
      run.rewardChoices = [];
      run.pendingPostEvent = false;
    } else {
      const rng = getRunRng(run);
      const picks = shuffle(ML.REWARD_POOL, rng).slice(0, 3);
      if (Array.isArray(ML.EPIC_POOL) && ML.EPIC_POOL.length && rng() < (diff.epicChance || 0)) {
        const epicCard = ML.EPIC_POOL[Math.floor(rng() * ML.EPIC_POOL.length)];
        picks[0] = epicCard;
      }
      run.rewardChoices = picks;
      run.pendingPostEvent = opts.withPostEvent !== false;
      run.screen = "reward";
    }
    return evolved;
  }

  function applyDamageToPlayer(run, dmg) {
    const c = run.combat;
    const absorbed = Math.min(c.block, dmg);
    c.block -= absorbed;
    const rem = dmg - absorbed;
    if (rem > 0) run.hp = Math.max(0, run.hp - rem);
    return rem;
  }

  function endTurn(run) {
    const c = run.combat;
    if (!c || run.screen !== "combat") return { ok: false };
    const beforeHp = run.hp;

    // 1. 夥伴回合結束協戰
    if (c.ally) {
      const ad = triggerAlly(run, 1);
      pushLog(run, `${c.ally.name}協戰（攻擊 ${ad}）`);
      c.ally.turns -= 1;
      if (c.ally.turns <= 0) c.ally = null;
      if (c.enemyHp <= 0) {
        finishCombatVictory(run);
        return { ok: true, won: true, hpLost: 0 };
      }
    }

    // 2. 敵方行動
    const intent = getEnemyIntent(c);
    if (intent.type === "attack") {
      const taken = applyDamageToPlayer(run, intent.dmg);
      pushLog(run, `${c.enemyName}：造成 ${taken} 傷害（擋下 ${intent.dmg - taken}）`);
    } else if (intent.type === "multiAttack") {
      let totalTaken = 0;
      for (let h = 0; h < intent.hits; h++) {
        totalTaken += applyDamageToPlayer(run, intent.dmg);
      }
      pushLog(run, `${c.enemyName} 連擊：共受 ${totalTaken} 傷害`);
    } else if (intent.type === "debuffAttack") {
      const taken = applyDamageToPlayer(run, intent.dmg);
      c.debuffs[intent.debuff] += intent.stacks;
      pushLog(run, `${c.enemyName}：受 ${taken} 傷害，附加${ML.DEBUFF_INFO[intent.debuff].name}`);
    } else if (intent.type === "debuff") {
      c.debuffs[intent.debuff] += intent.stacks;
      pushLog(run, `${c.enemyName}：附加${ML.DEBUFF_INFO[intent.debuff].name} ${intent.stacks}`);
    } else if (intent.type === "buff") {
      c.enemyStr += intent.amount;
      pushLog(run, `${c.enemyName} 強化（攻擊 +${intent.amount}）`);
    }
    c.intentIdx += 1;

    if (run.hp <= 0) {
      run.screen = "defeat";
      return { ok: true, defeated: true, hpLost: beforeHp };
    }

    // 3. 進入玩家下一回合
    c.turn += 1;
    c.discardPile.push(...c.hand);
    c.hand = [];
    const clarity = c.powers.clarity || 0;
    c.block = c.powers.anchor * 4 + clarity * 4;
    c.combo = c.powers.anchor;
    c.energy = c.maxEnergy + c.powers.focus;
    if (clarity > 0) {
      const cd = dealProgress(run, clarity * 4);
      pushLog(run, `頓悟時刻：自動攻擊 ${cd}、護盾 +${clarity * 4}`);
      if (c.enemyHp <= 0) {
        finishCombatVictory(run);
        return { ok: true, won: true, hpLost: Math.max(0, beforeHp - run.hp) };
      }
    }

    // 反芻回合開始扣血
    if (c.debuffs.ruminate > 0) {
      const rDmg = c.debuffs.ruminate;
      run.hp = Math.max(0, run.hp - rDmg);
      c.debuffs.ruminate -= 1;
      pushLog(run, `反芻扣 ${rDmg} HP`);
      if (run.hp <= 0) {
        run.screen = "defeat";
        return { ok: true, defeated: true, hpLost: beforeHp };
      }
    }

    let drawCount = 5 + c.powers.focus + clarity;
    if (c.debuffs.distract > 0) {
      drawCount = Math.max(3, drawCount - 1);
      c.debuffs.distract -= 1;
    }
    drawCards(run, drawCount);
    checkEvolutions(run);
    return { ok: true, hpLost: Math.max(0, beforeHp - run.hp) };
  }

  function enterNode(run, nodeId) {
    const floorNodes = run.floors[run.floor] || [];
    const node = floorNodes.find(n => n.id === nodeId);
    if (!node) return false;
    run.visited.push(node.id);
    if (node.type === "combat" || node.type === "boss") {
      startCombat(run, node.enemyId);
    } else if (node.type === "event") {
      run.currentEvent = node.eventId;
      run.screen = "event";
    } else if (node.type === "rest") {
      run.screen = "rest";
    }
    return true;
  }

  function applyEventEffect(run, ef, notes) {
    if (ef.heal) {
      run.hp = Math.min(run.maxHp, run.hp + ef.heal);
      notes.push(`HP +${ef.heal}`);
    }
    if (ef.dmg) {
      run.hp = Math.max(1, run.hp - ef.dmg);
      notes.push(`HP −${ef.dmg}`);
    }
    if (ef.addEpic && Array.isArray(ML.EPIC_POOL) && ML.EPIC_POOL.length) {
      const pick = ML.EPIC_POOL[Math.floor(nextRand(run) * ML.EPIC_POOL.length)];
      addCardToDeck(run, pick);
      notes.push(`大成功！獲得稀有牌「${ML.CARDS[pick].name}」`);
    }
    if (ef.debuff) {
      run.pendingDebuffs = run.pendingDebuffs || { ruminate: 0, distract: 0, critic: 0 };
      for (const [k, v] of Object.entries(ef.debuff)) {
        run.pendingDebuffs[k] = (run.pendingDebuffs[k] || 0) + v;
        const dname = ML.DEBUFF_INFO[k]?.name || k;
        notes.push(`下戰帶 ${dname} ${v}`);
      }
    }
    if (ef.addCard) {
      addCardToDeck(run, ef.addCard);
      notes.push(`獲得「${ML.CARDS[ef.addCard].name}」`);
    }
    if (ef.addRandomPillar) {
      const pool = ML.REWARD_POOL.filter(id => ML.CARDS[id].pillar === ef.addRandomPillar);
      if (pool.length) {
        const pick = pool[Math.floor(nextRand(run) * pool.length)];
        addCardToDeck(run, pick);
        notes.push(`獲得「${ML.CARDS[pick].name}」`);
      }
    }
    if (ef.trimStarter) {
      const idx = run.deck.findIndex(c => c.id === "base_push" || c.id === "base_buf");
      if (idx !== -1) {
        const removed = run.deck.splice(idx, 1)[0];
        notes.push(`移除「${ML.CARDS[removed.id].name}」`);
      }
    }
  }

  function resolveEventOption(run, optIdx, opts = {}) {
    const ev = ML.EVENTS.find(e => e.id === run.currentEvent);
    const opt = ev?.options[optIdx];
    if (!opt) return "";
    const ef = opt.effect || {};
    const notes = [];
    if (ef.risk) {
      const win = nextRand(run) < (ef.risk.chance || 0.5);
      applyEventEffect(run, win ? (ef.risk.good || {}) : (ef.risk.bad || {}), notes);
      if (!win && notes.length === 0) notes.push("運氣不佳，未獲得獎勵");
    } else {
      applyEventEffect(run, ef, notes);
    }
    run.currentEvent = null;
    if (opts.advanceFloor !== false) {
      run.floor += 1;
    }
    if (!opts.stayOnScreen) {
      run.screen = "map";
    }
    return notes.join("、");
  }

  function resolveRest(run, choice, opts = {}) {
    if (choice === "heal") {
      const amt = 14;
      run.hp = Math.min(run.maxHp, run.hp + amt);
    } else if (choice === "trim") {
      const idx = run.deck.findIndex(c => c.id === "base_push" || c.id === "base_buf");
      if (idx !== -1) run.deck.splice(idx, 1);
    }
    if (opts.advanceFloor !== false) {
      run.floor += 1;
    }
    if (!opts.stayOnScreen) {
      run.screen = "map";
    }
  }

  function pickReward(run, cardId) {
    if (cardId && run.rewardChoices.includes(cardId)) {
      addCardToDeck(run, cardId);
    }
    run.rewardChoices = [];
    // Post-combat always presents an event/rest choice!
    if (run.pendingPostEvent) {
      run.pendingPostEvent = false;
      const riskEvents = ML.EVENTS.filter(e => e.id === "ev_gamble" || e.id === "ev_overtime");
      const allEvents = riskEvents.length && nextRand(run) < 0.65 ? riskEvents : ML.EVENTS;
      const picked = allEvents[Math.floor(nextRand(run) * allEvents.length)];
      run.currentEvent = picked.id;
      run.screen = "post_event";
    } else {
      run.screen = "map";
    }
  }

  function getDeckPillarCounts(run) {
    const out = { P: 0, E: 0, R: 0, M: 0, A: 0, B: 0 };
    for (const c of run.deck) {
      const p = ML.CARDS[c.id]?.pillar || "B";
      out[p] = (out[p] || 0) + 1;
    }
    return out;
  }

  ML.Engine = {
    createRun,
    createTutorialRun,
    startCombat,
    finishCombatVictory,
    applySupportBuff,
    playCard,
    endTurn,
    enterNode,
    resolveEventOption,
    resolveRest,
    pickReward,
    getEnemyIntent,
    previewIncoming,
    getCardDef,
    getDeckPillarCounts,
    randomSeedString
  };
})();
