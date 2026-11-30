/// 從 google_maps_flutter 換過來時用：把
///   import 'package:google_maps_flutter/google_maps_flutter.dart';
/// 換成
///   import 'package:taiwantong_maps/google_maps_compat.dart';
/// 原本的 GoogleMap(...)、GoogleMapController 不用改名（另外要加 serverUrl 參數）。
library;

import 'taiwantong_maps.dart';

export 'taiwantong_maps.dart';

typedef GoogleMap = TaiwantongMap;
typedef GoogleMapController = TaiwantongMapController;
