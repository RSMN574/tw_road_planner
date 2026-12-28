// map-styles.js — 地圖樣式的唯一來源（v1.26）：網頁版直接使用；SDK（sdk/v1/maps.js）與 App（map_palettes.g.dart）由 tools/gen-map-styles.mjs 產生
// 改這裡之後要跑：node tools/gen-map-styles.mjs（test/map-styles.mjs 會檢查有沒有同步）
// 全部是自己配的顏色，沒有使用其他地圖服務的樣式。打包會合併模組：頂層名稱用 ms 前綴
// green 依底圖的綠地子類別 0～9；place 依地名等級 0～6；bld＝建築 2D／3D 用色 [面, 外框, 屋頂, 陰影]
const msRoads = (big, trunk, pri, sec, ter, minor, o = {}) => ({
  motorway: big, motorway_link: big, trunk, trunk_link: trunk, primary: pri, primary_link: pri, secondary: sec, secondary_link: sec, tertiary: ter, tertiary_link: ter,
  unclassified: minor, residential: minor, road: minor, service: minor, escape: minor, living_street: minor, busway: '#BFDBFE', track: '#D6B38A', pedestrian: '#E2E8F0', footway: '#FCA5A5', path: '#A8A29E', steps: '#F87171',
  cycleway: '#60A5FA', bridleway: '#A8A29E', corridor: '#CBD5E1', ferry: '#38BDF8', pier_link: '#94A3B8', default: minor, ...o });
const msDarkMinor = (a, b, c, water) => ({ busway: a, service: b, living_street: b, pedestrian: b, corridor: a, pier_link: a, footway: c, path: c, steps: c, bridleway: c, track: c, cycleway: a, ferry: water });

export const MAP_STYLES = {
  standard: { label: '標準', dark: false, sea: '#AAD3DF', land: '#F2EFE9', water: '#AAD3DF', river: '#8CC4D6', green: ['#D5EDC4', '#CDEBB8', '#ADD19E', '#D5EDC4', '#EEF0D5', '#D1E0C3', '#F5E9C6', '#C9E1D6', '#C3E6B1', '#B9DBA6'],
    rail: '#8A8A8A', railDash: '#FFFFFF', subway: '#7B5BA6', admin4: '#9C7FB8', admin7: '#B9A6CC', place: ['#333333', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777'], station: '#1A5FB4', landmark: '#6B4E16', halo: '#FFFFFF',
    casing: '#CBD5E1', arrow: '#64748B', roadLabel: '#475569', building: '#DAD2C5', bld: ['#E4DDD2', '#CFC6B8', '#ECE7DF', '#D6CFC4'], bld3d: ['#A8A29E', '#78716C', '#E7E5E4', '#CBD5E1'],
    roads: msRoads('#F59E0B', '#FB923C', '#FCD34D', '#FDE68A', '#FFFFFF', '#FFFFFF', { living_street: '#F1F5F9' }) },
  // 淡色底、少顏色：路線與標記最明顯
  clean: { label: '簡約', dark: false, sea: '#D3DEE6', land: '#F7F8F9', water: '#D3DEE6', river: '#BFCFDA', green: ['#EAF0E8', '#E6EEE3', '#DFEADB', '#EAF0E8', '#F1F3EC', '#E9EDE6', '#F3F0E6', '#E5EDEA', '#E4EDE0', '#E0EADB'],
    rail: '#B4BAC2', railDash: '#FFFFFF', subway: '#A79BC0', admin4: '#B8BFC8', admin7: '#D0D5DB', place: ['#4B5563', '#374151', '#4B5563', '#5B6472', '#6B7280', '#6B7280', '#6B7280'], station: '#4B6A92', landmark: '#6B7280', halo: '#FFFFFF',
    casing: '#DDE2E8', arrow: '#8A94A3', roadLabel: '#5B6472', building: '#E6E8EB', bld: ['#ECEEF1', '#DCE0E5', '#F2F4F6', '#DDE1E6'], bld3d: ['#D3D8DE', '#B4BBC5', '#F0F2F4', '#DDE2E8'],
    roads: msRoads('#C9D1DC', '#D3DAE3', '#DDE3EA', '#E5E9EF', '#FFFFFF', '#FFFFFF', { busway: '#DCE6F3', track: '#DAD3C8', pedestrian: '#ECEFF3', footway: '#D9C9C9', path: '#CFCBC5', steps: '#D3B5B5', cycleway: '#AEC6E4', bridleway: '#CFCBC5', ferry: '#9CC3DA' }) },
  // 綠地、水系、步道與自行車道加強
  outdoor: { label: '戶外', dark: false, sea: '#8FC7DE', land: '#F3F1E4', water: '#8FC7DE', river: '#4FA3C4', green: ['#C2E2A8', '#B5DB99', '#8FC57F', '#BFE0A3', '#E3EBBE', '#BAD4A4', '#F0DFAE', '#ABD3C1', '#A6D690', '#98CB82'],
    rail: '#7A746A', railDash: '#FFFFFF', subway: '#7B5BA6', admin4: '#A0703C', admin7: '#C3A27C', place: ['#2F3A22', '#25301A', '#2F3A22', '#3F4A31', '#4F5A40', '#5B6549', '#667054'], station: '#1F5F8F', landmark: '#7A4A12', halo: '#FBFAF2',
    casing: '#C9C2A8', arrow: '#6B6A55', roadLabel: '#4A4A38', building: '#DCCFB4', bld: ['#E5DAC3', '#CBBD9E', '#EEE6D3', '#D5C9AE'], bld3d: ['#B5A88B', '#85795F', '#EBE3D0', '#CFC4A9'],
    roads: msRoads('#E8903A', '#EFA65A', '#F6CF7A', '#FAE3A6', '#FFFFFF', '#FFFDF5', { track: '#B07A3E', footway: '#D9534F', path: '#A4552B', steps: '#C0392B', cycleway: '#2F7ED8', bridleway: '#8A6A3A' }) },
  // 飽和、道路分級明顯：開車看一眼就分得出大小路
  vivid: { label: '鮮明', dark: false, sea: '#7EC8F2', land: '#FFFFFF', water: '#7EC8F2', river: '#3FA7E0', green: ['#BDEBA6', '#B0E695', '#8ED97B', '#BDEBA6', '#E4F2B8', '#C2E6AC', '#FFEBA8', '#AEE3CF', '#A4E088', '#94D679'],
    rail: '#5B6472', railDash: '#FFFFFF', subway: '#8A3FC2', admin4: '#8A4FC0', admin7: '#B08AD8', place: ['#111827', '#0B1220', '#111827', '#1F2937', '#374151', '#374151', '#4B5563'], station: '#0B57D0', landmark: '#8A4B00', halo: '#FFFFFF',
    casing: '#94A3B8', arrow: '#334155', roadLabel: '#1F2937', building: '#D5DAE3', bld: ['#E1E6EE', '#BCC5D3', '#EEF1F6', '#C6CFDB'], bld3d: ['#A9B4C4', '#6F7C90', '#E7ECF3', '#C2CBD8'],
    roads: msRoads('#F4511E', '#FB8C00', '#FFC107', '#FFE46B', '#F8FAFC', '#F1F4F8', { footway: '#F48A8A', path: '#9C8F82', cycleway: '#1E88E5', ferry: '#0288D1' }) },
  retro: { label: '復古', dark: false, sea: '#B7CFC4', land: '#F1E4C8', water: '#B7CFC4', river: '#8FB3A6', green: ['#D3D3A0', '#CCCE96', '#B3BD82', '#D3D3A0', '#E5DBAE', '#C9CBA0', '#EBD49C', '#BFCDB0', '#C5CA8C', '#BAC181'],
    rail: '#7D6A55', railDash: '#F6ECD6', subway: '#8A5A78', admin4: '#9A6B52', admin7: '#BF9C80', place: ['#4A3423', '#3E2A1B', '#4A3423', '#5A4330', '#6A513B', '#705640', '#785D46'], station: '#34597A', landmark: '#83401F', halo: '#F8EFDB',
    casing: '#C8B088', arrow: '#7D6A55', roadLabel: '#5A4330', building: '#DDC9A2', bld: ['#E4D3B0', '#C9B185', '#ECDFC2', '#D3BE96'], bld3d: ['#B79F75', '#86704D', '#E8DABA', '#CDB88F'],
    roads: msRoads('#C8683C', '#D58A50', '#E2AF68', '#ECCB8E', '#FBF4E2', '#FBF4E2', { busway: '#B9C8C6', track: '#A9835A', pedestrian: '#E9DCC0', footway: '#C98872', path: '#A08A6C', steps: '#B9694F', cycleway: '#6E95A8', bridleway: '#A08A6C', corridor: '#D8C8A8', ferry: '#6F9C95', pier_link: '#A79A80' }) },
  dark: { label: '深色', dark: true, sea: '#0F2B3A', land: '#1B1E24', water: '#123448', river: '#1D4A63', green: ['#20321F', '#1E3322', '#1A2E1F', '#20321F', '#252A1E', '#212C22', '#2E2A1E', '#1C2E2A', '#1F3420', '#1A2F1E'],
    rail: '#6C717A', railDash: '#2A2F38', subway: '#9C7CD0', admin4: '#7E6A99', admin7: '#5C5070', place: ['#E3E6EA', '#E8EAED', '#D6D9DE', '#C4C9D0', '#AEB4BC', '#9AA0A6', '#8A9097'], station: '#8AB4F8', landmark: '#D9B97A', halo: '#151922',
    casing: '#232833', arrow: '#9AA0A6', roadLabel: '#C4C9D0', building: '#2E343F', bld: ['#2B303B', '#3A404C', '#262A33', '#343A45'], bld3d: ['#4A4F5A', '#5F6470', '#3A3F49', '#2F343D'],
    roads: { motorway: '#C98A2B', trunk: '#B9772F', primary: '#8F7A3A', secondary: '#6F6A48', tertiary: '#4A5263', motorway_link: '#A8752B', trunk_link: '#9A6630', primary_link: '#7A6A36', secondary_link: '#5F5C44', tertiary_link: '#434B5A', unclassified: '#424A59', residential: '#3D4452', road: '#3D4452',
      living_street: '#363C48', busway: '#2F4A6E', service: '#343A46', track: '#5B4A36', escape: '#3D4452', pedestrian: '#3A404C', footway: '#7A4A4A', path: '#5A5550', steps: '#8A4646', cycleway: '#3A5F8F', bridleway: '#5A5550', corridor: '#444A55', ferry: '#3B7FA3', pier_link: '#4A5260', default: '#3D4452' } },
  midnight: { label: '午夜藍', dark: true, sea: '#071426', land: '#0F2038', water: '#0A1A30', river: '#1B4468', green: ['#12302F', '#133332', '#0F2D2E', '#12302F', '#1A2F33', '#143034', '#242F33', '#11313A', '#12342F', '#102F2C'],
    rail: '#5F7899', railDash: '#13263F', subway: '#8F86E8', admin4: '#6C78B8', admin7: '#44537F', place: ['#DCE8F8', '#E6F0FC', '#D0DFF2', '#B9CCE4', '#A2B8D4', '#93AAC8', '#869EBD'], station: '#7CC4FF', landmark: '#E2C48A', halo: '#0A182B',
    casing: '#0A182B', arrow: '#93AAC8', roadLabel: '#B9CCE4', building: '#1B3352', bld: ['#182E4B', '#28456B', '#152842', '#213B5D'], bld3d: ['#2C4A72', '#3E608D', '#213A5B', '#182E4B'],
    roads: msRoads('#3E8ED0', '#377FB9', '#326C9C', '#2D5C85', '#294E70', '#22415F', msDarkMinor('#2B5680', '#1D3853', '#3A5270', '#2F6E9C')) },
  // 黑底、亮色道路與白字：強光下或視力不佳時最清楚
  contrast: { label: '高對比', dark: true, sea: '#001B3D', land: '#000000', water: '#00224D', river: '#2F7FD0', green: ['#06240A', '#06280B', '#052108', '#06240A', '#12200A', '#0A220D', '#231D05', '#05231C', '#07290B', '#052508'],
    rail: '#BDBDBD', railDash: '#000000', subway: '#D29BFF', admin4: '#E08BFF', admin7: '#9A6BB5', place: ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#F1F1F1', '#E4E4E4', '#D9D9D9'], station: '#7FD0FF', landmark: '#FFD36B', halo: '#000000',
    casing: '#000000', arrow: '#FFFFFF', roadLabel: '#FFFFFF', building: '#262626', bld: ['#1F1F1F', '#4D4D4D', '#171717', '#333333'], bld3d: ['#3A3A3A', '#6B6B6B', '#2B2B2B', '#1F1F1F'],
    roads: msRoads('#FF9100', '#FFB300', '#FFE000', '#D9CF6A', '#A8A8A8', '#7C7C7C', msDarkMinor('#4FA0FF', '#5E5E5E', '#B06A6A', '#33B5FF')) }
};
// 選單順序；'auto' 不在表裡：跟隨介面的淺色／深色
export const MAP_STYLE_NAMES = Object.keys(MAP_STYLES);
// 名稱 → 樣式。null／'auto'／不認得的名稱：依 dark 用標準或深色
export function mapStyleOf(name, dark = false) { return (name && Object.prototype.hasOwnProperty.call(MAP_STYLES, name) && MAP_STYLES[name]) || (dark ? MAP_STYLES.dark : MAP_STYLES.standard); }
