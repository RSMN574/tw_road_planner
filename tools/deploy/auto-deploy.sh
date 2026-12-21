#!/usr/bin/env bash
# auto-deploy.sh — server_2 自動部署（由伺服器自己拉，不開任何連入的連接埠）
#
# 由 cron 每幾分鐘執行一次：
#   1. git fetch：origin/master 有新的 commit 嗎？沒有就結束
#   2. 問 GitHub：那個 commit 的 CI（job 名稱 test）通過了嗎？還在跑或失敗 → 這次不部署（失敗的不會再試）
#   3. 工作目錄有沒有在伺服器上改過的檔案？有就停下來（不覆蓋）
#   4. git merge --ff-only → node build.mjs → pm2 restart → 檢查 /api/v1/health
#   5. 任何一步失敗：切回原本的 commit、重新打包、重新啟動，記下這個 commit 不再嘗試
#
# 設定：同資料夾的 deploy.env（不進 git；範例見 deploy.env.example）或環境變數。說明：docs/DEPLOY.md
# 手動試跑：DRY_RUN=1 tools/deploy/auto-deploy.sh（只檢查、不部署）
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -f "$HERE/deploy.env" ] && . "$HERE/deploy.env"

REPO_DIR="${DEPLOY_REPO_DIR:-$(cd "$HERE/../.." && pwd)}"
BRANCH="${DEPLOY_BRANCH:-master}"
GITHUB_REPO="${DEPLOY_GITHUB_REPO:-RSMN574/tw_road_planner}"
CHECK_NAME="${DEPLOY_CHECK_NAME:-test}"
PM2_NAME="${DEPLOY_PM2_NAME:-index}"
HEALTH_URL="${DEPLOY_HEALTH_URL:-}"                      # 例：http://127.0.0.1:3000/map/api/v1/health（必填）
HEALTH_TIMEOUT_S="${DEPLOY_HEALTH_TIMEOUT_S:-180}"
STATE_DIR="${DEPLOY_STATE_DIR:-$REPO_DIR/.cache/deploy}"  # .cache 在 .gitignore 裡
DRY_RUN="${DRY_RUN:-0}"
# 伺服器自己會改的資料（例如 data/osm/raw/manifest.json＝OSM 下載紀錄，早期誤放進 git）：檢查「有沒有改過的檔案」時不算，程式碼的 commit 不會動到這些
IGNORE_DIRTY="${DEPLOY_IGNORE_DIRTY:-data/}"

mkdir -p "$STATE_DIR"
LOG="$STATE_DIR/deploy.log"
log() { printf '%s %s\n' "$(date '+%F %T')" "$*" | tee -a "$LOG"; }
die() { log "✗ $*"; exit 1; }

# 同時只跑一個（cron 每 5 分鐘一次，上一次還在部署時直接跳過）
exec 9>"$STATE_DIR/lock"
command -v flock >/dev/null && { flock -n 9 || exit 0; }

[ -f "$STATE_DIR/paused" ] && exit 0                               # 暫停自動部署：touch .cache/deploy/paused；恢復：刪掉這個檔
[ -n "$HEALTH_URL" ] || die "沒有設定 DEPLOY_HEALTH_URL（見 tools/deploy/deploy.env.example）"
for c in git node curl pm2; do command -v "$c" >/dev/null || die "找不到 $c（cron 的 PATH 比較短：在 deploy.env 設定 PATH）"; done
cd "$REPO_DIR" || die "找不到 $REPO_DIR"

cur_branch="$(git symbolic-ref --short -q HEAD || echo '(detached)')"
[ "$cur_branch" = "$BRANCH" ] || die "伺服器目前在 $cur_branch，不是 $BRANCH：先手動 git switch $BRANCH（見 docs/DEPLOY.md）"

git fetch -q origin "$BRANCH" || die "git fetch 失敗"
local_sha="$(git rev-parse HEAD)"; remote_sha="$(git rev-parse "origin/$BRANCH")"
[ "$local_sha" = "$remote_sha" ] && exit 0                       # 沒有新版本：不寫記錄
git merge-base --is-ancestor "$local_sha" "$remote_sha" || die "origin/$BRANCH 不是目前版本的後續（有人改寫了歷史？）：不自動部署"
short="${remote_sha:0:7}"
[ -f "$STATE_DIR/failed-$remote_sha" ] && exit 0                 # 這個 commit 部署失敗過：等下一個 commit

# ---- CI 通過了嗎（GitHub 公開 API，公開 repo 不用 token；未登入每小時 60 次，每 5 分鐘一次夠用）----
api="https://api.github.com/repos/$GITHUB_REPO/commits/$remote_sha/check-runs?per_page=100"
auth=(); [ -n "${GITHUB_TOKEN:-}" ] && auth=(-H "Authorization: Bearer $GITHUB_TOKEN")
json="$(curl -fsS -m 20 -H 'Accept: application/vnd.github+json' "${auth[@]}" "$api")" || die "查詢 CI 狀態失敗（$api）"
ci="$(printf '%s' "$json" | CHECK_NAME="$CHECK_NAME" node -e '
  let s = ""; process.stdin.on("data", d => s += d).on("end", () => {
    const runs = (JSON.parse(s).check_runs || []).filter(r => r.name === process.env.CHECK_NAME);
    if (!runs.length) return console.log("none");
    if (runs.some(r => r.status !== "completed")) return console.log("pending");
    console.log(runs.every(r => r.conclusion === "success") ? "success" : "failure");
  });')"
case "$ci" in
  success) ;;
  pending|none) exit 0 ;;                                         # 還在跑（或還沒開始）：下次再看
  failure) log "· $short 的 CI 沒有通過，不部署"; touch "$STATE_DIR/failed-$remote_sha"; exit 0 ;;
  *) die "看不懂 CI 狀態：$ci" ;;
esac

# ---- 伺服器上不能有改過的檔案（不覆蓋）----
excl=(); for p in $IGNORE_DIRTY; do excl+=(":(exclude)$p"); done
if ! git diff --quiet -- . "${excl[@]}" || ! git diff --cached --quiet -- . "${excl[@]}"; then die "伺服器上有改過、還沒提交的檔案（git status 看是哪些；$IGNORE_DIRTY 底下的不算）：不自動部署"; fi

log "→ 部署 ${local_sha:0:7} → $short（$(git log -1 --format=%s "$remote_sha")）"
[ "$DRY_RUN" = "1" ] && { log "  DRY_RUN=1：只檢查，不部署"; exit 0; }

health_ok() {   # $1＝期望的版本；重啟後新的程序要回應 200、版本相符
  local want="$1" t0 body
  t0=$(date +%s)
  while [ $(( $(date +%s) - t0 )) -lt "$HEALTH_TIMEOUT_S" ]; do
    sleep 5
    body="$(curl -fsS -m 10 "$HEALTH_URL" 2>/dev/null)" || continue
    if printf '%s' "$body" | WANT="$want" node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s),d=j.data||j;process.exit(d.version===process.env.WANT?0:1)}catch{process.exit(1)}})'; then return 0; fi
  done
  return 1
}
restart() { pm2 restart "$PM2_NAME" >/dev/null; }                   # 不加 --update-env：沿用 pm2 原本的環境變數（例如 NODE_OPTIONS 記憶體上限）
pkg_version() { node -p "require('./package.json').version"; }

rollback() {
  log "  ↩ 切回 ${local_sha:0:7}"
  touch "$STATE_DIR/failed-$remote_sha"
  git reset -q --keep "$local_sha" || { log "  ✗ 切回失敗：請手動處理（git status）"; exit 1; }
  node build.mjs >>"$LOG" 2>&1 || log "  ✗ 舊版重新打包也失敗"
  restart || log "  ✗ pm2 restart 失敗"
  health_ok "$(pkg_version)" && log "  ✓ 已回到 ${local_sha:0:7}" || log "  ✗ 回到舊版後健康檢查仍失敗：請手動檢查（pm2 logs $PM2_NAME）"
  exit 1
}

git merge -q --ff-only "origin/$BRANCH" || die "git merge --ff-only 失敗"
node build.mjs >>"$LOG" 2>&1 || { log "  ✗ node build.mjs 失敗"; rollback; }
restart || { log "  ✗ pm2 restart 失敗"; rollback; }
want="$(pkg_version)"
health_ok "$want" || { log "  ✗ 健康檢查失敗（$HEALTH_URL 在 ${HEALTH_TIMEOUT_S} 秒內沒有回應版本 $want）"; rollback; }
log "  ✓ 部署完成：$short（版本 $want）"
