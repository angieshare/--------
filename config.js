/**
 * ╔══════════════════════════════════════════════════╗
 * ║           記帳工具 - 設定檔 config.js            ║
 * ║  請填寫以下兩個變數，即可啟動應用程式             ║
 * ╚══════════════════════════════════════════════════╝
 *
 * 步驟 1：取得 Google OAuth Client ID
 *   → 前往 https://console.cloud.google.com/
 *   → 建立專案 → APIs & Services → Credentials
 *   → 建立 OAuth 2.0 Client ID（類型選 Web application）
 *   → 在「已授權的 JavaScript 來源」加入你的網域或 http://localhost
 *   → 複製 Client ID 貼到下方
 *
 * 步驟 2：取得 Google 試算表 ID
 *   → 開啟你的 Google 試算表
 *   → 從網址列複製 spreadsheetId：
 *     https://docs.google.com/spreadsheets/d/【這段就是ID】/edit
 *   → 複製後貼到下方
 */

const CONFIG = {
  // 填入你的 Google OAuth 2.0 Client ID
  CLIENT_ID: "120726833175-lbhnsqf780dvvcjn12oktqb7bok7b3t0.apps.googleusercontent.com",

  // 填入你的 Google 試算表 ID
  SPREADSHEET_ID: "1_l_lYSKoRRTYes_TyZjiDjpxzTZOUqtcJVOkyus-9SY",

  // 工作表名稱（若你的試算表工作表名稱不同，請一併修改）
  SHEET_RECORDS: "記帳紀錄",
  SHEET_FIELDS: "欄位表",

  // Google Sheets API 端點（不需修改）
  API_BASE: "https://sheets.googleapis.com/v4/spreadsheets",

  // OAuth Scope（不需修改）
  SCOPES: "https://www.googleapis.com/auth/spreadsheets",
};
