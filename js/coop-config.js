/* ==========================================================================
   心智迷宮 Mind Labyrinth — Firebase 多人協力設定檔（範本）
   請勿提交私人後端管理金鑰；僅貼上 Firebase Web App 公開設定即可。
   實際安全防護請配合 firebase-rules.json 與 Google Cloud 網域白名單。
   詳細步驟請參閱 FIREBASE_SETUP.md
   ========================================================================== */
(() => {
  "use strict";

  const ML = (window.ML = window.ML || {});

  // 預設空白：填入以下欄位後即自動啟用多人協力連線模式。
  // 留空時，遊戲仍可 100% 單機遊玩，亦可在「多人」視窗中暫時貼上設定測試。
  ML.FIREBASE_CONFIG = {
    apiKey: "",
    authDomain: "",
    databaseURL: "",
    projectId: "",
    storageBucket: "",
    messagingSenderId: "",
    appId: ""
  };
})();
