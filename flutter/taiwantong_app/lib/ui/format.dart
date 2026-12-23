// 距離、時間的顯示格式（時間一律用台北時間）
import '../data/models.dart';

String fmtDist(double m) => m < 950 ? '${m < 100 ? (m / 5).round() * 5 : (m / 10).round() * 10} 公尺' : m < 99500 ? '${(m / 1000).toStringAsFixed(1)} 公里' : '${(m / 1000).round()} 公里';

String fmtDuration(double s) {
  final m = (s / 60).round();
  if (m < 1) return '不到 1 分';
  return m < 60 ? '$m 分' : m % 60 == 0 ? '${m ~/ 60} 小時' : '${m ~/ 60} 小時 ${m % 60} 分';
}

String fmtClock(DateTime t) {
  final x = taipei(t);
  return '${x.hour.toString().padLeft(2, '0')}:${x.minute.toString().padLeft(2, '0')}';
}

/// 公車到站：伺服器的秒數 → 「進站中」「3 分」。
String fmtArrival(double s) => s < 60 ? '即將進站' : '${(s / 60).floor()} 分';
