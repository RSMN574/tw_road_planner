# 台灣通（bus-planner）完整技術介紹

版本 v1.23.0（2026-12-02）。本文件說明整個系統的架構、資料、圖論模型與保存格式、道路與大眾運輸的路徑演算法、導航演算法、即時資料、地點搜尋、地圖呈現、部署與效能設計。所有數字除非另外註明，都是在本機以 2026-11-17 的全台 OSM 資料與真實 TDX 資料量測。

---

## 目錄

1. [系統概觀](#1-系統概觀)
2. [整體架構](#2-整體架構)
3. [資料來源與處理流程](#3-資料來源與處理流程)
4. [圖論模型：道路圖如何建立](#4-圖論模型道路圖如何建立)
5. [圖的保存格式與載入](#5-圖的保存格式與載入)
6. [道路路徑演算法](#6-道路路徑演算法)
7. [行程時間模型](#7-行程時間模型)
8. [大眾運輸：資料模型與 RAPTOR](#8-大眾運輸資料模型與-raptor)
9. [即時資料：公車、路況、道路事件、停車充電](#9-即時資料公車路況道路事件停車充電)
10. [速限服務](#10-速限服務speedlimitservice)
11. [地點搜尋](#11-地點搜尋poi)
12. [地圖呈現](#12-地圖呈現)
13. [導航演算法](#13-導航演算法)
14. [前端架構](#14-前端架構)
15. [伺服器架構與 API](#15-伺服器架構與-api)
16. [效能與載入速度](#16-效能與載入速度)
17. [測試](#17-測試)
18. [已知限制](#18-已知限制)
19. [部署：獨立執行與掛進既有 Express 伺服器](#19-部署獨立執行與掛進既有-express-伺服器)
20. [版本沿革（v1.15 以後）](#20-版本沿革v115-以後)

---

## 1. 系統概觀

台灣通是一個**全台灣的地圖、路線規劃、大眾運輸與 GPS 導航系統**：

| 功能 | 內容 |
|---|---|
| 道路路線 | 汽車、大型重機、一般機車、腳踏車、步行；最快／最短、途經點、轉向限制（含時段）、單行、通行權、渡輪、即時路況與道路事件加權；一般機車標示兩段式左轉 |
| 大眾運輸 | 台鐵、高鐵、捷運（7 系統）、輕軌、全台 22 縣市公車、公路客運、台灣好行；時刻表路由（RAPTOR）、票價、步行轉乘 |
| 即時 | TDX 即時路況（紅黃綠）、道路事件、公車即時到站與車輛位置、停車剩餘車位、充電槍狀態 |
| 地圖 | 向量圖磚、z5～z21、2D／3D、建築 2.5D、深色模式 |
| 導航 | GPS 濾波、HMM 路線吸附、偏航偵測與伺服器重新規劃、分段 ETA、語音、自動鏡頭、速度與速限 |
| 搜尋 | 約 22.7 萬筆地點（OSM 約 20 萬＋TDX 停車／充電＋觀光署餐飲、旅宿、景點）、料理類型、連鎖店分店、路名、經緯度 |

**設計原則**
- **零依賴**：伺服器只用 Node.js 內建模組（`node:http`、`node:zlib`、`node:worker_threads`…）；前端是原生 JavaScript＋SVG，沒有框架、沒有 npm 套件。PBF 解碼、protobuf、二進位圖檔、A*、RAPTOR、HMM 全部自己實作。
- **不假造資料**：沒有來源的數值一律標示「未知」「推估」「資訊不足」，不填猜測值（例如沒有速限標籤就是「速限未知」）。
- **計算在伺服器**：全台道路圖約 300 MB，不送到瀏覽器；瀏覽器只拿看得到的圖磚與算好的路線。

程式規模：約 11,600 行 JavaScript（網頁 43 個模組、伺服器、工具、地圖 SDK）。

---

## 2. 整體架構

```mermaid
flowchart LR
  subgraph Browser[瀏覽器（dist/index.html 單檔＋Service Worker）]
    UI[UI 外殼／搜尋／路線卡] --> R[SVG 繪圖：底圖、路線、圖層]
    NAV[導航：GPS 濾波 → 吸附 → ETA → 語音／鏡頭／速度]
  end
  subgraph Main[伺服器主執行緒 server.mjs]
    H[HTTP 路由、限流、ETag、br/gzip]
    C[LRU 快取＋請求合併]
    TD[圖磚磁碟快取]
    RT[即時資料：BusRealtimeService＋RealtimeDataCache]
    PX[TDX 代理 /tdx]
    POLL[定時：路況 5 分、大眾運輸 6 小時、停車充電與觀光資料每 7 天]
  end
  subgraph Worker[計算執行緒 route-worker.mjs（WORKERS 個）]
    OE[osm-engine：路線、圖磚、最近道路、路名]
    TE[transit-engine：RAPTOR]
    TR[道路事件、即時路況對應]
    PO[POI 索引、速限服務]
  end
  Browser -- /api/v1/* --> H
  H --> C --> Worker
  RT -- 只抓有人在看的 --> TDX[(TDX API)]
  POLL --> TDX
  Worker --> FS[(data/osm/graph、.cache)]
```

- **主執行緒**只做 I/O：HTTP、快取、TDX 呼叫、寫檔。CPU 重的計算（路徑搜尋、RAPTOR、圖磚產生）都在**背景執行緒**，每個執行緒各自載入一份道路圖（`WORKERS=N` → 記憶體約 N 倍）。單次計算超過 `WORKER_TIMEOUT_MS`（預設 60 秒）回 504 並重開該執行緒。
- 執行緒之間只傳 JSON 可序列化的結果（`postMessage`）；主執行緒的 `osmCall` 以「OSM 圖版本＋參數」為鍵做 LRU 快取，同時進來的相同請求只算一次（`deduper`）。
- 也可以掛進既有的 Express 伺服器（`server/express-mount.mjs`，例如正式站 `app.use('/map', busPlanner())`），見 §19。

---

## 3. 資料來源與處理流程

### 3.1 離線建置（`npm run setup` 一鍵完成，也可分開執行）

| 指令 | 輸入 → 輸出 | 時間／大小（全台） |
|---|---|---|
| `osm:download` | Geofabrik 台灣 PBF → `data/osm/raw/*.osm.pbf` | 329 MB |
| `osm:build` | PBF → 道路圖 `osm-graph.twosm`＋稽核報告 | 303 MB；140.7 萬頂點、182.5 萬邊、82.4 萬條 way |
| `osm:alt` | 道路圖 → 地標表 `osm-alt.bin`（5 種運具） | 169 MB |
| `osm:buildings` | PBF → `osm-buildings.twbld` | 75 MB |
| `osm:poi` | PBF → `osm-poi.json.gz`（v1.22.2 起格式版本 2，多了料理類型 `cuis`） | 5.7 MB；約 20 萬筆 |
| `osm:speedlimits` | PBF → `speed-extra.json`（時段、可變、依標誌登錄的速限） | 29 KB；11 秒 |
| `osm:lanes` | PBF → `lanes-extra.json`（車道箭頭、方向車道數、機車與公車車道） | 24 秒 |
| `osm:roads` | PBF＋道路圖 → `roads.twrix`（路名、路口、門牌）、`signs-extra.json`（出口與方向） | 76 秒，84 MB |
| `lookup:sync` | 地點＋路名 → MySQL `bp_poi`、`bp_poi_suffix`、`bp_road`、`bp_road_suffix`、`bp_meta`（選用） | 1～2 分鐘；字尾約 211 萬列 |

`data/osm/graph/current.json` 指向目前使用的版本資料夾；重建時寫新資料夾，舊的保留（可回復）。

### 3.2 TDX 同步（需要金鑰，放在伺服器的 `.env`）

| 資料 | 工具／週期 | 存放 |
|---|---|---|
| 大眾運輸靜態（站、路線、班表、票價、轉乘、線型） | `transit-sync`；伺服器每 6 小時只抓到期的 | `.cache/transit/raw/*.json.gz` |
| 道路事件 | `traffic-sync` | `.cache/traffic/events.json` |
| 即時路況（路段、線形、速度、壅塞等級） | `traffic-flow-sync`；伺服器每 5 分鐘 | `.cache/traffic/flow-*.json.gz` |
| 停車場、充電站靜態 | `places-sync`；伺服器每 7 天 | `.cache/places/` |
| 觀光署餐飲、旅宿、景點（v1.23） | `tourism-sync`；伺服器每 7 天 | `.cache/places/tourism-static.json.gz` |
| 公車即時、停車即時車位、充電槍狀態 | 有人查看時才取（快取 15 秒～3 分鐘） | 記憶體 |

每種資料各自有更新週期；內容雜湊沒變就不重建（增量更新）；抓失敗保留舊檔並記錄錯誤。

---

## 4. 圖論模型：道路圖如何建立

### 4.1 PBF 讀取（`server/osm/pbf.mjs`）
自寫的 OSM PBF 解碼器：檔案是連續的「長度＋BlobHeader＋Blob」，Blob 以 zlib（或 Node 22.15＋的 zstd）壓縮，內含 protobuf 的 PrimitiveBlock。同步串流讀取，不會把 329 MB 全讀進記憶體。座標以整數「1e-7 度」處理（避免浮點誤差）；OSM id 超過 2³²，以 JS number（2⁵³ 內精確）保存。建圖讀兩趟：第一趟讀 way 與 relation，第二趟只讀含有需要的 node 的區塊。

### 4.2 頂點與邊（`server/osm/topology.mjs`）

| 規則 | 說明 |
|---|---|
| 頂點只來自 OSM node | 以 node id 判斷同一點，**絕不用座標四捨五入合併** |
| 什麼 node 會變頂點 | 道路端點、兩條以上道路共用的 node、障礙物（barrier）、缺資料處的兩側、封閉道路的中點（避免自環） |
| 邊 | way 在頂點處切開；每條邊保留原始 way id、沿線所有 node、座標與累積距離 |
| 路口 | **只有共用同一個 node 才相連**；高架橋在幾何上跨過平面道路但沒有共用 node → 不相連 |
| 高度層錯誤 | 兩條路共用的 node 都是中間點、但 layer／橋／隧道不同 → 視為資料錯誤，拆成不同頂點並列入報告 |

### 4.3 圖的組成（全部是型別陣列）

| 組 | 欄位 | 意義 |
|---|---|---|
| `V`（頂點） | `osm`(Float64) `lat` `lon`(Int32, 1e-7 度) `flags`(號誌、路口、迴轉道…) `level` | 140.7 萬 |
| `E`（邊） | `u` `v` `way` `len`(公尺) `sig`(沿線號誌數) `ref0` `goff`(幾何起點) | 182.5 萬 |
| `G`（幾何） | `lat` `lon` `node` `cum`(累積距離) | 邊的折線，`E.goff[e]..E.goff[e+1]` |
| `W`（way 屬性） | `id` `hw`(道路類別) `acc`(通行狀態) `name` `ref` `maxspeed` `maxF` `maxB` `zoneMax` `lanes` `width` `surface` `bridge` `tunnel` `layer` `level` `flags`(收費、快速道路、圓環、單行) `incline` `ferryS` … | 82.4 萬 |
| `strings` | 路名等字串表 | way 存索引 |
| `restrictions` | 轉向限制規則 | 見 4.5 |

### 4.4 有向邊（arc）與通行狀態
- 有向邊編號：**邊 e 順著 way 方向＝`2e`，反方向＝`2e+1`**。路徑搜尋的狀態就是有向邊。
- 每條 way、每種運具（汽車、重機、機車、自行車、步行）、每個方向存一個 **4-bit 狀態**（`server/osm/access.mjs`）：

| 值 | 狀態 | 意義 |
|---|---|---|
| 0 | UNKNOWN | 未標註、也沒有可靠預設（不擅自當成允許或禁止） |
| 1 | ALLOWED | 標籤明確允許 |
| 2 | DEFAULT_ALLOWED | 未標註，依道路類別推定允許（報告標「推定」） |
| 3 | LIMITED | 有條件（限住戶、限送貨…） |
| 4 | RESTRICTED | 標籤明確禁止 |
| 5 | DEFAULT_RESTRICTED | 依法規推定禁止（國道禁機車、人行道禁汽車） |
| 6 | ONEWAY | 單行道反方向 |
| +8 | COND | 另有 `:conditional` 時段條件 |

低 4 bits＝順向、高 4 bits＝逆向。路徑規劃的政策：禁止＝∞；未知可走但成本 ×3、有條件 ×8，並在結果中警告。

### 4.5 轉向限制（`restrictions.mjs`、`conditional.mjs`）
OSM `type=restriction` relation 轉成「有向邊 → 有向邊」規則：`no_*`、`only_*`，via 可以是 node 或一條／多條 way（例如經過中央分隔島的迴轉），支援 `restriction:<運具>`、`except=`、`restriction:conditional` 與 `day_on/hour_on`（依出發時間判斷，台北時間；無法判斷的條件回傳 null、不猜）。無法對應的限制列在報告裡、不套用。

### 4.6 其他索引（載入後第一次需要時建立）
- **有向邊 CSR**：`outStart[x] .. outStart[x+1]` 是從頂點 x 出發的有向邊（`outArc`），搜尋時 O(出度) 列舉。
- **強連通分量**（`scc.mjs`，迭代版 Tarjan，避免遞迴爆堆疊）：起訖點吸附時避開孤立小區塊（地下停車場出口、只出不進的車道）。
- **路段格網**（`edgeIndex`）：0.0025 度（約 250 m）格子，每條邊登記在幾何經過的格子；用於最近道路、圖磚（z≥12）、路況對應。
- **主要道路粗格網**（`majorIndex`，0.05 度）：低縮放圖磚只取主要道路。
- **轉向幾何**（`turnGeo`）：每條有向邊的進入／離開方位（量化成 256 份）、頂點岔路數與最大道路等級，計算轉彎角與路口延遲。

---

## 5. 圖的保存格式與載入

### 5.1 道路圖 `TWOSM1`（`server/osm/graph-file.mjs`）

```
'TWOSM1\0\0'（8 bytes）
uint32 表頭長度（little-endian）
表頭 JSON：{ version, created, meta, counts, sections: [{ name, type, length, offset }] }
（補到 8 bytes 對齊）
區段 1 的型別陣列原始位元組（補到 8 bytes 對齊）
區段 2 …
```

區段名稱：`v.osm v.lat v.lon v.flags v.level v.bar.v v.bar.acc e.u e.v e.way e.len e.sig e.ref0 e.goff g.lat g.lon g.node g.cum w.*（每個 way 屬性一段） strings restrictions`。

**載入**：讀進一個 Buffer 後，每個區段直接建成**指向同一塊記憶體的型別陣列檢視（不複製、不解析）**，所以 303 MB 的全台道路圖約 0.5～0.6 秒載入完成。寫檔先寫 `.tmp` 再 rename（不會留下寫到一半的檔案）。

### 5.2 地標表 `osm-alt.bin`（`server/osm/alt.mjs`）
每種運具選 8 個地標（台灣本島外圍 8 個方向），對每個頂點存「到地標」「從地標」兩個 **uint16 時間**（單位 unit 秒，65535＝到不了）。表頭記錄模型指紋 `MODEL_KEY`：速度表或延遲表改了，指紋對不上就自動不用（避免下界失效）。

### 5.3 其他檔案
| 檔案 | 格式 |
|---|---|
| `osm-buildings.twbld` | `TWBLD1` 二進位：外框、高度與高度來源（OSM height／樓層×3 m／推估） |
| `osm-poi.json.gz` | gzip JSON：名稱、類別、座標、營業時間、品牌… |
| `speed-extra.json` | way id → 時段速限、可變速限、建議速限、各車道、依標誌登錄 |
| `osm-basemap.twbm` | v1.22 底圖資訊（`TWBM1`：圖徵的種類、子類、等級、名稱、點序列；陸地、水域、綠地、河流、鐵路、界線、地名、車站、地標），載入後建 0.05 度格網 |
| `.cache/transit/transfers.json.gz` | 轉乘結果快取（鍵含資料版本與演算法版本） |
| `.cache/traffic/flow-match.json` | 路況路段 → OSM 有向邊的對應快取（鍵含道路圖版本與路段資料簽章） |
| `.cache/tiles/<版本雜湊>/z/x/y.json` | v1.21：z≤12 的地圖圖磚（見 §16） |

---

## 6. 道路路徑演算法

### 6.1 起訖點吸附
起訖點投影到**最近的路段**（邊上的一點 `{ e, f }`，不是最近的路口），第一段與最後一段只算走到的部分。若最近的路段與另一端不在同一個強連通分量，改用 500 m 內兩端能互通的路段並註明。

### 6.2 以有向邊為狀態的 A*（`router.mjs` `routeCore`）
**為什麼狀態是有向邊而不是頂點**：轉向限制（「從 A 路不能左轉進 B 路」）與轉向延遲都取決於「從哪條邊進來」，以頂點為狀態無法正確表達。

```
g[a]：到達有向邊 a 末端的最小成本；f = g + h(head(a))
從起點的兩個方向（或起始頂點的所有出邊）開始
取出 f 最小的有向邊 a：
  若 a 是終點邊 → 依抵達成本完成
  對 head(a) 的每條出邊 b（outStart/outArc）：
     轉向限制不允許 → 跳過；障礙物 → 跳過；只在死路允許迴轉
     cost(b) = 路段時間 × 通行係數 × 道路等級係數 × 事件／路況加權
     pen     = turnS(a, b)：號誌、無號誌路口、轉向延遲（§7）
     relax(b, g[a] + pen + cost(b))
```

- **啟發式**：`h = max( 直線距離 ÷ 最高速度 , ALT 下界 )`。ALT 下界由三角不等式 `d(v,t) ≥ max(d(L,t) − d(L,v), d(v,L) − d(t,L))` 對每個地標取最大。地標表用的權重一定 ≤ 實際成本（只含時間×一定會乘的係數、不含轉向延遲），所以**下界成立，結果與不用地標的 Dijkstra 完全相同，只是展開的邊少很多**。ALT 下界為 ∞ 時直接剪枝（從這裡一定到不了）。
- **免清空陣列**：`gc`、`pred`、`stamp` 配置一次重複使用；每次搜尋把世代計數 `gen` 加一，`stamp[a] !== gen` 就視為未拜訪——不用每次把 182 萬×2 的陣列歸零。
- **最小堆**：`js/heap.js` 型別陣列二元堆（網頁與伺服器共用）。
- **成本與指標**：`metric=time`（最快，預設）或 `distance`（最短）；直線距離 > 60 km 時預設只算最快（長距離的「最短」通常繞山路）。
- **覆蓋（overlay）**：道路事件（封閉＝block、施工／壅塞＝factor）與即時路況（只對汽機車、30 分鐘內出發、資料 20 分鐘內）以 `Map(有向邊 → {block, factor, timeFactor})` 疊加，不改動圖本身。
- **時段條件**：條件式轉向限制依「出發時間」判斷；途經點路線每一段用累計的抵達時間判斷。

### 6.3 結果描述（`describe`）
把有向邊序列轉成：座標（第一、最後一段只取走到的部分）、逐步指示（轉彎角度分級：直行／微彎／轉彎／急彎／迴轉、渡輪、途經點、抵達）、經過的 way（名稱、類別、速限來源）、`timing`（每一小段的行駛秒數 `segS`、道路類別、速限是否已知、所屬 way、路口延遲 `delays`）、`segArc`（每一小段屬於哪條有向邊，給即時路況與速限對應）、號誌數、警告（未標註、有條件、推估速限的長度）。

### 6.4 途經點
`A → V1 → … → B` 分段搜尋再接起來（`mergeLegs`）：座標、步驟（中間的「抵達」改成「途經點」）、分段時間、`segArc` 的偏移、事件都依序合併；兩段吸附點不同時補一小段 0 秒的連接。

### 6.5 其他搜尋
- `footReach`：有上限的步行 Dijkstra（大眾運輸的起終點與轉乘步行）。
- `snapCandidates`：一點附近的候選路段（含方位），給最近道路與路況對應。

### 6.6 機車與大型重機（v1.23 分成兩個運具）

兩者在圖上本來就是兩組通行狀態（§4.4，`access.mjs` 的 `PROFILES`），v1.23 起網頁也分成兩個選項（交通方式列的「機車」「重機」）。

| | 一般機車 `moto` | 大型重機 `heavy` |
|---|---|---|
| 代表排氣量（判斷 `motorcycle:conditional`） | 125 cc | 550 cc |
| 國道（motorway） | 禁止 | 禁止 |
| 快速公路、市區快速道路（高架） | 禁止（`expressway-law`） | 可行（OSM 有標禁止就依標籤） |
| 匝道 | 未知（成本 ×3、會警告） | 依一般規則 |
| 兩段式左轉提示 | 有 | 沒有（左轉同汽車） |

**兩段式左轉**（`router.mjs` `twoStageLeft`；依道路交通安全規則第 99 條：同向三車道以上的道路，機車左轉需兩段式）：
- 只在 `describe` 產生「左轉」或「急左轉」步驟、而且運具是 `moto` 時判斷；看的是**轉出前那條路**。
- 同向車道數：way 有 `lanes` 時，單行道＝`lanes`，雙向道＝`floor(lanes / 2)`；**≥ 3 → `twoStage: 'yes'`**。單行判斷用反方向有向邊的狀態是否為 `ONEWAY`。
- 沒有 `lanes`：省道、主要道路（`trunk`、`primary`）→ `'maybe'`（網頁顯示「可能需兩段式左轉，依現場標誌」）；其他道路不標。
- 網頁步驟顯示「機車兩段式左轉」，語音說「兩段式左轉」（§13.5）。
- 限制：OSM 的車道資料不完整（例如高雄的測試路線沒有任何一條路有 `lanes`）；只靠路口標誌規定的兩段式左轉，OSM 沒有資料，標不出來。時間模型本來就把機車左轉延遲設為 18 秒（§7）。

---

## 7. 行程時間模型

參數表 `js/eta-params.js` 由**伺服器路徑搜尋與網頁導航 ETA 共用**，兩邊時間一致。

```
路段時間 = 長度 ÷ (min(運具上限, 速限) × FLOW[運具][道路類別]) + 路段中間的號誌 × j4
經過頂點 = 號誌等待 j4（有號誌）或 j3（三岔以上、轉彎或從小路穿越大路）＋ 轉向延遲
```

| 表 | 內容（以汽車為例） |
|---|---|
| FLOW（平均速度 ÷ 速限） | 一般 0.65、主要 0.72、次要 0.62、巷弄 0.50、國道 0.88、快速道路 0.82 |
| DELAY（秒） | 四岔號誌 12、三岔 5、左轉 14、右轉 6、微左 4、微右 3、急左 16、急右 8、迴轉 25（機車左轉 18：兩段式） |
| 運具上限 | 機車 50、腳踏車 18、步行 4.5 km/h |
| CV（變異係數） | 市區 0.30、國道 0.15…（導航的不確定範圍用） |

速限來源（路線時間用）：方向性 maxspeed ＞ maxspeed ＞ 區域代碼（TW:urban → 50）＞ 依道路類別推估。**推估值只用在時間，不會顯示成速限**（§10）。

---

## 8. 大眾運輸：資料模型與 RAPTOR

### 8.1 資料轉接（`server/transit/*-provider.mjs`）
TDX 原始資料 → 統一格式，純函式、無 I/O：
- **公車**：`StopOfRoute`（站序）＋`Schedule`／`DailyTimeTable`（班表）＋`S2STravelTime`（站間時間）＋班距。路線型態以 **SubRouteUID＋Direction** 為單位，不以名稱為鍵、不混去回程。
- **捷運**：Station、StationOfRoute／Line、S2STravelTime、Frequency、FirstLastTimetable、LineTransfer、StationExit；有站別時刻表就用實際時刻。
- **台鐵／高鐵**：定期與當日班表（含停駛）、票價、即時誤點。
- 每一種資料都是「有才用」；缺的在 `warnings` 裡明講，結果標示推估或資訊不足。

### 8.2 TimetableStore（`timetable-store.mjs`）
- 節點＝站（公車站牌、捷運站各自獨立，**絕不因名稱相同而合併**）。
- 搭乘邊＝路線型態 `pattern`（有方向、有站序）。
- 某一營運日的班次 `day(date)`：同型態的班次依「不超車」分組，每組的 `dep`／`arr` 攤平成 **Int32Array、依發車時間排序** → 找「最早搭得上的一班」是二分搜尋 `earliest(g, pos, t)`。當日班表有今天就只用它，沒有才用定期班表依星期判斷；兩者都沒有＝資訊不足（**不是停駛**）。
- 班距型路線：`freqAt` 給該時段班距；捷運 `serviceState` 用首末班車判斷是否營運中。

### 8.3 TransferEngine
站外步行轉乘用 OSM 步行路網實際走（`footReach`），先以直線篩選再以實際時間決定；站內轉乘優先用 TDX 的轉乘時間；每站保留最近 24 個公車鄰居（全台 1,000 萬 → 290 萬對）。結果快取在 `transfers.json.gz`。

### 8.4 RAPTOR（`raptor.mjs`）
Round-based Public Transit Routing（Delling et al. 2012）：第 k 輪＝最多搭 k 段車。
```
第 0 輪：起點步行可達的站（OSM 步行，不是直線）
每一輪：對上一輪被改善的站所在的路線型態，沿站序掃描，
        在每站用 earliest() 找最早搭得上的班次（時間相依），更新下游站的抵達時間
        之後做一次步行轉乘
終點：步行可達的站
```
輸出各輪數的最早抵達 → Pareto（抵達時間 × 轉乘次數），再以較短步行上限跑一次得「少步行」候選；標記最快、最少轉乘、最少步行、最低票價、綜合建議。**不用 CSA** 的原因：全台公車＋台鐵班次攤平排序的記憶體與成本高，RAPTOR 直接用已排好的班次群組，並天然得到轉乘次數維度。

---

## 9. 即時資料：公車、路況、道路事件、停車充電

### 9.1 公車即時（v1.19；`bus-realtime.mjs`、`realtime-cache.mjs`、`stop-info.mjs`）
- **只抓有人在看的**：站牌到站用 `$filter=StopUID`、路線車輛用 `$filter=RouteUID`；不輪詢整個縣市。
- **RealtimeDataCache**：ttl 快取（到站 20 秒、A1／A2 15 秒、線形 6 小時）、相同請求合併、逾時 9 秒、失敗後 10 秒內不重打（有舊資料就回舊資料並標 stale）、每分鐘上游呼叫上限 `REALTIME_MAX_CALLS_PER_MIN`。
- **配對**：到站以 `SubRouteUID｜Direction｜StopUID` 為鍵（不同子路線不混）；車輛需 RouteUID 相同、方向相同、子路線兩邊都有時相同。
- **狀態**：即時、預定時刻（非即時）、過期（> 180 秒）、尚無資料、尚未發車、交管不停靠、末班已過、今日未營運、終點站、暫時無法取得。沒有即時資料 ≠ 沒有營運。
- **車輛位置**：A1 GPS 投影到 TDX 路線線形（≤ 60 m 才吸附，否則顯示原始 GPS 並標距離）；目前站來自 A2（進站／離站），下一站 ETA 取同一台車的 N1；GPS 超過 180 秒標過期、超過 10 分鐘不顯示；不做移動動畫。
- 靜態部分（經過站牌的路線、今日時刻表的下兩班與末班、站序）在計算執行緒算；即時部分在主執行緒合併。

### 9.2 道路事件（`traffic/events.mjs`）
TDX 道路事件 v1 → 統一格式 → 依座標與道路對應到 OSM 有向邊 → 封閉事件設 block、施工／壅塞設 factor。沒有座標的事件只列出、不影響路線。

### 9.3 即時路況（`traffic/flow.mjs`）
- 路段（Section）與線形（SectionShape）對應到 OSM：沿線每 25 m 取樣，用 `snapCandidates` 找候選有向邊、限制道路類別與方位差（≤ 40°），多數決投票；TDX 線形字串最多 500 字會被截斷 → 丟掉殘缺點並從最後一點規劃到路段終點補齊。全台 9,673 段對應到 68,291 條有向邊。
- 壅塞分類依各機關的等級表名稱（不直接看數字）；只對慢、壅塞、封閉加權（避免與號誌延遲重複計算）。
- 地圖紅黃綠圖層、路線上的壅塞段疊色。

### 9.4 停車場與充電站（v1.17）
TDX 停車 v1、充電樁 v1 併入地點搜尋（合併規則見 §11.4）；即時剩餘車位與空槍在查看時才取（快取 180 秒）。

---

## 10. 速限服務（SpeedLimitService）

`server/osm/speed-limit.mjs`，每一條有向邊回傳 `{ kmh, source, confidence, label, notes, wayId }`：

| 優先 | 來源 | 可信度 |
|---|---|---|
| 1 | TDX 官方（路況路段的 SpeedLimit，經 §9.3 的對應找到有向邊；實測只有國道主線） | high |
| 2 | OSM `maxspeed:conditional`（時段條件成立時） | medium |
| 3 | OSM `maxspeed:forward／:backward`、`maxspeed`（依現場標誌登錄者 high） | medium／high |
| 4 | OSM 區域代碼（TW:urban → 法定 50） | low |
| 5 | 無 → **速限未知（kmh = null）** | unknown |

另標示可變速限、建議速限、各車道不同、OSM 與官方不一致（採官方）。路線回應帶 `speedLimits = { table（去重）, seg（每小段索引）, version }`。實測：台中→新竹（國道）官方 70.5%、OSM 19.8%、未知 9.8%；市區未知 27～73%（全台只有 5.7% 道路長度有 OSM 速限標籤）。

---

## 11. 地點搜尋（POI）

`server/osm/poi.mjs`、`poi-categories.mjs`；資料＝OSM（`osm-poi.json.gz`）＋ TDX 停車／充電 ＋ 觀光署觀光資料，三者在計算執行緒合併後建一份索引（全台 227,266 筆，建索引約 3 秒，之後單次查詢約 13 ms，本機量測）。

### 11.1 擷取與分類（`npm run osm:poi`）
- 從 PBF 取有名稱或有類別的 node／way（way 取中心點），`categoryOf` 依 `amenity`／`shop`／`tourism`… 分到 54 個類別。
- v1.22.2：`cafe`、`fast_food` 若 `cuisine` 是 bubble_tea、tea、juice、drinks → 歸到「飲料店」（手搖飲）。
- v1.22.2：`cuisineWords` 把 OSM `cuisine` 轉成中文搜尋詞（`CUISINE` 對照表，例如 `beef_noodle` → 牛肉麵、麵）；本來就是中文的值（便當、滷味）直接用；`diet:vegetarian`／`diet:vegan` = yes／only → 加「素食」「蔬食」。存成每筆的 `cuis` 欄位（格式版本 `POI_VERSION = 2`）。

### 11.2 索引
- 名稱、品牌、英文名、別名正規化（全形→半形、小寫、臺→台、去空白標點）後建**相鄰兩字（bigram）倒排索引**；料理類型詞也放進同一份索引，但記下每筆的名稱欄位數 `nn[i]`，區分「店名含這個詞」與「料理類型是這個」。
- 查詢取兩字組合的交集，再確認整段字串真的出現。品牌同義詞展開（小七＝7-11）。
- 文字分數：名稱完全相同最高；店名包含 56；**料理類型相符 50**（比店名含這個詞略低）。

### 11.3 查詢模式（`searchPois`；v1.22.2）

| 模式 | 判斷 | 排序 | 同名家數 |
|---|---|---|---|
| `category` | 查詢詞是類別詞（加油站、ATM），或「地名＋類別詞」 | 依距離（1→3→10→30 km 逐步放大範圍） | 不限 |
| `chain`（連鎖店） | 有位置、結果 ≥ 3 筆，且 ≥ 40% 的名稱或品牌就是查詢詞（例如星巴克、7-11） | 文字分數壓到 ×0.15，幾乎只看距離 → 最近的分店在前 | 不限，全部分店都列 |
| `generic`（泛稱） | 有位置、結果 > 40 筆、但不是連鎖店（牛肉麵、早餐、便當） | 文字分數壓到 ×0.3，附近的店優先 | 不限 |
| `text`（其他） | 店名、地標（台北101） | 原本的相關程度 − 距離懲罰 `15·log2(1+km)` | 同名最多 3 家，其餘只計「附近還有 N 家」 |

- 「店名＋地標」：只留地標 5 km 內；「類別＋地名」找不到地址含地名的 → 以最符合地名的地點為中心找 3 km 內。
- 一次回傳：網頁要 50 筆，伺服器上限 60 筆。
- 營業時間：解析 OSM `opening_hours` 判斷營業中、即將打烊；沒有可解析的營業時間＝未知（不猜）。
- 實測（v1.22.1 → v1.22.2，忠孝復興附近）：「星巴克」列出 14 → 50 家且最近的在前；「牛肉麵」第一筆從 6.5 km 外變 133 m；「珍珠奶茶」符合 9 → 2,410 筆；「早餐」1,189 → 3,562 筆。

### 11.4 TDX 停車場、充電站（v1.17）
`mergePlaces`：同類的 OSM 地點在 60 m 內、名稱相近或沒有名稱 → 以 TDX 為準，OSM 那筆不列。台北市的停車場 TDX 沒有座標：只有名稱與台北範圍內唯一一個 OSM 停車場完全相同時才用 OSM 的位置（標示），對不到的不放。

### 11.5 觀光署觀光資料（v1.23；`server/places/tdx-tourism.mjs`）

**來源**：交通部觀光署「觀光資訊資料庫」，TDX 觀光 OData V2：
`https://tdx.transportdata.tw/api/tourism/service/odata/V2/Tourism/{Restaurant|Hotel|Attraction}`（規格存在 `docs/oas/tdx-tourism-poi-v2.json`）。

| 實測（2026-12-02） | 說明 |
|---|---|
| 舊網址 `/api/basic/v2/Tourism/ScenicSpot`、`Restaurant`、`Hotel` | 已回 404 |
| `$top` | 最多 500（超過回 400）→ 每頁 500 筆，回來不滿一頁就停，最多 400 頁 |
| `$select` 含 `PostalAddress`、`Telephones` | 回 500 → 不用 `$select` |
| `$count` | 不支援 |
| 呼叫太快 | 429；`createTdxFetcher` 會等待重試 |
| 類型代碼（`CuisineClasses`、`HotelClasses`、`AttractionClasses`） | 規格沒有說明代碼意義 → 不翻譯、不猜，類別直接依資料集（餐廳／旅館／景點） |

**同步**（`syncTourism`；伺服器每 7 天、`npm run tourism:sync` 手動）：每筆精簡成 `{ id, name, alt, lat, lon, addr, tel, web, hours, desc }`；沒有座標、在台灣範圍外、沒有名稱的不收（不猜位置）；介紹只留前 160 字。某個資料集這次失敗 → 沿用上次的那一份，不讓一次失敗清空資料。實測一次約 80 秒：餐飲 4,642、旅館民宿 15,667、景點 5,943 筆。

**合併**（`mergeTourism`，每筆觀光資料）：
1. 在約 110 m 的格網找附近的 OSM 地點，取 **80 m 內、名稱相近**的最近一筆。名稱相近＝正規化後一方包含另一方，或相鄰兩字的 Dice 係數 ≥ 0.5；觀光資料的別名（`AlternateNames`）也拿來比。
2. 找到 → **補充**那筆 OSM：附上介紹與營業時間文字；地址、電話、網站只在 OSM 沒有時才補。不重複列。
3. 找不到 → **新增**一筆，id `t:<TDX ID>`，類別依資料集。
4. 全台實測：補充 4,487 筆、新增 21,765 筆。

**詳細資料**：觀光署的營業時間（`ServiceTimeInfo`）是自由文字，**只顯示原文，不拿來判斷營業中**；補充過的 OSM 地點仍用 OSM `opening_hours` 判斷。卡片標示來源「交通部觀光署 觀光資訊資料庫（TDX）」。健康檢查 `poi.tdxTourism` 列出各資料集筆數與補充／新增數。

---

## 12. 地圖呈現

### 12.1 向量圖磚（伺服器 `osmTile`）
- 圖磚座標系與一般網頁地圖相同（Web Mercator 的 z/x/y），座標量化到 `EXTENT=4096`。
- z≥12：用路段格網取邊；z6～11：只取主要道路（粗格網）；依縮放層級篩選看得到的道路類別、依 way 分組、Douglas–Peucker 簡化。
- 回應帶 OSM 版本；ETag＋`Cache-Control: max-age=86400`；記憶體 LRU（600 張）＋br／gzip 壓縮結果快取；z≤12 另存磁碟（§16）。
- 建築圖磚（z≥15）：外框與高度來源。

### 12.1b 底圖資訊圖磚（v1.22，`osm/basemap.mjs`）
- 擷取：三趟讀 PBF；海岸線與多邊形 relation 的 outer 依端點 node id 接成環（`joinRings`），接不成環的海岸線只當線畫。
- 圖磚：格網找候選圖徵 → 依縮放層級篩選（面太小略過）→ Douglas–Peucker 簡化 → 面用 Sutherland–Hodgman、線用 Liang–Barsky 裁切到圖磚（含 64 單位邊界）→ 量化成 Web Mercator 圖磚座標（0～4096 整數）。
- 網頁：海（底色）→ 陸地 → 綠地 → 水域 → 河流 → 界線 → 道路 → 鐵路與捷運 → 標籤（地名、車站、地標與路名一起用 placeLabels 避讓）。
- 對外 SDK（`sdk/v1/maps.js`）用 Canvas 2D 畫同樣的圖磚：每張圖磚解碼成圖磚座標的 Path2D，畫的時候只換 transform；語法與 Google Maps JavaScript API 相同，Flutter 套件透過 WebView 使用（見 docs/MAP_SDK.md）。

### 12.2 瀏覽器繪圖
- 全部是 **SVG**。世界座標＝經緯度；`worldToScreen` 以 `State.view`（平移、縮放）換算；完整重畫時所有元素收進 `<g id="scene">` 並記下當時視角 `drawnView`。
- **快速平移／縮放**：互動中只改 `scene` 的 transform（`shiftScene`），不重畫；停下來才完整重畫。
- **Heading Up 旋轉**：繪圖一律北朝上，最後整組以畫面中心旋轉。
- **3D**：地圖平面用 CSS `perspective＋rotateX`（GPU 合成，不重畫）；指標座標用反投影換回平面；建築以「高度 × tan(俯仰角) ÷ 每像素公尺」位移畫 2.5D（畫家演算法）。
- 縮放層級：以「每像素公尺」換成與網頁地圖相同的 z，範圍 z5～z21；z19 以上是向量放大。
- 圖層：即時路況、道路事件、店家標記（格網聚合）、公車站牌與車輛（車輛圖層在畫面沒有移動時只更新自己）、途經點、建築。

---

## 13. 導航演算法

```mermaid
flowchart LR
  G[GpsService<br>watchPosition] --> F[GpsFilter<br>品質、節流、跳點、卡爾曼、方向]
  F --> SM[SpeedMeter<br>目前速度]
  F --> NE[NavigationEngine]
  NE --> RT[RouteTrack 視窗投影]
  NE --> HMM[HMM 維特比吸附]
  NE --> OFF{偏航判斷}
  OFF -- 確認 --> RR[伺服器重新規劃<br>帶 heading、剩下的途經點]
  RR --> NE
  NE --> ETA[EtaModel＋EtaSmoother]
  NE --> V[ManeuverDetector → VoiceQueue → SpeechSynthesis]
  NE --> CAM[CameraController]
  SM --> P[速度／速限面板]
  NE --> P
```

### 13.1 GPS 濾波（`js/gps-filter.js`）
1. **格式**：沒有座標、(0,0)、超出範圍 → 丟棄。
2. **精度**：> 150 m 丟棄；> 50 m 標「訊號弱」（仍參與平滑，但不拿來判斷偏航、抵達）。
3. **節流**：< 0.8 秒的更新略過；時間沒前進（重複、亂序）丟棄。
4. **跳點**：位移 > 60 m/s × dt ＋ 2×(兩筆精度) → 視為跳點；**連續 3 筆彼此一致**才判定是真的移動（隧道出口、長時間失訊後），重設濾波器。
5. **卡爾曼濾波**（局部公尺座標、兩軸共用方差）：預測方差隨「速度×時間」增長 → 行駛中幾乎信任量測、靜止時強力平滑；量測遠超預期時放大不確定度讓濾波跟上。
6. **方向**：有速度時用裝置方向；否則用位移方向（至少移動 8 m 才更新），再做角度平滑。
7. **速度來源**：裝置的都卜勒速度（`device`）或濾波後位移（`position`）。

### 13.2 路線吸附與進度
- **RouteTrack**（`mapmatch.js`）：路線轉成局部公尺座標與累積距離；每筆定位只在進度附近的視窗（後 40 m、前 300 m）投影，帶方向懲罰；視窗內都很遠才全線搜尋。單筆 O(視窗)。
- **HMM 吸附**（`hmm-match.js`，Newson & Krumm 2009 的路線版）：狀態＝路線上的候選位置（每個線段的投影點，相距 < 12 m 合併）＋「偏離路線」；發射機率＝離路線距離的常態分布（σ＝max(4 m, 精度)），速度夠快時加方向差；轉移機率＝沿路線前進距離與 GPS 移動距離的差（指數分布），倒退大幅扣分；**線上維特比**取目前最可能狀態。解決去回同一條分隔道路、繞回附近、高架與平面都在路線上時的跳動。
- **進度單調**：除非重新規劃，進度不倒退；大幅往前跳需要連續兩筆一致才接受。

### 13.3 偏航判斷（`NAV_DEFAULT`）
- 偏離門檻 ＝ max(30 m, 2 × GPS 精度)；只用精度 ≤ 50 m 的定位。
- **連續 3 筆、且持續 6 秒**都偏離才確認（防抖）；偏離期間至少移動 15 m（停車不重新規劃）。
- **方向差很大（轉錯路口）**：方向與路線差超過門檻時更快確認（模擬中 5 筆 vs 原本 9 筆）；平行偏移（方向相同）維持原本防抖。
- 兩次重新規劃至少間隔 15 秒；重新規劃進行中不重複送出。
- 確認後由外層呼叫伺服器 `/osm/route`（起點＝目前位置、帶行進方向 `heading`、只帶還沒經過的途經點），`applyNewRoute` 換路線、進度歸零。

### 13.4 ETA（`eta-engine.js`）
```
剩餘時間 = Σ 剩餘路段時間（伺服器 timing.segS，含本機歷史速度加權）
         + 尚未經過的路口與轉向延遲（timing.delays）
         + 近程修正：前方 150～600 m 依實際移動速度微調（權重 50%，限制 0.6～1.6 倍）
         + 本趟修正：已走 ≥ 500 m 後以「實際耗時 ÷ 模型耗時」修正遠程（權重最多 50%，0.7～1.8）
         − 停等：停在路口前已等待的時間從該路口預估等待扣掉
```
- **不確定範圍**：路段變異（CV×時間）＋路口變異＋10% 系統偏差，得約 80% 區間；可信度依相對不確定度與速限資料完整度。
- **本機歷史**（`trip-log.js` EdgeHistory）：自己開過的路段實測速度（鍵＝OSM way id），尖峰與離峰分開，存在瀏覽器、不上傳。
- **EtaSmoother**：小變動慢慢跟、持續同方向的大變動快速跟上、不可信定位不更新。
- 模擬評估（`test/nav-eta.mjs`，固定種子、模擬地面真值）：一般市區 MAPE 11.6%、長距離 14 km MAPE 8.5%（舊模型 18.3%）；數字只代表模擬。

### 13.5 語音（`voice.js`）
`ManeuverDetector` 依運具決定遠／近／「現在」三段提示距離，並**隨車速放大**（時速 90 公里約 750 m 先提示、「現在」提前到約 125 m）；`VoiceQueue` 有優先序、去重、過期丟棄；`VoiceEngine` 用 SpeechSynthesis（zh-TW），必須在「開始導航」的點擊內初始化（iOS／Android 限制）。v1.23：一般機車的左轉步驟標了 `twoStage: 'yes'` 時，語音把「左轉」說成「兩段式左轉」（急左轉維持「向左後方轉彎」）；`'maybe'` 只在步驟清單顯示，不唸。

### 13.6 自動鏡頭（`camera.js`）
方向：移動夠快且精度夠 → GPS 方向；低速 → 指南針或鎖住；精度差 → 暫停。先低通濾波再以最大角速度內插（每 0.1 秒最多 6°）。縮放依車速（高速看得遠）、接近複雜路口自動放大、通過 2.5 秒後恢復、同一路口不重複；目標變化 < 15% 或 2 秒內不重設。

### 13.7 速度與速限面板（v1.20；`speed-meter.js`）
- 單筆不合理（> 200 km/h 或加減速度 > 7 m/s²）不採用，連續 3 筆一致才接受；位移估速且位移 < 精度一半 → 0（漂移）；EMA（都卜勒 2 秒、位移 4 秒）；連續 2 筆 < 3 km/h 顯示 0。
- 品質：良好（都卜勒、精度 ≤ 10 m）／普通／精度不足／訊號中斷（6 秒無定位）。
- 速限取「目前在路線哪一小段」；**離路線 > 25 m、偏航或重新規劃中不套用**（避免平行、上下層、對向道路配錯）。超過「速限＋max(3 km/h, 5%)」持續 3 秒才文字提醒；速限未知或 GPS 不可靠時不比較。

---

## 14. 前端架構

- **模組分層**：42 個 ES Modules，只允許高層 import 低層；低層需要呼叫高層時走 `Hooks.xxx`（`main.js` 啟動時填入），保證沒有循環 import。可變狀態集中在 `State`。
- **打包**（`build.mjs`，零依賴）：依 import 圖做 DFS 後序合併成單一 `dist/index.html`（CSS、JS 內嵌）；去掉 import／export，各模組的 `init` 改名；合併後用 `vm.Script` 檢查能否解析（頂層名稱衝突會失敗）。v1.21 起去掉整行註解與 CSS 註解。
- **PWA**（`sw.js`，快取名稱含版本 `taiwantong-v1.23.0`）：頁面與 JS／CSS **網路優先**（v1.22.1 起；伺服器有 ETag，沒變只回 304），離線才用快取；OSM 圖磚快取優先（最多 3,000 張）；API 不快取。v1.22.1 以前 JS／CSS 是 stale-while-revalidate，伺服器更新後可能拿到新舊混在一起的模組，網頁停在「連線中」。
- **啟動看門狗**（`index.html` 內嵌腳本）：`main.js` 初始化完成會設 `window.__twBooted = true`；在那之前程式檔載入失敗、發生未處理的錯誤，或 25 秒還沒啟動，就把「連線中」換成錯誤說明與「清除快取並重新載入」按鈕（取消註冊 Service Worker、清空 Cache Storage、重新載入）。
- **UI 外殼**（`ui-shell.js`）：地圖為背景、底部面板、搜尋列、路線卡、深色模式、手機／平板／桌機／車機版面。交通方式列：汽車、機車、重機、腳踏車、步行、大眾運輸（v1.23 起機車與重機分開，圖示自己畫，不用任何商標或第三方圖示）。
- **地點卡**（`poi.js`）：營業狀態、地址、電話、網站；TDX 停車／充電的即時數字；觀光署介紹與營業時間原文；每張卡都標資料來源。

---

## 15. 伺服器架構與 API

### 15.1 HTTP 層（`server.mjs`、`http-util.mjs`、`static.mjs`）
- 統一回應：`{ ok, data, meta: { requestId, ms, cached, osmVersion } }`；錯誤 `{ ok:false, error: { code, message, details } }`。
- 靜態檔：白名單（不送 `server/`、`.env`、`package.json`、`data/`）、擋 `../`、ETag／304、小檔記憶體 br／gzip、大檔磁碟 gzip。
- 每 IP 限流、請求大小上限、安全標頭（nosniff、Permissions-Policy 只允許本站定位、HTTPS 時 HSTS）、預設不開 CORS。
- TDX 代理 `/tdx/api/*`：token 由伺服器取得與快取、401 自動換新、相同請求合併、15 秒快取；金鑰不出伺服器。

### 15.2 API 一覽

| API | 說明 |
|---|---|
| `GET /api/v1/health` | 狀態、版本、OSM、TDX、計算執行緒、快取、即時資料統計 |
| `GET|POST /api/v1/osm/route` | 道路路線（mode、via、depart、heading、alternatives、events、traffic、conditional） |
| `GET /api/v1/osm/nearest`、`/osm/search` | 最近道路（含兩方向速限）、路名 |
| `GET /api/v1/osm/road` | `name`、`area`、`near`：一條路的路口與門牌範圍（v1.28） |
| `GET /api/v1/osm/tiles/{z}/{x}/{y}.json`、`/osm/buildings/…` | 圖磚 |
| `GET /api/v1/transit/plan`、`/transit/status` | 大眾運輸規劃、資料狀態 |
| `GET /api/v1/transit/stops`、`/transit/stop`、`/transit/vehicles` | 公車站牌、即時到站、車輛位置 |
| `GET /api/v1/poi/search｜nearby｜detail｜categories｜live` | 地點、即時車位與空槍 |
| `GET /api/v1/traffic/flow`、`/traffic/events` | 即時路況、道路事件 |
| `POST /api/v1/admin/reload` | 重新載入（ADMIN_TOKEN） |
| `/api/v1/route｜transit｜multimodal｜geocode｜reverse｜nearby-roads｜traffic` | v1.18 移除，回 410 並指出新 API |

### 15.3 計算執行緒與預熱
`backend.mjs`：inline（測試）或 worker（`WORKERS`，預設 1）。啟動後在背景載入 OSM（不擋伺服器），再**分步預熱**（v1.21）：各運具連通分量與地標、索引、道路事件、即時路況對應、POI 索引、大眾運輸轉乘；每一步只在該執行緒閒置時送出。

---

## 16. 效能與載入速度

### 16.1 v1.21 的載入優化（量測：本機，全台資料）

| 項目 | 優化前 | 優化後 |
|---|---|---|
| 伺服器重啟後第一次開網頁的全台圖磚 | **18～27 秒**（預熱約 30 秒是單一工作，圖磚排在後面） | **約 0.2 秒**（磁碟快取）；沒有快取時 2～3.5 秒（預熱分步、閒置才送） |
| 網頁大小（br） | 104 KB（原始 389 KB） | 92 KB 傳輸（原始 340 KB；去除整行註解與 CSS 註解） |
| 全台低縮放圖磚 | 第一次請求才算 | 預熱後預先產生 z5～z10 共 302 張（2.2 秒、1.3 MB），之後重啟直接讀檔 |

作法：
1. **分步預熱**（`osm-engine.warmSteps`／`osmWarmStep`、`backend.osmWarmup`）：原本一個 30 秒的工作拆成 `mode:car`、`index`、`events`、`flow`、`poi`、`transit` 等步驟；主執行緒等計算執行緒沒有排隊的請求才送下一步。預熱期間進來的請求最多等一個步驟（最長的大眾運輸轉乘約 11～15 秒）。
2. **圖磚磁碟快取**（`server.mjs` `tileDisk`）：z≤12 的圖磚寫到 `CACHE_DIR/tiles/<道路圖版本雜湊>/z/x/y.json`；記憶體沒有時先讀磁碟，不必經過計算執行緒。道路圖版本改變就用新資料夾、刪掉舊的。
3. **預先產生**（`tileDisk.prefill`）：預熱完成後一次一張產生全台（含金門、馬祖）z5～z10 圖磚，已存在的略過。
4. **打包瘦身**（`build.mjs`）：去掉整行 `//` 註解（多行樣板字串內的行不動）與 CSS 註解；合併後仍用 `vm.Script` 檢查。

### 16.2 其他既有的效能設計
- 道路圖零複製載入（0.5～0.6 秒）；ALT 地標讓全台路線只展開少量邊。
- 路線 LRU 快取（鍵含 OSM 版本與 5 分鐘一格的出發時間）、相同請求合併。
- 前端快速平移只改 transform；車輛圖層單獨更新；圖磚只抓看得到的範圍。
- 典型回應（本機）：市區路線 0.3～0.9 秒、公車站牌 0.03 秒、圖磚（快取）數毫秒；POI 索引第一次建立約 3 秒（含觀光資料），之後單次搜尋約 13 ms。伺服器剛重啟時，第一個 POI 查詢要排在預熱步驟後面，實測曾等到 37 秒。

---

## 17. 測試

`npm test`（先打包 `dist/`，再跑 22 組測試；只用 Node 內建功能與 DOM 替身，不需要 TDX 金鑰、不連網）：

| 測試 | 內容 |
|---|---|
| `osm-graph`、`server-osm`、`osm-v111`、`via` | PBF、拓樸、通行、轉向限制、高度層、ALT 結果與 Dijkstra 相同、API、途經點（測試路網 `test/fixtures/osm/tw-mini.osm.pbf`） |
| `transit-data`、`transit-rail`、`transit-all` | 大眾運輸資料轉接、RAPTOR、台鐵高鐵、全台公車合併 |
| `nav`、`nav-eta`、`nav-perf`、`nav-hmm`、`gps`、`voice` | 導航引擎、ETA 模擬、轉錯路口、HMM、GPS 濾波、語音（合成路線 `test/osm-route-fixture.mjs`） |
| `map-view`、`basemap` | 縮放層級、底圖資訊擷取與圖磚 |
| `poi`、`places`、`tourism` | 地點搜尋（料理類型、手搖飲、連鎖店／泛稱／一般模式）、停車充電合併、觀光資料（精簡、分頁同步、失敗沿用舊資料、補充 vs 新增、別名搜尋）、機車兩段式左轉判斷 |
| `traffic-flow` | 即時路況對應 |
| `bus-realtime`、`speed-limit` | 公車即時配對與狀態、速限來源與 GPS 速度 |
| `server` | 靜態檔、壓縮、白名單、錯誤碼、限流、TDX 代理、舊 API 410 |

另有：
- `test/server2-mount.mjs`：在 server_2 根目錄執行，用假的 token 與假的 TDX 驗證掛載（路徑、壓縮、白名單、路徑穿越、限流互不干擾、token 讀 server_2 的 `token.txt`、沒有 `dist/` 時提供原始碼）。不在 `npm test` 內。
- `test/browser-osm.cjs`（需要 Playwright，不在 `npm test` 內）。

---

## 18. 已知限制

- **速限**：大部分一般道路沒有可靠速限來源（顯示「速限未知」）；官方速限只有國道。
- **捷運即時**：台中捷運 TDX 不提供到站看板；只有高雄輕軌有列車即時位置；台北捷運看板沒有月台欄位（v1.21 尚未整合捷運即時，見 `docs/design/REALTIME_SPEED_TELEMETRY_PLAN.md` G 期）。
- **背景導航**：網頁在背景時瀏覽器可能停止定位與語音；原生背景定位需要包成 App（未實作）。
- **離線**：v1.18 起沒有本機路網，規劃需要伺服器；離線只能看已快取的頁面與圖磚。
- **ETA 與導航參數**：模型參數是基礎假設，評估數字來自模擬；實機 GPS 與真實行程尚未大量驗證（可用 `tools/eta-eval.mjs` 評估行程紀錄）。
- **交通資料蒐集與分析**（需求十四、十五）：尚未實作。
- **兩段式左轉**：依 OSM `lanes` 推斷，很多路沒有車道資料；只靠路口標誌規定的兩段式左轉標不出來（§6.6）。
- **大型重機與市區快速道路**：預設「市區快速道路（高架）大型重機可行」，但各縣市規定不同，沒有逐路段查證；OSM 有標禁止才會避開。
- **觀光資料**：類型代碼沒有官方說明，不翻譯；營業時間是自由文字，不判斷營業中；名稱相近但其實是不同店（或同一家店名稱差很多）時，合併可能出錯（只比 80 m 內的名稱）。
- **料理類型**：只有 OSM 有標 `cuisine` 的店家才搜得到（例如店名沒有「牛肉麵」、也沒標料理類型的牛肉麵店搜不到）。
- Docker 映像沒有在這個環境實際建置過。

---

## 19. 部署：獨立執行與掛進既有 Express 伺服器

### 19.1 獨立執行
`npm start`（`server/server.mjs`）：自己的 HTTP 伺服器，設定讀 `.env`（`server/config.mjs`）；預設 1 個計算執行緒；啟動後背景載入 OSM、分步預熱、開始各種定時同步（§3.2）。`.env` 放 TDX 金鑰，**不進版本控制**。

### 19.2 掛進既有 Express（`server/express-mount.mjs`）
正式站 https://rsmn574.com/map/ 就是這種方式：server_2（`/home/rsmn/server`，Express，前面有 Cloudflare 與 Nginx）在 `app.js` 加一行：

```js
import { busPlanner } from './bus-planner/server/express-mount.mjs';
app.use('/map', busPlanner());      // 放在 cors／rate limit／express.json() 之前
```

| 項目 | 作法 |
|---|---|
| 路徑 | 網頁、`api/v1/*`、`tdx` 代理全部在掛載路徑底下；`/map` 沒有結尾斜線 → 301 到 `/map/`（網頁內是相對路徑） |
| TDX token | 讀 server_2 根目錄由 cron 更新的 `token.txt`（或 `TOKEN_FILE`），不另外取 token；網頁拿不到 token |
| 設定 | 全部用 `BUS_PLANNER_` 開頭的環境變數（`DATA_DIR`、`CACHE_DIR`、`WORKERS`、`RATE_LIMIT_PER_MIN`…），不會和原伺服器的 `.env` 衝突 |
| 計算 | 背景執行緒（預設 1 個），不卡原伺服器的其他請求 |
| 靜態檔 | 有 `dist/` 就用打包版；沒有就直接提供原始碼（ES Modules） |
| 限流與壓縮 | 自己的限流與 br／gzip；不吃原伺服器的限流額度，回應不會被原伺服器的 compression 再壓一次 |
| 資料同步 | v1.23 起掛載模式也會每 7 天同步停車場、充電站與觀光資料（`BUS_PLANNER_PLACES_SYNC=0` 或 `busPlanner({ placesSync: false })` 關閉）；v1.26 起即時路況也每 5 分鐘自動更新（`BUS_PLANNER_TRAFFIC_POLL_MIN=0` 或 `busPlanner({ trafficPoll: false })` 關閉）；大眾運輸要設 `BUS_PLANNER_TRANSIT_SYNC_HOURS` |

### 19.3 部署檔（`.cache/release/`，不進版本控制）
- `bus-planner-v<版本>-server2.zip`：程式（含 `dist/`、SDK、伺服器、工具、`test/server2-mount.mjs`），**不含 `.env`、`token.txt`**。
- `bus-planner-v<版本>-data-addon.zip`：底圖資訊、店家地點、建築物、速限補充，以及 `.cache/places/tourism-static.json.gz`（伺服器一啟動就有觀光資料）。全台道路圖（約 470 MB）沿用伺服器上原本的，不放進來。
- `INSTALL-server2.md`：上傳、替換（舊版改名保留，可換回）、重新啟動、用 `/map/api/v1/health` 確認版本與資料。
- 瀏覽器端：Service Worker 改成網路優先後，更新不需要使用者清快取；從 v1.22.0 以前的版本更新時，若卡在「連線中」，看門狗會提供「清除快取並重新載入」（§14）。

---

## 20. 版本沿革（v1.15 以後）

| 版本 | 重點 |
|---|---|
| v1.15 | TDX 即時路況（紅黃綠、路線時間依即時速度修正） |
| v1.16 | 全台公車（22 縣市＋公路客運＋台灣好行） |
| v1.17 | 停車場與充電站（含即時剩餘車位、空槍） |
| v1.18 | 廢除舊的本機路網，只用全台 OSM |
| v1.19 | 公車即時（站牌到站、公車位置） |
| v1.20 | 導航速度與道路速限（SpeedLimitService） |
| v1.21 | 載入速度（分步預熱、圖磚磁碟快取、打包瘦身） |
| v1.22.0 | 地圖資訊（水系、綠地、鐵路、界線、地名）、Google Maps 相容 SDK |
| v1.22.1 | Service Worker 改網路優先、啟動看門狗（修正伺服器更新後卡在「連線中」） |
| v1.22.2 | 店家搜尋：料理類型、手搖飲分類、連鎖店／泛稱模式、一次 50 筆 |
| v1.23.0 | TDX 觀光資料補店家；一般機車與大型重機分開、兩段式左轉提示；掛載模式自動同步地點資料 |

各版詳細說明見 README。
