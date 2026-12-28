// 自動產生，請勿手改：改 js/map-styles.js、js/map-markers.js 後執行 node tools/gen-map-styles.mjs
// ignore_for_file: lines_longer_than_80_chars

/// 一種地圖樣式的顏色（#RRGGBB）。
class MapPalette {
  const MapPalette({
    required this.label, required this.dark, required this.sea, required this.land, required this.water, required this.river, required this.green, required this.rail, required this.railDash, required this.subway, required this.admin4,
    required this.admin7, required this.place, required this.station, required this.landmark, required this.halo, required this.casing, required this.arrow, required this.roadLabel, required this.building, required this.roads, required this.roadDefault,
  });
  final String label, sea, land, water, river, rail, railDash, subway, admin4, admin7, station, landmark, halo, casing, arrow, roadLabel, building, roadDefault;
  final bool dark;
  final List<String> green; // 綠地子類別 0～9
  final List<String> place; // 地名等級 0～6
  final Map<String, String> roads;
}

const mapPalettes = <String, MapPalette>{
  'standard': MapPalette(
    label: '標準', dark: false, sea: '#AAD3DF', land: '#F2EFE9', water: '#AAD3DF', river: '#8CC4D6', rail: '#8A8A8A', railDash: '#FFFFFF', subway: '#7B5BA6', admin4: '#9C7FB8', admin7: '#B9A6CC',
    station: '#1A5FB4', landmark: '#6B4E16', halo: '#FFFFFF', casing: '#CBD5E1', arrow: '#64748B', roadLabel: '#475569', building: '#DAD2C5', roadDefault: '#FFFFFF',
    green: ['#D5EDC4', '#CDEBB8', '#ADD19E', '#D5EDC4', '#EEF0D5', '#D1E0C3', '#F5E9C6', '#C9E1D6', '#C3E6B1', '#B9DBA6'],
    place: ['#333333', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777'],
    roads: {'motorway': '#F59E0B', 'motorway_link': '#F59E0B', 'trunk': '#FB923C', 'trunk_link': '#FB923C', 'primary': '#FCD34D', 'primary_link': '#FCD34D', 'secondary': '#FDE68A', 'secondary_link': '#FDE68A', 'tertiary': '#FFFFFF', 'tertiary_link': '#FFFFFF', 'unclassified': '#FFFFFF', 'residential': '#FFFFFF', 'road': '#FFFFFF', 'service': '#FFFFFF', 'escape': '#FFFFFF', 'living_street': '#F1F5F9', 'busway': '#BFDBFE', 'track': '#D6B38A', 'pedestrian': '#E2E8F0', 'footway': '#FCA5A5', 'path': '#A8A29E', 'steps': '#F87171', 'cycleway': '#60A5FA', 'bridleway': '#A8A29E', 'corridor': '#CBD5E1', 'ferry': '#38BDF8', 'pier_link': '#94A3B8'},
  ),
  'clean': MapPalette(
    label: '簡約', dark: false, sea: '#D3DEE6', land: '#F7F8F9', water: '#D3DEE6', river: '#BFCFDA', rail: '#B4BAC2', railDash: '#FFFFFF', subway: '#A79BC0', admin4: '#B8BFC8', admin7: '#D0D5DB',
    station: '#4B6A92', landmark: '#6B7280', halo: '#FFFFFF', casing: '#DDE2E8', arrow: '#8A94A3', roadLabel: '#5B6472', building: '#E6E8EB', roadDefault: '#FFFFFF',
    green: ['#EAF0E8', '#E6EEE3', '#DFEADB', '#EAF0E8', '#F1F3EC', '#E9EDE6', '#F3F0E6', '#E5EDEA', '#E4EDE0', '#E0EADB'],
    place: ['#4B5563', '#374151', '#4B5563', '#5B6472', '#6B7280', '#6B7280', '#6B7280'],
    roads: {'motorway': '#C9D1DC', 'motorway_link': '#C9D1DC', 'trunk': '#D3DAE3', 'trunk_link': '#D3DAE3', 'primary': '#DDE3EA', 'primary_link': '#DDE3EA', 'secondary': '#E5E9EF', 'secondary_link': '#E5E9EF', 'tertiary': '#FFFFFF', 'tertiary_link': '#FFFFFF', 'unclassified': '#FFFFFF', 'residential': '#FFFFFF', 'road': '#FFFFFF', 'service': '#FFFFFF', 'escape': '#FFFFFF', 'living_street': '#FFFFFF', 'busway': '#DCE6F3', 'track': '#DAD3C8', 'pedestrian': '#ECEFF3', 'footway': '#D9C9C9', 'path': '#CFCBC5', 'steps': '#D3B5B5', 'cycleway': '#AEC6E4', 'bridleway': '#CFCBC5', 'corridor': '#CBD5E1', 'ferry': '#9CC3DA', 'pier_link': '#94A3B8'},
  ),
  'outdoor': MapPalette(
    label: '戶外', dark: false, sea: '#8FC7DE', land: '#F3F1E4', water: '#8FC7DE', river: '#4FA3C4', rail: '#7A746A', railDash: '#FFFFFF', subway: '#7B5BA6', admin4: '#A0703C', admin7: '#C3A27C',
    station: '#1F5F8F', landmark: '#7A4A12', halo: '#FBFAF2', casing: '#C9C2A8', arrow: '#6B6A55', roadLabel: '#4A4A38', building: '#DCCFB4', roadDefault: '#FFFDF5',
    green: ['#C2E2A8', '#B5DB99', '#8FC57F', '#BFE0A3', '#E3EBBE', '#BAD4A4', '#F0DFAE', '#ABD3C1', '#A6D690', '#98CB82'],
    place: ['#2F3A22', '#25301A', '#2F3A22', '#3F4A31', '#4F5A40', '#5B6549', '#667054'],
    roads: {'motorway': '#E8903A', 'motorway_link': '#E8903A', 'trunk': '#EFA65A', 'trunk_link': '#EFA65A', 'primary': '#F6CF7A', 'primary_link': '#F6CF7A', 'secondary': '#FAE3A6', 'secondary_link': '#FAE3A6', 'tertiary': '#FFFFFF', 'tertiary_link': '#FFFFFF', 'unclassified': '#FFFDF5', 'residential': '#FFFDF5', 'road': '#FFFDF5', 'service': '#FFFDF5', 'escape': '#FFFDF5', 'living_street': '#FFFDF5', 'busway': '#BFDBFE', 'track': '#B07A3E', 'pedestrian': '#E2E8F0', 'footway': '#D9534F', 'path': '#A4552B', 'steps': '#C0392B', 'cycleway': '#2F7ED8', 'bridleway': '#8A6A3A', 'corridor': '#CBD5E1', 'ferry': '#38BDF8', 'pier_link': '#94A3B8'},
  ),
  'vivid': MapPalette(
    label: '鮮明', dark: false, sea: '#7EC8F2', land: '#FFFFFF', water: '#7EC8F2', river: '#3FA7E0', rail: '#5B6472', railDash: '#FFFFFF', subway: '#8A3FC2', admin4: '#8A4FC0', admin7: '#B08AD8',
    station: '#0B57D0', landmark: '#8A4B00', halo: '#FFFFFF', casing: '#94A3B8', arrow: '#334155', roadLabel: '#1F2937', building: '#D5DAE3', roadDefault: '#F1F4F8',
    green: ['#BDEBA6', '#B0E695', '#8ED97B', '#BDEBA6', '#E4F2B8', '#C2E6AC', '#FFEBA8', '#AEE3CF', '#A4E088', '#94D679'],
    place: ['#111827', '#0B1220', '#111827', '#1F2937', '#374151', '#374151', '#4B5563'],
    roads: {'motorway': '#F4511E', 'motorway_link': '#F4511E', 'trunk': '#FB8C00', 'trunk_link': '#FB8C00', 'primary': '#FFC107', 'primary_link': '#FFC107', 'secondary': '#FFE46B', 'secondary_link': '#FFE46B', 'tertiary': '#F8FAFC', 'tertiary_link': '#F8FAFC', 'unclassified': '#F1F4F8', 'residential': '#F1F4F8', 'road': '#F1F4F8', 'service': '#F1F4F8', 'escape': '#F1F4F8', 'living_street': '#F1F4F8', 'busway': '#BFDBFE', 'track': '#D6B38A', 'pedestrian': '#E2E8F0', 'footway': '#F48A8A', 'path': '#9C8F82', 'steps': '#F87171', 'cycleway': '#1E88E5', 'bridleway': '#A8A29E', 'corridor': '#CBD5E1', 'ferry': '#0288D1', 'pier_link': '#94A3B8'},
  ),
  'retro': MapPalette(
    label: '復古', dark: false, sea: '#B7CFC4', land: '#F1E4C8', water: '#B7CFC4', river: '#8FB3A6', rail: '#7D6A55', railDash: '#F6ECD6', subway: '#8A5A78', admin4: '#9A6B52', admin7: '#BF9C80',
    station: '#34597A', landmark: '#83401F', halo: '#F8EFDB', casing: '#C8B088', arrow: '#7D6A55', roadLabel: '#5A4330', building: '#DDC9A2', roadDefault: '#FBF4E2',
    green: ['#D3D3A0', '#CCCE96', '#B3BD82', '#D3D3A0', '#E5DBAE', '#C9CBA0', '#EBD49C', '#BFCDB0', '#C5CA8C', '#BAC181'],
    place: ['#4A3423', '#3E2A1B', '#4A3423', '#5A4330', '#6A513B', '#705640', '#785D46'],
    roads: {'motorway': '#C8683C', 'motorway_link': '#C8683C', 'trunk': '#D58A50', 'trunk_link': '#D58A50', 'primary': '#E2AF68', 'primary_link': '#E2AF68', 'secondary': '#ECCB8E', 'secondary_link': '#ECCB8E', 'tertiary': '#FBF4E2', 'tertiary_link': '#FBF4E2', 'unclassified': '#FBF4E2', 'residential': '#FBF4E2', 'road': '#FBF4E2', 'service': '#FBF4E2', 'escape': '#FBF4E2', 'living_street': '#FBF4E2', 'busway': '#B9C8C6', 'track': '#A9835A', 'pedestrian': '#E9DCC0', 'footway': '#C98872', 'path': '#A08A6C', 'steps': '#B9694F', 'cycleway': '#6E95A8', 'bridleway': '#A08A6C', 'corridor': '#D8C8A8', 'ferry': '#6F9C95', 'pier_link': '#A79A80'},
  ),
  'dark': MapPalette(
    label: '深色', dark: true, sea: '#0F2B3A', land: '#1B1E24', water: '#123448', river: '#1D4A63', rail: '#6C717A', railDash: '#2A2F38', subway: '#9C7CD0', admin4: '#7E6A99', admin7: '#5C5070',
    station: '#8AB4F8', landmark: '#D9B97A', halo: '#151922', casing: '#232833', arrow: '#9AA0A6', roadLabel: '#C4C9D0', building: '#2E343F', roadDefault: '#3D4452',
    green: ['#20321F', '#1E3322', '#1A2E1F', '#20321F', '#252A1E', '#212C22', '#2E2A1E', '#1C2E2A', '#1F3420', '#1A2F1E'],
    place: ['#E3E6EA', '#E8EAED', '#D6D9DE', '#C4C9D0', '#AEB4BC', '#9AA0A6', '#8A9097'],
    roads: {'motorway': '#C98A2B', 'trunk': '#B9772F', 'primary': '#8F7A3A', 'secondary': '#6F6A48', 'tertiary': '#4A5263', 'motorway_link': '#A8752B', 'trunk_link': '#9A6630', 'primary_link': '#7A6A36', 'secondary_link': '#5F5C44', 'tertiary_link': '#434B5A', 'unclassified': '#424A59', 'residential': '#3D4452', 'road': '#3D4452', 'living_street': '#363C48', 'busway': '#2F4A6E', 'service': '#343A46', 'track': '#5B4A36', 'escape': '#3D4452', 'pedestrian': '#3A404C', 'footway': '#7A4A4A', 'path': '#5A5550', 'steps': '#8A4646', 'cycleway': '#3A5F8F', 'bridleway': '#5A5550', 'corridor': '#444A55', 'ferry': '#3B7FA3', 'pier_link': '#4A5260'},
  ),
  'midnight': MapPalette(
    label: '午夜藍', dark: true, sea: '#071426', land: '#0F2038', water: '#0A1A30', river: '#1B4468', rail: '#5F7899', railDash: '#13263F', subway: '#8F86E8', admin4: '#6C78B8', admin7: '#44537F',
    station: '#7CC4FF', landmark: '#E2C48A', halo: '#0A182B', casing: '#0A182B', arrow: '#93AAC8', roadLabel: '#B9CCE4', building: '#1B3352', roadDefault: '#22415F',
    green: ['#12302F', '#133332', '#0F2D2E', '#12302F', '#1A2F33', '#143034', '#242F33', '#11313A', '#12342F', '#102F2C'],
    place: ['#DCE8F8', '#E6F0FC', '#D0DFF2', '#B9CCE4', '#A2B8D4', '#93AAC8', '#869EBD'],
    roads: {'motorway': '#3E8ED0', 'motorway_link': '#3E8ED0', 'trunk': '#377FB9', 'trunk_link': '#377FB9', 'primary': '#326C9C', 'primary_link': '#326C9C', 'secondary': '#2D5C85', 'secondary_link': '#2D5C85', 'tertiary': '#294E70', 'tertiary_link': '#294E70', 'unclassified': '#22415F', 'residential': '#22415F', 'road': '#22415F', 'service': '#1D3853', 'escape': '#22415F', 'living_street': '#1D3853', 'busway': '#2B5680', 'track': '#3A5270', 'pedestrian': '#1D3853', 'footway': '#3A5270', 'path': '#3A5270', 'steps': '#3A5270', 'cycleway': '#2B5680', 'bridleway': '#3A5270', 'corridor': '#2B5680', 'ferry': '#2F6E9C', 'pier_link': '#2B5680'},
  ),
  'contrast': MapPalette(
    label: '高對比', dark: true, sea: '#001B3D', land: '#000000', water: '#00224D', river: '#2F7FD0', rail: '#BDBDBD', railDash: '#000000', subway: '#D29BFF', admin4: '#E08BFF', admin7: '#9A6BB5',
    station: '#7FD0FF', landmark: '#FFD36B', halo: '#000000', casing: '#000000', arrow: '#FFFFFF', roadLabel: '#FFFFFF', building: '#262626', roadDefault: '#7C7C7C',
    green: ['#06240A', '#06280B', '#052108', '#06240A', '#12200A', '#0A220D', '#231D05', '#05231C', '#07290B', '#052508'],
    place: ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#F1F1F1', '#E4E4E4', '#D9D9D9'],
    roads: {'motorway': '#FF9100', 'motorway_link': '#FF9100', 'trunk': '#FFB300', 'trunk_link': '#FFB300', 'primary': '#FFE000', 'primary_link': '#FFE000', 'secondary': '#D9CF6A', 'secondary_link': '#D9CF6A', 'tertiary': '#A8A8A8', 'tertiary_link': '#A8A8A8', 'unclassified': '#7C7C7C', 'residential': '#7C7C7C', 'road': '#7C7C7C', 'service': '#5E5E5E', 'escape': '#7C7C7C', 'living_street': '#5E5E5E', 'busway': '#4FA0FF', 'track': '#B06A6A', 'pedestrian': '#5E5E5E', 'footway': '#B06A6A', 'path': '#B06A6A', 'steps': '#B06A6A', 'cycleway': '#4FA0FF', 'bridleway': '#B06A6A', 'corridor': '#4FA0FF', 'ferry': '#33B5FF', 'pier_link': '#4FA0FF'},
  ),
};

/// 標記類別 → 顏色（ARGB）。
const markerColors = <String, int>{
  'pin': 0xffd93025,
  'from': 0xff16803c,
  'to': 0xffd32f2f,
  'via': 0xff7b4fc9,
  'home': 0xff1558c8,
  'work': 0xff5b4bb7,
  'star': 0xffb26a00,
  'food': 0xffd4570a,
  'cafe': 0xff8a5a35,
  'store': 0xff0f7f8c,
  'cart': 0xff0b7a6b,
  'fuel': 0xffb4540a,
  'charge': 0xff1b8043,
  'parking': 0xff1967d2,
  'bank': 0xff4a5a70,
  'health': 0xffc5283d,
  'pill': 0xffb3337a,
  'bed': 0xff7a4bb5,
  'camera': 0xffa34700,
  'park': 0xff2e7d32,
  'school': 0xff6d4c41,
  'temple': 0xffa63a1e,
  'toilet': 0xff3f6c8a,
  'bus': 0xff16803c,
  'metro': 0xff1a5fb4,
  'train': 0xff34495e,
  'transit': 0xff1a5fb4,
  'bike': 0xff8a6d00,
  'car': 0xff1967d2,
  'moto': 0xff0f7f8c,
  'heavy': 0xff8a2bb0,
  'warn': 0xffb26a00,
  'taxi': 0xff9a6b00,
  'truck': 0xff0b7a6b,
  'coach': 0xffc2410c,
  'tram': 0xff0e7490,
  'hsr': 0xffc2410c,
  'ferry': 0xff1e6091,
  'plane': 0xff4361ee,
  'gondola': 0xff7c3aed,
  'scooter': 0xff00796b,
  'walk': 0xff2e7d32,
  'wheelchair': 0xff1558c8,
  'police': 0xff1f4e9e,
  'ambulance': 0xffc5283d,
  'firetruck': 0xffb3261e,
  'port': 0xff1e6091,
};
