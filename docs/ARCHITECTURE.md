# 台灣通完整架構圖（前端＋後端）

依目前程式碼整理。演算法與檔案格式的細節在 [TECHNICAL_OVERVIEW.md](TECHNICAL_OVERVIEW.md)，SDK 用法在 [MAP_SDK.md](MAP_SDK.md)，部署步驟在 [DEPLOY.md](DEPLOY.md)。

## 1. 全系統

```mermaid
flowchart TB
  subgraph FE["前端"]
    APP["手機 App<br/>Flutter＋MapLibre 原生地圖"]
    WEB["網頁版 PWA<br/>js/ 打包成 dist/index.html"]
    SDKF["Flutter 套件 taiwantong_maps<br/>WebView"]
    SDKJ["JavaScript SDK<br/>sdk/v1/maps.js"]
    SDKF -->|"載入 embed.html"| SDKJ
  end
  subgraph SV["後端：server_2（Express，PM2 執行）"]
    MOUNT["express-mount.mjs<br/>掛在 /map"]
    MAIN["主執行緒 server.mjs<br/>API、快取、限流、TDX 代理"]
    LK["lookup/mysql-lookup<br/>地點與路名查詢（選用）"]
    WORKER["計算執行緒 route-worker.mjs<br/>路線、大眾運輸、圖磚、店家"]
    MOUNT --> MAIN
    MAIN <-->|"postMessage"| WORKER
    MAIN --> LK
    LK -.->|"不能用時"| WORKER
  end
  subgraph DATA["資料"]
    OSMD[("data/osm/graph<br/>道路圖、底圖、建築、店家")]
    CACHE[(".cache<br/>大眾運輸、圖磚、路況")]
    MYSQL[("server_2 的 MySQL<br/>選用")]
  end
  subgraph EXT["外部來源"]
    TDX["交通部 TDX"]
    OSM["OpenStreetMap"]
  end
  APP -->|"HTTPS /api/v1"| MOUNT
  WEB -->|"HTTPS /api/v1"| MOUNT
  SDKJ -->|"HTTPS /api/v1"| MOUNT
  WORKER --> OSMD
  LK -->|"SELECT"| MYSQL
  OSMD -->|"lookup:sync"| MYSQL
  WORKER --> CACHE
  MAIN --> CACHE
  MAIN -->|"即時資料"| TDX
  TDX -->|"transit-sync"| CACHE
  MYSQL -->|"transit-sync --source mysql"| CACHE
  OSM -->|"npm run osm:build 等"| OSMD
```

前端都不直接連 TDX，金鑰和 token 只在伺服器。App 用 MapLibre 畫向量圖磚（`/osm/mvt`），不使用 `taiwantong_maps` 套件；那個套件是給其他 App 取代 Google Maps 用的。

## 2. 手機 App（`flutter/taiwantong_app/lib`）

```mermaid
flowchart TB
  subgraph UI["畫面 ui/"]
    HOME["home_page<br/>地圖＋底部面板"]
    SEARCH["search_page"]
    PANELS["panels/<br/>規劃、地點、公車、導航"]
    SET["settings_page<br/>外觀、樣式、車輛、玻璃、語音"]
    WG["widgets/<br/>glass 玻璃、lanes 車道列"]
    PANELS --> WG
  end
  subgraph ST["狀態 state/"]
    AM["AppModel<br/>面板堆疊、目前位置"]
    PM["PanelModel 子類別<br/>Place、Results、Stop、BusRoute、Plan、Itinerary、Nav"]
  end
  subgraph SVC["服務 services/"]
    NS["NavSession"]
    LOC["LocationService"]
    VO["VoiceService"]
  end
  subgraph CORE["導航核心 core/（純邏輯）"]
    GF["gps_filter"]
    NE["navigation_engine"]
    ETA["eta、speed_meter"]
    CAM["nav_camera"]
    VT["voice"]
  end
  subgraph MAP["地圖 map/"]
    MV["map_view、map_handle"]
    MS["map_style、map_icons<br/>map_palettes.g、vehicles.g"]
  end
  subgraph DT["資料 data/"]
    API["Api<br/>HTTP /api/v1"]
    PREF["AppSettings<br/>shared_preferences"]
  end
  UI --> ST
  ST --> SVC
  ST --> API
  ST --> PREF
  ST --> MV
  MV --> MS
  NS --> CORE
  NS --> LOC
  NS --> VO
  NS -->|"偏航重新規劃"| API
  LOC -->|"geolocator"| GPS["手機 GPS"]
  VO -->|"flutter_tts"| TTS["手機語音"]
  MV -->|"maplibre_gl"| TILE["伺服器向量圖磚"]
  API --> SRV["台灣通伺服器"]
```

## 3. 網頁版（`js/`）

```mermaid
flowchart LR
  subgraph W1["介面"]
    SH["ui-shell、ui-panels<br/>ui-search、poi、via"]
    TP["transit-plan、bus-live"]
  end
  subgraph W2["地圖（SVG）"]
    RC["render-core、render-route"]
    BM["osm、basemap<br/>osm-buildings、traffic-layer"]
    LOOK["map-styles、map-markers<br/>vehicle-icons、map-look"]
  end
  subgraph W3["導航"]
    G["gps、gps-filter"]
    H["hmm-match、navigation"]
    V["eta-engine、camera<br/>speed-meter、voice"]
    NU["nav-ui、lanes<br/>玻璃卡片、車道列"]
    G --> H --> V --> NU
  end
  STATE["state.js<br/>共用狀態"]
  LINK["osm.js、server-link<br/>呼叫 /api/v1"]
  SW["sw.js<br/>離線快取"]
  W1 <--> STATE
  W2 <--> STATE
  W3 <--> STATE
  LOOK --> RC
  LOOK --> BM
  W1 --> LINK
  W2 --> LINK
  W3 -->|"重新規劃"| LINK
```

## 4. 後端（`server/`）

```mermaid
flowchart TB
  REQ["請求 /map/…"] --> HTTP
  subgraph M["主執行緒：只做 I/O"]
    HTTP["server.mjs、http-util<br/>路由、限流、壓縮、ETag"]
    STATIC["static.mjs<br/>網頁與 SDK 檔案"]
    PROXY["tdx-proxy.mjs"]
    LRU["LRU 快取＋相同請求合併"]
    RT["bus-realtime、bike-live<br/>realtime-cache"]
    BE["backend.mjs<br/>工作佇列、逾時重開"]
    HTTP --> STATIC
    HTTP --> PROXY
    HTTP --> LRU --> BE
    LRU --> LKP["lookup/<br/>地點、路名查 MySQL"]
    LKP -.->|"退回"| BE
    HTTP --> RT
  end
  subgraph K["計算執行緒：每個各載入一份資料"]
    OE["osm-engine.mjs"]
    RO["osm/router、alt、access<br/>A*＋地標、五種通行規則"]
    TI["osm/mvt、basemap、buildings<br/>圖磚"]
    PO["osm/poi、speed-limit、lanes<br/>店家、速限、車道"]
    TE["transit-engine.mjs"]
    RA["transit/raptor、transfer-engine<br/>bike-engine、timetable-store"]
    TF["traffic/events、flow<br/>道路事件、路況"]
    OE --> RO
    OE --> TI
    OE --> PO
    OE --> TE --> RA
    OE --> TF
  end
  BE <--> OE
  RO --> G[("osm-graph.twosm<br/>osm-alt.bin")]
  TI --> B[("osm-basemap.twbm<br/>osm-buildings.twbld")]
  PO --> P[("osm-poi.json.gz<br/>speed-extra、lanes-extra")]
  LKP --> DB[("MySQL bp_* 表")]
  RA --> C[(".cache/transit")]
  RT --> TDX["TDX 即時 API"]
  PROXY --> TDX
```

| API（`/api/v1/…`） | 用途 | 在哪裡算 |
|---|---|---|
| `osm/route` | 開車、機車、重機、自行車、步行路線；步驟附車道 `lanes`、出口 `exit`、方向 `to`、`merge`、`side` | 計算執行緒 |
| `osm/mvt`、`osm/tiles`、`osm/base` | App 向量圖磚；網頁與 SDK 的 JSON 圖磚 | 計算執行緒＋磁碟快取 |
| `osm/search`、`osm/road` | 道路、路口、門牌搜尋；一條路的路口 | 主執行緒讀 `roads.twrix`；沒有這個檔時 `osm/search` 用原本的路名搜尋（計算執行緒或 MySQL） |
| `osm/nearest` | 最近道路 | 計算執行緒 |
| `poi/search`、`nearby`、`detail`、`live` | 店家地點；`live` 是停車場與充電站即時資料 | 計算執行緒（或 MySQL）；`live` 向 TDX 取 |
| `transit/plan` | 公車、捷運、台鐵、高鐵、YouBike 轉乘方案 | 計算執行緒＋YouBike 即時資料 |
| `transit/stops`、`stop`、`vehicles` | 站牌、到站時間、公車位置 | 站牌靜態資料＋TDX 即時 |
| `traffic/flow`、`traffic/events` | 即時路況、道路事件 | 計算執行緒 |
| `health`、`osm/info`、`transit/status` | 狀態檢查 | 主執行緒／計算執行緒 |

## 5. 資料更新與部署

```mermaid
flowchart LR
  subgraph D["資料更新"]
    O1["OSM 台灣 PBF"] --> O2["tools/osm/*<br/>建道路圖、底圖、建築、店家、車道"] --> O3[("data/osm/graph")]
    O3 -->|"npm run lookup:sync"| O4[("MySQL bp_*")]
    T1["TDX／MySQL"] --> T2["tools/transit-sync.mjs"] --> T3[(".cache/transit")]
  end
  subgraph P["程式部署"]
    DEV["開發電腦"] -->|"PR 合併到 master"| GH["GitHub"]
    GH --> CI["GitHub Actions<br/>npm test"]
    CI -->|"通過"| AD["server_2：auto-deploy.sh<br/>cron 定時拉取"]
    AD --> PM["打包、PM2 重啟<br/>健康檢查，失敗就退回"]
  end
  subgraph S["共用樣式"]
    MS["js/map-styles、map-markers<br/>vehicle-icons、lanes"] --> GEN["npm run map:styles"]
    GEN --> A1["網頁"]
    GEN --> A2["sdk/v1/maps.js"]
    GEN --> A3["App map_palettes.g.dart<br/>vehicles.g.dart"]
  end
```

手機 App 不在自動部署裡，要另外建置 APK 安裝。

**掛載模式（正式站）的更新方式**：停車場、充電站與觀光資料每 7 天自動更新；大眾運輸預設不自動同步，要設 `BUS_PLANNER_TRANSIT_SYNC_HOURS` 或用排程執行 `transit-sync`；即時路況每 5 分鐘自動更新（`BUS_PLANNER_TRAFFIC_POLL_MIN=0` 關閉），用 server_2 的 `token.txt`。

## 6. SDK（給其他網頁與 App 用）

```mermaid
flowchart TB
  subgraph USER["使用者的程式"]
    PAGE["網頁<br/>script src=…/sdk/v1/maps.js"]
    FAPP["Flutter App<br/>import taiwantong_maps"]
  end
  subgraph FL["Flutter 套件 taiwantong_maps"]
    COMPAT["google_maps_compat.dart<br/>GoogleMap 別名"]
    WID["map.dart<br/>TaiwantongMap（WebView）"]
    CTL["controller.dart<br/>相機、路線、地理編碼"]
    TYP["types.dart<br/>Marker、BitmapDescriptor"]
    BR["bridge.dart<br/>訊息排隊、逾時"]
  end
  EMB["sdk/v1/embed.html<br/>twBridge.handle"]
  subgraph JS["sdk/v1/maps.js（taiwantong.maps）"]
    MAPC["Map、圖磚繪製<br/>8 種樣式"]
    OVR["Marker、InfoWindow<br/>Polyline、Polygon、Circle"]
    ICO["46 種標記、8 種外形<br/>21 種車輛（可旋轉）"]
    SRVC["DirectionsService<br/>PlannerService、Geocoder"]
    REN["DirectionsRenderer<br/>TrafficLayer"]
  end
  API["伺服器 /api/v1<br/>osm、poi、transit、traffic"]
  GEN["js/map-styles、map-markers<br/>vehicle-icons"]
  PAGE --> MAPC
  FAPP --> WID
  FAPP --> COMPAT --> WID
  WID --> CTL --> BR
  TYP --> BR
  BR <-->|"JSON 訊息"| EMB
  EMB --> MAPC
  MAPC --> OVR --> ICO
  SRVC --> REN --> MAPC
  MAPC -->|"圖磚"| API
  SRVC -->|"路線、搜尋"| API
  GEN -->|"npm run map:styles"| ICO
```

| 檔案 | 內容 |
|---|---|
| `sdk/v1/maps.js` | 全部類別，單一檔案、沒有相依套件；樣式與圖標的區塊由 `tools/gen-map-styles.mjs` 產生 |
| `sdk/v1/embed.html` | 全螢幕地圖頁；把 App 送來的 JSON 指令轉成 SDK 呼叫，事件送回 App |
| `sdk/v1/demo.html` | 範例 |
| `flutter/taiwantong_maps/` | 語法與 google_maps_flutter 相同的 Dart 套件 |

伺服器只把 `sdk/v1/` 當靜態檔提供；跨網域的網頁要在 `.env` 設 `CORS_ORIGINS`。SDK 和手機 App 是兩條路：App 用原生 MapLibre，不經過 SDK。導航（GPS、語音、車道）只在網頁版與手機 App，SDK 沒有。

## 7. 完整檔案樹

不列第三方程式碼、測試樣本、字形檔與平台樣板（`android/`、`ios/`）的內容。

### 7.1 根目錄

```text
bus-planner/
├─ index.html              網頁骨架（build.mjs 打包成 dist/index.html 單檔）
├─ build.mjs               零相依打包
├─ sw.js                   Service Worker：離線快取
├─ manifest.webmanifest    PWA 設定
├─ css/app.css             網頁全部樣式（含導航的玻璃介面 --lg-*）
├─ icons/                  PWA 圖示
├─ js/                     網頁程式                       → 7.2
├─ sdk/v1/                 JavaScript SDK                 → 6
├─ server/                 後端                           → 7.3
├─ tools/                  資料同步、建圖、部署           → 7.4
├─ flutter/
│  ├─ taiwantong_app/      手機 App                       → 7.5
│  ├─ taiwantong_maps/     Flutter 地圖套件（SDK）        → 7.6
│  └─ third_party/maplibre_gl/   修改過的 MapLibre 外掛（原授權保留）
├─ test/                   Node 測試                      → 7.7
├─ docs/                   ARCHITECTURE、TECHNICAL_OVERVIEW、MAP_SDK、DEPLOY；design/ 設計稿、reports/ 稽核、oas/ TDX 規格
├─ deploy/                 Caddyfile、docker-compose.yml、nginx.conf、taiwantong.service
├─ .github/workflows/ci.yml   每次 push、PR 執行 npm test
├─ Dockerfile、install.sh、install.ps1、install.cmd   安裝與容器
├─ proxy.mjs               開發用 TDX 代理
├─ package.json            指令（npm run …）
├─ .env.example            設定範本；.env 放金鑰，不進 git
│
│  以下由工具產生，不進 git
├─ dist/                   打包結果
├─ .cache/                 transit/、traffic/、places/、tiles/、deploy/
└─ data/osm/graph/<版本>/  osm-graph.twosm、osm-alt.bin、osm-basemap.twbm、osm-buildings.twbld、
                           osm-poi.json.gz、speed-extra.json、lanes-extra.json
```

### 7.2 網頁 `js/`

```text
js/
├─ analysis.js              路線分析
├─ basemap.js               底圖資訊圖層
├─ bus-live.js              公車即時
├─ camera.js                導航相機
├─ compass.js               裝置指南針
├─ constants.js             共用常數
├─ ctx.js                   查詢參數的來源
├─ dom.js                   共用的 DOM 元素
├─ eta-engine.js            導航 ETA
├─ eta-params.js            行程時間模型的參數表
├─ geo.js                   距離、方位等地理計算
├─ gps-filter.js            GPS 原始定位的品質控管
├─ gps.js                   定位服務
├─ heap.js                  二元堆積（優先佇列）
├─ hmm-match.js             HMM 地圖匹配：GPS 對到規劃的路線
├─ lanes.js                 車道箭頭與顯示時機（三端共用圖案）
├─ main.js                  進入點：登記 Hooks、依序啟動各模組
├─ map-look.js              使用者選的樣式、標記外形、車輛圖標
├─ map-markers.js           46 種標記與外形（唯一來源）
├─ map-styles.js            8 種地圖樣式（唯一來源）
├─ map-view.js              地圖視角控制
├─ mapmatch.js              地圖匹配（最近線段）
├─ nav-ui.js                導航畫面：轉彎卡、車道列、速度、底部卡片
├─ navigation.js            導航引擎：吸附、進度、偏航、抵達
├─ osm-buildings.js         OSM 建築物圖層
├─ osm.js                   全台 OSM 道路圖
├─ poi.js                   店家地點搜尋與詳細資料
├─ pwa.js                   Service Worker 註冊、離線提示、深淺色
├─ render-core.js           SVG 地圖的座標轉換與重畫
├─ render-layers.js         替代路線、轉向箭頭圖層
├─ render-route.js          畫目前路線
├─ server-link.js           連上「台灣通伺服器」
├─ speed-meter.js           導航畫面的「目前速度」
├─ state.js                 共用可變狀態 State
├─ traffic-layer.js         即時路況圖層
├─ transit-plan.js          大眾運輸規劃的查詢與方案畫面
├─ trip-log.js              本機的行駛紀錄
├─ ui-events.js             按鈕與表單的事件綁定
├─ ui-icons.js              自繪圖示
├─ ui-panels.js             路線清單、逐步指示、路線分析、道路資訊、狀態列
├─ ui-search.js             搜尋框
├─ ui-shell.js              外殼：搜尋列、浮動按鈕、選單、底部面板
├─ ui-touch.js              觸控
├─ util.js                  小工具函式
├─ vehicle-icons.js         21 種俯視車輛圖標（唯一來源）
├─ vehicle.js               交通方式與路線的速限／收費資訊
├─ via.js                   途經點
└─ voice.js                 語音導航：文字、時機、佇列
```

### 7.3 後端 `server/`

```text
server/
├─ lookup/
│  ├─ mysql-lookup.mjs         地點、路名的 MySQL 查詢，不能用就退回記憶體
│  ├─ road-index.mjs           路名索引檔的格式、讀寫、文字正規化
│  ├─ road-search.mjs          道路、路口、門牌查詢
│  └─ roads.mjs                路名排序（MySQL 與記憶體共用）
├─ osm/
│  ├─ access.mjs               五種運具的通行規則
│  ├─ alt.mjs                  地標表（ALT）加速長途路線
│  ├─ audit.mjs                道路圖品質稽核
│  ├─ basemap.mjs              底圖資訊
│  ├─ buildings.mjs            OSM 建築物
│  ├─ conditional.mjs          時段條件式
│  ├─ graph-file.mjs           道路圖二進位檔
│  ├─ grow.mjs                 可成長的型別陣列
│  ├─ lanes.mjs                轉彎前的車道：標線或車道數推估
│  ├─ mvt.mjs                  向量圖磚（MVT）編碼
│  ├─ pbf.mjs                  OSM PBF 讀取器
│  ├─ poi-categories.mjs       店家類別表
│  ├─ poi.mjs                  店家地點：擷取、索引、搜尋排序
│  ├─ restrictions.mjs         轉向限制
│  ├─ router.mjs               A* 路線搜尋（以有向邊為狀態）
│  ├─ signs.mjs                出口編號、往哪裡、匯入、目的地在哪一側
│  ├─ scc.mjs                  強連通分量
│  ├─ speed-limit.mjs          路段速限服務
│  ├─ tags.mjs                 道路標籤正規化
│  ├─ topology.mjs             PBF 建成道路圖
│  └─ validate.mjs             道路圖品質檢查
├─ places/
│  ├─ tdx-places.mjs           停車場、充電站
│  └─ tdx-tourism.mjs          觀光署餐飲、旅宿、景點
├─ traffic/
│  ├─ events.mjs               道路事件：封閉、施工
│  ├─ flow-sync.mjs            向 TDX 抓即時路況
│  └─ flow.mjs                 即時路況對應到道路
├─ transit/
│  ├─ bike-engine.mjs          YouBike
│  ├─ bike-live.mjs            YouBike 即時車輛數
│  ├─ bus-provider.mjs         TDX 公車資料正規化
│  ├─ bus-realtime.mjs         公車即時到站、車輛位置
│  ├─ eta-store.mjs            公車到站時間的判讀
│  ├─ metro-provider.mjs       TDX 捷運資料正規化
│  ├─ mysql-source.mjs         大眾運輸靜態資料改從 MySQL 讀
│  ├─ rail-provider.mjs        台鐵、高鐵、捷運站別時刻表
│  ├─ raptor.mjs               RAPTOR 班表搜尋
│  ├─ realtime-cache.mjs       即時資料的快取與請求合併
│  ├─ snapshot.mjs             抓資料、存檔、建立班表
│  ├─ stop-info.mjs            站牌與路線的「靜態」資訊
│  ├─ time.mjs                 大眾運輸時間工具
│  ├─ timetable-store.mjs      班表的唯讀資料結構
│  └─ transfer-engine.mjs      站間轉乘
├─ backend.mjs              工作佇列、逾時、重開計算執行緒
├─ config.mjs               環境變數設定
├─ express-mount.mjs        把 bus-planner 掛進現有的 Express 伺服器
├─ http-util.mjs            回應格式、限流、LRU、請求合併
├─ osm-engine.mjs           路線、圖磚、搜尋、地點、車道
├─ route-worker.mjs         計算執行緒的進入點
├─ server.mjs               HTTP 伺服器：路由、快取、限流
├─ static.mjs               網頁與 SDK 檔案
├─ tdx-proxy.mjs            TDX 代理
└─ transit-engine.mjs       大眾運輸規劃的整合
```

### 7.4 工具 `tools/`

```text
tools/
├─ deploy/
│  ├─ auto-deploy.sh           server_2 自動拉取、部署、失敗退回
│  └─ deploy.env.example       部署設定範本
├─ osm/
│  ├─ cli.mjs                  命令列參數
│  ├─ osm-alt.mjs              只重建地標表
│  ├─ osm-audit.mjs            道路圖稽核報告
│  ├─ osm-basemap.mjs          底圖 → osm-basemap.twbm
│  ├─ osm-build.mjs            PBF → 道路圖與地標表
│  ├─ osm-buildings.mjs        建築 → osm-buildings.twbld
│  ├─ osm-download.mjs         下載台灣 OSM 並驗證
│  ├─ osm-lanes.mjs            車道標籤 → lanes-extra.json
│  ├─ osm-poi.mjs              店家 → osm-poi.json.gz
│  ├─ osm-roads.mjs            路名、路口、門牌 → roads.twrix；出口與方向 → signs-extra.json
│  ├─ osm-route.mjs            用 OSM 道路圖試算路線
│  └─ osm-speedlimits.mjs      速限標籤 → speed-extra.json
├─ _mysql.mjs               MySQL 連線
├─ _tdx.mjs                 TDX token 來源
├─ eta-eval.mjs             用行駛紀錄計算 ETA 誤差
├─ flutter-nav-golden.mjs   產生 App 導航核心的比對資料
├─ gen-map-styles.mjs       產生 SDK 與 App 的樣式、圖標、車道圖案
├─ lookup-sync.mjs          地點與路名匯入 MySQL
├─ places-sync.mjs          同步停車場、充電站
├─ setup.mjs                一鍵安裝
├─ tdx-audit.mjs            檢查 TDX 帳號拿得到哪些資料
├─ tourism-sync.mjs         同步觀光資料
├─ traffic-flow-sync.mjs    同步即時路況
├─ traffic-sync.mjs         同步道路事件
└─ transit-sync.mjs         同步大眾運輸資料
```

### 7.5 手機 App

```text
flutter/taiwantong_app/
├─ lib/
│  ├─ core/
│  │  ├─ eta.dart                 導航 ETA
│  │  ├─ geo.dart                 地理計算
│  │  ├─ gps_filter.dart          GPS 過濾
│  │  ├─ nav_camera.dart          導航鏡頭
│  │  ├─ nav_route.dart           路線、步驟與車道的型別
│  │  ├─ navigation_engine.dart   導航引擎
│  │  ├─ route_track.dart         路線吸附
│  │  ├─ speed_meter.dart         目前速度
│  │  └─ voice.dart               語音文字與時機
│  ├─ data/
│  │  ├─ api.dart                 伺服器 API
│  │  ├─ models.dart              回傳資料的型別
│  │  └─ settings.dart            使用者設定與常用地點
│  ├─ map/
│  │  ├─ map_handle.dart          地圖操作介面
│  │  ├─ glyphs.g.dart            圖示路徑（由 js/ui-icons.js 產生）
│  │  ├─ map_icons.dart           畫標記與車輛圖標
│  │  ├─ map_palettes.g.dart      樣式與標記顏色（自動產生）
│  │  ├─ map_style.dart           MapLibre 樣式
│  │  ├─ map_view.dart            MapLibre 地圖元件
│  │  ├─ vector_path.dart         自繪圖標的路徑解析
│  │  └─ vehicles.g.dart          車輛與車道圖案（自動產生）
│  ├─ services/
│  │  ├─ location_service.dart    定位
│  │  ├─ nav_session.dart         一次導航：定位、引擎、語音、重新規劃
│  │  └─ voice_service.dart       手機語音播報
│  ├─ state/
│  │  ├─ app_model.dart           App 整體狀態
│  │  └─ panels.dart              各面板的狀態
│  ├─ theme/
│  │  └─ app_theme.dart           顏色、字級、玻璃底色
│  ├─ ui/
│  │  ├─ panels/
│  │  │  ├─ bus_panels.dart          站牌、公車路線
│  │  │  ├─ nav_panel.dart           導航畫面
│  │  │  ├─ place_panel.dart         地點、搜尋結果
│  │  │  └─ plan_panel.dart          路線規劃、轉乘方案
│  │  ├─ widgets/
│  │  │  ├─ common.dart              共用元件
│  │  │  ├─ glass.dart               液態玻璃卡片與按鈕
│  │  │  ├─ lanes.dart               車道列
│  │  │  ├─ maneuver.dart            轉彎圖示與文字
│  │  │  └─ map_look.dart            樣式、標記、車輛的選擇器
│  │  ├─ format.dart              距離、時間格式
│  │  ├─ home_page.dart           主畫面：地圖＋面板
│  │  ├─ search_page.dart         搜尋
│  │  └─ settings_page.dart       設定
│  └─ main.dart                進入點
├─ test/
│  ├─ fixtures/
│  │  ├─ transit_plan_bike.json
│  │  ├─ transit_plan_bus.json
│  │  ├─ transit_plan_rail.json
│  │  ├─ transit_stop.json
│  │  └─ transit_vehicles.json
│  ├─ golden/
│  │  └─ nav.json                 比對資料
│  ├─ data_test.dart           資料層、樣式、圖標
│  ├─ lanes_test.dart          車道、玻璃、車輛圖標
│  ├─ nav_golden_test.dart     導航核心與網頁版逐筆比對
│  ├─ panels_test.dart         面板與導航畫面
│  └─ voice_queue_test.dart    語音佇列
├─ tool/
│  └─ make_glyphs_test.dart    產生地圖字形檔
├─ README.md                台灣通 App
├─ analysis_options.yaml
└─ pubspec.yaml
```

### 7.6 Flutter 地圖套件

```text
flutter/taiwantong_maps/
├─ lib/
│  ├─ src/
│  │  ├─ bridge.dart              App 與地圖頁的訊息
│  │  ├─ controller.dart          TaiwantongMapController
│  │  ├─ map.dart                 TaiwantongMap 元件
│  │  └─ types.dart               標記、圖標、路線等型別
│  ├─ google_maps_compat.dart  GoogleMap 等別名，方便替換
│  └─ taiwantong_maps.dart     套件入口
├─ test/
│  └─ taiwantong_maps_test.dart 套件測試
└─ pubspec.yaml
```

### 7.7 測試 `test/`

```text
test/
├─ basemap.mjs              底圖
├─ bike.mjs                 YouBike 與多方案
├─ browser-osm.cjs          真實瀏覽器（需要 Playwright）
├─ build-crlf.mjs           Windows 換行的打包
├─ bus-realtime.mjs         公車即時
├─ eta-sim.mjs              導航模擬
├─ gps.mjs                  GPS 過濾
├─ helpers.mjs              共用工具
├─ lanes.mjs                車道級導航、玻璃對比
├─ lookup.mjs               MySQL 查詢與記憶體結果相同
├─ make-transit-cache.mjs   產生測試快取
├─ map-styles.mjs           樣式、標記、車輛、SDK 規劃 API
├─ map-view.mjs             地圖縮放、旋轉
├─ metro-city.mjs           測試用捷運城市
├─ mvt.mjs                  向量圖磚
├─ nav-eta.mjs              ETA 與鏡頭
├─ nav-hmm.mjs              HMM 地圖匹配
├─ nav-perf.mjs             導航效能
├─ nav.mjs                  導航引擎
├─ osm-graph.mjs            建圖與路線
├─ osm-real.mjs             真實 OSM 檢查（不在 npm test）
├─ osm-route-fixture.mjs    合成路線
├─ osm-v111.mjs             道路圖進階功能
├─ places.mjs               停車場與充電站
├─ poi.mjs                  店家搜尋
├─ server-osm.mjs           OSM API
├─ roads.mjs                路名搜尋、出口路標
├─ server.mjs               伺服器
├─ server2-mount.mjs        掛在 server_2（需要 server_2）
├─ speed-limit.mjs          速限
├─ tourism.mjs              觀光資料
├─ traffic-flow.mjs         即時路況
├─ transit-all.mjs          全台公車
├─ transit-data.mjs         公車捷運資料層
├─ transit-fixture.mjs      測試用小城市
├─ transit-mysql.mjs        大眾運輸的 MySQL 來源
├─ transit-rail.mjs         台鐵、高鐵等多運具
├─ via.mjs                  途經點
└─ voice.mjs                語音
```
