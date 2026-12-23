# 心智迷宮 Mind Labyrinth

單人回合制卡牌構築 Roguelike（純前端、免後端、手機／電腦皆可直接遊玩）。

## PERMA 流派核心
- **P 正向情緒**：抽牌、淨化負面狀態（`反芻` / `分心` / `自我批判`）、回復餘裕。
- **E 投入心流**：同回合連續出牌疊加連段倍率。
- **R 正向關係**：召喚夥伴（組員／前輩）協戰與互助事件抉擇。
- **M 意義**：2 費常駐引擎牌，啟動後改寫整場戰鬥規則。
- **A 成就**：跨戰鬥累計達標後**永久進化**的任務型卡牌。

## 操作方式
- **手機／電腦皆可**：點 1 下手牌立即打出；點卡片右上 `?` 可隨時查看心理學原理。
- **電腦額外支援**：拖曳至上方敵人區出牌，以及快捷鍵 `1–8` 出牌、`E`/`Space` 結束回合、`M` 靜音、`Esc` 關閉彈窗。

## 本機預覽與驗證
```powershell
python -m http.server 8000
python tests/verify.py
```

## 介面與授權
- UI 規範參考 [hhikr/endfield-ui-skill](https://github.com/hhikr/endfield-ui-skill)
- 字型：`fonts/Saira.ttf`（SIL OFL 1.1，見 `fonts/Saira-OFL.txt`）
