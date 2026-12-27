/* worker.js — 근로자 모드 화면: 출퇴근 등록, 내 기록(읽기 전용), 내 정보 */
(function (root) {
  'use strict';
  var GA = root.GA, U = GA.util, esc = U.esc, ui = GA.ui, icon = GA.icon;
  var timers = [];
  var S = { siteCode: '', gps: null, gpsErr: '', gpsLoading: false, photo: '', memo: '', sim: 'center', busy: false, recs: null, err: '' };

  function clearTimers() { timers.forEach(function (t) { clearInterval(t); }); timers = []; }
  function addTimer(fn, ms) { var t = setInterval(fn, ms); timers.push(t); return t; }

  function siteByCode(code) { return (GA.state.sites || []).find(function (s) { return s.code === code; }) || null; }
  function todayStr() { return GA.clock.synced() ? GA.clock.dateStr() : U.kstDate(new Date()); }
  function findToday(recs) { var td = todayStr(); return (recs || []).find(function (r) { return r.date === td; }) || null; }

  function stateLabel(rec) {
    if (!rec) return { key: 'before', text: '출근 전', sub: '오늘 출근을 등록해 주세요', icon: 'login' };
    if (!rec.outTime) return { key: 'working', text: '근무 중', sub: '출근 ' + U.fmtTimeHM(rec.inTime) + ' · 퇴근 등록을 잊지 마세요', icon: 'clock' };
    return { key: 'done', text: '퇴근 완료', sub: '오늘 근무 ' + U.fmtDur(U.workMinutes(rec.inTime, rec.outTime)), icon: 'checkCircle' };
  }

  /* ---------- 홈(출퇴근) ---------- */
  function render(host) {
    clearTimers();
    return view(host);
  }
  async function view(host) {
    S.gps = null; S.gpsErr = ''; S.gpsLoading = false; S.photo = ''; S.memo = ''; S.busy = false; S.err = '';
    host.innerHTML = '<div class="card card-pad"><div class="row"><span class="spinner dark"></span><span class="muted">오늘 출퇴근 정보를 불러오는 중…</span></div></div>';
    try {
      var data = await GA.api.call('getBootstrap', {});
      GA.state.sites = data.sites || [];
      var recsRes = await GA.api.call('getMyRecords', {});
      S.recs = recsRes.records || [];
      var today = findToday(S.recs);
      var sites = GA.state.sites;
      if (today) S.siteCode = today.siteCode;
      if (!S.siteCode || !sites.some(function (s) { return s.code === S.siteCode; })) {
        var pref = data.me && data.me.siteCode;
        if (pref && sites.some(function (s) { return s.code === pref; })) S.siteCode = pref;
        else S.siteCode = sites.length ? sites[0].code : '';
      }
      paintHome(host, today);
    } catch (e) {
      host.innerHTML = '<div class="card card-pad"><div class="alert alert-danger">' + icon('alert') + '<div><b>불러오지 못했습니다.</b><br>' + esc(e.message) + '</div></div></div>';
    }
  }

  function paintHome(host, today) {
    clearTimers();
    var me = GA.state.user, sites = GA.state.sites, isDemo = GA.settings.get().mode === 'demo';
    var isSiteAdmin = me.role === 'SITE_ADMIN';
    var myRecordsHash = isSiteAdmin ? '#/site/myrecords' : '#/worker/records';
    var rec = today;
    var st = stateLabel(rec);
    var site = rec ? siteByCode(rec.siteCode) || { code: rec.siteCode, name: rec.siteName, radius: '-', lat: 0, lng: 0, outPolicy: '경고', startTime: '08:00' } : siteByCode(S.siteCode);
    var td = todayStr();
    var recent = (S.recs || []).slice(0, 4);

    if (rec && !S.siteCode) S.siteCode = rec.siteCode;

    /* hero */
    var heroTimes =
      '<div class="wh-times">' +
        '<div class="wh-time-box"><span>출근 (서버 시각)</span><b>' + (rec ? esc(U.fmtTimeHM(rec.inTime)) : '--:--') + '</b></div>' +
        '<div class="wh-time-box"><span>퇴근 (서버 시각)</span><b>' + (rec && rec.outTime ? esc(U.fmtTimeHM(rec.outTime)) : '--:--') + '</b></div>' +
      '</div>' +
      '<div class="wh-site-line">' + icon('pin') + '<span>오늘 사업장: <b>' + esc(rec ? rec.siteName : (site ? site.name : '사업장 없음')) + '</b></span></div>';

    var heroBadges = '';
    if (rec) {
      if (rec.inPos !== '정상') heroBadges += ui.posBadge(rec.inPos);
      if (rec.late === '지각') heroBadges += ui.lateBadge(rec.late);
      heroBadges += ui.statusBadge(rec.status);
    }

    var heroHtml =
      '<div class="worker-hero">' +
        '<div class="wh-top">' +
          '<div><div class="wh-name">' + esc(me.name) + '<small>' + esc(me.empNo) + (me.position ? ' · ' + esc(me.position) : '') + '</small></div>' +
          '<div class="wh-date">' + esc(U.fmtDateKR(td)) + ' · 서버 기준 시각 <span class="js-worker-clock mono">' + esc(GA.clock.synced() ? GA.clock.timeStr() : U.kstTime(new Date())) + '</span></div></div>' +
          '<span class="badge badge-gold">' + (isSiteAdmin ? '현장 관리자 · 본인 출퇴근' : '근로자 모드') + '</span>' +
        '</div>' +
        '<div class="wh-state"><div class="st-ic">' + icon(st.icon) + '</div><div class="wh-state-text"><b id="whState">' + esc(st.text) + '</b><span id="whStateSub">' + esc(st.sub) + '</span></div></div>' +
        heroTimes +
        (heroBadges ? '<div class="row mt-8">' + heroBadges + '</div>' : '') +
      '</div>';

    /* 등록 카드 */
    var formCard = '';
    if (rec && rec.outTime) {
      formCard =
        '<div class="card mt-12"><div class="card-pad">' +
          '<div class="alert alert-ok">' + icon('checkCircle') + '<div><b>오늘 근무를 마쳤습니다.</b><br>출근 ' + esc(U.fmtTimeHM(rec.inTime)) + ' → 퇴근 ' + esc(U.fmtTimeHM(rec.outTime)) + ' (근무 ' + esc(U.fmtDur(U.workMinutes(rec.inTime, rec.outTime))) + ')</div></div>' +
          '<div class="btn-row mt-12"><a class="btn btn-soft grow" href="' + myRecordsHash + '">' + icon('list') + ' 내 기록 보기</a></div>' +
        '</div></div>';
    } else {
      var siteOptions = sites.map(function (s) {
        return '<option value="' + esc(s.code) + '"' + (s.code === (rec ? rec.siteCode : S.siteCode) ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.code) + ')</option>';
      }).join('');
      var simCtrl = isDemo ? (
        '<div class="field mt-8" style="margin-bottom:0">' +
          '<label for="wSim">데모 위치 시뮬레이션 (실제 GPS 대신 사용)</label>' +
          '<select class="input" id="wSim">' +
            '<option value="center"' + (S.sim === 'center' ? ' selected' : '') + '>현장 중심 — 반경 안 (정상)</option>' +
            '<option value="out"' + (S.sim === 'out' ? ' selected' : '') + '>현장 밖 — 허용 반경 + 120m (반경외 시험)</option>' +
            '<option value="none"' + (S.sim === 'none' ? ' selected' : '') + '>위치 없음 — GPS 미수신</option>' +
          '</select>' +
        '</div>'
      ) : '';
      formCard =
        '<div class="card mt-12">' +
          '<div class="card-head"><div><h3>' + (rec ? '퇴근 등록' : '출근 등록') + '</h3><div class="desc">④단계만 거치면 됩니다. 기록 시각은 항상 서버 시각으로 저장됩니다.</div></div></div>' +
          '<div class="card-body">' +
            '<div class="field" style="margin-bottom:14px">' +
              '<label for="wSite" class="field-label"><span class="step-num">1</span>사업장 선택</label>' +
              '<select class="input" id="wSite"' + (rec ? ' disabled' : '') + '>' + siteOptions + '</select>' +
              '<div class="hint" id="wSiteHint"></div>' +
            '</div>' +

            '<div class="field" style="margin-bottom:14px">' +
              '<div class="field-label mb-8"><span class="step-num">2</span>현재 위치 확인 (GPS 반경 검증)</div>' +
              '<div class="gps-box" id="wGpsBox"></div>' +
              simCtrl +
              '<div class="btn-row mt-8" style="display:' + (isDemo ? 'none' : 'flex') + '" id="wGeoRow">' +
                '<button type="button" class="btn btn-soft btn-block" id="wGeoBtn">' + icon('pin') + ' 현재 위치 가져오기</button>' +
              '</div>' +
              (isDemo ? '' : '<div class="hint mt-8">브라우저가 위치 권한을 물으면 <b>허용</b>을 눌러 주세요. 실내에서는 Wi-Fi 위치로 수십 m 오차가 있을 수 있습니다.</div>') +
            '</div>' +

            '<div class="field" style="margin-bottom:14px">' +
              '<div class="field-label mb-8"><span class="step-num">3</span>현장 사진·셀카 증빙 <span class="muted small" style="font-weight:500">(선택)</span></div>' +
              '<div class="photo-row">' +
                '<div class="photo-preview" id="wPhotoPreview">' + icon('camera') + '</div>' +
                '<div class="grow">' +
                  '<div class="btn-row">' +
                    '<span class="btn btn-soft btn-sm file-btn" id="wPhotoBtn">' + icon('camera') + ' 촬영 / 사진 선택<input type="file" accept="image/*" capture="user" id="wPhotoInput" aria-label="현장 사진 촬영"></span>' +
                    '<button type="button" class="btn btn-ghost btn-sm hidden" id="wPhotoClear">' + icon('trash') + ' 지우기</button>' +
                  '</div>' +
                  '<div class="hint mt-8">휴대폰 카메라로 현장을 찍어 첨부합니다. 사진은 자동으로 작게 압축해 저장합니다.</div>' +
                '</div>' +
              '</div>' +
            '</div>' +

            '<div class="field" style="margin-bottom:0">' +
              '<label for="wMemo" class="field-label"><span class="step-num">4</span>메모 <span class="muted small" style="font-weight:500">(선택)</span></label>' +
              '<input class="input" id="wMemo" type="text" maxlength="200" placeholder="예: 현장 도착, 차량 정체로 5분 지연" value="' + esc(S.memo) + '">' +
            '</div>' +

            '<div class="alert alert-danger mt-12 hidden" id="wError" role="alert">' + icon('alert') + '<div></div></div>' +
            '<div class="clock-btn-wrap">' +
              '<button type="button" class="big-clock-btn' + (rec ? ' out' : '') + '" id="wClockBtn">' + icon(rec ? 'logout' : 'login') + (rec ? '퇴근 등록' : '출근 등록') + '</button>' +
              '<div class="worker-note">버튼을 누르면 <b>서버 시각</b>이 기록됩니다. 휴대폰 시간을 바꿔도 기록 시각은 바뀌지 않습니다.</div>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

    var recentHtml =
      '<div class="section-title"><h2>최근 내 출퇴근</h2><a class="more" href="' + myRecordsHash + '">전체 보기 ›</a></div>' +
      (recent.length ? '<div class="rec-list">' + recent.map(attCard).join('') + '</div>' :
        '<div class="card"><div class="empty">' + icon('clock') + '<b>아직 출퇴근 기록이 없습니다</b>위에서 첫 출근을 등록해 보세요.</div></div>');

    host.innerHTML =
      '<div class="page-head"><div><h1>안녕하세요, ' + esc(me.name) + '님</h1><div class="sub">' + (isSiteAdmin ? '현장 관리자 본인 출퇴근을 기록합니다. (담당 사업장 범위에서 4대 기록·집계 이용)' : '본인 출퇴근만 기록할 수 있는 근로자 모드입니다.') + '</div></div></div>' +
      heroHtml + formCard + recentHtml +
      '<div class="worker-note" style="margin-top:16px">기기 식별 ' + esc(GA.device.short(GA.device.getId())) + ' · ' + (isDemo ? '데모 모드(가상 데이터)' : '실연동 모드(구글 스프레드시트 저장)') + '</div>';

    /* ---- 이벤트 ---- */
    addTimer(function () {
      var c = host.querySelector('.js-worker-clock');
      if (c) c.textContent = GA.clock.synced() ? GA.clock.timeStr() : U.kstTime(new Date());
    }, 1000);
    if (rec && !rec.outTime) {
      addTimer(function () {
        var sub = document.getElementById('whStateSub');
        if (sub) sub.textContent = '출근 ' + U.fmtTimeHM(rec.inTime) + ' · 근무 중 (현재 ' + U.fmtDur(Math.max(0, elapsedMin(rec.inTime))) + ' 경과)';
      }, 30000);
    }
    wirePhotoView(host);
    if (!rec || !rec.outTime) wireForm(host, rec);
  }

  function elapsedMin(inTime) {
    var a = U.timeToMin(inTime), now = GA.clock.synced() ? GA.clock.now() : new Date();
    var b = U.hmToMin(U.kstHHMM(now));
    if (a == null || b == null) return 0;
    var d = b - a; if (d < 0) d += 1440; return d;
  }

  function refreshGpsUi(host, rec) {
    var box = host.querySelector('#wGpsBox');
    if (!box) return;
    var siteCode = rec ? rec.siteCode : (host.querySelector('#wSite') ? host.querySelector('#wSite').value : S.siteCode);
    var site = siteByCode(siteCode);
    if (!site) { box.innerHTML = '<div class="hint">사업장을 먼저 선택해 주세요.</div>'; updateBtn(host, rec, site); return; }
    if (S.gpsLoading) { box.innerHTML = '<div class="row"><span class="spinner dark"></span><span class="small muted">위치 확인 중…</span></div>'; updateBtn(host, rec, site); return; }
    if (S.gpsErr) {
      box.innerHTML = '<div class="alert alert-warn" style="padding:8px 10px">' + icon('alert') + '<div>' + esc(S.gpsErr) + '</div></div>';
      updateBtn(host, rec, site); return;
    }
    if (!S.gps) {
      box.innerHTML = '<div class="hint">' + (GA.settings.get().mode === 'demo' ? '아래 <b>위치 시뮬레이션</b>을 고르면 위치가 정해집니다.' : '<b>현재 위치 가져오기</b>를 눌러 위치를 확인하세요.') + '</div>';
      updateBtn(host, rec, site); return;
    }
    var j = U.judgePosition(site, S.gps.lat, S.gps.lng);
    var cls = j.verdict === '정상' ? 'badge-ok' : j.verdict === '반경외(차단)' ? 'badge-danger' : 'badge-warn';
    box.innerHTML =
      '<div class="gps-coord">' + S.gps.lat.toFixed(6) + ', ' + S.gps.lng.toFixed(6) + (S.gps.acc != null ? ' · 오차 ±' + S.gps.acc + 'm' : '') + '</div>' +
      '<div class="gps-dist">' + esc(site.name) + ' 중심에서 <span class="mono">' + j.dist + 'm</span> <span class="muted small">/ 허용 반경 ' + site.radius + 'm</span></div>' +
      '<div class="gps-result"><span class="badge ' + cls + ' badge-lg">' + (j.verdict === '정상' ? '✔ 반경 안 — 정상' : j.verdict === '반경외(차단)' ? '⛔ 반경외 — 출퇴근 차단' : '⚠ 반경외 — 경고 기록 후 허용') + '</span>' +
        '<span class="hint">' + (j.verdict === '정상' ? '현장 반경 안입니다.' : j.verdict === '반경외(차단)' ? '이 현장은 반경 밖 출퇴근이 차단됩니다. 현장 도착 후 다시 시도하세요.' : '기록은 되지만 [반경외]로 표시되어 관리자 확인 대상이 됩니다.') + '</span></div>';
    updateBtn(host, rec, site);
  }

  function updateBtn(host, rec, site) {
    var btn = host.querySelector('#wClockBtn');
    if (!btn) return;
    var ok = !S.busy && !!S.gps && !!site;
    if (S.busy) { btn.disabled = true; return; }
    btn.disabled = !ok;
  }

  function computeSimGps(site) {
    if (!site) return null;
    if (S.sim === 'none') return null;
    if (S.sim === 'out') {
      var d = (Number(site.radius) + 120) / 111320; // 위도 방향으로 반경+120m
      return { lat: site.lat + d, lng: site.lng, acc: 12 };
    }
    return { lat: site.lat + 0.00003, lng: site.lng - 0.00002, acc: 8 };
  }

  function wireForm(host, rec) {
    var isDemo = GA.settings.get().mode === 'demo';
    var siteSel = host.querySelector('#wSite');
    var memoEl = host.querySelector('#wMemo');
    var errEl = host.querySelector('#wError');
    var btn = host.querySelector('#wClockBtn');

    function curSite() { return siteByCode(rec ? rec.siteCode : (siteSel ? siteSel.value : S.siteCode)); }
    function showErr(msg) {
      if (!errEl) return;
      errEl.classList.remove('hidden');
      errEl.querySelector('div').textContent = msg;
      try { errEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
    }
    function syncSiteHint() {
      var s = curSite(); var hint = host.querySelector('#wSiteHint');
      if (s && hint) hint.innerHTML = '유형 ' + esc(s.type) + ' · 허용 반경 ' + s.radius + 'm · 반경외 정책 <b>' + esc(s.outPolicy === '차단' ? '차단' : '경고 허용') + '</b> · 출근 기준 ' + esc(s.startTime || '08:00');
    }
    function refetchSim() {
      var s = curSite();
      S.gps = isDemo ? computeSimGps(s) : S.gps;
      if (isDemo && S.sim === 'none') S.gpsErr = '위치 없음(시뮬레이션) — 위치가 없으면 출퇴근을 등록할 수 없습니다.';
      else if (isDemo) S.gpsErr = '';
      refreshGpsUi(host, rec);
    }

    if (siteSel) {
      siteSel.addEventListener('change', function () { S.siteCode = siteSel.value; S.gps = null; S.gpsErr = ''; syncSiteHint(); if (isDemo) refetchSim(); else refreshGpsUi(host, rec); });
    }
    var simEl = host.querySelector('#wSim');
    if (simEl) simEl.addEventListener('change', function () { S.sim = simEl.value; refetchSim(); });

    var geoBtn = host.querySelector('#wGeoBtn');
    if (geoBtn) geoBtn.addEventListener('click', async function () {
      S.gpsLoading = true; S.gpsErr = ''; refreshGpsUi(host, rec);
      try { S.gps = await ui.geo(); } catch (e) { S.gps = null; S.gpsErr = e.message; }
      S.gpsLoading = false; refreshGpsUi(host, rec);
    });

    var photoInput = host.querySelector('#wPhotoInput');
    var photoPreview = host.querySelector('#wPhotoPreview');
    var photoClear = host.querySelector('#wPhotoClear');
    function paintPhoto() {
      if (!photoPreview) return;
      if (S.photo) {
        photoPreview.innerHTML = '<img src="' + S.photo + '" alt="첨부한 현장 사진">';
        if (photoClear) photoClear.classList.remove('hidden');
      } else {
        photoPreview.innerHTML = icon('camera');
        if (photoClear) photoClear.classList.add('hidden');
      }
    }
    if (photoInput) photoInput.addEventListener('change', async function () {
      var f = photoInput.files && photoInput.files[0];
      photoInput.value = '';
      if (!f) return;
      try {
        photoInput.disabled = true;
        if (photoPreview) photoPreview.innerHTML = '<span class="spinner dark"></span>';
        S.photo = await ui.compressImage(f, { maxSide: 960, quality: 0.68, maxChars: 330000 });
        photoInput.disabled = false;
        paintPhoto();
        ui.toast('사진을 첨부했습니다.', 'ok');
      } catch (e) {
        photoInput.disabled = false;
        paintPhoto();
        showErr(e.message || '사진을 처리하지 못했습니다.');
      }
    });
    if (photoClear) photoClear.addEventListener('click', function () { S.photo = ''; paintPhoto(); });
    if (memoEl) memoEl.addEventListener('input', function () { S.memo = memoEl.value; });

    if (btn) btn.addEventListener('click', async function () {
      if (errEl) errEl.classList.add('hidden');
      var s = curSite();
      if (!s) { showErr('사업장을 선택해 주세요.'); return; }
      if (!S.gps) { showErr('위치를 먼저 확인해 주세요. 위치 없이는 출퇴근을 기록할 수 없습니다.'); return; }
      if (S.memo && S.memo.length > 200) { showErr('메모는 200자 이내로 입력해 주세요.'); return; }
      S.busy = true;
      btn.disabled = true;
      var orig = btn.innerHTML;
      btn.innerHTML = '<span class="spinner"></span> 서버 확인 중…';
      var payload = {
        siteCode: s.code, lat: S.gps.lat, lng: S.gps.lng, acc: S.gps.acc,
        photo: S.photo || '', memo: S.memo || '', deviceId: GA.device.getId()
      };
      try {
        var res = await GA.api.call(rec ? 'clockOut' : 'clockIn', payload);
        S.busy = false;
        S.photo = ''; S.memo = '';
        if (res.verdict === '반경외(경고)') ui.toast('반경외(경고)로 기록되었습니다. 현장 중심에서 ' + res.dist + 'm', 'warn', 4500);
        else ui.toast((rec ? '퇴근' : '출근') + '이 등록되었습니다. (서버 시각 ' + U.fmtTimeHM(rec ? res.record.outTime : res.record.inTime) + ')', 'ok');
        S.gps = null; S.gpsErr = '';
        view(host);
      } catch (e) {
        S.busy = false;
        btn.innerHTML = orig;
        btn.disabled = false;
        showErr(e.message || '등록하지 못했습니다.');
        if (e.code === 'DEVICE_MISMATCH' || e.code === 'ALREADY_CLOCKED_IN' || e.code === 'ALREADY_CLOCKED_OUT' || e.code === 'NO_CLOCK_IN' || e.code === 'AUTH_EXPIRED') {
          // 상태가 바뀌었을 수 있으니 새로고침
          if (e.code !== 'DEVICE_MISMATCH') setTimeout(function () { view(host); }, 1200);
        }
      }
    });

    /* 초기 위치 */
    syncSiteHint();
    if (isDemo) { refetchSim(); }
    else {
      refreshGpsUi(host, rec);
      (async function () {
        S.gpsLoading = true; refreshGpsUi(host, rec);
        try { S.gps = await ui.geo(); } catch (e) { S.gps = null; S.gpsErr = e.message; }
        S.gpsLoading = false; refreshGpsUi(host, rec);
      })();
    }
    paintPhoto();
  }

  /* ---------- 내 기록 ---------- */
  function attCard(r) {
    var photos = '';
    photos += photoThumb(r.inPhoto, '출근 사진', r.id + '-in');
    photos += photoThumb(r.outPhoto, '퇴근 사진', r.id + '-out');
    var work = U.workMinutes(r.inTime, r.outTime);
    return '<div class="rec-card">' +
      '<div class="rec-top"><div class="rec-title">' + esc(U.fmtDateKR(r.date)) + '<small>' + esc(r.siteName) + ' (' + esc(r.siteCode) + ')</small></div>' +
        '<div class="rec-badges">' + ui.statusBadge(r.status) + ui.lateBadge(r.late) + '</div></div>' +
      '<div class="rec-meta">' +
        '<div class="m"><span>출근</span><b class="num">' + esc(U.fmtTimeHM(r.inTime)) + ' ' + ui.posBadge(r.inPos) + '</b></div>' +
        '<div class="m"><span>퇴근</span><b class="num">' + (r.outTime ? esc(U.fmtTimeHM(r.outTime)) + ' ' + ui.posBadge(r.outPos) : '<span class="badge badge-info">근무 중</span>') + '</b></div>' +
        (work != null ? '<div class="m"><span>근무시간</span><b class="num">' + esc(U.fmtDur(work)) + '</b></div>' : '') +
        '<div class="m"><span>위치</span><b>' + (r.inDist != null ? '출근 ' + r.inDist + 'm' + (r.outDist != null ? ' · 퇴근 ' + r.outDist + 'm' : '') : '-') + '</b></div>' +
      '</div>' +
      ((r.inMemo || r.outMemo) ? '<div class="rec-text">' + (r.inMemo ? '출근 메모: ' + esc(r.inMemo) : '') + (r.inMemo && r.outMemo ? '\n' : '') + (r.outMemo ? '퇴근 메모: ' + esc(r.outMemo) : '') + '</div>' : '') +
      (photos ? '<div class="row mt-8">' + photos + '</div>' : '') +
      (r.editor ? '<div class="rec-edit-flag mt-8">관리자 수정됨 · ' + esc(U.fmtDateTimeShort(r.editedAt)) + '</div>' : '') +
      '</div>';
  }

  function photoThumb(photo, label, key) {
    if (!photo) return '';
    if (photo.indexOf('data:image') === 0) return '<img class="rec-photo" src="' + photo + '" alt="' + label + '" data-photo-view="' + key + '">';
    return '<a class="btn btn-xs btn-soft" href="' + esc(photo) + '" target="_blank" rel="noopener">' + icon('image') + ' ' + label + ' 보기</a>';
  }

  async function renderRecords(host) {
    host.innerHTML = '<div class="card card-pad"><div class="row"><span class="spinner dark"></span><span class="muted">내 기록을 불러오는 중…</span></div></div>';
    try {
      var res = await GA.api.call('getMyRecords', {});
      S.recs = res.records || [];
      var recs = S.recs;
      paintRecords(host, recs);
    } catch (e) {
      host.innerHTML = '<div class="card card-pad"><div class="alert alert-danger">' + icon('alert') + '<div>' + esc(e.message) + '</div></div></div>';
    }
  }
  function paintRecords(host, recs) {
    var month = todayStr().slice(0, 7);
    var thisMonth = recs.filter(function (r) { return r.date.slice(0, 7) === month; });
    var late = thisMonth.filter(function (r) { return r.late === '지각'; }).length;
    var outside = thisMonth.filter(function (r) { return r.inPos !== '정상' || r.outPos === '반경외(경고)' || r.outPos === '반경외(차단)'; }).length;
    var mins = thisMonth.reduce(function (s, r) { return s + (U.workMinutes(r.inTime, r.outTime) || 0); }, 0);
    host.innerHTML =
      '<div class="page-head"><div><h1>내 기록</h1><div class="sub">내 출퇴근 기록만 볼 수 있습니다. (읽기 전용)</div></div></div>' +
      '<div class="kpi-grid">' +
        '<div class="kpi ok"><div class="k-label">이번 달 출근</div><div class="k-val">' + thisMonth.length + '<small>일</small></div></div>' +
        '<div class="kpi warn"><div class="k-label">지각</div><div class="k-val">' + late + '<small>건</small></div></div>' +
        '<div class="kpi danger"><div class="k-label">반경외</div><div class="k-val">' + outside + '<small>건</small></div></div>' +
        '<div class="kpi info"><div class="k-label">총 근무</div><div class="k-val" style="font-size:18px">' + Math.floor(mins / 60) + '<small>시간 ' + (mins % 60) + '분</small></div></div>' +
      '</div>' +
      '<div class="alert alert-muted mt-12">' + icon('info') + '<div>' + ((GA.state.user && GA.state.user.role === 'SITE_ADMIN') ? '내 출퇴근 기록입니다. 관리자 기록은 [4대 기록]에서 <b>담당 사업장 범위</b>로 확인·수정·승인할 수 있습니다.' : '근로자 모드에서는 <b>본인 출퇴근 입력</b>만 가능합니다. 수정·삭제·다운로드·다른 직원 기록은 관리자만 할 수 있습니다.') + '</div></div>' +
      '<div class="section-title"><h2>전체 기록 (' + recs.length + '건)</h2><span class="small muted">최근 60건 표시</span></div>' +
      (recs.length ? '<div class="rec-list">' + recs.map(attCard).join('') + '</div>' : '<div class="card"><div class="empty">' + icon('list') + '<b>기록이 없습니다</b>출근을 등록하면 여기에 표시됩니다.</div></div>');
    wirePhotoView(host);
  }

  function wirePhotoView(host) {
    host.onclick = function (e) {
      var img = e.target.closest('[data-photo-view]');
      if (!img) return;
      var src = img.src;
      ui.openModal({ title: '첨부 사진', narrow: true, body: '<img src="' + src + '" alt="첨부 사진" style="width:100%;border-radius:12px">', footer: '<button type="button" class="btn btn-soft" data-modal-close>닫기</button>' });
    };
  }

  /* ---------- 내 정보 ---------- */
  function renderMe(host) {
    var me = GA.state.user, sites = GA.state.sites || [];
    var siteNames = (me.allowedSites || []).map(function (c) { var s = sites.find(function (x) { return x.code === c; }); return s ? s.name : c; }).join(', ');
    var homeSite = sites.find(function (x) { return x.code === me.siteCode; });
    var isDemo = GA.settings.get().mode === 'demo';
    host.innerHTML =
      '<div class="page-head"><div><h1>내 정보</h1><div class="sub">계정과 기기 정보를 확인합니다.</div></div></div>' +
      '<div class="card"><div class="card-head"><h3>' + esc(me.name) + '</h3><span class="badge badge-navy">근로자 모드</span></div>' +
        '<div class="card-body"><div class="rec-meta">' +
          '<div class="m"><span>사번</span><b class="mono">' + esc(me.empNo) + '</b></div>' +
          '<div class="m"><span>직책</span><b>' + esc(me.position || '-') + '</b></div>' +
          '<div class="m"><span>소속 사업장</span><b>' + esc(homeSite ? homeSite.name : me.siteCode) + '</b></div>' +
          '<div class="m"><span>상태</span><b>' + esc(me.status || '재직') + '</b></div>' +
          '<div class="m"><span>출퇴근 가능 사업장</span><b>' + esc(siteNames || '-') + '</b></div>' +
          '<div class="m"><span>기기 식별 (1인 1기기)</span><b>' + (me.hasDevice ? esc(me.deviceId || '등록됨') : '아직 등록 전 — 첫 출근 시 자동 등록') + '</b></div>' +
        '</div></div></div>' +

      '<div class="card"><div class="card-head"><h3>계정·앱 설정</h3></div><div class="card-body menu-list">' +
        '<button type="button" class="menu-item" id="mePinBtn" style="width:100%;text-align:left"><span class="mi">' + icon('key') + '</span><span class="mt"><b>PIN 변경</b><span>본인 PIN을 새로 정합니다 (숫자 4~6자리)</span></span><span class="arrow">›</span></button>' +
        '<button type="button" class="menu-item" id="meThemeBtn" style="width:100%;text-align:left"><span class="mi">' + icon('sun') + '</span><span class="mt"><b>화면 테마 전환</b><span>현재 ' + (document.documentElement.dataset.theme === 'dark' ? '다크' : '라이트') + ' 모드 — 눌러서 바꾸기</span></span><span class="arrow">›</span></button>' +
        '<button type="button" class="menu-item" id="meServerBtn" style="width:100%;text-align:left"><span class="mi">' + icon('wifi') + '</span><span class="mt"><b>서버 연결 설정</b><span>현재 ' + (isDemo ? '즉시 체험(데모) 모드' : '실연동 서버 연결됨') + '</span></span><span class="arrow">›</span></button>' +
        '<button type="button" class="menu-item" id="meLogout" style="width:100%;text-align:left"><span class="mi" style="background:var(--danger)">' + icon('logout') + '</span><span class="mt"><b>로그아웃</b><span>이 기기에서 로그아웃합니다</span></span><span class="arrow">›</span></button>' +
      '</div></div>' +
      '<div class="alert alert-muted mt-12">' + icon('shield') + '<div>근로자 모드 권한: <b>본인 출퇴근 입력·조회만</b> 가능합니다. 다른 직원의 출퇴근, 장비투입·금일작업·TBM 작성, 관리자 메뉴, 수정·삭제, 파일 다운로드는 모두 차단되어 있습니다.</div></div>' +
      '<div class="worker-note" style="margin-top:14px">제너텍 통합 출퇴근·현장일지 v1.1 · 서버 시각 ' + (GA.clock.synced() ? '동기화됨' : '미동기화') + '</div>';

    host.querySelector('#mePinBtn').addEventListener('click', function () { openChangePin(); });
    host.querySelector('#meThemeBtn').addEventListener('click', function () { GA.toggleTheme(); renderMe(host); });
    host.querySelector('#meServerBtn').addEventListener('click', function () { GA.openServerSettings(); });
    host.querySelector('#meLogout').addEventListener('click', function () { GA.logout(); });
  }

  function openChangePin() {
    ui.openModal({
      title: 'PIN 변경', sub: '숫자 4~6자리로 정해 주세요', narrow: true,
      body:
        '<div class="field"><label for="cpCur">현재 PIN</label><input class="input" id="cpCur" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password"></div>' +
        '<div class="field"><label for="cpNew">새 PIN</label><input class="input" id="cpNew" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></div>' +
        '<div class="field"><label for="cpNew2">새 PIN 확인</label><input class="input" id="cpNew2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></div>' +
        '<div class="alert alert-danger hidden" id="cpErr">' + icon('alert') + '<div></div></div>',
      footer: '<button type="button" class="btn btn-soft" data-modal-close>취소</button><button type="button" class="btn btn-primary" id="cpSave">변경</button>',
      onMount: function (modal) {
        ['cpCur', 'cpNew', 'cpNew2'].forEach(function (id) {
          var el = modal.querySelector('#' + id);
          el.addEventListener('input', function () { el.value = el.value.replace(/\D/g, '').slice(0, 6); });
        });
        modal.querySelector('#cpSave').addEventListener('click', async function () {
          var cur = modal.querySelector('#cpCur').value, np = modal.querySelector('#cpNew').value, np2 = modal.querySelector('#cpNew2').value;
          var err = modal.querySelector('#cpErr');
          function fail(m) { err.classList.remove('hidden'); err.querySelector('div').textContent = m; }
          if (!/^\d{4,6}$/.test(np)) return fail('새 PIN은 숫자 4~6자리여야 합니다.');
          if (np !== np2) return fail('새 PIN 확인이 일치하지 않습니다.');
          if (np === cur) return fail('현재 PIN과 다른 PIN으로 정해 주세요.');
          ui.setBusy(this, true, '변경 중…');
          try {
            await GA.api.call('changePin', { currentPin: cur, newPin: np });
            ui.closeModal(); ui.toast('PIN을 변경했습니다.', 'ok');
          } catch (e) { ui.setBusy(this, false); fail(e.message); }
        });
      }
    });
  }

  GA.worker = {
    clearTimers: clearTimers,
    render: function (viewName, params, host) {
      clearTimers();
      if (viewName === 'home') return render(host);
      if (viewName === 'records') return renderRecords(host);
      if (viewName === 'me') return renderMe(host);
      host.innerHTML = '<div class="card card-pad">알 수 없는 화면입니다.</div>';
    }
  };
})(window);
