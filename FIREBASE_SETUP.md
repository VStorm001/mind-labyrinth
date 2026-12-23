# 多人協力推塔設定教學（Firebase Realtime Database）

《心智迷宮》支援 **2～4 人即時協力推塔**（同時出牌、共用放大血量的敵人、真正把「開口求助／積極回應」送給隊友）。因遊戲託管在純靜態 GitHub Pages，只需申請一個**免費 Firebase Spark 方案**即可啟用。

## 步驟（約 3 分鐘）

1. **建立專案**：前往 [Firebase Console](https://console.firebase.google.com/) → 新增專案（關閉 Google Analytics 可更快速）。
2. **啟用 Realtime Database**：左側「建構」→「Realtime Database」→「建立資料庫」→ 選 `asia-southeast1`（新加坡，台灣延遲低）→ 先選「以鎖定模式啟動」。
3. **套用安全規則**：切換到「規則（Rules）」分頁，將本專案 [firebase-rules.json](./firebase-rules.json) 的內容整段貼上並按「發佈」。
   - 此規則會關閉整個 `/rooms` 清單讀取（必須知道 4 碼房號才能讀取）、限制欄位型別／數值上限與字串長度。
4. **取得 Web App 設定**：專案設定（齒輪）→「您的應用程式」→ 點 `</>` 新增網頁應用程式 → 複製 `firebaseConfig` 物件。
5. **填入設定**：
   - **正式公開給所有人用**：把 `firebaseConfig` 貼到 [js/coop-config.js](./js/coop-config.js) 的 `ML.FIREBASE_CONFIG`，重新上傳至 GitHub 即可。
   - **先自己測試**：不用改檔，直接開啟遊戲點頂部「**多人**」→「貼上 Firebase 設定 JSON」即可立即測試（僅儲存在自己的瀏覽器）。
6. **建議安全設定（非常重要）**：前往 Google Cloud Console →「API 和服務」→「憑證」→ 編輯 Browser API Key → 應用程式限制選「網站」→ 僅允許：
   - `https://vstorm001.github.io/*`
   - （本機測試時可暫時加上 `http://localhost:*` 與 `http://127.0.0.1:*`）
   - 並在 Firebase Realtime Database 用量中偶爾留意免費額度（Spark 方案為 100 同時連線／1 GB 儲存／每月 10 GB 下載，不會產生超額費用）。

## 人數與玩法說明
- **推薦人數**：2～4 人（房間上限 4 人）。
- **敵人 HP 縮放**：`單人基礎 HP × (1 + 0.7 × (人數 − 1))`（例：2 人為 `1.7×`、3 人為 `2.4×`、4 人為 `3.1×`）。
- **R（正向關係）卡多人效果**：
  - `開口求助`：為自己＋血量最低的隊友送出「組員支援」（護盾 +6＋清 1 層負面）。
  - `積極回應`：若 15 秒內有隊友剛出牌，呼應對方並讓雙方各獲護盾 +4、自己抽 1 張。
  - `請教前輩`：自己召喚前輩＋全隊共享護盾 +3。
