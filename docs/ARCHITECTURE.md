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
    WORKER["計算執行緒 route-worker.mjs<br/>路線、大眾運輸、圖磚、店家"]
    MOUNT --> MAIN
    MAIN <-->|"postMessage"| WORKER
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
    SET["settings_page<br/>外觀、樣式、語音"]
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
    MS["map_style、map_icons<br/>map_palettes.g"]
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
    LOOK["map-styles、map-markers<br/>map-look"]
  end
  subgraph W3["導航"]
    G["gps、gps-filter"]
    H["hmm-match、navigation"]
    V["eta-engine、camera<br/>speed-meter、voice"]
    G --> H --> V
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
    HTTP --> RT
  end
  subgraph K["計算執行緒：每個各載入一份資料"]
    OE["osm-engine.mjs"]
    RO["osm/router、alt、access<br/>A*＋地標、五種通行規則"]
    TI["osm/mvt、basemap、buildings<br/>圖磚"]
    PO["osm/poi、speed-limit<br/>店家、速限"]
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
  PO --> P[("osm-poi.json.gz")]
  RA --> C[(".cache/transit")]
  RT --> TDX["TDX 即時 API"]
  PROXY --> TDX
```

| API（`/api/v1/…`） | 用途 | 在哪裡算 |
|---|---|---|
| `osm/route` | 開車、機車、重機、自行車、步行路線 | 計算執行緒 |
| `osm/mvt`、`osm/tiles`、`osm/base` | App 向量圖磚；網頁與 SDK 的 JSON 圖磚 | 計算執行緒＋磁碟快取 |
| `osm/search`、`osm/nearest` | 路名搜尋、最近道路 | 計算執行緒 |
| `poi/search`、`nearby`、`detail`、`live` | 店家地點；`live` 是停車場與充電站即時資料 | 計算執行緒；`live` 向 TDX 取 |
| `transit/plan` | 公車、捷運、台鐵、高鐵、YouBike 轉乘方案 | 計算執行緒＋YouBike 即時資料 |
| `transit/stops`、`stop`、`vehicles` | 站牌、到站時間、公車位置 | 站牌靜態資料＋TDX 即時 |
| `traffic/flow`、`traffic/events` | 即時路況、道路事件 | 計算執行緒 |
| `health`、`osm/info`、`transit/status` | 狀態檢查 | 主執行緒／計算執行緒 |

## 5. 資料更新與部署

```mermaid
flowchart LR
  subgraph D["資料更新"]
    O1["OSM 台灣 PBF"] --> O2["tools/osm/*<br/>建道路圖、底圖、建築、店家"] --> O3[("data/osm/graph")]
    T1["TDX／MySQL"] --> T2["tools/transit-sync.mjs"] --> T3[(".cache/transit")]
  end
  subgraph P["程式部署"]
    DEV["開發電腦"] -->|"PR 合併到 master"| GH["GitHub"]
    GH --> CI["GitHub Actions<br/>npm test"]
    CI -->|"通過"| AD["server_2：auto-deploy.sh<br/>cron 定時拉取"]
    AD --> PM["打包、PM2 重啟<br/>健康檢查，失敗就退回"]
  end
  subgraph S["共用樣式"]
    MS["js/map-styles、map-markers"] --> GEN["npm run map:styles"]
    GEN --> A1["網頁"]
    GEN --> A2["sdk/v1/maps.js"]
    GEN --> A3["App map_palettes.g.dart"]
  end
```

手機 App 不在自動部署裡，要另外建置 APK 安裝。

**掛載模式（正式站）的更新方式**：停車場、充電站與觀光資料每 7 天自動更新；大眾運輸預設不自動同步，要設 `BUS_PLANNER_TRANSIT_SYNC_HOURS` 或用排程執行 `transit-sync`；即時路況每 5 分鐘自動更新（`BUS_PLANNER_TRAFFIC_POLL_MIN=0` 關閉），用 server_2 的 `token.txt`。
