/* site.js — 현장 관리자(SITE_ADMIN) 모드: 담당 사업장 범위의 대시보드·4대 기록·집계·담당 현장 근로자·내 출퇴근·설정
   서버(demo-server.js / Code.gs)가 같은 범위를 강제합니다. 이 파일은 화면과 메뉴만 역할에 맞게 고릅니다. */
(function (root) {
  'use strict';
  var GA = root.GA, U = GA.util, esc = U.esc, ui = GA.ui, icon = GA.icon;
  var AU = GA.adminUtil, S = AU.S;

  function todayStr() { return GA.clock.synced() ? GA.clock.dateStr() : U.kstDate(new Date()); }
  function findSite(sites, code) { return (sites || []).find(function (s) { return s.code === code; }) || null; }
  function siteNames(sites, codes) {
    return (codes || []).map(function (c) { var s = findSite(sites, c); return s ? s.name : c; });
  }

  /* ============================================================
     담당 현장 근로자 (조회 전용)
  ============================================================ */
  async function renderTeam(host) {
    host.innerHTML = AU.loadingCard();
    var today = todayStr();
    var data;
    try {
      data = await GA.api.call('getRecords', { siteCode: 'ALL', from: today, to: today, q: '' });
    } catch (e) { host.innerHTML = AU.errCard(e.message); return; }
    var sites = data.sites || [];
    GA.state.sites = sites.length ? sites : GA.state.sites;
    paintTeam(host, data, today);
  }

  function paintTeam(host, data, today) {
    var sites = data.sites || [];
    var emps = (data.employees || []).filter(function (e) { return e.role === 'WORKER'; });
    var att = data.attendance || [];
    var cards = emps.map(function (e) {
      var rec = att.find(function (r) { return r.empNo === e.empNo && r.date === today; });
      var attHtml;
      if (!rec) attHtml = '<span class="badge badge-muted">오늘 출근 전</span>';
      else if (!rec.outTime) attHtml = '<span class="badge badge-info">근무 중</span> <span class="mono">' + esc(U.fmtTimeHM(rec.inTime)) + ' 출근</span> ' + ui.posBadge(rec.inPos);
      else attHtml = '<span class="badge badge-ok">퇴근 완료</span> <span class="mono">' + esc(U.fmtTimeHM(rec.inTime)) + ' ~ ' + esc(U.fmtTimeHM(rec.outTime)) + '</span> ' + ui.posBadge(rec.inPos);
      return '<div class="site-card">' +
        '<div class="site-top"><div><div class="site-code">' + esc(e.empNo) + '</div><div class="site-name">' + esc(e.name) + (e.position ? ' <span class="muted" style="font-weight:600;font-size:12.5px">· ' + esc(e.position) + '</span>' : '') + '</div></div>' +
          '<div class="rec-badges"><span class="badge badge-muted">근로자</span><span class="badge ' + (e.status === '재직' ? 'badge-ok' : e.status === '휴직' ? 'badge-warn' : 'badge-muted') + '">' + esc(e.status) + '</span></div></div>' +
        '<div class="rec-meta">' +
          '<div class="m"><span>소속 사업장</span><b>' + esc(siteNames(sites, [e.siteCode])[0] || e.siteCode) + '</b></div>' +
          '<div class="m"><span>출퇴근 가능 사업장</span><b>' + esc(siteNames(sites, e.allowedSites).join(', ') || '-') + '</b></div>' +
          '<div class="m"><span>오늘 출퇴근</span><b>' + attHtml + '</b></div>' +
        '</div></div>';
    }).join('');

    host.innerHTML =
      '<div class="page-head"><div><h1>담당 현장 근로자</h1><div class="sub">배정된 담당 사업장 소속 근로자 목록 (조회 전용)</div></div></div>' +
      '<div class="alert alert-muted mb-12">' + icon('shield') + '<div>근로자 <b>목록 조회만</b> 가능합니다. 직원 추가·정보 수정·권한 변경·PIN 초기화·기기 초기화는 <b>본사 총괄관리자</b>만 할 수 있습니다.</div></div>' +
      '<div class="small muted mb-12">담당 사업장 ' + sites.length + '곳 · 근로자 ' + emps.length + '명</div>' +
      (emps.length ? '<div class="grid grid-2">' + cards + '</div>' : '<div class="card"><div class="empty">' + icon('users') + '<b>담당 사업장에 등록된 근로자가 없습니다</b>근로자를 등록하려면 본사 총괄관리자에게 요청하세요.</div></div>');
  }

  /* ============================================================
     설정 (현장 관리자)
  ============================================================ */
  function renderSettings(host) {
    var me = GA.state.user, s = GA.settings.get(), isDemo = s.mode === 'demo';
    var sites = GA.state.sites || [];
    var mySites = siteNames(sites, me.allowedSites || []);
    host.innerHTML =
      '<div class="page-head"><div><h1>설정</h1><div class="sub">내 계정·담당 사업장·서버 연결</div></div></div>' +
      '<div class="card"><div class="card-head"><h3>내 계정</h3><span class="badge badge-gold">현장 관리자</span></div><div class="card-body"><div class="rec-meta">' +
        '<div class="m"><span>성명</span><b>' + esc(me.name) + '</b></div><div class="m"><span>사번</span><b class="mono">' + esc(me.empNo) + '</b></div>' +
        '<div class="m"><span>직책</span><b>' + esc(me.position || '-') + '</b></div><div class="m"><span>이 기기</span><b class="mono small">' + esc(GA.device.getId()) + '</b></div>' +
        '<div class="m"><span>담당 사업장</span><b>' + esc(mySites.join(', ') || '-') + '</b></div>' +
      '</div></div></div>' +

      '<div class="card"><div class="card-head"><h3>서버 연결</h3><span class="badge ' + (isDemo ? 'badge-gold' : 'badge-ok') + '">' + (isDemo ? '즉시 체험(데모) 모드' : '실연동 모드') + '</span></div><div class="card-body">' +
        (isDemo
          ? '<div class="small" style="line-height:1.6">지금은 이 브라우저 안에서만 작동하는 <b>데모 모드</b>입니다. 가상 데이터로 체험할 수 있고, 입력한 내용은 이 브라우저에만 저장됩니다.</div>'
          : '<div class="small" style="line-height:1.6">Google Apps Script 웹앱과 연결된 <b>실연동 모드</b>입니다. 기록은 구글 스프레드시트에 저장됩니다.</div>') +
        '<div class="btn-row mt-12"><button type="button" class="btn btn-soft" id="stServer">' + icon('wifi') + ' 서버 연결 설정</button>' +
        '<button type="button" class="btn btn-soft" id="stPing">' + icon('refresh') + ' 서버 응답 확인</button></div>' +
        '<div class="alert hidden mt-8" id="stPingRes"></div>' +
      '</div></div>' +

      '<div class="card"><div class="card-head"><h3>현장 관리자 권한 범위</h3></div><div class="card-body">' +
        '<div class="review-list">' +
        ['<b>할 수 있는 일</b> — 담당 사업장의 대시보드, 4대 기록 조회·등록(장비·작업·TBM)·수정(사유 필수, 감사로그 기록)·승인·반려, 담당 사업장 범위 집계·다운로드(XLSX·CSV·인쇄), 담당 현장 근로자 목록 조회, 본인 출퇴근 등록.',
          '<b>할 수 없는 일(화면에 메뉴 없음 + 서버에서 거부)</b> — 배정되지 않은 다른 사업장의 조회·등록·수정·집계·다운로드, 기록 삭제, 사업장 관리(추가·수정·삭제), 직원 관리(추가·수정·권한 변경·PIN 초기화·기기 초기화), 감사로그 열람, 서버 설정.'].map(function (t) {
          return '<div style="display:flex;align-items:flex-start;gap:8px;padding:6px 0"><span style="color:var(--ok);flex:0 0 18px;line-height:0">' + icon('checkCircle', 'style="width:18px;height:18px"') + '</span><span class="small" style="line-height:1.55">' + t + '</span></div>';
        }).join('') +
        '</div></div></div>' +

      '<div class="card"><div class="card-head"><h3>계정·화면</h3></div><div class="card-body menu-list">' +
        '<button type="button" class="menu-item" id="stPin" style="width:100%;text-align:left"><span class="mi">' + icon('key') + '</span><span class="mt"><b>내 PIN 변경</b><span>본인 PIN을 새로 정합니다 (숫자 4~6자리)</span></span><span class="arrow">›</span></button>' +
        '<button type="button" class="menu-item" id="stTheme" style="width:100%;text-align:left"><span class="mi">' + icon('sun') + '</span><span class="mt"><b>화면 테마 전환</b><span>현재 ' + (document.documentElement.dataset.theme === 'dark' ? '다크' : '라이트') + ' 모드</span></span><span class="arrow">›</span></button>' +
        '<button type="button" class="menu-item" id="stLogout" style="width:100%;text-align:left"><span class="mi" style="background:var(--danger)">' + icon('logout') + '</span><span class="mt"><b>로그아웃</b><span>이 기기에서 로그아웃합니다</span></span><span class="arrow">›</span></button>' +
      '</div></div>' +
      '<div class="small muted mt-12" style="text-align:center">제너텍 통합 출퇴근·현장일지 v1.1 · 데이터 저장: ' + (isDemo ? '브라우저 로컬(가상 데이터)' : 'Google 스프레드시트 + 드라이브') + '</div>';

    document.getElementById('stServer').addEventListener('click', function () { GA.openServerSettings(); });
    document.getElementById('stPing').addEventListener('click', async function () {
      var btn = this, box = document.getElementById('stPingRes');
      box.className = 'alert mt-8 alert-info hidden';
      ui.setBusy(btn, true, '확인 중…');
      try {
        var res;
        if (isDemo) { res = await GA.api.call('ping', {}); box.className = 'alert mt-8 alert-ok'; box.innerHTML = icon('checkCircle') + '<div>데모 서버 정상 · 서버 시각 ' + esc(res.serverTime) + '</div>'; }
        else { var pr = await GA.live.ping(s.apiUrl); box.className = 'alert mt-8 alert-ok'; box.innerHTML = icon('checkCircle') + '<div>실연동 서버 응답 정상 · v' + esc((pr.info && pr.info.version) || '?') + (pr.via === 'jsonp' ? ' (GET 연결 확인)' : '') + '</div>'; }
      } catch (e) { box.className = 'alert mt-8 alert-danger'; box.innerHTML = icon('alert') + '<div>' + esc(e.message) + '</div>'; }
      ui.setBusy(btn, false);
    });
    document.getElementById('stPin').addEventListener('click', function () { AU.openChangePinModal(); });
    document.getElementById('stTheme').addEventListener('click', function () { GA.toggleTheme(); renderSettings(host); });
    document.getElementById('stLogout').addEventListener('click', function () { GA.logout(); });
  }

  /* ============================================================
     라우터
  ============================================================ */
  function render(viewName, params, host) {
    if (viewName === 'dashboard') return GA.admin.views.dashboard(host);
    if (viewName === 'records') return GA.admin.views.records(host, params);
    if (viewName === 'report') return GA.admin.views.report(host);
    if (viewName === 'team') return renderTeam(host);
    if (viewName === 'clock') return GA.worker.render('home', params, host);
    if (viewName === 'myrecords') return GA.worker.render('records', params, host);
    if (viewName === 'settings') return renderSettings(host);
    host.innerHTML = '<div class="card card-pad">알 수 없는 화면입니다.</div>';
  }

  GA.site = { render: render };
})(window);
