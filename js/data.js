(() => {
  "use strict";

  const ML = (window.ML = window.ML || {});

  ML.PERMA_LABELS = {
    B: { code: "B", name: "基礎" },
    P: { code: "P", name: "正向情緒" },
    E: { code: "E", name: "投入心流" },
    R: { code: "R", name: "正向關係" },
    M: { code: "M", name: "意義" },
    A: { code: "A", name: "成就" }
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
    power: { label: "常駐", icon: "常", cls: "kind-power" }
  };

  ML.CARDS = {
    // 基礎牌
    base_push: {
      id: "base_push", name: "直接處理", pillar: "B", cost: 1, type: "action",
      badge: "攻 6",
      desc: "攻擊 6。",
      tip: "面對眼前的具體工作，先做最直接的推進。"
    },
    base_buf: {
      id: "base_buf", name: "深呼吸", pillar: "B", cost: 1, type: "skill",
      badge: "盾 6",
      desc: "護盾 +6。",
      tip: "短暫放慢呼吸，先穩住身體反應再做決定。"
    },

    // P 正向情緒：抽牌 / 淨化 / 護盾
    p_breathe: {
      id: "p_breathe", name: "拉回此刻", pillar: "P", cost: 0, type: "skill",
      badge: "清分心・抽 1",
      desc: "清除所有「分心」，抽 1 張。",
      tip: "正向情緒有助把被拉散的注意力重新收攏。"
    },
    p_notice: {
      id: "p_notice", name: "微小覺察", pillar: "P", cost: 1, type: "skill",
      badge: "抽 2",
      desc: "抽 2 張；有負面狀態時再加護盾 +4。",
      tip: "拓寬與建構理論：留意具體正向細節可增加可用選項。"
    },
    p_attr: {
      id: "p_attr", name: "具體歸因", pillar: "P", cost: 1, type: "skill",
      badge: "淨化・盾 6",
      desc: "清除最多 2 層負面，護盾 +6。",
      tip: "三件好事歸因：區分可控行為，抵消反芻與自我批判。"
    },
    p_savor: {
      id: "p_savor", name: "停留片刻", pillar: "P", cost: 1, type: "skill", exhaust: true,
      badge: "盾 8・HP +4",
      desc: "護盾 +8，抽 1，HP +4（協力：低血隊友 +5 HP，限 1 次）。",
      tip: "品味練習（Savoring）：刻意保留當下的好狀態以恢復餘裕。"
    },

    // E 投入心流：同回合連段倍率
    e_minstep: {
      id: "e_minstep", name: "切入最小步", pillar: "E", cost: 1, type: "action",
      badge: "攻 5・連段 +1",
      desc: "攻擊 5，連段 +1。",
      tip: "心流門檻：先切到 15 分鐘內可啟動的小任務。"
    },
    e_channel: {
      id: "e_channel", name: "專注通道", pillar: "E", cost: 1, type: "action",
      badge: "攻 5+",
      desc: "攻擊 5（每層連段 +2）；連段 ≥ 2 再抽 1。",
      tip: "挑戰與能力對齊時，連續行動的產出會顯著放大。"
    },
    e_protect: {
      id: "e_protect", name: "保護時段", pillar: "E", cost: 1, type: "skill",
      badge: "盾 6・連段 +1",
      desc: "護盾 +6，連段 +1，清 1 層分心。",
      tip: "關掉非緊急通知，才能守住專注連續性。"
    },
    e_chain: {
      id: "e_chain", name: "節奏加速", pillar: "E", cost: 0, type: "skill", exhaust: true,
      badge: "能量 +1・連段 +1",
      desc: "連段 ≥ 1 時，能量 +1、連段 +1（限 1 次）。",
      tip: "一旦進入專注狀態，啟動下一小步的阻力會大幅降低。"
    },

    // R 正向關係：夥伴協戰 / 界線
    r_ask: {
      id: "r_ask", name: "開口求助", pillar: "R", cost: 1, type: "ally",
      badge: "組員・援隊友",
      desc: "召喚【組員】2 回合（自動攻擊 4＋清 1 批判）；協力送低血隊友護盾+6、淨化與 HP+3。",
      tip: "說清楚需要什麼協助，能把單打獨鬥轉為協作。"
    },
    r_acr: {
      id: "r_acr", name: "積極回應", pillar: "R", cost: 1, type: "skill",
      badge: "盾 5・觸發 ×2",
      desc: "護盾 +5；有夥伴立刻觸發 2 次並 +1 回合；協力呼應隊友再互補 HP+3。",
      tip: "Shelly Gable ACR：具體呼應對方貢獻能強化合作意願。"
    },
    r_boundary: {
      id: "r_boundary", name: "協商界線", pillar: "R", cost: 1, type: "skill",
      badge: "盾 8・攻 5",
      desc: "護盾 +8；敵人會上負面時額外攻擊 5。",
      tip: "兼顧善意與自我負荷，清楚說明可行的順序與時間。"
    },
    r_mentor: {
      id: "r_mentor", name: "請教前輩", pillar: "R", cost: 1, type: "ally",
      badge: "抽 1・前輩",
      desc: "抽 1，召喚【前輩】2 回合（護盾 +4＋攻擊 3）；協力全隊護盾 +3。",
      tip: "借重他人經驗可快速降低試錯壓力。"
    },

    // M 意義：2 費常駐改寫規則 Engine
    m_anchor: {
      id: "m_anchor", name: "價值定錨", pillar: "M", cost: 2, type: "power",
      badge: "常駐",
      desc: "每回合自動護盾 +4、連段 +1。",
      tip: "明確的核心價值能在混亂中提供穩定的行動準則。"
    },
    m_long: {
      id: "m_long", name: "長期視角", pillar: "M", cost: 2, type: "power",
      badge: "常駐",
      desc: "每次淨化負面或夥伴觸發，額外攻擊 4。",
      tip: "把眼前的小修正連回長期目標，能持續累積推進力。"
    },
    m_focus: {
      id: "m_focus", name: "清楚取捨", pillar: "M", cost: 2, type: "power",
      badge: "常駐",
      desc: "護盾 +4；每回合抽牌 +1、能量 +1。",
      tip: "放棄無意義的忙碌消耗，把時間留給真正重要的事。"
    },

    // A 成就：跨戰達標永久進化 Quest
    a_draft: {
      id: "a_draft", name: "初稿推進", pillar: "A", cost: 1, type: "action",
      badge: "攻 6・任務",
      quest: { stat: "comboPlays", target: 3, label: "連段≥2出牌", evolveTo: "a_draft_plus" },
      desc: "攻擊 6。達標永久進化。",
      tip: "WOOP：先完成粗糙初稿，達標後本卡永久進化。"
    },
    a_draft_plus: {
      id: "a_draft_plus", name: "穩定產出+", pillar: "A", cost: 1, type: "action", evolved: true,
      badge: "攻 11・抽 1",
      desc: "攻擊 11，連段 +1，抽 1。",
      tip: "已完成目標進化：連續推進成為你的穩定節奏。"
    },
    a_habit: {
      id: "a_habit", name: "微習慣鏈", pillar: "A", cost: 1, type: "skill",
      badge: "盾 6・任務",
      quest: { stat: "cleansed", target: 3, label: "淨化負面", evolveTo: "a_habit_plus" },
      desc: "護盾 +6。達標永久進化。",
      tip: "低阻力重複練習可建立可持續的壓力緩衝。"
    },
    a_habit_plus: {
      id: "a_habit_plus", name: "心理韌性+", pillar: "A", cost: 1, type: "skill", evolved: true,
      badge: "盾 10・攻 3",
      desc: "護盾 +10，清 1 負面，攻擊 3。",
      tip: "已完成目標進化：遇到干擾能迅速回穩。"
    },
    a_break: {
      id: "a_break", name: "任務拆解", pillar: "A", cost: 0, type: "skill",
      badge: "抽 1・攻 3",
      quest: { stat: "wins", target: 2, label: "擊破敵人", evolveTo: "a_break_plus" },
      desc: "抽 1，攻擊 3。達標永久進化。",
      tip: "將大問題切成小段落，累計通關後永久進化。"
    },
    a_break_plus: {
      id: "a_break_plus", name: "節奏掌控+", pillar: "A", cost: 0, type: "skill", evolved: true, exhaust: true,
      badge: "抽 2・能量 +1",
      desc: "抽 2，能量 +1（每場限 1 次）。",
      tip: "已完成目標進化：能主動調節一整回合的行動餘裕。"
    },

    // 超級好牌（稀有／高難度與高風險事件獎勵）
    epic_flow: {
      id: "epic_flow", name: "心流爆發", pillar: "E", cost: 0, type: "skill", epic: true, exhaust: true,
      badge: "稀有・能量 +2",
      desc: "能量 +2，抽 3，連段 +2（每場限 1 次）。",
      tip: "深度投入後的爆發窗口：一次打開整回合的高效率操作。"
    },
    epic_unity: {
      id: "epic_unity", name: "彼此托底", pillar: "R", cost: 1, type: "ally", epic: true, exhaust: true,
      badge: "稀有・全隊補",
      desc: "護盾 +12，淨化 2 層負面；協力：全隊回復 HP +8 與護盾 +6（限 1 次）。",
      tip: "可靠的互助網絡能在高壓危機時接住所有人。"
    },
    epic_clarity: {
      id: "epic_clarity", name: "頓悟時刻", pillar: "M", cost: 1, type: "power", epic: true,
      badge: "稀有・強常駐",
      desc: "每回合自動攻擊 4、護盾 +4、抽牌 +1（常駐）。",
      tip: "看清真正重要的事，讓每一步都同時兼顧產出與穩健。"
    }
  };

  ML.EPIC_POOL = ["epic_flow", "epic_unity", "epic_clarity"];

  ML.DIFFICULTIES = {
    normal: {
      id: "normal", name: "輕鬆", icon: "normal",
      hpMult: 1.0, strBonus: 0, epicChance: 0.08, postHeal: 0,
      desc: "敵人原始數值 · 一般獎勵"
    },
    hard: {
      id: "hard", name: "進階", icon: "hard",
      hpMult: 1.25, strBonus: 2, epicChance: 0.40, postHeal: 3,
      desc: "敵 HP ×1.25 · 攻擊 +2 · 40% 掉稀有強卡"
    },
    extreme: {
      id: "extreme", name: "挑戰", icon: "extreme",
      hpMult: 1.55, strBonus: 4, epicChance: 1.0, postHeal: 6,
      desc: "敵 HP ×1.55 · 攻擊 +4 · 必掉稀有強卡"
    }
  };

  ML.REWARD_POOL = [
    "p_breathe", "p_notice", "p_attr", "p_savor",
    "e_minstep", "e_channel", "e_protect", "e_chain",
    "r_ask", "r_acr", "r_boundary", "r_mentor",
    "m_anchor", "m_long", "m_focus",
    "a_draft", "a_habit", "a_break"
  ];

  ML.STARTER_DECKS = {
    cleanse: {
      id: "cleanse", name: "穩健淨化", icon: "P", tag: "P 正向情緒 · 淨化回血",
      desc: "抽牌與清負面最穩定，能用「停留片刻」幫隊友回血。",
      cards: ["base_push", "base_push", "base_buf", "base_buf", "p_breathe", "p_notice", "p_attr", "p_savor", "r_boundary", "a_habit"]
    },
    flow: {
      id: "flow", name: "疾風連段", icon: "E", tag: "E 投入心流 · 高爆發",
      desc: "連續出牌疊高連段傷害，「節奏加速」創造爆發回合。",
      cards: ["base_push", "base_push", "base_buf", "base_buf", "e_minstep", "e_minstep", "e_channel", "e_protect", "e_chain", "a_draft"]
    },
    ally: {
      id: "ally", name: "協力守望", icon: "R", tag: "R 正向關係 · 團隊輔助",
      desc: "雙組員＋積極回應＋前輩，多人協力最能托底全隊。",
      cards: ["base_push", "base_push", "base_buf", "base_buf", "r_ask", "r_ask", "r_acr", "r_mentor", "r_boundary", "p_notice"]
    },
    growth: {
      id: "growth", name: "洞察成長", icon: "M+A", tag: "M+A 意義成就 · 後期起飛",
      desc: "雙常駐引擎＋三張任務進化牌，越打越強。",
      cards: ["base_push", "base_push", "base_buf", "base_buf", "m_anchor", "m_long", "a_draft", "a_habit", "a_break", "e_minstep"]
    }
  };

  ML.STARTER_DECK = ML.STARTER_DECKS.cleanse.cards;

  ML.ENEMIES = {
    rumination: {
      id: "rumination", name: "反覆回想", maxHp: 40, tag: "第 1 類壓力", icon: "R1",
      desc: "每回合幾乎都會疊加「反芻」或「自我批判」，用淨化或護盾應對。",
      intents: [
        { type: "debuffAttack", dmg: 7, debuff: "ruminate", stacks: 2, label: "攻擊 7 ＋ 反芻 2" },
        { type: "debuffAttack", dmg: 8, debuff: "ruminate", stacks: 2, label: "攻擊 8 ＋ 反芻 2" },
        { type: "debuffAttack", dmg: 5, debuff: "critic", stacks: 2, label: "攻擊 5 ＋ 批判 2" }
      ]
    },
    notif: {
      id: "notif", name: "訊息轟炸", maxHp: 42, tag: "第 2 類壓力", icon: "R2",
      desc: "頻繁製造「分心」與連擊，適合保護時段或界線卡。",
      intents: [
        { type: "debuffAttack", dmg: 6, debuff: "distract", stacks: 2, label: "攻擊 6 ＋ 分心 2" },
        { type: "multiAttack", dmg: 4, hits: 3, label: "連擊 4×3" },
        { type: "debuffAttack", dmg: 7, debuff: "distract", stacks: 2, label: "攻擊 7 ＋ 分心 2" }
      ]
    },
    compare: {
      id: "compare", name: "比較焦慮", maxHp: 44, tag: "第 3 類壓力", icon: "R3",
      desc: "強化自身攻擊並反覆施加「自我批判」，建議趁早淨化或快攻。",
      intents: [
        { type: "buff", amount: 2, label: "強化（攻擊 +2）" },
        { type: "debuffAttack", dmg: 8, debuff: "critic", stacks: 2, label: "攻擊 8 ＋ 批判 2" },
        { type: "debuffAttack", dmg: 7, debuff: "critic", stacks: 2, label: "攻擊 7 ＋ 批判 2" }
      ]
    },
    dump: {
      id: "dump", name: "臨時加塞", maxHp: 44, tag: "第 4 類壓力", icon: "R4",
      desc: "連續塞入分心與反芻壓力，用「協商界線」防禦兼反擊。",
      intents: [
        { type: "debuffAttack", dmg: 8, debuff: "distract", stacks: 2, label: "攻擊 8 ＋ 分心 2" },
        { type: "debuffAttack", dmg: 9, debuff: "ruminate", stacks: 2, label: "攻擊 9 ＋ 反芻 2" },
        { type: "debuffAttack", dmg: 6, debuff: "critic", stacks: 2, label: "攻擊 6 ＋ 批判 2" }
      ]
    },
    tutorial_dummy: {
      id: "tutorial_dummy", name: "小煩惱練習木人", maxHp: 22, tag: "教學關卡", icon: "T1",
      isTutorial: true,
      desc: "溫和的練習對手：幫你實際練習淨化負面、護盾全擋、0 費連打與召喚夥伴。",
      intents: [
        { type: "debuffAttack", dmg: 6, debuff: "ruminate", stacks: 1, label: "攻擊 6 ＋ 反芻 1" },
        { type: "attack", dmg: 5, label: "攻擊 5" },
        { type: "debuffAttack", dmg: 4, debuff: "distract", stacks: 1, label: "攻擊 4 ＋ 分心 1" }
      ]
    },
    boss_deadline: {
      id: "boss_deadline", name: "死線風暴", maxHp: 84, tag: "首領", icon: "BOSS",
      isBoss: true,
      desc: "高頻施加三種負面與重擊，善用淨化、護盾與夥伴互相回血。",
      intents: [
        { type: "debuffAttack", dmg: 9, debuff: "ruminate", stacks: 3, label: "攻擊 9 ＋ 反芻 3" },
        { type: "debuffAttack", dmg: 8, debuff: "distract", stacks: 2, label: "攻擊 8 ＋ 分心 2" },
        { type: "debuffAttack", dmg: 13, debuff: "critic", stacks: 2, label: "重擊 13 ＋ 批判 2" },
        { type: "buff", amount: 3, label: "蓄力（攻擊 +3）" }
      ]
    }
  };

  ML.EVENTS = [
    {
      id: "ev_acr",
      title: "走廊上的好消息",
      desc: "夥伴興沖沖說：「你幫忙改的那頁簡報被主管稱讚了！」怎麼回應？",
      options: [
        { label: "具體肯定並追問細節（獲得「積極回應」＋ HP +5）", effect: { addCard: "r_acr", heal: 5 } },
        { label: "簡單點頭去忙自己的（移除 1 張基礎牌）", effect: { trimStarter: true } }
      ]
    },
    {
      id: "ev_value",
      title: "晚間空檔的取捨",
      desc: "意外多出 1 小時完整空檔，你打算怎麼用？",
      options: [
        { label: "盤點重視的目標（花 5 HP，換 1 張 M 常駐牌）", effect: { dmg: 5, addRandomPillar: "M" } },
        { label: "關機好好休息（HP +10）", effect: { heal: 10 } }
      ]
    },
    {
      id: "ev_trim",
      title: "整理消耗習慣",
      desc: "有些基礎牌效率偏低，要趁現在精簡牌組嗎？",
      options: [
        { label: "移除 1 張基礎牌 ＋ HP +4", effect: { trimStarter: true, heal: 4 } },
        { label: "改補 1 張 A 任務進化牌", effect: { addRandomPillar: "A" } }
      ]
    },
    {
      id: "ev_ally",
      title: "卡關時要開口問嗎？",
      desc: "卡住的段落自己硬想可能要花兩倍時間。",
      options: [
        { label: "約前輩聊 15 分鐘（獲得「請教前輩」）", effect: { addCard: "r_mentor" } },
        { label: "拆小步自己推（獲得「專注通道」）", effect: { addCard: "e_channel" } }
      ]
    },
    {
      id: "ev_gamble",
      title: "未知的捷徑（高風險抉擇）",
      desc: "眼前有一條省時但狀況不明的岔路，你敢試試看嗎？",
      options: [
        {
          label: "放手一搏：50% 獲稀有強卡 ／ 50% 扣 8 HP 並帶反芻 2",
          effect: {
            risk: {
              chance: 0.5,
              good: { addEpic: true },
              bad: { dmg: 8, debuff: { ruminate: 2 } }
            }
          }
        },
        { label: "穩健整頓：回復 HP +10", effect: { heal: 10 } }
      ]
    },
    {
      id: "ev_overtime",
      title: "深夜靈感（高風險抉擇）",
      desc: "腦中突然閃過大膽做法，硬熬可能會分心與自責，但成功回報很高。",
      options: [
        {
          label: "趁熱推進：55% 獲稀有強卡＋HP +5 ／ 45% 帶分心 2＋批判 2",
          effect: {
            risk: {
              chance: 0.55,
              good: { addEpic: true, heal: 5 },
              bad: { debuff: { distract: 2, critic: 2 } }
            }
          }
        },
        { label: "整理節奏：移除 1 張基礎牌並 HP +4", effect: { trimStarter: true, heal: 4 } }
      ]
    }
  ];
})();
