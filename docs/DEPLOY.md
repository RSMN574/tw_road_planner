# CI／CD：測試通過就自動部署到 server_2

```
push / PR ──► GitHub Actions（.github/workflows/ci.yml）：npm test
                     │ 通過
merge 到 master ─────┘
                     ▼
server_2 的 cron 每 5 分鐘：tools/deploy/auto-deploy.sh
  git fetch → master 有新 commit 且 CI（test）通過？
     → git merge --ff-only → node build.mjs → pm2 restart → 檢查 /api/v1/health
     → 任何一步失敗：切回上一版、重新啟動，這個 commit 不再嘗試
```

- **伺服器自己去拉**：不開任何連入的連接埠、GitHub 上沒有東西能在 server_2 執行程式（repo 是公開的，所以不用自架執行器）。合併後最多 5 分鐘部署。
- 只部署 **master**，而且只部署 CI 通過的 commit。
- `.env`、`data/`、`.cache/`（道路圖、大眾運輸資料）不受影響（git 不管這些檔案）。大眾運輸資料同步（`transit-sync`）不在部署流程裡，照原本的排程。
- `pm2 restart` 不加 `--update-env`：沿用 pm2 原本的環境變數（例如 `NODE_OPTIONS=--max-old-space-size=…`）。

## 一、GitHub 設定（一次）

1. `.github/workflows/ci.yml` 進 master 後，Actions 分頁會出現「CI」，每次 push、PR 都跑 `npm test`。
2. 建議：Settings → Branches → 新增 master 的規則，勾「Require status checks to pass before merging」並選 `test`。這樣沒通過測試的不能合併。

## 二、server_2 設定（一次）

```bash
cd /home/rsmn/server/bus-planner

# 1. 伺服器改成追蹤 master（之前是 feature/v1.11-map-transit-nav）
git status                                   # 必須是乾淨的（沒有改過的檔案）
git fetch origin
git log --oneline origin/master..origin/feature/v1.11-map-transit-nav   # 應該沒有輸出（功能分支的東西都已經在 master）
git switch master 2>/dev/null || git switch -c master --track origin/master
git merge --ff-only origin/master
node build.mjs && pm2 restart index

# 2. 設定
cp tools/deploy/deploy.env.example tools/deploy/deploy.env
which node pm2                               # 把這兩個的資料夾寫進 deploy.env 的 PATH（cron 的 PATH 很短）
nano tools/deploy/deploy.env                 # 改 PATH、DEPLOY_HEALTH_URL（server_2 的埠）、pm2 名稱（pm2 list 看）

# 3. 試跑（只檢查、不部署）
DRY_RUN=1 bash tools/deploy/auto-deploy.sh; cat .cache/deploy/deploy.log
#   沒有新版本時不會有輸出；有新版本會寫「→ 部署 … DRY_RUN=1：只檢查，不部署」

# 4. 排程：每 5 分鐘
crontab -e
#   加這一行（路徑照實際的）：
#   */5 * * * * bash /home/rsmn/server/bus-planner/tools/deploy/auto-deploy.sh >/dev/null 2>&1
```

## 三、平常

| 要做的事 | 指令（在 bus-planner 資料夾） |
|---|---|
| 看部署記錄 | `tail -50 .cache/deploy/deploy.log` |
| 暫停自動部署 | `touch .cache/deploy/paused`（恢復：`rm .cache/deploy/paused`） |
| 失敗的 commit 再試一次 | `rm .cache/deploy/failed-<完整 commit>` |
| 換回某一版 | 先暫停，再 `git switch --detach <commit> && node build.mjs && pm2 restart index`；要回到自動部署：`git switch master` 再刪掉 paused |

記錄裡的符號：`→` 開始部署、`✓` 成功、`✗` 失敗、`↩` 切回上一版、`·` CI 沒過而略過。

## 什麼時候不會部署

- CI 還在跑、或那個 commit 沒有名稱為 `test` 的 CI（例如加入 ci.yml 之前的 commit）→ 等下一次。
- CI 失敗 → 記下來，不部署，等下一個 commit。
- 伺服器上有改過、還沒提交的檔案 → 停下來（不覆蓋），記錄寫 ✗；處理完（`git status`）才會繼續。
  `data/` 底下的不算（例如 `data/osm/raw/manifest.json` 是伺服器自己的 OSM 下載紀錄，會一直被改），程式碼的 commit 不會動到這些；要改範圍用 `DEPLOY_IGNORE_DIRTY`。
- 伺服器不在 master 分支、或 master 的歷史被改寫（不是快轉）→ 停下來。
- 部署失敗（打包失敗、pm2 重啟失敗、180 秒內健康檢查沒有回應新版本）→ 切回上一版，這個 commit 不再嘗試。

健康檢查比對的是 `package.json` 的版本：只改程式、沒改版本號的 commit 也會部署，檢查的是伺服器重新啟動後有回應、而且版本正確。
