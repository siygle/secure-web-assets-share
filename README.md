# Secure Share — 個人資源分享工具

一個自建在 Cloudflare 上的 drop.new 風格工具：把靜態資料夾 / 檔案拖進管理介面就即時上線，
回你一條**同 domain、帶 token、可設定有效時間**的分享連結；附資源目錄總覽,可隨時撤銷、追蹤使用。

- **管理介面只有 owner 能用**（OWNER_KEY 保護，建議再加 Cloudflare Access）。
- **分享連結 = 持有即可看**，可設定到期時間、開啟次數上限，可隨時撤銷。
- 同一個 domain，靠不同 token 區隔不同資源：`/r/<id>/?t=<token>`。

## 運作方式

| 元件 | 角色 |
|------|------|
| Cloudflare Pages | 部署這個專案（管理介面 + Functions） |
| Pages Functions | 上傳、簽發 token、驗證、把 R2 檔案串流出去 |
| R2（`BUCKET`） | 存放每個資源的靜態檔案，key 為 `res/<id>/<相對路徑>` |
| KV（`RESOURCES`） | 存資源中繼資料：名稱、到期、開啟次數、檔案清單 |

分享連結驗證採 HMAC 簽章 token（`<id>.<簽章>`）＋ KV 記錄狀態：簽章不對、找不到記錄、
已撤銷、已過期、超過次數上限都會被擋。token 本身不存進 KV，所以即使 KV 外洩也無法偽造連結。

## 目錄結構

```
functions/
  _middleware.js                      根路徑導向 /admin
  r/[id]/[[path]].js                  /r/:id/*  → 從 R2 取檔、token 驗證
  api/owner/
    resources.js                      GET 目錄 / POST 建立
    resources/[id].js                 GET 明細 / PATCH 撤銷·改期 / DELETE 刪除
    resources/[id]/files.js           PUT 上傳單一檔案
    resources/[id]/commit.js          POST 完成（寫入檔案清單與 entry）
lib/
  token.js                            HMAC、token、KV 記錄、使用追蹤
  http.js                             JSON 回應、owner 金鑰檢查
  mime.js                             副檔名 → content-type
public/admin/index.html               owner 管理介面（拖放 + 目錄）
wrangler.toml                         KV / R2 綁定
```

## 安裝與部署

1. 安裝並登入 wrangler

   ```bash
   npm install
   npx wrangler login
   ```

2. 建立 KV 與 R2，並把 KV id 填回 `wrangler.toml`

   ```bash
   npx wrangler kv namespace create RESOURCES
   npx wrangler r2 bucket create secure-share-files
   ```

3. 設定兩個密鑰（部署環境）

   ```bash
   npx wrangler pages secret put SECRET       # 隨機長字串，用來簽 token
   npx wrangler pages secret put OWNER_KEY    # 你的管理介面密碼
   ```

4. 部署

   ```bash
   npm run deploy
   ```

5. 打開 `https://<你的專案>.pages.dev/admin/`，輸入 OWNER_KEY，把資料夾拖進去即可。

## 本地開發

```bash
cp .dev.vars.example .dev.vars   # 填入 SECRET 與 OWNER_KEY
npm run dev
```

## 使用

- **佈署**：拖一個資料夾（或多個檔案、單一 HTML）到拖放區。會自動去掉最外層資料夾，
  並挑選進入點（優先 `index.html`，其次第一個 `.html`）。完成後連結會自動複製到剪貼簿。
- **設定**：拖放前可填名稱、有效小時數、開啟次數上限（皆可留空）。
- **目錄**：下方列出所有資源 —— 數量、檔案數與總大小、狀態、到期、開啟次數、最近使用；
  「內容」可展開檔案清單，並可撤銷 / 恢復 / 永久刪除。

靜態網站請使用**相對路徑**（`./style.css`、`img/x.png`），因為內容是放在 `/r/<id>/` 子路徑下。

## 安全建議

- **真正鎖死 owner**：在 Cloudflare Zero Trust 為 `/admin` 與 `/api/owner/*` 套一條 Access 政策
  （只允許你的 Google / email），就算 OWNER_KEY 外洩也進不來。零程式碼。
- 分享連結是「持有即可看」模型，會被轉發；要追到個人或更高機密請改用身分驗證。
- 純無狀態 token 已升級為 KV 記錄，所以**可單獨撤銷**，cookie 持有者也會在下一個請求被擋下。
- 換掉 `SECRET` 會一次讓所有既有連結失效（緊急全撤時可用）。

## 限制與後續

- KV 為最終一致性，高併發下開啟次數偶爾可能少算 —— 對個人用途無妨。
- 單檔上傳走一個請求（Free 方案單請求上限 100MB）；超大影片不適合。
- 目前不自動解壓 zip（拖 zip 會被當單一檔案）。若需要，可在前端用 fflate 解開後再上傳。
- R2 免費額度：10GB 儲存、每月 1M 寫入 / 10M 讀取、零 egress，足夠個人資源分享。
