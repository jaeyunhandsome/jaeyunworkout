/* JaeyunWorkout core.js — 운동 도감 데이터 + 순수 로직 (DOM 없음)
 * 미니앱 '홈트 플랜'(mini-apps/homefit/index.html)에서 옮긴 운동에 보유 기구별 운동을 더한 99종 운동 · 유튜브 직링크 · 기본 루틴 ·
 * 맞춤 설계 · 제외 운동 로직과 JSON 백업/복원 · Firebase 동기화 순수 로직을 담는다.
 * app.js보다 먼저 실행된다. */
'use strict';

var TABS = ['today', 'analysis', 'routines', 'library', 'history', 'coach', 'settings'];
var MUSCLES = ['전체', '가슴', '등', '어깨', '팔', '하체', '코어', '전신'];
var EQUIPS = ['전체', '맨몸', '덤벨', '치닝디핑', '악력기', '바벨', '벤치', '풀업바', '밴드', '케틀벨'];
var REST_OPTS = [30, 45, 60, 75, 90, 120];
var DUMBBELL_KG = 7.5;

/* ---------- 보유 기구 설정 (hf_equipment · 동기화·백업 포함) ----------
 * 기본값 = 지금 보유 중인 덤벨 7.5kg×2 · 치닝디핑 · 악력기만 켜짐.
 * 보유하지 않은 기구의 운동은 도감·자동 설계·추천에서 빠지지만, 기존 루틴에 담긴 운동은 그대로 남는다. */
var EQUIP_DEFS = [
  { key: 'dumbbell', equip: '덤벨', kg: true, count: true, defKg: 7.5, defCount: 2, defOwned: true },
  { key: 'chinning', equip: '치닝디핑', defOwned: true },
  { key: 'gripper', equip: '악력기', defOwned: true },
  { key: 'barbell', equip: '바벨', kg: true, defKg: 20, defOwned: false },
  { key: 'bench', equip: '벤치', defOwned: false },
  { key: 'pullupbar', equip: '풀업바', defOwned: false },
  { key: 'band', equip: '밴드', defOwned: false },
  { key: 'kettlebell', equip: '케틀벨', kg: true, defKg: 12, defOwned: false }
];
function equipDefByKey(key) {
  for (var i = 0; i < EQUIP_DEFS.length; i++) if (EQUIP_DEFS[i].key === key) return EQUIP_DEFS[i];
  return null;
}
function equipDefByEquip(equip) {
  for (var i = 0; i < EQUIP_DEFS.length; i++) if (EQUIP_DEFS[i].equip === equip) return EQUIP_DEFS[i];
  return null;
}
function defaultEquipment() {
  var out = {};
  EQUIP_DEFS.forEach(function (d) {
    var it = { owned: !!d.defOwned };
    if (d.kg) it.kg = d.defKg;
    if (d.count) it.count = d.defCount;
    out[d.key] = it;
  });
  return out;
}
function sanitizeEquipment(o) {
  var out = defaultEquipment();
  if (!o || typeof o !== 'object') return out;
  EQUIP_DEFS.forEach(function (d) {
    var src = o[d.key];
    if (!src || typeof src !== 'object') return;
    if (typeof src.owned === 'boolean') out[d.key].owned = src.owned;
    if (d.kg) {
      var kg = Number(src.kg);
      if (isFinite(kg) && kg > 0 && kg <= 500) out[d.key].kg = Math.round(kg * 10) / 10;
    }
    if (d.count) out[d.key].count = clampInt(src.count, 1, 20, d.defCount);
  });
  return out;
}
function currentEquipment(eqState) {
  if (eqState && typeof eqState === 'object') return sanitizeEquipment(eqState);
  if (typeof state !== 'undefined' && state && state.equipment) return sanitizeEquipment(state.equipment);
  return defaultEquipment();
}
function equipmentOwned(equip, eqState) {
  if (!equip || equip === '맨몸' || equip === '전체') return true;
  var d = equipDefByEquip(equip);
  if (!d) return true;
  return !!currentEquipment(eqState)[d.key].owned;
}
/* 직접 추가한 운동은 기구 설정과 무관하게 항상 보인다 (사용자가 직접 넣은 운동이라서) */
function exerciseAvailable(ex, eqState) {
  if (!ex) return false;
  if (ex.custom) return true;
  return equipmentOwned(ex.equip, eqState);
}
function ownedEquips(eqState) {
  var eq = currentEquipment(eqState);
  var out = ['전체', '맨몸'];
  EQUIP_DEFS.forEach(function (d) { if (eq[d.key].owned) out.push(d.equip); });
  return out;
}
function equipmentItemText(d, item) {
  var t = d.equip;
  if (d.kg && item && item.kg > 0) t += ' ' + fmtNum(item.kg) + 'kg';
  if (d.count && item && item.count > 1) t += '×' + item.count;
  return t;
}
function equipmentSummaryText(eqState) {
  var eq = currentEquipment(eqState);
  var parts = [];
  EQUIP_DEFS.forEach(function (d) { if (eq[d.key].owned) parts.push(equipmentItemText(d, eq[d.key])); });
  return parts.length ? parts.join(', ') : '보유 기구 없음 (맨몸만)';
}
function equipmentKg(equip, eqState) {
  var d = equipDefByEquip(equip);
  if (!d || !d.kg) return 0;
  var item = currentEquipment(eqState)[d.key];
  return item && item.kg > 0 ? item.kg : (d.defKg || 0);
}
var MUSCLE_COLOR = { '가슴': '#f472b6', '등': '#60a5fa', '어깨': '#fbbf24', '팔': '#a78bfa', '하체': '#fb923c', '코어': '#2dd4bf', '전신': '#cbd5e1' };

/* ---------- 인라인 SVG 아이콘 (유니코드 기호 대체 — 폰트 환경에서 빈 칸 방지) ---------- */
var ICON_PATHS = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9.5 4v16"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
  chevD: '<path d="M6 9l6 6 6-6"/>',
  chevL: '<path d="M15 6l-6 6 6 6"/>',
  chevR: '<path d="M9 6l6 6-6 6"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  down: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  ext: '<path d="M7 17L17 7M8 7h9v9"/>',
  arrowR: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  chart: '<path d="M3 3v18h18M7 15l4-5 3 3 5-7"/>'
};
function icon(name, size) {
  var sz = size || 16;
  return '<svg class="ic" viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON_PATHS[name] || '') + '</svg>';
}


/* ---------- 운동 도감 (맨몸 · 덤벨 · 치닝디핑 · 악력기 · 바벨 · 벤치 · 풀업바 · 밴드 · 케틀벨) ---------- */
var EXERCISES = [

  { id: 'pushup', name: '푸시업', muscle: '가슴', equip: '맨몸', type: 'reps', reps: 12, sub: ['chest_all'], tip: '손은 어깨너비보다 살짝 넓게, 머리부터 발끝까지 몸을 일직선으로 유지해요. 내려갈 때 숨을 마시고 밀어 올릴 때 내쉽니다.' },
  { id: 'knee_pushup', name: '무릎 대고 푸시업', muscle: '가슴', equip: '맨몸', type: 'reps', reps: 12, sub: ['chest_all'], tip: '무릎을 바닥에 대고 손은 어깨 아래에 둬요. 가슴이 바닥에 닿기 직전까지 천천히 내려갔다가 밀어 올립니다.' },
  { id: 'wide_pushup', name: '와이드 푸시업', muscle: '가슴', equip: '맨몸', type: 'reps', reps: 10, sub: ['chest_all'], tip: '손을 어깨너비 1.5배로 벌려요. 팔꿈치를 45도쯤 벌린 채 내려가 가슴 바깥쪽에 자극을 줍니다.' },
  { id: 'incline_pushup', name: '인클라인 푸시업 (의자)', muscle: '가슴', equip: '맨몸', type: 'reps', reps: 12, sub: ['chest_low'], tip: '손을 침대나 의자 끝에 대고 몸을 45도로 기울여요. 가슴 아랫쪽에 자극이 오고 초보자도 하기 편합니다.' },
  { id: 'db_floor_press', name: '덤벨 플로어 프레스', muscle: '가슴', equip: '덤벨', type: 'reps', reps: 12, sub: ['chest_all'], tip: '등을 바닥에 대고 덤벨을 가슴 위로 들어요. 팔꿈치가 바닥에 가볍게 닿으면 멈췄다가 다시 밀어 올립니다. 숨은 내릴 때 마시고 밀 때 내쉽니다.' },
  { id: 'dips', name: '딥스', muscle: '가슴', also: '삼두', equip: '치닝디핑', type: 'reps', reps: 8, sub: ['chest_low', 'triceps'], tip: '평행봉을 잡고 가슴을 살짝 숙여요. 팔꿈치를 뒤로 접으며 가슴이 바 위까지 내려갔다가, 숨을 내쉬며 밀어 올립니다.' },
  { id: 'db_incline_press', name: '인클라인 덤벨 프레스', muscle: '가슴', equip: '덤벨', type: 'reps', reps: 12, sub: ['chest_up', 'front_delt'], tip: '침대나 의자 등받이에 등을 45도로 기대요. 덤벨을 가슴 위쪽(쇄골 아래)에서 시작해 천천히 밀어 올렸다가 내립니다. 가슴 상부와 어깨 앞쪽이 쓰입니다.' },
  { id: 'decline_pushup', name: '디클라인 푸시업 (의자)', muscle: '가슴', equip: '맨몸', type: 'reps', reps: 10, sub: ['chest_up'], tip: '발을 의자 위에 올리고 손은 어깨너비보다 살짝 넓게 바닥에 둬요. 머리 쪽으로 내려가 가슴 상부에 자극을 주고 밀어 올립니다.' },
  { id: 'db_squeeze_press', name: '덤벨 스퀴즈 프레스', muscle: '가슴', equip: '덤벨', type: 'reps', reps: 12, sub: ['chest_all'], tip: '바닥에 누워 덤벨 두 개를 가슴 앞에서 서로 꽉 붙여요. 붙인 채로 밀어 올리고 내려와 가슴 안쪽을 쫀득하게 조입니다.' },
  { id: 'bb_bench_press', name: '바벨 벤치프레스', muscle: '가슴', equip: '바벨', type: 'reps', reps: 8, sub: ['chest_all'], tip: '벤치나 바닥에 누워 바를 가슴 위로 들어요. 팔꿈치를 45도쯤 벌린 채 가슴에 닿기 직전까지 내렸다가 숨을 내쉬며 밀어 올립니다. 혼자 할 때는 안전바나 가벼운 무게로.' },
  { id: 'band_chest_press', name: '밴드 체스트 프레스', muscle: '가슴', equip: '밴드', type: 'reps', reps: 12, sub: ['chest_all'], tip: '밴드를 등 뒤로 돌려 양손으로 잡고 가슴 높이에서 앞으로 밀어내요. 끝에서 가슴을 조였다가 천천히 돌아옵니다. 몸이 흔들리면 한 발을 앞으로 내디뎌요.' },

  { id: 'pullup', name: '풀업 (턱걸이)', muscle: '등', also: '팔', equip: '치닝디핑', type: 'reps', reps: 6, sub: ['lat'], tip: '손을 어깨너비보다 넓게 잡고 어깨를 아래로 내려요. 가슴을 바 쪽으로 끌어올리며 턱이 바를 넘으면 잠깐 멈춥니다. 내려올 때도 천천히.' },
  { id: 'chinup', name: '친업 (언더그립)', muscle: '등', also: '이두', equip: '치닝디핑', type: 'reps', reps: 6, sub: ['lat', 'biceps'], tip: '손바닥을 얼굴 쪽으로 돌려 어깨너비로 잡아요. 팔꿈치를 몸통 옆으로 내리듯 당기며 턱을 바 위로 올립니다.' },
  { id: 'neg_pullup', name: '네거티브 풀업', muscle: '등', equip: '치닝디핑', type: 'reps', reps: 5, sub: ['lat'], tip: '점프해 턱을 바 위에 걸고 3~5초에 걸쳐 최대한 천천히 내려와요. 버티는 동안에도 어깨는 힘을 빼지 않습니다.' },
  { id: 'db_one_arm_row', name: '원암 덤벨 로우', muscle: '등', equip: '덤벨', type: 'reps', reps: 12, sub: ['mid_back', 'lat'], tip: '한 손을 의자나 침대에 대고 허리를 곧게 편 채 상체를 숙여요. 덤벨을 골반 옆으로 당기며 어깨뼈를 모으고, 숨을 내쉽니다.' },
  { id: 'db_bent_row', name: '덤벨 벤트오버 로우', muscle: '등', equip: '덤벨', type: 'reps', reps: 12, sub: ['mid_back'], tip: '덤벨을 양손에 들고 무릎을 살짝 굽혀 상체를 45도로 숙여요. 팔꿈치를 몸통 뒤로 당기며 날개뼈를 모읍니다.' },
  { id: 'db_reverse_fly', name: '덤벨 리버스 플라이', muscle: '등', equip: '덤벨', type: 'reps', reps: 12, sub: ['rear_delt', 'mid_back'], tip: '상체를 숙이고 팔을 살짝 굽힌 채 양옆으로 벌려요. 어깨뼈를 모으는 느낌으로 버텼다가 천천히 내립니다. 가벼운 무게로 자세부터.' },
  { id: 'towel_pulldown', name: '수건 랫풀다운', muscle: '등', equip: '맨몸', type: 'reps', reps: 12, sub: ['lat'], tip: '수건 한가운데를 무릎으로 밟고 양끝을 잡아요. 팔꿈치를 옆구리로 당기듯 수건을 가슴 앞까지 끌어오며 등에 힘을 줍니다.' },
  { id: 'superman_hold', name: '슈퍼맨 홀드', muscle: '등', equip: '맨몸', type: 'time', reps: 30, sub: ['mid_back'], tip: '엎드려 팔과 다리를 쭉 뻗고 가슴과 허벅지를 바닥에서 들어 올려요. 목은 길게, 엉덩이와 등에 힘을 주며 30초간 버팁니다. 숨은 참지 마세요.' },
  { id: 'db_pullover', name: '덤벨 풀오버', muscle: '등', equip: '덤벨', type: 'reps', reps: 12, sub: ['lat'], tip: '바닥에 누워 덤벨 하나를 양손으로 가슴 위에 들어요. 팔을 살짝 굽힌 채 머리 뒤로 천천히 넘겼다가 다시 올립니다.' },
  { id: 'wide_pullup', name: '와이드 그립 풀업', muscle: '등', equip: '치닝디핑', type: 'reps', reps: 6, sub: ['lat'], tip: '손을 어깨너비 1.5배로 넓게 잡고 어깨를 아래로 내려요. 가슴을 바 쪽으로 끌어올리며 광배의 넓은 부분을 씁니다. 턱이 안 올라오면 네거티브로.' },
  { id: 'bar_pullup', name: '풀업바 풀업', muscle: '등', also: '팔', equip: '풀업바', type: 'reps', reps: 6, sub: ['lat'], tip: '손을 어깨너비보다 넓게 잡고 어깨를 아래로 내려요. 가슴을 바 쪽으로 끌어올리며 턱이 바를 넘으면 잠깐 멈추고, 내려올 때도 천천히 펴 줍니다.' },
  { id: 'bar_chinup', name: '풀업바 친업 (언더그립)', muscle: '등', also: '이두', equip: '풀업바', type: 'reps', reps: 6, sub: ['lat', 'biceps'], tip: '손바닥을 얼굴 쪽으로 돌려 어깨너비로 잡아요. 팔꿈치를 몸통 옆으로 내리듯 당기며 턱을 바 위로 올리고, 이두와 광배를 함께 씁니다.' },
  { id: 'inverted_row', name: '인버티드 로우', muscle: '등', equip: '치닝디핑', type: 'reps', reps: 10, sub: ['mid_back', 'lat'], tip: '치닝디핑의 낮은 봉 아래에 몸을 대각선으로 걸고 가슴을 봉 쪽으로 당겨요. 어깨뼈를 모으며 등 중앙 두께를 만들고, 내려갈 때 천천히 펴 줍니다.' },
  { id: 'db_shrug', name: '덤벨 슈러그', muscle: '등', equip: '덤벨', type: 'reps', reps: 15, sub: ['trap'], tip: '덤벨을 양옆에 들고 어깨를 귀 쪽으로 으쓱 올려요. 1초 멈췄다가 천천히 내립니다. 팔로 들지 말고 승모근으로 올리는 느낌으로.' },
  { id: 'bb_row', name: '바벨 로우', muscle: '등', equip: '바벨', type: 'reps', reps: 10, sub: ['mid_back', 'lat'], tip: '무릎을 살짝 굽히고 상체를 45도로 숙여 바를 배꼽 쪽으로 당겨요. 어깨뼈를 모으며 1초 멈췄다가 천천히 내립니다. 허리는 곧게 유지하세요.' },
  { id: 'kb_row', name: '케틀벨 로우', muscle: '등', equip: '케틀벨', type: 'reps', reps: 12, sub: ['mid_back', 'lat'], tip: '한 손을 의자나 무릎에 대고 상체를 숙여요. 케틀벨을 골반 옆으로 당기며 어깨뼈를 모으고, 숨을 내쉬며 천천히 내립니다. 좌우 번갈아 진행하세요.' },
  { id: 'band_row', name: '밴드 로우', muscle: '등', equip: '밴드', type: 'reps', reps: 12, sub: ['mid_back', 'lat'], tip: '밴드를 발에 걸거나 문에 고정하고 양손으로 잡아요. 팔꿈치를 몸통 뒤로 당기며 날개뼈를 모으고, 끝에서 1초 버틴 뒤 천천히 펴 줍니다.' },

  { id: 'db_shoulder_press', name: '덤벨 숄더 프레스', muscle: '어깨', equip: '덤벨', type: 'reps', reps: 10, sub: ['front_delt', 'side_delt'], tip: '덤벨을 귀 옆에 들고 배에 힘을 줘요. 숨을 내쉬며 머리 위로 밀어 올리고, 내릴 때는 팔꿈치가 90도가 될 때까지 천천히.' },
  { id: 'db_lateral_raise', name: '덤벨 레터럴 레이즈', muscle: '어깨', equip: '덤벨', type: 'reps', reps: 12, sub: ['side_delt'], tip: '팔을 몸 옆에 두고 살짝 굽힌 채 어깨 높이까지 양옆으로 들어요. 반동 없이 2초에 걸쳐 천천히 내립니다.' },
  { id: 'db_front_raise', name: '덤벨 프론트 레이즈', muscle: '어깨', equip: '덤벨', type: 'reps', reps: 12, sub: ['front_delt'], tip: '덤벨을 허벅지 앞에 들고 어깨 높이까지 앞으로 들어요. 몸이 뒤로 젖혀지지 않게 배에 힘을 주고 천천히 내립니다.' },
  { id: 'pike_pushup', name: '파이크 푸시업', muscle: '어깨', equip: '맨몸', type: 'reps', reps: 10, sub: ['front_delt', 'triceps'], tip: "엉덩이를 높게 들어 'ㄱ'자 자세를 만들어요. 머리를 양손 사이 바닥으로 내렸다가 숨을 내쉬며 밀어 올립니다." },
  { id: 'db_arnold_press', name: '덤벨 아놀드 프레스', muscle: '어깨', equip: '덤벨', type: 'reps', reps: 10, sub: ['front_delt', 'side_delt'], tip: '덤벨을 가슴 앞에 들고 손바닥이 얼굴을 향하게 해요. 밀어 올리며 손바닥을 밖으로 돌리고, 내릴 때 다시 안으로 돌립니다.' },
  { id: 'db_upright_row', name: '덤벨 업라이트 로우', muscle: '어깨', equip: '덤벨', type: 'reps', reps: 12, sub: ['side_delt', 'trap'], tip: '덤벨을 허벅지 앞에 들고 팔꿈치를 옆으로 살짝 벌려 가슴 높이까지 올려요. 어깨가 찝찝하면 높이를 낮추세요.' },
  { id: 'db_bent_over_raise', name: '덤벨 벤트오버 레이즈', muscle: '어깨', equip: '덤벨', type: 'reps', reps: 12, sub: ['rear_delt', 'mid_back'], tip: '상체를 45도 숙이고 팔을 몸 뒤옆 대각선으로 들어 올려요. 후면 어깨로 당긴다는 느낌으로 1초 버틴 뒤 천천히 내립니다.' },
  { id: 'bb_overhead_press', name: '바벨 오버헤드프레스', muscle: '어깨', equip: '바벨', type: 'reps', reps: 8, sub: ['front_delt', 'side_delt'], tip: '바를 쇄골 앞에 얹고 배와 엉덩이에 힘을 줘요. 숨을 내쉬며 머리 위로 곧게 밀어 올리고, 얼굴 앞을 지나 천천히 내립니다. 허리가 젖혀지지 않게.' },
  { id: 'kb_press', name: '케틀벨 프레스', muscle: '어깨', equip: '케틀벨', type: 'reps', reps: 8, sub: ['front_delt', 'side_delt'], tip: '케틀벨을 어깨 앞에 랙 자세로 얹어요. 배에 힘을 주고 머리 위로 밀어 올려 팔이 귀 옆에 붙게 한 뒤 천천히 내립니다. 좌우 번갈아 진행하세요.' },
  { id: 'band_face_pull', name: '밴드 페이스풀', muscle: '어깨', equip: '밴드', type: 'reps', reps: 15, sub: ['rear_delt', 'mid_back'], tip: '밴드를 얼굴 높이에 고정하고 양손으로 잡아요. 팔꿈치를 옆으로 벌리며 손을 귀 옆으로 당겨 후면 어깨와 등 위쪽을 조였다가 천천히 돌아갑니다.' },
  { id: 'band_pull_apart', name: '밴드 풀어파트', muscle: '어깨', equip: '밴드', type: 'reps', reps: 15, sub: ['rear_delt'], tip: '밴드를 가슴 앞에서 양손으로 잡고 팔을 살짝 굽힌 채 양옆으로 벌려요. 어깨뼈를 모으며 가슴이 열리게 한 뒤 천천히 모읍니다. 가벼운 밴드로 자세부터.' },

  { id: 'chair_dips', name: '체어 딥스', muscle: '팔', also: '가슴', equip: '맨몸', type: 'reps', reps: 10, sub: ['triceps', 'chest_low'], tip: '의자 끝에 손을 짚고 엉덩이를 내려요. 팔꿈치가 90도가 될 때까지 내려갔다가 숨을 내쉬며 밀어 올립니다. 어깨가 아프면 깊이를 줄이세요.' },
  { id: 'db_triceps_ext', name: '덤벨 트라이셉스 익스텐션', muscle: '팔', equip: '덤벨', type: 'reps', reps: 12, sub: ['triceps'], tip: '덤벨 하나를 양손으로 머리 뒤에 잡아요. 팔꿈치를 고정한 채 머리 위로 펴 올리고, 뒤통수 쪽으로 천천히 내립니다.' },
  { id: 'db_bicep_curl', name: '덤벨 바이셉 컬', muscle: '팔', equip: '덤벨', type: 'reps', reps: 12, sub: ['biceps'], tip: '팔꿈치를 옆구리에 붙이고 덤벨을 어깨 쪽으로 들어요. 몸을 흔들지 말고 내릴 때 2초에 걸쳐 천천히 내립니다.' },
  { id: 'db_hammer_curl', name: '덤벨 해머 컬', muscle: '팔', equip: '덤벨', type: 'reps', reps: 12, sub: ['biceps', 'forearm'], tip: '손바닥이 서로 마주 보게 덤벨을 세로로 들어요. 팔꿈치를 고정하고 어깨 높이까지 들어 올렸다가 천천히 내립니다.' },
  { id: 'diamond_pushup', name: '다이아몬드 푸시업', muscle: '팔', equip: '맨몸', type: 'reps', reps: 10, sub: ['triceps', 'chest_all'], tip: '양손을 가슴 아래에서 마름모 모양으로 모아요. 팔꿈치를 몸 가까이 붙인 채 내려가 삼두로 밀어 올립니다.' },
  { id: 'db_kickback', name: '덤벨 킥백', muscle: '팔', equip: '덤벨', type: 'reps', reps: 12, sub: ['triceps'], tip: '한 손을 의자에 짚고 상체를 숙여요. 팔꿈치를 옆구리에 고정한 채 팔을 뒤로 펴고, 삼두를 조인 뒤 천천히 굽힙니다.' },
  { id: 'db_concentration_curl', name: '덤벨 컨센트레이션 컬', muscle: '팔', equip: '덤벨', type: 'reps', reps: 12, sub: ['biceps'], tip: '의자에 앉아 다리를 벌리고 한쪽 팔꿈치를 허벅지 안쪽에 고정해요. 덤벨을 어깨 쪽으로 천천히 올렸다가 팔을 완전히 펴서 내립니다.' },
  { id: 'db_wrist_curl', name: '덤벨 리스트 컬', muscle: '팔', equip: '덤벨', type: 'reps', reps: 15, sub: ['forearm'], tip: '팔을 의자나 무릎에 올려 손목만 아래로 늘어뜨려요. 덤벨을 손목으로 감아 올렸다가 천천히 내립니다. 전완근 안쪽을 씁니다.' },
  { id: 'dead_hang', name: '데드행 (철봉 매달리기)', muscle: '팔', equip: '치닝디핑', type: 'time', reps: 20, sub: ['forearm', 'lat'], tip: '바를 어깨너비로 잡고 매달려 어깨를 살짝 내려요. 악력을 버티며 20초간 매달립니다. 그립을 쥐는 전완근이 타는 느낌이면 제대로 하고 있어요.' },
  { id: 'gripper_squeeze', name: '악력기 스퀴즈 (양손)', muscle: '팔', equip: '악력기', type: 'reps', reps: 15, sub: ['forearm'], tip: '손잡이를 끝까지 꽉 닫고 1초 정지한 뒤 천천히 펴요. 손목이 안쪽이나 바깥으로 꺾이지 않게 중립을 유지합니다.' },
  { id: 'gripper_hold', name: '악력기 홀드 (버티기)', muscle: '팔', equip: '악력기', type: 'time', reps: 20, sub: ['forearm'], tip: '최대 악력에 가깝게 쥔 채 호흡을 멈추지 않고 정해진 시간 동안 끝까지 버텨요. 어깨에 힘이 들어가지 않게 내려 둡니다.' },
  { id: 'gripper_neg', name: '악력기 네거티브 (천천히 놓기)', muscle: '팔', equip: '악력기', type: 'reps', reps: 8, sub: ['forearm'], tip: '반대손으로 도와 완전히 닫은 뒤, 한 손으로 3~5초에 걸쳐 버티며 천천히 펴요. 펴는 속도가 느릴수록 좋습니다.' },
  { id: 'bb_curl', name: '바벨 컬', muscle: '팔', equip: '바벨', type: 'reps', reps: 12, sub: ['biceps'], tip: '바를 어깨너비로 잡고 팔꿈치를 옆구리에 붙여요. 몸을 흔들지 말고 바를 어깨 쪽으로 들어 올렸다가 2초에 걸쳐 천천히 내립니다.' },
  { id: 'band_curl', name: '밴드 컬', muscle: '팔', equip: '밴드', type: 'reps', reps: 15, sub: ['biceps'], tip: '밴드 가운데를 밟고 양끝을 잡아요. 팔꿈치를 고정한 채 손을 어깨 쪽으로 들어 올리고, 밴드 장력을 버티며 천천히 내립니다.' },
  { id: 'bench_dips', name: '벤치 딥스', muscle: '팔', also: '가슴', equip: '벤치', type: 'reps', reps: 10, sub: ['triceps', 'chest_low'], tip: '벤치 끝에 손을 짚고 엉덩이를 벤치 가까이 내려요. 팔꿈치가 90도가 될 때까지 내려갔다가 숨을 내쉬며 밀어 올립니다. 어깨가 아프면 깊이를 줄이세요.' },
  { id: 'bar_dead_hang', name: '풀업바 데드행', muscle: '팔', equip: '풀업바', type: 'time', reps: 20, sub: ['forearm', 'lat'], tip: '바를 어깨너비로 잡고 매달려 어깨를 살짝 내려요. 악력을 버티며 20초간 매달립니다. 전완근이 타는 느낌이면 제대로 하고 있어요.' },

  { id: 'db_goblet_squat', name: '덤벨 고블릿 스쿼트', muscle: '하체', equip: '덤벨', type: 'reps', reps: 12, sub: ['quads', 'glutes'], tip: '덤벨 머리를 양손으로 가슴 앞에 안아요. 발은 어깨너비, 엉덩이를 뒤로 빼며 무릎이 발끝 방향으로 굽혀지게 앉았다가 숨을 내쉬며 일어납니다.' },
  { id: 'db_lunge', name: '덤벨 런지', muscle: '하체', equip: '덤벨', type: 'reps', reps: 10, sub: ['quads', 'glutes'], tip: '한 발을 앞으로 크게 내디뎌요. 뒷무릎이 바닥에 닿기 직전까지 내려갔다가 앞발 뒤꿈치로 바닥을 밀며 올라옵니다. 상체는 곧게.' },
  { id: 'db_rdl', name: '덤벨 루마니안 데드리프트', muscle: '하체', equip: '덤벨', type: 'reps', reps: 12, sub: ['hams', 'glutes'], tip: '무릎은 살짝 굽힌 채 엉덩이를 뒤로 빼며 덤벨을 다리 앞으로 내려요. 허벅지 뒤가 당기면 엉덩이를 조이며 일어납니다. 등은 곧게.' },
  { id: 'glute_bridge', name: '글루트 브릿지', muscle: '하체', equip: '맨몸', type: 'reps', reps: 15, sub: ['glutes', 'hams'], tip: '등을 바닥에 대고 무릎을 세워요. 엉덩이에 힘을 주며 골반을 들어 올려 몸이 일직선이 되면 1초 멈췄다가 내립니다.' },
  { id: 'calf_raise', name: '카프 레이즈', muscle: '하체', equip: '덤벨', type: 'reps', reps: 15, sub: ['calves'], tip: '벽을 가볍게 잡거나 덤벨을 들고 서요. 발뒤꿈치를 최대한 높이 올려 1초 멈췄다가 천천히 내립니다.' },
  { id: 'bodyweight_squat', name: '맨몸 스쿼트', muscle: '하체', equip: '맨몸', type: 'reps', reps: 15, sub: ['quads', 'glutes'], tip: '발을 어깨너비로 벌리고 팔은 앞으로 뻗어요. 엉덩이를 의자에 앉듯 뒤로 빼며 무릎이 발끝을 넘지 않게 앉았다가 일어납니다.' },
  { id: 'wall_sit', name: '월 싯', muscle: '하체', equip: '맨몸', type: 'time', reps: 30, sub: ['quads'], tip: '등과 허리를 벽에 붙이고 무릎이 90도가 되게 앉아요. 허벅지에 힘을 유지한 채 30초간 버팁니다. 숨은 계속 내쉬세요.' },
  { id: 'db_bulgarian_split_squat', name: '불가리안 스플릿 스쿼트', muscle: '하체', equip: '덤벨', type: 'reps', reps: 10, sub: ['glutes', 'quads'], tip: '뒤 발등을 의자나 침대에 올리고 앞다리로 앉아요. 상체를 살짝 숙여 엉덩이와 허벅지 앞을 함께 씁니다. 균형이 어려우면 한 손을 벽에 짚으세요.' },
  { id: 'db_hip_thrust', name: '덤벨 힙 쓰러스트', muscle: '하체', equip: '덤벨', type: 'reps', reps: 12, sub: ['glutes'], tip: '등 상부를 의자나 침대 끝에 걸치고 덤벨을 골반 위에 올려요. 엉덩이를 1초간 꽉 조이며 골반을 위로 밀어 올렸다가 천천히 내립니다.' },
  { id: 'db_sumo_squat', name: '덤벨 스모 스쿼트', muscle: '하체', equip: '덤벨', type: 'reps', reps: 12, sub: ['quads', 'glutes'], tip: '발을 넓게 벌리고 발끝을 45도 밖으로 돌리며 덤벨 하나를 세로로 잡아요. 무릎을 바깥으로 밀며 앉아 허벅지 안쪽과 엉덩이를 씁니다.' },
  { id: 'db_step_up', name: '덤벨 스텝업', muscle: '하체', equip: '덤벨', type: 'reps', reps: 10, sub: ['quads', 'glutes'], tip: '의자나 단단한 계단 위에 한 발을 올리고 그 발로 밀어 올라요. 반대 발은 살짝만 올렸다가 천천히 내립니다. 좌우 번갈아 진행하세요.' },
  { id: 'single_leg_rdl', name: '원레그 루마니안 데드리프트', muscle: '하체', equip: '덤벨', type: 'reps', reps: 10, sub: ['hams', 'glutes'], tip: '한 발로 서서 덤벨을 잡고 엉덩이를 뒤로 빼며 상체를 숙여요. 허벅지 뒤가 당기면 엉덩이를 조이며 일어납니다. 균형이 어려우면 벽을 짚으세요.' },
  { id: 'single_calf_raise', name: '한 발 카프 레이즈', muscle: '하체', equip: '맨몸', type: 'reps', reps: 12, sub: ['calves'], tip: '벽을 짚고 한 발로 서요. 발뒤꿈치를 최대한 높이 올려 1초 멈췄다가 천천히 내립니다. 양쪽 번갈아 진행하세요.' },
  { id: 'bb_squat', name: '바벨 스쿼트', muscle: '하체', equip: '바벨', type: 'reps', reps: 8, sub: ['quads', 'glutes'], tip: '바를 등 위쪽에 얹고 발을 어깨너비로 벌려요. 엉덩이를 뒤로 빼며 무릎이 발끝 방향으로 굽혀지게 앉았다가 숨을 내쉬며 일어납니다. 가슴은 펴고 시선은 정면.' },
  { id: 'bb_deadlift', name: '바벨 데드리프트', muscle: '하체', equip: '바벨', type: 'reps', reps: 6, sub: ['hams', 'glutes'], tip: '바를 정강이 가까이 두고 등을 곧게 편 채 엉덩이를 뒤로 빼요. 바닥을 밀어내듯 일어서며 엉덩이를 조이고, 같은 길로 천천히 내립니다. 허리가 말리면 무게를 줄이세요.' },
  { id: 'kb_goblet_squat', name: '케틀벨 고블릿 스쿼트', muscle: '하체', equip: '케틀벨', type: 'reps', reps: 12, sub: ['quads', 'glutes'], tip: '케틀벨을 가슴 앞에 양손으로 안아요. 발은 어깨너비, 엉덩이를 뒤로 빼며 앉았다가 숨을 내쉬며 일어납니다. 팔꿈치가 무릎 안쪽을 스치면 깊이가 좋아요.' },
  { id: 'kb_deadlift', name: '케틀벨 데드리프트', muscle: '하체', equip: '케틀벨', type: 'reps', reps: 12, sub: ['hams', 'glutes'], tip: '케틀벨을 발 사이에 두고 엉덩이를 뒤로 빼며 잡아요. 등을 곧게 편 채 엉덩이를 조이며 일어서고, 힙힌지 자세로 천천히 내립니다.' },
  { id: 'band_squat', name: '밴드 스쿼트', muscle: '하체', equip: '밴드', type: 'reps', reps: 15, sub: ['quads', 'glutes'], tip: '밴드를 발 아래에 깔고 양끝을 어깨에 걸어요. 무릎을 바깥으로 밀며 앉았다가 엉덩이를 조이며 일어납니다. 일어설 때 밴드 장력이 가장 세게 느껴져요.' },
  { id: 'bench_step_up', name: '벤치 스텝업', muscle: '하체', equip: '벤치', type: 'reps', reps: 10, sub: ['quads', 'glutes'], tip: '벤치 위에 한 발을 올리고 그 발로 밀어 올라요. 반대 발은 살짝만 올렸다가 천천히 내립니다. 벤치가 흔들리지 않는지 먼저 확인하고 좌우 번갈아 진행하세요.' },
  { id: 'bench_hip_thrust', name: '벤치 힙 쓰러스트', muscle: '하체', equip: '벤치', type: 'reps', reps: 12, sub: ['glutes'], tip: '등 상부를 벤치 끝에 걸치고 무릎을 세워요. 엉덩이를 1초간 꽉 조이며 골반을 위로 밀어 올렸다가 천천히 내립니다. 턱은 살짝 당겨 목이 젖혀지지 않게.' },
  { id: 'bench_bulgarian_split_squat', name: '벤치 불가리안 스플릿 스쿼트', muscle: '하체', equip: '벤치', type: 'reps', reps: 10, sub: ['glutes', 'quads'], tip: '뒤 발등을 벤치에 올리고 앞다리로 앉아요. 상체를 살짝 숙여 엉덩이와 허벅지 앞을 함께 씁니다. 균형이 어려우면 한 손을 벽에 짚으세요.' },

  { id: 'hanging_knee_raise', name: '행잉 니 레이즈', muscle: '코어', equip: '치닝디핑', type: 'reps', reps: 12, sub: ['abs_low'], tip: '바에 매달려 어깨를 살짝 조이고 다리를 모아요. 배에 힘을 주며 무릎을 가슴 쪽으로 끌어올렸다가 반동 없이 천천히 내립니다.' },
  { id: 'hanging_leg_raise', name: '행잉 레그 레이즈', muscle: '코어', equip: '치닝디핑', type: 'reps', reps: 10, sub: ['abs_low'], tip: '바에 매달려 다리를 곧게 펴요. 허리가 굽지 않게 배에 힘을 주며 다리를 수평 이상으로 올렸다가 천천히 내립니다. 흔들림이 크면 니 레이즈부터.' },
  { id: 'plank', name: '플랭크', muscle: '코어', equip: '맨몸', type: 'time', reps: 45, sub: ['abs_up'], tip: '팔꿈치를 어깨 바로 아래에 대고 머리부터 발끝까지 일직선을 만들어요. 엉덩이가 올라가거나 처지지 않게 배에 힘을 주고 45초간 버팁니다.' },
  { id: 'dead_bug', name: '데드버그', muscle: '코어', equip: '맨몸', type: 'reps', reps: 12, sub: ['abs_up'], tip: '등을 바닥에 대고 팔과 다리를 들어요. 반대쪽 팔과 다리를 천천히 뻗으며 숨을 내쉬고, 허리가 바닥에서 뜨지 않게 합니다.' },
  { id: 'mountain_climber', name: '마운틴 클라이머', muscle: '코어', equip: '맨몸', type: 'time', reps: 30, sub: ['abs_up', 'full'], tip: '푸시업 자세에서 무릎을 가슴 쪽으로 번갈아 당겨요. 엉덩이가 들리지 않게 배에 힘을 유지하며 30초간 빠르게 진행합니다.' },
  { id: 'db_russian_twist', name: '러시안 트위스트', muscle: '코어', equip: '덤벨', type: 'reps', reps: 12, sub: ['obliques'], tip: '바닥에 앉아 무릎을 굽히고 덤벨을 양손으로 가슴 앞에 모아요. 상체를 살짝 뒤로 기울인 채 몸통을 좌우로 번갈아 돌립니다.' },
  { id: 'leg_raise', name: '레그 레이즈', muscle: '코어', equip: '맨몸', type: 'reps', reps: 12, sub: ['abs_low'], tip: '등을 바닥에 대고 다리를 곧게 들어요. 허리가 뜨지 않게 배에 힘을 주며 다리를 천천히 내렸다가 다시 올립니다.' },
  { id: 'side_plank', name: '사이드 플랭크', muscle: '코어', equip: '맨몸', type: 'time', reps: 30, sub: ['obliques'], tip: '옆으로 누워 팔꿈치를 어깨 아래에 대요. 몸을 일직선으로 들어 올려 30초간 버틴 뒤 반대쪽도 같게 합니다.' },
  { id: 'crunch', name: '크런치', muscle: '코어', equip: '맨몸', type: 'reps', reps: 15, sub: ['abs_up'], tip: '등을 바닥에 대고 무릎을 세워요. 배에 힘을 주며 날개뼈까지만 상체를 말아 올려 1초 버틴 뒤 천천히 내립니다. 목을 당기지 마세요.' },
  { id: 'db_crunch', name: '덤벨 크런치', muscle: '코어', equip: '덤벨', type: 'reps', reps: 12, sub: ['abs_up'], tip: '덤벨 하나를 가슴 위에 들고 무릎을 세운 채 누워요. 덤벨 무게를 버티며 상체를 말아 올려 상복근을 조였다가 천천히 내립니다.' },
  { id: 'reverse_crunch', name: '리버스 크런치', muscle: '코어', equip: '맨몸', type: 'reps', reps: 12, sub: ['abs_low'], tip: '등을 대고 누워 무릎을 90도로 굽혀요. 골반을 말아 올리며 무릎을 가슴 쪽으로 당겼다가 천천히 내립니다. 반동 없이 진행하세요.' },
  { id: 'db_side_bend', name: '덤벨 사이드 벤드', muscle: '코어', equip: '덤벨', type: 'reps', reps: 12, sub: ['obliques'], tip: '덤벨 하나를 한 손에 들고 서요. 상체를 든 쪽으로 굽혔다가 반대쪽 옆구리를 조이며 돌아옵니다. 골반은 움직이지 않게 고정하세요.' },
  { id: 'bicycle_crunch', name: '바이시클 크런치', muscle: '코어', equip: '맨몸', type: 'reps', reps: 14, sub: ['abs_up', 'obliques'], tip: '누워서 반대쪽 팔꿈치와 무릎을 번갈아 가까이 붙여요. 몸통을 비틀며 복사근과 상복근을 함께 씁니다. 천천히 번갈아 진행하세요.' },
  { id: 'bar_knee_raise', name: '풀업바 행잉 니 레이즈', muscle: '코어', equip: '풀업바', type: 'reps', reps: 12, sub: ['abs_low'], tip: '바에 매달려 어깨를 살짝 조이고 다리를 모아요. 배에 힘을 주며 무릎을 가슴 쪽으로 끌어올렸다가 반동 없이 천천히 내립니다.' },
  { id: 'bar_leg_raise', name: '풀업바 행잉 레그 레이즈', muscle: '코어', equip: '풀업바', type: 'reps', reps: 10, sub: ['abs_low'], tip: '바에 매달려 다리를 곧게 펴요. 허리가 굽지 않게 배에 힘을 주며 다리를 수평 이상으로 올렸다가 천천히 내립니다. 흔들림이 크면 니 레이즈부터.' },

  { id: 'burpee', name: '버피', muscle: '전신', equip: '맨몸', type: 'reps', reps: 10, sub: ['full'], tip: '서 있다가 손을 바닥에 짚고 다리를 뒤로 뻗어 푸시업 자세를 만들어요. 다시 다리를 당겨 일어나며 가볍게 점프합니다. 동작은 빠르게, 숨은 리듬 있게.' },
  { id: 'jumping_jack', name: '점핑잭', muscle: '전신', equip: '맨몸', type: 'reps', reps: 30, sub: ['full'], tip: '팔을 벌리며 뛰어올라 양발을 어깨너비보다 넓게 벌리고, 다시 모으며 팔을 내려요. 무릎에 충격이 오면 한 발씩 번갈아 해도 좋습니다.' },
  { id: 'db_thruster', name: '덤벨 쓰러스터', muscle: '전신', equip: '덤벨', type: 'reps', reps: 10, sub: ['full', 'quads', 'front_delt'], tip: '덤벨을 어깨에 올리고 앉아요. 숨을 내쉬며 일어나면서 덤벨을 머리 위로 밀어 올리고, 다시 어깨로 내리며 앉습니다.' },
  { id: 'high_knees', name: '제자리 높은 무릎', muscle: '전신', equip: '맨몸', type: 'time', reps: 30, sub: ['full'], tip: '제자리에서 무릎을 허리 높이까지 번갈아 들어요. 팔을 자연스럽게 흔들며 30초간 리듬을 유지합니다.' },
  { id: 'db_swing', name: '덤벨 스윙', muscle: '전신', equip: '덤벨', type: 'reps', reps: 15, sub: ['full', 'glutes', 'hams'], tip: '덤벨을 양손으로 잡고 엉덩이를 뒤로 빼며 접었다가, 엉덩이를 앞으로 밀며 가슴 높이까지 흔들어 올려요. 팔로 들지 말고 엉덩이 힘으로.' },
  { id: 'shadow_boxing', name: '제자리 복싱', muscle: '전신', equip: '맨몸', type: 'time', reps: 30, sub: ['full'], tip: '제자리에서 잽과 스트레이트를 번갈아 빠르게 냅니다. 무릎을 살짝 굽히고 발은 계속 리듬 있게 움직이며 30초간 심박을 올려요.' },
  { id: 'kb_swing', name: '케틀벨 스윙', muscle: '전신', equip: '케틀벨', type: 'reps', reps: 15, sub: ['full', 'glutes', 'hams'], tip: '케틀벨을 양손으로 잡고 엉덩이를 뒤로 빼며 접었다가, 엉덩이를 앞으로 밀며 가슴 높이까지 흔들어 올려요. 팔로 들지 말고 엉덩이 힘으로, 등은 곧게.' },
  { id: 'kb_turkish_getup', name: '케틀벨 터키시 겟업', muscle: '전신', equip: '케틀벨', type: 'reps', reps: 6, sub: ['full', 'abs_up'], tip: '누운 자세에서 케틀벨을 한 손으로 머리 위에 들어요. 시선은 케틀벨에 두고 팔꿈치·손·무릎을 거쳐 천천히 일어나고, 같은 순서로 거꾸로 내려옵니다. 가벼운 무게로 천천히.' },

];

/* 유튜브 자세 영상 직링크: 정적 HTML #ytBank의 <a href>와 같은 문자열을 그대로 쓴다 (동적 조합·새 창 여는 속성 없음) */
var YT_HREFS = {
  'pushup': 'https://www.youtube.com/watch?v=IGA9a1RVScU',
  'knee_pushup': 'https://www.youtube.com/watch?v=AZlziJ9Y2qw',
  'wide_pushup': 'https://www.youtube.com/watch?v=rr6eFNNDQdU',
  'incline_pushup': 'https://www.youtube.com/watch?v=3WUUeM07i_Q',
  'db_floor_press': 'https://www.youtube.com/watch?v=Bx4QPVH-J1g',
  'dips': 'https://www.youtube.com/watch?v=pQSfXvaQGas',
  'db_incline_press': 'https://www.youtube.com/watch?v=1yD9EsT-0Ek',
  'decline_pushup': 'https://www.youtube.com/shorts/7a0sQBLvPT0',
  'db_squeeze_press': 'https://www.youtube.com/watch?v=G2j_lJf6ljk',
  'pullup': 'https://www.youtube.com/watch?v=nWhS28U6bCY',
  'chinup': 'https://www.youtube.com/watch?v=tdsTz09ffbY',
  'neg_pullup': 'https://www.youtube.com/watch?v=gbPURTSxQLY',
  'db_one_arm_row': 'https://www.youtube.com/watch?v=r7DiWCRhr1k',
  'db_bent_row': 'https://www.youtube.com/watch?v=mqw8Zqj687Q',
  'db_reverse_fly': 'https://www.youtube.com/watch?v=vGIY3D9digk',
  'towel_pulldown': 'https://www.youtube.com/watch?v=L-2kwLbvTQo',
  'superman_hold': 'https://www.youtube.com/watch?v=dA8Kf8uRSCc',
  'db_pullover': 'https://www.youtube.com/watch?v=Qc4L9I3pHnw',
  'wide_pullup': 'https://www.youtube.com/watch?v=IK3sH7wOAWE',
  'inverted_row': 'https://www.youtube.com/watch?v=tImomBJFc28',
  'db_shrug': 'https://www.youtube.com/watch?v=rYDyCcZ1ZXY',
  'db_shoulder_press': 'https://www.youtube.com/watch?v=DPdRXMq_JVc',
  'db_lateral_raise': 'https://www.youtube.com/watch?v=YdhHnZxcpgY',
  'db_front_raise': 'https://www.youtube.com/watch?v=CH9JzDStL3U',
  'pike_pushup': 'https://www.youtube.com/watch?v=rWnpH-RGdmA',
  'db_arnold_press': 'https://www.youtube.com/watch?v=q2gPwSHL4oo',
  'db_upright_row': 'https://www.youtube.com/shorts/CgAdfBs9JfA',
  'db_bent_over_raise': 'https://www.youtube.com/watch?v=gCU0mbOZnXw',
  'chair_dips': 'https://www.youtube.com/shorts/jDafIn0WMUw',
  'db_triceps_ext': 'https://www.youtube.com/watch?v=4OCln88RJgo',
  'db_bicep_curl': 'https://www.youtube.com/watch?v=cBSD6mQIPQk',
  'db_hammer_curl': 'https://www.youtube.com/watch?v=NyW2fT2gQhM',
  'diamond_pushup': 'https://www.youtube.com/watch?v=t2cR426fFx0',
  'db_kickback': 'https://www.youtube.com/watch?v=AbOUz070DC4',
  'db_concentration_curl': 'https://www.youtube.com/watch?v=MIUpKq9p2oA',
  'db_wrist_curl': 'https://www.youtube.com/watch?v=xY8c6LcLRao',
  'dead_hang': 'https://www.youtube.com/watch?v=6w0d3mfz25o',
  'gripper_squeeze': 'https://www.youtube.com/watch?v=yFeHEmjOFro',
  'gripper_hold': 'https://www.youtube.com/watch?v=Zw-7zAWNTGs',
  'gripper_neg': 'https://www.youtube.com/watch?v=OOVkdSie08A',
  'db_goblet_squat': 'https://www.youtube.com/shorts/0OWbS1WiUGU',
  'db_lunge': 'https://www.youtube.com/watch?v=6GThqmUpM8E',
  'db_rdl': 'https://www.youtube.com/watch?v=hQgFixeXdZo',
  'glute_bridge': 'https://www.youtube.com/watch?v=PhTDzR0TpZs',
  'calf_raise': 'https://www.youtube.com/watch?v=qHC8Ai9zC-Q',
  'bodyweight_squat': 'https://www.youtube.com/watch?v=PlDqgNcJJ2U',
  'wall_sit': 'https://www.youtube.com/watch?v=XULOKw4E4P4',
  'db_bulgarian_split_squat': 'https://www.youtube.com/watch?v=vLuhN_glFZ8',
  'db_hip_thrust': 'https://www.youtube.com/watch?v=29OfN4ztW_g',
  'db_sumo_squat': 'https://www.youtube.com/watch?v=upOhWu7YsrM',
  'db_step_up': 'https://www.youtube.com/watch?v=DxUNi119Qzs',
  'single_leg_rdl': 'https://www.youtube.com/watch?v=ERiup8Ag3yc',
  'single_calf_raise': 'https://www.youtube.com/watch?v=qPd73snQfUs',
  'hanging_knee_raise': 'https://www.youtube.com/watch?v=iC_fu-XjNPo',
  'hanging_leg_raise': 'https://www.youtube.com/watch?v=tPJTfJGHE6s',
  'plank': 'https://www.youtube.com/watch?v=Zq8nRY9P_cM',
  'dead_bug': 'https://www.youtube.com/watch?v=eN2LaBLts7s',
  'mountain_climber': 'https://www.youtube.com/watch?v=FscNBbxpu58',
  'db_russian_twist': 'https://www.youtube.com/watch?v=itL2xqQYlgk',
  'leg_raise': 'https://www.youtube.com/watch?v=fbGDQGHxvHk',
  'side_plank': 'https://www.youtube.com/watch?v=9dNL_mtObGQ',
  'crunch': 'https://www.youtube.com/watch?v=MCeNJ5Mgx4A',
  'db_crunch': 'https://www.youtube.com/watch?v=GnOtkztXWQs',
  'reverse_crunch': 'https://www.youtube.com/watch?v=f1KNK313cZQ',
  'db_side_bend': 'https://www.youtube.com/watch?v=44DazvtgpGE',
  'bicycle_crunch': 'https://www.youtube.com/watch?v=1we3bh9uhqY',
  'burpee': 'https://www.youtube.com/watch?v=qLBImHhCXSw',
  'jumping_jack': 'https://www.youtube.com/watch?v=MY6sCxMq5Zk',
  'db_thruster': 'https://www.youtube.com/watch?v=LA885CMp1yw',
  'high_knees': 'https://www.youtube.com/watch?v=82pdtHaANGk',
  'db_swing': 'https://www.youtube.com/watch?v=PVNB0RN5XHU',
  'shadow_boxing': 'https://www.youtube.com/watch?v=wWsKb-39Aek'
};
var YT_SEARCH_HREF = 'https://www.youtube.com/';
function ytBtnHTML(ex) {
  var href = ex ? YT_HREFS[ex.id] : null;
  if (href) {
    var label = href.indexOf('search_query=') > 0 ? '유튜브에서 자세 검색' : '자세 영상 바로 보기';
    return '<a href="' + href + '" class="ytbtn" data-yt="' + esc(ex.id) + '">' + label + icon('ext', 14) + '</a>';
  }
  return '<a href="' + YT_SEARCH_HREF + '" class="ytbtn" data-yt="search">유튜브에서 검색하기' + icon('ext', 14) + '</a>' +
    '<p class="ythint">자세 영상이 아직 없어요. 유튜브에서 운동 이름을 그대로 검색해 보세요.</p>';
}
function artTipHTML(ex) {
  /* 제외 버튼은 카드 하단 exfoot의 '영구 제외' 하나로만 둔다 (상세 패널 중복 제거) */
  return '<p class="tip">' + esc(ex.tip) + '</p>' + ytBtnHTML(ex);
}
function equipTag(eq) {
  return '<span class="tag' + (eq === '악력기' ? ' eq-grip' : '') + '">' + esc(eq) + '</span>';
}

/* ---------- 기본 루틴 4개 (7.5kg×2 덤벨 + 치닝디핑 맞춤) ---------- */
var DEFAULT_ROUTINES = [
  { id: 'r_push', name: '상체 밀기', builtin: true, items: [
    { ex: 'dips', sets: 3, reps: 8 },
    { ex: 'pushup', sets: 3, reps: 15 },
    { ex: 'db_floor_press', sets: 3, reps: 12 },
    { ex: 'db_shoulder_press', sets: 3, reps: 10 },
    { ex: 'db_lateral_raise', sets: 3, reps: 12 },
    { ex: 'db_triceps_ext', sets: 3, reps: 12 }
  ]},
  { id: 'r_pull', name: '상체 당기기', builtin: true, items: [
    { ex: 'pullup', sets: 3, reps: 6 },
    { ex: 'chinup', sets: 3, reps: 6 },
    { ex: 'db_one_arm_row', sets: 3, reps: 12 },
    { ex: 'db_reverse_fly', sets: 3, reps: 12 },
    { ex: 'db_bicep_curl', sets: 3, reps: 12 },
    { ex: 'db_hammer_curl', sets: 3, reps: 12 }
  ]},
  { id: 'r_legs', name: '하체 & 코어', builtin: true, items: [
    { ex: 'db_goblet_squat', sets: 3, reps: 15 },
    { ex: 'db_lunge', sets: 3, reps: 10 },
    { ex: 'db_rdl', sets: 3, reps: 12 },
    { ex: 'hanging_knee_raise', sets: 3, reps: 12 },
    { ex: 'calf_raise', sets: 3, reps: 15 },
    { ex: 'plank', sets: 3, reps: 45 }
  ]},
  { id: 'r_full', name: '전신 20분', builtin: true, items: [
    { ex: 'pullup', sets: 3, reps: 5 },
    { ex: 'dips', sets: 3, reps: 8 },
    { ex: 'db_goblet_squat', sets: 3, reps: 12 },
    { ex: 'pushup', sets: 3, reps: 12 },
    { ex: 'hanging_knee_raise', sets: 3, reps: 12 },
    { ex: 'mountain_climber', sets: 3, reps: 30 }
  ]}
];

/* ---------- 맞춤 설계: 세부 부위 분류 ---------- */
var SUB_GROUPS = [
  { region: '가슴', items: [
    { id: 'chest_up', label: '가슴 상부' },
    { id: 'chest_all', label: '가슴 전체' },
    { id: 'chest_low', label: '가슴 하부' }
  ]},
  { region: '등', items: [
    { id: 'lat', label: '광배 (넓이)' },
    { id: 'mid_back', label: '등 중앙/두께' },
    { id: 'trap', label: '승모근' }
  ]},
  { region: '어깨', items: [
    { id: 'front_delt', label: '전면 어깨' },
    { id: 'side_delt', label: '측면 어깨 (어깨깡패)' },
    { id: 'rear_delt', label: '후면 어깨' }
  ]},
  { region: '팔', items: [
    { id: 'biceps', label: '이두' },
    { id: 'triceps', label: '삼두' },
    { id: 'forearm', label: '전완근' }
  ]},
  { region: '하체', items: [
    { id: 'quads', label: '허벅지 앞 (대퇴사두)' },
    { id: 'hams', label: '허벅지 뒤 (햄스트링)' },
    { id: 'glutes', label: '엉덩이 (둔근)' },
    { id: 'calves', label: '종아리' }
  ]},
  { region: '코어', items: [
    { id: 'abs_up', label: '상복근' },
    { id: 'abs_low', label: '하복근' },
    { id: 'obliques', label: '옆구리 (복사근)' }
  ]}
];
var SUB_REGION = { full: '전신' };
var SUB_LABEL = { full: '전신' };
SUB_GROUPS.forEach(function (g) {
  g.items.forEach(function (it) { SUB_REGION[it.id] = g.region; SUB_LABEL[it.id] = it.label; });
});

var CUT_AREAS = [
  { id: 'belly_up', label: '윗배', fins: ['crunch', 'db_crunch', 'mountain_climber'] },
  { id: 'belly_low', label: '아랫배', fins: ['hanging_knee_raise', 'hanging_leg_raise', 'reverse_crunch', 'leg_raise'] },
  { id: 'love_handle', label: '옆구리 (러브핸들)', fins: ['db_russian_twist', 'side_plank', 'db_side_bend'] },
  { id: 'arm_fat', label: '팔뚝', fins: ['db_kickback', 'diamond_pushup', 'chair_dips'] },
  { id: 'thigh_fat', label: '허벅지 안쪽/전체', fins: ['db_sumo_squat', 'wall_sit', 'bodyweight_squat'] },
  { id: 'back_fat', label: '등살/겨드랑이', fins: ['db_bent_over_raise', 'db_reverse_fly', 'superman_hold'] },
  { id: 'full_fat', label: '전신 체지방', fins: ['burpee', 'mountain_climber', 'jumping_jack', 'high_knees', 'shadow_boxing'] }
];

var GOAL_DAYS = [3, 4, 5];
var GOAL_MINS = [25, 40, 55];
var GOAL_LEVELS = ['입문', '중급', '빡세게'];

var SPLITS = {
  3: [
    { name: '밀기 (가슴·어깨·삼두)', parts: [{ region: '가슴' }, { region: '어깨', subs: ['front_delt', 'side_delt'] }, { region: '팔', subs: ['triceps'] }] },
    { name: '당기기 (등·후면어깨·이두)', parts: [{ region: '등' }, { region: '어깨', subs: ['rear_delt'] }, { region: '팔', subs: ['biceps', 'forearm'] }] },
    { name: '하체·코어', parts: [{ region: '하체' }, { region: '코어' }] }
  ],
  4: [
    { name: '가슴·삼두', parts: [{ region: '가슴' }, { region: '팔', subs: ['triceps'] }] },
    { name: '등·이두', parts: [{ region: '등' }, { region: '어깨', subs: ['rear_delt'] }, { region: '팔', subs: ['biceps', 'forearm'] }] },
    { name: '하체', parts: [{ region: '하체' }] },
    { name: '어깨·코어', parts: [{ region: '어깨', subs: ['front_delt', 'side_delt'] }, { region: '코어' }] }
  ],
  5: [
    { name: '가슴', parts: [{ region: '가슴' }] },
    { name: '등', parts: [{ region: '등' }] },
    { name: '어깨·팔', parts: [{ region: '어깨' }, { region: '팔' }] },
    { name: '하체', parts: [{ region: '하체' }] },
    { name: '코어·컨디셔닝', parts: [{ region: '코어' }, { region: '전신' }] }
  ]
};

/* ---------- 작은 순수 도우미 ---------- */
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h > 0) return h + ':' + pad2(m) + ':' + pad2(s);
  return pad2(m) + ':' + pad2(s);
}
function fmtMinute(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  if (sec < 60) return sec + '초';
  if (sec < 3600) return Math.max(1, Math.round(sec / 60)) + '분';
  var h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h + '시간' + (m ? ' ' + m + '분' : '');
}
function comma(n) {
  var s = String(Math.round(Number(n) || 0));
  var neg = s.charAt(0) === '-';
  if (neg) s = s.slice(1);
  var out = '';
  while (s.length > 3) { out = ',' + s.slice(-3) + out; s = s.slice(0, -3); }
  return (neg ? '-' : '') + s + out;
}
function fmtNum(n) {
  var v = Number(n);
  if (isNaN(v)) return '0';
  v = Math.round(v * 100) / 100;
  return String(v);
}
function clampInt(v, lo, hi, dflt) {
  var n = parseInt(v, 10);
  if (isNaN(n)) return dflt;
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}
function muscleColor(m) { return MUSCLE_COLOR[m] || '#94a1b3'; }
function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
function weekStart(d) {
  var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var dow = (x.getDay() + 6) % 7; /* 월요일 = 0 */
  x.setDate(x.getDate() - dow);
  return x;
}
function fmtDate(ts) {
  var d = new Date(ts);
  var wd = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
  return (d.getMonth() + 1) + '.' + d.getDate() + ' (' + wd + ')';
}

/* ---------- 맞춤 설계: 세부 부위별 루틴 생성기 (순수 로직) ---------- */
/* ---------- 맞춤 설계: 세부 부위별 루틴 생성기 ---------- */
function subLabel(id) { return SUB_LABEL[id] || id; }
function subOf(ex) { return (ex && ex.sub) || []; }
function hasAnySub(ex, list) {
  var s = subOf(ex);
  for (var i = 0; i < s.length; i++) if (list.indexOf(s[i]) >= 0) return true;
  return false;
}
function exHomeRegion(ex) { var s = subOf(ex); return s.length ? (SUB_REGION[s[0]] || ex.muscle) : ex.muscle; }
function partSubs(part) {
  if (part.subs) return part.subs;
  var out = [];
  SUB_GROUPS.forEach(function (g) {
    if (g.region === part.region) g.items.forEach(function (it) { out.push(it.id); });
  });
  if (part.region === '전신') out.push('full');
  return out;
}
function exMatchesPart(ex, part) {
  if (exHomeRegion(ex) !== part.region) return false;
  return hasAnySub(ex, partSubs(part));
}
function subOrder(id) {
  var n = 0;
  for (var i = 0; i < SUB_GROUPS.length; i++) {
    for (var j = 0; j < SUB_GROUPS[i].items.length; j++) {
      if (SUB_GROUPS[i].items[j].id === id) return n;
      n++;
    }
  }
  return 999;
}
function cutById(id) {
  for (var i = 0; i < CUT_AREAS.length; i++) if (CUT_AREAS[i].id === id) return CUT_AREAS[i];
  return null;
}
function cutLabel(id) { var a = cutById(id); return a ? a.label : id; }
function isBuildSubId(id) {
  for (var i = 0; i < SUB_GROUPS.length; i++) {
    for (var j = 0; j < SUB_GROUPS[i].items.length; j++) if (SUB_GROUPS[i].items[j].id === id) return true;
  }
  return false;
}
function defaultGoalState() {
  return { build: [], cut: [], days: 3, mins: 40, level: '중급', plan: null };
}
function goalPlanRest(goal) {
  var build = goal.build || [], cut = goal.cut || [];
  var cutHeavy = cut.indexOf('full_fat') >= 0 || cut.length >= 3;
  var rest = goal.level === '빡세게' ? 90 : 60;
  if (build.length && !cutHeavy) rest = goal.level === '입문' ? 60 : (goal.level === '중급' ? 75 : 90);
  if (cut.length) rest = cutHeavy ? 45 : (build.length ? 60 : 45);
  return rest;
}
function goalMainCount(mins, days) {
  if (mins === 25) return days <= 3 ? 5 : 4;
  if (mins === 40) return days <= 3 ? 7 : 6;
  return days <= 3 ? 9 : 8;
}
function goalBaseSets(level) { return level === '입문' ? 2 : 3; }
function goalFinishSets(level) { return level === '입문' ? 2 : 3; }
function buildFinisherQueue(cut) {
  var q = [];
  cut.forEach(function (id) {
    var area = cutById(id);
    if (!area) return;
    area.fins.forEach(function (exId) { var fx = exById(exId); if (fx && exerciseAvailable(fx) && !isExcluded(exId) && q.indexOf(exId) < 0) q.push(exId); });
  });
  return q;
}
/* 같은 조건이면 항상 같은 루틴이 나오는 결정적 생성기 (랜덤 없음) */
function generatePlan(goal) {
  var build = (goal.build || []).filter(isBuildSubId);
  var cut = (goal.cut || []).filter(function (id) { return !!cutById(id); });
  var g = {
    build: build, cut: cut,
    days: GOAL_DAYS.indexOf(goal.days) >= 0 ? goal.days : 3,
    mins: GOAL_MINS.indexOf(goal.mins) >= 0 ? goal.mins : 40,
    level: GOAL_LEVELS.indexOf(goal.level) >= 0 ? goal.level : '중급'
  };
  var tpl = SPLITS[g.days];
  var cutHeavy = g.cut.indexOf('full_fat') >= 0 || g.cut.length >= 3;
  var restSec = goalPlanRest(g);
  var baseSets = goalBaseSets(g.level);
  var finSets = goalFinishSets(g.level);
  var mainN = goalMainCount(g.mins, g.days);
  var finPerDay = g.cut.length ? (cutHeavy ? 2 : 1) : 0;
  var finQ = buildFinisherQueue(g.cut);
  var dayList = [];
  tpl.forEach(function (t, di) {
    var pool = EXERCISES.filter(function (ex) {
      if (!exerciseAvailable(ex)) return false;
      if (isExcluded(ex.id)) return false;
      for (var pi = 0; pi < t.parts.length; pi++) if (exMatchesPart(ex, t.parts[pi])) return true;
      return false;
    });
    var chosen = [], chosenIds = {}, focusIds = [];
    var remaining = [];
    pool.forEach(function (ex) {
      subOf(ex).forEach(function (s) {
        if (g.build.indexOf(s) >= 0 && remaining.indexOf(s) < 0 && focusIds.indexOf(s) < 0) remaining.push(s);
      });
    });
    remaining.sort(function (a, b) { return subOrder(a) - subOrder(b); });
    /* 1) 고른 키우기 부위를 운동으로 먼저 덮는다 */
    while (remaining.length && chosen.length < mainN) {
      var best = null, bestScore = 0;
      pool.forEach(function (ex) {
        if (chosenIds[ex.id]) return;
        var sc = 0;
        subOf(ex).forEach(function (s) { if (remaining.indexOf(s) >= 0) sc++; });
        if (sc > bestScore) { best = ex; bestScore = sc; }
      });
      if (!best) break;
      chosen.push({ ex: best, sets: baseSets + 1, reps: best.reps, role: 'focus' });
      chosenIds[best.id] = 1;
      remaining = remaining.filter(function (s) { return subOf(best).indexOf(s) < 0; });
    }
    /* 2) 같은 부위 운동을 집중 상한까지 앞쪽에 채운다 */
    var focusCap = Math.min(mainN, Math.max(chosen.length, Math.ceil(mainN * 0.7)));
    pool.forEach(function (ex) {
      if (chosenIds[ex.id] || chosen.length >= focusCap) return;
      if (!hasAnySub(ex, g.build)) return;
      chosen.push({ ex: ex, sets: baseSets + 1, reps: ex.reps, role: 'focus' });
      chosenIds[ex.id] = 1;
    });
    /* 3) 나머지는 파트별 라운드 로빈으로 균형 있게 */
    var buckets = t.parts.map(function (p) {
      return pool.filter(function (ex) { return exMatchesPart(ex, p) && !chosenIds[ex.id]; });
    });
    var ptrs = t.parts.map(function () { return 0; });
    while (chosen.length < mainN) {
      var added = false;
      for (var pi2 = 0; pi2 < t.parts.length; pi2++) {
        while (ptrs[pi2] < buckets[pi2].length && chosenIds[buckets[pi2][ptrs[pi2]].id]) ptrs[pi2]++;
        if (ptrs[pi2] < buckets[pi2].length) {
          var fex = buckets[pi2][ptrs[pi2]++];
          chosen.push({ ex: fex, sets: baseSets, reps: fex.reps, role: 'main' });
          chosenIds[fex.id] = 1;
          added = true;
          if (chosen.length >= mainN) break;
        }
      }
      if (!added) break;
    }
    chosen.forEach(function (c) {
      if (c.role !== 'focus') return;
      subOf(c.ex).forEach(function (s) {
        if (g.build.indexOf(s) >= 0 && focusIds.indexOf(s) < 0) focusIds.push(s);
      });
    });
    focusIds.sort(function (a, b) { return subOrder(a) - subOrder(b); });
    /* 4) 빼기 마무리: 탄력·고밀도 운동을 하루 1~2개씩 순환 */
    for (var k = 0; k < finPerDay && finQ.length; k++) {
      var fid = finQ[(di * finPerDay + k) % finQ.length];
      if (chosenIds[fid]) continue;
      var fEx = exById(fid);
      if (!fEx) continue;
      chosen.push({ ex: fEx, sets: finSets, reps: fEx.reps, role: 'finish' });
      chosenIds[fid] = 1;
    }
    var totalSets = 0;
    chosen.forEach(function (c) { totalSets += c.sets; });
    var estMin = totalSets ? Math.max(5, Math.round(totalSets * (40 + restSec) / 60)) : 0;
    dayList.push({
      name: (di + 1) + '일차 · ' + t.name,
      focus: focusIds,
      items: chosen.map(function (c) { return { ex: c.ex.id, sets: c.sets, reps: c.reps, role: c.role }; }),
      totalSets: totalSets,
      estMin: estMin,
      excludedEmpty: chosen.length === 0
    });
  });
  return {
    v: 1, build: g.build, cut: g.cut, days: g.days, mins: g.mins, level: g.level,
    restSec: restSec, cutHeavy: cutHeavy, mainCount: mainN, finPerDay: finPerDay, dayList: dayList,
    excluded: state.excluded.slice()
  };
}
function goalToggleArr(arr, v) {
  var i = arr.indexOf(v);
  if (i >= 0) arr.splice(i, 1); else arr.push(v);
}

function sanitizeGoal(o) {
  var g = defaultGoalState();
  if (!o || typeof o !== 'object') return g;
  if (Array.isArray(o.build)) o.build.forEach(function (id) { if (isBuildSubId(id) && g.build.indexOf(id) < 0) g.build.push(id); });
  if (Array.isArray(o.cut)) o.cut.forEach(function (id) { if (cutById(id) && g.cut.indexOf(id) < 0) g.cut.push(id); });
  if (GOAL_DAYS.indexOf(o.days) >= 0) g.days = o.days;
  if (GOAL_MINS.indexOf(o.mins) >= 0) g.mins = o.mins;
  if (GOAL_LEVELS.indexOf(o.level) >= 0) g.level = o.level;
  if (o.plan && typeof o.plan === 'object' && Array.isArray(o.plan.dayList) && o.plan.dayList.length) {
    var ok = GOAL_DAYS.indexOf(o.plan.days) >= 0 && GOAL_MINS.indexOf(o.plan.mins) >= 0
      && GOAL_LEVELS.indexOf(o.plan.level) >= 0 && typeof o.plan.restSec === 'number' && Array.isArray(o.plan.build) && Array.isArray(o.plan.cut);
    if (ok) {
      o.plan.dayList.forEach(function (d) {
        if (!d || typeof d.name !== 'string' || !Array.isArray(d.items)) ok = false;
        else if (!d.items.length && !d.excludedEmpty) ok = false;
      });
    }
    if (ok) g.plan = o.plan;
  }
  return g;
}

/* ---------- 맞춤 플랜 날짜 ↔ 루틴 id ---------- */
function planDayIndexFromId(id) {
  var m = /^gp_(\d+)$/.exec(String(id || ''));
  if (!m) return -1;
  return parseInt(m[1], 10) - 1;
}
function planDayIdFor(idx) { return 'gp_' + (idx + 1); }
function planDayRoutine(plan, idx) {
  var d = plan && plan.dayList ? plan.dayList[idx] : null;
  if (!d) return null;
  return {
    id: planDayIdFor(idx), name: d.name, planDay: true,
    items: d.items.map(function (it) { return { ex: it.ex, sets: it.sets, reps: it.reps }; })
  };
}

/* ---------- 미니앱 '홈트 플랜'에 저장해 둔 사용자 기본값 (그대로 보존) ----------
 * 미니앱 state(2ce81bd3-3318-409b-bb68-a8a54b19a7c9)의 세 값:
 *   hf_excluded ["incline_pushup","burpee"] · hf_rest_sec 45 · hf_goal(키우기 8 · 빼기 2 · 주 4일 · 25분 · 중급 · 4일 플랜).
 * 이 사이트의 localStorage에 해당 키가 없을 때만(첫 방문) 이 값으로 시작한다. 첫 로드에는 쓰지 않는다. */
var DEFAULT_SEED = {
  "excluded": [
    "incline_pushup",
    "burpee"
  ],
  "restSec": 45,
  "goal": {
    "build": [
      "chest_up",
      "chest_all",
      "chest_low",
      "side_delt",
      "biceps",
      "triceps",
      "forearm",
      "lat"
    ],
    "cut": [
      "belly_low",
      "full_fat"
    ],
    "days": 4,
    "mins": 25,
    "level": "중급",
    "plan": {
      "v": 1,
      "build": [
        "chest_up",
        "chest_all",
        "chest_low",
        "side_delt",
        "biceps",
        "triceps",
        "forearm",
        "lat"
      ],
      "cut": [
        "belly_low",
        "full_fat"
      ],
      "days": 4,
      "mins": 25,
      "level": "중급",
      "restSec": 45,
      "cutHeavy": true,
      "mainCount": 4,
      "finPerDay": 2,
      "dayList": [
        {
          "name": "1일차 · 가슴·삼두",
          "focus": [
            "chest_up",
            "chest_all",
            "chest_low",
            "triceps"
          ],
          "items": [
            {
              "ex": "dips",
              "sets": 4,
              "reps": 8,
              "role": "focus"
            },
            {
              "ex": "pushup",
              "sets": 4,
              "reps": 12,
              "role": "focus"
            },
            {
              "ex": "db_incline_press",
              "sets": 4,
              "reps": 12,
              "role": "focus"
            },
            {
              "ex": "knee_pushup",
              "sets": 3,
              "reps": 12,
              "role": "main"
            },
            {
              "ex": "hanging_knee_raise",
              "sets": 3,
              "reps": 12,
              "role": "finish"
            },
            {
              "ex": "hanging_leg_raise",
              "sets": 3,
              "reps": 10,
              "role": "finish"
            }
          ],
          "totalSets": 21,
          "estMin": 30,
          "excludedEmpty": false
        },
        {
          "name": "2일차 · 등·이두",
          "focus": [
            "lat",
            "biceps",
            "forearm"
          ],
          "items": [
            {
              "ex": "chinup",
              "sets": 4,
              "reps": 6,
              "role": "focus"
            },
            {
              "ex": "db_hammer_curl",
              "sets": 4,
              "reps": 12,
              "role": "focus"
            },
            {
              "ex": "pullup",
              "sets": 4,
              "reps": 6,
              "role": "focus"
            },
            {
              "ex": "neg_pullup",
              "sets": 3,
              "reps": 5,
              "role": "main"
            },
            {
              "ex": "reverse_crunch",
              "sets": 3,
              "reps": 12,
              "role": "finish"
            },
            {
              "ex": "leg_raise",
              "sets": 3,
              "reps": 12,
              "role": "finish"
            }
          ],
          "totalSets": 21,
          "estMin": 30,
          "excludedEmpty": false
        },
        {
          "name": "3일차 · 하체",
          "focus": [],
          "items": [
            {
              "ex": "db_goblet_squat",
              "sets": 3,
              "reps": 12,
              "role": "main"
            },
            {
              "ex": "db_lunge",
              "sets": 3,
              "reps": 10,
              "role": "main"
            },
            {
              "ex": "db_rdl",
              "sets": 3,
              "reps": 12,
              "role": "main"
            },
            {
              "ex": "glute_bridge",
              "sets": 3,
              "reps": 15,
              "role": "main"
            },
            {
              "ex": "mountain_climber",
              "sets": 3,
              "reps": 30,
              "role": "finish"
            },
            {
              "ex": "jumping_jack",
              "sets": 3,
              "reps": 30,
              "role": "finish"
            }
          ],
          "totalSets": 18,
          "estMin": 26,
          "excludedEmpty": false
        },
        {
          "name": "4일차 · 어깨·코어",
          "focus": [
            "side_delt",
            "triceps"
          ],
          "items": [
            {
              "ex": "db_shoulder_press",
              "sets": 4,
              "reps": 10,
              "role": "focus"
            },
            {
              "ex": "pike_pushup",
              "sets": 4,
              "reps": 10,
              "role": "focus"
            },
            {
              "ex": "db_lateral_raise",
              "sets": 4,
              "reps": 12,
              "role": "focus"
            },
            {
              "ex": "db_front_raise",
              "sets": 3,
              "reps": 12,
              "role": "main"
            },
            {
              "ex": "high_knees",
              "sets": 3,
              "reps": 30,
              "role": "finish"
            },
            {
              "ex": "shadow_boxing",
              "sets": 3,
              "reps": 30,
              "role": "finish"
            }
          ],
          "totalSets": 21,
          "estMin": 30,
          "excludedEmpty": false
        }
      ],
      "excluded": [
        "incline_pushup",
        "burpee"
      ]
    }
  }
};

/* ============================================================ JSON 백업 / 복원 (순수 로직)
 * - 내보내기: { app: 'JaeyunWorkout', schema: 1, exportedAt, data: { routines, customEx, excluded, goal, restSec, active, logs, prs, body, schedule, stretchEnabled, equipment } }
 * - 비밀 키·계정 정보·Firebase 설정은 들어가지 않는다.
 * - 가져오기: sanitizeSnapshot으로 모든 필드를 검증·보정해 잘못된 파일로도 앱이 깨지지 않는다. */

/* ============================================================ 기록 분석 (순수 로직)
 * 회복 추적 · 주간 볼륨 · 부위별 세트 분포 · 연속 운동일.
 * 전부 기존 운동 기록(logs)에서 파생 계산만 한다 — 새 저장 키·스키마 변경 없음.
 * log 형태: { ts, routine, dur, sets, vol, ex: [{ exId, name, muscle, equip, type, sets: [{w, r}] }] } */
var JWStats = (function () {
  var MUSCLE_LIST = ['가슴', '등', '어깨', '팔', '하체', '코어', '전신'];
  var HOUR = 3600000, DAY = 86400000;

  function logVol(l) {
    if (l && typeof l.vol === 'number' && isFinite(l.vol)) return l.vol;
    var v = 0;
    ((l && l.ex) || []).forEach(function (en) {
      (en.sets || []).forEach(function (st) { v += (Number(st.w) || 0) * (Number(st.r) || 0); });
    });
    return v;
  }
  function exSets(en) { return (en && Array.isArray(en.sets)) ? en.sets.length : 0; }

  /* 부위별 회복: 마지막으로 그 부위를 운동한 세션의 세트 수로 필요 회복 시간(48~72시간)을 정한다.
   * 4세트 이하 48시간, 세트가 늘수록 +3시간, 12세트 이상 72시간 상한. */
  function recoveryHours(sets) {
    var n = Number(sets) || 0;
    if (n <= 4) return 48;
    if (n >= 12) return 72;
    return 48 + (n - 4) * 3;
  }
  function recovery(logs, nowTs) {
    var now = Number(nowTs) || Date.now();
    var last = {}; /* muscle -> { ts, sets } */
    (Array.isArray(logs) ? logs : []).forEach(function (l) {
      if (!l || typeof l.ts !== 'number') return;
      var per = {};
      (l.ex || []).forEach(function (en) {
        if (!en || MUSCLE_LIST.indexOf(en.muscle) < 0) return;
        per[en.muscle] = (per[en.muscle] || 0) + exSets(en);
      });
      Object.keys(per).forEach(function (m) {
        if (!per[m]) return;
        if (!last[m] || l.ts > last[m].ts) last[m] = { ts: l.ts, sets: per[m] };
        else if (l.ts === last[m].ts) last[m].sets += per[m];
      });
    });
    return MUSCLE_LIST.map(function (m) {
      var rec = last[m];
      if (!rec) return { muscle: m, status: 'none', pct: 100, lastTs: 0, sets: 0, needHours: 0, remainHours: 0, elapsedHours: 0 };
      var need = recoveryHours(rec.sets);
      var elapsed = Math.max(0, (now - rec.ts) / HOUR);
      var pct = Math.min(100, Math.round(elapsed / need * 100));
      var remain = Math.max(0, Math.ceil(need - elapsed));
      return {
        muscle: m, status: pct >= 100 ? 'ready' : 'recovering', pct: pct,
        lastTs: rec.ts, sets: rec.sets, needHours: need, remainHours: remain,
        elapsedHours: Math.floor(elapsed)
      };
    });
  }

  /* 최근 N주(월요일 시작) 주간 볼륨·세트·횟수. 오래된 주부터 반환. */
  function weeklyVolume(logs, nowTs, weeks) {
    var n = Math.max(1, Math.min(26, parseInt(weeks, 10) || 8));
    var now = new Date(Number(nowTs) || Date.now());
    var thisMonday = weekStart(now).getTime();
    var out = [];
    for (var i = n - 1; i >= 0; i--) {
      var start = thisMonday - i * 7 * DAY;
      var d = new Date(start);
      out.push({ startTs: start, label: (d.getMonth() + 1) + '/' + d.getDate(), vol: 0, sets: 0, count: 0, current: i === 0 });
    }
    (Array.isArray(logs) ? logs : []).forEach(function (l) {
      if (!l || typeof l.ts !== 'number') return;
      var idx = Math.floor((weekStart(new Date(l.ts)).getTime() - out[0].startTs) / (7 * DAY));
      if (idx < 0 || idx >= n) return;
      out[idx].vol += logVol(l);
      out[idx].sets += Number(l.sets) || 0;
      out[idx].count += 1;
    });
    out.forEach(function (w) { w.vol = Math.round(w.vol); });
    return out;
  }

  /* 부위별 세트 분포 (sinceTs 이후만; 0이면 전체). 세트 많은 순. */
  function muscleDistribution(logs, sinceTs) {
    var since = Number(sinceTs) || 0;
    var per = {}, total = 0;
    MUSCLE_LIST.forEach(function (m) { per[m] = 0; });
    (Array.isArray(logs) ? logs : []).forEach(function (l) {
      if (!l || typeof l.ts !== 'number' || l.ts < since) return;
      (l.ex || []).forEach(function (en) {
        if (!en || MUSCLE_LIST.indexOf(en.muscle) < 0) return;
        var n = exSets(en);
        per[en.muscle] += n;
        total += n;
      });
    });
    var rows = MUSCLE_LIST.map(function (m) {
      return { muscle: m, sets: per[m], pct: total ? Math.round(per[m] / total * 100) : 0 };
    }).filter(function (r) { return r.sets > 0; });
    rows.sort(function (a, b) { return b.sets - a.sets; });
    return { total: total, rows: rows };
  }

  /* 연속 운동일: 오늘 운동했으면 오늘부터, 아니면 어제부터 거꾸로 센다. */
  function streakDays(logs, nowTs) {
    var days = {};
    (Array.isArray(logs) ? logs : []).forEach(function (l) {
      if (l && typeof l.ts === 'number') days[dateKey(new Date(l.ts))] = 1;
    });
    var cur = new Date(Number(nowTs) || Date.now());
    cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate());
    if (!days[dateKey(cur)]) cur.setDate(cur.getDate() - 1);
    var n = 0;
    while (days[dateKey(cur)]) { n++; cur.setDate(cur.getDate() - 1); }
    return n;
  }

  return {
    MUSCLE_LIST: MUSCLE_LIST, recoveryHours: recoveryHours, recovery: recovery,
    weeklyVolume: weeklyVolume, muscleDistribution: muscleDistribution, streakDays: streakDays
  };
})();

var JWBackup = (function () {
  var APP = 'JaeyunWorkout';
  var SCHEMA = 1;
  function isObj(o) { return !!o && typeof o === 'object' && Object.prototype.toString.call(o) !== '[object Array]'; }

  function cleanRoutine(r) {
    if (!isObj(r) || typeof r.id !== 'string' || !r.id || typeof r.name !== 'string' || !String(r.name).trim()) return null;
    var items = [];
    (Array.isArray(r.items) ? r.items : []).forEach(function (it) {
      if (!isObj(it) || typeof it.ex !== 'string' || !it.ex) return;
      var o = { ex: it.ex, sets: clampInt(it.sets, 1, 10, 3) };
      if (it.reps != null) o.reps = clampInt(it.reps, 1, 999, 10);
      items.push(o);
    });
    var out = { id: r.id, name: String(r.name).slice(0, 40), items: items };
    if (r.builtin) out.builtin = true;
    if (r.custom) out.custom = true;
    return out;
  }
  function cleanCustomEx(e) {
    if (!isObj(e) || typeof e.id !== 'string' || e.id.indexOf('cu_') !== 0) return null;
    if (typeof e.name !== 'string' || !String(e.name).trim()) return null;
    var muscle = MUSCLES.indexOf(e.muscle) >= 1 ? e.muscle : '전신';
    var equip = EQUIPS.indexOf(e.equip) >= 1 ? e.equip : '맨몸';
    var type = e.type === 'time' ? 'time' : 'reps';
    var tip = typeof e.tip === 'string' && e.tip.trim() ? e.tip.trim().slice(0, 200) : '천천히, 자세를 우선으로 진행하세요. 숨을 참지 말고 일정한 리듬을 유지합니다.';
    return { id: e.id, name: String(e.name).trim().slice(0, 30), muscle: muscle, equip: equip, type: type, reps: clampInt(e.reps, 1, 999, type === 'time' ? 30 : 12), tip: tip, custom: true };
  }
  function cleanLog(l) {
    if (!isObj(l) || typeof l.ts !== 'number' || !isFinite(l.ts) || l.ts <= 0) return null;
    var ex = [];
    (Array.isArray(l.ex) ? l.ex : []).forEach(function (en) {
      if (!isObj(en) || typeof en.exId !== 'string' || !en.exId) return;
      var sets = [];
      (Array.isArray(en.sets) ? en.sets : []).forEach(function (st) {
        if (!isObj(st)) return;
        sets.push({ w: Math.max(0, Number(st.w) || 0), r: clampInt(st.r, 0, 999, 0) });
      });
      if (!sets.length) return;
      var eo = { exId: en.exId, name: String(en.name || en.exId), muscle: String(en.muscle || ''), equip: String(en.equip || ''), type: en.type === 'time' ? 'time' : 'reps', sets: sets };
      if (en.rpe != null && isFinite(Number(en.rpe))) eo.rpe = Math.max(1, Math.min(10, Number(en.rpe)));
      if (en.fail) eo.fail = true;
      ex.push(eo);
    });
    if (!ex.length) return null;
    var setsN = 0, vol = 0;
    ex.forEach(function (en) { setsN += en.sets.length; en.sets.forEach(function (st) { vol += (st.w || 0) * (st.r || 0); }); });
    var out = { ts: Math.floor(l.ts), routineId: String(l.routineId || ''), routine: String(l.routine || '운동'), dur: Math.max(0, Number(l.dur) || 0), sets: setsN, vol: vol, ex: ex };
    if (typeof l.memo === 'string' && l.memo.trim()) out.memo = l.memo.trim().slice(0, 500);
    if (Array.isArray(l.pain)) { var pn = l.pain.filter(function (m) { return MUSCLES.indexOf(m) >= 1; }); if (pn.length) out.pain = pn; }
    if (l.warmup) out.warmup = true;
    return out;
  }
  function cleanPr(p, exId) {
    if (!isObj(p) || typeof exId !== 'string' || !exId) return null;
    if (typeof p.score !== 'number' || !isFinite(p.score) || p.score <= 0) return null;
    return { exId: exId, w: Math.max(0, Number(p.w) || 0), r: clampInt(p.r, 0, 999, 0), score: p.score, ts: Number(p.ts) || 0, name: String(p.name || exId), type: p.type === 'time' ? 'time' : 'reps', equip: String(p.equip || '') };
  }
  function cleanActive(ac) {
    if (!isObj(ac) || !Array.isArray(ac.exercises) || !ac.exercises.length) return null;
    var ok = true;
    var exercises = [];
    ac.exercises.forEach(function (en) {
      if (!isObj(en) || typeof en.exId !== 'string' || !Array.isArray(en.sets)) { ok = false; return; }
      var sets = [];
      en.sets.forEach(function (st) {
        if (!isObj(st)) { ok = false; return; }
        sets.push({ w: Math.max(0, Number(st.w) || 0), r: clampInt(st.r, 0, 999, 0), done: !!st.done });
      });
      var xo = { exId: en.exId, name: String(en.name || en.exId), muscle: String(en.muscle || ''), equip: String(en.equip || ''), type: en.type === 'time' ? 'time' : 'reps', sets: sets };
      if (en.rpe != null && isFinite(Number(en.rpe))) xo.rpe = Math.max(1, Math.min(10, Number(en.rpe)));
      if (en.fail) xo.fail = true;
      if (typeof en.super === 'string' && en.super) xo.super = en.super.slice(0, 8);
      exercises.push(xo);
    });
    if (!ok || !exercises.length) return null;
    var cleanChk = function (arr) {
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (it) { return isObj(it) && typeof it.name === 'string' && it.name; })
        .slice(0, 12).map(function (it) { return { name: String(it.name).slice(0, 60), done: !!it.done }; });
    };
    return {
      routineId: String(ac.routineId || ''), routineName: String(ac.routineName || '운동'),
      startedAt: Number(ac.startedAt) || 0, elapsedMs: Math.max(0, Number(ac.elapsedMs) || 0),
      paused: !!ac.paused, resumedAt: (ac.resumedAt != null && isFinite(Number(ac.resumedAt))) ? Number(ac.resumedAt) : null,
      memo: typeof ac.memo === 'string' ? ac.memo.slice(0, 500) : '',
      pain: Array.isArray(ac.pain) ? ac.pain.filter(function (m) { return MUSCLES.indexOf(m) >= 1; }) : [],
      warmup: cleanChk(ac.warmup), stretch: cleanChk(ac.stretch),
      exercises: exercises
    };
  }

  function sanitizeSnapshot(d) {
    if (!isObj(d)) return { ok: false, error: '백업 데이터 형식이 올바르지 않아요.', snapshot: null };
    var routines = [], rIds = {};
    if (Array.isArray(d.routines)) {
      d.routines.forEach(function (r) {
        var c = cleanRoutine(r);
        if (c && !rIds[c.id]) { rIds[c.id] = 1; routines.push(c); }
      });
    } else routines = clone(DEFAULT_ROUTINES);
    var customEx = [], cIds = {};
    (Array.isArray(d.customEx) ? d.customEx : []).forEach(function (e) {
      var c = cleanCustomEx(e);
      if (c && !cIds[c.id]) { cIds[c.id] = 1; customEx.push(c); }
    });
    var known = {}; EXERCISES.forEach(function (e) { known[e.id] = 1; }); customEx.forEach(function (e) { known[e.id] = 1; });
    var excluded = [], xIds = {};
    (Array.isArray(d.excluded) ? d.excluded : []).forEach(function (id) {
      if (typeof id === 'string' && known[id] && !xIds[id]) { xIds[id] = 1; excluded.push(id); }
    });
    var goal = (d.goal != null) ? sanitizeGoal(d.goal) : defaultGoalState();
    var rs = parseInt(d.restSec, 10);
    var restSec = REST_OPTS.indexOf(rs) >= 0 ? rs : 60;
    var active = cleanActive(d.active);
    var logs = [], lSeen = {};
    (Array.isArray(d.logs) ? d.logs : []).forEach(function (l) {
      var c = cleanLog(l);
      if (c && !lSeen[c.ts]) { lSeen[c.ts] = 1; logs.push(c); }
    });
    logs.sort(function (a, b) { return b.ts - a.ts; });
    var prs = [], pSeen = {};
    (Array.isArray(d.prs) ? d.prs : []).forEach(function (p) {
      var exId = isObj(p) && typeof p.exId === 'string' ? p.exId : '';
      var c = cleanPr(p, exId);
      if (!c || !known[c.exId]) return;
      if (pSeen[c.exId] === undefined) { pSeen[c.exId] = prs.length; prs.push(c); }
      else if (c.score > prs[pSeen[c.exId]].score) prs[pSeen[c.exId]] = c;
    });
    prs.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    var body = [], bSeen = {};
    (Array.isArray(d.body) ? d.body : []).forEach(function (b) {
      if (!isObj(b) || typeof b.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) return;
      var kg = Number(b.kg);
      if (!isFinite(kg) || kg < 20 || kg > 300) return;
      var bo = { date: b.date, kg: Math.round(kg * 10) / 10 };
      var fat = Number(b.fat);
      if (b.fat != null && isFinite(fat) && fat >= 1 && fat <= 70) bo.fat = Math.round(fat * 10) / 10;
      if (bSeen[b.date] === undefined) { bSeen[b.date] = body.length; body.push(bo); }
      else body[bSeen[b.date]] = bo;
    });
    body.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var schedule = {};
    if (isObj(d.schedule)) {
      for (var di = 0; di < 7; di++) {
        var sv = d.schedule[String(di)];
        if (typeof sv === 'string' && sv) schedule[String(di)] = sv.slice(0, 60);
      }
    }
    return { ok: true, error: '', snapshot: { routines: routines, customEx: customEx, excluded: excluded, goal: goal, restSec: restSec, active: active, logs: logs, prs: prs, body: body, schedule: schedule, stretchEnabled: d.stretchEnabled !== false, equipment: sanitizeEquipment(d.equipment) } };
  }

  function build(snap) {
    var s = snap || {};
    return {
      app: APP, schema: SCHEMA, exportedAt: Date.now(),
      data: {
        routines: clone(s.routines || []),
        customEx: clone(s.customEx || []),
        excluded: (s.excluded || []).slice(),
        goal: clone(s.goal || defaultGoalState()),
        restSec: Number(s.restSec) || 60,
        active: s.active ? clone(s.active) : null,
        logs: clone(s.logs || []),
        prs: clone(s.prs || []),
        body: clone(s.body || []),
        schedule: clone(s.schedule || {}),
        stretchEnabled: s.stretchEnabled !== false,
        equipment: sanitizeEquipment(s.equipment)
      }
    };
  }
  function backupText(snap) { return JSON.stringify(build(snap), null, 2); }
  function parse(text) {
    var o;
    try { o = JSON.parse(String(text || '')); } catch (e) { return { ok: false, error: 'JSON 파일을 읽지 못했어요. JaeyunWorkout 백업 파일(.json)인지 확인해 주세요.', snapshot: null }; }
    if (!isObj(o)) return { ok: false, error: '백업 파일 형식이 올바르지 않아요.', snapshot: null };
    if (o.app && o.app !== APP) return { ok: false, error: 'JaeyunWorkout 백업 파일이 아니에요.', snapshot: null };
    if (o.schema != null && Number(o.schema) > SCHEMA) return { ok: false, error: '이 백업은 더 새로운 버전의 JaeyunWorkout에서 만든 파일이에요.', snapshot: null };
    var d = isObj(o.data) ? o.data : o;
    if (!isObj(d) || !(Array.isArray(d.logs) || Array.isArray(d.routines) || Array.isArray(d.prs) || isObj(d.goal) || Array.isArray(d.excluded))) {
      return { ok: false, error: '백업 파일에 운동 데이터가 없어요.', snapshot: null };
    }
    var res = sanitizeSnapshot(d);
    if (!res.ok) return res;
    return { ok: true, error: '', snapshot: res.snapshot, exportedAt: Number(o.exportedAt) || 0 };
  }
  return { APP: APP, SCHEMA: SCHEMA, build: build, backupText: backupText, parse: parse, sanitizeSnapshot: sanitizeSnapshot };
})();

/* ============================================================ ☁ Firebase 실시간 동기화 (순수 로직)
 *  - 기본 연결: jaeyunstudy-df3d9 (공개 클라이언트 설정 — 비밀 키 아님 · 접근 제어는 Firestore 규칙)
 *  - 격리 경로: users/{uid}/jaeyunworkout/state (+ 청크 users/{uid}/jaeyunworkout_chunks/c_0..)
 *     → jaeyunstudy(users/{uid}/app/state · sync_chunks) · jaeyunai(users/{uid}/jaeyunai/state · jaeyunai_chunks)와 겹치지 않는다.
 *  - 청크: 약 400KB UTF-8 분할, 최대 20개, 매니페스트에 dataHash + 남는 꼬리 청크 정리
 *  - 데이터: data.jw_state_v1 = JSON 문자열 { routines, customEx, excluded, goal, restSec, active, logs, prs } */
var JWSync = (function () {
  var STORE = { CONFIG: 'jw_fb_config', META: 'jw_sync_meta' };
  var FB_SDK_BASE = 'https://www.gstatic.com/firebasejs/11.10.0/';
  var DEFAULT_FIREBASE_CONFIG = {
    apiKey: 'AIzaSyCyurowCQBwoIdlawjzymwrLABssOiKJwE',
    authDomain: 'jaeyunstudy-df3d9.firebaseapp.com',
    projectId: 'jaeyunstudy-df3d9',
    storageBucket: 'jaeyunstudy-df3d9.firebasestorage.app',
    messagingSenderId: '9238635842',
    appId: '1:9238635842:web:03064c5b696e635ce214db',
    measurementId: 'G-KFDG6JQW47'
  };
  var COLL = 'jaeyunworkout';
  var DOC_ID = 'state';
  var CHUNK_COLL = 'jaeyunworkout_chunks';
  var DATA_KEY = 'jw_state_v1';
  var CHUNK_BYTES = 400 * 1024;
  var CHUNK_MAX = 20;
  var DEBOUNCE_MS = 1200;
  var SIZE_WARN = 900 * 1024;
  var FB_CONFIG_REQUIRED = ['apiKey', 'authDomain', 'projectId', 'appId'];
  var FB_CONFIG_ALLOWED = ['apiKey', 'authDomain', 'projectId', 'appId', 'storageBucket', 'messagingSenderId', 'measurementId', 'databaseURL'];
  var RULES_TEXT = "rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    match /users/{uid}/{document=**} {\n      allow read, write: if request.auth != null && request.auth.uid == uid;\n    }\n  }\n}";
  var RULES_ADD_TEXT = "match /users/{uid}/jaeyunworkout/{doc} {\n  allow read, write: if request.auth != null && request.auth.uid == uid;\n}\nmatch /users/{uid}/jaeyunworkout_chunks/{doc} {\n  allow read, write: if request.auth != null && request.auth.uid == uid;\n}";

  function metaDocPath(uid) { return ['users', String(uid === null || uid === undefined ? '' : uid), COLL, DOC_ID]; }
  function chunkDocPath(uid, i) { return ['users', String(uid === null || uid === undefined ? '' : uid), CHUNK_COLL, 'c_' + (Number(i) || 0)]; }

  /* ----- 설정 코드 파싱 ----- */
  function defaultConfig() {
    var out = {};
    for (var i = 0; i < FB_CONFIG_ALLOWED.length; i++) {
      var k = FB_CONFIG_ALLOWED[i];
      if (DEFAULT_FIREBASE_CONFIG[k]) out[k] = String(DEFAULT_FIREBASE_CONFIG[k]);
    }
    return out;
  }
  function isDefaultConfig(cfg) {
    if (!cfg) return false;
    var d = defaultConfig();
    return String(cfg.projectId) === String(d.projectId) && String(cfg.apiKey) === String(d.apiKey) && String(cfg.appId) === String(d.appId);
  }
  function parseConfig(text) {
    var raw = String(text === null || text === undefined ? '' : text);
    if (!raw.trim()) return { ok: false, error: 'Firebase 설정 코드를 붙여넣어 주세요.', config: null, missing: FB_CONFIG_REQUIRED.slice() };
    var cfg = {};
    for (var i = 0; i < FB_CONFIG_ALLOWED.length; i++) {
      var k = FB_CONFIG_ALLOWED[i];
      var re = new RegExp('(?:^|[^A-Za-z0-9_])["\']?' + k + '["\']?\\s*[:=]\\s*(["\'])([^"\'\\r\\n]*)\\1');
      var m = raw.match(re);
      if (m && m[2]) cfg[k] = String(m[2]).trim();
    }
    var missing = [];
    for (var j = 0; j < FB_CONFIG_REQUIRED.length; j++) {
      if (!cfg[FB_CONFIG_REQUIRED[j]]) missing.push(FB_CONFIG_REQUIRED[j]);
    }
    if (missing.length) {
      return { ok: false, error: 'Firebase 설정에서 ' + missing.join(', ') + ' 값을 찾지 못했어요. 콘솔의 설정 코드를 통째로 붙여넣어 주세요.', config: null, missing: missing };
    }
    if (!/^AIza[0-9A-Za-z_\-]{8,}$/.test(cfg.apiKey)) {
      return { ok: false, error: 'apiKey 형식이 올바르지 않아요. Firebase 콘솔 웹 앱의 설정 코드를 다시 복사해 붙여넣어 주세요.', config: null, missing: [] };
    }
    if (!/^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(cfg.authDomain)) {
      return { ok: false, error: 'authDomain 형식이 올바르지 않아요 (예: 내프로젝트.firebaseapp.com).', config: null, missing: [] };
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{1,49}$/.test(cfg.projectId)) {
      return { ok: false, error: 'projectId 형식이 올바르지 않아요 (예: my-workout-app-1234).', config: null, missing: [] };
    }
    if (!/^[^\s:]+:[^\s:]+:[^\s:]+:[^\s:]+$/.test(cfg.appId)) {
      return { ok: false, error: 'appId 형식이 올바르지 않아요. Firebase 콘솔 웹 앱의 설정 코드를 다시 복사해 붙여넣어 주세요.', config: null, missing: [] };
    }
    var out = {};
    for (var a = 0; a < FB_CONFIG_ALLOWED.length; a++) { var ak = FB_CONFIG_ALLOWED[a]; if (cfg[ak]) out[ak] = cfg[ak]; }
    return { ok: true, error: '', config: out, missing: [] };
  }

  /* ----- 크기 · 해시 · 청크 ----- */
  function hash(str) {
    str = String(str);
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8) + ':' + str.length;
  }
  function utf8Bytes(s) {
    s = String(s);
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }
  function splitUtf8Chunks(str, maxBytes) {
    str = String(str === null || str === undefined ? '' : str);
    maxBytes = Number(maxBytes) > 0 ? Number(maxBytes) : CHUNK_BYTES;
    var out = [];
    var start = 0, bytes = 0, i = 0, n = str.length;
    while (i < n) {
      var c = str.charCodeAt(i);
      var w;
      if (c < 0x80) w = 1;
      else if (c < 0x800) w = 2;
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < n && str.charCodeAt(i + 1) >= 0xDC00 && str.charCodeAt(i + 1) <= 0xDFFF) w = 4;
      else w = 3;
      if (bytes + w > maxBytes && i > start) {
        out.push(str.slice(start, i));
        start = i;
        bytes = 0;
      }
      bytes += w;
      i += (w === 4) ? 2 : 1;
    }
    if (start < n || !out.length) out.push(str.slice(start));
    return out;
  }
  function isChunkManifest(cloud) {
    if (!cloud || typeof cloud !== 'object') return false;
    if (cloud.chunked !== true && !(Number(cloud.schema) >= 3)) return false;
    return !cloud.data;
  }
  function buildChunkManifest(meta) {
    meta = meta || {};
    return {
      schema: 3,
      updatedAt: Number(meta.updatedAt) || 0,
      deviceLabel: String(meta.deviceLabel || ''),
      chunked: true,
      chunkCount: Number(meta.chunkCount) || 0,
      totalBytes: Number(meta.totalBytes) || 0,
      dataHash: String(meta.dataHash || '')
    };
  }
  /* 클라우드 문서(단일 또는 청크 매니페스트) + 청크 문서 배열 → 데이터 객체
   * chunkDocs[i] = { exists?:bool, index, count, data } | null */
  function reassembleChunks(cloud, chunkDocs) {
    if (!cloud || typeof cloud !== 'object') return { ok: false, error: 'bad-cloud' };
    if (!isChunkManifest(cloud)) {
      var d = (cloud.data && typeof cloud.data === 'object' && Object.prototype.toString.call(cloud.data) !== '[object Array]') ? cloud.data : null;
      return d ? { ok: true, data: d } : { ok: false, error: 'bad-cloud' };
    }
    var n = Number(cloud.chunkCount) || 0;
    if (!isFinite(n) || n < 1 || n > CHUNK_MAX || n !== Math.floor(n)) return { ok: false, error: 'bad-chunk-count' };
    if (!Array.isArray(chunkDocs) || chunkDocs.length !== n) return { ok: false, error: 'missing-chunk' };
    var parts = [];
    for (var i = 0; i < n; i++) {
      var cd = chunkDocs[i];
      if (!cd || cd.exists === false) return { ok: false, error: 'missing-chunk' };
      if (typeof cd.data !== 'string') return { ok: false, error: 'bad-chunk' };
      if (cd.index !== undefined && Number(cd.index) !== i) return { ok: false, error: 'chunk-order' };
      parts.push(cd.data);
    }
    var full = parts.join('');
    if (cloud.dataHash && hash(full) !== String(cloud.dataHash)) return { ok: false, error: 'hash-mismatch' };
    var parsed = null;
    try { parsed = JSON.parse(full); } catch (e) { parsed = null; }
    if (!parsed || typeof parsed !== 'object' || Object.prototype.toString.call(parsed) === '[object Array]') return { ok: false, error: 'bad-json' };
    return { ok: true, data: parsed };
  }
  function chunkErrText(res) {
    var e = String((res && res.error) || '');
    if (e === 'missing-chunk' || e === 'bad-chunk' || e === 'chunk-order') return '클라우드의 분할 청크를 찾지 못했어요. 잠시 후 다시 시도해 주세요.';
    if (e === 'hash-mismatch') return '클라우드의 분할 데이터가 서로 맞지 않아요(전송 중 변경됨). 잠시 후 다시 시도해 주세요.';
    if (e === 'bad-chunk-count' || e === 'bad-json' || e === 'bad-cloud') return '클라우드의 분할 데이터 형식이 올바르지 않아 받지 않았어요.';
    if (e === 'no-getdoc') return '이 브라우저에서는 분할 데이터를 읽을 수 없어요. 최신 Chrome·Edge·Safari·Firefox에서 열어 주세요.';
    return '클라우드의 분할 데이터를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
  }

  function deviceLabel(ua) {
    ua = String(ua || '');
    var os = '기기';
    if (/Android/i.test(ua)) os = 'Android';
    else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iPhone';
    else if (/Windows/i.test(ua)) os = 'Windows PC';
    else if (/Mac OS X|Macintosh/i.test(ua)) os = 'Mac';
    else if (/Linux/i.test(ua)) os = 'Linux PC';
    var br = '';
    if (/Edg\//.test(ua)) br = 'Edge';
    else if (/Chrome\//.test(ua) && !/CriOS/.test(ua)) br = 'Chrome';
    else if (/Firefox\//.test(ua)) br = 'Firefox';
    else if (/Safari\//.test(ua)) br = 'Safari';
    return br ? (os + ' · ' + br) : os;
  }
  function errText(err) {
    var code = '';
    var msg = '';
    if (err) {
      if (err.code) code = String(err.code);
      if (err.message) msg = String(err.message);
      if (!code && !msg) msg = String(err);
    }
    var both = code + ' ' + msg;
    if (/permission-denied|insufficient-permission/i.test(both)) return 'Firestore 권한이 없어요 (permission-denied). Firebase 콘솔 → Firestore Database → 규칙에 아래 규칙을 추가하고 게시해 주세요. 기존 규칙이 users/{uid}/app 경로만 허용하면 jaeyunworkout 경로가 막혀요.';
    if (/unauthenticated/i.test(both)) return '로그인이 만료됐어요. Google 로그인을 다시 눌러 주세요.';
    if (/unauthorized-domain/i.test(both)) return '이 도메인이 승인되지 않았어요. Firebase 콘솔 → Authentication → Settings → 승인된 도메인에 jaeyunhandsome.github.io를 추가해 주세요.';
    if (/operation-not-allowed|configuration-not-found/i.test(both)) return 'Google 로그인이 Firebase Authentication에서 아직 사용 설정되지 않았어요. Firebase 콘솔 → Authentication → Sign-in method에서 Google을 사용 설정해 주세요.';
    if (/api-key-not-valid|invalid-api-key/i.test(both)) return 'Firebase apiKey가 올바르지 않아요. Firebase 설정 코드를 다시 복사해 붙여넣어 주세요.';
    if (/network|offline|unavailable|failed to fetch/i.test(both)) return '네트워크에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
    if (/popup-closed/i.test(both)) return '로그인 팝업이 닫혔어요. 다시 Google 로그인을 눌러 주세요.';
    return msg || '동기화 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.';
  }
  function isPermissionError(err) {
    var both = String((err && err.code) || '') + ' ' + String((err && err.message) || (typeof err === 'string' ? err : ''));
    return /permission-denied|insufficient-permission/i.test(both);
  }

  /* ----- 스냅샷 통계 · 수집 · 파싱 ----- */
  function snapshotStats(snap) {
    snap = snap || {};
    var logs = Array.isArray(snap.logs) ? snap.logs.length : 0;
    var prs = Array.isArray(snap.prs) ? snap.prs.length : 0;
    var routines = Array.isArray(snap.routines) ? snap.routines.length : 0;
    var customEx = Array.isArray(snap.customEx) ? snap.customEx.length : 0;
    var excluded = Array.isArray(snap.excluded) ? snap.excluded.length : 0;
    var customRoutines = 0;
    (Array.isArray(snap.routines) ? snap.routines : []).forEach(function (r) { if (r && !r.builtin) customRoutines++; });
    var g = snap.goal && typeof snap.goal === 'object' ? snap.goal : null;
    var hasGoal = !!(g && ((g.build && g.build.length) || (g.cut && g.cut.length) || (g.plan && g.plan.dayList && g.plan.dayList.length)));
    var active = !!(snap.active && typeof snap.active === 'object' && Array.isArray(snap.active.exercises) && snap.active.exercises.length);
    var settingsChanged = snap.stretchEnabled === false
      || JSON.stringify(sanitizeEquipment(snap.equipment)) !== JSON.stringify(defaultEquipment());
    return {
      logs: logs, prs: prs, routines: routines, customEx: customEx, excluded: excluded, customRoutines: customRoutines,
      hasGoal: hasGoal, active: active,
      hasData: logs > 0 || prs > 0 || customEx > 0 || excluded > 0 || customRoutines > 0 || hasGoal || active || settingsChanged
    };
  }
  function collectData(snap) {
    var d = {};
    d[DATA_KEY] = JSON.stringify(snap);
    return d;
  }
  function parseSnapshot(data) {
    if (!data || typeof data !== 'object' || typeof data[DATA_KEY] !== 'string') return null;
    var o = null;
    try { o = JSON.parse(data[DATA_KEY]); } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || Object.prototype.toString.call(o) === '[object Array]') return null;
    var res = JWBackup.sanitizeSnapshot(o);
    return res.ok ? res.snapshot : null;
  }
  function cloudStats(data) {
    var s = parseSnapshot(data);
    if (!s) return snapshotStats(null);
    var st = snapshotStats(s);
    st.validSnapshot = true;
    return st;
  }

  /* 첫 스냅샷에서 할 일 결정
   *  - 클라우드 비어 있음: 이 기기에 (수정한) 데이터가 있으면 올리고(push), 없으면 가만히(idle)
   *  - 이미 이 uid와 맞춘 적 있음(hasMeta)이고 이 기기가 바뀌지 않음: 시각 비교(같으면 유휴, 원격이 새로우면 pull, 내가 새로우면 push)
   *  - 메타 없음 + 이 기기 비어 있음: 클라우드 받기(pull)
   *  - 양쪽 모두 비어 있지 않은 데이터: 사용자에게 3가지 선택(conflict) */
  function decideInitial(st) {
    st = st || {};
    var cloudHas = !!st.cloudValid && !!st.cloudHasData;
    if (!cloudHas) return st.localHasData ? 'push' : 'idle';
    if (st.hasMeta && !st.localDirty) {
      var ct = Number(st.cloudUpdatedAt) || 0;
      var lt = Number(st.localUpdatedAt) || 0;
      if (ct === lt) return 'idle';
      if (ct > lt) return 'pull';
      return 'push';
    }
    if (!st.localDirty) return 'pull';
    return 'conflict';
  }

  /* 병합하기: 기록은 ts 합집합 · 최고 기록은 exId별 더 높은 점수 · 루틴·직접 추가 운동은 id 합집합(이 기기 우선)
   *          · 제외 운동 합집합 · 맞춤 설계는 내용이 있는 쪽(이 기기 우선) · 진행 중 운동은 이 기기 우선 */
  function mergeSnapshots(localSnap, remoteSnap) {
    var lr = JWBackup.sanitizeSnapshot(localSnap);
    var l = lr.ok ? lr.snapshot : JWBackup.sanitizeSnapshot({}).snapshot;
    var rr = JWBackup.sanitizeSnapshot(remoteSnap);
    if (!rr.ok) return l;
    var r = rr.snapshot;
    var logMap = {}, logs = [];
    l.logs.concat(r.logs).forEach(function (x) { if (!logMap[x.ts]) { logMap[x.ts] = 1; logs.push(x); } });
    logs.sort(function (a, b) { return b.ts - a.ts; });
    var prMap = {};
    r.prs.forEach(function (p) { prMap[p.exId] = p; });
    l.prs.forEach(function (p) {
      var o = prMap[p.exId];
      if (!o || p.score > o.score || (p.score === o.score && (p.ts || 0) > (o.ts || 0))) prMap[p.exId] = p;
    });
    var prs = Object.keys(prMap).map(function (k) { return prMap[k]; });
    prs.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    var routines = l.routines.slice(), rIds = {};
    routines.forEach(function (x) { rIds[x.id] = 1; });
    r.routines.forEach(function (x) { if (!rIds[x.id]) { rIds[x.id] = 1; routines.push(x); } });
    var customEx = l.customEx.slice(), cIds = {};
    customEx.forEach(function (x) { cIds[x.id] = 1; });
    r.customEx.forEach(function (x) { if (!cIds[x.id]) { cIds[x.id] = 1; customEx.push(x); } });
    var excluded = l.excluded.slice();
    r.excluded.forEach(function (id) { if (excluded.indexOf(id) < 0) excluded.push(id); });
    function goalHas(g) { return !!(g && ((g.plan && g.plan.dayList && g.plan.dayList.length) || (g.build && g.build.length) || (g.cut && g.cut.length))); }
    var goal = goalHas(l.goal) ? l.goal : (goalHas(r.goal) ? r.goal : l.goal);
    return {
      routines: routines, customEx: customEx, excluded: excluded, goal: goal,
      restSec: l.restSec, active: l.active || r.active || null, logs: logs, prs: prs,
      body: (l.body && l.body.length) ? l.body : (r.body || []),
      schedule: (l.schedule && Object.keys(l.schedule).length) ? l.schedule : (r.schedule || {}),
      stretchEnabled: l.stretchEnabled !== false,
      equipment: sanitizeEquipment(l.equipment)
    };
  }

  return {
    STORE: STORE, FB_SDK_BASE: FB_SDK_BASE, DEFAULT_FIREBASE_CONFIG: DEFAULT_FIREBASE_CONFIG,
    COLL: COLL, DOC_ID: DOC_ID, CHUNK_COLL: CHUNK_COLL, DATA_KEY: DATA_KEY,
    CHUNK_BYTES: CHUNK_BYTES, CHUNK_MAX: CHUNK_MAX, DEBOUNCE_MS: DEBOUNCE_MS, SIZE_WARN: SIZE_WARN,
    RULES_TEXT: RULES_TEXT, RULES_ADD_TEXT: RULES_ADD_TEXT,
    metaDocPath: metaDocPath, chunkDocPath: chunkDocPath,
    defaultConfig: defaultConfig, isDefaultConfig: isDefaultConfig, parseConfig: parseConfig,
    hash: hash, utf8Bytes: utf8Bytes, splitUtf8Chunks: splitUtf8Chunks,
    isChunkManifest: isChunkManifest, buildChunkManifest: buildChunkManifest, reassembleChunks: reassembleChunks, chunkErrText: chunkErrText,
    deviceLabel: deviceLabel, errText: errText, isPermissionError: isPermissionError,
    snapshotStats: snapshotStats, collectData: collectData, parseSnapshot: parseSnapshot, cloudStats: cloudStats,
    decideInitial: decideInitial, mergeSnapshots: mergeSnapshots
  };
})();
