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

  function getDeckLimit() {
    return ML.DECK_LIMIT || 10;
  }

  function getHandLimit() {
    return ML.HAND_LIMIT || 6;
  }

  function getBaseDraw() {
    return ML.BASE_DRAW || 4;
  }

  function getEnemyStartBlock(enemyDef, curHp, maxHp) {
    if (!enemyDef) return 0;
    if (enemyDef.isBoss && curHp < maxHp * 0.5) return 0; // Boss rage phase drops armor!
    return enemyDef.startBlock || 0;
  }

  // ---------------------------------------------------------------------------
  // Run creation (STRICTLY 5 combat floors — NO skip-combat event/rest nodes!)
  // ---------------------------------------------------------------------------
  function createRun(seedInput, roleId = "tank") {
    const seed = String(seedInput || randomSeedString()).trim().toUpperCase().slice(0, 14) || randomSeedString();
    const rng = makeRng(hashSeed(seed));
    const enemyPool = shuffle(["notif", "compare", "rumination", "dump"], rng);

    const floors = [
      [{ id: "f1a", type: "combat", enemyId: enemyPool[0], label: "第 1 層戰鬥" }],
      [{ id: "f2a", type: "combat", enemyId: enemyPool[1], label: "第 2 層戰鬥" }],
      [{ id: "f3a", type: "combat", enemyId: enemyPool[2], label: "第 3 層戰鬥" }],
      [{ id: "f4a", type: "combat", enemyId: enemyPool[3], label: "第 4 層戰鬥" }],
      [{ id: "f5a", type: "boss", enemyId: "boss_deadline", label: "第 5 層首領戰" }]
    ];

    const roleKey = ML.STARTER_DECKS?.[roleId] ? roleId : "tank";
    const starter = ML.STARTER_DECKS[roleKey];
    let nextUid = 1;
    const deck = starter.cards.map(cid => ({ uid: `c${nextUid++}`, id: cid, upgraded: false }));

    return {
      v: 2,
      seed,
      role: roleKey,
      starterId: roleKey,
      rngState: hashSeed(seed) ^ 0x9e3779b9,
      nextUid,
      screen: "map", // map | combat | prep | reward | post_event | coop_wait | victory | defeat | tutorial_done
      floor: 0,
      visited: [],
      floors,
      hp: starter.maxHp,
      maxHp: starter.maxHp,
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
    const r = createRun("TUT-01", "support");
    r.isTutorial = true;
    r.hp = 42;
    r.maxHp = 42;
    let uid = 100;
    const handCards = ["e_minstep", "base_buf", "p_attr", "r_ask", "p_breathe"];
    const drawCardsList = ["base_push", "e_channel", "p_notice", "base_buf"];
    r.deck = [...handCards, ...drawCardsList].slice(0, 8).map(id => ({ uid: `t${uid++}`, id, upgraded: false }));
    r.combat = {
      enemyId: "tutorial_dummy",
      enemyName: ML.ENEMIES.tutorial_dummy.name,
      enemyHp: 22,
      enemyMaxHp: 22,
      enemyBlock: 0,
      enemyStr: 0,
      intentIdx: 0,
      turn: 1,
      energy: 3,
      maxEnergy: 3,
      block: 0,
      combo: 0,
      debuffs: { ruminate: 1, distract: 1, critic: 0 },
      ally: null,
      powers: { anchor: 0, long: 0, focus: 0, clarity: 0, blueprint: 0 },
      drawPile: drawCardsList.map((id, i) => ({ uid: `td${i}`, id, upgraded: false })),
      hand: handCards.map((id, i) => ({ uid: `th${i}`, id, upgraded: false })),
      discardPile: [],
      exhaustPile: [],
      turnEvents: []
    };
    r.screen = "combat";
    r.lastLog = ["教學關卡開始！先點「具體歸因」或「拉回此刻」清除負面狀態。"];
    return r;
  }

  function normalizeRun(run) {
    if (!run) return null;
    if (!run.role) run.role = run.starterId && ML.STARTER_DECKS?.[run.starterId] ? run.starterId : "tank";
    if (!run.pendingDebuffs) run.pendingDebuffs = { ruminate: 0, distract: 0, critic: 0 };
    if (Array.isArray(run.deck)) {
      for (const c of run.deck) {
        if (typeof c.upgraded !== "boolean") c.upgraded = false;
      }
    }
    // Always enforce 5 combat floors even when resuming an older saved run
    if (Array.isArray(run.floors) && run.floors.length === 5) {
      run.floors = run.floors.map((nodes, fi) => {
        const cb = nodes.find(n => n.type === "combat" || n.type === "boss");
        return cb ? [cb] : nodes;
      });
    }
    if (run.combat && typeof run.combat.enemyBlock !== "number") {
      run.combat.enemyBlock = 0;
    }
    if (run.combat && run.combat.powers && typeof run.combat.powers.blueprint !== "number") {
      run.combat.powers.blueprint = 0;
    }
    return run;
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

  function canUpgradeCard(run, cardInst) {
    if (!run || !cardInst || cardInst.upgraded) return false;
    const def = ML.CARDS[cardInst.id];
    if (!def || def.junk || def.evolved || def.epic) return false;
    // STRICT: Only cards matching the player's own role can be upgraded!
    return def.role === run.role;
  }

  function getCardDisplayName(cardInst) {
    const def = ML.CARDS[cardInst.id];
    if (!def) return cardInst.id;
    return cardInst.upgraded ? `${def.name}+` : def.name;
  }

  function addCardToDeck(run, cardId, replaceUid = null) {
    if (!ML.CARDS[cardId]) return { ok: false, reason: "無效卡牌" };
    if (replaceUid) {
      const idx = run.deck.findIndex(c => c.uid === replaceUid);
      if (idx !== -1) {
        const old = run.deck[idx];
        run.deck[idx] = { uid: `c${run.nextUid++}`, id: cardId, upgraded: false };
        return { ok: true, replaced: ML.CARDS[old.id]?.name || old.id, added: ML.CARDS[cardId].name };
      }
    }
    if (run.deck.length >= getDeckLimit()) {
      return { ok: false, reason: `牌庫已滿（上限 ${getDeckLimit()} 張），請選擇替換舊牌` };
    }
    const inst = { uid: `c${run.nextUid++}`, id: cardId, upgraded: false };
    run.deck.push(inst);
    return { ok: true, added: ML.CARDS[cardId].name };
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
            inst.upgraded = false;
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
  // Combat engine (with hand limit = 6, enemyBlock, Boss phase 2, pierce!)
  // ---------------------------------------------------------------------------
  function drawCards(run, count) {
    const c = run.combat;
    const limit = getHandLimit();
    const rng = getRunRng(run);
    let drawn = 0;
    let blocked = 0;
    for (let i = 0; i < count; i++) {
      if (c.hand.length >= limit) {
        blocked += 1;
        continue;
      }
      if (c.drawPile.length === 0) {
        if (c.discardPile.length === 0) break;
        c.drawPile = shuffle(c.discardPile, rng);
        c.discardPile = [];
      }
      c.hand.push(c.drawPile.pop());
      drawn += 1;
    }
    if (blocked > 0) {
      pushLog(run, `手牌已滿（上限 ${limit} 張），${blocked} 張無法抽入`);
    }
    return drawn;
  }

  function pushLog(run, msg) {
    run.lastLog.unshift(msg);
    if (run.lastLog.length > 5) run.lastLog.pop();
  }

  function startCombat(run, enemyId, opts = {}) {
    const eDef = ML.ENEMIES[enemyId] || ML.ENEMIES.notif;
    const diff = ML.DIFFICULTIES?.[opts.difficulty || run.difficulty] || { hpMult: 1, strBonus: 0 };
    const rng = getRunRng(run);
    const drawPile = shuffle(run.deck.map(x => ({ ...x })), rng);
    const maxHp = typeof opts.enemyMaxHp === "number" && opts.enemyMaxHp > 0
      ? opts.enemyMaxHp
      : Math.round(eDef.maxHp * (diff.hpMult || 1));
    const curHp = typeof opts.enemyHp === "number" ? Math.max(0, Math.min(maxHp, opts.enemyHp)) : maxHp;
    const eBlock = typeof opts.enemyBlock === "number" ? opts.enemyBlock : getEnemyStartBlock(eDef, curHp, maxHp);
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
      enemyBlock: eBlock,
      enemyStr: typeof opts.enemyStr === "number" ? opts.enemyStr : (diff.strBonus || 0),
      intentIdx: opts.intentIdx || 0,
      turn: 1,
      energy: 3,
      maxEnergy: 3,
      block: 0,
      combo: 0,
      debuffs: startDebuffs,
      ally: null,
      powers: { anchor: 0, long: 0, focus: 0, clarity: 0, blueprint: 0 },
      drawPile,
      hand: [],
      discardPile: [],
      exhaustPile: [],
      turnEvents: []
    };
    run.screen = "combat";
    run.lastLog = [`遭遇「${eDef.name}」${eBlock > 0 ? `（敵盾 ${eBlock}）` : ""}`];
    drawCards(run, getBaseDraw());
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
      const d = drawCards(run, Math.max(1, amount || 1));
      return d > 0 ? `抽 ${d} 張牌` : `手牌已滿（${getHandLimit()} 張）`;
    }
    return "";
  }

  // Deals damage respecting enemyBlock unless pierce === true OR combo >= 3!
  function dealProgress(run, baseAmount, opts = {}) {
    const c = run.combat;
    let amt = baseAmount;
    if (c.debuffs.critic > 0) {
      amt = Math.floor(amt * 0.7);
      c.debuffs.critic = Math.max(0, c.debuffs.critic - 1);
    }
    const pierce = Boolean(opts.pierce || c.combo >= 3);
    let blocked = 0;
    let hpDmg = amt;
    if (!pierce && c.enemyBlock > 0) {
      blocked = Math.min(c.enemyBlock, amt);
      c.enemyBlock -= blocked;
      hpDmg = amt - blocked;
    }
    if (hpDmg > 0) {
      c.enemyHp = Math.max(0, c.enemyHp - hpDmg);
    }
    return { total: amt, hpDmg, blocked, pierce };
  }

  function fmtDmg(res) {
    if (res.pierce && res.hpDmg > 0) return `穿透 ${res.hpDmg}`;
    if (res.blocked > 0 && res.hpDmg > 0) return `攻擊 ${res.hpDmg}（破盾 ${res.blocked}）`;
    if (res.blocked > 0) return `削盾 ${res.blocked}`;
    return `攻擊 ${res.hpDmg}`;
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
        const res = dealProgress(run, 5 * c.powers.long * removed, { pierce: true });
        pushLog(run, `長期視角：淨化${fmtDmg(res)}`);
      }
    }
    return removed;
  }

  function triggerAlly(run, times = 1) {
    const c = run.combat;
    if (!c.ally) return 0;
    let totalHpDmg = 0;
    for (let i = 0; i < times; i++) {
      if (c.ally.dmg > 0) {
        totalHpDmg += dealProgress(run, c.ally.dmg).hpDmg;
      }
      if (c.ally.block > 0) {
        c.block += c.ally.block;
      }
      if (c.ally.cleanseCritic && c.debuffs.critic > 0) {
        c.debuffs.critic = Math.max(0, c.debuffs.critic - 1);
        run.stats.cleansed += 1;
      }
      if (c.powers.long > 0) {
        totalHpDmg += dealProgress(run, 5 * c.powers.long, { pierce: true }).hpDmg;
      }
      run.stats.alliesUsed += 1;
    }
    return totalHpDmg;
  }

  function getEnemyIntent(combat) {
    const eDef = ML.ENEMIES[combat.enemyId];
    const inRage = Boolean(eDef.isBoss && eDef.rageIntents && combat.enemyHp < combat.enemyMaxHp * 0.5);
    const list = inRage ? eDef.rageIntents : eDef.intents;
    const base = list[combat.intentIdx % list.length];
    if (base.type === "attack") {
      const dmg = base.dmg + combat.enemyStr;
      return { ...base, dmg, totalDmg: dmg, inRage, label: `攻擊 ${dmg}` };
    }
    if (base.type === "multiAttack") {
      const dmg = base.dmg + combat.enemyStr;
      return { ...base, dmg, totalDmg: dmg * base.hits, inRage, label: `連擊 ${dmg}×${base.hits}` };
    }
    if (base.type === "debuffAttack") {
      const dmg = base.dmg + combat.enemyStr;
      return { ...base, dmg, totalDmg: dmg, inRage, label: `攻擊 ${dmg} ＋ ${ML.DEBUFF_INFO[base.debuff].name} ${base.stacks}` };
    }
    return { ...base, totalDmg: 0, inRage };
  }

  function previewIncoming(combat) {
    const intent = getEnemyIntent(combat);
    const allyBlock = combat.ally ? combat.ally.block : 0;
    const allyDmg = combat.ally ? combat.ally.dmg + (combat.powers.long * 5) : 0;
    const allyKills = combat.ally && allyDmg >= combat.enemyHp + (combat.enemyBlock || 0);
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

    const up = inst.upgraded ? 3 : 0;
    const beforeEnemyHp = c.enemyHp;
    const beforeEnemyBlock = c.enemyBlock;
    const beforeBlock = c.block;
    const beforeHp = run.hp;

    c.energy -= def.cost;
    c.hand.splice(handIdx, 1);

    if (c.combo >= 2) run.stats.comboPlays += 1;
    const intent = getEnemyIntent(c);
    const hasDebuff = c.debuffs.ruminate > 0 || c.debuffs.distract > 0 || c.debuffs.critic > 0;
    let summary = getCardDisplayName(inst);

    switch (def.id) {
      case "base_push":
        summary += `：${fmtDmg(dealProgress(run, 6 + up))}`;
        break;
      case "base_buf":
        c.block += 6 + up;
        summary += `：護盾 +${6 + up}`;
        break;
      case "junk_noise":
        summary += "：已排除干擾雜念";
        break;

      // 坦克
      case "t_bastion":
        c.block += 16 + up;
        summary += `：護盾 +${16 + up}，${fmtDmg(dealProgress(run, 6))}`;
        break;
      case "t_guard":
        c.block += 6 + up;
        summary += `：護盾 +${6 + up}，支援隊友`;
        break;
      case "t_counter": {
        const bonus = c.block > 0 ? Math.min(8, Math.floor(c.block / 2)) : 0;
        c.block += 5 + up;
        summary += `：護盾 +${5 + up}，${fmtDmg(dealProgress(run, 5 + bonus, { pierce: true }))}`;
        break;
      }
      case "r_boundary": {
        c.block += 8 + up;
        if (intent.type === "debuffAttack" || intent.type === "debuff") {
          summary += `：護盾 +${8 + up}，${fmtDmg(dealProgress(run, 9, { pierce: true }))}`;
        } else {
          summary += `：護盾 +${8 + up}`;
        }
        break;
      }

      // 輔助
      case "s_teamheal": {
        const cl = cleanseDebuffs(run, inst.upgraded ? 2 : 1);
        run.hp = Math.min(run.maxHp, run.hp + 6 + (inst.upgraded ? 3 : 0));
        summary += `：HP +${6 + (inst.upgraded ? 3 : 0)}，淨化 ${cl} 層`;
        break;
      }
      case "p_breathe": {
        const had = c.debuffs.distract;
        c.debuffs.distract = 0;
        if (had > 0) run.stats.cleansed += had;
        drawCards(run, inst.upgraded ? 2 : 1);
        summary += had > 0 ? `：清分心，抽 ${inst.upgraded ? 2 : 1}` : `：抽 ${inst.upgraded ? 2 : 1}`;
        break;
      }
      case "p_notice":
        drawCards(run, inst.upgraded ? 3 : 2);
        if (hasDebuff) c.block += 4;
        summary += hasDebuff ? `：抽 ${inst.upgraded ? 3 : 2}，護盾 +4` : `：抽 ${inst.upgraded ? 3 : 2}`;
        break;
      case "p_attr": {
        const cl = cleanseDebuffs(run, 2);
        c.block += 6 + up;
        summary += cl > 0 ? `：淨化 ${cl}，護盾 +${6 + up}` : `：護盾 +${6 + up}`;
        break;
      }
      case "p_savor":
        c.block += 8 + up;
        run.hp = Math.min(run.maxHp, run.hp + 5);
        summary += `：護盾 +${8 + up}，HP +5`;
        break;
      case "r_ask":
        c.ally = { name: "組員", turns: inst.upgraded ? 3 : 2, dmg: 4 + (inst.upgraded ? 2 : 0), block: 0, cleanseCritic: true };
        summary += `：召喚組員（${c.ally.turns} 回合）`;
        break;
      case "r_acr": {
        c.block += 5 + up;
        if (c.ally) {
          c.ally.turns += 1;
          const ad = triggerAlly(run, 2);
          summary += `：護盾 +${5 + up}，夥伴 ×2（${ad}）`;
        } else {
          summary += `：護盾 +${5 + up}`;
        }
        break;
      }
      case "r_mentor":
        drawCards(run, inst.upgraded ? 2 : 1);
        c.ally = { name: "前輩", turns: 2, dmg: 3 + (inst.upgraded ? 2 : 0), block: 4 + (inst.upgraded ? 2 : 0), cleanseCritic: false };
        summary += `：抽 ${inst.upgraded ? 2 : 1}，召喚前輩`;
        break;

      // 先鋒
      case "v_jab":
        c.combo += 1;
        summary += `：${fmtDmg(dealProgress(run, 4 + up))}，連段 +1`;
        break;
      case "v_pierce": {
        const d = dealProgress(run, 12 + up + c.combo * 3, { pierce: true });
        if (c.combo >= 2) drawCards(run, 1);
        summary += `：${fmtDmg(d)}${c.combo >= 2 ? "，抽 1" : ""}`;
        break;
      }
      case "e_minstep":
        c.combo += 1;
        summary += `：${fmtDmg(dealProgress(run, 6 + up))}，連段 +1`;
        break;
      case "e_channel": {
        const d = dealProgress(run, 6 + up + c.combo * 2);
        if (c.combo >= 2) drawCards(run, 1);
        summary += `：${fmtDmg(d)}${c.combo >= 2 ? "，抽 1" : ""}`;
        break;
      }
      case "e_protect":
        c.block += 6 + up;
        c.combo += 1;
        if (c.debuffs.distract > 0) {
          c.debuffs.distract -= 1;
          run.stats.cleansed += 1;
        }
        summary += `：護盾 +${6 + up}，連段 +1`;
        break;
      case "e_chain":
        if (c.combo >= 1) {
          c.energy += inst.upgraded ? 2 : 1;
          c.combo += 1;
          summary += `：能量 +${inst.upgraded ? 2 : 1}，連段 +1`;
        } else {
          summary += "：連段未達 1，無額外效果";
        }
        break;

      // 策士
      case "c_blueprint":
        c.powers.blueprint = (c.powers.blueprint || 0) + 1;
        if (inst.upgraded) c.block += 5;
        run.stats.powersPlayed += 1;
        summary += "：全局藍圖啟動（每回合攻6、盾6、抽1）";
        break;
      case "m_anchor":
        c.powers.anchor += 1;
        if (inst.upgraded) c.block += 5;
        run.stats.powersPlayed += 1;
        summary += "：常駐（每回合護盾+4、連段+1）";
        break;
      case "m_long":
        c.powers.long += 1;
        if (inst.upgraded) c.block += 5;
        run.stats.powersPlayed += 1;
        summary += "：常駐（淨化/夥伴穿透+5）";
        break;
      case "m_focus":
        c.powers.focus += 1;
        c.block += 4 + up;
        run.stats.powersPlayed += 1;
        summary += `：護盾 +${4 + up}，每回合抽+1、能量+1`;
        break;
      case "a_draft":
        summary += `：${fmtDmg(dealProgress(run, 6 + up))}`;
        break;
      case "a_draft_plus":
        c.combo += 1;
        drawCards(run, 1);
        summary += `：${fmtDmg(dealProgress(run, 11))}，連段 +1，抽 1`;
        break;
      case "a_habit":
        c.block += 6 + up;
        summary += `：護盾 +${6 + up}`;
        break;
      case "a_habit_plus": {
        c.block += 10;
        const cl = cleanseDebuffs(run, 1);
        summary += `：護盾 +10，淨化 ${cl}，${fmtDmg(dealProgress(run, 3))}`;
        break;
      }
      case "a_break":
        drawCards(run, 1);
        summary += `：抽 1，${fmtDmg(dealProgress(run, 3 + up))}`;
        break;
      case "a_break_plus":
        drawCards(run, 2);
        c.energy += 1;
        summary += "：抽 2，能量 +1";
        break;

      // 稀有
      case "epic_flow":
        c.energy += 2;
        drawCards(run, 3);
        c.combo += 2;
        summary += "：能量 +2，抽 3，連段 +2";
        break;
      case "epic_unity": {
        c.block += 12;
        const cl = cleanseDebuffs(run, 2);
        summary += `：護盾 +12，淨化 ${cl}`;
        break;
      }
      case "epic_clarity":
        c.powers.clarity = (c.powers.clarity || 0) + 1;
        run.stats.powersPlayed += 1;
        summary += "：常駐（每回合攻4、盾4、抽1）";
        break;
    }

    if (!def.junk && def.pillar !== "B" && !["e_minstep", "e_protect", "e_chain", "v_jab", "a_draft_plus"].includes(def.id)) {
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
    const enemyBlockDelta = beforeEnemyBlock - c.enemyBlock;
    const blockDelta = c.block - beforeBlock;
    const hpDelta = run.hp - beforeHp;

    let combatWon = false;
    if (c.enemyHp <= 0) {
      combatWon = true;
      finishCombatVictory(run);
    }
    return { ok: true, summary, evolved, combatWon, enemyHpDelta, enemyBlockDelta, blockDelta, hpDelta };
  }

  // Generate 3 candidate reward cards weighted toward own role + unfilled co-op roles!
  function generateRewardChoices(run, unfilledRoles = []) {
    const rng = getRunRng(run);
    const diff = ML.DIFFICULTIES?.[run.difficulty] || { epicChance: 0.1 };
    const ownPool = ML.STARTER_DECKS?.[run.role]?.pool || ML.REWARD_POOL;
    const extraPools = (unfilledRoles || []).flatMap(r => ML.STARTER_DECKS?.[r]?.pool || []);
    const merged = Array.from(new Set([...ownPool, ...extraPools]));
    const picks = shuffle(merged.length >= 3 ? merged : ML.REWARD_POOL, rng).slice(0, 3);
    if (Array.isArray(ML.EPIC_POOL) && ML.EPIC_POOL.length && rng() < (diff.epicChance || 0)) {
      picks[0] = ML.EPIC_POOL[Math.floor(rng() * ML.EPIC_POOL.length)];
    }
    return picks;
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
    const diff = ML.DIFFICULTIES?.[run.difficulty] || { epicChance: 0.1, postHeal: 0 };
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
      run.rewardChoices = generateRewardChoices(run, opts.unfilledRoles || []);
      run.pendingPostEvent = opts.withPostEvent !== false;
      // Go to post-combat PREP 3-choose-1: 抽牌 / 強化 / 休息
      run.screen = "prep";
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
    const eDef = ML.ENEMIES[c.enemyId];

    // 1. 夥伴回合結束協戰
    if (c.ally) {
      const ad = triggerAlly(run, 1);
      pushLog(run, `${c.ally.name}協戰（造成 ${ad}）`);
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

    // 3. 進入玩家下一回合（敵方刷新護盾，Boss 半血狂暴盾歸零）
    c.turn += 1;
    c.enemyBlock = getEnemyStartBlock(eDef, c.enemyHp, c.enemyMaxHp);
    c.discardPile.push(...c.hand);
    c.hand = [];
    const clarity = c.powers.clarity || 0;
    const bp = c.powers.blueprint || 0;
    c.block = c.powers.anchor * 4 + clarity * 4 + bp * 6;
    c.combo = c.powers.anchor;
    c.energy = c.maxEnergy + c.powers.focus;

    if (clarity > 0 || bp > 0) {
      const autoDmg = clarity * 4 + bp * 6;
      const res = dealProgress(run, autoDmg);
      pushLog(run, `常駐效果：自動${fmtDmg(res)}、護盾 +${clarity * 4 + bp * 6}`);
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

    let drawCount = getBaseDraw() + c.powers.focus + clarity + bp;
    if (c.debuffs.distract > 0) {
      drawCount = Math.max(2, drawCount - 1);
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
    }
    return true;
  }

  function enterPostEvent(run) {
    const picked = ML.EVENTS[Math.floor(nextRand(run) * ML.EVENTS.length)];
    run.currentEvent = picked.id;
    run.pendingPostEvent = false;
    run.screen = "post_event";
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
      if (run.deck.length < getDeckLimit()) {
        addCardToDeck(run, pick);
        notes.push(`大成功！獲稀有牌「${ML.CARDS[pick].name}」`);
      } else {
        // Deck full: replace oldest starter card so players never lose an epic roll!
        const rIdx = run.deck.findIndex(c => ML.CARDS[c.id]?.junk || c.id === "base_push" || c.id === "base_buf");
        const repUid = rIdx !== -1 ? run.deck[rIdx].uid : run.deck[0].uid;
        addCardToDeck(run, pick, repUid);
        notes.push(`大成功！以「${ML.CARDS[pick].name}」替換舊牌`);
      }
    }
    if (ef.upgradeRandomRole) {
      let count = 0;
      for (let i = 0; i < ef.upgradeRandomRole; i++) {
        const candidates = run.deck.filter(c => canUpgradeCard(run, c));
        if (!candidates.length) break;
        const pick = candidates[Math.floor(nextRand(run) * candidates.length)];
        pick.upgraded = true;
        count += 1;
        notes.push(`強化「${getCardDisplayName(pick)}」`);
      }
      if (count === 0) notes.push("本職卡已全數強化");
    }
    if (ef.addRoleCard) {
      const pool = ML.STARTER_DECKS?.[run.role]?.pool || ML.REWARD_POOL;
      const pick = pool[Math.floor(nextRand(run) * pool.length)];
      if (run.deck.length < getDeckLimit()) {
        addCardToDeck(run, pick);
        notes.push(`獲本職牌「${ML.CARDS[pick].name}」`);
      } else {
        notes.push("牌庫已滿，改為獲得 HP +4");
        run.hp = Math.min(run.maxHp, run.hp + 4);
      }
    }
    if (ef.debuff) {
      run.pendingDebuffs = run.pendingDebuffs || { ruminate: 0, distract: 0, critic: 0 };
      for (const [k, v] of Object.entries(ef.debuff)) {
        run.pendingDebuffs[k] = (run.pendingDebuffs[k] || 0) + v;
        notes.push(`下戰帶 ${ML.DEBUFF_INFO[k]?.name || k} ${v}`);
      }
    }
    if (ef.addCard) {
      if (ef.addCard === "junk_noise" || run.deck.length < getDeckLimit()) {
        run.deck.push({ uid: `c${run.nextUid++}`, id: ef.addCard, upgraded: false });
        notes.push(`加入「${ML.CARDS[ef.addCard].name}」`);
      } else {
        notes.push(`牌庫已滿，未加入「${ML.CARDS[ef.addCard].name}」`);
      }
    }
    if (ef.trimStarter) {
      // Prioritize removing junk_noise first!
      let idx = run.deck.findIndex(c => ML.CARDS[c.id]?.junk);
      if (idx === -1) idx = run.deck.findIndex(c => c.id === "base_push" || c.id === "base_buf");
      if (idx !== -1) {
        const removed = run.deck.splice(idx, 1)[0];
        notes.push(`移除「${ML.CARDS[removed.id].name}」`);
      }
    }
  }

  function resolveEventOption(run, optIdx, opts = {}) {
    if (optIdx === "skip") {
      run.currentEvent = null;
      if (!opts.stayOnScreen) run.screen = "map";
      return "已跳過事件（零風險）";
    }
    const ev = ML.EVENTS.find(e => e.id === run.currentEvent);
    const opt = ev?.options[optIdx];
    if (!opt) return "";
    const ef = opt.effect || {};
    const notes = [];
    if (ef.risk) {
      const win = nextRand(run) < (ef.risk.chance || 0.5);
      applyEventEffect(run, win ? (ef.risk.good || {}) : (ef.risk.bad || {}), notes);
    } else {
      applyEventEffect(run, ef, notes);
    }
    run.currentEvent = null;
    if (!opts.stayOnScreen) run.screen = "map";
    return notes.join("、");
  }

  function upgradeCard(run, cardUid) {
    const inst = run.deck.find(c => c.uid === cardUid);
    if (!inst || !canUpgradeCard(run, inst)) return { ok: false, reason: "僅限強化尚未升級的本職卡牌" };
    inst.upgraded = true;
    return { ok: true, name: getCardDisplayName(inst) };
  }

  function restHeal(run) {
    const low = run.hp / run.maxHp < 0.65;
    const amt = low ? 14 : 12;
    run.hp = Math.min(run.maxHp, run.hp + amt);
    return amt;
  }

  function getDeckPillarCounts(run) {
    const out = { P: 0, E: 0, R: 0, M: 0, A: 0, B: 0, J: 0 };
    for (const c of run.deck) {
      const p = ML.CARDS[c.id]?.pillar || "B";
      out[p] = (out[p] || 0) + 1;
    }
    return out;
  }

  ML.Engine = {
    createRun,
    createTutorialRun,
    normalizeRun,
    startCombat,
    finishCombatVictory,
    generateRewardChoices,
    applySupportBuff,
    addCardToDeck,
    canUpgradeCard,
    upgradeCard,
    getCardDisplayName,
    restHeal,
    playCard,
    endTurn,
    enterNode,
    enterPostEvent,
    resolveEventOption,
    getEnemyIntent,
    getEnemyStartBlock,
    previewIncoming,
    getCardDef,
    getDeckPillarCounts,
    getDeckLimit,
    getHandLimit,
    getBaseDraw,
    randomSeedString
  };
})();
