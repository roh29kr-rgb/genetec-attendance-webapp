/**
 * 제너텍(주) 통합 출퇴근·현장일지 — Google Apps Script 백엔드 (v1.1.0)
 * ------------------------------------------------------------------
 * ▶ 처음 설치(3분)
 *   1) 구글 스프레드시트를 하나 만들고 [확장 프로그램 > Apps Script]를 엽니다.
 *   2) 이 파일(Code.gs) 내용을 통째로 붙여넣고 저장합니다.
 *   3) 함수 목록에서 setupSheets 를 골라 [실행] → 권한 허용.
 *      - 시트 7개(사업장·직원·출퇴근기록·장비투입·금일작업·TBM일지·감사로그)가 자동 생성됩니다.
 *      - 초기 관리자 계정(사번 A0001)이 만들어지고, 임시 PIN이 [실행 로그]에 한 번만 표시됩니다.
 *      - PIN을 잊으면 resetAdminPin() 을 실행해 새 PIN을 받을 수 있습니다.
 *   4) [배포 > 새 배포 > 웹앱] — 실행 사용자: 나 / 액세스: 모든 사용자 → 배포 → 웹앱 URL(/exec) 복사.
 *   5) 웹앱의 [서버 연결 설정]에 URL을 붙여넣고 실연동 모드로 저장 → A0001 / 임시 PIN 로그인.
 *
 * ▶ 보안 설계
 *   - PIN 원문 저장 안 함: 직원별 랜덤 솔트 + SHA-256 해시(Utilities.computeDigest).
 *   - 세션 토큰: 32자리 랜덤, CacheService 6시간 TTL, 요청마다 직원 시트를 다시 읽어 권한/재직 확인.
 *   - 로그인 5회 실패 시 10분 잠금.
 *   - 모든 API 는 서버에서 역할을 재검증 — 3단계 권한: WORKER(근로자) / SITE_ADMIN(현장 관리자·현장소장) / ADMIN(본사 총괄관리자).
 *     · WORKER: 본인 출퇴근 등록·조회만.
 *     · SITE_ADMIN: 배정된 담당 사업장(allowedSites) 범위에서만 대시보드·4대 기록 등록/수정/승인·반려·집계·다운로드,
 *       담당 현장 근로자 목록 조회, 본인 출퇴근. 담당 외 사업장 요청(siteCode 위조 포함)·사업장 관리·직원 관리(생성/수정/PIN/기기 초기화)·
 *       감사로그 열람·기록 삭제는 모두 FORBIDDEN으로 거부.
 *     · ADMIN: 전체 사업장·전체 직원·전체 4대 기록·수정/삭제·사업장/직원 관리·감사로그·설정 전체 통제.
 *   - 서버 시각(new Date(), Asia/Seoul)만 기록. 클라이언트가 보낸 시각은 사용하지 않음.
 *   - GPS 하버사인 거리 재계산 → 정상 / 반경외(경고) / 반경외(차단).
 *   - 1인 1기기: 첫 출근 기기를 직원에게 바인딩, 다른 기기 출근은 차단 + 감사로그.
 *   - 같은 날 중복 출근·출근 없는 퇴근·중복 퇴근 차단.
 *   - 관리자 수정/삭제/승인 시 이전값·변경값·사유·수정자·서버시각을 감사로그 시트에 추가만 함(시트 보호).
 *   - LockService 로 동시 쓰기 충돌 방지.
 */

var APP_VERSION = '1.1.0';
var TZ = 'Asia/Seoul';
var MAX_SITES = 50;
var SESSION_TTL_SEC = 21600;       // 6시간
var MAX_PHOTO_BYTES = 900 * 1024;  // 사진 1장 최대 900KB(압축 후)
var MAX_SIGN_CHARS = 45000;        // 서명 data URL 최대 길이(셀 5만 자 제한 대비)
var PIN_MAX_FAIL = 5;
var PIN_LOCK_SEC = 600;            // 10분

var SHEET = {
  SITES: '사업장',
  EMPLOYEES: '직원',
  ATTENDANCE: '출퇴근기록',
  EQUIPMENT: '장비투입',
  WORK: '금일작업',
  TBM: 'TBM일지',
  AUDIT: '감사로그'
};

var HEADERS = {
  SITES: ['사업장코드', '사업장명', '유형', '주소', '위도', '경도', '허용반경m', '반경외정책', '출근기준시각', '활성', '비고', '생성일시'],
  EMPLOYEES: ['사번', '성명', '소속사업장코드', '직책', '권한', 'PIN솔트', 'PIN해시', '허용사업장', '기기ID', '기기등록일시', '상태', '등록일시'],
  ATTENDANCE: ['기록ID', '일자', '사번', '성명', '사업장코드', '사업장명', '출근시각', '출근위도', '출근경도', '출근정확도m', '출근거리m', '출근위치판정', '출근기기ID', '출근기기판정', '출근사진URL', '출근메모', '퇴근시각', '퇴근위도', '퇴근경도', '퇴근정확도m', '퇴근거리m', '퇴근위치판정', '퇴근기기ID', '퇴근기기판정', '퇴근사진URL', '퇴근메모', '지각여부', '승인상태', '승인자', '승인시각', '수정자', '수정시각'],
  EQUIPMENT: ['기록ID', '일자', '사업장코드', '사업장명', '장비명', '규격', '대수', '업체', '운전자', '가동시간', '비고', '등록자', '등록시각', '승인상태', '수정자', '수정시각'],
  WORK: ['기록ID', '일자', '사업장코드', '사업장명', '공종', '위치', '작업내용', '투입인원', '명일예정', '특이사항', '등록자', '등록시각', '승인상태', '수정자', '수정시각'],
  TBM: ['기록ID', '일자', '사업장코드', '사업장명', '작업명', '위험성평가', '안전대책', '보호구점검', '참석인원', '참석자명단', '서명확인', '서명이미지', '작성자', '작성시각', '승인상태', '수정자', '수정시각'],
  AUDIT: ['로그ID', '서버시각', '작업자사번', '작업자성명', '역할', '작업유형', '대상구분', '대상ID', '이전값', '변경값', '사유', '비고']
};

var SITE_TYPES = ['본사', '공장', '지사', '현장'];
var OUT_POLICIES = ['경고', '차단'];
var STATUSES = ['재직', '휴직', '퇴사'];
var ROLES = ['WORKER', 'SITE_ADMIN', 'ADMIN'];
var APPROVAL = ['승인대기', '승인', '반려'];
var TYPE_META = {
  attendance: { sheetKey: 'ATTENDANCE', label: '출퇴근기록', prefix: 'ATT' },
  equipment: { sheetKey: 'EQUIPMENT', label: '장비투입', prefix: 'EQP' },
  work: { sheetKey: 'WORK', label: '금일작업', prefix: 'WRK' },
  tbm: { sheetKey: 'TBM', label: 'TBM일지', prefix: 'TBM' }
};
var WRITE_ACTIONS = {
  login: 0, logout: 0, changePin: 1, clockIn: 1, clockOut: 1, saveSite: 1, deleteSite: 1, saveEmployee: 1,
  resetPin: 1, resetDevice: 1, saveEquipment: 1, saveWork: 1, saveTbm: 1, updateAttendance: 1, setApproval: 1, deleteRecord: 1
};
// (login/logout 은 잠금 없이 처리 — value 0)

/* ============================================================
   진입점 (doGet / doPost)
============================================================ */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var res = { ok: true, data: { pong: true, mode: 'live', version: APP_VERSION }, serverTime: nowStr_() };
  if (p.callback && /^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(p.callback)) {
    return ContentService.createTextOutput(p.callback + '(' + JSON.stringify(res) + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return jsonOut_(res);
}

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) {
    return jsonOut_({ ok: false, error: { code: 'BAD_REQUEST', message: '요청 형식이 올바르지 않습니다.' }, serverTime: nowStr_() });
  }
  return handleRequest_(req);
}

function handleRequest_(req) {
  var action = String(req.action || '');
  var payload = req.payload || {};
  var token = req.token || null;
  try {
    var data;
    if (WRITE_ACTIONS[action] === 1) data = withLock_(function () { return route_(action, payload, token); });
    else data = route_(action, payload, token);
    return jsonOut_({ ok: true, data: data, serverTime: nowStr_() });
  } catch (err) {
    if (err && err.apiCode) return jsonOut_({ ok: false, error: { code: err.apiCode, message: err.message }, serverTime: nowStr_() });
    console.error(err && err.stack ? err.stack : err);
    return jsonOut_({ ok: false, error: { code: 'SERVER_ERROR', message: String((err && err.message) || err) }, serverTime: nowStr_() });
  }
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function apiErr_(code, message) { var e = new Error(message); e.apiCode = code; return e; }
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw apiErr_('BUSY', '다른 요청을 처리하는 중입니다. 잠시 후 다시 시도해 주세요.');
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ============================================================
   시트 초기 설정 — 편집기에서 한 번 실행
============================================================ */
function setupSheets() {
  var ss = getSS_();
  var keys = Object.keys(SHEET);
  keys.forEach(function (key) {
    var name = SHEET[key];
    var sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    var headers = HEADERS[key];
    sh.getRange(1, 1, 1, headers.length).setNumberFormat('@').setValues([headers])
      .setFontWeight('bold').setBackground('#0F2744').setFontColor('#FFFFFF').setHorizontalAlignment('center');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, Math.max(sh.getMaxRows(), 1000), headers.length).setNumberFormat('@');
    for (var c = 1; c <= headers.length; c++) sh.setColumnWidth(c, 130);
    sh.setColumnWidth(1, 150);
  });
  // 감사로그 시트 보호(편집자 제한 — 스크립트는 계속 기록 가능)
  try {
    var auditSh = ss.getSheetByName(SHEET.AUDIT);
    var prot = auditSh.getProtections(SpreadsheetApp.ProtectionType.SHEET);
    if (!prot.length) {
      var p = auditSh.protect().setDescription('감사로그 — 스크립트만 기록(수정·삭제 금지)');
      try { if (p.canDomainEdit && p.canDomainEdit()) p.setDomainEdit(false); } catch (e1) {}
      try { p.removeEditors(p.getEditors()); } catch (e2) {}
    }
  } catch (e3) { console.warn('감사로그 보호 설정 건너뜀: ' + e3); }
  // 기본 관리자 계정 생성(직원 시트가 비어 있을 때만)
  var existing = readAll_('EMPLOYEES');
  if (!existing.length) {
    var pin = genPin_(6);
    var salt = newSalt_();
    appendRow_('EMPLOYEES', ['A0001', '관리자', '', '관리자', 'ADMIN', salt, hashPin_(pin, salt), '', '', '', '재직', nowStr_()]);
    console.log('============================================================');
    console.log('초기 관리자 계정이 생성되었습니다.');
    console.log('  사번: A0001');
    console.log('  초기 PIN: ' + pin);
    console.log('  위 PIN은 지금 한 번만 표시됩니다. 로그인 후 [설정 > 내 PIN 변경]으로 바꿔 주세요.');
    console.log('  PIN을 잊으면 Apps Script 편집기에서 resetAdminPin() 을 실행하세요.');
    console.log('============================================================');
  }
  // 사업장 시트가 비어 있으면 안내용 기본 사업장 1개는 만들지 않습니다(좌표는 회사가 실제로 입력).
  return 'setupSheets 완료 — 시트 ' + keys.length + '개 준비됨. 이제 [배포 > 새 배포 > 웹앱]으로 배포하세요.';
}

/** 관리자 PIN 분실 시: 편집기에서 실행하면 새 임시 PIN을 실행 로그에 표시합니다. */
function resetAdminPin(empNo) {
  empNo = String(empNo || 'A0001').toUpperCase();
  var all = readAll_('EMPLOYEES');
  var hit = null;
  for (var i = 0; i < all.length; i++) { var e = empFromRow_(all[i].v); if (e.empNo === empNo) { hit = e; break; } }
  if (!hit) throw new Error('직원을 찾을 수 없습니다: ' + empNo);
  var pin = genPin_(6);
  var salt = newSalt_();
  var sh = getSheet_('EMPLOYEES');
  sh.getRange(hit.row, 6, 1, 2).setNumberFormat('@').setValues([[salt, hashPin_(pin, salt)]]);
  audit_({ empNo: 'SYSTEM', name: '시스템', role: 'SYSTEM' }, 'PIN초기화', '직원', empNo, '', '', '스크립트 편집기에서 관리자 PIN 재설정', 'PIN 값 비공개');
  console.log('새 PIN (' + empNo + '): ' + pin + ' — 로그인 후 즉시 변경하세요.');
  return pin;
}

/* ============================================================
   공통 유틸
============================================================ */
function getSS_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw apiErr_('NO_SPREADSHEET', '스프레드시트를 찾을 수 없습니다. 시트에 연결된 스크립트로 만들거나 SPREADSHEET_ID 스크립트 속성을 설정해 주세요.');
  return SpreadsheetApp.openById(id);
}
function getSheet_(key) {
  var ss = getSS_();
  var sh = ss.getSheetByName(SHEET[key]);
  if (!sh) throw apiErr_('NOT_INITIALIZED', '시트가 준비되지 않았습니다. Apps Script 편집기에서 setupSheets()를 한 번 실행해 주세요.');
  return sh;
}
function nowStr_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function todayStr_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function kstDateOf_(date) { return Utilities.formatDate(date, TZ, 'yyyy-MM-dd'); }
function kstTimeOf_(date) { return Utilities.formatDate(date, TZ, 'HH:mm:ss'); }
function fmtDT_(date) { return Utilities.formatDate(date, TZ, 'yyyy-MM-dd HH:mm:ss'); }
function pad2_(n) { return (n < 10 ? '0' : '') + n; }
function isDateStr_(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
function isTimeHM_(s) { return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }
function digitsOnly_(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
function round6_(n) { return Math.round(Number(n) * 1e6) / 1e6; }
function cleanText_(v, max) {
  var s = String(v == null ? '' : v).trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  if (max && s.length > max) s = s.slice(0, max);
  return s;
}
function numOrNull_(v) { if (v === '' || v == null) return null; var n = Number(v); return isFinite(n) ? n : null; }
function toBool_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }
function jstr_(o) { try { return o == null ? '' : JSON.stringify(o); } catch (e) { return ''; } }
function genPin_(len) {
  var s = '';
  for (var i = 0; i < (len || 6); i++) s += String(Math.floor(Math.random() * 10));
  return s;
}
function newSalt_() { return Utilities.getUuid().replace(/-/g, ''); }
function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var v = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    out += (v < 16 ? '0' : '') + v.toString(16);
  }
  return out;
}
function hashPin_(pin, salt) { return sha256Hex_(salt + ':' + pin); }

function haversine_(lat1, lng1, lat2, lng2) {
  var R = 6371000;
  var rad = Math.PI / 180;
  var dLat = (lat2 - lat1) * rad;
  var dLng = (lng2 - lng1) * rad;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
function validCoord_(lat, lng) {
  lat = Number(lat); lng = Number(lng);
  return isFinite(lat) && isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
}
function judgePosition_(site, lat, lng) {
  var dist = haversine_(Number(site.lat), Number(site.lng), Number(lat), Number(lng));
  var d = Math.round(dist);
  if (dist <= Number(site.radius)) return { dist: d, verdict: '정상' };
  return { dist: d, verdict: site.outPolicy === '차단' ? '반경외(차단)' : '반경외(경고)' };
}
function hmToMin_(hm) {
  var m = String(hm || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return (+m[1]) * 60 + (+m[2]);
}

/* ============================================================
   시트 읽기/쓰기
============================================================ */
function readAll_(key) {
  var sh = getSheet_(key);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var width = HEADERS[key].length;
  var values = sh.getRange(2, 1, last - 1, width).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim() === '') continue;
    out.push({ row: i + 2, v: values[i] });
  }
  return out;
}
function appendRow_(key, arr) {
  var sh = getSheet_(key);
  var r = sh.getLastRow() + 1;
  var vals = arr.map(function (x) { return x == null ? '' : String(x); });
  sh.getRange(r, 1, 1, HEADERS[key].length).setNumberFormat('@').setValues([vals]);
  return r;
}
function updateRow_(key, rowIndex, arr) {
  var sh = getSheet_(key);
  var vals = arr.map(function (x) { return x == null ? '' : String(x); });
  sh.getRange(rowIndex, 1, 1, HEADERS[key].length).setNumberFormat('@').setValues([vals]);
}
function deleteRow_(key, rowIndex) { getSheet_(key).deleteRow(rowIndex); }

/* ---------- 변환: 시트 행 ↔ 객체 ---------- */
function siteFromRow_(v) {
  return { code: String(v[0]), name: String(v[1]), type: String(v[2]), address: String(v[3]), lat: Number(v[4]), lng: Number(v[5]),
    radius: Number(v[6]), outPolicy: String(v[7] || '경고'), startTime: String(v[8] || '08:00').slice(0, 5) || '08:00',
    active: toBool_(v[9]), memo: String(v[10] || ''), createdAt: String(v[11] || '') };
}
function siteToRow_(s) {
  return [s.code, s.name, s.type, s.address, s.lat, s.lng, s.radius, s.outPolicy, s.startTime, s.active ? 'TRUE' : 'FALSE', s.memo || '', s.createdAt || ''];
}
function empFromRow_(v) {
  var allowed = String(v[7] || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  return { empNo: String(v[0]), name: String(v[1]), siteCode: String(v[2] || ''), position: String(v[3] || ''), role: String(v[4] || 'WORKER'),
    salt: String(v[5] || ''), pinHash: String(v[6] || ''), allowedSites: allowed, deviceId: String(v[8] || ''), deviceAt: String(v[9] || ''),
    status: String(v[10] || '재직'), createdAt: String(v[11] || '') };
}
function empToRow_(e) {
  return [e.empNo, e.name, e.siteCode, e.position, e.role, e.salt, e.pinHash, (e.allowedSites || []).join(','), e.deviceId || '', e.deviceAt || '', e.status || '재직', e.createdAt || nowStr_()];
}
function attFromRow_(v) {
  return { id: String(v[0]), date: String(v[1]), empNo: String(v[2]), name: String(v[3]), siteCode: String(v[4]), siteName: String(v[5]),
    inTime: String(v[6] || ''), inLat: numOrNull_(v[7]), inLng: numOrNull_(v[8]), inAcc: numOrNull_(v[9]), inDist: numOrNull_(v[10]),
    inPos: String(v[11] || ''), inDevice: String(v[12] || ''), inDeviceStatus: String(v[13] || ''), inPhoto: String(v[14] || ''), inMemo: String(v[15] || ''),
    outTime: String(v[16] || ''), outLat: numOrNull_(v[17]), outLng: numOrNull_(v[18]), outAcc: numOrNull_(v[19]), outDist: numOrNull_(v[20]),
    outPos: String(v[21] || ''), outDevice: String(v[22] || ''), outDeviceStatus: String(v[23] || ''), outPhoto: String(v[24] || ''), outMemo: String(v[25] || ''),
    late: String(v[26] || ''), status: String(v[27] || '승인대기'), approver: String(v[28] || ''), approvedAt: String(v[29] || ''),
    editor: String(v[30] || ''), editedAt: String(v[31] || '') };
}
function attToRow_(r) {
  return [r.id, r.date, r.empNo, r.name, r.siteCode, r.siteName, r.inTime, r.inLat, r.inLng, r.inAcc, r.inDist, r.inPos, r.inDevice, r.inDeviceStatus,
    r.inPhoto, r.inMemo, r.outTime, r.outLat, r.outLng, r.outAcc, r.outDist, r.outPos, r.outDevice, r.outDeviceStatus, r.outPhoto, r.outMemo,
    r.late, r.status, r.approver, r.approvedAt, r.editor, r.editedAt];
}
function eqpFromRow_(v) {
  return { id: String(v[0]), date: String(v[1]), siteCode: String(v[2]), siteName: String(v[3]), name: String(v[4]), spec: String(v[5] || ''),
    qty: Number(v[6]) || 0, vendor: String(v[7] || ''), driver: String(v[8] || ''), hours: Number(v[9]) || 0, memo: String(v[10] || ''),
    createdBy: String(v[11] || ''), createdAt: String(v[12] || ''), status: String(v[13] || '승인대기'), editor: String(v[14] || ''), editedAt: String(v[15] || '') };
}
function eqpToRow_(r) {
  return [r.id, r.date, r.siteCode, r.siteName, r.name, r.spec, r.qty, r.vendor, r.driver, r.hours, r.memo, r.createdBy, r.createdAt, r.status, r.editor, r.editedAt];
}
function workFromRow_(v) {
  return { id: String(v[0]), date: String(v[1]), siteCode: String(v[2]), siteName: String(v[3]), trade: String(v[4]), location: String(v[5] || ''),
    content: String(v[6] || ''), workers: Number(v[7]) || 0, nextPlan: String(v[8] || ''), notes: String(v[9] || ''),
    createdBy: String(v[10] || ''), createdAt: String(v[11] || ''), status: String(v[12] || '승인대기'), editor: String(v[13] || ''), editedAt: String(v[14] || '') };
}
function workToRow_(r) {
  return [r.id, r.date, r.siteCode, r.siteName, r.trade, r.location, r.content, r.workers, r.nextPlan, r.notes, r.createdBy, r.createdAt, r.status, r.editor, r.editedAt];
}
function tbmFromRow_(v) {
  return { id: String(v[0]), date: String(v[1]), siteCode: String(v[2]), siteName: String(v[3]), title: String(v[4]), risk: String(v[5] || ''),
    measures: String(v[6] || ''), ppe: String(v[7] || ''), attendees: Number(v[8]) || 0, attendeeNames: String(v[9] || ''), signConfirm: String(v[10] || '확인'),
    signImage: String(v[11] || ''), createdBy: String(v[12] || ''), createdAt: String(v[13] || ''), status: String(v[14] || '승인대기'),
    editor: String(v[15] || ''), editedAt: String(v[16] || '') };
}
function tbmToRow_(r) {
  return [r.id, r.date, r.siteCode, r.siteName, r.title, r.risk, r.measures, r.ppe, r.attendees, r.attendeeNames, r.signConfirm, r.signImage, r.createdBy, r.createdAt, r.status, r.editor, r.editedAt];
}
function auditFromRow_(v) {
  return { id: String(v[0]), at: String(v[1]), actorEmpNo: String(v[2]), actorName: String(v[3]), role: String(v[4]), action: String(v[5]),
    target: String(v[6]), targetId: String(v[7]), before: String(v[8] || ''), after: String(v[9] || ''), reason: String(v[10] || ''), note: String(v[11] || '') };
}

function allSites_() { return readAll_('SITES').map(function (x) { return siteFromRow_(x.v); }); }
function allEmployees_() { return readAll_('EMPLOYEES').map(function (x) { return { row: x.row, emp: empFromRow_(x.v) }; }); }
function findEmployee_(empNo) {
  var list = allEmployees_();
  for (var i = 0; i < list.length; i++) if (list[i].emp.empNo === empNo) return list[i].emp;
  return null;
}
function findEmployeeRow_(empNo) {
  var list = allEmployees_();
  for (var i = 0; i < list.length; i++) if (list[i].emp.empNo === empNo) return list[i];
  return null;
}
function findSite_(sites, code) {
  for (var i = 0; i < sites.length; i++) if (sites[i].code === code) return sites[i];
  return null;
}
function listRecords_(type) {
  var key = TYPE_META[type].sheetKey;
  var from = type === 'attendance' ? attFromRow_ : type === 'equipment' ? eqpFromRow_ : type === 'work' ? workFromRow_ : tbmFromRow_;
  return readAll_(key).map(function (x) { return { row: x.row, rec: from(x.v) }; });
}
function toRow_(type, rec) {
  return type === 'attendance' ? attToRow_(rec) : type === 'equipment' ? eqpToRow_(rec) : type === 'work' ? workToRow_(rec) : tbmToRow_(rec);
}
function newId_(type, date) {
  var meta = TYPE_META[type];
  var d = String(date || todayStr_()).replace(/-/g, '');
  var existing = {};
  listRecords_(type).forEach(function (x) { existing[x.rec.id] = true; });
  for (var tries = 0; tries < 20; tries++) {
    var id = meta.prefix + '-' + d + '-' + ('000' + Math.floor(Math.random() * 9000 + 1000)).slice(-4);
    if (!existing[id]) return id;
  }
  return meta.prefix + '-' + d + '-' + Utilities.formatDate(new Date(), TZ, 'HHmmss');
}
function newAuditId_() { return 'LOG-' + todayStr_().replace(/-/g, '') + '-' + Utilities.formatDate(new Date(), TZ, 'HHmmss') + '-' + Math.floor(Math.random() * 90 + 10); }

/* ---------- 감사로그 (추가만 가능) ---------- */
function audit_(actor, action, target, targetId, before, after, reason, note) {
  appendRow_('AUDIT', [
    newAuditId_(), nowStr_(),
    actor ? actor.empNo : 'SYSTEM', actor ? actor.name : '시스템', actor ? actor.role : 'SYSTEM',
    action, target, targetId || '-',
    typeof before === 'string' ? before : jstr_(before),
    typeof after === 'string' ? after : jstr_(after),
    reason || '', note || ''
  ]);
}

/* ============================================================
   세션 / 인증
============================================================ */
function createSession_(empNo) {
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  CacheService.getScriptCache().put('sess:' + token, JSON.stringify({ empNo: empNo, exp: Date.now() + SESSION_TTL_SEC * 1000 }), SESSION_TTL_SEC);
  return token;
}
function getSession_(token) {
  if (!token) return null;
  var cache = CacheService.getScriptCache();
  var raw = cache.get('sess:' + token);
  if (!raw) return null;
  var s;
  try { s = JSON.parse(raw); } catch (e) { return null; }
  if (!s || !s.empNo || s.exp < Date.now()) return null;
  // 남은 수명이 1시간 미만이면 연장
  if (s.exp - Date.now() < 3600 * 1000) {
    s.exp = Date.now() + SESSION_TTL_SEC * 1000;
    cache.put('sess:' + token, JSON.stringify(s), SESSION_TTL_SEC);
  }
  return s;
}
function auth_(token, need) {
  if (!token) throw apiErr_('AUTH_REQUIRED', '로그인이 필요합니다.');
  var s = getSession_(token);
  if (!s) throw apiErr_('AUTH_EXPIRED', '로그인 시간이 만료되었습니다. 다시 로그인해 주세요.');
  var emp = findEmployee_(s.empNo);
  if (!emp || emp.status === '퇴사') throw apiErr_('AUTH_EXPIRED', '사용할 수 없는 계정입니다. 다시 로그인해 주세요.');
  // need: true|'ADMIN' = 본사 총괄관리자 전용 · 'MANAGER' = 본사 관리자 + 현장 관리자 · 그 외 = 로그인만
  if (need === 'ADMIN' || need === true) {
    if (emp.role !== 'ADMIN') throw apiErr_('FORBIDDEN', '본사 총괄관리자 권한이 필요합니다.');
  } else if (need === 'MANAGER') {
    if (emp.role !== 'ADMIN' && emp.role !== 'SITE_ADMIN') throw apiErr_('FORBIDDEN', '관리자 권한이 없습니다.');
  }
  return emp;
}
function allowedList_(emp) {
  if (emp.role === 'ADMIN') return null;
  var list = (emp.allowedSites || []).slice();
  if (!list.length && emp.siteCode) list = [emp.siteCode];
  return list;
}
function accessibleSites_(sites, emp) {
  if (emp.role === 'ADMIN') return sites;
  var list = allowedList_(emp);
  return sites.filter(function (s) { return s.active && list.indexOf(s.code) >= 0; });
}
/* 현장 관리자(SITE_ADMIN) 권한 범위: ADMIN → null(전체), 그 외 → allowedSites 목록 */
function managerScope_(emp) {
  if (emp.role === 'ADMIN') return null;
  return allowedList_(emp);
}
function inScope_(emp, siteCode) {
  var sc = managerScope_(emp);
  return sc === null || sc.indexOf(String(siteCode || '').toUpperCase()) >= 0;
}
function assertScope_(emp, siteCode) {
  if (!inScope_(emp, siteCode)) throw apiErr_('FORBIDDEN', '배정되지 않은 사업장에는 접근할 수 없습니다. (담당 사업장 외 차단)');
}
function employeeInScope_(emp, scope) {
  if (!scope) return true;
  if (scope.indexOf(emp.siteCode) >= 0) return true;
  return (emp.allowedSites || []).some(function (c) { return scope.indexOf(c) >= 0; });
}
/* level: true|'full' = 본사 관리자용(기기ID 포함) · 'manager' = 현장 관리자용(기기ID 제외) · 'self'|false = 본인 */
function publicUser_(emp, level) {
  var full = level === true || level === 'full';
  var own = !full && (level === 'self' || level == null || level === false);
  var u = { empNo: emp.empNo, name: emp.name, role: emp.role, siteCode: emp.siteCode, position: emp.position || '',
    allowedSites: (emp.allowedSites || []).slice(), status: emp.status || '재직', hasDevice: !!emp.deviceId, createdAt: emp.createdAt || '' };
  if (full || own) { u.deviceId = emp.deviceId || ''; u.deviceAt = emp.deviceAt || ''; }
  return u;
}

/* ============================================================
   사진(Google Drive)
============================================================ */
function getUploadFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('UPLOAD_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var name = '제너텍 출퇴근 증빙사진';
  var it = DriveApp.getFoldersByName(name);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(name);
  props.setProperty('UPLOAD_FOLDER_ID', folder.getId());
  return folder;
}
function getOrCreateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function savePhoto_(dataUrl, empNo, kind) {
  if (!dataUrl) return '';
  var m = String(dataUrl).match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m) throw apiErr_('PHOTO_INVALID', kind + ' 사진 형식이 올바르지 않습니다.');
  var b64 = m[2].replace(/\s/g, '');
  if (b64.length > Math.ceil(MAX_PHOTO_BYTES * 4 / 3) + 100) throw apiErr_('PHOTO_TOO_LARGE', kind + ' 사진 용량이 너무 큽니다. 다시 촬영해 주세요.');
  var bytes = Utilities.base64Decode(b64);
  if (bytes.length > MAX_PHOTO_BYTES) throw apiErr_('PHOTO_TOO_LARGE', kind + ' 사진 용량이 너무 큽니다. 다시 촬영해 주세요.');
  var ext = m[1] === 'jpg' ? 'jpeg' : m[1];
  var root = getUploadFolder_();
  var dateFolder = getOrCreateFolder_(root, todayStr_());
  var fname = todayStr_().replace(/-/g, '') + '_' + empNo + '_' + kind + '_' + Utilities.formatDate(new Date(), TZ, 'HHmmss') + '.' + ext;
  var blob = Utilities.newBlob(bytes, 'image/' + ext, fname);
  var file = dateFolder.createFile(blob); // 비공개 저장(회사 계정 소유자만 열람)
  return file.getUrl();
}

/* ============================================================
   검증 규칙
============================================================ */
function validateSiteInput_(s) {
  var out = {};
  out.code = String(s.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,11}$/.test(out.code)) throw apiErr_('INVALID_SITE_CODE', '사업장 코드는 영문 대문자·숫자·-·_ 로 2~12자여야 합니다. (예: SITE-A)');
  out.name = cleanText_(s.name, 40);
  if (!out.name) throw apiErr_('INVALID_SITE', '사업장명을 입력해 주세요.');
  out.type = cleanText_(s.type, 10);
  if (SITE_TYPES.indexOf(out.type) < 0) throw apiErr_('INVALID_SITE', '사업장 유형은 본사·공장·지사·현장 중 하나여야 합니다.');
  out.address = cleanText_(s.address, 120);
  var lat = Number(s.lat), lng = Number(s.lng);
  if (!validCoord_(lat, lng)) throw apiErr_('INVALID_COORD', '위도·경도를 올바르게 입력해 주세요. (예: 35.1720, 129.1280)');
  out.lat = round6_(lat); out.lng = round6_(lng);
  out.radius = Math.round(Number(s.radius));
  if (!(out.radius >= 20 && out.radius <= 2000)) throw apiErr_('INVALID_RADIUS', '허용 반경은 20~2000m 사이로 입력해 주세요.');
  out.outPolicy = cleanText_(s.outPolicy, 10) || '경고';
  if (OUT_POLICIES.indexOf(out.outPolicy) < 0) throw apiErr_('INVALID_SITE', '반경외 정책은 경고·차단 중 하나여야 합니다.');
  out.startTime = cleanText_(s.startTime, 5) || '08:00';
  if (!isTimeHM_(out.startTime)) throw apiErr_('INVALID_SITE', '출근 기준시각은 HH:MM 형식이어야 합니다. (예: 08:00)');
  out.active = !!s.active;
  out.memo = cleanText_(s.memo, 200);
  return out;
}
function siteDiff_(before, after) {
  var b = {}, a = {};
  ['name', 'type', 'address', 'lat', 'lng', 'radius', 'outPolicy', 'startTime', 'active', 'memo'].forEach(function (k) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) { b[k] = before[k]; a[k] = after[k]; }
  });
  return { before: b, after: a };
}
function validateEmployeeInput_(sites, input, isEdit, actor, existing) {
  var out = {};
  out.empNo = isEdit ? existing.empNo : String(input.empNo || '').trim().toUpperCase();
  if (!isEdit) {
    if (!/^[A-Z0-9]{3,10}$/.test(out.empNo)) throw apiErr_('INVALID_EMP_NO', '사번은 영문 대문자·숫자 3~10자로 입력해 주세요. (예: W1005)');
    if (findEmployee_(out.empNo)) throw apiErr_('EMP_NO_EXISTS', '이미 등록된 사번입니다.');
  }
  out.name = cleanText_(input.name, 30);
  if (!out.name) throw apiErr_('INVALID_EMPLOYEE', '성명을 입력해 주세요.');
  out.siteCode = cleanText_(input.siteCode, 12).toUpperCase();
  if (!findSite_(sites, out.siteCode)) throw apiErr_('INVALID_EMPLOYEE', '소속 사업장을 선택해 주세요.');
  out.position = cleanText_(input.position, 30);
  out.role = cleanText_(input.role, 12);
  if (ROLES.indexOf(out.role) < 0) out.role = 'WORKER';
  out.status = cleanText_(input.status, 10) || '재직';
  if (STATUSES.indexOf(out.status) < 0) throw apiErr_('INVALID_EMPLOYEE', '상태는 재직·휴직·퇴사 중 하나여야 합니다.');
  var validCodes = sites.map(function (x) { return x.code; });
  var allowed = Array.isArray(input.allowedSites) ? input.allowedSites : [];
  out.allowedSites = allowed.map(function (c) { return String(c).toUpperCase(); }).filter(function (c, i, arr) { return validCodes.indexOf(c) >= 0 && arr.indexOf(c) === i; });
  if (out.role === 'ADMIN') out.allowedSites = validCodes.slice();
  if (out.role !== 'ADMIN' && !out.allowedSites.length) out.allowedSites = [out.siteCode];
  if (isEdit && existing.empNo === actor.empNo && out.role !== existing.role) throw apiErr_('SELF_ROLE', '본인 계정의 권한은 바꿀 수 없습니다.');
  if (isEdit && existing.empNo === actor.empNo && out.status !== '재직') throw apiErr_('SELF_STATUS', '본인 계정은 휴직·퇴사로 바꿀 수 없습니다.');
  return out;
}

/* ---------- 기기(1인 1기기) ---------- */
function deviceCheck_(emp, deviceId, contextLabel) {
  if (!deviceId) throw apiErr_('DEVICE_REQUIRED', '기기 식별 정보가 없습니다. 앱을 새로 열어 다시 시도해 주세요.');
  var rowInfo = findEmployeeRow_(emp.empNo);
  if (!rowInfo) throw apiErr_('AUTH_EXPIRED', '직원 정보를 찾을 수 없습니다. 다시 로그인해 주세요.');
  var sh = getSheet_('EMPLOYEES');
  if (!emp.deviceId) {
    var at = nowStr_();
    sh.getRange(rowInfo.row, 9, 1, 2).setNumberFormat('@').setValues([[deviceId, at]]);
    emp.deviceId = deviceId; emp.deviceAt = at;
    audit_(emp, '기기등록', '직원', emp.empNo, { 기기ID: '' }, { 기기ID: deviceId }, '첫 ' + contextLabel + ' 시 기기 자동 바인딩', '1인 1기기');
    return '신규등록';
  }
  if (emp.deviceId === deviceId) return '정상';
  audit_(emp, '기기불일치감지', '직원', emp.empNo, { 등록기기: emp.deviceId }, { 시도기기: deviceId }, '다른 기기에서 ' + contextLabel + ' 시도 — 차단', '대리 출퇴근 의심');
  throw apiErr_('DEVICE_MISMATCH', '등록된 기기와 다른 기기입니다. 대리 출퇴근이 의심되어 차단했습니다. 본인 기기로 다시 시도하거나 관리자에게 기기 초기화를 요청하세요.');
}

/* ============================================================
   라우트
============================================================ */
function route_(action, p, token) {
  var now = nowStr_(), today = todayStr_();
  var sites, emp, rowInfo;
  var nowDate = new Date();

  switch (action) {
    case 'ping':
      return { pong: true, mode: 'live', version: APP_VERSION, serverTime: now };

    case 'login': {
      var empNo = String(p.empNo || '').trim().toUpperCase();
      var pin = digitsOnly_(p.pin);
      if (!empNo || !pin) throw apiErr_('INVALID_INPUT', '사번과 PIN을 입력해 주세요.');
      var cache = CacheService.getScriptCache();
      var lockKey = 'pinlock:' + empNo, failKey = 'pinfail:' + empNo;
      if (cache.get(lockKey)) throw apiErr_('TOO_MANY_ATTEMPTS', 'PIN을 5회 이상 잘못 입력해 잠시 잠겼습니다. 10분 후 다시 시도해 주세요.');
      var user = findEmployee_(empNo);
      if (!user || hashPin_(pin, user.salt) !== user.pinHash) {
        var cnt = Number(cache.get(failKey) || 0) + 1;
        if (cnt >= PIN_MAX_FAIL) {
          cache.put(lockKey, '1', PIN_LOCK_SEC);
          cache.remove(failKey);
          throw apiErr_('LOGIN_FAILED', 'PIN을 5회 잘못 입력해 10분 동안 잠겼습니다.');
        }
        cache.put(failKey, String(cnt), PIN_LOCK_SEC);
        throw apiErr_('LOGIN_FAILED', '사번 또는 PIN이 올바르지 않습니다. (' + cnt + '/5)');
      }
      if (user.status === '퇴사' || user.status === '휴직') throw apiErr_('ACCOUNT_INACTIVE', user.status + ' 처리된 계정입니다. 관리자에게 문의하세요.');
      cache.remove(failKey);
      var tk = createSession_(user.empNo);
      sites = allSites_();
      audit_(user, '로그인', '직원', user.empNo, '', '', '', '실연동 서버');
      return { token: tk, user: publicUser_(user, false), sites: accessibleSites_(sites, user), mode: 'live' };
    }

    case 'logout': {
      if (token) CacheService.getScriptCache().remove('sess:' + token);
      return { ok: true };
    }

    case 'me': {
      emp = auth_(token, false);
      return { user: publicUser_(emp, false), sites: accessibleSites_(allSites_(), emp), mode: 'live' };
    }

    case 'changePin': {
      emp = auth_(token, false);
      var curPin = digitsOnly_(p.currentPin), newPin = digitsOnly_(p.newPin);
      if (!/^\d{4,6}$/.test(newPin)) throw apiErr_('INVALID_PIN', '새 PIN은 숫자 4~6자리로 정해 주세요.');
      if (hashPin_(curPin, emp.salt) !== emp.pinHash) throw apiErr_('PIN_MISMATCH', '현재 PIN이 올바르지 않습니다.');
      if (curPin === newPin) throw apiErr_('INVALID_PIN', '현재 PIN과 다른 PIN으로 바꿔 주세요.');
      rowInfo = findEmployeeRow_(emp.empNo);
      var nsalt = newSalt_();
      getSheet_('EMPLOYEES').getRange(rowInfo.row, 6, 1, 2).setNumberFormat('@').setValues([[nsalt, hashPin_(newPin, nsalt)]]);
      audit_(emp, 'PIN변경', '직원', emp.empNo, '', '', '본인 PIN 변경', '');
      return { ok: true };
    }

    case 'getBootstrap': {
      emp = auth_(token, false);
      return { me: publicUser_(emp, false), sites: accessibleSites_(allSites_(), emp), mode: 'live' };
    }

    case 'getMyRecords': {
      emp = auth_(token, false);
      var mine = listRecords_('attendance').map(function (x) { return x.rec; }).filter(function (r) { return r.empNo === emp.empNo; });
      mine.sort(sortDesc_);
      return { records: mine.slice(0, 60) };
    }

    case 'clockIn': {
      emp = auth_(token, false);
      return doClockIn_(emp, p);
    }

    case 'clockOut': {
      emp = auth_(token, false);
      return doClockOut_(emp, p);
    }

    /* ---------- 관리자 (본사 총괄 + 현장 관리자 범위 제한) ---------- */
    case 'getRecords': {
      emp = auth_(token, 'MANAGER');
      var gScope = managerScope_(emp);
      var q = cleanText_(p.q, 40).toLowerCase();
      var from = isDateStr_(p.from) ? p.from : '';
      var to = isDateStr_(p.to) ? p.to : '';
      var sc = p.siteCode && String(p.siteCode).toUpperCase() !== 'ALL' ? String(p.siteCode).toUpperCase() : 'ALL';
      if (gScope !== null && sc !== 'ALL' && gScope.indexOf(sc) < 0) throw apiErr_('FORBIDDEN', '배정되지 않은 사업장의 기록은 조회할 수 없습니다.');
      var gFilter = gScope === null ? sc : (sc === 'ALL' ? gScope : sc);
      function pickList(type) {
        var out = [];
        listRecords_(type).forEach(function (x) {
          var r = x.rec;
          if (gFilter !== 'ALL') {
            if (Array.isArray(gFilter)) { if (gFilter.indexOf(r.siteCode) < 0) return; }
            else if (r.siteCode !== gFilter) return;
          }
          if (from && r.date < from) return;
          if (to && r.date > to) return;
          if (q && !matchesQ_(r, q)) return;
          out.push(r);
        });
        out.sort(sortDesc_);
        return out.slice(0, 5000);
      }
      var gSites = allSites_();
      var visSites = gScope === null ? gSites : gSites.filter(function (s) { return gScope.indexOf(s.code) >= 0; });
      var visEmps = gScope === null ? allEmployees_() : allEmployees_().filter(function (x) { return x.emp.role === 'WORKER' && employeeInScope_(x.emp, gScope); });
      return {
        attendance: pickList('attendance'), equipment: pickList('equipment'), work: pickList('work'), tbm: pickList('tbm'),
        sites: visSites, employees: visEmps.map(function (x) { return publicUser_(x.emp, gScope === null ? 'full' : 'manager'); }),
        serverTime: now
      };
    }

    case 'listSites': {
      auth_(token, true);
      return { sites: allSites_(), limit: MAX_SITES };
    }

    case 'saveSite': {
      emp = auth_(token, true);
      var clean = validateSiteInput_(p.site || {});
      var siteRows = readAll_('SITES');
      var foundRow = 0, original = null;
      for (var i = 0; i < siteRows.length; i++) {
        if (String(siteRows[i].v[0]) === clean.code) { foundRow = siteRows[i].row; original = siteFromRow_(siteRows[i].v); break; }
      }
      if (p.isEdit && !original) throw apiErr_('SITE_NOT_FOUND', '수정할 사업장을 찾을 수 없습니다: ' + clean.code);
      if (original) {
        if (!p.isEdit) throw apiErr_('SITE_EXISTS', '이미 같은 코드의 사업장이 있습니다: ' + clean.code);
        var diff = siteDiff_(original, clean);
        clean.createdAt = original.createdAt || now;
        updateRow_('SITES', foundRow, siteToRow_(clean));
        audit_(emp, '사업장수정', '사업장', clean.code, diff.before, diff.after, cleanText_(p.reason, 200) || '사업장 정보 수정', '');
      } else {
        if (siteRows.length >= MAX_SITES) throw apiErr_('SITE_LIMIT', '사업장은 최대 ' + MAX_SITES + '개까지 등록할 수 있습니다. 사용하지 않는 사업장을 삭제하거나 비활성으로 바꿔 주세요.');
        clean.createdAt = now;
        appendRow_('SITES', siteToRow_(clean));
        audit_(emp, '사업장생성', '사업장', clean.code, '', { name: clean.name, type: clean.type, lat: clean.lat, lng: clean.lng, radius: clean.radius, outPolicy: clean.outPolicy, active: clean.active }, cleanText_(p.reason, 200) || '신규 사업장 등록', '등록 ' + (siteRows.length + 1) + '/' + MAX_SITES);
      }
      return { sites: allSites_(), limit: MAX_SITES };
    }

    case 'deleteSite': {
      emp = auth_(token, true);
      var code = String(p.code || '').toUpperCase();
      sites = allSites_();
      var targetSite = findSite_(sites, code);
      if (!targetSite) throw apiErr_('SITE_NOT_FOUND', '사업장을 찾을 수 없습니다.');
      var inUse = ['attendance', 'equipment', 'work', 'tbm'].some(function (t) {
        return listRecords_(t).some(function (x) { return x.rec.siteCode === code; });
      });
      if (inUse) throw apiErr_('SITE_IN_USE', '이 사업장에 기록(출퇴근·장비·작업·TBM)이 있어 삭제할 수 없습니다. 대신 [비활성]으로 바꿔 주세요.');
      var empUsed = allEmployees_().some(function (x) { return x.emp.siteCode === code || (x.emp.allowedSites || []).indexOf(code) >= 0; });
      if (empUsed) throw apiErr_('SITE_IN_USE_EMP', '이 사업장이 직원의 소속/허용 사업장으로 지정되어 삭제할 수 없습니다. 먼저 직원 정보를 바꿔 주세요.');
      var siteRows2 = readAll_('SITES');
      for (var j = 0; j < siteRows2.length; j++) {
        if (String(siteRows2[j].v[0]) === code) { deleteRow_('SITES', siteRows2[j].row); break; }
      }
      audit_(emp, '사업장삭제', '사업장', code, targetSite, '', cleanText_(p.reason, 200) || '사업장 삭제', '');
      return { sites: allSites_(), limit: MAX_SITES };
    }

    case 'listEmployees': {
      emp = auth_(token, 'MANAGER');
      var lScope = managerScope_(emp);
      var lEmps = lScope === null ? allEmployees_() : allEmployees_().filter(function (x) { return x.emp.role === 'WORKER' && employeeInScope_(x.emp, lScope); });
      return { employees: lEmps.map(function (x) { return publicUser_(x.emp, lScope === null ? 'full' : 'manager'); }) };
    }

    case 'saveEmployee': {
      emp = auth_(token, true);
      sites = allSites_();
      var ein = p.employee || {};
      var exInfo = p.isEdit ? findEmployeeRow_(String(ein.empNo || '').toUpperCase()) : null;
      if (p.isEdit && !exInfo) throw apiErr_('EMP_NOT_FOUND', '직원을 찾을 수 없습니다.');
      var ce = validateEmployeeInput_(sites, ein, !!p.isEdit, emp, exInfo ? exInfo.emp : null);
      var tempPin = '';
      if (exInfo) {
        var beforeEmp = { name: exInfo.emp.name, siteCode: exInfo.emp.siteCode, position: exInfo.emp.position, role: exInfo.emp.role, status: exInfo.emp.status, allowedSites: exInfo.emp.allowedSites.slice() };
        var merged = exInfo.emp;
        merged.name = ce.name; merged.siteCode = ce.siteCode; merged.position = ce.position; merged.role = ce.role; merged.status = ce.status; merged.allowedSites = ce.allowedSites;
        updateRow_('EMPLOYEES', exInfo.row, empToRow_(merged));
        var afterEmp = { name: merged.name, siteCode: merged.siteCode, position: merged.position, role: merged.role, status: merged.status, allowedSites: merged.allowedSites.slice() };
        audit_(emp, '직원수정', '직원', merged.empNo, beforeEmp, afterEmp, cleanText_(p.reason, 200) || '직원 정보 수정', '');
      } else {
        var pin = digitsOnly_(p.pin);
        if (!pin) { pin = genPin_(6); tempPin = pin; }
        if (!/^\d{4,6}$/.test(pin)) throw apiErr_('INVALID_PIN', '초기 PIN은 숫자 4~6자리여야 합니다.');
        var salt = newSalt_();
        var ne = { empNo: ce.empNo, name: ce.name, siteCode: ce.siteCode, position: ce.position, role: ce.role, salt: salt, pinHash: hashPin_(pin, salt),
          allowedSites: ce.allowedSites, deviceId: '', deviceAt: '', status: ce.status, createdAt: now };
        appendRow_('EMPLOYEES', empToRow_(ne));
        audit_(emp, '직원생성', '직원', ne.empNo, '', { name: ne.name, siteCode: ne.siteCode, role: ne.role, allowedSites: ne.allowedSites, status: ne.status }, cleanText_(p.reason, 200) || '신규 직원 등록', tempPin ? '초기 PIN 자동 생성(값 비공개)' : '');
      }
      return { employees: allEmployees_().map(function (x) { return publicUser_(x.emp, true); }), tempPin: tempPin };
    }

    case 'resetPin': {
      emp = auth_(token, true);
      var target2 = findEmployeeRow_(String(p.empNo || '').toUpperCase());
      if (!target2) throw apiErr_('EMP_NOT_FOUND', '직원을 찾을 수 없습니다.');
      var np = digitsOnly_(p.newPin);
      if (!np) np = genPin_(6);
      if (!/^\d{4,6}$/.test(np)) throw apiErr_('INVALID_PIN', '새 PIN은 숫자 4~6자리여야 합니다.');
      var salt2 = newSalt_();
      getSheet_('EMPLOYEES').getRange(target2.row, 6, 1, 2).setNumberFormat('@').setValues([[salt2, hashPin_(np, salt2)]]);
      audit_(emp, 'PIN초기화', '직원', target2.emp.empNo, '', '', cleanText_(p.reason, 200) || '관리자 PIN 초기화', 'PIN 값은 기록하지 않음');
      return { tempPin: np, employees: allEmployees_().map(function (x) { return publicUser_(x.emp, true); }) };
    }

    case 'resetDevice': {
      emp = auth_(token, true);
      var target3 = findEmployeeRow_(String(p.empNo || '').toUpperCase());
      if (!target3) throw apiErr_('EMP_NOT_FOUND', '직원을 찾을 수 없습니다.');
      if (!target3.emp.deviceId) throw apiErr_('NO_DEVICE', '이 직원은 아직 등록된 기기가 없습니다.');
      var oldDev = target3.emp.deviceId;
      getSheet_('EMPLOYEES').getRange(target3.row, 9, 1, 2).setNumberFormat('@').setValues([['', '']]);
      audit_(emp, '기기초기화', '직원', target3.emp.empNo, { 기기ID: oldDev }, { 기기ID: '' }, cleanText_(p.reason, 200) || '분실·교체로 인한 기기 초기화', '다음 출근 시 새 기기 자동 바인딩');
      return { employees: allEmployees_().map(function (x) { return publicUser_(x.emp, true); }) };
    }

    case 'saveEquipment':
    case 'saveWork':
    case 'saveTbm': {
      emp = auth_(token, 'MANAGER');
      var type = action === 'saveEquipment' ? 'equipment' : action === 'saveWork' ? 'work' : 'tbm';
      return saveAdminRecord_(emp, type, p);
    }

    case 'updateAttendance': {
      emp = auth_(token, 'MANAGER');
      return updateAttendance_(emp, p);
    }

    case 'setApproval': {
      emp = auth_(token, 'MANAGER');
      var at = String(p.type || ''), aid = p.id, st = String(p.status || '');
      if (!TYPE_META[at]) throw apiErr_('INVALID_INPUT', '기록 종류가 올바르지 않습니다.');
      if (APPROVAL.indexOf(st) < 0) throw apiErr_('INVALID_INPUT', '승인 상태 값이 올바르지 않습니다.');
      var listA = listRecords_(at);
      var hitA = null;
      for (var k = 0; k < listA.length; k++) if (listA[k].rec.id === aid) { hitA = listA[k]; break; }
      if (!hitA) throw apiErr_('RECORD_NOT_FOUND', '기록을 찾을 수 없습니다.');
      assertScope_(emp, hitA.rec.siteCode);
      var areason = cleanText_(p.reason, 200);
      if (st === '반려' && !areason) throw apiErr_('REASON_REQUIRED', '반려 사유를 입력해 주세요.');
      var prev = hitA.rec.status;
      hitA.rec.status = st; hitA.rec.approver = emp.name; hitA.rec.approvedAt = now;
      updateRow_(TYPE_META[at].sheetKey, hitA.row, toRow_(at, hitA.rec));
      audit_(emp, st === '승인' ? '승인' : st === '반려' ? '반려' : '승인대기', TYPE_META[at].label, aid, { 승인상태: prev }, { 승인상태: st }, areason || (st === '승인' ? '관리자 승인' : ''), '');
      return { record: hitA.rec };
    }

    case 'deleteRecord': {
      emp = auth_(token, true);
      var dt = String(p.type || ''), did = p.id;
      if (!TYPE_META[dt]) throw apiErr_('INVALID_INPUT', '기록 종류가 올바르지 않습니다.');
      var dreason = cleanText_(p.reason, 200);
      if (!dreason) throw apiErr_('REASON_REQUIRED', '삭제 사유를 입력해 주세요. (감사로그에 보존됩니다)');
      var listD = listRecords_(dt);
      var hitD = null;
      for (var d = 0; d < listD.length; d++) if (listD[d].rec.id === did) { hitD = listD[d]; break; }
      if (!hitD) throw apiErr_('RECORD_NOT_FOUND', '기록을 찾을 수 없습니다.');
      deleteRow_(TYPE_META[dt].sheetKey, hitD.row);
      audit_(emp, '삭제', TYPE_META[dt].label, did, hitD.rec, '', dreason, '삭제 전 원본은 감사로그에 보존');
      return { deleted: did };
    }

    case 'getAuditLog': {
      auth_(token, true);
      var aq = cleanText_(p.q, 40).toLowerCase();
      var af = isDateStr_(p.from) ? p.from : '';
      var ato = isDateStr_(p.to) ? p.to : '';
      var act = cleanText_(p.actionType, 30);
      var logs = [];
      readAll_('AUDIT').forEach(function (x) {
        var r = auditFromRow_(x.v);
        var dt2 = r.at.slice(0, 10);
        if (af && dt2 < af) return;
        if (ato && dt2 > ato) return;
        if (act && r.action !== act) return;
        if (aq) {
          var hay = (r.actorName + ' ' + r.actorEmpNo + ' ' + r.action + ' ' + r.target + ' ' + r.targetId + ' ' + r.reason + ' ' + r.before + ' ' + r.after + ' ' + r.note).toLowerCase();
          if (hay.indexOf(aq) < 0) return;
        }
        logs.push(r);
      });
      logs.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : (a.id < b.id ? 1 : -1); });
      return { logs: logs.slice(0, 300), total: logs.length };
    }

    default:
      throw apiErr_('UNKNOWN_ACTION', '알 수 없는 요청입니다: ' + action);
  }
}

function sortDesc_(a, b) {
  var da = a.date || '', db = b.date || '';
  if (da !== db) return da < db ? 1 : -1;
  var ta = a.createdAt || a.inTime || '', tb = b.createdAt || b.inTime || '';
  return ta < tb ? 1 : ta > tb ? -1 : 0;
}
function matchesQ_(rec, q) {
  var s = (rec.empNo || '') + ' ' + (rec.name || '') + ' ' + (rec.siteName || '') + ' ' + (rec.vendor || '') + ' ' + (rec.driver || '') + ' ' +
    (rec.trade || '') + ' ' + (rec.location || '') + ' ' + (rec.title || '') + ' ' + (rec.createdBy || '') + ' ' + (rec.content || '');
  return s.toLowerCase().indexOf(q) >= 0;
}

/* ============================================================
   출퇴근 (근로자 본인)
============================================================ */
function doClockIn_(emp, p) {
  var sites = allSites_();
  var site = findSite_(sites, String(p.siteCode || '').toUpperCase());
  if (!site || (!site.active && emp.role !== 'ADMIN')) throw apiErr_('SITE_INVALID', '선택한 사업장을 사용할 수 없습니다.');
  var allowed = allowedList_(emp);
  if (allowed && allowed.indexOf(site.code) < 0) throw apiErr_('SITE_FORBIDDEN', '이 사업장에 출근할 권한이 없습니다.');
  var lat = Number(p.lat), lng = Number(p.lng);
  if ((!p.lat && !p.lng) || !validCoord_(lat, lng)) throw apiErr_('GPS_REQUIRED', '위치 정보가 없습니다. 위치 권한을 허용하고 다시 시도해 주세요.');
  var judge = judgePosition_(site, lat, lng);
  if (judge.verdict === '반경외(차단)') throw apiErr_('OUT_OF_RANGE_BLOCKED', '허용 반경(' + site.radius + 'm) 밖 ' + judge.dist + 'm 지점에서는 출근이 차단됩니다. 현장 도착 후 다시 시도해 주세요.');
  var today = todayStr_();
  var list = listRecords_('attendance');
  for (var i = 0; i < list.length; i++) {
    if (list[i].rec.date === today && list[i].rec.empNo === emp.empNo) {
      throw apiErr_('ALREADY_CLOCKED_IN', '오늘은 이미 출근을 등록했습니다. (출근 ' + String(list[i].rec.inTime).slice(11, 16) + ')');
    }
  }
  var devStatus = deviceCheck_(emp, cleanText_(p.deviceId, 60), '출근');
  var photoUrl = savePhoto_(p.photo, emp.empNo, '출근');
  var nowDate = new Date();
  var inTime = fmtDT_(nowDate);
  var late = kstTimeOf_(nowDate).slice(0, 5) > (site.startTime || '08:00') ? '지각' : '';
  var rec = {
    id: newId_('attendance', today), date: today, empNo: emp.empNo, name: emp.name, siteCode: site.code, siteName: site.name,
    inTime: inTime, inLat: round6_(lat), inLng: round6_(lng), inAcc: p.acc == null || p.acc === '' ? null : Math.round(Number(p.acc)),
    inDist: judge.dist, inPos: judge.verdict, inDevice: cleanText_(p.deviceId, 60), inDeviceStatus: devStatus, inPhoto: photoUrl,
    inMemo: cleanText_(p.memo, 200), outTime: '', outLat: null, outLng: null, outAcc: null, outDist: null, outPos: '',
    outDevice: '', outDeviceStatus: '', outPhoto: '', outMemo: '', late: late, status: '승인대기',
    approver: '', approvedAt: '', editor: '', editedAt: ''
  };
  appendRow_('ATTENDANCE', attToRow_(rec));
  audit_(emp, '출근', '출퇴근기록', rec.id, '', { 일자: today, 사업장: site.name, 출근시각: inTime, 위치판정: judge.verdict, 거리m: judge.dist }, '', '서버 시각 기록');
  return { record: rec, late: late === '지각', verdict: judge.verdict, dist: judge.dist };
}

function doClockOut_(emp, p) {
  var today = todayStr_();
  var list = listRecords_('attendance');
  var hit = null;
  for (var i = 0; i < list.length; i++) {
    if (list[i].rec.date === today && list[i].rec.empNo === emp.empNo) { hit = list[i]; break; }
  }
  if (!hit) throw apiErr_('NO_CLOCK_IN', '오늘 출근 기록이 없어 퇴근을 등록할 수 없습니다. 먼저 출근을 등록해 주세요.');
  if (hit.rec.outTime) throw apiErr_('ALREADY_CLOCKED_OUT', '오늘은 이미 퇴근을 등록했습니다. (퇴근 ' + String(hit.rec.outTime).slice(11, 16) + ')');
  var site = findSite_(allSites_(), hit.rec.siteCode);
  if (!site) throw apiErr_('SITE_INVALID', '출근한 사업장 정보를 찾을 수 없습니다. 관리자에게 문의하세요.');
  var lat = Number(p.lat), lng = Number(p.lng);
  if ((!p.lat && !p.lng) || !validCoord_(lat, lng)) throw apiErr_('GPS_REQUIRED', '위치 정보가 없습니다. 위치 권한을 허용하고 다시 시도해 주세요.');
  var judge = judgePosition_(site, lat, lng);
  if (judge.verdict === '반경외(차단)') throw apiErr_('OUT_OF_RANGE_BLOCKED', '허용 반경(' + site.radius + 'm) 밖 ' + judge.dist + 'm 지점에서는 퇴근이 차단됩니다. 현장 도착 후 다시 시도해 주세요.');
  var devStatus = deviceCheck_(emp, cleanText_(p.deviceId, 60), '퇴근');
  var photoUrl = savePhoto_(p.photo, emp.empNo, '퇴근');
  var nowDate = new Date();
  var rec = hit.rec;
  rec.outTime = fmtDT_(nowDate);
  rec.outLat = round6_(lat); rec.outLng = round6_(lng);
  rec.outAcc = p.acc == null || p.acc === '' ? null : Math.round(Number(p.acc));
  rec.outDist = judge.dist; rec.outPos = judge.verdict;
  rec.outDevice = cleanText_(p.deviceId, 60); rec.outDeviceStatus = devStatus;
  rec.outPhoto = photoUrl; rec.outMemo = cleanText_(p.memo, 200);
  updateRow_('ATTENDANCE', hit.row, attToRow_(rec));
  audit_(emp, '퇴근', '출퇴근기록', rec.id, '', { 퇴근시각: rec.outTime, 위치판정: judge.verdict, 거리m: judge.dist }, '', '서버 시각 기록');
  return { record: rec, verdict: judge.verdict, dist: judge.dist };
}

/* ============================================================
   관리자 기록 저장/수정
============================================================ */
function saveAdminRecord_(emp, type, p) {
  var inp = p.record || {};
  var reason = cleanText_(p.reason, 200);
  var isNew = !inp.id;
  var list = listRecords_(type);
  var hit = null;
  if (!isNew) {
    for (var i = 0; i < list.length; i++) if (list[i].rec.id === inp.id) { hit = list[i]; break; }
    if (!hit) throw apiErr_('RECORD_NOT_FOUND', '기록을 찾을 수 없습니다.');
    assertScope_(emp, hit.rec.siteCode);
    if (!reason) throw apiErr_('REASON_REQUIRED', '수정 사유를 입력해 주세요. (감사로그에 기록됩니다)');
  }
  var date = isDateStr_(inp.date) ? inp.date : todayStr_();
  var site = findSite_(allSites_(), String(inp.siteCode || '').toUpperCase());
  if (!site) throw apiErr_('SITE_INVALID', '사업장을 선택해 주세요.');
  assertScope_(emp, site.code);
  var now = nowStr_();
  var rec;

  if (type === 'equipment') {
    var eName = cleanText_(inp.name, 50), eQty = Math.round(Number(inp.qty)), eHours = Number(inp.hours);
    if (!eName) throw apiErr_('INVALID_RECORD', '장비명을 입력해 주세요.');
    if (!(eQty >= 1 && eQty <= 999)) throw apiErr_('INVALID_RECORD', '대수는 1~999 사이 숫자로 입력해 주세요.');
    if (!(isFinite(eHours) && eHours >= 0 && eHours <= 24)) throw apiErr_('INVALID_RECORD', '가동시간은 0~24시간 사이로 입력해 주세요.');
    rec = { date: date, siteCode: site.code, siteName: site.name, name: eName, spec: cleanText_(inp.spec, 50), qty: eQty,
      vendor: cleanText_(inp.vendor, 50), driver: cleanText_(inp.driver, 30), hours: Math.round(eHours * 10) / 10, memo: cleanText_(inp.memo, 300) };
  } else if (type === 'work') {
    var trade = cleanText_(inp.trade, 50), content = cleanText_(inp.content, 1000), workers = Math.round(Number(inp.workers));
    if (!trade) throw apiErr_('INVALID_RECORD', '공종을 입력해 주세요.');
    if (!content) throw apiErr_('INVALID_RECORD', '작업내용을 입력해 주세요.');
    if (!(workers >= 0 && workers <= 9999)) throw apiErr_('INVALID_RECORD', '투입인원은 0 이상 숫자로 입력해 주세요.');
    rec = { date: date, siteCode: site.code, siteName: site.name, trade: trade, location: cleanText_(inp.location, 80), content: content,
      workers: workers, nextPlan: cleanText_(inp.nextPlan, 500), notes: cleanText_(inp.notes, 500) };
  } else {
    var title = cleanText_(inp.title, 80), risk = cleanText_(inp.risk, 1000), measures = cleanText_(inp.measures, 1000);
    var attendees = Math.round(Number(inp.attendees));
    var ppe = Array.isArray(inp.ppe) ? inp.ppe.map(function (x) { return cleanText_(x, 20); }).filter(Boolean)
      : String(inp.ppe || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!title) throw apiErr_('INVALID_RECORD', '작업명을 입력해 주세요.');
    if (!risk) throw apiErr_('INVALID_RECORD', '위험성 평가(위험요인)를 입력해 주세요.');
    if (!measures) throw apiErr_('INVALID_RECORD', '안전대책을 입력해 주세요.');
    if (!(attendees >= 1 && attendees <= 9999)) throw apiErr_('INVALID_RECORD', '참석 인원은 1명 이상 입력해 주세요.');
    if (!inp.signConfirm) throw apiErr_('TBM_SIGN_REQUIRED', 'TBM 참석자 서명·확인을 체크해 주세요.');
    var signImage = inp.signImage ? String(inp.signImage) : '';
    if (signImage) {
      if (!/^data:image\/(png|jpeg);base64,/.test(signImage)) throw apiErr_('INVALID_RECORD', '서명 이미지 형식이 올바르지 않습니다.');
      if (signImage.length > MAX_SIGN_CHARS) throw apiErr_('SIGN_TOO_LARGE', '서명 이미지가 너무 큽니다. 서명을 조금 작게 다시 그려 주세요.');
    }
    rec = { date: date, siteCode: site.code, siteName: site.name, title: title, risk: risk, measures: measures, ppe: ppe.join(', '),
      attendees: attendees, attendeeNames: cleanText_(inp.attendeeNames, 500), signConfirm: '확인', signImage: signImage };
  }

  if (isNew) {
    rec.id = newId_(type, date);
    rec.createdBy = emp.name; rec.createdAt = now; rec.status = '승인대기'; rec.editor = ''; rec.editedAt = '';
    appendRow_(TYPE_META[type].sheetKey, toRow_(type, rec));
    audit_(emp, '생성', TYPE_META[type].label, rec.id, '', rec, cleanText_(p.reason, 200) || '관리자 신규 등록', '');
    return { record: rec };
  }
  var before = {}, after = {}, changedB = {}, changedA = {};
  Object.keys(rec).forEach(function (k) {
    before[k] = hit.rec[k];
    if (JSON.stringify(hit.rec[k]) !== JSON.stringify(rec[k])) { changedB[k] = hit.rec[k]; changedA[k] = rec[k]; }
  });
  var merged = {};
  Object.keys(hit.rec).forEach(function (k) { merged[k] = hit.rec[k]; });
  Object.keys(rec).forEach(function (k) { merged[k] = rec[k]; });
  merged.editor = emp.name; merged.editedAt = now;
  updateRow_(TYPE_META[type].sheetKey, hit.row, toRow_(type, merged));
  audit_(emp, '수정', TYPE_META[type].label, inp.id, changedB, changedA, reason, '');
  return { record: merged };
}

function updateAttendance_(emp, p) {
  var ch = p.changes || {};
  var reason = cleanText_(p.reason, 200);
  var list = listRecords_('attendance');
  var hit = null;
  for (var i = 0; i < list.length; i++) if (list[i].rec.id === p.id) { hit = list[i]; break; }
  if (!hit) throw apiErr_('RECORD_NOT_FOUND', '출퇴근 기록을 찾을 수 없습니다.');
  var orig = hit.rec;
  assertScope_(emp, orig.siteCode);
  if (!reason) throw apiErr_('REASON_REQUIRED', '수정 사유를 입력해 주세요. (감사로그에 기록됩니다)');
  var upd = {};
  Object.keys(orig).forEach(function (k) { upd[k] = orig[k]; });

  function normDT(v, label) {
    if (!v) return '';
    var s = String(v).replace('T', ' ').trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) s += ':00';
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) throw apiErr_('INVALID_TIME', label + ' 시각 형식이 올바르지 않습니다.');
    return s;
  }
  if (ch.inTime !== undefined) {
    var inT = normDT(ch.inTime, '출근');
    if (!inT) throw apiErr_('INVALID_TIME', '출근 시각은 비울 수 없습니다. 기록 자체를 삭제해야 하면 [삭제]를 이용해 주세요.');
    if (inT.slice(0, 10) !== orig.date) throw apiErr_('INVALID_TIME', '출근 날짜는 기록 날짜(' + orig.date + ')와 같아야 합니다. 날짜가 다르면 기존 기록을 삭제하고 다시 등록해 주세요.');
    upd.inTime = inT;
  }
  if (ch.outTime !== undefined) {
    var outT = ch.outTime ? normDT(ch.outTime, '퇴근') : '';
    if (outT) {
      if (outT.slice(0, 10) !== orig.date) throw apiErr_('INVALID_TIME', '퇴근 날짜는 기록 날짜(' + orig.date + ')와 같아야 합니다.');
      if (outT <= upd.inTime) throw apiErr_('INVALID_TIME', '퇴근 시각은 출근 시각보다 늦어야 합니다.');
    }
    upd.outTime = outT;
  }
  if (ch.inMemo !== undefined) upd.inMemo = cleanText_(ch.inMemo, 200);
  if (ch.outMemo !== undefined) upd.outMemo = cleanText_(ch.outMemo, 200);
  var siteForLate = findSite_(allSites_(), upd.siteCode);
  if (siteForLate) upd.late = upd.inTime.slice(11, 16) > (siteForLate.startTime || '08:00') ? '지각' : '';
  var diffB = {}, diffA = {};
  ['inTime', 'outTime', 'inMemo', 'outMemo', 'late'].forEach(function (k) {
    if (JSON.stringify(orig[k]) !== JSON.stringify(upd[k])) { diffB[k] = orig[k]; diffA[k] = upd[k]; }
  });
  upd.editor = emp.name; upd.editedAt = nowStr_();
  updateRow_('ATTENDANCE', hit.row, attToRow_(upd));
  audit_(emp, '수정', '출퇴근기록', upd.id, diffB, diffA, reason, '관리자 수정');
  return { record: upd };
}
