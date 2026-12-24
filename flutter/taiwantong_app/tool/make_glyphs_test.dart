// 產生地圖文字用的 SDF 字形檔（MapLibre glyphs PBF）。來源字型：Flutter SDK 內附的 Roboto Medium（Apache 2.0）
// 用法：flutter test tool/make_glyphs_test.dart（在 flutter/taiwantong_app 執行；只有換字型時才需要重跑）
// 中日韓文字由手機字型繪製，不在這裡；全形英數與標點對應到半形字形；字型沒有的字元不畫
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

const _size = 24, _scale = 8, _pad = 3, _baseline = 26, _radius = 8.0;
const _ranges = [0x0000, 0x0100, 0x0200, 0x0300, 0x2000, 0x2100, 0x2200, 0x2400, 0x2500, 0x3000, 0x3100, 0xfe00, 0xff00];
const _alias = {0x3001: 0x2c, 0x3002: 0x2e, 0x3008: 0x3c, 0x3009: 0x3e, 0x3010: 0x5b, 0x3011: 0x5d, 0xfe59: 0x28, 0xfe5a: 0x29, 0x22ef: 0x2026, 0x2502: 0x7c};

class Pb {
  final BytesBuilder b = BytesBuilder();
  void varint(int v) {
    while (v > 127) {
      b.addByte((v & 127) | 128);
      v >>= 7;
    }
    b.addByte(v);
  }

  void uint(int f, int v) {
    varint(f << 3);
    varint(v);
  }

  void sint(int f, int v) => uint(f, v < 0 ? -2 * v - 1 : 2 * v);
  void bytes(int f, List<int> v) {
    varint(f << 3 | 2);
    varint(v.length);
    b.add(v);
  }
}

/// 一維平方距離轉換（Felzenszwalb）。
void _edt1(Float64List f, int off, int stride, int n) {
  final v = Int32List(n), z = Float64List(n + 1), g = [for (var i = 0; i < n; i++) f[off + i * stride]];
  var k = 0;
  z[0] = double.negativeInfinity;
  z[1] = double.infinity;
  for (var q = 1; q < n; q++) {
    double s;
    while (true) {
      final r = v[k];
      s = (g[q] - g[r] + (q * q - r * r)) / (2 * (q - r));
      if (s > z[k] || k == 0) break;
      k--;
    }
    if (s <= z[k]) {
      v[k] = q;
    } else {
      k++;
      v[k] = q;
      z[k] = s;
    }
    z[k + 1] = double.infinity;
  }
  k = 0;
  for (var q = 0; q < n; q++) {
    while (z[k + 1] < q) {
      k++;
    }
    final d = q - v[k];
    f[off + q * stride] = d * d + g[v[k]];
  }
}

Float64List _edt(List<bool> on, int w, int h) {
  final f = Float64List.fromList([for (final x in on) x ? 0 : 1e9]);
  for (var x = 0; x < w; x++) {
    _edt1(f, x, w, h);
  }
  for (var y = 0; y < h; y++) {
    _edt1(f, y * w, 1, w);
  }
  return f;
}

ui.Paragraph _layout(String s) {
  final b = ui.ParagraphBuilder(ui.ParagraphStyle(fontFamily: 'Glyph', fontSize: (_size * _scale).toDouble()))
    ..pushStyle(ui.TextStyle(color: const ui.Color(0xffffffff), fontFamily: 'Glyph'))
    ..addText(s);
  return b.build()..layout(const ui.ParagraphConstraints(width: 4000));
}

Future<Pb?> _glyph(int code, int src) async {
  final p = _layout(String.fromCharCode(src));
  const w = 60 * _scale, h = 48 * _scale, ox = 12 * _scale, baseY = 32 * _scale;
  final rec = ui.PictureRecorder();
  ui.Canvas(rec).drawParagraph(p, ui.Offset(ox.toDouble(), baseY - p.alphabeticBaseline));
  final img = await rec.endRecording().toImage(w, h), px = (await img.toByteData())!.buffer.asUint8List();
  final on = [for (var i = 0; i < w * h; i++) px[i * 4 + 3] > 127];
  var x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (var i = 0; i < on.length; i++) {
    if (!on[i]) continue;
    x0 = math.min(x0, i % w);
    x1 = math.max(x1, i % w);
    y0 = math.min(y0, i ~/ w);
    y1 = math.max(y1, i ~/ w);
  }
  final g = Pb()..uint(1, code);
  final adv = (p.maxIntrinsicWidth / _scale).round();
  if (x1 < 0) {
    g
      ..uint(3, 0)
      ..uint(4, 0)
      ..sint(5, 0)
      ..sint(6, 0)
      ..uint(7, adv);
    return g;
  }
  final left = (x0 - ox) ~/ _scale - ((x0 - ox) < 0 ? 1 : 0), top = y0 ~/ _scale, right = ((x1 - ox) / _scale).ceil() + 1, bottom = (y1 / _scale).ceil() + 1;
  final gw = right - left, gh = bottom - top, outD = _edt(on, w, h), inD = _edt([for (final x in on) !x], w, h), bmp = Uint8List((gw + 2 * _pad) * (gh + 2 * _pad));
  for (var y = 0; y < gh + 2 * _pad; y++) {
    for (var x = 0; x < gw + 2 * _pad; x++) {
      final sx = (left + x - _pad) * _scale + ox + _scale ~/ 2, sy = (top + y - _pad) * _scale + _scale ~/ 2;
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      final i = sy * w + sx, d = (math.sqrt(outD[i]) - math.sqrt(inD[i])) / _scale;
      bmp[y * (gw + 2 * _pad) + x] = (255 - 255 * (d / _radius + 0.25)).round().clamp(0, 255);
    }
  }
  return g
    ..bytes(2, bmp)
    ..uint(3, gw)
    ..uint(4, gh)
    ..sint(5, left)
    ..sint(6, (32 - top) - _baseline)
    ..uint(7, adv);
}

void main() {
  testWidgets('產生字形檔', (tester) async {
    await tester.runAsync(() async {
      final font = File('${Platform.environment['FLUTTER_ROOT']}/bin/cache/artifacts/material_fonts/Roboto-Medium.ttf').readAsBytesSync();
      await (FontLoader('Glyph')..addFont(Future.value(ByteData.sublistView(font)))).load();
      // 字型沒有的字會畫成同一個「缺字」方塊：比對 cmap 才知道有沒有
      final has = _cmap(ByteData.sublistView(font));
      // 其他範圍放空白檔：原生地圖要不到字形檔時整塊圖磚都不畫，空白檔只會少那個字
      for (var r = 0; r < 0x10000; r += 256) {
        if (_ranges.contains(r)) continue;
        final stack = Pb()
          ..bytes(1, 'roboto'.codeUnits)
          ..bytes(2, '$r-${r + 255}'.codeUnits);
        File('assets/glyphs/roboto/$r-${r + 255}.pbf').writeAsBytesSync((Pb()..bytes(1, stack.b.toBytes())).b.toBytes());
      }
      for (final r in _ranges) {
        final stack = Pb()
          ..bytes(1, 'roboto'.codeUnits)
          ..bytes(2, '$r-${r + 255}'.codeUnits);
        var n = 0;
        for (var c = r; c < r + 256; c++) {
          if (c < 0x20 || (c >= 0x7f && c < 0xa0)) continue;
          final src = _alias[c] ?? (c >= 0xff01 && c <= 0xff5e ? c - 0xfee0 : c == 0x3000 ? 0x20 : c);
          if (!has(src)) continue;
          final g = await _glyph(c, src);
          if (g != null) {
            stack.bytes(3, g.b.toBytes());
            n++;
          }
        }
        File('assets/glyphs/roboto/$r-${r + 255}.pbf').writeAsBytesSync((Pb()..bytes(1, stack.b.toBytes())).b.toBytes());
        // ignore: avoid_print
        print('$r：$n 字');
      }
    });
  }, timeout: const Timeout(Duration(minutes: 2)));
}

/// 讀 TrueType 的 cmap（格式 4）→ 這個字元有沒有字形。
bool Function(int) _cmap(ByteData d) {
  final tables = d.getUint16(4);
  var cm = 0;
  for (var i = 0; i < tables; i++) {
    if (d.getUint32(12 + i * 16) == 0x636d6170) cm = d.getUint32(12 + i * 16 + 8);
  }
  for (var i = 0; i < d.getUint16(cm + 2); i++) {
    final o = cm + d.getUint32(cm + 4 + i * 8 + 4);
    if (d.getUint16(o) != 4) continue;
    final n = d.getUint16(o + 6) ~/ 2;
    return (c) {
      for (var s = 0; s < n; s++) {
        if (d.getUint16(o + 14 + s * 2) < c) continue;
        final start = d.getUint16(o + 16 + n * 2 + s * 2);
        if (start > c) return false;
        final delta = d.getUint16(o + 16 + n * 4 + s * 2), rp = o + 16 + n * 6 + s * 2, ro = d.getUint16(rp);
        return ro == 0 ? (c + delta) & 0xffff != 0 : d.getUint16(rp + ro + (c - start) * 2) != 0;
      }
      return false;
    };
  }
  throw StateError('字型沒有格式 4 的 cmap');
}
