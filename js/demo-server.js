/* demo-server.js — 서버 없이 바로 체험하는 '데모 서버'.
   실제 백엔드(backend/Code.gs)와 같은 API 동작·검증 규칙(서버 시각, GPS 하버사인, 기기 바인딩,
   중복/역순 차단, 감사로그)을 브라우저 안에서 똑같이 흉내 냅니다. 가상 데이터만 사용합니다. */
(function (root) {
  'use strict';
  var GA = root.GA, U = GA.util;
  var DB_KEY = 'gt_att_demo_db_v1';
  var DB_VERSION = 5;
  var MAX_SITES = 50;
  var SESSION_TTL_MS = 12 * 3600 * 1000;
  var MAX_PHOTO_CHARS = 500000;
  var MAX_SIGN_CHARS = 45000;
  var SITE_TYPES = ['본사', '공장', '지사', '현장'];
  var OUT_POLICIES = ['경고', '차단'];
  var ROLES = ['WORKER', 'SITE_ADMIN', 'ADMIN'];
  var STATUSES = ['재직', '휴직', '퇴사'];
  var APPROVAL = ['승인대기', '승인', '반려'];
  var TYPE_META = {
    attendance: { sheet: '출퇴근기록', prefix: 'ATT' },
    equipment: { sheet: '장비투입', prefix: 'EQP' },
    work: { sheet: '금일작업', prefix: 'WRK' },
    tbm: { sheet: 'TBM일지', prefix: 'TBM' }
  };

  function ApiErr(code, message) { var e = new Error(message); e.code = code; return e; }
  function nowStr() { return U.kstDateTime(new Date()); }
  function todayStr() { return U.kstDate(new Date()); }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function jstr(o) { try { return o == null ? '' : JSON.stringify(o); } catch (e) { return ''; } }
  function isDateStr(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !!U.parseKst(s); }
  function isTimeHM(s) { return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }
  function round6(n) { return Math.round(Number(n) * 1e6) / 1e6; }
  function digitsOnly(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }

  /* 데모 전용 PIN 해시 (실제 백엔드는 SHA-256+솔트). 평문 PIN은 저장하지 않습니다. */
  function demoHash(salt, pin) {
    var s = salt + ':' + pin, h1 = 0x811c9dc5, h2 = 0x1b873593;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 ^= c; h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 = (h2 + c * (i + 7)) >>> 0; h2 = Math.imul(h2 ^ (h2 >>> 13), 0x85ebca6b) >>> 0;
    }
    var h3 = 0x27d4eb2f;
    for (var j = s.length - 1; j >= 0; j--) { h3 ^= s.charCodeAt(j); h3 = Math.imul(h3, 0x165667b1) >>> 0; h3 ^= h3 >>> 15; }
    return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8) + ('00000000' + h3.toString(16)).slice(-8);
  }
  function makeSalt() {
    var a = new Uint8Array(8);
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(a); else for (var i = 0; i < 8; i++) a[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  function genPin(len) {
    var s = '';
    for (var i = 0; i < (len || 6); i++) s += Math.floor(Math.random() * 10);
    return s;
  }
  function newToken() { return 'DEMO-' + U.uid('T').slice(2) + '-' + U.uid('S').slice(2); }

  /* ---------- 시드 데이터 ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function pick(rnd, arr) { return arr[Math.floor(rnd() * arr.length)]; }
  function randInt(rnd, a, b) { return a + Math.floor(rnd() * (b - a + 1)); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function addMinHM(hm, minutes) {
    var m = U.hmToMin(hm) + minutes;
    m = ((m % 1440) + 1440) % 1440;
    return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60) + ':00';
  }
  function dowOf(dateStr) { return U.kstDow(U.parseKst(dateStr)); }

  function seedDB() {
    var rnd = mulberry32(20261228);
    var db = { version: DB_VERSION, seededAt: nowStr(), sites: [], employees: [], attendance: [], equipment: [], work: [], tbm: [], audit: [], sessions: {}, loginFails: {}, seq: 1 };

    /* 사업장 8곳 (모두 가상 데모 좌표) */
    db.sites = [
      { code: 'HQ', name: '본사', type: '본사', address: '부산 해운대구 센텀 (데모 좌표)', lat: 35.1720, lng: 129.1280, radius: 150, outPolicy: '경고', startTime: '08:30', active: true, memo: '대표이사실·경영지원·설계팀' },
      { code: 'FAC-01', name: '양산공장', type: '공장', address: '경남 양산시 산업단지 (데모 좌표)', lat: 35.3350, lng: 129.0370, radius: 300, outPolicy: '경고', startTime: '08:00', active: true, memo: '커튼월 가공·조립' },
      { code: 'BR-SEOUL', name: '서울지사', type: '지사', address: '서울 강서구 마곡 (데모 좌표)', lat: 37.5600, lng: 126.8250, radius: 150, outPolicy: '경고', startTime: '09:00', active: true, memo: '영업·견적·설계' },
      { code: 'SITE-A', name: '해운대센텀 현장', type: '현장', address: '부산 해운대구 우동 (데모 좌표)', lat: 35.1690, lng: 129.1310, radius: 200, outPolicy: '경고', startTime: '07:00', active: true, memo: '알루미늄 커튼월 설치' },
      { code: 'SITE-B', name: '마곡MICE 현장', type: '현장', address: '서울 강서구 마곡동 (데모 좌표)', lat: 37.5670, lng: 126.8290, radius: 200, outPolicy: '경고', startTime: '07:00', active: true, memo: '복합판넬·유리 시공' },
      { code: 'SITE-C', name: '용인FAB 현장', type: '현장', address: '경기 용인시 처인구 (데모 좌표)', lat: 37.2340, lng: 127.2010, radius: 250, outPolicy: '차단', startTime: '07:00', active: true, memo: '반경 밖 출근 차단 현장' },
      { code: 'SITE-D', name: '송도바이오 현장', type: '현장', address: '인천 연수구 송도동 (데모 좌표)', lat: 37.3890, lng: 126.6400, radius: 200, outPolicy: '경고', startTime: '07:00', active: true, memo: '외장 마감' },
      { code: 'SITE-E', name: '창원방음벽 현장', type: '현장', address: '경남 창원시 의창구 (데모 좌표)', lat: 35.2280, lng: 128.6810, radius: 300, outPolicy: '경고', startTime: '07:00', active: true, memo: '터널 진입부 방음벽' }
    ];

    function mkEmp(empNo, name, pin, siteCode, position, role, allowedSites) {
      var salt = makeSalt();
      return { empNo: empNo, name: name, siteCode: siteCode, position: position, role: role, salt: salt, pinHash: demoHash(salt, pin), allowedSites: allowedSites, deviceId: '', deviceAt: '', status: '재직', createdAt: nowStr() };
    }
    db.employees = [
      mkEmp('A0001', '관리자(데모)', '9001', 'HQ', '대표·관리자', 'ADMIN', ['HQ', 'FAC-01', 'BR-SEOUL', 'SITE-A', 'SITE-B', 'SITE-C', 'SITE-D', 'SITE-E']),
      mkEmp('S1001', '현장소장(데모)', '8001', 'SITE-A', '현장소장', 'SITE_ADMIN', ['SITE-A']),
      mkEmp('W1001', '홍길동', '1001', 'SITE-A', '현장반장', 'WORKER', ['SITE-A', 'HQ']),
      mkEmp('W1002', '김영수', '1002', 'FAC-01', '생산팀', 'WORKER', ['FAC-01']),
      mkEmp('W1003', '이민수', '1003', 'SITE-B', '현장관리', 'WORKER', ['SITE-B', 'SITE-C']),
      mkEmp('W1004', '박지훈', '1004', 'HQ', '경영지원', 'WORKER', ['HQ', 'BR-SEOUL'])
    ];

    var sitesByCode = {};
    db.sites.forEach(function (s) { sitesByCode[s.code] = s; });
    var empByNo = {};
    db.employees.forEach(function (e) { empByNo[e.empNo] = e; });
    var workers = ['S1001', 'W1001', 'W1002', 'W1003', 'W1004'];

    var idSeq = {};
    function nextId(prefix, date) {
      var d = (date || todayStr()).replace(/-/g, '');
      var k = prefix + d; idSeq[k] = (idSeq[k] || 0) + 1;
      return prefix + '-' + d + '-' + ('000' + idSeq[k]).slice(-3);
    }

    /* 과거 12일 (일요일 제외) 기록 */
    var today = todayStr();
    var dates = [];
    for (var back = 12; back >= 1; back--) {
      var dstr = U.kstAddDays(today, -back);
      if (dowOf(dstr) !== 0) dates.push(dstr);
    }

    var equipPool = [
      ['타워크레인', 'T형 8t', '한성중기', '8시간'],
      ['이동식 크레인', '25t', '대성크레인', '6시간'],
      ['고소작업차(스카이차)', '18m', '부산스카이', '7시간'],
      ['지게차', '3t', '협력사 직영', '8시간'],
      ['전동 스캐폴딩', '6m', '세종장비', '5시간'],
      ['유리 흡착기', '600kg', '글라스테크', '4시간'],
      ['커튼월 양중기', '1.5t', '한성중기', '8시간'],
      ['용접기', '400A', '현장 보유', '3시간']
    ];
    var workTrades = ['알루미늄 커튼월 설치', '복합판넬 설치', '유리 시공', '창호 설치', '실링(코킹)', '철골 보강', '방수 공사', '금속 외장 마감'];
    var workPlaces = ['동측 외벽 5층', '서측 커튼월 3~4층', '남측 로비 전면', '북측 계단실', '옥상 파라펫', '지하 1층 주차장 입구'];
    var tbmTitles = ['외벽 커튼월 양중 작업', '고소작업차 탑승 작업', '유리 판넬 설치 작업', '용접·절단 작업', '자재 하역 작업', '실링·코킹 작업'];
    var tbmRisks = ['중량물 양중 중 낙하·협착 위험, 강풍 시 판넬 흔들림', '고소 작업 중 추락 위험, 작업발판 미고정', '유리 파손·절단으로 인한 베임 위험', '용접 불꽃 비산으로 화재 위험', '지게차·크레인 동선 겹침으로 충돌 위험'];
    var tbmMeasures = ['작업 전 양중 로프·훅 점검, 하부 통제선 설치 및 신호수 배치', '안전대 걸이 고정 확인, 작업발판 볼트 체결 점검', '방호 장갑 착용, 유리 모서리 보호대 부착', '소화기 비치, 가연물 제거, 화기감시자 배치', '차량 유도선 설정, 신호수 신호에 따라 이동'];
    var ppeSets = ['안전모, 안전화, 안전대, 안전장갑', '안전모, 안전화, 보안경, 방진마스크, 안전장갑', '안전모, 안전화, 안전대, 보안경, 안전장갑', '안전모, 안전화, 방진마스크, 안전장갑'];
    var namesPool = ['홍길동', '김영수', '이민수', '박지훈', '최현장', '정안전', '강작업', '윤품질', '조설계', '한견적'];

    function makeAtt(date, emp, site, inHHMM, outHHMM, opts) {
      opts = opts || {};
      var inTime = date + ' ' + inHHMM + ':00';
      var late = inHHMM > (site.startTime || '08:00') ? '지각' : '';
      var dist = opts.dist != null ? opts.dist : randInt(rnd, 2, Math.max(5, Math.floor(site.radius * 0.5)));
      var pos = dist <= site.radius ? '정상' : (site.outPolicy === '차단' ? '반경외(차단)' : '반경외(경고)');
      var rec = {
        id: nextId('ATT', date), date: date, empNo: emp.empNo, name: emp.name, siteCode: site.code, siteName: site.name,
        inTime: inTime, inLat: round6(site.lat + (rnd() - 0.5) * 0.0008), inLng: round6(site.lng + (rnd() - 0.5) * 0.0008), inAcc: randInt(rnd, 5, 18),
        inDist: dist, inPos: pos, inDevice: 'DEMO-SEED-' + emp.empNo, inDeviceStatus: '정상', inPhoto: '', inMemo: opts.inMemo || '',
        outTime: outHHMM ? date + ' ' + outHHMM + ':00' : '', outLat: null, outLng: null, outAcc: null, outDist: null, outPos: '', outDevice: '', outDeviceStatus: '', outPhoto: '', outMemo: '',
        late: late, status: opts.status || (rnd() < 0.8 ? '승인' : '승인대기'), approver: '', approvedAt: '', editor: '', editedAt: ''
      };
      if (outHHMM) {
        rec.outLat = round6(site.lat + (rnd() - 0.5) * 0.0008); rec.outLng = round6(site.lng + (rnd() - 0.5) * 0.0008); rec.outAcc = randInt(rnd, 5, 18);
        rec.outDist = randInt(rnd, 2, Math.max(5, Math.floor(site.radius * 0.5)));
        rec.outPos = rec.outDist <= site.radius ? '정상' : (site.outPolicy === '차단' ? '반경외(차단)' : '반경외(경고)');
        rec.outDevice = 'DEMO-SEED-' + emp.empNo; rec.outDeviceStatus = '정상';
      }
      if (rec.status === '승인') { rec.approver = '관리자(데모)'; rec.approvedAt = date + ' 18:00:00'; }
      return rec;
    }

    dates.forEach(function (date) {
      var dow = dowOf(date);
      var daySites = {};
      // 출퇴근
      workers.forEach(function (empNo) {
        var emp = empByNo[empNo];
        var chance = dow === 6 ? 0.45 : 0.88;
        if (rnd() > chance) return;
        var siteCode = pick(rnd, emp.allowedSites);
        var site = sitesByCode[siteCode];
        var startMin = U.hmToMin(site.startTime);
        var inMin = startMin + randInt(rnd, -15, 35);
        inMin = Math.max(0, Math.min(1439, inMin));
        var inHHMM = pad2(Math.floor(inMin / 60)) + ':' + pad2(inMin % 60);
        var workMin = randInt(rnd, 470, 610);
        var outHHMM = addMinHM(inHHMM, workMin).slice(0, 5);
        var badPos = rnd() < 0.08 && site.outPolicy === '경고';
        var rec = makeAtt(date, emp, site, inHHMM, outHHMM, { dist: badPos ? site.radius + randInt(rnd, 60, 240) : null });
        db.attendance.push(rec);
        daySites[siteCode] = daySites[siteCode] || true;
      });

      // 장비투입 / 금일작업 / TBM — 출근 기록이 있는 사업장 위주로
      var codes = Object.keys(daySites);
      if (!codes.length) return;
      codes.forEach(function (code) {
        var site = sitesByCode[code];
        if (site.type === '현장' || site.type === '공장') {
          if (rnd() < 0.75) {
            var e = pick(rnd, equipPool);
            db.equipment.push({
              id: nextId('EQP', date), date: date, siteCode: site.code, siteName: site.name,
              name: e[0], spec: e[1], qty: randInt(rnd, 1, 2), vendor: e[2], driver: pick(rnd, namesPool),
              hours: Number(String(e[3]).replace(/[^0-9.]/g, '')) || 6, memo: rnd() < 0.4 ? '오전 반입, 오후 철수 예정' : '',
              createdBy: '관리자(데모)', createdAt: date + ' 08:05:00', status: rnd() < 0.7 ? '승인' : '승인대기', editor: '', editedAt: ''
            });
          }
          if (rnd() < 0.85) {
            db.work.push({
              id: nextId('WRK', date), date: date, siteCode: site.code, siteName: site.name,
              trade: pick(rnd, workTrades), location: pick(rnd, workPlaces),
              content: pick(rnd, workTrades) + ' 구간 시공 및 마감 점검. 자재 반입 후 레벨 측정 실시.',
              workers: randInt(rnd, 4, 14),
              nextPlan: rnd() < 0.6 ? '내일 오전 이어서 시공, 실링 마감 예정' : '내일 자재 추가 반입 예정',
              notes: rnd() < 0.3 ? '오후 강풍으로 고소작업 30분 중단' : '',
              createdBy: '관리자(데모)', createdAt: date + ' 17:10:00', status: rnd() < 0.7 ? '승인' : '승인대기', editor: '', editedAt: ''
            });
          }
          if (rnd() < 0.8) {
            var ti = Math.floor(rnd() * tbmTitles.length);
            var attCount = randInt(rnd, 4, 12);
            var nameStart = randInt(rnd, 0, namesPool.length - 1);
            var attNames = [];
            for (var n = 0; n < Math.min(attCount, 6); n++) attNames.push(namesPool[(nameStart + n) % namesPool.length]);
            db.tbm.push({
              id: nextId('TBM', date), date: date, siteCode: site.code, siteName: site.name,
              title: tbmTitles[ti], risk: tbmRisks[ti], measures: tbmMeasures[ti], ppe: ppeSets[ti % ppeSets.length],
              attendees: attCount, attendeeNames: attNames.join(', ') + (attCount > 6 ? ' 외 ' + (attCount - 6) + '명' : ''),
              signConfirm: '확인', signImage: '', createdBy: '관리자(데모)', createdAt: date + ' 07:05:00',
              status: rnd() < 0.75 ? '승인' : '승인대기', editor: '', editedAt: ''
            });
          }
        } else {
          if (rnd() < 0.4) {
            db.work.push({
              id: nextId('WRK', date), date: date, siteCode: site.code, siteName: site.name,
              trade: '마감·점검', location: '본관', content: '현장 자재·견적 검토 및 납품 일정 협의',
              workers: randInt(rnd, 1, 3), nextPlan: '내일 발주서 정리', notes: '',
              createdBy: '관리자(데모)', createdAt: date + ' 17:20:00', status: '승인', editor: '', editedAt: ''
            });
          }
        }
      });
    });

    /* 오늘: W1001 은 출근 전(비워 둠 — 체험용), 나머지 3명은 '지금' 이전 시각으로 오늘 기록을 만든다(미래 시각 금지). */
    var nowShift = new Date(new Date().getTime() + 9 * 3600 * 1000);
    var nowMin = nowShift.getUTCHours() * 60 + nowShift.getUTCMinutes();
    function hhmmOf(min) { min = Math.max(1, Math.min(1439, Math.round(min))); return ('0' + Math.floor(min / 60)).slice(-2) + ':' + ('0' + (min % 60)).slice(-2); }
    function startMinOf(sc) { var m = U.hmToMin(sitesByCode[sc].startTime); return m == null ? 480 : m; }
    var t1 = nowMin >= startMinOf('FAC-01') ? Math.min(nowMin - 5, startMinOf('FAC-01') - 6) : Math.max(5, nowMin - 30);
    var t2 = nowMin >= startMinOf('SITE-B') ? Math.min(nowMin - 5, startMinOf('SITE-B') + 25) : Math.max(5, nowMin - 45);
    var t3 = nowMin >= startMinOf('HQ') ? Math.min(nowMin - 5, startMinOf('HQ') - 8) : Math.max(5, nowMin - 20);
    db.attendance.push(makeAtt(today, empByNo.W1002, sitesByCode['FAC-01'], hhmmOf(t1), '', { status: '승인대기' }));
    db.attendance.push(makeAtt(today, empByNo.W1003, sitesByCode['SITE-B'], hhmmOf(t2), '', { dist: 320, inMemo: '지게차 진입로 정체로 5분 지연, 현장 외 주차장에서 등록', status: '승인대기' }));
    db.attendance.push(makeAtt(today, empByNo.W1004, sitesByCode['HQ'], hhmmOf(t3), '', { status: '승인' }));
    // 오늘 장비·작업·TBM (현장 중심) — 생성 시각도 지금 이전으로
    var todayDefs = [
      ['FAC-01', 0, true], ['SITE-B', 1, true], ['SITE-A', 2, false], ['SITE-D', 3, true]
    ];
    var eqpAt = today + ' ' + hhmmOf(Math.max(1, nowMin - 45)) + ':00';
    var workAt = today + ' ' + hhmmOf(Math.max(1, nowMin - 20)) + ':00';
    var tbmAt = today + ' ' + hhmmOf(Math.max(1, nowMin - 65)) + ':00';
    todayDefs.forEach(function (def) {
      var site = sitesByCode[def[0]], ti = def[1];
      var e = equipPool[(ti + 2) % equipPool.length];
      db.equipment.push({
        id: nextId('EQP', today), date: today, siteCode: site.code, siteName: site.name, name: e[0], spec: e[1], qty: randInt(rnd, 1, 2),
        vendor: e[2], driver: pick(rnd, namesPool), hours: Number(String(e[3]).replace(/[^0-9.]/g, '')) || 6,
        memo: ti === 1 ? '오후 2시 추가 투입' : '', createdBy: '관리자(데모)', createdAt: eqpAt, status: ti === 1 ? '승인대기' : '승인', editor: '', editedAt: ''
      });
      db.work.push({
        id: nextId('WRK', today), date: today, siteCode: site.code, siteName: site.name, trade: workTrades[ti % workTrades.length],
        location: workPlaces[ti % workPlaces.length], content: '금일 지정 구간 시공 진행, 안전 점검 후 작업 시작.',
        workers: randInt(rnd, 5, 12), nextPlan: '내일 동일 구간 이어서 시공', notes: ti === 1 ? '강풍 주의보 — 고소작업 시간 조정' : '',
        createdBy: '관리자(데모)', createdAt: workAt, status: ti === 0 ? '승인' : '승인대기', editor: '', editedAt: ''
      });
      if (def[2]) {
        db.tbm.push({
          id: nextId('TBM', today), date: today, siteCode: site.code, siteName: site.name, title: tbmTitles[ti % tbmTitles.length],
          risk: tbmRisks[ti % tbmRisks.length], measures: tbmMeasures[ti % tbmMeasures.length], ppe: ppeSets[ti % ppeSets.length],
          attendees: randInt(rnd, 5, 11), attendeeNames: '홍길동, 김영수, 이민수, 박지훈, 최현장 외', signConfirm: '확인', signImage: '',
          createdBy: '관리자(데모)', createdAt: tbmAt, status: '승인', editor: '', editedAt: ''
        });
      }
    });

    /* 감사로그 샘플: 과거 관리자 수정 1건 (시각도 지금 이전으로) */
    var editAt = today + ' ' + hhmmOf(Math.max(2, nowMin - 25)) + ':00';
    var initAt = today + ' ' + hhmmOf(Math.max(1, nowMin - 90)) + ':00';
    var editTarget = db.equipment[db.equipment.length - 3] || db.equipment[0];
    if (editTarget) {
      db.audit.push({
        id: nextId('LOG', today), at: editAt, actorEmpNo: 'A0001', actorName: '관리자(데모)', role: 'ADMIN',
        action: '수정', target: '장비투입', targetId: editTarget.id,
        before: jstr({ name: editTarget.name, qty: 1, hours: 4 }), after: jstr({ name: editTarget.name, qty: editTarget.qty, hours: editTarget.hours }),
        reason: '장비 대수·가동시간 입력 오류 정정', note: ''
      });
      editTarget.editor = '관리자(데모)'; editTarget.editedAt = editAt;
    }
    db.audit.push({
      id: nextId('LOG', today), at: initAt, actorEmpNo: 'A0001', actorName: '관리자(데모)', role: 'ADMIN',
      action: '시스템초기화', target: '시스템', targetId: '-', before: '', after: '', reason: '데모 데이터 자동 생성', note: '가상 테스트 데이터'
    });

    db.seq = 1000;
    return db;
  }

  /* ---------- DB 로드/저장 ---------- */
  var cache = null;
  function loadDB() {
    if (cache && cache.version === DB_VERSION) return cache;
    var db = U.lsGet(DB_KEY, null);
    if (!db || db.version !== DB_VERSION) { db = seedDB(); cache = db; saveDB(db); return db; }
    // 누락 필드 보정
    ['sites', 'employees', 'attendance', 'equipment', 'work', 'tbm', 'audit'].forEach(function (k) { if (!Array.isArray(db[k])) db[k] = []; });
    if (!db.sessions) db.sessions = {};
    if (!db.loginFails) db.loginFails = {};
    cache = db;
    return db;
  }
  function saveDB(db) {
    try {
      root.localStorage.setItem(DB_KEY, JSON.stringify(db));
    } catch (e) {
      throw ApiErr('STORAGE_FULL', '브라우저 저장 공간이 가득 찼습니다. [설정 > 데모 데이터 초기화] 후 다시 시도해 주세요. (사진은 작게 압축해 저장합니다)');
    }
  }

  function newId(db, prefix, date) {
    var d = (date || todayStr()).replace(/-/g, '');
    for (var tries = 0; tries < 20; tries++) {
      var id = prefix + '-' + d + '-' + ('000' + Math.floor(Math.random() * 9000 + 1000)).slice(-4);
      var exists = db.attendance.concat(db.equipment, db.work, db.tbm).some(function (r) { return r.id === id; });
      if (!exists) return id;
    }
    return prefix + '-' + d + '-' + Date.now().toString(36).toUpperCase().slice(-4);
  }

  /* ---------- 공통 ---------- */
  function allowedList(emp) {
    if (emp.role === 'ADMIN') return null; // 전체
    var list = Array.isArray(emp.allowedSites) ? emp.allowedSites.slice() : [];
    if (!list.length && emp.siteCode) list = [emp.siteCode];
    return list;
  }
  function accessibleSites(db, emp) {
    if (emp.role === 'ADMIN') return db.sites.map(clone);
    var list = allowedList(emp);
    return db.sites.filter(function (s) { return s.active && list.indexOf(s.code) >= 0; }).map(clone);
  }
  /* level: 'full'|true = 본사 관리자용(기기ID 포함) · 'manager' = 현장 관리자용(기기ID 제외) · 'self'|false = 본인 */
  function publicUser(emp, level) {
    var full = level === true || level === 'full';
    var own = !full && (level === 'self' || level == null || level === false);
    var u = {
      empNo: emp.empNo, name: emp.name, role: emp.role, siteCode: emp.siteCode, position: emp.position || '',
      allowedSites: Array.isArray(emp.allowedSites) ? emp.allowedSites.slice() : [], status: emp.status || '재직',
      hasDevice: !!emp.deviceId, createdAt: emp.createdAt || ''
    };
    if (full || own) { u.deviceId = emp.deviceId || ''; u.deviceAt = emp.deviceAt || ''; }
    return u;
  }
  /* need: true|'ADMIN' = 본사 총괄관리자 전용 · 'MANAGER' = 본사 관리자 + 현장 관리자 · 그 외 = 로그인만 */
  function auth(db, token, need) {
    if (!token || !db.sessions[token]) throw ApiErr('AUTH_REQUIRED', '로그인이 필요합니다.');
    var s = db.sessions[token];
    if (s.exp < Date.now()) { delete db.sessions[token]; throw ApiErr('AUTH_EXPIRED', '로그인 시간이 만료되었습니다. 다시 로그인해 주세요.'); }
    var emp = db.employees.find(function (e) { return e.empNo === s.empNo; });
    if (!emp || emp.status === '퇴사') throw ApiErr('AUTH_EXPIRED', '사용할 수 없는 계정입니다.');
    if (need === 'ADMIN' || need === true) {
      if (emp.role !== 'ADMIN') throw ApiErr('FORBIDDEN', '본사 총괄관리자 권한이 필요합니다.');
    } else if (need === 'MANAGER') {
      if (emp.role !== 'ADMIN' && emp.role !== 'SITE_ADMIN') throw ApiErr('FORBIDDEN', '관리자 권한이 없습니다.');
    }
    return emp;
  }
  /* 현장 관리자(SITE_ADMIN) 권한 범위: ADMIN → null(전체), 그 외 → allowedSites 목록 */
  function managerScope(emp) {
    if (emp.role === 'ADMIN') return null;
    return allowedList(emp);
  }
  function inScope(emp, siteCode) {
    var sc = managerScope(emp);
    return sc === null || sc.indexOf(String(siteCode || '').toUpperCase()) >= 0;
  }
  function assertScope(emp, siteCode) {
    if (!inScope(emp, siteCode)) throw ApiErr('FORBIDDEN', '배정되지 않은 사업장에는 접근할 수 없습니다. (담당 사업장 외 차단)');
  }
  function employeeInScope(emp, scope) {
    if (!scope) return true;
    if (scope.indexOf(emp.siteCode) >= 0) return true;
    return (emp.allowedSites || []).some(function (c) { return scope.indexOf(c) >= 0; });
  }
  function logAudit(db, actor, action, target, targetId, before, after, reason, note) {
    db.audit.push({
      id: newId(db, 'LOG', todayStr()), at: nowStr(),
      actorEmpNo: actor ? actor.empNo : 'SYSTEM', actorName: actor ? actor.name : '시스템',
      role: actor ? actor.role : 'SYSTEM', action: action, target: target, targetId: targetId || '-',
      before: typeof before === 'string' ? before : jstr(before),
      after: typeof after === 'string' ? after : jstr(after),
      reason: reason || '', note: note || ''
    });
    if (db.audit.length > 1200) db.audit.splice(0, db.audit.length - 1200);
  }
  function cleanText(v, max) {
    var s = String(v == null ? '' : v).trim().replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
    if (max && s.length > max) s = s.slice(0, max);
    return s;
  }
  function validatePhoto(p, what) {
    if (!p) return '';
    var s = String(p);
    if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/.test(s)) throw ApiErr('PHOTO_INVALID', what + ' 사진 형식이 올바르지 않습니다.');
    if (s.length > MAX_PHOTO_CHARS) throw ApiErr('PHOTO_TOO_LARGE', what + ' 사진 용량이 너무 큽니다. 다시 촬영해 주세요.');
    return s;
  }
  function validateSiteInput(s, isEdit) {
    var out = {};
    out.code = String(s.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{1,11}$/.test(out.code)) throw ApiErr('INVALID_SITE_CODE', '사업장 코드는 영문 대문자·숫자·-·_ 로 2~12자여야 합니다. (예: SITE-A)');
    out.name = cleanText(s.name, 40);
    if (!out.name) throw ApiErr('INVALID_SITE', '사업장명을 입력해 주세요.');
    out.type = cleanText(s.type, 10);
    if (SITE_TYPES.indexOf(out.type) < 0) throw ApiErr('INVALID_SITE', '사업장 유형은 본사·공장·지사·현장 중 하나여야 합니다.');
    out.address = cleanText(s.address, 120);
    var lat = Number(s.lat), lng = Number(s.lng);
    if (!U.validCoord(lat, lng)) throw ApiErr('INVALID_COORD', '위도·경도를 올바르게 입력해 주세요. (예: 35.1720, 129.1280)');
    out.lat = round6(lat); out.lng = round6(lng);
    out.radius = Math.round(Number(s.radius));
    if (!(out.radius >= 20 && out.radius <= 2000)) throw ApiErr('INVALID_RADIUS', '허용 반경은 20~2000m 사이로 입력해 주세요.');
    out.outPolicy = cleanText(s.outPolicy, 10) || '경고';
    if (OUT_POLICIES.indexOf(out.outPolicy) < 0) throw ApiErr('INVALID_SITE', '반경외 정책은 경고·차단 중 하나여야 합니다.');
    out.startTime = cleanText(s.startTime, 5) || '08:00';
    if (!isTimeHM(out.startTime)) throw ApiErr('INVALID_SITE', '출근 기준시각은 HH:MM 형식이어야 합니다. (예: 08:00)');
    out.active = !!s.active;
    out.memo = cleanText(s.memo, 200);
    return out;
  }
  function siteDiff(before, after) {
    var b = {}, a = {};
    ['name', 'type', 'address', 'lat', 'lng', 'radius', 'outPolicy', 'startTime', 'active', 'memo'].forEach(function (k) {
      if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) { b[k] = before[k]; a[k] = after[k]; }
    });
    return { before: b, after: a };
  }

  /* ---------- 출퇴근 ---------- */
  function deviceCheck(db, emp, deviceId, contextLabel) {
    if (!deviceId) throw ApiErr('DEVICE_REQUIRED', '기기 식별 정보가 없습니다. 앱을 새로 열어 다시 시도해 주세요.');
    if (!emp.deviceId) {
      emp.deviceId = deviceId; emp.deviceAt = nowStr();
      logAudit(db, emp, '기기등록', '직원', emp.empNo, { 기기ID: '' }, { 기기ID: deviceId }, '첫 ' + contextLabel + ' 시 기기 자동 바인딩', '1인 1기기');
      return '신규등록';
    }
    if (emp.deviceId === deviceId) return '정상';
    logAudit(db, emp, '기기불일치감지', '직원', emp.empNo, { 등록기기: emp.deviceId }, { 시도기기: deviceId }, '다른 기기에서 ' + contextLabel + ' 시도 — 차단', '대리 출퇴근 의심');
    saveDB(db);
    throw ApiErr('DEVICE_MISMATCH', '등록된 기기와 다른 기기입니다. 대리 출퇴근이 의심되어 차단했습니다. 본인 기기로 다시 시도하거나 관리자에게 기기 초기화를 요청하세요.');
  }

  function doClockIn(db, emp, p) {
    var deviceId = cleanText(p.deviceId, 60);
    var site = db.sites.find(function (s) { return s.code === String(p.siteCode || ''); });
    if (!site || (!site.active && emp.role !== 'ADMIN')) throw ApiErr('SITE_INVALID', '선택한 사업장을 사용할 수 없습니다.');
    var allowed = allowedList(emp);
    if (allowed && allowed.indexOf(site.code) < 0) throw ApiErr('SITE_FORBIDDEN', '이 사업장에 출근할 권한이 없습니다.');
    var lat = Number(p.lat), lng = Number(p.lng);
    if (!p.lat && !p.lng || !U.validCoord(lat, lng)) throw ApiErr('GPS_REQUIRED', '위치 정보가 없습니다. 위치 권한을 허용하고 다시 시도해 주세요.');
    var judge = U.judgePosition(site, lat, lng);
    if (judge.verdict === '반경외(차단)') throw ApiErr('OUT_OF_RANGE_BLOCKED', '허용 반경(' + site.radius + 'm) 밖 ' + judge.dist + 'm 지점에서는 출근이 차단됩니다. 현장 도착 후 다시 시도해 주세요.');
    var today = todayStr();
    var dup = db.attendance.find(function (r) { return r.date === today && r.empNo === emp.empNo; });
    if (dup) throw ApiErr('ALREADY_CLOCKED_IN', '오늘은 이미 출근을 등록했습니다. (출근 ' + U.fmtTimeHM(dup.inTime) + ')');
    var devStatus = deviceCheck(db, emp, deviceId, '출근');
    var photo = validatePhoto(p.photo, '출근');
    var now = new Date();
    var inTime = U.kstDateTime(now);
    var late = U.kstHHMM(now) > (site.startTime || '08:00') ? '지각' : '';
    var rec = {
      id: newId(db, 'ATT', today), date: today, empNo: emp.empNo, name: emp.name, siteCode: site.code, siteName: site.name,
      inTime: inTime, inLat: round6(lat), inLng: round6(lng), inAcc: p.acc == null || p.acc === '' ? null : Math.round(Number(p.acc)),
      inDist: judge.dist, inPos: judge.verdict, inDevice: deviceId, inDeviceStatus: devStatus, inPhoto: photo,
      inMemo: cleanText(p.memo, 200), outTime: '', outLat: null, outLng: null, outAcc: null, outDist: null, outPos: '',
      outDevice: '', outDeviceStatus: '', outPhoto: '', outMemo: '', late: late, status: '승인대기',
      approver: '', approvedAt: '', editor: '', editedAt: ''
    };
    db.attendance.push(rec);
    logAudit(db, emp, '출근', '출퇴근기록', rec.id, '', jstr({ 일자: today, 사업장: site.name, 출근시각: inTime, 위치판정: judge.verdict, 거리m: judge.dist }), '', '서버 시각 기록');
    saveDB(db);
    return { record: clone(rec), late: late === '지각', verdict: judge.verdict, dist: judge.dist };
  }

  function doClockOut(db, emp, p) {
    var deviceId = cleanText(p.deviceId, 60);
    var today = todayStr();
    var rec = db.attendance.find(function (r) { return r.date === today && r.empNo === emp.empNo; });
    if (!rec) throw ApiErr('NO_CLOCK_IN', '오늘 출근 기록이 없어 퇴근을 등록할 수 없습니다. 먼저 출근을 등록해 주세요.');
    if (rec.outTime) throw ApiErr('ALREADY_CLOCKED_OUT', '오늘은 이미 퇴근을 등록했습니다. (퇴근 ' + U.fmtTimeHM(rec.outTime) + ')');
    var site = db.sites.find(function (s) { return s.code === rec.siteCode; });
    if (!site) throw ApiErr('SITE_INVALID', '출근한 사업장 정보를 찾을 수 없습니다. 관리자에게 문의하세요.');
    var lat = Number(p.lat), lng = Number(p.lng);
    if (!p.lat && !p.lng || !U.validCoord(lat, lng)) throw ApiErr('GPS_REQUIRED', '위치 정보가 없습니다. 위치 권한을 허용하고 다시 시도해 주세요.');
    var judge = U.judgePosition(site, lat, lng);
    if (judge.verdict === '반경외(차단)') throw ApiErr('OUT_OF_RANGE_BLOCKED', '허용 반경(' + site.radius + 'm) 밖 ' + judge.dist + 'm 지점에서는 퇴근이 차단됩니다. 현장 도착 후 다시 시도해 주세요.');
    var devStatus = deviceCheck(db, emp, deviceId, '퇴근');
    var photo = validatePhoto(p.photo, '퇴근');
    var now = new Date();
    rec.outTime = U.kstDateTime(now);
    rec.outLat = round6(lat); rec.outLng = round6(lng); rec.outAcc = p.acc == null || p.acc === '' ? null : Math.round(Number(p.acc));
    rec.outDist = judge.dist; rec.outPos = judge.verdict; rec.outDevice = deviceId; rec.outDeviceStatus = devStatus;
    rec.outPhoto = photo; rec.outMemo = cleanText(p.memo, 200);
    logAudit(db, emp, '퇴근', '출퇴근기록', rec.id, '', jstr({ 퇴근시각: rec.outTime, 위치판정: judge.verdict, 거리m: judge.dist }), '', '서버 시각 기록');
    saveDB(db);
    return { record: clone(rec), verdict: judge.verdict, dist: judge.dist };
  }

  /* ---------- 레코드 필터 ---------- */
  function matchesQ(rec, q) {
    if (!q) return true;
    var s = (rec.empNo || '') + ' ' + (rec.name || '') + ' ' + (rec.siteName || '') + ' ' + (rec.vendor || '') + ' ' + (rec.driver || '') + ' ' + (rec.trade || '') + ' ' + (rec.location || '') + ' ' + (rec.title || '') + ' ' + (rec.createdBy || '') + ' ' + (rec.content || '');
    return s.toLowerCase().indexOf(q) >= 0;
  }
  function filterRecords(list, q, from, to, siteCode) {
    return list.filter(function (r) {
      if (siteCode && siteCode !== 'ALL') {
        if (Array.isArray(siteCode)) { if (siteCode.indexOf(r.siteCode) < 0) return false; }
        else if (r.siteCode !== siteCode) return false;
      }
      if (from && r.date < from) return false;
      if (to && r.date > to) return false;
      if (q && !matchesQ(r, q)) return false;
      return true;
    });
  }
  function sortDesc(list) {
    return list.slice().sort(function (a, b) {
      var da = a.date || '', db2 = b.date || '';
      if (da !== db2) return da < db2 ? 1 : -1;
      var ta = a.createdAt || a.inTime || '', tb = b.createdAt || b.inTime || '';
      return ta < tb ? 1 : ta > tb ? -1 : 0;
    });
  }

  /* ---------- 직원/사업장 유효성 ---------- */
  function validateEmployeeInput(db, input, isEdit, actor, existing) {
    var out = {};
    out.empNo = String(input.empNo || '').trim().toUpperCase();
    if (!isEdit) {
      if (!/^[A-Z0-9]{3,10}$/.test(out.empNo)) throw ApiErr('INVALID_EMP_NO', '사번은 영문 대문자·숫자 3~10자로 입력해 주세요. (예: W1005)');
      if (db.employees.some(function (e) { return e.empNo === out.empNo; })) throw ApiErr('EMP_NO_EXISTS', '이미 등록된 사번입니다.');
    } else {
      out.empNo = existing.empNo;
    }
    out.name = cleanText(input.name, 30);
    if (!out.name) throw ApiErr('INVALID_EMPLOYEE', '성명을 입력해 주세요.');
    out.siteCode = cleanText(input.siteCode, 12).toUpperCase();
    if (!db.sites.some(function (s) { return s.code === out.siteCode; })) throw ApiErr('INVALID_EMPLOYEE', '소속 사업장을 선택해 주세요.');
    out.position = cleanText(input.position, 30);
    out.role = cleanText(input.role, 12);
    if (ROLES.indexOf(out.role) < 0) out.role = 'WORKER';
    out.status = cleanText(input.status, 10) || '재직';
    if (STATUSES.indexOf(out.status) < 0) throw ApiErr('INVALID_EMPLOYEE', '상태는 재직·휴직·퇴사 중 하나여야 합니다.');
    var allowed = Array.isArray(input.allowedSites) ? input.allowedSites : [];
    var validCodes = db.sites.map(function (s) { return s.code; });
    out.allowedSites = allowed.map(function (c) { return String(c).toUpperCase(); }).filter(function (c, i, arr) { return validCodes.indexOf(c) >= 0 && arr.indexOf(c) === i; });
    if (out.role === 'ADMIN') out.allowedSites = validCodes.slice();
    if (out.role !== 'ADMIN' && !out.allowedSites.length) out.allowedSites = [out.siteCode];
    if (isEdit && existing.empNo === actor.empNo && out.role !== existing.role) throw ApiErr('SELF_ROLE', '본인 계정의 권한은 바꿀 수 없습니다.');
    if (isEdit && existing.empNo === actor.empNo && out.status !== '재직') throw ApiErr('SELF_STATUS', '본인 계정은 휴직·퇴사로 바꿀 수 없습니다.');
    return out;
  }

  /* ---------- 라우트 ---------- */
  function route(db, action, p, token) {
    var emp, site, rec, idx, now = nowStr(), today = todayStr();

    switch (action) {
      case 'ping':
        return { pong: true, mode: 'demo', version: '1.1.0', serverTime: now };

      case 'login': {
        var empNo = String(p.empNo || '').trim().toUpperCase();
        var pin = digitsOnly(p.pin);
        if (!empNo || !pin) throw ApiErr('INVALID_INPUT', '사번과 PIN을 입력해 주세요.');
        var fail = db.loginFails[empNo];
        if (fail && fail.until && fail.until > Date.now()) {
          var waitMin = Math.ceil((fail.until - Date.now()) / 60000);
          throw ApiErr('TOO_MANY_ATTEMPTS', 'PIN을 5회 이상 잘못 입력해 ' + waitMin + '분 동안 잠겼습니다. 잠시 후 다시 시도해 주세요.');
        }
        var user = db.employees.find(function (e) { return e.empNo === empNo; });
        var okPin = user && demoHash(user.salt, pin) === user.pinHash;
        if (!okPin) {
          var cnt = (fail && fail.count ? fail.count : 0) + 1;
          db.loginFails[empNo] = { count: cnt >= 5 ? 0 : cnt, until: cnt >= 5 ? Date.now() + 10 * 60000 : 0 };
          saveDB(db);
          throw ApiErr('LOGIN_FAILED', cnt >= 5 ? 'PIN을 5회 잘못 입력해 10분 동안 잠겼습니다.' : '사번 또는 PIN이 올바르지 않습니다. (' + cnt + '/5)');
        }
        if (user.status === '퇴사') throw ApiErr('ACCOUNT_INACTIVE', '퇴사 처리된 계정입니다. 관리자에게 문의하세요.');
        if (user.status === '휴직') throw ApiErr('ACCOUNT_INACTIVE', '휴직 중인 계정입니다. 관리자에게 문의하세요.');
        delete db.loginFails[empNo];
        var tk = newToken();
        db.sessions[tk] = { empNo: user.empNo, exp: Date.now() + SESSION_TTL_MS };
        // 오래된 세션 정리
        Object.keys(db.sessions).forEach(function (k) { if (db.sessions[k].exp < Date.now()) delete db.sessions[k]; });
        logAudit(db, user, '로그인', '직원', user.empNo, '', '', '', '데모 모드');
        saveDB(db);
        return { token: tk, user: publicUser(user, false), sites: accessibleSites(db, user), mode: 'demo' };
      }

      case 'logout': {
        if (token && db.sessions[token]) { delete db.sessions[token]; saveDB(db); }
        return { ok: true };
      }

      case 'me': {
        emp = auth(db, token, false);
        return { user: publicUser(emp, false), sites: accessibleSites(db, emp), mode: 'demo' };
      }

      case 'changePin': {
        emp = auth(db, token, false);
        var curPin = digitsOnly(p.currentPin), newPin = digitsOnly(p.newPin);
        if (!/^\d{4,6}$/.test(newPin)) throw ApiErr('INVALID_PIN', '새 PIN은 숫자 4~6자리로 정해 주세요.');
        if (demoHash(emp.salt, curPin) !== emp.pinHash) throw ApiErr('PIN_MISMATCH', '현재 PIN이 올바르지 않습니다.');
        if (curPin === newPin) throw ApiErr('INVALID_PIN', '현재 PIN과 다른 PIN으로 바꿔 주세요.');
        emp.salt = makeSalt(); emp.pinHash = demoHash(emp.salt, newPin);
        logAudit(db, emp, 'PIN변경', '직원', emp.empNo, '', '', '본인 PIN 변경', '');
        saveDB(db);
        return { ok: true };
      }

      case 'getBootstrap': {
        emp = auth(db, token, false);
        return { me: publicUser(emp, false), sites: accessibleSites(db, emp), mode: 'demo' };
      }

      case 'getMyRecords': {
        emp = auth(db, token, false);
        var mine = db.attendance.filter(function (r) { return r.empNo === emp.empNo; });
        mine = sortDesc(mine).slice(0, 60);
        return { records: mine.map(clone) };
      }

      case 'clockIn': {
        emp = auth(db, token, false);
        return doClockIn(db, emp, p);
      }

      case 'clockOut': {
        emp = auth(db, token, false);
        return doClockOut(db, emp, p);
      }

      /* ---------- 관리자(본사 총괄 + 현장 관리자 범위 제한) ---------- */
      case 'getRecords': {
        emp = auth(db, token, 'MANAGER');
        var scope = managerScope(emp);
        var q = cleanText(p.q, 40).toLowerCase();
        var from = isDateStr(p.from) ? p.from : '';
        var to = isDateStr(p.to) ? p.to : '';
        var sc = p.siteCode && String(p.siteCode).toUpperCase() !== 'ALL' ? String(p.siteCode).toUpperCase() : 'ALL';
        if (scope !== null && sc !== 'ALL' && scope.indexOf(sc) < 0) throw ApiErr('FORBIDDEN', '배정되지 않은 사업장의 기록은 조회할 수 없습니다.');
        var filterSite = scope === null ? sc : (sc === 'ALL' ? scope : sc);
        var visSites = scope === null ? db.sites : db.sites.filter(function (s) { return scope.indexOf(s.code) >= 0; });
        var visEmps = scope === null ? db.employees : db.employees.filter(function (e) { return e.role === 'WORKER' && employeeInScope(e, scope); });
        return {
          attendance: sortDesc(filterRecords(db.attendance, q, from, to, filterSite)).map(clone),
          equipment: sortDesc(filterRecords(db.equipment, q, from, to, filterSite)).map(clone),
          work: sortDesc(filterRecords(db.work, q, from, to, filterSite)).map(clone),
          tbm: sortDesc(filterRecords(db.tbm, q, from, to, filterSite)).map(clone),
          sites: visSites.map(clone),
          employees: visEmps.map(function (e) { return publicUser(e, scope === null ? 'full' : 'manager'); }),
          serverTime: now
        };
      }

      case 'listSites': {
        auth(db, token, 'ADMIN');
        return { sites: db.sites.map(clone), limit: MAX_SITES };
      }

      case 'saveSite': {
        emp = auth(db, token, 'ADMIN');
        var input = p.site || {};
        var clean = validateSiteInput(input, !!p.isEdit);
        var ex = db.sites.find(function (s) { return s.code === clean.code; });
        if (p.isEdit && !ex) throw ApiErr('SITE_NOT_FOUND', '수정할 사업장을 찾을 수 없습니다: ' + clean.code);
        if (ex) {
          if (!p.isEdit) throw ApiErr('SITE_EXISTS', '이미 같은 코드의 사업장이 있습니다: ' + clean.code);
          var d = siteDiff(ex, clean);
          Object.keys(clean).forEach(function (k) { ex[k] = clean[k]; });
          logAudit(db, emp, '사업장수정', '사업장', ex.code, d.before, d.after, cleanText(p.reason, 200) || '사업장 정보 수정', '');
        } else {
          if (db.sites.length >= MAX_SITES) throw ApiErr('SITE_LIMIT', '사업장은 최대 ' + MAX_SITES + '개까지 등록할 수 있습니다. 사용하지 않는 사업장을 삭제하거나 비활성으로 바꿔 주세요.');
          clean.memo = clean.memo || '';
          clean.createdAt = now;
          db.sites.push(clean);
          logAudit(db, emp, '사업장생성', '사업장', clean.code, '', jstr({ name: clean.name, type: clean.type, lat: clean.lat, lng: clean.lng, radius: clean.radius, outPolicy: clean.outPolicy, active: clean.active }), cleanText(p.reason, 200) || '신규 사업장 등록', '등록 ' + db.sites.length + '/' + MAX_SITES);
        }
        saveDB(db);
        return { sites: db.sites.map(clone), limit: MAX_SITES };
      }

      case 'deleteSite': {
        emp = auth(db, token, 'ADMIN');
        var code = String(p.code || '').toUpperCase();
        var si = db.sites.findIndex(function (s) { return s.code === code; });
        if (si < 0) throw ApiErr('SITE_NOT_FOUND', '사업장을 찾을 수 없습니다.');
        var used = db.attendance.concat(db.equipment, db.work, db.tbm).some(function (r) { return r.siteCode === code; });
        if (used) throw ApiErr('SITE_IN_USE', '이 사업장에 기록(출퇴근·장비·작업·TBM)이 있어 삭제할 수 없습니다. 대신 [비활성]으로 바꿔 주세요.');
        var empUsed = db.employees.some(function (e) { return e.siteCode === code || (e.allowedSites || []).indexOf(code) >= 0; });
        if (empUsed) throw ApiErr('SITE_IN_USE_EMP', '이 사업장이 직원의 소속/허용 사업장으로 지정되어 삭제할 수 없습니다. 먼저 직원 정보를 바꿔 주세요.');
        var removed = db.sites.splice(si, 1)[0];
        logAudit(db, emp, '사업장삭제', '사업장', code, jstr(removed), '', cleanText(p.reason, 200) || '사업장 삭제', '');
        saveDB(db);
        return { sites: db.sites.map(clone), limit: MAX_SITES };
      }

      case 'listEmployees': {
        emp = auth(db, token, 'MANAGER');
        var lscope = managerScope(emp);
        var le = lscope === null ? db.employees : db.employees.filter(function (e) { return e.role === 'WORKER' && employeeInScope(e, lscope); });
        return { employees: le.map(function (e) { return publicUser(e, lscope === null ? 'full' : 'manager'); }) };
      }

      case 'saveEmployee': {
        emp = auth(db, token, 'ADMIN');
        var ein = p.employee || {};
        var exEmp = null;
        if (p.isEdit) {
          exEmp = db.employees.find(function (e) { return e.empNo === String(ein.empNo || '').toUpperCase(); });
          if (!exEmp) throw ApiErr('EMP_NOT_FOUND', '직원을 찾을 수 없습니다.');
        }
        var ce = validateEmployeeInput(db, ein, !!p.isEdit, emp, exEmp);
        var tempPin = '';
        if (exEmp) {
          var beforeEmp = { name: exEmp.name, siteCode: exEmp.siteCode, position: exEmp.position, role: exEmp.role, status: exEmp.status, allowedSites: exEmp.allowedSites.slice() };
          var afterEmp = { name: ce.name, siteCode: ce.siteCode, position: ce.position, role: ce.role, status: ce.status, allowedSites: ce.allowedSites.slice() };
          exEmp.name = ce.name; exEmp.siteCode = ce.siteCode; exEmp.position = ce.position; exEmp.role = ce.role; exEmp.status = ce.status; exEmp.allowedSites = ce.allowedSites;
          logAudit(db, emp, '직원수정', '직원', exEmp.empNo, jstr(beforeEmp), jstr(afterEmp), cleanText(p.reason, 200) || '직원 정보 수정', '');
        } else {
          var pin = digitsOnly(p.pin);
          if (!pin) { pin = genPin(6); tempPin = pin; }
          if (!/^\d{4,6}$/.test(pin)) throw ApiErr('INVALID_PIN', '초기 PIN은 숫자 4~6자리여야 합니다.');
          var salt = makeSalt();
          var ne = { empNo: ce.empNo, name: ce.name, siteCode: ce.siteCode, position: ce.position, role: ce.role, salt: salt, pinHash: demoHash(salt, pin), allowedSites: ce.allowedSites, deviceId: '', deviceAt: '', status: ce.status, createdAt: now };
          db.employees.push(ne);
          logAudit(db, emp, '직원생성', '직원', ne.empNo, '', jstr({ name: ne.name, siteCode: ne.siteCode, role: ne.role, allowedSites: ne.allowedSites, status: ne.status }), cleanText(p.reason, 200) || '신규 직원 등록', tempPin ? '초기 PIN 자동 생성(값 비공개)' : '');
        }
        saveDB(db);
        return { employees: db.employees.map(function (e) { return publicUser(e, true); }), tempPin: tempPin };
      }

      case 'resetPin': {
        emp = auth(db, token, 'ADMIN');
        var target = db.employees.find(function (e) { return e.empNo === String(p.empNo || '').toUpperCase(); });
        if (!target) throw ApiErr('EMP_NOT_FOUND', '직원을 찾을 수 없습니다.');
        var np = digitsOnly(p.newPin);
        if (!np) np = genPin(6);
        if (!/^\d{4,6}$/.test(np)) throw ApiErr('INVALID_PIN', '새 PIN은 숫자 4~6자리여야 합니다.');
        target.salt = makeSalt(); target.pinHash = demoHash(target.salt, np);
        logAudit(db, emp, 'PIN초기화', '직원', target.empNo, '', '', cleanText(p.reason, 200) || '관리자 PIN 초기화', 'PIN 값은 기록하지 않음');
        saveDB(db);
        return { tempPin: np, employees: db.employees.map(function (e) { return publicUser(e, true); }) };
      }

      case 'resetDevice': {
        emp = auth(db, token, 'ADMIN');
        var t2 = db.employees.find(function (e) { return e.empNo === String(p.empNo || '').toUpperCase(); });
        if (!t2) throw ApiErr('EMP_NOT_FOUND', '직원을 찾을 수 없습니다.');
        if (!t2.deviceId) throw ApiErr('NO_DEVICE', '이 직원은 아직 등록된 기기가 없습니다.');
        var oldDev = t2.deviceId;
        t2.deviceId = ''; t2.deviceAt = '';
        logAudit(db, emp, '기기초기화', '직원', t2.empNo, { 기기ID: oldDev }, { 기기ID: '' }, cleanText(p.reason, 200) || '분실·교체로 인한 기기 초기화', '다음 출근 시 새 기기 자동 바인딩');
        saveDB(db);
        return { employees: db.employees.map(function (e) { return publicUser(e, true); }) };
      }

      case 'saveEquipment':
      case 'saveWork':
      case 'saveTbm': {
        emp = auth(db, token, 'MANAGER');
        var type = action === 'saveEquipment' ? 'equipment' : action === 'saveWork' ? 'work' : 'tbm';
        var inp = p.record || {};
        var reason = cleanText(p.reason, 200);
        var isNew = !inp.id;
        var list = db[type];
        var before = null;
        if (!isNew) {
          idx = list.findIndex(function (r) { return r.id === inp.id; });
          if (idx < 0) throw ApiErr('RECORD_NOT_FOUND', '기록을 찾을 수 없습니다.');
          before = clone(list[idx]);
          assertScope(emp, before.siteCode);
          if (!reason) throw ApiErr('REASON_REQUIRED', '수정 사유를 입력해 주세요. (감사로그에 기록됩니다)');
        }
        var date = isDateStr(inp.date) ? inp.date : today;
        site = db.sites.find(function (s) { return s.code === String(inp.siteCode || '').toUpperCase(); });
        if (!site) throw ApiErr('SITE_INVALID', '사업장을 선택해 주세요.');
        assertScope(emp, site.code);
        var outRec = null;

        if (type === 'equipment') {
          var eName = cleanText(inp.name, 50), eQty = Math.round(Number(inp.qty)), eHours = Number(inp.hours);
          if (!eName) throw ApiErr('INVALID_RECORD', '장비명을 입력해 주세요.');
          if (!(eQty >= 1 && eQty <= 999)) throw ApiErr('INVALID_RECORD', '대수는 1~999 사이 숫자로 입력해 주세요.');
          if (!(isFinite(eHours) && eHours >= 0 && eHours <= 24)) throw ApiErr('INVALID_RECORD', '가동시간은 0~24시간 사이로 입력해 주세요.');
          outRec = { date: date, siteCode: site.code, siteName: site.name, name: eName, spec: cleanText(inp.spec, 50), qty: eQty, vendor: cleanText(inp.vendor, 50), driver: cleanText(inp.driver, 30), hours: Math.round(eHours * 10) / 10, memo: cleanText(inp.memo, 300) };
        } else if (type === 'work') {
          var trade = cleanText(inp.trade, 50), content = cleanText(inp.content, 1000), workers = Math.round(Number(inp.workers));
          if (!trade) throw ApiErr('INVALID_RECORD', '공종을 입력해 주세요.');
          if (!content) throw ApiErr('INVALID_RECORD', '작업내용을 입력해 주세요.');
          if (!(workers >= 0 && workers <= 9999)) throw ApiErr('INVALID_RECORD', '투입인원은 0 이상 숫자로 입력해 주세요.');
          outRec = { date: date, siteCode: site.code, siteName: site.name, trade: trade, location: cleanText(inp.location, 80), content: content, workers: workers, nextPlan: cleanText(inp.nextPlan, 500), notes: cleanText(inp.notes, 500) };
        } else {
          var title = cleanText(inp.title, 80), risk = cleanText(inp.risk, 1000), measures = cleanText(inp.measures, 1000);
          var attendees = Math.round(Number(inp.attendees));
          var ppe = Array.isArray(inp.ppe) ? inp.ppe.map(function (x) { return cleanText(x, 20); }).filter(Boolean) : cleanText(inp.ppe, 200).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
          if (!title) throw ApiErr('INVALID_RECORD', '작업명을 입력해 주세요.');
          if (!risk) throw ApiErr('INVALID_RECORD', '위험성 평가(위험요인)를 입력해 주세요.');
          if (!measures) throw ApiErr('INVALID_RECORD', '안전대책을 입력해 주세요.');
          if (!(attendees >= 1 && attendees <= 9999)) throw ApiErr('INVALID_RECORD', '참석 인원은 1명 이상 입력해 주세요.');
          if (!inp.signConfirm) throw ApiErr('TBM_SIGN_REQUIRED', 'TBM 참석자 서명·확인을 체크해 주세요.');
          var signImage = inp.signImage ? String(inp.signImage) : '';
          if (signImage) {
            if (!/^data:image\/(png|jpeg);base64,/.test(signImage)) throw ApiErr('INVALID_RECORD', '서명 이미지 형식이 올바르지 않습니다.');
            if (signImage.length > MAX_SIGN_CHARS) throw ApiErr('SIGN_TOO_LARGE', '서명 이미지가 너무 큽니다. 다시 서명해 주세요.');
          }
          outRec = { date: date, siteCode: site.code, siteName: site.name, title: title, risk: risk, measures: measures, ppe: ppe.join(', '), attendees: attendees, attendeeNames: cleanText(inp.attendeeNames, 500), signConfirm: '확인', signImage: signImage };
        }

        if (isNew) {
          outRec.id = newId(db, TYPE_META[type].prefix, date);
          outRec.createdBy = emp.name; outRec.createdAt = now; outRec.status = '승인대기'; outRec.editor = ''; outRec.editedAt = '';
          list.push(outRec);
          logAudit(db, emp, '생성', TYPE_META[type].sheet, outRec.id, '', jstr(outRec), cleanText(p.reason, 200) || '관리자 신규 등록', '');
          saveDB(db);
          return { record: clone(outRec) };
        } else {
          var changedBefore = {}, changedAfter = {};
          Object.keys(outRec).forEach(function (k) {
            if (JSON.stringify(before[k]) !== JSON.stringify(outRec[k])) { changedBefore[k] = before[k]; changedAfter[k] = outRec[k]; }
          });
          Object.keys(outRec).forEach(function (k) { list[idx][k] = outRec[k]; });
          list[idx].editor = emp.name; list[idx].editedAt = now;
          logAudit(db, emp, '수정', TYPE_META[type].sheet, inp.id, jstr(changedBefore), jstr(changedAfter), reason, '');
          saveDB(db);
          return { record: clone(list[idx]) };
        }
      }

      case 'updateAttendance': {
        emp = auth(db, token, 'MANAGER');
        var ch = p.changes || {};
        var rsn = cleanText(p.reason, 200);
        idx = db.attendance.findIndex(function (r) { return r.id === p.id; });
        if (idx < 0) throw ApiErr('RECORD_NOT_FOUND', '출퇴근 기록을 찾을 수 없습니다.');
        assertScope(emp, db.attendance[idx].siteCode);
        if (!rsn) throw ApiErr('REASON_REQUIRED', '수정 사유를 입력해 주세요. (감사로그에 기록됩니다)');
        var orig = clone(db.attendance[idx]);
        var upd = clone(db.attendance[idx]);
        function normDT(v, label) {
          if (!v) return '';
          var s = String(v).replace('T', ' ').trim();
          if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) s += ':00';
          if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) || !U.parseKst(s)) throw ApiErr('INVALID_TIME', label + ' 시각 형식이 올바르지 않습니다.');
          return s;
        }
        if (ch.inTime !== undefined) {
          var inT = normDT(ch.inTime, '출근');
          if (!inT) throw ApiErr('INVALID_TIME', '출근 시각은 비울 수 없습니다. 기록 자체를 삭제해야 하면 [삭제]를 이용해 주세요.');
          if (inT.slice(0, 10) !== orig.date) throw ApiErr('INVALID_TIME', '출근 날짜는 기록 날짜(' + orig.date + ')와 같아야 합니다. 날짜가 다르면 기존 기록을 삭제하고 다시 등록해 주세요.');
          upd.inTime = inT;
        }
        if (ch.outTime !== undefined) {
          var outT = ch.outTime ? normDT(ch.outTime, '퇴근') : '';
          if (outT) {
            if (outT.slice(0, 10) !== orig.date) throw ApiErr('INVALID_TIME', '퇴근 날짜는 기록 날짜(' + orig.date + ')와 같아야 합니다.');
            if (outT <= upd.inTime) throw ApiErr('INVALID_TIME', '퇴근 시각은 출근 시각보다 늦어야 합니다.');
          }
          upd.outTime = outT;
        }
        if (ch.inMemo !== undefined) upd.inMemo = cleanText(ch.inMemo, 200);
        if (ch.outMemo !== undefined) upd.outMemo = cleanText(ch.outMemo, 200);
        var siteForLate = db.sites.find(function (s) { return s.code === upd.siteCode; });
        upd.late = siteForLate ? (U.fmtTimeHM(upd.inTime) > (siteForLate.startTime || '08:00') ? '지각' : '') : upd.late;
        var diffB = {}, diffA = {};
        ['inTime', 'outTime', 'inMemo', 'outMemo', 'late'].forEach(function (k) {
          if (JSON.stringify(orig[k]) !== JSON.stringify(upd[k])) { diffB[k] = orig[k]; diffA[k] = upd[k]; }
        });
        upd.editor = emp.name; upd.editedAt = now;
        db.attendance[idx] = upd;
        logAudit(db, emp, '수정', '출퇴근기록', upd.id, jstr(diffB), jstr(diffA), rsn, '관리자 수정');
        saveDB(db);
        return { record: clone(upd) };
      }

      case 'setApproval': {
        emp = auth(db, token, 'MANAGER');
        var at = String(p.type || ''), aid = p.id, st = String(p.status || '');
        if (!TYPE_META[at]) throw ApiErr('INVALID_INPUT', '기록 종류가 올바르지 않습니다.');
        if (APPROVAL.indexOf(st) < 0) throw ApiErr('INVALID_INPUT', '승인 상태 값이 올바르지 않습니다.');
        idx = db[at].findIndex(function (r) { return r.id === aid; });
        if (idx < 0) throw ApiErr('RECORD_NOT_FOUND', '기록을 찾을 수 없습니다.');
        var r0 = db[at][idx];
        assertScope(emp, r0.siteCode);
        var areason = cleanText(p.reason, 200);
        if (st === '반려' && !areason) throw ApiErr('REASON_REQUIRED', '반려 사유를 입력해 주세요.');
        var prevStatus = r0.status;
        r0.status = st; r0.approver = emp.name; r0.approvedAt = now;
        logAudit(db, emp, st === '승인' ? '승인' : st === '반려' ? '반려' : '승인대기', TYPE_META[at].sheet, aid, jstr({ 승인상태: prevStatus }), jstr({ 승인상태: st }), areason || (st === '승인' ? '관리자 승인' : ''), '');
        saveDB(db);
        return { record: clone(r0) };
      }

      case 'deleteRecord': {
        emp = auth(db, token, 'ADMIN');
        var dt = String(p.type || ''), did = p.id;
        if (!TYPE_META[dt]) throw ApiErr('INVALID_INPUT', '기록 종류가 올바르지 않습니다.');
        var dreason = cleanText(p.reason, 200);
        if (!dreason) throw ApiErr('REASON_REQUIRED', '삭제 사유를 입력해 주세요. (감사로그에 보존됩니다)');
        idx = db[dt].findIndex(function (r) { return r.id === did; });
        if (idx < 0) throw ApiErr('RECORD_NOT_FOUND', '기록을 찾을 수 없습니다.');
        var removedRec = db[dt].splice(idx, 1)[0];
        logAudit(db, emp, '삭제', TYPE_META[dt].sheet, did, jstr(removedRec), '', dreason, '삭제 전 원본은 감사로그에 보존');
        saveDB(db);
        return { deleted: did };
      }

      case 'getAuditLog': {
        auth(db, token, 'ADMIN');
        var aq = cleanText(p.q, 40).toLowerCase();
        var af = isDateStr(p.from) ? p.from : '';
        var ato = isDateStr(p.to) ? p.to : '';
        var act = cleanText(p.actionType, 30);
        var rows = db.audit.filter(function (r) {
          var d = String(r.at || '').slice(0, 10);
          if (af && d < af) return false;
          if (ato && d > ato) return false;
          if (act && r.action !== act) return false;
          if (aq) {
            var s = (r.actorName + ' ' + r.actorEmpNo + ' ' + r.action + ' ' + r.target + ' ' + r.targetId + ' ' + r.reason + ' ' + r.before + ' ' + r.after + ' ' + r.note).toLowerCase();
            if (s.indexOf(aq) < 0) return false;
          }
          return true;
        });
        rows.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : (a.id < b.id ? 1 : -1); });
        return { logs: rows.slice(0, 300).map(clone), total: rows.length };
      }

      case 'resetDemo': {
        auth(db, token, 'ADMIN');
        var fresh = seedDB();
        fresh.audit.push({ id: 'LOG-' + today.replace(/-/g, '') + '-9000', at: now, actorEmpNo: 'SYSTEM', actorName: '시스템', role: 'SYSTEM', action: '시스템초기화', target: '시스템', targetId: '-', before: '', after: '', reason: '사용자가 데모 데이터를 초기화', note: '' });
        cache = fresh; saveDB(fresh);
        return { ok: true };
      }

      default:
        throw ApiErr('UNKNOWN_ACTION', '알 수 없는 요청입니다: ' + action);
    }
  }

  /* ---------- 외부 API ---------- */
  async function call(action, payload, token) {
    await new Promise(function (r) { setTimeout(r, 30 + Math.floor(Math.random() * 40)); });
    var serverTime = nowStr();
    try {
      var db = loadDB();
      var data = route(db, String(action || ''), payload || {}, token || null);
      return { ok: true, data: data, serverTime: nowStr() };
    } catch (e) {
      if (e && e.code) return { ok: false, error: { code: e.code, message: e.message }, serverTime: nowStr() };
      try { console.error('[demo-server]', e); } catch (x) {}
      return { ok: false, error: { code: 'SERVER_ERROR', message: (e && e.message) || String(e) }, serverTime: nowStr() };
    }
  }

  GA.demo = {
    call: call,
    peek: function () { var db = loadDB(); return clone({ sites: db.sites.length, employees: db.employees.length, attendance: db.attendance.length, equipment: db.equipment.length, work: db.work.length, tbm: db.tbm.length, audit: db.audit.length }); },
    reset: function () { cache = null; U.lsDel(DB_KEY); }
  };
})(window);
