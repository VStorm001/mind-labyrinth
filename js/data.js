(() => {
  "use strict";

  const ML = (window.ML = window.ML || {});

  ML.DECK_LIMIT = 10;
  ML.HAND_LIMIT = 6;
  ML.BASE_DRAW = 4;

  ML.PERMA_LABELS = {
    B: { code: "B", name: "基礎" },
    P: { code: "P", name: "正向情緒" },
    E: { code: "E", name: "投入心流" },
    R: { code: "R", name: "正向關係" },
    M: { code: "M", name: "意義" },
    A: { code: "A", name: "成就" },
    J: { code: "J", name: "干擾" }
  };

  ML.DEBUFF_INFO = {
    ruminate: { name: "反芻", icon: "反", short: "每回合扣 HP", desc: "回合開始扣等同層數的 HP，之後 −1 層。" },
    distract: { name: "分心", icon: "分", short: "少抽 1 張", desc: "下回合少抽 1 張牌，觸發後 −1 層。" },
    critic: { name: "自我批判", icon: "批", short: "攻擊 −30%", desc: "下張攻擊牌傷害 −30%，觸發後 −1 層。" }
  };

  ML.CARD_KIND = {
    action: { label: "攻擊", icon: "攻", cls: "kind-attack" },
    skill: { label: "防禦／輔助", icon: "守", cls: "kind-skill" },
    ally: { label: "夥伴", icon: "伴", cls: "kind-ally" },
    power: { label: "常駐", icon: "常", cls: "kind-power" },
    junk: { label: "干擾", icon: "擾", cls: "kind-junk" }
  };

  // role: "tank" | "support" | "vanguard" | "tactician" | null (shared)
  ML.CARDS = {
    // 基礎牌（通用，可強化為 +）
    base_push: {
      id: "base_push", name: "直接處理", pillar: "B", role: null, cost: 1, type: "action",
      badge: "攻 6",
      desc: "攻擊 6。",
      tip: "面對眼前的具體工作，先做最直接的推進。"
    },
    base_buf: {
      id: "base_buf", name: "深呼吸", pillar: "B", role: null, cost: 1, type: "skill",
      badge: "盾 6",
      desc: "護盾 +6。",
      tip: "短暫放慢呼吸，先穩住身體反應再做決定。"
    },

    // 干擾廢牌（高風險事件負面）
    junk_noise: {
      id: "junk_noise", name: "分神雜念", pillar: "J", role: null, cost: 1, type: "junk", exhaust: true, junk: true,
      badge: "干擾・消耗",
      desc: "無效果，佔 1 格手牌上限；打出後移除。",
      tip: "象徵未處理的焦慮念頭，佔用當下注意力空間。"
    },

    // ── 坦克・守禦者（tank）─────────────────────────────────────────────
    t_bastion: {
      id: "t_bastion", name: "不倒防線", pillar: "P", role: "tank", cost: 2, type: "skill",
      badge: "2 費・盾 16 攻 6",
      desc: "護盾 +16、攻擊 6；協力：全隊共享護盾 +6。",
      tip: "建立穩固的心理緩衝層，在壓力來襲前先穩住陣腳。"
    },
    t_guard: {
      id: "t_guard", name: "守護支援", pillar: "R", role: "tank", cost: 1, type: "ally",
      badge: "盾 6・援隊友",
      desc: "護盾 +6；協力：送低血隊友護盾 +8。",
      tip: "主動替負荷過重的夥伴分擔一段壓力。"
    },
    t_counter: {
      id: "t_counter", name: "穩住反擊", pillar: "B", role: "tank", cost: 1, type: "action",
      badge: "盾 5・護盾穿透",
      desc: "護盾 +5，穿透攻擊 5（另加自身護盾一半，上限 +8）。",
      tip: "先穩住狀態再行動，累積的防禦也能轉為反擊力量。"
    },
    r_boundary: {
      id: "r_boundary", name: "協商界線", pillar: "R", role: "tank", cost: 1, type: "skill",
      badge: "盾 8・穿透 9",
      desc: "護盾 +8；敵人本回合會上負面時穿透反擊 9（無視敵盾）。",
      tip: "兼顧善意與自我負荷，清楚說明可行的順序與時間。"
    },

    // ── 輔助・啟導者（support）──────────────────────────────────────────
    s_teamheal: {
      id: "s_teamheal", name: "全員調息", pillar: "P", role: "support", cost: 2, type: "skill", exhaust: true,
      badge: "2 費・全補 6",
      desc: "自身 HP +6、清 1 層負面；協力：全隊 HP +6（每戰限 1 次）。",
      tip: "刻意留出集體喘息時段，讓團隊整體狀態回穩。"
    },
    p_breathe: {
      id: "p_breathe", name: "拉回此刻", pillar: "P", role: "support", cost: 0, type: "skill",
      badge: "0 費・清分心",
      desc: "清除所有「分心」，抽 1 張。",
      tip: "正向情緒有助把被拉散的注意力重新收攏。"
    },
    p_notice: {
      id: "p_notice", name: "微小覺察", pillar: "P", role: "support", cost: 1, type: "skill",
      badge: "抽 2・盾 4",
      desc: "抽 2 張；有負面狀態時再加護盾 +4。",
      tip: "拓寬與建構理論：留意具體正向細節可增加可用選項。"
    },
    p_attr: {
      id: "p_attr", name: "具體歸因", pillar: "P", role: "support", cost: 1, type: "skill",
      badge: "淨化 2・盾 6",
      desc: "清除最多 2 層負面，護盾 +6。",
      tip: "三件好事歸因：區分可控行為，抵消反芻與自我批判。"
    },
    p_savor: {
      id: "p_savor", name: "停留片刻", pillar: "P", role: "support", cost: 1, type: "skill", exhaust: true,
      badge: "盾 8・HP +5",
      desc: "護盾 +8，HP +5；協力：低血隊友 +5 HP（限 1 次）。",
      tip: "品味練習（Savoring）：刻意保留當下的好狀態以恢復餘裕。"
    },
    r_ask: {
      id: "r_ask", name: "開口求助", pillar: "R", role: "support", cost: 1, type: "ally",
      badge: "組員・援隊友",
      desc: "召喚【組員】2 回合（自動攻擊 4＋清 1 批判）；協力送低血隊友護盾+6、淨化與 HP+4。",
      tip: "說清楚需要什麼協助，能把單打獨鬥轉為協作。"
    },
    r_acr: {
      id: "r_acr", name: "積極回應", pillar: "R", role: "support", cost: 1, type: "skill",
      badge: "盾 5・觸發 ×2",
      desc: "護盾 +5；有夥伴立刻觸發 2 次並 +1 回合；協力呼應隊友再互補 HP+4。",
      tip: "Shelly Gable ACR：具體呼應對方貢獻能強化合作意願。"
    },
    r_mentor: {
      id: "r_mentor", name: "請教前輩", pillar: "R", role: "support", cost: 1, type: "ally",
      badge: "抽 1・前輩",
      desc: "抽 1，召喚【前輩】2 回合（護盾 +4＋攻擊 3）；協力全隊護盾 +3。",
      tip: "借重他人經驗可快速降低試錯壓力。"
    },

    // ── 先鋒・疾風手（vanguard）─────────────────────────────────────────
    v_pierce: {
      id: "v_pierce", name: "極限衝刺", pillar: "E", role: "vanguard", cost: 2, type: "action",
      badge: "2 費・穿透爆發",
      desc: "穿透敵盾攻擊 12（每層連段再 +3）；若連段 ≥ 2 再抽 1。",
      tip: "順著高度專注的節奏一口氣突破最困難的關節點。"
    },
    v_jab: {
      id: "v_jab", name: "切入破口", pillar: "E", role: "vanguard", cost: 0, type: "action",
      badge: "0 費・攻 4",
      desc: "攻擊 4，連段 +1。",
      tip: "先用最低門檻的小動作打開局面。"
    },
    e_minstep: {
      id: "e_minstep", name: "切入最小步", pillar: "E", role: "vanguard", cost: 1, type: "action",
      badge: "攻 6・連段 +1",
      desc: "攻擊 6，連段 +1。",
      tip: "心流門檻：先切到 15 分鐘內可啟動的小任務。"
    },
    e_channel: {
      id: "e_channel", name: "專注通道", pillar: "E", role: "vanguard", cost: 1, type: "action",
      badge: "攻 6+",
      desc: "攻擊 6（每層連段 +2）；連段 ≥ 2 再抽 1。",
      tip: "挑戰與能力對齊時，連續行動的產出會顯著放大。"
    },
    e_protect: {
      id: "e_protect", name: "保護時段", pillar: "E", role: "vanguard", cost: 1, type: "skill",
      badge: "盾 6・連段 +1",
      desc: "護盾 +6，連段 +1，清 1 層分心。",
      tip: "關掉非緊急通知，才能守住專注連續性。"
    },
    e_chain: {
      id: "e_chain", name: "節奏加速", pillar: "E", role: "vanguard", cost: 0, type: "skill", exhaust: true,
      badge: "0 費・能量 +1",
      desc: "連段 ≥ 1 時，能量 +1、連段 +1（限 1 次）。",
      tip: "一旦進入專注狀態，啟動下一小步的阻力會大幅降低。"
    },

    // ── 策士・構築師（tactician）────────────────────────────────────────
    c_blueprint: {
      id: "c_blueprint", name: "全局藍圖", pillar: "M", role: "tactician", cost: 3, type: "power",
      badge: "3 費・核心常駐",
      desc: "每回合自動攻擊 6、護盾 +6、抽牌 +1（常駐）。",
      tip: "前期投入較高成本釐清全貌，之後每一回合都更輕鬆。"
    },
    m_anchor: {
      id: "m_anchor", name: "價值定錨", pillar: "M", role: "tactician", cost: 2, type: "power",
      badge: "2 費・常駐",
      desc: "每回合自動護盾 +4、連段 +1。",
      tip: "明確的核心價值能在混亂中提供穩定的行動準則。"
    },
    m_long: {
      id: "m_long", name: "長期視角", pillar: "M", role: "tactician", cost: 2, type: "power",
      badge: "2 費・穿透常駐",
      desc: "每次淨化負面或夥伴觸發，額外穿透攻擊 5（無視敵盾）。",
      tip: "把眼前的小修正連回長期目標，能持續累積推進力。"
    },
    m_focus: {
      id: "m_focus", name: "清楚取捨", pillar: "M", role: "tactician", cost: 2, type: "power",
      badge: "2 費・常駐",
      desc: "護盾 +4；每回合抽牌 +1、能量 +1。",
      tip: "放棄無意義的忙碌消耗，把時間留給真正重要的事。"
    },
    a_draft: {
      id: "a_draft", name: "初稿推進", pillar: "A", role: "tactician", cost: 1, type: "action",
      badge: "攻 6・任務",
      quest: { stat: "comboPlays", target: 3, label: "連段≥2出牌", evolveTo: "a_draft_plus" },
      desc: "攻擊 6。達標永久進化。",
      tip: "WOOP：先完成粗糙初稿，達標後本卡永久進化。"
    },
    a_draft_plus: {
      id: "a_draft_plus", name: "穩定產出+", pillar: "A", role: "tactician", cost: 1, type: "action", evolved: true,
      badge: "攻 11・抽 1",
      desc: "攻擊 11，連段 +1，抽 1。",
      tip: "已完成目標進化：連續推進成為你的穩定節奏。"
    },
    a_habit: {
      id: "a_habit", name: "微習慣鏈", pillar: "A", role: "tactician", cost: 1, type: "skill",
      badge: "盾 6・任務",
      quest: { stat: "cleansed", target: 3, label: "淨化負面", evolveTo: "a_habit_plus" },
      desc: "護盾 +6。達標永久進化。",
      tip: "低阻力重複練習可建立可持續的壓力緩衝。"
    },
    a_habit_plus: {
      id: "a_habit_plus", name: "心理韌性+", pillar: "A", role: "tactician", cost: 1, type: "skill", evolved: true,
      badge: "盾 10・攻 3",
      desc: "護盾 +10，清 1 負面，攻擊 3。",
      tip: "已完成目標進化：遇到干擾能迅速回穩。"
    },
    a_break: {
      id: "a_break", name: "任務拆解", pillar: "A", role: "tactician", cost: 0, type: "skill",
      badge: "0 費・抽 1",
      quest: { stat: "wins", target: 2, label: "擊破敵人", evolveTo: "a_break_plus" },
      desc: "抽 1，攻擊 3。達標永久進化。",
      tip: "將大問題切成小段落，累計通關後永久進化。"
    },
    a_break_plus: {
      id: "a_break_plus", name: "節奏掌控+", pillar: "A", role: "tactician", cost: 0, type: "skill", evolved: true, exhaust: true,
      badge: "抽 2・能量 +1",
      desc: "抽 2，能量 +1（每場限 1 次）。",
      tip: "已完成目標進化：能主動調節一整回合的行動餘裕。"
    },

    // 稀有超級好牌（全職共用獎池）
    epic_flow: {
      id: "epic_flow", name: "心流爆發", pillar: "E", role: null, cost: 0, type: "skill", epic: true, exhaust: true,
      badge: "稀有・能量 +2",
      desc: "能量 +2，抽 3，連段 +2（每場限 1 次）。",
      tip: "深度投入後的爆發窗口：一次打開整回合的高效率操作。"
    },
    epic_unity: {
      id: "epic_unity", name: "彼此托底", pillar: "R", role: null, cost: 1, type: "ally", epic: true, exhaust: true,
      badge: "稀有・全隊補",
      desc: "護盾 +12，淨化 2 層負面；協力：全隊回復 HP +8 與護盾 +6（限 1 次）。",
      tip: "可靠的互助網絡能在高壓危機時接住所有人。"
    },
    epic_clarity: {
      id: "epic_clarity", name: "頓悟時刻", pillar: "M", role: null, cost: 1, type: "power", epic: true,
      badge: "稀有・強常駐",
      desc: "每回合自動攻擊 4、護盾 +4、抽牌 +1（常駐）。",
      tip: "看清真正重要的事，讓每一步都同時兼顧產出與穩健。"
    }
  };

  ML.EPIC_POOL = ["epic_flow", "epic_unity", "epic_clarity"];

  ML.DIFFICULTIES = {
    normal: {
      id: "normal", name: "輕鬆", icon: "normal",
      hpMult: 1.0, strBonus: 0, epicChance: 0.1, postHeal: 0,
      desc: "敵人原始數值 · 一般獎勵"
    },
    hard: {
      id: "hard", name: "進階", icon: "hard",
      hpMult: 1.25, strBonus: 2, epicChance: 0.45, postHeal: 2,
      desc: "敵 HP ×1.25 · 攻擊 +2 · 45% 掉稀有強卡"
    },
    extreme: {
      id: "extreme", name: "挑戰", icon: "extreme",
      hpMult: 1.55, strBonus: 4, epicChance: 1.0, postHeal: 5,
      desc: "敵 HP ×1.55 · 攻擊 +4 · 必掉稀有強卡"
    }
  };

  // 四大 RPG 職業起始牌組（皆為精簡 8 張，上限 10 張，HP 與費用曲線差異鮮明）
  ML.STARTER_DECKS = {
    tank: {
      id: "tank", name: "守禦者（坦克）", shortName: "坦克", icon: "坦", maxHp: 52,
      tag: "HP 52 · 高盾抗壓與穿透反擊",
      desc: "招牌 2 費「不倒防線」撐起全隊護盾；缺點是直傷較低。",
      cards: ["base_push", "base_buf", "base_buf", "t_bastion", "t_guard", "t_counter", "r_boundary", "p_attr"],
      pool: ["t_bastion", "t_guard", "t_counter", "r_boundary", "p_attr", "a_habit"]
    },
    support: {
      id: "support", name: "啟導者（輔助）", shortName: "輔助", icon: "輔", maxHp: 42,
      tag: "HP 42 · 全隊回血淨化與抽牌",
      desc: "招牌 2 費「全員調息」救援隊伍，搭夥伴雙倍觸發。",
      cards: ["base_push", "base_buf", "p_breathe", "p_notice", "p_attr", "r_ask", "r_acr", "s_teamheal"],
      pool: ["s_teamheal", "p_breathe", "p_notice", "p_attr", "p_savor", "r_ask", "r_acr", "r_mentor"]
    },
    vanguard: {
      id: "vanguard", name: "疾風手（先鋒）", shortName: "先鋒", icon: "鋒", maxHp: 36,
      tag: "HP 36 · 0 費連打與穿透爆發",
      desc: "最脆但傷害最高，招牌 2 費「極限衝刺」穿透高防敵人。",
      cards: ["base_push", "v_jab", "v_jab", "e_minstep", "e_channel", "e_chain", "v_pierce", "e_protect"],
      pool: ["v_jab", "v_pierce", "e_minstep", "e_channel", "e_protect", "e_chain", "a_draft"]
    },
    tactician: {
      id: "tactician", name: "構築師（策士）", shortName: "策士", icon: "策", maxHp: 38,
      tag: "HP 38 · 3 費核心與任務進化",
      desc: "前期慢但「全局藍圖」成型後每回合自動攻盾抽牌。",
      cards: ["base_push", "base_buf", "c_blueprint", "m_anchor", "m_long", "a_draft", "a_habit", "a_break"],
      pool: ["c_blueprint", "m_anchor", "m_long", "m_focus", "a_draft", "a_habit", "a_break"]
    }
  };

  ML.REWARD_POOL = [
    "t_bastion", "t_guard", "t_counter", "r_boundary",
    "s_teamheal", "p_breathe", "p_notice", "p_attr", "p_savor", "r_ask", "r_acr", "r_mentor",
    "v_jab", "v_pierce", "e_minstep", "e_channel", "e_protect", "e_chain",
    "c_blueprint", "m_anchor", "m_long", "m_focus", "a_draft", "a_habit", "a_break"
  ];

  // 五位特性鮮明的壓力敵人（含敵方護盾 startBlock 與 Boss 半血狂暴階段）
  ML.ENEMIES = {
    notif: {
      id: "notif", name: "訊息轟炸", maxHp: 30, startBlock: 0, tag: "高攻低防型", icon: "R1",
      desc: "無護盾、低 HP，但會連續爆發與施加「分心」，快攻或撐盾化解。",
      intents: [
        { type: "multiAttack", dmg: 6, hits: 2, label: "連擊 6×2" },
        { type: "debuffAttack", dmg: 7, debuff: "distract", stacks: 2, label: "攻擊 7 ＋ 分心 2" },
        { type: "multiAttack", dmg: 5, hits: 3, label: "連擊 5×3" }
      ]
    },
    compare: {
      id: "compare", name: "比較焦慮", maxHp: 34, startBlock: 8, tag: "高防成長型", icon: "R2",
      desc: "每回合自帶護盾 +8，單擊低傷但會持續強化；善用穿透或連段破盾。",
      intents: [
        { type: "buff", amount: 2, label: "強化（攻擊 +2）" },
        { type: "debuffAttack", dmg: 6, debuff: "critic", stacks: 2, label: "攻擊 6 ＋ 批判 2" },
        { type: "debuffAttack", dmg: 7, debuff: "critic", stacks: 2, label: "攻擊 7 ＋ 批判 2" }
      ]
    },
    rumination: {
      id: "rumination", name: "反覆回想", maxHp: 38, startBlock: 3, tag: "消耗干擾型", icon: "R3",
      desc: "每回合小盾 +3，幾乎每回合疊加「反芻」持續扣 HP，建議淨化。",
      intents: [
        { type: "debuffAttack", dmg: 6, debuff: "ruminate", stacks: 2, label: "攻擊 6 ＋ 反芻 2" },
        { type: "debuffAttack", dmg: 7, debuff: "ruminate", stacks: 2, label: "攻擊 7 ＋ 反芻 2" },
        { type: "debuffAttack", dmg: 5, debuff: "critic", stacks: 2, label: "攻擊 5 ＋ 批判 2" }
      ]
    },
    dump: {
      id: "dump", name: "臨時加塞", maxHp: 44, startBlock: 5, tag: "控場反制型", icon: "R4",
      desc: "高 HP 且每回合帶盾 +5，輪流施加三種負面；用「協商界線」穿透反擊。",
      intents: [
        { type: "debuffAttack", dmg: 7, debuff: "distract", stacks: 2, label: "攻擊 7 ＋ 分心 2" },
        { type: "debuffAttack", dmg: 8, debuff: "ruminate", stacks: 2, label: "攻擊 8 ＋ 反芻 2" },
        { type: "debuffAttack", dmg: 6, debuff: "critic", stacks: 2, label: "攻擊 6 ＋ 批判 2" }
      ]
    },
    tutorial_dummy: {
      id: "tutorial_dummy", name: "小煩惱練習木人", maxHp: 22, startBlock: 0, tag: "教學關卡", icon: "T1",
      isTutorial: true,
      desc: "溫和的練習對手：幫你實際練習淨化負面、護盾全擋、0 費連打與召喚夥伴。",
      intents: [
        { type: "debuffAttack", dmg: 6, debuff: "ruminate", stacks: 1, label: "攻擊 6 ＋ 反芻 1" },
        { type: "attack", dmg: 5, label: "攻擊 5" },
        { type: "debuffAttack", dmg: 4, debuff: "distract", stacks: 1, label: "攻擊 4 ＋ 分心 1" }
      ]
    },
    boss_deadline: {
      id: "boss_deadline", name: "死線風暴", maxHp: 74, startBlock: 6, tag: "首領（雙階段）", icon: "BOSS",
      isBoss: true,
      desc: "半血以上高防蓄力（每回合敵盾 +6）；低於半血進入狂暴（盾歸零、高攻爆發）。",
      intents: [
        { type: "debuffAttack", dmg: 7, debuff: "ruminate", stacks: 2, label: "攻擊 7 ＋ 反芻 2" },
        { type: "debuffAttack", dmg: 6, debuff: "distract", stacks: 2, label: "攻擊 6 ＋ 分心 2" },
        { type: "buff", amount: 2, label: "蓄力（攻擊 +2）" }
      ],
      rageIntents: [
        { type: "multiAttack", dmg: 5, hits: 3, label: "狂暴連擊 5×3" },
        { type: "debuffAttack", dmg: 10, debuff: "ruminate", stacks: 2, label: "狂暴重擊 10 ＋ 反芻 2" },
        { type: "debuffAttack", dmg: 9, debuff: "critic", stacks: 2, label: "狂暴壓迫 9 ＋ 批判 2" }
      ]
    }
  };

  // 層間事件（不再與「休息回血」重複；UI 固定附帶「跳過」選項）
  ML.EVENTS = [
    {
      id: "ev_gamble",
      title: "未知的捷徑",
      desc: "一條省時但風險不明的岔路。想搏一把稀有大牌，還是確定用代價換成長？",
      options: [
        {
          label: "冒險：55% 獲稀有強卡 ／ 45% 扣 6 HP 並塞 1 張「分神雜念」",
          effect: {
            risk: {
              chance: 0.55,
              good: { addEpic: true },
              bad: { dmg: 6, addCard: "junk_noise" }
            }
          }
        },
        { label: "確定交換：花 6 HP，移除 1 張基礎或干擾牌", effect: { dmg: 6, trimStarter: true } }
      ]
    },
    {
      id: "ev_overtime",
      title: "深夜靈感",
      desc: "腦中閃過大膽做法，可能一舉強化關鍵卡，也可能帶來強烈分心與批判。",
      options: [
        {
          label: "冒險：50% 隨機強化 2 張本職卡 ／ 50% 下戰帶分心 2＋批判 2",
          effect: {
            risk: {
              chance: 0.5,
              good: { upgradeRandomRole: 2 },
              bad: { debuff: { distract: 2, critic: 2 } }
            }
          }
        },
        { label: "確定交換：下戰帶分心 1，換隨機強化 1 張本職卡", effect: { debuff: { distract: 1 }, upgradeRandomRole: 1 } }
      ]
    },
    {
      id: "ev_acr",
      title: "走廊上的好消息",
      desc: "夥伴興沖沖說：「剛才那頁簡報被稱讚了！」你要怎麼投入這份互動？",
      options: [
        {
          label: "冒險：55% 獲本職牌＋強化 ／ 45% 塞 1 張「分神雜念」",
          effect: {
            risk: {
              chance: 0.55,
              good: { addRoleCard: true, upgradeRandomRole: 1 },
              bad: { addCard: "junk_noise" }
            }
          }
        },
        { label: "確定交換：直接獲「積極回應」（若滿 10 張則忽略）", effect: { addCard: "r_acr" } }
      ]
    },
    {
      id: "ev_trim",
      title: "重整手邊負擔",
      desc: "趁著轉層空檔檢視目前牌庫，要冒險拚進化還是直接清掉干擾？",
      options: [
        {
          label: "冒險：50% 獲稀有強卡 ／ 50% 下戰帶反芻 3",
          effect: {
            risk: {
              chance: 0.5,
              good: { addEpic: true },
              bad: { debuff: { ruminate: 3 } }
            }
          }
        },
        { label: "確定交換：花 5 HP，移除 1 張基礎或干擾牌", effect: { dmg: 5, trimStarter: true } }
      ]
    }
  ];
})();
