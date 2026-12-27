/* app.js — 앱 부팅, 로그인, 공통 셸(상단바·사이드바·하단탭), 라우터, 서버 연결 설정 */
(function (root) {
  'use strict';
  var GA = root.GA, U = GA.util, esc = U.esc, ui = GA.ui;

  var state = GA.state = { user: null, sites: [], route: null };
  var clockTimer = null;

  /* ---------- 브랜드 마크 ---------- */
  GA.brandMark = function (cls) {
    return '<svg class="' + (cls || 'mark') + '" viewBox="0 0 48 48" aria-hidden="true">' +
      '<rect width="48" height="48" rx="12" fill="#0F2744"/>' +
      '<polyline points="15,13 24,7.5 33,13" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M34.5 24.5A11.5 11.5 0 1 0 35.5 30" fill="none" stroke="#C6A15B" stroke-width="4.4" stroke-linecap="round"/>' +
      '<line x1="25" y1="24.5" x2="35.5" y2="24.5" stroke="#C6A15B" stroke-width="4.4" stroke-linecap="round"/>' +
      '</svg>';
  };

  /* ---------- 테마 ---------- */
  function applyTheme() {
    var saved = null;
    try { saved = root.localStorage.getItem('gt_theme'); } catch (e) {}
    var prefersDark = root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches;
    var theme = saved === 'dark' || saved === 'light' ? saved : (prefersDark ? 'dark' : 'light');
    document.documentElement.dataset.theme = theme;
    return theme;
  }
  function toggleTheme() {
    var cur = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    var next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { root.localStorage.setItem('gt_theme', next); } catch (e) {}
    return next;
  }
  GA.toggleTheme = toggleTheme;

  /* ---------- 라우터 ---------- */
  function parseHash() {
    var raw = String(root.location.hash || '').replace(/^#\/?/, '');
    var qIdx = raw.indexOf('?');
    var path = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
    var query = qIdx >= 0 ? raw.slice(qIdx + 1) : '';
    var parts = path.split('/').filter(Boolean);
    var params = {};
    query.split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('=');
      var k = i >= 0 ? kv.slice(0, i) : kv, v = i >= 0 ? kv.slice(i + 1) : '';
      try { params[decodeURIComponent(k)] = decodeURIComponent(v); } catch (e) { params[k] = v; }
    });
    return { section: parts[0] || '', view: parts[1] || '', params: params };
  }
  GA.navigate = function (hash) {
    if (root.location.hash === hash) { handleRoute(); }
    else { root.location.hash = hash; }
  };
  GA.replaceHash = function (hash) {
    try { root.history.replaceState(null, '', hash); } catch (e) { root.location.hash = hash; }
    handleRoute();
  };

  var WORKER_VIEWS = ['home', 'records', 'me'];
  var ADMIN_VIEWS = ['dashboard', 'records', 'report', 'manage', 'sites', 'employees', 'audit', 'settings'];
  var SITE_VIEWS = ['dashboard', 'records', 'report', 'clock', 'myrecords', 'team', 'settings'];

  function handleRoute() {
    if (!state.user) { renderLogin(); return; }
    var r = parseHash();
    var role = GA.role.normalize(state.user.role);
    var section = GA.role.section(role);
    var valid = role === 'ADMIN' ? ADMIN_VIEWS : role === 'SITE_ADMIN' ? SITE_VIEWS : WORKER_VIEWS;
    var def = GA.role.info(role).def;
    if (r.section !== section) {
      if (r.section === 'admin' && role !== 'ADMIN') {
        ui.toast(role === 'SITE_ADMIN' ? '본사 총괄관리자 전용 메뉴입니다.' : '관리자 메뉴는 관리자 계정만 접근할 수 있습니다.', 'warn');
      } else if (r.section === 'site' && role === 'WORKER') {
        ui.toast('현장 관리자 메뉴는 현장 관리자 계정만 접근할 수 있습니다.', 'warn');
      } else if (r.section === 'worker' && role !== 'WORKER') {
        ui.toast('이 메뉴는 접근할 수 없습니다.', 'warn');
      }
      try { root.history.replaceState(null, '', '#/' + section + '/' + def); } catch (e) {}
      r = { section: section, view: def, params: {} };
    }
    if (valid.indexOf(r.view) < 0) {
      try { root.history.replaceState(null, '', '#/' + section + '/' + def); } catch (e) {}
      r = { section: section, view: def, params: {} };
    }
    state.route = r;
    renderShell(r);
    renderView(r);
  }
  GA.rerender = function () { if (state.user) { renderShell(state.route || parseHash()); renderView(state.route || parseHash()); } };

  function renderView(r) {
    var host = document.getElementById('view');
    if (!host) return;
    try {
      if (GA.worker && GA.worker.clearTimers) GA.worker.clearTimers();
      var role = GA.role.normalize(state.user.role);
      if (role === 'ADMIN') GA.admin.render(r.view, r.params, host);
      else if (role === 'SITE_ADMIN') GA.site.render(r.view, r.params, host);
      else GA.worker.render(r.view, r.params, host);
    } catch (e) {
      console.error('[view error]', e);
      host.innerHTML = '<div class="card card-pad"><div class="alert alert-danger">' + GA.icon('alert') + '<div><b>화면을 표시하지 못했습니다.</b><br>' + esc(e && e.message || e) + '</div></div></div>';
    }
    // 라우트 변경 시 스크롤 상단
    try { root.scrollTo(0, 0); } catch (e) {}
  }

  /* ---------- 셸 ---------- */
  var WORKER_NAV = [
    { view: 'home', label: '출퇴근', icon: 'clock' },
    { view: 'records', label: '내 기록', icon: 'list' },
    { view: 'me', label: '내 정보', icon: 'user' }
  ];
  var ADMIN_SIDE = [
    { view: 'dashboard', label: '대시보드', icon: 'home', group: 'main' },
    { view: 'records', label: '4대 기록', icon: 'clipboard', group: 'main' },
    { view: 'report', label: '집계·다운로드', icon: 'chart', group: 'main' },
    { view: 'sites', label: '사업장 관리', icon: 'building', group: 'admin' },
    { view: 'employees', label: '직원 관리', icon: 'users', group: 'admin' },
    { view: 'audit', label: '감사로그', icon: 'shield', group: 'admin' },
    { view: 'settings', label: '설정', icon: 'settings', group: 'bottom' }
  ];
  var ADMIN_BOTTOM = [
    { view: 'dashboard', label: '홈', icon: 'home' },
    { view: 'records', label: '기록', icon: 'clipboard' },
    { view: 'report', label: '집계', icon: 'chart' },
    { view: 'manage', label: '관리', icon: 'grid' },
    { view: 'settings', label: '설정', icon: 'settings' }
  ];
  /* 현장 관리자(SITE_ADMIN) — 담당 사업장 범위만. 사업장 관리·직원 관리·감사로그 메뉴 없음 */
  var SITE_SIDE = [
    { view: 'dashboard', label: '대시보드', icon: 'home', group: 'main' },
    { view: 'records', label: '4대 기록', icon: 'clipboard', group: 'main' },
    { view: 'report', label: '집계·다운로드', icon: 'chart', group: 'main' },
    { view: 'team', label: '담당 현장 근로자', icon: 'users', group: 'field' },
    { view: 'clock', label: '내 출퇴근', icon: 'clock', group: 'field' },
    { view: 'settings', label: '설정', icon: 'settings', group: 'bottom' }
  ];
  var SITE_BOTTOM = [
    { view: 'dashboard', label: '홈', icon: 'home' },
    { view: 'records', label: '기록', icon: 'clipboard' },
    { view: 'report', label: '집계', icon: 'chart' },
    { view: 'clock', label: '출퇴근', icon: 'clock' },
    { view: 'settings', label: '설정', icon: 'settings' }
  ];
  var SIDE_SEPS = {
    admin: { admin: '관리', bottom: '계정' },
    site: { field: '담당 현장', bottom: '계정' }
  };

  function modeLabel() {
    var s = GA.settings.get();
    return s.mode === 'live' ? '실연동' : '데모';
  }
  function renderShell(r) {
    var app = document.getElementById('app');
    var role = GA.role.normalize(state.user.role);
    var isAdmin = role === 'ADMIN';
    var isSite = role === 'SITE_ADMIN';
    var hasSide = isAdmin || isSite;
    var section = GA.role.section(role);
    var active = r.view;
    if (isAdmin && active === 'manage') active = '__manage__';
    var navActive = isSite && active === 'myrecords' ? 'clock' : active;
    var sideHtml = '';
    if (hasSide) {
      var sideItems = isAdmin ? ADMIN_SIDE : SITE_SIDE;
      var seps = isAdmin ? SIDE_SEPS.admin : SIDE_SEPS.site;
      var lastGroup = '';
      sideHtml += '<aside class="sidebar"><div class="side-user"><b>' + esc(state.user.name) + '</b><span>' + esc(state.user.empNo) + ' · ' + (isAdmin ? '관리자 모드' : '현장 관리자 모드') + '</span></div><nav class="side-nav" aria-label="' + (isAdmin ? '관리자 메뉴' : '현장 관리자 메뉴') + '">';
      sideItems.forEach(function (it) {
        if (it.group !== lastGroup) {
          if (seps[it.group]) sideHtml += '<div class="side-sep">' + seps[it.group] + '</div>';
          lastGroup = it.group;
        }
        var on = navActive === it.view;
        sideHtml += '<a class="side-link' + (on ? ' active' : '') + '" href="#/' + section + '/' + it.view + '">' + GA.icon(it.icon) + '<span>' + esc(it.label) + '</span></a>';
      });
      sideHtml += '</nav><div class="side-foot">제너텍 통합 출퇴근·현장일지 v1.1<br>' + (GA.settings.get().mode === 'live' ? '실연동 서버' : '즉시 체험 데모') + '</div></aside>';
    }
    var navItems = isAdmin ? ADMIN_BOTTOM : isSite ? SITE_BOTTOM : WORKER_NAV;
    var bottomHtml = '<nav class="bottom-nav" aria-label="하단 메뉴">' + navItems.map(function (it) {
      var on = navActive === it.view || (isAdmin && it.view === 'manage' && active === '__manage__');
      return '<a class="bnav-item' + (on ? ' active' : '') + '" href="#/' + section + '/' + it.view + '">' + GA.icon(it.icon) + '<span>' + esc(it.label) + '</span></a>';
    }).join('') + '</nav>';

    app.innerHTML =
      '<div class="shell' + (hasSide ? ' with-sidebar' : '') + '">' +
        '<header class="topbar">' +
          '<div class="topbar-left">' + GA.brandMark('mark') +
            '<div class="tb-title"><span class="tb-word">GENETEC</span><span class="tb-sub">통합 출퇴근·현장일지 · ' + esc(isAdmin ? '관리자' : isSite ? '현장 관리자' : '근로자') + ' 모드</span></div>' +
          '</div>' +
          '<div class="topbar-right">' +
            '<span class="clock-chip" id="tbClock" title="서버 기준 시각(Asia/Seoul)"><span class="dot"></span><span class="js-clock-text">--:--:--</span></span>' +
            '<button type="button" class="icon-btn" id="themeBtn" aria-label="다크/라이트 전환">' + GA.icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon') + '</button>' +
          '</div>' +
        '</header>' +
        '<div class="layout">' + sideHtml + '<main class="main"><div class="container" id="view"></div></main></div>' +
        bottomHtml +
      '</div>';

    var tb = document.getElementById('themeBtn');
    if (tb) tb.addEventListener('click', function () { var t = toggleTheme(); tb.innerHTML = GA.icon(t === 'dark' ? 'sun' : 'moon'); });
    startClock();
  }

  function startClock() {
    if (clockTimer) clearInterval(clockTimer);
    function tick() {
      var el = document.querySelector('#tbClock .js-clock-text');
      if (!el) return;
      var t = GA.clock.synced() ? GA.clock.timeStr() : U.kstTime(new Date());
      el.textContent = t;
      var wrap = document.getElementById('tbClock');
      if (wrap) wrap.title = '서버 기준 시각(Asia/Seoul) ' + (GA.clock.synced() ? U.kstDateTime(GA.clock.now()) : '');
    }
    tick();
    clockTimer = setInterval(tick, 1000);
  }

  /* ---------- 로그인 ---------- */
  function modeChip() {
    var s = GA.settings.get();
    if (s.mode === 'live') {
      var host = '';
      try { host = new URL(s.apiUrl).host; } catch (e) { host = s.apiUrl ? '주소 확인 필요' : '주소 미설정'; }
      return '<span class="badge badge-ok badge-lg">' + GA.icon('wifi', 'style="width:13px;height:13px"') + ' 실연동 모드 · ' + esc(host) + '</span>';
    }
    return '<span class="badge badge-gold badge-lg">' + GA.icon('shield', 'style="width:13px;height:13px"') + ' 즉시 체험(데모) 모드</span>';
  }

  function renderLogin() {
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    var s = GA.settings.get();
    var rootEl = document.getElementById('app');
    var isLive = s.mode === 'live';
    rootEl.innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
        '<div class="login-brand">' + GA.brandMark('mark') + '<div><div class="login-logo-word">GENETEC</div><div class="small muted">제너텍(주) 현장 통합 기록</div></div></div>' +
        '<h1 class="login-title">통합 출퇴근·현장일지</h1>' +
        '<p class="login-sub">본사·공장·현장(최대 50개 사업장) · 출퇴근 / 장비투입 / 금일작업 / TBM 일지</p>' +
        '<div class="login-mode" id="loginModeChip">' + modeChip() + '</div>' +
        '<form class="login-form" id="loginForm" autocomplete="off" novalidate>' +
          '<div class="field" style="margin-bottom:0"><label for="loginEmpNo">사번</label>' +
            '<input class="input" id="loginEmpNo" name="empNo" type="text" inputmode="text" autocapitalize="characters" autocomplete="username" placeholder="예: W1001" maxlength="10" required></div>' +
          '<div class="field" style="margin-bottom:0"><label for="loginPin">PIN (숫자 4~6자리)</label>' +
            '<input class="input" id="loginPin" name="pin" type="password" inputmode="numeric" autocomplete="current-password" placeholder="PIN" maxlength="6" required></div>' +
          '<div class="alert alert-danger hidden" id="loginErr" role="alert">' + GA.icon('alert') + '<div></div></div>' +
          '<button class="btn btn-primary btn-lg" id="loginBtn" type="submit">' + GA.icon('login') + ' 로그인</button>' +
        '</form>' +
        (isLive ? (
          '<div class="alert alert-muted mt-12">' + GA.icon('info') + '<div>실연동 모드입니다. 회사에서 알려 준 <b>사번</b>과 <b>PIN</b>으로 로그인하세요. 기록은 구글 스프레드시트에 저장됩니다.</div></div>'
        ) : (
          '<div class="demo-box" id="demoBox">' +
            '<h4>즉시 체험 — 가상 계정으로 바로 눌러 보기 (3단계 권한)</h4>' +
            '<div class="demo-accounts">' +
              '<button type="button" class="demo-acct-btn" data-demo="worker"><b>근로자 체험</b><span>홍길동 · W1001 / PIN 1001</span></button>' +
              '<button type="button" class="demo-acct-btn" data-demo="admin"><b>관리자 체험</b><span>관리자(데모) · A0001 / PIN 9001</span></button>' +
              '<button type="button" class="demo-acct-btn wide" data-demo="site"><b>현장 관리자 체험</b><span>현장소장(데모) · S1001 / PIN 8001 · 담당: 해운대센텀(SITE-A)만</span></button>' +
            '</div>' +
            '<div class="demo-note">가상의 사업장 8곳과 가상 직원 6명(본사 관리자·현장 관리자·근로자)만 들어 있는 <b>테스트 데이터</b>입니다. 실제 직원 실명·전화번호·연봉 등은 없습니다. 입력한 내용은 이 브라우저에만 저장됩니다.</div>' +
          '</div>'
        )) +
        '<div class="login-foot">' +
          '<button type="button" class="link-btn" id="openServerSettings">서버 연결 설정 (' + (isLive ? '실연동' : '데모') + ' ↔ 변경)</button>' +
          '<span class="small muted">v1.1</span>' +
        '</div>' +
      '</div></div>';

    var form = document.getElementById('loginForm');
    var empEl = document.getElementById('loginEmpNo');
    var pinEl = document.getElementById('loginPin');
    var errEl = document.getElementById('loginErr');
    var btn = document.getElementById('loginBtn');
    function showErr(msg) {
      errEl.classList.remove('hidden');
      errEl.querySelector('div').textContent = msg;
    }
    empEl.addEventListener('input', function () { empEl.value = empEl.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    pinEl.addEventListener('input', function () { pinEl.value = pinEl.value.replace(/\D/g, '').slice(0, 6); });
    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      errEl.classList.add('hidden');
      var empNo = empEl.value.trim().toUpperCase(), pin = pinEl.value.trim();
      if (!empNo || !pin) { showErr('사번과 PIN을 모두 입력해 주세요.'); return; }
      ui.setBusy(btn, true, '확인 중…');
      try {
        var data = await GA.api.call('login', { empNo: empNo, pin: pin, deviceId: GA.device.getId() });
        GA.session.set({ token: data.token, user: data.user, mode: GA.settings.get().mode, at: Date.now() });
        state.user = data.user; state.sites = data.sites || [];
        if (typeof GA.resetUiState === 'function') GA.resetUiState();
        ui.toast(data.user.name + '님, 환영합니다. (' + GA.role.info(data.user.role).mode + ')', 'ok');
        var startHash = GA.role.homeHash(data.user.role);
        try { root.history.replaceState(null, '', startHash); } catch (e) { root.location.hash = startHash; }
        handleRoute();
      } catch (e) {
        showErr(e.message || '로그인하지 못했습니다.');
        ui.setBusy(btn, false);
      }
    });
    var box = document.getElementById('demoBox');
    if (box) {
      box.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-demo]');
        if (!b) return;
        if (b.dataset.demo === 'worker') { empEl.value = 'W1001'; pinEl.value = '1001'; }
        else if (b.dataset.demo === 'site') { empEl.value = 'S1001'; pinEl.value = '8001'; }
        else { empEl.value = 'A0001'; pinEl.value = '9001'; }
        errEl.classList.add('hidden');
        form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true }));
      });
    }
    document.getElementById('openServerSettings').addEventListener('click', function () { openServerSettings(); });
  }

  /* ---------- 서버 연결 설정 ---------- */
  function openServerSettings() {
    var s = GA.settings.get();
    var body =
      '<div class="seg" id="modeSeg" role="tablist">' +
        '<button type="button" data-mode="demo" class="' + (s.mode === 'demo' ? 'active' : '') + '">즉시 체험(데모)</button>' +
        '<button type="button" data-mode="live" class="' + (s.mode === 'live' ? 'active' : '') + '">실연동(Apps Script)</button>' +
      '</div>' +
      '<div class="alert alert-muted mt-12" id="modeHelp"></div>' +
      '<div class="field mt-12" id="urlField">' +
        '<label for="apiUrlInput">Google Apps Script 웹앱 URL</label>' +
        '<input class="input" id="apiUrlInput" type="url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(s.apiUrl) + '">' +
        '<div class="hint">배포 가이드(<b>backend/Code.gs</b>)의 [웹앱 배포] 단계에서 받은 <b>/exec</b> 주소를 붙여넣으세요. 액세스는 <b>모든 사용자</b>로 배포해야 합니다.</div>' +
      '</div>' +
      '<div class="mt-8" id="pingRow"><button type="button" class="btn btn-soft" id="pingBtn">' + GA.icon('wifi') + ' 연결 테스트</button></div>' +
      '<div class="alert hidden mt-8" id="pingResult"></div>';

    ui.openModal({
      title: '서버 연결 설정', sub: '데모 모드와 실연동 모드를 고르세요', narrow: true, body: body,
      footer: '<button type="button" class="btn btn-soft" data-modal-close>취소</button><button type="button" class="btn btn-primary" id="saveServerBtn">저장</button>',
      onMount: function (modal) {
        var mode = s.mode;
        var seg = modal.querySelector('#modeSeg');
        var help = modal.querySelector('#modeHelp');
        var urlField = modal.querySelector('#urlField');
        var urlInput = modal.querySelector('#apiUrlInput');
        var pingRow = modal.querySelector('#pingRow');
        var pingResult = modal.querySelector('#pingResult');
        function refresh() {
          seg.querySelectorAll('button').forEach(function (b) { b.classList.toggle('active', b.dataset.mode === mode); });
          var demo = mode === 'demo';
          urlField.classList.toggle('hidden', demo);
          pingRow.classList.toggle('hidden', demo);
          pingResult.classList.add('hidden');
          help.innerHTML = demo
            ? GA.icon('info') + '<div><b>즉시 체험(데모) 모드</b> — 서버 없이 이 브라우저 안에서 출퇴근·장비·작업·TBM·집계·다운로드를 모두 체험합니다. 가상 데이터만 사용합니다.</div>'
            : GA.icon('info') + '<div><b>실연동 모드</b> — Google 스프레드시트(7개 시트)와 Google 드라이브(사진)에 실제로 저장합니다. 서버 시각·GPS 반경·기기 바인딩을 서버에서 검증합니다.</div>';
        }
        seg.addEventListener('click', function (e) {
          var b = e.target.closest('[data-mode]'); if (!b) return;
          mode = b.dataset.mode; refresh();
        });
        modal.querySelector('#pingBtn').addEventListener('click', async function () {
          var btn = this;
          pingResult.classList.add('hidden');
          var url;
          try { url = GA.live.normalizeUrl(urlInput.value); } catch (e) { show(false, e.message); return; }
          if (!url) { show(false, '웹앱 URL을 입력해 주세요.'); return; }
          ui.setBusy(btn, true, '연결 중…');
          try {
            var res = await GA.live.ping(url);
            ui.setBusy(btn, false);
            show(true, '연결 성공! ' + (res.info && res.info.version ? '서버 v' + res.info.version : '응답 확인') + (res.via === 'jsonp' ? ' (GET 연결 확인 · 저장 시 POST 통신을 사용합니다)' : ''));
          } catch (e) {
            ui.setBusy(btn, false);
            show(false, e.message || '연결하지 못했습니다.');
          }
        });
        function show(ok, msg) {
          pingResult.className = 'alert mt-8 ' + (ok ? 'alert-ok' : 'alert-danger');
          pingResult.innerHTML = GA.icon(ok ? 'checkCircle' : 'alert') + '<div>' + esc(msg) + '</div>';
        }
        modal.querySelector('#saveServerBtn').addEventListener('click', function () {
          var url = '';
          if (mode === 'live') {
            try { url = GA.live.normalizeUrl(urlInput.value); } catch (e) { show(false, e.message); return; }
            if (!url) { show(false, '실연동 모드에서는 웹앱 URL이 필요합니다.'); urlField.classList.remove('hidden'); return; }
          }
          var before = GA.settings.get();
          if (before.mode !== mode || before.apiUrl !== url) {
            GA.settings.set({ mode: mode, apiUrl: url });
            GA.session.clear();
            state.user = null; state.sites = [];
            ui.closeModal();
            ui.toast('서버 설정을 저장했습니다. 다시 로그인해 주세요.', 'ok');
            GA.clock.reset();
            renderLogin();
          } else { ui.closeModal(); }
        });
        refresh();
      }
    });
  }
  GA.openServerSettings = openServerSettings;

  GA.logout = async function () {
    try { await GA.api.call('logout', {}); } catch (e) {}
    GA.session.clear();
    state.user = null; state.sites = [];
    if (typeof GA.resetUiState === 'function') GA.resetUiState();
    ui.closeModal();
    ui.toast('로그아웃했습니다.');
    try { root.history.replaceState(null, '', '#/login'); } catch (e) {}
    renderLogin();
  };

  /* ---------- 부팅 ---------- */
  GA.onAuthExpired = function (msg) {
    state.user = null; state.sites = [];
    ui.toast(msg || '로그인이 만료되었습니다. 다시 로그인해 주세요.', 'warn');
    renderLogin();
  };

  async function boot() {
    applyTheme();
    root.addEventListener('hashchange', handleRoute);
    var sess = GA.session.get();
    if (!sess) { renderLogin(); return; }
    try {
      var data = await GA.api.call('me', {});
      state.user = data.user; state.sites = data.sites || [];
      GA.session.set({ token: sess.token, user: data.user, mode: sess.mode, at: sess.at });
      if (!root.location.hash || root.location.hash === '#/login') {
        try { root.history.replaceState(null, '', GA.role.homeHash(data.user.role)); } catch (e) {}
      }
      handleRoute();
    } catch (e) {
      GA.session.clear();
      renderLogin();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
