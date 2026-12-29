import 'package:flutter_test/flutter_test.dart';
import 'package:taiwantong_app/core/nav_route.dart';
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

  test('出口、匯入、目的地在哪一側：文字與網頁版相同；沒有登錄的不說', () {
    NavStep step(Map<String, dynamic> j) => NavStep.fromJson({'index': 1, 'type': 'straight', ...j});
    final exit = step({'dir': 'right', 'road': '豐原交流道', 'exit': {'ref': '168', 'name': '豐原交流道'}, 'to': ['豐原', '神岡', '后里']}), merge = step({'road': '中山高速公路', 'merge': true});
    expect(VoiceText.ahead(exit, 500), '前方500公尺，靠右走出口，168 豐原交流道，往豐原、神岡');
    expect(VoiceText.now(exit), '現在靠右走出口，168 豐原交流道');
    expect(VoiceText.now(merge), '現在匯入主線，進入中山高速公路');
    expect((exit.hasSign, merge.hasSign, step({}).isExit), (true, false, false));
    final said = <String>[];
    Announcer((a) => said.add(a.text), mode: 'car').onNav(NavEvent.arrived, _FakeState(StepProgress(step({'type': 'arrive', 'side': 'left'}), 0)), null);
    expect(said, ['您已抵達目的地，目的地在左側']);
  });
}

/// 抵達事件只讀下一步（目的地在哪一側），不必真的跑一段路線。
class _FakeState extends Fake implements NavState {
  _FakeState([this.next]);
  @override
  final StepProgress? next;
}
