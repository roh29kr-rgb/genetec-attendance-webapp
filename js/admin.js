/* admin.js — 관리자 모드: 대시보드, 4대 기록 조회/등록/수정/승인/삭제 + 감사로그 연동 */
(function (root) {
  'use strict';
  var GA = root.GA, U = GA.util, esc = U.esc, ui = GA.ui, icon = GA.icon;

  function todayStr() { return GA.clock.synced() ? GA.clock.dateStr() : U.kstDate(new Date()); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function periodRange(period, from, to) {
    var today = todayStr();
    if (period === 'today') return { from: today, to: today };
    if (period === 'week') {
      var dow = U.kstDow(U.parseKst(today));
      var mon = U.kstAddDays(today, -((dow + 6) % 7));
      return { from: mon, to: U.kstAddDays(mon, 6) };
    }
    if (period === 'month') {
      var y = +today.slice(0, 4), m = +today.slice(5, 7);
      var first = today.slice(0, 8) + '01';
      var nextFirst = m === 12 ? (y + 1) + '-01-01' : y + '-' + pad2(m + 1) + '-01';
      return { from: first, to: U.kstAddDays(nextFirst, -1) };
    }
    if (period === 'all') return { from: '', to: '' };
    return { from: from || '', to: to || '' };
  }
  function periodLabel(period, from, to) {
    if (period === 'today') return '오늘';
    if (period === 'week') return '이번 주';
    if (period === 'month') return '이번 달';
    if (period === 'all') return '전체 기간';
    return (from || '시작') + ' ~ ' + (to || '끝');
  }
  function findSite(sites, code) { return (sites || []).find(function (s) { return s.code === code; }) || null; }
  function isSiteAdmin() { return GA.role.of() === 'SITE_ADMIN'; }
  function isAdminRole() { return GA.role.of() === 'ADMIN'; }
  function section() { return GA.role.section(GA.role.of()); }
  function loadingCard() { return '<div class="card card-pad"><div class="row"><span class="spinner dark"></span><span class="muted">불러오는 중…</span></div></div>'; }
  function errCard(msg) { return '<div class="card card-pad"><div class="alert alert-danger">' + icon('alert') + '<div><b>데이터를 불러오지 못했습니다.</b><br>' + esc(msg) + '</div></div></div>'; }

  var S = {
    dash: { siteCode: 'ALL' },
    rec: { type: 'attendance', siteCode: 'ALL', period: 'month', from: '', to: '', q: '', data: null }
  };
  var AU = GA.adminUtil = {
    S: S, todayStr: todayStr, periodRange: periodRange, periodLabel: periodLabel, findSite: findSite, loadingCard: loadingCard, errCard: errCard
  };

  var TYPE_LABEL = { attendance: '출퇴근기록', equipment: '장비투입', work: '금일작업', tbm: 'TBM일지' };

  async function loadRecords(criteria) {
    return await GA.api.call('getRecords', {
      siteCode: criteria.siteCode || 'ALL', from: criteria.from || '', to: criteria.to || '', q: criteria.q || ''
    });
  }
  AU.loadRecords = loadRecords;

  /* ============================================================
     대시보드
  ============================================================ */
  async function renderDashboard(host) {
    host.innerHTML = loadingCard();
    var today = todayStr();
    var data;
    try {
      data = await loadRecords({ siteCode: S.dash.siteCode, from: today, to: today, q: '' });
    } catch (e) { host.innerHTML = errCard(e.message); return; }
    GA.state.sites = data.sites || GA.state.sites;
    paintDashboard(host, data, today);
  }

  function paintDashboard(host, data, today) {
    var sites = data.sites || [];
    var emps = data.employees || [];
    var att = data.attendance || [], eqp = data.equipment || [], wrk = data.work || [], tbm = data.tbm || [];
    var siteFilter = S.dash.siteCode;
    function inSite(s) { return siteFilter === 'ALL' || s === siteFilter; }
    var a = att.filter(function (r) { return inSite(r.siteCode); });
    var e = eqp.filter(function (r) { return inSite(r.siteCode); });
    var w = wrk.filter(function (r) { return inSite(r.siteCode); });
    var t = tbm.filter(function (r) { return inSite(r.siteCode); });
    var targetWorkers = emps.filter(function (x) { return x.role === 'WORKER' && x.status === '재직'; }).length;
    var outside = a.filter(function (r) { return r.inPos !== '정상' || (r.outPos && r.outPos !== '정상'); }).length;
    var late = a.filter(function (r) { return r.late === '지각'; }).length;
    var eqpQty = e.reduce(function (s, r) { return s + (Number(r.qty) || 0); }, 0);
    var attSites = {}; a.forEach(function (r) { attSites[r.siteCode] = true; });
    var tbmSites = {}; t.forEach(function (r) { if (attSites[r.siteCode]) tbmSites[r.siteCode] = true; });
    var attSiteCount = Object.keys(attSites).length, tbmSiteCount = Object.keys(tbmSites).length;
    var tbmRate = attSiteCount ? Math.min(100, Math.round(tbmSiteCount / attSiteCount * 100)) : 0;
    var pending = a.filter(function (r) { return r.status === '승인대기'; }).length + e.filter(function (r) { return r.status === '승인대기'; }).length +
      w.filter(function (r) { return r.status === '승인대기'; }).length + t.filter(function (r) { return r.status === '승인대기'; }).length;

    var siteOpts = '<option value="ALL"' + (siteFilter === 'ALL' ? ' selected' : '') + '>전체 사업장 (' + sites.length + ')</option>' +
      sites.map(function (s) { return '<option value="' + esc(s.code) + '"' + (siteFilter === s.code ? ' selected' : '') + '>' + esc(s.name) + (s.active ? '' : ' (비활성)') + '</option>'; }).join('');

    /* 사업장별 오늘 현황 */
    var shownSites = sites.filter(function (s) { return siteFilter === 'ALL' ? true : s.code === siteFilter; });
    var siteRows = shownSites.map(function (s) {
      var sa = a.filter(function (r) { return r.siteCode === s.code; });
      var se = e.filter(function (r) { return r.siteCode === s.code; });
      var sw = w.filter(function (r) { return r.siteCode === s.code; });
      var st = t.filter(function (r) { return r.siteCode === s.code; });
      var sOut = sa.filter(function (r) { return r.inPos !== '정상'; }).length;
      return '<div class="site-status-row">' +
        '<div class="ssr-name"><b>' + esc(s.name) + ' <span class="site-code">' + esc(s.code) + '</span></b><span>' + esc(s.type) + (s.active ? '' : ' · 비활성') + ' · 반경 ' + s.radius + 'm ' + (s.outPolicy === '차단' ? '차단' : '경고') + '</span></div>' +
        '<div class="ssr-metrics">' +
          '<span class="badge ' + (sa.length ? 'badge-ok' : 'badge-muted') + '">출근 ' + sa.length + '</span>' +
          (sOut ? '<span class="badge badge-warn">반경외 ' + sOut + '</span>' : '') +
          '<span class="badge badge-info">작업 ' + sw.length + '</span>' +
          '<span class="badge badge-gold">장비 ' + se.reduce(function (x, r) { return x + (Number(r.qty) || 0); }, 0) + '대</span>' +
          '<span class="badge ' + (st.length ? 'badge-ok' : 'badge-danger') + '">TBM ' + (st.length ? '완료' : '미작성') + '</span>' +
        '</div></div>';
    }).join('');

    /* 최근 활동 */
    var acts = [];
    a.forEach(function (r) {
      acts.push({ t: r.inTime, text: '출근 · ' + r.name + ' · ' + r.siteName, badge: r.inPos === '정상' ? '' : '<span class="badge badge-warn">반경외</span>' });
      if (r.outTime) acts.push({ t: r.outTime, text: '퇴근 · ' + r.name + ' · ' + r.siteName, badge: '' });
    });
    e.forEach(function (r) { acts.push({ t: r.createdAt, text: '장비투입 · ' + r.name + ' ' + r.qty + '대 · ' + r.siteName, badge: ui.statusBadge(r.status) }); });
    w.forEach(function (r) { acts.push({ t: r.createdAt, text: '금일작업 · ' + r.trade + ' · ' + r.siteName, badge: ui.statusBadge(r.status) }); });
    t.forEach(function (r) { acts.push({ t: r.createdAt, text: 'TBM 일지 · ' + r.title + ' · ' + r.siteName, badge: ui.statusBadge(r.status) }); });
    acts.sort(function (x, y) { return (y.t || '') < (x.t || '') ? -1 : (y.t || '') > (x.t || '') ? 1 : 0; });
    var actHtml = acts.slice(0, 7).map(function (x) {
      return '<div class="site-status-row"><span class="mono small muted" style="flex:0 0 44px">' + esc(String(x.t || '').slice(11, 16)) + '</span><div class="ssr-name"><b style="font-weight:600">' + esc(x.text) + '</b></div><div class="ssr-metrics">' + x.badge + '</div></div>';
    }).join('') || '<div class="empty">' + icon('list') + '<b>오늘 기록이 아직 없습니다</b>현장에서 출퇴근을 등록하면 여기에 표시됩니다.</div>';

    host.innerHTML =
      '<div class="page-head"><div><h1>' + (isSiteAdmin() ? '현장 관리자 대시보드' : '관리자 대시보드') + '</h1><div class="sub">' + (isSiteAdmin() ? '담당 사업장 기준 · ' : '') + esc(U.fmtDateKR(today)) + ' · 서버 기준 · ' + esc(periodLabel('today')) + ' 현황</div></div>' +
        '<div class="page-actions"><button type="button" class="btn btn-soft btn-sm" id="dashRefresh">' + icon('refresh') + ' 새로고침</button></div></div>' +

      '<div class="filter-card mb-12"><div class="filter-grid"><div class="field fg-wide"><label for="dashSite">사업장 필터</label><select class="input" id="dashSite">' + siteOpts + '</select></div>' +
        '<div class="field fg-wide"><label>안내</label><div class="small muted" style="padding:4px 2px 8px">반경외·지각·TBM 작성률은 오늘 출근 기록이 있는 사업장을 기준으로 계산합니다.</div></div></div></div>' +

      '<div class="kpi-grid cols-6">' +
        '<div class="kpi ok"><div class="k-label">오늘 출근</div><div class="k-val">' + a.length + '<small>명</small></div><div class="k-sub">재직 근로자 ' + targetWorkers + '명 중</div></div>' +
        '<div class="kpi danger"><div class="k-label">반경외</div><div class="k-val">' + outside + '<small>명</small></div><div class="k-sub">경고·차단 포함</div></div>' +
        '<div class="kpi warn"><div class="k-label">지각</div><div class="k-val">' + late + '<small>명</small></div><div class="k-sub">사업장 출근 기준시각 초과</div></div>' +
        '<div class="kpi gold"><div class="k-label">장비 대수</div><div class="k-val">' + eqpQty + '<small>대</small></div><div class="k-sub">' + e.length + '건 등록</div></div>' +
        '<div class="kpi info"><div class="k-label">금일작업</div><div class="k-val">' + w.length + '<small>건</small></div><div class="k-sub">오늘 기록</div></div>' +
        '<div class="kpi ' + (tbmRate >= 90 ? 'ok' : tbmRate >= 50 ? 'warn' : 'danger') + '"><div class="k-label">TBM 작성률</div><div class="k-val">' + tbmRate + '<small>%</small></div><div class="k-sub">' + tbmSiteCount + ' / ' + attSiteCount + ' 사업장</div></div>' +
      '</div>' +

      (pending > 0 ? '<div class="alert alert-info mt-12">' + icon('info') + '<div><b>승인 대기 ' + pending + '건</b>이 있습니다. [4대 기록]에서 내용을 확인하고 승인·반려해 주세요.</div></div>' : '') +

      '<div class="section-title"><h2>빠른 등록</h2></div>' +
      '<div class="quick-grid">' +
        '<button type="button" class="quick-btn" data-quick="equipment"><span class="qi">' + icon('tool') + '</span><span>장비투입<small>장비명·대수·가동시간</small></span></button>' +
        '<button type="button" class="quick-btn" data-quick="work"><span class="qi">' + icon('clipboard') + '</span><span>금일작업<small>공종·위치·투입인원</small></span></button>' +
        '<button type="button" class="quick-btn" data-quick="tbm"><span class="qi">' + icon('shield') + '</span><span>TBM 일지<small>위험성 평가·서명</small></span></button>' +
        '<a class="quick-btn" href="#/' + section() + '/report"><span class="qi">' + icon('download') + '</span><span>집계·다운로드<small>CSV · XLSX · 인쇄</small></span></a>' +
      '</div>' +

      '<div class="section-title"><h2>사업장별 오늘 현황</h2><span class="small muted">' + shownSites.length + '개 사업장</span></div>' +
      '<div class="card"><div class="card-body" style="padding-top:6px">' + (siteRows || '<div class="empty">등록된 사업장이 없습니다. [사업장 관리]에서 먼저 등록해 주세요.</div>') + '</div></div>' +

      '<div class="section-title"><h2>최근 활동</h2></div>' +
      '<div class="card"><div class="card-body" style="padding-top:6px">' + actHtml + '</div></div>';

    document.getElementById('dashSite').addEventListener('change', function () { S.dash.siteCode = this.value; renderDashboard(host); });
    document.getElementById('dashRefresh').addEventListener('click', function () { renderDashboard(host); });
    host.querySelectorAll('[data-quick]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.quick === 'equipment') openEquipmentForm(null);
        else if (b.dataset.quick === 'work') openWorkForm(null);
        else if (b.dataset.quick === 'tbm') openTbmForm(null);
      });
    });
  }

  /* ============================================================
     4대 기록
  ============================================================ */
  async function renderRecords(host, params) {
    if (params && params.type && TYPE_LABEL[params.type]) S.rec.type = params.type;
    host.innerHTML = loadingCard();
    if (S.rec.period !== 'custom') {
      var rng = periodRange(S.rec.period);
      S.rec.from = rng.from; S.rec.to = rng.to;
    }
    var data;
    try {
      data = await loadRecords({ siteCode: S.rec.siteCode, from: S.rec.from, to: S.rec.to, q: S.rec.q });
    } catch (e) { host.innerHTML = errCard(e.message); return; }
    S.rec.data = data;
    GA.state.sites = data.sites || GA.state.sites;
    paintRecords(host);
  }

  function siteOptionsHtml(sites, selected) {
    return '<option value="ALL"' + (selected === 'ALL' ? ' selected' : '') + '>전체 사업장</option>' +
      sites.map(function (s) { return '<option value="' + esc(s.code) + '"' + (selected === s.code ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.code) + (s.active ? '' : ', 비활성') + ')</option>'; }).join('');
  }

  function paintRecords(host) {
    var data = S.rec.data, sites = data.sites || [], employees = data.employees || [];
    var type = S.rec.type;
    var counts = { attendance: data.attendance.length, equipment: data.equipment.length, work: data.work.length, tbm: data.tbm.length };
    var rangeText = S.rec.from || S.rec.to ? (S.rec.from || '처음') + ' ~ ' + (S.rec.to || '오늘') : '전체 기간';

    var chips = ['attendance', 'equipment', 'work', 'tbm'].map(function (t) {
      return '<button type="button" class="chip' + (type === t ? ' active' : '') + '" data-rectype="' + t + '">' + TYPE_LABEL[t] + ' <span class="cnt">' + counts[t] + '</span></button>';
    }).join('');

    var periodSel = '<option value="today">오늘</option><option value="week">이번 주</option><option value="month">이번 달</option><option value="all">전체 기간</option><option value="custom">직접 지정</option>';

    host.innerHTML =
      '<div class="page-head"><div><h1>4대 기록</h1><div class="sub">' + (isSiteAdmin() ? '담당 사업장 범위 — 출퇴근·장비투입·금일작업·TBM 일지 조회·등록·수정(사유 필수)·승인·반려' : '출퇴근 · 장비투입 · 금일작업 · TBM 일지 — 조회·승인·수정·삭제(감사로그 기록)') + '</div></div>' +
        (type !== 'attendance' ? '<div class="page-actions"><button type="button" class="btn btn-primary btn-sm" id="recAddBtn">' + icon('plus') + ' ' + TYPE_LABEL[type] + ' 등록</button></div>' : '') +
      '</div>' +

      '<div class="filter-card mb-12">' +
        '<div class="filter-grid">' +
          '<div class="field fg-wide"><label for="recSite">사업장</label><select class="input" id="recSite">' + siteOptionsHtml(sites, S.rec.siteCode) + '</select></div>' +
          '<div class="field"><label for="recPeriod">기간</label><select class="input" id="recPeriod">' + periodSel.replace('value="' + S.rec.period + '"', 'value="' + S.rec.period + '" selected') + '</select></div>' +
          '<div class="field"><button type="button" class="btn btn-primary btn-block" id="recSearchBtn">' + icon('search') + ' 조회</button></div>' +
          '<div class="fg-full' + (S.rec.period === 'custom' ? '' : ' hidden') + '" id="recDateRow"><div class="field-row"><div class="field"><label for="recFrom">시작일</label><input class="input" type="date" id="recFrom" value="' + esc(S.rec.from) + '"></div>' +
          '<div class="field"><label for="recTo">종료일</label><input class="input" type="date" id="recTo" value="' + esc(S.rec.to) + '"></div></div></div>' +
          '<div class="field fg-full"><label for="recQ">명단 검색 (성명·사번·업체·운전자·공종)</label><input class="input" type="search" id="recQ" placeholder="예: 홍길동 또는 W1001" value="' + esc(S.rec.q) + '"></div>' +
        '</div>' +
        '<div class="chip-row mt-12">' + chips + '</div>' +
        '<div class="small muted mt-8">' + icon('calendar', 'style="width:13px;height:13px;vertical-align:-2px"') + ' ' + esc(rangeText) + ' · ' + counts[type] + '건' + (S.rec.q ? ' · 검색어 "' + esc(S.rec.q) + '"' : '') + '</div>' +
      '</div>' +

      '<div id="recList" class="rec-list">' + listHtml(data, type) + '</div>' +
      '<div class="small muted mt-12">' + (isSiteAdmin() ? '수정·반려 시 사유가 필수이며, 이전값 → 변경값·사유·수정자·서버시각이 <b>감사로그</b>에 기록됩니다. 기록 삭제·사업장·직원 관리는 본사 총괄관리자만 할 수 있습니다.' : '수정·삭제 시 사유가 필수이며, 이전값 → 변경값·사유·수정자·서버시각이 <b>감사로그</b>에 영구 기록됩니다.') + '</div>';

    /* 필터 이벤트 */
    var hostEl = host;
    document.getElementById('recSite').addEventListener('change', function () { S.rec.siteCode = this.value; reload(); });
    document.getElementById('recPeriod').addEventListener('change', function () {
      S.rec.period = this.value;
      if (S.rec.period === 'custom') { document.getElementById('recDateRow').classList.remove('hidden'); return; }
      var r = periodRange(S.rec.period); S.rec.from = r.from; S.rec.to = r.to;
      reload();
    });
    function onDateChange() {
      S.rec.from = document.getElementById('recFrom').value;
      S.rec.to = document.getElementById('recTo').value;
      reload();
    }
    document.getElementById('recFrom').addEventListener('change', onDateChange);
    document.getElementById('recTo').addEventListener('change', onDateChange);
    document.getElementById('recQ').addEventListener('keydown', function (e) { if (e.key === 'Enter') { S.rec.q = this.value.trim(); reload(); } });
    document.getElementById('recSearchBtn').addEventListener('click', function () {
      if (S.rec.period === 'custom') { S.rec.from = document.getElementById('recFrom').value; S.rec.to = document.getElementById('recTo').value; }
      S.rec.q = document.getElementById('recQ').value.trim(); reload();
    });
    function reload() {
      var qEl = document.getElementById('recQ');
      if (qEl) S.rec.q = qEl.value.trim();
      if (S.rec.period === 'custom') {
        var fEl = document.getElementById('recFrom'), tEl = document.getElementById('recTo');
        if (fEl) S.rec.from = fEl.value;
        if (tEl) S.rec.to = tEl.value;
      }
      renderRecords(hostEl, null);
    }

    host.querySelectorAll('[data-rectype]').forEach(function (ch) {
      ch.addEventListener('click', function () { S.rec.type = ch.dataset.rectype; paintRecords(hostEl); });
    });
    var addBtn = document.getElementById('recAddBtn');
    if (addBtn) addBtn.addEventListener('click', function () {
      if (S.rec.type === 'equipment') openEquipmentForm(null);
      else if (S.rec.type === 'work') openWorkForm(null);
      else if (S.rec.type === 'tbm') openTbmForm(null);
    });

    var listEl = document.getElementById('recList');
    listEl.addEventListener('click', function (ev) {
      var photo = ev.target.closest('[data-photo-src]');
      if (photo) { ui.openModal({ title: '첨부 사진', narrow: true, body: '<img src="' + photo.getAttribute('data-photo-src') + '" alt="첨부 사진" style="width:100%;border-radius:12px">', footer: '<button type="button" class="btn btn-soft" data-modal-close>닫기</button>' }); return; }
      var btn = ev.target.closest('[data-act]');
      if (!btn) return;
      var act = btn.dataset.act, actType = btn.dataset.type, id = btn.dataset.id;
      var list = data[actType] || [];
      var rec = list.find(function (r) { return r.id === id; });
      if (!rec) return;
      if (act === 'edit') { if (actType === 'attendance') openAttendanceEdit(rec); else if (actType === 'equipment') openEquipmentForm(rec); else if (actType === 'work') openWorkForm(rec); else openTbmForm(rec); }
      else if (act === 'approve') doApproval(actType, rec, '승인');
      else if (act === 'reject') doApproval(actType, rec, '반려');
      else if (act === 'delete') doDelete(actType, rec);
    });
  }

  function listHtml(data, type) {
    var list = data[type] || [];
    if (!list.length) {
      return '<div class="card"><div class="empty">' + icon('clipboard') + '<b>' + TYPE_LABEL[type] + ' 기록이 없습니다</b>필터를 넓히거나 새 기록을 등록해 보세요.</div></div>';
    }
    if (type === 'attendance') return list.map(attCardAdmin).join('');
    if (type === 'equipment') return list.map(eqpCardAdmin).join('');
    if (type === 'work') return list.map(workCardAdmin).join('');
    return list.map(tbmCardAdmin).join('');
  }

  function actionBtns(type, r) {
    var h = '<div class="rec-actions">';
    if (r.status !== '승인') h += '<button type="button" class="btn btn-sm btn-primary" data-act="approve" data-type="' + type + '" data-id="' + esc(r.id) + '">' + icon('check') + ' 승인</button>';
    if (r.status !== '반려') h += '<button type="button" class="btn btn-sm btn-soft" data-act="reject" data-type="' + type + '" data-id="' + esc(r.id) + '">' + icon('x') + ' 반려</button>';
    h += '<button type="button" class="btn btn-sm btn-soft" data-act="edit" data-type="' + type + '" data-id="' + esc(r.id) + '">' + icon('edit') + ' 수정</button>';
    if (isAdminRole()) h += '<button type="button" class="btn btn-sm btn-danger" data-act="delete" data-type="' + type + '" data-id="' + esc(r.id) + '">' + icon('trash') + ' 삭제</button>';
    h += '</div>';
    return h;
  }
  function idLine(r) {
    return '<div class="small muted mt-8 mono">' + esc(r.id) + (r.editor ? ' · 수정 ' + esc(r.editor) + ' ' + esc(U.fmtDateTimeShort(r.editedAt)) : '') + (r.approver ? ' · 승인 ' + esc(r.approver) + ' ' + esc(U.fmtDateTimeShort(r.approvedAt)) : '') + '</div>';
  }

  function attCardAdmin(r) {
    var work = U.workMinutes(r.inTime, r.outTime);
    var photos = '';
    if (r.inPhoto) photos += r.inPhoto.indexOf('data:image') === 0
      ? '<img class="rec-photo" src="' + r.inPhoto + '" alt="출근 사진" data-photo-src="' + r.inPhoto + '">'
      : '<a class="btn btn-xs btn-soft" href="' + esc(r.inPhoto) + '" target="_blank" rel="noopener">' + icon('image') + ' 출근 사진 보기</a>';
    if (r.outPhoto) photos += r.outPhoto.indexOf('data:image') === 0
      ? '<img class="rec-photo" src="' + r.outPhoto + '" alt="퇴근 사진" data-photo-src="' + r.outPhoto + '">'
      : '<a class="btn btn-xs btn-soft" href="' + esc(r.outPhoto) + '" target="_blank" rel="noopener">' + icon('image') + ' 퇴근 사진 보기</a>';
    return '<div class="rec-card">' +
      '<div class="rec-top"><div class="rec-title">' + esc(r.name) + ' <small>' + esc(r.empNo) + ' · ' + esc(r.siteName) + ' (' + esc(r.siteCode) + ') · ' + esc(U.fmtDateKR(r.date)) + '</small></div>' +
        '<div class="rec-badges">' + ui.statusBadge(r.status) + ui.lateBadge(r.late) + (r.editor ? '<span class="badge badge-warn">수정됨</span>' : '') + '</div></div>' +
      '<div class="rec-meta">' +
        '<div class="m"><span>출근</span><b class="num">' + esc(U.fmtTimeHM(r.inTime)) + ' ' + ui.posBadge(r.inPos) + '</b></div>' +
        '<div class="m"><span>퇴근</span><b class="num">' + (r.outTime ? esc(U.fmtTimeHM(r.outTime)) + ' ' + ui.posBadge(r.outPos) : '<span class="badge badge-info">근무 중</span>') + '</b></div>' +
        '<div class="m"><span>거리 (허용 반경 대비)</span><b class="num">출근 ' + (r.inDist != null ? r.inDist + 'm' : '-') + ' · 퇴근 ' + (r.outDist != null ? r.outDist + 'm' : '-') + '</b></div>' +
        '<div class="m"><span>근무시간</span><b class="num">' + (work != null ? esc(U.fmtDur(work)) : '-') + '</b></div>' +
        '<div class="m"><span>기기 판정 (출근 / 퇴근)</span><b>' + (r.inDeviceStatus || '-') + ' ' + ui.deviceBadge(r.inDeviceStatus) + ' / ' + (r.outDeviceStatus || '-') + ' ' + ui.deviceBadge(r.outDeviceStatus) + '</b></div>' +
        '<div class="m"><span>기기ID (출근)</span><b class="mono small">' + esc(r.inDevice || '-') + '</b></div>' +
      '</div>' +
      ((r.inMemo || r.outMemo) ? '<div class="rec-text">' + (r.inMemo ? '출근 메모: ' + esc(r.inMemo) + '\n' : '') + (r.outMemo ? '퇴근 메모: ' + esc(r.outMemo) : '') + '</div>' : '') +
      (photos ? '<div class="row mt-8">' + photos + '</div>' : '') +
      actionBtns('attendance', r) + idLine(r) + '</div>';
  }

  function eqpCardAdmin(r) {
    return '<div class="rec-card">' +
      '<div class="rec-top"><div class="rec-title">' + esc(r.name) + (r.spec ? ' <span class="muted" style="font-weight:600;font-size:12.5px">· ' + esc(r.spec) + '</span>' : '') + '<small>' + esc(r.siteName) + ' (' + esc(r.siteCode) + ') · ' + esc(U.fmtDateKR(r.date)) + '</small></div>' +
        '<div class="rec-badges">' + ui.statusBadge(r.status) + (r.editor ? '<span class="badge badge-warn">수정됨</span>' : '') + '</div></div>' +
      '<div class="rec-meta">' +
        '<div class="m"><span>대수</span><b class="num">' + esc(r.qty) + '대</b></div>' +
        '<div class="m"><span>가동시간</span><b class="num">' + esc(r.hours) + '시간</b></div>' +
        '<div class="m"><span>업체</span><b>' + esc(r.vendor || '-') + '</b></div>' +
        '<div class="m"><span>운전자</span><b>' + esc(r.driver || '-') + '</b></div>' +
      '</div>' +
      (r.memo ? '<div class="rec-text">' + esc(r.memo) + '</div>' : '') +
      actionBtns('equipment', r) + idLine(r) + '</div>';
  }
  function workCardAdmin(r) {
    return '<div class="rec-card">' +
      '<div class="rec-top"><div class="rec-title">' + esc(r.trade) + '<small>' + esc(r.siteName) + ' (' + esc(r.siteCode) + ') · ' + esc(U.fmtDateKR(r.date)) + '</small></div>' +
        '<div class="rec-badges">' + ui.statusBadge(r.status) + (r.editor ? '<span class="badge badge-warn">수정됨</span>' : '') + '</div></div>' +
      '<div class="rec-meta">' +
        '<div class="m"><span>위치</span><b>' + esc(r.location || '-') + '</b></div>' +
        '<div class="m"><span>투입인원</span><b class="num">' + esc(r.workers) + '명</b></div>' +
      '</div>' +
      '<div class="rec-text"><b>작업내용</b>\n' + esc(r.content) + (r.nextPlan ? '\n\n<b>명일예정</b>\n' + esc(r.nextPlan) : '') + (r.notes ? '\n\n<b>특이사항</b>\n' + esc(r.notes) : '') + '</div>' +
      actionBtns('work', r) + idLine(r) + '</div>';
  }
  function tbmCardAdmin(r) {
    return '<div class="rec-card">' +
      '<div class="rec-top"><div class="rec-title">TBM · ' + esc(r.title) + '<small>' + esc(r.siteName) + ' (' + esc(r.siteCode) + ') · ' + esc(U.fmtDateKR(r.date)) + '</small></div>' +
        '<div class="rec-badges">' + ui.statusBadge(r.status) + '<span class="badge badge-ok">서명·확인 ' + esc(r.signConfirm || '확인') + '</span>' + (r.editor ? '<span class="badge badge-warn">수정됨</span>' : '') + '</div></div>' +
      '<div class="rec-meta">' +
        '<div class="m"><span>참석 인원</span><b class="num">' + esc(r.attendees) + '명</b></div>' +
        '<div class="m"><span>보호구 점검</span><b>' + esc(r.ppe || '-') + '</b></div>' +
      '</div>' +
      '<div class="rec-text"><b>위험성 평가</b>\n' + esc(r.risk) + '\n\n<b>안전대책</b>\n' + esc(r.measures) + (r.attendeeNames ? '\n\n<b>참석자</b>\n' + esc(r.attendeeNames) : '') + '</div>' +
      (r.signImage ? '<div class="mt-8"><img class="sig-saved" src="' + r.signImage + '" alt="작성자 서명"></div>' : '') +
      actionBtns('tbm', r) + idLine(r) + '</div>';
  }

  /* ---------- 승인 / 반려 / 삭제 ---------- */
  async function doApproval(type, rec, status) {
    var isReject = status === '반려';
    var r = await ui.confirm({
      title: isReject ? '기록 반려' : '기록 승인',
      message: TYPE_LABEL[type] + ' 기록(' + rec.id + ')을(를) ' + status + ' 처리합니다.\n' + (rec.name ? rec.name + ' · ' + U.fmtDateKR(rec.date) : rec.siteName + ' · ' + U.fmtDateKR(rec.date)),
      confirmText: status, danger: isReject, requireReason: isReject, reasonLabel: '반려 사유',
      reasonPlaceholder: '예: 위치 확인 불가, 내용 불일치'
    });
    if (!r.ok) return;
    try {
      await GA.api.call('setApproval', { type: type, id: rec.id, status: status, reason: r.reason });
      ui.toast(status + ' 처리했습니다. 감사로그에 기록되었습니다.', 'ok');
      GA.rerender();
    } catch (e) { ui.toast(e.message, 'error', 4500); }
  }

  async function doDelete(type, rec) {
    var r = await ui.confirm({
      title: '기록 삭제', danger: true, confirmText: '삭제',
      message: TYPE_LABEL[type] + ' 기록(' + rec.id + ')을(를) 삭제합니다.\n삭제한 기록은 목록에서 사라지지만 원본 내용은 감사로그에 보존됩니다.',
      reasonLabel: '삭제 사유', reasonPlaceholder: '예: 이중 등록, 잘못된 사업장 선택'
    });
    if (!r.ok) return;
    try {
      await GA.api.call('deleteRecord', { type: type, id: rec.id, reason: r.reason });
      ui.toast('삭제했습니다. 감사로그에 보존되었습니다.', 'ok');
      GA.rerender();
    } catch (e) { ui.toast(e.message, 'error', 4500); }
  }

  /* ============================================================
     공용 폼 조각
  ============================================================ */
  function defaultSiteCode() {
    var sites = (S.rec.data && S.rec.data.sites) || GA.state.sites || [];
    if (S.rec.siteCode !== 'ALL') return S.rec.siteCode;
    var act = sites.find(function (s) { return s.active; });
    return act ? act.code : (sites[0] ? sites[0].code : '');
  }
  function siteSelectHtml(id, sites, selected) {
    return '<select class="input" id="' + id + '">' + sites.map(function (s) {
      return '<option value="' + esc(s.code) + '"' + (s.code === selected ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.code) + ')' + (s.active ? '' : ' — 비활성') + '</option>';
    }).join('') + '</select>';
  }
  function modalError(modal, msg) {
    var el = modal.querySelector('.modal-err');
    if (!el) return;
    el.classList.remove('hidden');
    el.querySelector('div').textContent = msg;
    try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
  }
  function errBoxHtml() { return '<div class="alert alert-danger mt-12 hidden modal-err" role="alert">' + icon('alert') + '<div></div></div>'; }
  function reasonFieldHtml(id) {
    return '<div class="field mt-12"><label for="' + id + '">수정 사유<span class="req">*</span></label><input class="input" id="' + id + '" maxlength="200" placeholder="예: 대수 입력 오류 정정 (감사로그에 기록됩니다)"></div>';
  }

  /* ---------- 장비투입 폼 ---------- */
  function openEquipmentForm(rec) {
    var sites = (S.rec.data && S.rec.data.sites) || GA.state.sites || [];
    var isEdit = !!rec;
    var d = rec || { date: todayStr(), siteCode: defaultSiteCode(), name: '', spec: '', qty: 1, vendor: '', driver: '', hours: 8, memo: '' };
    var body =
      '<div class="field-row"><div class="field"><label for="efDate">일자<span class="req">*</span></label><input class="input" type="date" id="efDate" value="' + esc(d.date) + '"></div>' +
      '<div class="field"><label for="efSite">사업장<span class="req">*</span></label>' + siteSelectHtml('efSite', sites, d.siteCode) + '</div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="efName">장비명<span class="req">*</span></label><input class="input" id="efName" maxlength="50" placeholder="예: 타워크레인" value="' + esc(d.name) + '"></div>' +
      '<div class="field"><label for="efSpec">규격</label><input class="input" id="efSpec" maxlength="50" placeholder="예: T형 8t" value="' + esc(d.spec) + '"></div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="efQty">대수<span class="req">*</span></label><input class="input" type="number" inputmode="numeric" min="1" max="999" id="efQty" value="' + esc(d.qty) + '"></div>' +
      '<div class="field"><label for="efHours">가동시간 (시간)<span class="req">*</span></label><input class="input" type="number" inputmode="decimal" min="0" max="24" step="0.5" id="efHours" value="' + esc(d.hours) + '"></div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="efVendor">업체</label><input class="input" id="efVendor" maxlength="50" placeholder="예: 한성중기" value="' + esc(d.vendor) + '"></div>' +
      '<div class="field"><label for="efDriver">운전자</label><input class="input" id="efDriver" maxlength="30" placeholder="예: 김기사" value="' + esc(d.driver) + '"></div></div>' +
      '<div class="field mt-12"><label for="efMemo">비고</label><textarea class="input" id="efMemo" maxlength="300" rows="2" placeholder="예: 오전 반입, 오후 철수">' + esc(d.memo) + '</textarea></div>' +
      (isEdit ? reasonFieldHtml('efReason') : '') + errBoxHtml();

    ui.openModal({
      title: isEdit ? '장비투입 수정' : '장비투입 등록', sub: isEdit ? '수정 사유는 감사로그에 기록됩니다' : '오늘 투입된 장비를 기록합니다', wide: true, body: body,
      footer: '<button type="button" class="btn btn-soft" data-modal-close>취소</button><button type="button" class="btn btn-primary" id="efSave">' + (isEdit ? '수정 저장' : '등록') + '</button>',
      onMount: function (modal) {
        modal.querySelector('#efSave').addEventListener('click', async function () {
          var btn = this;
          var record = {
            date: modal.querySelector('#efDate').value, siteCode: modal.querySelector('#efSite').value,
            name: modal.querySelector('#efName').value, spec: modal.querySelector('#efSpec').value,
            qty: Number(modal.querySelector('#efQty').value), hours: Number(modal.querySelector('#efHours').value),
            vendor: modal.querySelector('#efVendor').value, driver: modal.querySelector('#efDriver').value, memo: modal.querySelector('#efMemo').value
          };
          if (isEdit) record.id = rec.id;
          var reason = isEdit ? modal.querySelector('#efReason').value.trim() : '';
          if (isEdit && !reason) { modalError(modal, '수정 사유를 입력해 주세요.'); return; }
          ui.setBusy(btn, true, '저장 중…');
          try {
            await GA.api.call('saveEquipment', { record: record, reason: reason });
            ui.closeModal(); ui.toast(isEdit ? '장비투입 기록을 수정했습니다.' : '장비투입을 등록했습니다.', 'ok');
            GA.rerender();
          } catch (e) { ui.setBusy(btn, false); modalError(modal, e.message); }
        });
      }
    });
  }

  /* ---------- 금일작업 폼 ---------- */
  function openWorkForm(rec) {
    var sites = (S.rec.data && S.rec.data.sites) || GA.state.sites || [];
    var isEdit = !!rec;
    var d = rec || { date: todayStr(), siteCode: defaultSiteCode(), trade: '', location: '', content: '', workers: 4, nextPlan: '', notes: '' };
    var body =
      '<div class="field-row"><div class="field"><label for="wfDate">일자<span class="req">*</span></label><input class="input" type="date" id="wfDate" value="' + esc(d.date) + '"></div>' +
      '<div class="field"><label for="wfSite">사업장<span class="req">*</span></label>' + siteSelectHtml('wfSite', sites, d.siteCode) + '</div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="wfTrade">공종<span class="req">*</span></label><input class="input" id="wfTrade" maxlength="50" placeholder="예: 알루미늄 커튼월 설치" value="' + esc(d.trade) + '"></div>' +
      '<div class="field"><label for="wfLoc">위치</label><input class="input" id="wfLoc" maxlength="80" placeholder="예: 동측 외벽 5층" value="' + esc(d.location) + '"></div></div>' +
      '<div class="field mt-12"><label for="wfContent">작업내용<span class="req">*</span></label><textarea class="input" id="wfContent" maxlength="1000" rows="3" placeholder="오늘 수행한 작업을 적어 주세요">' + esc(d.content) + '</textarea></div>' +
      '<div class="field mt-12"><label for="wfWorkers">투입인원 (명)<span class="req">*</span></label><input class="input" type="number" inputmode="numeric" min="0" max="9999" id="wfWorkers" value="' + esc(d.workers) + '"></div>' +
      '<div class="field mt-12"><label for="wfNext">명일예정</label><textarea class="input" id="wfNext" maxlength="500" rows="2" placeholder="내일 예정된 작업">' + esc(d.nextPlan) + '</textarea></div>' +
      '<div class="field mt-12"><label for="wfNotes">특이사항</label><textarea class="input" id="wfNotes" maxlength="500" rows="2" placeholder="날씨, 자재, 안전 관련 특이사항">' + esc(d.notes) + '</textarea></div>' +
      (isEdit ? reasonFieldHtml('wfReason') : '') + errBoxHtml();

    ui.openModal({
      title: isEdit ? '금일작업 수정' : '금일작업 등록', sub: isEdit ? '수정 사유는 감사로그에 기록됩니다' : '오늘 사업장에서 한 작업을 기록합니다', wide: true, body: body,
      footer: '<button type="button" class="btn btn-soft" data-modal-close>취소</button><button type="button" class="btn btn-primary" id="wfSave">' + (isEdit ? '수정 저장' : '등록') + '</button>',
      onMount: function (modal) {
        modal.querySelector('#wfSave').addEventListener('click', async function () {
          var btn = this;
          var record = {
            date: modal.querySelector('#wfDate').value, siteCode: modal.querySelector('#wfSite').value,
            trade: modal.querySelector('#wfTrade').value, location: modal.querySelector('#wfLoc').value,
            content: modal.querySelector('#wfContent').value, workers: Number(modal.querySelector('#wfWorkers').value),
            nextPlan: modal.querySelector('#wfNext').value, notes: modal.querySelector('#wfNotes').value
          };
          if (isEdit) record.id = rec.id;
          var reason = isEdit ? modal.querySelector('#wfReason').value.trim() : '';
          if (isEdit && !reason) { modalError(modal, '수정 사유를 입력해 주세요.'); return; }
          ui.setBusy(btn, true, '저장 중…');
          try {
            await GA.api.call('saveWork', { record: record, reason: reason });
            ui.closeModal(); ui.toast(isEdit ? '금일작업을 수정했습니다.' : '금일작업을 등록했습니다.', 'ok');
            GA.rerender();
          } catch (e) { ui.setBusy(btn, false); modalError(modal, e.message); }
        });
      }
    });
  }

  /* ---------- TBM 일지 폼 ---------- */
  var PPE_LIST = ['안전모', '안전화', '안전대', '안전장갑', '보안경', '방진마스크', '절연장갑', '방한용품'];
  function openTbmForm(rec) {
    var sites = (S.rec.data && S.rec.data.sites) || GA.state.sites || [];
    var isEdit = !!rec;
    var d = rec || { date: todayStr(), siteCode: defaultSiteCode(), title: '', risk: '', measures: '', ppe: '', attendees: 4, attendeeNames: '', signImage: '' };
    var curPpe = String(d.ppe || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var extraPpe = curPpe.filter(function (x) { return PPE_LIST.indexOf(x) < 0; });
    var ppeChips = PPE_LIST.map(function (p) {
      var on = curPpe.indexOf(p) >= 0;
      return '<label class="check-chip' + (on ? ' checked' : '') + '"><input type="checkbox" data-ppe value="' + esc(p) + '"' + (on ? ' checked' : '') + '>' + esc(p) + '</label>';
    }).join('') + extraPpe.map(function (p) {
      return '<label class="check-chip checked"><input type="checkbox" data-ppe value="' + esc(p) + '" checked>' + esc(p) + '</label>';
    }).join('');

    var body =
      '<div class="alert alert-muted">' + icon('info') + '<div><b>TBM(작업 전 안전점검 회의)</b> — 작업 전 위험요인을 확인하고 안전대책·보호구·참석자를 기록합니다. 서명/확인은 필수입니다.</div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="tfDate">일자<span class="req">*</span></label><input class="input" type="date" id="tfDate" value="' + esc(d.date) + '"></div>' +
      '<div class="field"><label for="tfSite">사업장<span class="req">*</span></label>' + siteSelectHtml('tfSite', sites, d.siteCode) + '</div></div>' +
      '<div class="field mt-12"><label for="tfTitle">작업명<span class="req">*</span></label><input class="input" id="tfTitle" maxlength="80" placeholder="예: 외벽 커튼월 양중 작업" value="' + esc(d.title) + '"></div>' +
      '<div class="field mt-12"><label for="tfRisk">① 작업 전 위험성 평가 (위험요인·예상 위험)<span class="req">*</span></label><textarea class="input" id="tfRisk" maxlength="1000" rows="3" placeholder="예: 중량물 양중 중 낙하·협착 위험, 강풍 시 판넬 흔들림">' + esc(d.risk) + '</textarea></div>' +
      '<div class="field mt-12"><label for="tfMeasures">② 안전대책<span class="req">*</span></label><textarea class="input" id="tfMeasures" maxlength="1000" rows="3" placeholder="예: 작업 전 양중 로프·훅 점검, 하부 통제선 설치 및 신호수 배치">' + esc(d.measures) + '</textarea></div>' +
      '<div class="field mt-12"><span class="field-label">③ 보호구 점검</span><div class="check-list" id="tfPpe">' + ppeChips + '</div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="tfAtt">④ 참석 인원 (명)<span class="req">*</span></label><input class="input" type="number" inputmode="numeric" min="1" max="9999" id="tfAtt" value="' + esc(d.attendees) + '"></div>' +
      '<div class="field"><label for="tfNames">참석자 명단</label><input class="input" id="tfNames" maxlength="500" placeholder="예: 홍길동, 김영수, 이민수" value="' + esc(d.attendeeNames) + '"></div></div>' +
      '<div class="field mt-12"><span class="field-label">⑤ 서명 / 확인<span class="req">*</span></span>' +
        (d.signImage ? '<div class="mb-8"><div class="hint">저장된 서명</div><img class="sig-saved" src="' + d.signImage + '" alt="저장된 서명"></div><div class="hint mb-8">아래에 다시 서명하면 새 서명으로 바뀝니다.</div>' : '<div class="hint mb-8">아래 칸에 손가락(또는 마우스)으로 작성자 서명을 해 주세요.</div>') +
        '<div class="sig-wrap"><canvas id="tfSig" aria-label="서명 패드"></canvas><div class="sig-placeholder" id="tfSigPh">여기에 서명</div><button type="button" class="btn btn-xs btn-soft sig-clear" id="tfSigClear">지우기</button></div>' +
        '<label class="check-chip mt-12 checked" id="tfConfirmChip" style="width:100%"><input type="checkbox" id="tfConfirm" checked> 참석자 전원에게 위험요인·안전대책을 설명하고 서명·확인을 받았습니다</label>' +
      '</div>' +
      (isEdit ? reasonFieldHtml('tfReason') : '') + errBoxHtml();

    ui.openModal({
      title: isEdit ? 'TBM 일지 수정' : 'TBM 일지 작성', sub: isEdit ? '수정 사유는 감사로그에 기록됩니다' : '작업 전 위험성 평가·안전대책·보호구·서명을 기록합니다', wide: true, body: body,
      footer: '<button type="button" class="btn btn-soft" data-modal-close>취소</button><button type="button" class="btn btn-primary" id="tfSave">' + (isEdit ? '수정 저장' : 'TBM 일지 저장') + '</button>',
      onMount: function (modal) {
        var canvas = modal.querySelector('#tfSig');
        var pad = ui.signaturePad(canvas);
        var ph = modal.querySelector('#tfSigPh');
        canvas.addEventListener('pointerdown', function () { ph.style.display = 'none'; });
        modal.querySelector('#tfSigClear').addEventListener('click', function () { pad.clear(); ph.style.display = 'flex'; });
        modal.querySelector('#tfConfirm').addEventListener('change', function () {
          modal.querySelector('#tfConfirmChip').classList.toggle('checked', this.checked);
        });
        modal.querySelector('#tfPpe').addEventListener('change', function (e) {
          var c = e.target.closest('.check-chip');
          if (c) c.classList.toggle('checked', e.target.checked);
        });
        modal.querySelector('#tfSave').addEventListener('click', async function () {
          var btn = this;
          var ppe = Array.prototype.map.call(modal.querySelectorAll('[data-ppe]:checked'), function (c) { return c.value; });
          var newSig = pad.isEmpty() ? '' : pad.dataURL();
          var record = {
            date: modal.querySelector('#tfDate').value, siteCode: modal.querySelector('#tfSite').value,
            title: modal.querySelector('#tfTitle').value, risk: modal.querySelector('#tfRisk').value,
            measures: modal.querySelector('#tfMeasures').value, ppe: ppe,
            attendees: Number(modal.querySelector('#tfAtt').value), attendeeNames: modal.querySelector('#tfNames').value,
            signConfirm: modal.querySelector('#tfConfirm').checked, signImage: newSig || (isEdit ? (rec.signImage || '') : '')
          };
          if (isEdit) record.id = rec.id;
          var reason = isEdit ? modal.querySelector('#tfReason').value.trim() : '';
          if (isEdit && !reason) { modalError(modal, '수정 사유를 입력해 주세요.'); return; }
          if (!record.signConfirm) { modalError(modal, '참석자 서명·확인을 체크해 주세요.'); return; }
          ui.setBusy(btn, true, '저장 중…');
          try {
            await GA.api.call('saveTbm', { record: record, reason: reason });
            ui.closeModal(); ui.toast(isEdit ? 'TBM 일지를 수정했습니다.' : 'TBM 일지를 저장했습니다.', 'ok');
            GA.rerender();
          } catch (e) { ui.setBusy(btn, false); modalError(modal, e.message); }
        });
      }
    });
  }

  /* ---------- 출퇴근 기록 수정 ---------- */
  /* 초 단위까지 유지 — 같은 분에 출근·퇴근한 기록을 고칠 때 퇴근이 출근보다 빠르다고 거부되는 일을 막는다 */
  function toLocalInput(dt) { return dt ? String(dt).slice(0, 19).replace(' ', 'T') : ''; }
  function openAttendanceEdit(rec) {
    var body =
      '<div class="alert alert-muted">' + icon('info') + '<div><b>' + esc(rec.name) + ' (' + esc(rec.empNo) + ') · ' + esc(rec.siteName) + ' · ' + esc(U.fmtDateKR(rec.date)) + '</b><br>시각을 고치면 지각 여부는 서버에서 다시 계산됩니다. GPS·기기 판정값은 바뀌지 않으며 수정 이력이 감사로그에 남습니다.</div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="afIn">출근 시각<span class="req">*</span></label><input class="input" type="datetime-local" step="1" id="afIn" value="' + esc(toLocalInput(rec.inTime)) + '"></div>' +
      '<div class="field"><label for="afOut">퇴근 시각 <span class="muted small" style="font-weight:500">(비우면 근무 중)</span></label><input class="input" type="datetime-local" step="1" id="afOut" value="' + esc(toLocalInput(rec.outTime)) + '"></div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="afInMemo">출근 메모</label><input class="input" id="afInMemo" maxlength="200" value="' + esc(rec.inMemo || '') + '"></div>' +
      '<div class="field"><label for="afOutMemo">퇴근 메모</label><input class="input" id="afOutMemo" maxlength="200" value="' + esc(rec.outMemo || '') + '"></div></div>' +
      reasonFieldHtml('afReason') + errBoxHtml();

    ui.openModal({
      title: '출퇴근 기록 수정', sub: '수정 — 사유 필수 (감사로그 기록)', wide: true, body: body,
      footer: '<button type="button" class="btn btn-soft" data-modal-close>취소</button><button type="button" class="btn btn-primary" id="afSave">수정 저장</button>',
      onMount: function (modal) {
        modal.querySelector('#afSave').addEventListener('click', async function () {
          var btn = this;
          var reason = modal.querySelector('#afReason').value.trim();
          if (!reason) { modalError(modal, '수정 사유를 입력해 주세요.'); return; }
          var inV = modal.querySelector('#afIn').value, outV = modal.querySelector('#afOut').value;
          var changes = {
            inTime: inV ? inV.replace('T', ' ') : '',
            outTime: outV ? outV.replace('T', ' ') : '',
            inMemo: modal.querySelector('#afInMemo').value,
            outMemo: modal.querySelector('#afOutMemo').value
          };
          ui.setBusy(btn, true, '저장 중…');
          try {
            await GA.api.call('updateAttendance', { id: rec.id, changes: changes, reason: reason });
            ui.closeModal(); ui.toast('출퇴근 기록을 수정했습니다. 감사로그에 기록되었습니다.', 'ok');
            GA.rerender();
          } catch (e) { ui.setBusy(btn, false); modalError(modal, e.message); }
        });
      }
    });
  }

  /* ---------- 관리자 라우터 ---------- */
  var views = {};
  views.dashboard = function (host) { return renderDashboard(host); };
  views.records = function (host, params) { return renderRecords(host, params); };

  GA.admin = {
    views: views,
    render: function (viewName, params, host) {
      var fn = views[viewName];
      if (!fn) { host.innerHTML = '<div class="card card-pad">알 수 없는 화면입니다.</div>'; return; }
      return fn(host, params);
    },
    openEquipmentForm: openEquipmentForm,
    openWorkForm: openWorkForm,
    openTbmForm: openTbmForm,
    openAttendanceEdit: openAttendanceEdit
  };
  GA.adminUtil.TYPE_LABEL = TYPE_LABEL;
  GA.adminUtil.siteOptionsHtml = siteOptionsHtml;
  GA.adminUtil.errBoxHtml = errBoxHtml;
  GA.adminUtil.modalError = modalError;
})(window);
