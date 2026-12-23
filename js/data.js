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
    ruminate: { name: "反芻", desc: "回合開始扣等同層數的心理餘裕，之後 −1 層。" },
    distract: { name: "分心", desc: "下回合少抽 1 張牌，觸發後 −1 層。" },
    critic: { name: "自我批判", desc: "下張推進牌效果 −30%，觸發後 −1 層。" }
  };

  ML.CARDS = {
    // 基礎牌
    base_push: {
      id: "base_push", name: "直接處理", pillar: "B", cost: 1, type: "action",
      desc: "推進 6。",
      tip: "面對眼前的具體工作，先做最直接的推進。"
    },
    base_buf: {
      id: "base_buf", name: "深呼吸", pillar: "B", cost: 1, type: "skill",
      desc: "緩衝 +6。",
      tip: "短暫放慢呼吸，先穩住身體反應再做決定。"
    },

    // P 正向情緒：抽牌 / 淨化 / 緩衝
    p_breathe: {
      id: "p_breathe", name: "拉回此刻", pillar: "P", cost: 0, type: "skill",
      desc: "清除所有「分心」，抽 1 張牌。",
      tip: "正向情緒有助把被拉散的注意力重新收攏。"
    },
    p_notice: {
      id: "p_notice", name: "微小覺察", pillar: "P", cost: 1, type: "skill",
      desc: "抽 2 張牌；若身上有負面狀態，額外緩衝 +4。",
      tip: "拓寬與建構理論：留意具體正向細節可增加可用選項。"
    },
    p_attr: {
      id: "p_attr", name: "具體歸因", pillar: "P", cost: 1, type: "skill",
      desc: "淨化最多 2 層負面狀態，緩衝 +6。",
      tip: "三件好事歸因：區分可控行為，抵消反芻與自我批判。"
    },
    p_savor: {
      id: "p_savor", name: "停留片刻", pillar: "P", cost: 1, type: "skill", exhaust: true,
      desc: "緩衝 +8，抽 1 張，心理餘裕 +4。（每場限 1 次）",
      tip: "品味練習（Savoring）：刻意保留當下的好狀態以恢復餘裕。"
    },

    // E 投入心流：同回合連段倍率
    e_minstep: {
      id: "e_minstep", name: "切入最小步", pillar: "E", cost: 1, type: "action",
      desc: "推進 5，本回合連段 +1。",
      tip: "心流門檻：先切到 15 分鐘內可啟動的小任務。"
    },
    e_channel: {
      id: "e_channel", name: "專注通道", pillar: "E", cost: 1, type: "action",
      desc: "推進 5（每層連段額外 +2）；若連段 ≥ 2，再抽 1 張。",
      tip: "挑戰與能力對齊時，連續行動的產出會顯著放大。"
    },
    e_protect: {
      id: "e_protect", name: "保護時段", pillar: "E", cost: 1, type: "skill",
      desc: "緩衝 +6，連段 +1，清除 1 層「分心」。",
      tip: "關掉非緊急通知，才能守住專注連續性。"
    },
    e_chain: {
      id: "e_chain", name: "節奏加速", pillar: "E", cost: 0, type: "skill", exhaust: true,
      desc: "若本回合連段 ≥ 1，精力 +1、連段 +1。（每場限 1 次）",
      tip: "一旦進入專注狀態，啟動下一小步的阻力會大幅降低。"
    },

    // R 正向關係：夥伴協戰 / 界線
    r_ask: {
      id: "r_ask", name: "開口求助", pillar: "R", cost: 1, type: "ally",
      desc: "召喚【組員】2 回合（每回合自動推進 4、清 1 層自我批判）。",
      tip: "說清楚需要什麼協助，能把單打獨鬥轉為協作。"
    },
    r_acr: {
      id: "r_acr", name: "積極回應", pillar: "R", cost: 1, type: "skill",
      desc: "緩衝 +5；若場上有夥伴，立即觸發夥伴效果 2 次並 +1 回合。",
      tip: "Shelly Gable ACR：具體呼應對方貢獻能強化合作意願。"
    },
    r_boundary: {
      id: "r_boundary", name: "協商界線", pillar: "R", cost: 1, type: "skill",
      desc: "緩衝 +8；若敵方意圖含負面狀態，額外推進 5。",
      tip: "兼顧善意與自我負荷，清楚說明可行的順序與時間。"
    },
    r_mentor: {
      id: "r_mentor", name: "請教前輩", pillar: "R", cost: 1, type: "ally",
      desc: "抽 1 張牌，召喚【前輩】2 回合（每回合緩衝 +4、推進 3）。",
      tip: "借重他人經驗可快速降低試錯壓力。"
    },

    // M 意義：2 費常駐改寫規則 Engine
    m_anchor: {
      id: "m_anchor", name: "價值定錨", pillar: "M", cost: 2, type: "power",
      desc: "【常駐】每回合開始自動緩衝 +4、連段 +1。",
      tip: "明確的核心價值能在混亂中提供穩定的行動準則。"
    },
    m_long: {
      id: "m_long", name: "長期視角", pillar: "M", cost: 2, type: "power",
      desc: "【常駐】每次淨化負面或觸發夥伴時，額外推進 4。",
      tip: "把眼前的小修正連回長期目標，能持續累積推進力。"
    },
    m_focus: {
      id: "m_focus", name: "清楚取捨", pillar: "M", cost: 2, type: "power",
      desc: "【常駐】緩衝 +4；之後每回合抽牌 +1、精力 +1。",
      tip: "放棄無意義的忙碌消耗，把時間留給真正重要的事。"
    },

    // A 成就：跨戰達標永久進化 Quest
    a_draft: {
      id: "a_draft", name: "初稿推進", pillar: "A", cost: 1, type: "action",
      quest: { stat: "comboPlays", target: 3, label: "連段 ≥ 2 時出牌", evolveTo: "a_draft_plus" },
      desc: "推進 6。",
      tip: "WOOP：先完成粗糙初稿，達標後本卡永久進化。"
    },
    a_draft_plus: {
      id: "a_draft_plus", name: "穩定產出 ★", pillar: "A", cost: 1, type: "action", evolved: true,
      desc: "推進 11，連段 +1，抽 1 張牌。",
      tip: "已完成目標進化：連續推進成為你的穩定節奏。"
    },
    a_habit: {
      id: "a_habit", name: "微習慣鏈", pillar: "A", cost: 1, type: "skill",
      quest: { stat: "cleansed", target: 3, label: "淨化負面狀態", evolveTo: "a_habit_plus" },
      desc: "緩衝 +6。",
      tip: "低阻力重複練習可建立可持續的壓力緩衝。"
    },
    a_habit_plus: {
      id: "a_habit_plus", name: "心理韌性 ★", pillar: "A", cost: 1, type: "skill", evolved: true,
      desc: "緩衝 +10，淨化 1 層負面狀態，推進 3。",
      tip: "已完成目標進化：遇到干擾能迅速回穩。"
    },
    a_break: {
      id: "a_break", name: "任務拆解", pillar: "A", cost: 0, type: "skill",
      quest: { stat: "wins", target: 2, label: "擊破壓力節點", evolveTo: "a_break_plus" },
      desc: "抽 1 張牌，推進 3。",
      tip: "將大問題切成小段落，累計通關後永久進化。"
    },
    a_break_plus: {
      id: "a_break_plus", name: "節奏掌控 ★", pillar: "A", cost: 0, type: "skill", evolved: true, exhaust: true,
      desc: "抽 2 張牌，精力 +1。（每場限 1 次）",
      tip: "已完成目標進化：能主動調節一整回合的行動餘裕。"
    }
  };

  ML.REWARD_POOL = [
    "p_breathe", "p_notice", "p_attr", "p_savor",
    "e_minstep", "e_channel", "e_protect", "e_chain",
    "r_ask", "r_acr", "r_boundary", "r_mentor",
    "m_anchor", "m_long", "m_focus",
    "a_draft", "a_habit", "a_break"
  ];

  ML.STARTER_DECK = [
    "base_push", "base_push", "base_push",
    "base_buf", "base_buf", "base_buf",
    "p_notice",
    "e_minstep",
    "r_ask",
    "a_draft"
  ];

  ML.ENEMIES = {
    rumination: {
      id: "rumination", name: "反覆回想", maxHp: 40, tag: "STRESS 01",
      desc: "會把小失誤放大成反芻，建議用 P 類淨化或穩定緩衝處理。",
      intents: [
        { type: "debuffAttack", dmg: 7, debuff: "ruminate", stacks: 2, label: "壓力 7 ＋ 反芻 2" },
        { type: "attack", dmg: 10, label: "壓力 10" },
        { type: "debuffAttack", dmg: 4, debuff: "critic", stacks: 2, label: "壓力 4 ＋ 自我批判 2" }
      ]
    },
    notif: {
      id: "notif", name: "訊息轟炸", maxHp: 42, tag: "STRESS 02",
      desc: "連續推播製造分心與小壓力，適合用 E / 保護時段 / 界線應對。",
      intents: [
        { type: "debuffAttack", dmg: 6, debuff: "distract", stacks: 1, label: "壓力 6 ＋ 分心 1" },
        { type: "multiAttack", dmg: 4, hits: 3, label: "連擊 4×3" },
        { type: "attack", dmg: 9, label: "壓力 9" }
      ]
    },
    compare: {
      id: "compare", name: "比較焦慮", maxHp: 44, tag: "STRESS 03",
      desc: "會不斷強化自身壓力輸出，建議趁早用連段或夥伴快速推進。",
      intents: [
        { type: "buff", amount: 2, label: "焦慮升溫（壓力 +2）" },
        { type: "attack", dmg: 9, label: "壓力 9" },
        { type: "debuffAttack", dmg: 7, debuff: "critic", stacks: 1, label: "壓力 7 ＋ 自我批判 1" }
      ]
    },
    dump: {
      id: "dump", name: "臨時加塞", maxHp: 44, tag: "STRESS 04",
      desc: "非份內的工作突然丟來，善用「協商界線」可同時防禦與反推進。",
      intents: [
        { type: "debuffAttack", dmg: 8, debuff: "distract", stacks: 1, label: "壓力 8 ＋ 分心 1" },
        { type: "attack", dmg: 11, label: "壓力 11" },
        { type: "debuffAttack", dmg: 6, debuff: "ruminate", stacks: 2, label: "壓力 6 ＋ 反芻 2" }
      ]
    },
    boss_deadline: {
      id: "boss_deadline", name: "死線風暴", maxHp: 84, tag: "BOSS",
      isBoss: true,
      desc: "期末與提案壓力的總和：交替施加負面狀態、爆發重壓與短暫喘息。",
      intents: [
        { type: "debuffAttack", dmg: 9, debuff: "ruminate", stacks: 2, label: "壓力 9 ＋ 反芻 2" },
        { type: "debuffAttack", dmg: 8, debuff: "distract", stacks: 2, label: "壓力 8 ＋ 分心 2" },
        { type: "attack", dmg: 15, label: "爆發壓力 15" },
        { type: "buff", amount: 3, label: "短暫喘息（壓力 +3）" }
      ]
    }
  };

  ML.EVENTS = [
    {
      id: "ev_acr",
      title: "走廊上的好消息",
      desc: "夥伴興沖沖告訴你：「剛才你幫忙改的那頁簡報被主管稱讚了！」你要怎麼回應？",
      options: [
        { label: "具體肯定並追問細節（獲得「積極回應」卡＋心理餘裕 +5）", effect: { addCard: "r_acr", heal: 5 } },
        { label: "簡單說句「不錯耶」趕去忙自己的（刪除 1 張基礎牌，精簡牌組）", effect: { trimStarter: true } }
      ]
    },
    {
      id: "ev_value",
      title: "晚間空檔的取捨",
      desc: "下班／下課後意外多出 1 小時完整空檔，你打算把這份餘裕投入哪件事？",
      options: [
        { label: "盤點真正重視的目標（花 5 餘裕，換 1 張 M 類核心牌）", effect: { dmg: 5, addRandomPillar: "M" } },
        { label: "關機好好休息（回復心理餘裕 +10）", effect: { heal: 10 } }
      ]
    },
    {
      id: "ev_trim",
      title: "放下無效的消耗習慣",
      desc: "你注意到有些習慣牌常常卡手、推進效率低。要趁現在整理嗎？",
      options: [
        { label: "精簡掉 1 張基礎牌（降低抽到廢牌機率）", effect: { trimStarter: true, heal: 4 } },
        { label: "改為補進 1 張 A 類任務進化牌", effect: { addRandomPillar: "A" } }
      ]
    },
    {
      id: "ev_ally",
      title: "是否先開口請教？",
      desc: "前面卡住的段落如果自己硬想可能要花兩倍時間。",
      options: [
        { label: "主動約前輩聊 15 分鐘（獲得「請教前輩」卡）", effect: { addCard: "r_mentor" } },
        { label: "自己先拆小步硬推（獲得「專注通道」卡）", effect: { addCard: "e_channel" } }
      ]
    }
  ];
})();
