import 'package:flutter_test/flutter_test.dart';
import 'package:taiwantong_app/core/navigation_engine.dart';
import 'package:taiwantong_app/core/voice.dart';

void main() {
  test('抵達時丟掉還沒播的提示，不會抵達後才說「即將抵達」', () {
    final q = VoiceQueue();
    q.push(const Announcement('現在右轉', 2, '5:now'), 0);
    q.push(const Announcement('即將抵達目的地', 2, '6:now'), 100);
    Announcer((a) => q.push(a, 200), mode: 'car').onNav(NavEvent.arrived, _FakeState(), null);
    expect(q.next(300)?.text, '您已抵達目的地');
    expect(q.next(300), isNull);
  });
}

/// 抵達事件不讀導航狀態，不必真的跑一段路線。
class _FakeState extends Fake implements NavState {}
