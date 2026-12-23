/* ==========================================================================
   心智迷宮 Mind Labyrinth — Firebase 多人協力公開設定
   注意：Firebase Web App 設定屬公開前端識別資訊，不包含任何後端管理私鑰。
   實際存取防護由 firebase-rules.json 與 Google Cloud API Key 網域白名單負責。
   ========================================================================== */
(() => {
  "use strict";

  const ML = (window.ML = window.ML || {});

  ML.FIREBASE_CONFIG = {
    apiKey: "AIzaSyAWXRQVI2uy6KGDDFEPNk6fzGg7D_31U2Q",
    authDomain: "mind-labyrinth-70d72.firebaseapp.com",
    databaseURL: "https://mind-labyrinth-70d72-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "mind-labyrinth-70d72",
    storageBucket: "mind-labyrinth-70d72.firebasestorage.app",
    messagingSenderId: "788991219712",
    appId: "1:788991219712:web:d86887de72148cf5e960e5"
  };
})();
