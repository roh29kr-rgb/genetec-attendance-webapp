/* admin-manage.js — 관리자 모드: 사업장(최대 50)·직원/기기·감사로그·집계/다운로드·설정 */
(function (root) {
  'use strict';
  var GA = root.GA, U = GA.util, esc = U.esc, ui = GA.ui, icon = GA.icon;
  var AU = GA.adminUtil, S = AU.S;

  S.sites = null; S.siteLimit = 50; S.emps = null;
  S.audit = { from: '', to: '', q: '', actionType: '' };
  S.report = { siteCode: 'ALL', empNo: 'ALL', period: 'month', from: '', to: '', data: null, result: null, criteria: null };

  var SITE_TYPES = ['본사', '공장', '지사', '현장'];
  function siteName(sites, code) { var s = AU.findSite(sites, code); return s ? s.name : code; }
  function plainDate(s) { return s ? String(s).slice(0, 10) : ''; }

  function tempPinModal(title, pin, who) {
    ui.openModal({
      title: title, narrow: true,
      body: '<div style="text-align:center;padding:6px 0 2px">' +
        '<div class="small muted">' + esc(who || '') + ' 임시 PIN</div>' +
        '<div class="mono" id="tempPinVal" style="font-size:40px;font-weight:800;letter-spacing:.18em;color:var(--navy);margin:10px 0 4px">' + esc(pin) + '</div>' +
        '<div class="alert alert-warn" style="text-align:left;margin-top:10px">' + icon('alert') + '<div>이 PIN은 <b>지금 한 번만</b> 표시됩니다. 표시 값은 감사로그에 남지 않습니다. 본인에게 안전하게 전달하고, 로그인 후 <b>[내 정보 → PIN 변경]</b>으로 바꾸도록 안내해 주세요.</div></div></div>',
      footer: '<button type="button" class="btn btn-primary" data-modal-close>확인 (닫기)</button>'
    });
  }

  /* ============================================================
     사업장 관리
  ============================================================ */
  async function renderSites(host) {
    host.innerHTML = AU.loadingCard();
    try {
      var res = await GA.api.call('listSites', {});
      S.sites = res.sites || []; S.siteLimit = res.limit || 50;
    } catch (e) { host.innerHTML = AU.errCard(e.message); return; }
    GA.state.sites = S.sites.concat();
    paintSites(host);
  }
  function paintSites(host) {
    var sites = S.sites || [], limit = S.siteLimit || 50, n = sites.length;
    var pct = Math.min(100, Math.round(n / limit * 100));
    var full = n >= limit;
    var cards = sites.map(function (s) {
      return '<div class="site-card' + (s.active ? '' : ' off') + '">' +
        '<div class="site-top"><div><div class="site-code">' + esc(s.code) + '</div><div class="site-name">' + esc(s.name) + '</div></div>' +
          '<div class="rec-badges"><span class="badge badge-navy">' + esc(s.type) + '</span><span class="badge ' + (s.active ? 'badge-ok' : 'badge-muted') + '">' + (s.active ? '활성' : '비활성') + '</span></div></div>' +
        '<div class="site-addr">' + esc(s.address || '주소 미입력') + '</div>' +
        '<div class="site-stats">' +
          '<span class="badge badge-info">허용 반경 ' + esc(s.radius) + 'm</span>' +
          '<span class="badge ' + (s.outPolicy === '차단' ? 'badge-danger' : 'badge-warn') + '">반경외 ' + esc(s.outPolicy) + '</span>' +
          '<span class="badge badge-muted">출근 기준 ' + esc(s.startTime || '08:00') + '</span>' +
        '</div>' +
        '<div class="site-addr mono" style="margin-top:6px">위도 ' + esc(s.lat) + ' · 경도 ' + esc(s.lng) + '</div>' +
        (s.memo ? '<div class="site-addr">' + esc(s.memo) + '</div>' : '') +
        '<div class="rec-actions">' +
          '<button type="button" class="btn btn-sm btn-soft" data-site-act="edit" data-code="' + esc(s.code) + '">' + icon('edit') + ' 수정</button>' +
          '<button type="button" class="btn btn-sm btn-soft" data-site-act="toggle" data-code="' + esc(s.code) + '">' + (s.active ? '비활성으로' : '활성으로') + '</button>' +
          '<button type="button" class="btn btn-sm btn-danger" data-site-act="delete" data-code="' + esc(s.code) + '">' + icon('trash') + ' 삭제</button>' +
        '</div></div>';
    }).join('');

    host.innerHTML =
      '<div class="page-head"><div><h1>사업장 관리</h1><div class="sub">본사·공장·지사·현장 — 최대 50개 사업장의 좌표·허용 반경·정책 관리</div></div>' +
        '<div class="page-actions"><button type="button" class="btn btn-primary btn-sm" id="siteAddBtn"' + (full ? ' disabled' : '') + '>' + icon('plus') + ' 사업장 추가</button></div></div>' +

      '<div class="card card-pad mb-12"><div class="cap-row"><b>' + n + ' / ' + limit + '개</b><div class="progress"><div class="progress-bar" style="width:' + pct + '%"></div></div>' +
        '<span class="badge ' + (full ? 'badge-danger' : 'badge-ok') + '">' + (full ? '가득 참' : (limit - n) + '개 여유') + '</span></div>' +
        (full ? '<div class="alert alert-warn mt-8">' + icon('alert') + '<div>사업장이 <b>최대 ' + limit + '개</b>로 가득 찼습니다. 새 사업장을 등록하려면 사용하지 않는 사업장을 삭제하거나 비활성으로 두세요.</div></div>' : '') +
      '</div>' +

      (sites.length ? '<div class="grid grid-2">' + cards + '</div>' : '<div class="card"><div class="empty">' + icon('building') + '<b>등록된 사업장이 없습니다</b>[사업장 추가]로 본사·공장·현장을 먼저 등록해 주세요.</div></div>') +
      '<div class="small muted mt-12">반경외 <b>경고</b>: 반경 밖에서도 기록은 되지만 [반경외] 표시 → 관리자 확인. 반경외 <b>차단</b>: 반경 밖에서는 출퇴근 자체가 거부됩니다.</div>';

    var addBtn = document.getElementById('siteAddBtn');
    if (addBtn) addBtn.addEventListener('click', function () { openSiteForm(null); });
    host.onclick = async function (ev) {
      var b = ev.target.closest('[data-site-act]');
      if (!b) return;
      var code = b.dataset.code;
      var site = (S.sites || []).find(function (x) { return x.code === code; });
      if (!site) return;
      if (b.dataset.siteAct === 'edit') openSiteForm(site);
      else if (b.dataset.siteAct === 'toggle') {
        var upd = JSON.parse(JSON.stringify(site)); upd.active = !site.active;
        try {
          var r = await GA.api.call('saveSite', { site: upd, isEdit: true, reason: upd.active ? '사업장 활성화' : '사업장 비활성화' });
          S.sites = r.sites; ui.toast(upd.name + '을(를) ' + (upd.active ? '활성' : '비활성') + '으로 바꿨습니다.', 'ok'); paintSites(host);
        } catch (e) { ui.toast(e.message, 'error', 4500); }
      } else if (b.dataset.siteAct === 'delete') {
        var cf = await ui.confirm({
          title: '사업장 삭제', danger: true, confirmText: '삭제',
          message: site.name + ' (' + site.code + ') 사업장을 삭제합니다.\n기록이나 직원이 연결된 사업장은 삭제할 수 없으며, 그 경우 [비활성]을 사용해 주세요.',
          reasonLabel: '삭제 사유'
        });
        if (!cf.ok) return;
        try {
          var rd = await GA.api.call('deleteSite', { code: code, reason: cf.reason });
          S.sites = rd.sites; GA.state.sites = rd.sites.concat(); ui.toast('사업장을 삭제했습니다. 감사로그에 기록되었습니다.', 'ok'); GA.rerender();
        } catch (e) { ui.toast(e.message, 'error', 5500); }
      }
    };
  }

  function openSiteForm(site) {
    var isEdit = !!site;
    var d = site || { code: '', name: '', type: '현장', address: '', lat: '', lng: '', radius: 200, outPolicy: '경고', startTime: '08:00', active: true, memo: '' };
    var isDemo = GA.settings.get().mode === 'demo';
    var body =
      '<div class="field-row"><div class="field"><label for="sfCode">사업장 코드<span class="req">*</span></label><input class="input" id="sfCode" maxlength="12" placeholder="예: SITE-F" autocapitalize="characters" value="' + esc(d.code) + '"' + (isEdit ? ' disabled' : '') + '>' +
        '<div class="hint">영문 대문자·숫자·-·_ 2~12자. 코드는 수정할 수 없습니다.</div></div>' +
      '<div class="field"><label for="sfType">유형<span class="req">*</span></label><select class="input" id="sfType">' + SITE_TYPES.map(function (t) { return '<option' + (t === d.type ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="field mt-12"><label for="sfName">사업장명<span class="req">*</span></label><input class="input" id="sfName" maxlength="40" placeholder="예: 해운대센텀 현장" value="' + esc(d.name) + '"></div>' +
      '<div class="field mt-12"><label for="sfAddr">주소</label><input class="input" id="sfAddr" maxlength="120" placeholder="예: 부산 해운대구 우동 …" value="' + esc(d.address) + '"></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="sfLat">위도 (Latitude)<span class="req">*</span></label><input class="input" id="sfLat" type="number" step="0.000001" inputmode="decimal" placeholder="35.1690" value="' + esc(d.lat) + '"></div>' +
      '<div class="field"><label for="sfLng">경도 (Longitude)<span class="req">*</span></label><input class="input" id="sfLng" type="number" step="0.000001" inputmode="decimal" placeholder="129.1310" value="' + esc(d.lng) + '"></div></div>' +
      '<div class="btn-row mt-8"><button type="button" class="btn btn-sm btn-soft" id="sfGeoBtn">' + icon('pin') + ' 현재 위치로 채우기</button>' +
        (isDemo ? '<button type="button" class="btn btn-sm btn-ghost" id="sfDemoCoord">예시 좌표 넣기 (데모)</button>' : '') + '</div>' +
      '<div class="field-row mt-12"><div class="field"><label for="sfRadius">허용 반경 (m)<span class="req">*</span></label><input class="input" id="sfRadius" type="number" min="20" max="2000" inputmode="numeric" value="' + esc(d.radius) + '"></div>' +
      '<div class="field"><label for="sfPolicy">반경외 정책<span class="req">*</span></label><select class="input" id="sfPolicy"><option value="경고"' + (d.outPolicy === '경고' ? ' selected' : '') + '>경고 — 기록 후 관리자 확인</option><option value="차단"' + (d.outPolicy === '차단' ? ' selected' : '') + '>차단 — 반경 밖 출퇴근 거부</option></select></div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="sfStart">출근 기준시각 (지각 판정)</label><input class="input" id="sfStart" type="time" value="' + esc(d.startTime || '08:00') + '"></div>' +
      '<div class="field"><label>활성 여부</label><div class="switch-row" style="padding:0 4px"><span class="small muted">비활성 사업장은 출근 선택지에서 숨겨집니다</span><label class="switch"><input type="checkbox" id="sfActive"' + (d.active ? ' checked' : '') + '><span></span></label></div></div></div>' +
      '<div class="field mt-12"><label for="sfMemo">비고</label><input class="input" id="sfMemo" maxlength="200" placeholder="예: 커튼월 설치 현장" value="' + esc(d.memo) + '"></div>' +
      (isEdit ? '<div class="field mt-12"><label for="sfReason">변경 사유 (선택)</label><input class="input" id="sfReason" maxlength="200" placeholder="예: 허용 반경 조정"></div>' : '') +
      AU.errBoxHtml();

    ui.openModal({
      title: isEdit ? '사업장 수정' : '사업장 추가', sub: isEdit ? d.code + ' — 좌표·반경·정책을 바꿀 수 있습니다' : '사업장 정보를 입력하세요 (최대 ' + (S.siteLimit || 50) + '개)', wide: true, body: body,
      footer: '<button type="button" class="btn btn-soft" data-modal-close>취소</button><button type="button" class="btn btn-primary" id="sfSave">' + (isEdit ? '수정 저장' : '등록') + '</button>',
      onMount: function (modal) {
        var codeEl = modal.querySelector('#sfCode');
        if (codeEl && !isEdit) codeEl.addEventListener('input', function () { codeEl.value = codeEl.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12); });
        modal.querySelector('#sfGeoBtn').addEventListener('click', async function () {
          var b = this; ui.setBusy(b, true, '확인 중…');
          try {
            var g = await ui.geo();
            modal.querySelector('#sfLat').value = g.lat.toFixed(6); modal.querySelector('#sfLng').value = g.lng.toFixed(6);
            ui.setBusy(b, false); ui.toast('현재 위치 좌표를 넣었습니다.' + (g.acc ? ' (오차 ±' + g.acc + 'm)' : ''), 'ok');
          } catch (e) { ui.setBusy(b, false); AU.modalError(modal, e.message); }
        });
        var demoBtn = modal.querySelector('#sfDemoCoord');
        if (demoBtn) demoBtn.addEventListener('click', function () {
          modal.querySelector('#sfLat').value = '35.169000'; modal.querySelector('#sfLng').value = '129.131000'; ui.toast('데모 예시 좌표를 넣었습니다.');
        });
        modal.querySelector('#sfSave').addEventListener('click', async function () {
          var btn = this;
          var payload = {
            code: modal.querySelector('#sfCode').value.trim().toUpperCase(),
            name: modal.querySelector('#sfName').value, type: modal.querySelector('#sfType').value,
            address: modal.querySelector('#sfAddr').value,
            lat: modal.querySelector('#sfLat').value, lng: modal.querySelector('#sfLng').value,
            radius: Number(modal.querySelector('#sfRadius').value), outPolicy: modal.querySelector('#sfPolicy').value,
            startTime: modal.querySelector('#sfStart').value, active: modal.querySelector('#sfActive').checked,
            memo: modal.querySelector('#sfMemo').value
          };
          var reasonEl = modal.querySelector('#sfReason');
          ui.setBusy(btn, true, '저장 중…');
          try {
            var res = await GA.api.call('saveSite', { site: payload, isEdit: isEdit, reason: reasonEl ? reasonEl.value : '' });
            S.sites = res.sites; S.siteLimit = res.limit || S.siteLimit; GA.state.sites = S.sites.concat();
            ui.closeModal(); ui.toast(isEdit ? '사업장을 수정했습니다.' : '사업장을 등록했습니다. (' + S.sites.length + '/' + S.siteLimit + ')', 'ok');
            paintSites(document.getElementById('view'));
          } catch (e) { ui.setBusy(btn, false); AU.modalError(modal, e.message); }
        });
      }
    });
  }

  /* ============================================================
     직원 관리
  ============================================================ */
  async function renderEmployees(host) {
    host.innerHTML = AU.loadingCard();
    try {
      var r1 = await GA.api.call('listEmployees', {});
      if (!S.sites) { var r2 = await GA.api.call('listSites', {}); S.sites = r2.sites || []; S.siteLimit = r2.limit || 50; }
      S.emps = r1.employees || [];
    } catch (e) { host.innerHTML = AU.errCard(e.message); return; }
    paintEmployees(host);
  }
  function paintEmployees(host) {
    var emps = S.emps || [], sites = S.sites || [];
    var nWorker = emps.filter(function (e) { return e.role === 'WORKER'; }).length;
    var nSite = emps.filter(function (e) { return e.role === 'SITE_ADMIN'; }).length;
    var nAdmin = emps.filter(function (e) { return e.role === 'ADMIN'; }).length;
    var cards = emps.map(function (e) {
      var allowed = (e.allowedSites || []).map(function (c) { return siteName(sites, c); }).join(', ');
      return '<div class="site-card' + (e.status === '재직' ? '' : ' off') + '">' +
        '<div class="site-top"><div><div class="site-code">' + esc(e.empNo) + '</div><div class="site-name">' + esc(e.name) + (e.position ? ' <span class="muted" style="font-weight:600;font-size:12.5px">· ' + esc(e.position) + '</span>' : '') + '</div></div>' +
          '<div class="rec-badges">' + ui.roleBadge(e.role) + '<span class="badge ' + (e.status === '재직' ? 'badge-ok' : e.status === '휴직' ? 'badge-warn' : 'badge-muted') + '">' + esc(e.status) + '</span></div></div>' +
        '<div class="rec-meta">' +
          '<div class="m"><span>소속 사업장</span><b>' + esc(siteName(sites, e.siteCode)) + '</b></div>' +
          '<div class="m"><span>' + (e.role === 'SITE_ADMIN' ? '담당 사업장 (현장 관리)' : '출퇴근 가능 사업장') + '</span><b>' + esc(e.role === 'ADMIN' ? '전체 (본사 관리자)' : (allowed || '-')) + '</b></div>' +
          '<div class="m"><span>기기 (1인 1기기)</span><b>' + (e.hasDevice ? '<span class="badge badge-ok">등록됨</span> <span class="mono small">' + esc(e.deviceId) + '</span>' : '<span class="badge badge-muted">미등록</span> 첫 출근 시 자동 등록') + '</b></div>' +
          '<div class="m"><span>기기 등록일시</span><b class="num small">' + esc(e.deviceAt || '-') + '</b></div>' +
        '</div>' +
        '<div class="rec-actions">' +
          '<button type="button" class="btn btn-sm btn-soft" data-emp-act="edit" data-emp="' + esc(e.empNo) + '">' + icon('edit') + ' 수정</button>' +
          '<button type="button" class="btn btn-sm btn-soft" data-emp-act="pin" data-emp="' + esc(e.empNo) + '">' + icon('key') + ' PIN 초기화</button>' +
          '<button type="button" class="btn btn-sm btn-soft" data-emp-act="device" data-emp="' + esc(e.empNo) + '"' + (e.hasDevice ? '' : ' disabled') + '>' + icon('phone') + ' 기기 초기화</button>' +
        '</div></div>';
    }).join('');

    host.innerHTML =
      '<div class="page-head"><div><h1>직원 관리</h1><div class="sub">직원·PIN·권한(3단계)·담당/허용 사업장·기기(1인 1기기) 관리 — 본사 총괄관리자 전용</div></div>' +
        '<div class="page-actions"><button type="button" class="btn btn-primary btn-sm" id="empAddBtn">' + icon('plus') + ' 직원 추가</button></div></div>' +
      '<div class="alert alert-muted mb-12">' + icon('shield') + '<div><b>3단계 권한 분리</b> — 근로자(WORKER)는 본인 출퇴근 입력만, 현장 관리자(SITE_ADMIN)는 <b>배정된 담당 사업장 범위</b>의 4대 기록·승인·반려·집계·다운로드만, 본사 총괄관리자(ADMIN)는 모든 기록·사업장·직원·감사로그·집계를 통제합니다. 직원 추가·권한 변경·PIN·기기 초기화는 본사 총괄관리자만 할 수 있습니다.</div></div>' +
      '<div class="small muted mb-12">총 ' + emps.length + '명 · 근로자 ' + nWorker + '명 · 현장 관리자 ' + nSite + '명 · 본사 관리자 ' + nAdmin + '명</div>' +
      (emps.length ? '<div class="grid grid-2">' + cards + '</div>' : '<div class="card"><div class="empty">' + icon('users') + '<b>등록된 직원이 없습니다</b>[직원 추가]로 직원을 등록해 주세요.</div></div>');

    document.getElementById('empAddBtn').addEventListener('click', function () { openEmployeeForm(null); });
    host.onclick = async function (ev) {
      var b = ev.target.closest('[data-emp-act]');
      if (!b) return;
      var emp = (S.emps || []).find(function (x) { return x.empNo === b.dataset.emp; });
      if (!emp) return;
      if (b.dataset.empAct === 'edit') openEmployeeForm(emp);
      else if (b.dataset.empAct === 'pin') openResetPin(emp);
      else if (b.dataset.empAct === 'device') {
        var cf = await ui.confirm({
          title: '기기 초기화', danger: true, confirmText: '기기 초기화',
          message: emp.name + ' (' + emp.empNo + ') 직원의 기기 바인딩을 해제합니다.\n현재 기기: ' + (emp.deviceId || '-') + '\n해제 후 직원이 새 휴대폰으로 첫 출근하면 그 기기가 새로 등록됩니다.',
          reasonLabel: '초기화 사유', reasonPlaceholder: '예: 휴대폰 분실·교체'
        });
        if (!cf.ok) return;
        try {
          var r = await GA.api.call('resetDevice', { empNo: emp.empNo, reason: cf.reason });
          S.emps = r.employees; ui.toast('기기를 초기화했습니다. 감사로그에 기록되었습니다.', 'ok'); paintEmployees(host);
        } catch (e) { ui.toast(e.message, 'error', 4500); }
      }
    };
  }

  function openEmployeeForm(emp) {
    var isEdit = !!emp;
    var sites = S.sites || [];
    var d = emp || { empNo: '', name: '', position: '', role: 'WORKER', status: '재직', siteCode: sites[0] ? sites[0].code : '', allowedSites: [], hasDevice: false, deviceId: '' };
    var allowed = d.allowedSites || [];
    var empSiteOpts = sites.map(function (s) {
      return '<option value="' + esc(s.code) + '"' + (s.code === d.siteCode ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.code) + ')' + (s.active ? '' : ' — 비활성') + '</option>';
    }).join('');
    var allowedChips = sites.map(function (s) {
      var on = allowed.indexOf(s.code) >= 0;
      return '<label class="check-chip' + (on ? ' checked' : '') + '" data-emp-site><input type="checkbox" value="' + esc(s.code) + '"' + (on ? ' checked' : '') + '>' + esc(s.name) + (s.active ? '' : ' (비활성)') + '</label>';
    }).join('');
    var body =
      '<div class="field-row"><div class="field"><label for="emfNo">사번<span class="req">*</span></label><input class="input" id="emfNo" maxlength="10" placeholder="예: W1005" autocapitalize="characters" value="' + esc(d.empNo) + '"' + (isEdit ? ' disabled' : '') + '>' +
        '<div class="hint">영문 대문자·숫자 3~10자. 로그인 아이디로 쓰입니다.</div></div>' +
      '<div class="field"><label for="emfName">성명<span class="req">*</span></label><input class="input" id="emfName" maxlength="30" value="' + esc(d.name) + '"></div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="emfPos">직책</label><input class="input" id="emfPos" maxlength="30" placeholder="예: 현장반장" value="' + esc(d.position || '') + '"></div>' +
      '<div class="field"><label for="emfStatus">상태</label><select class="input" id="emfStatus">' + ['재직', '휴직', '퇴사'].map(function (s) { return '<option' + (s === d.status ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="field-row mt-12"><div class="field"><label for="emfRole">권한<span class="req">*</span></label><select class="input" id="emfRole">' +
        '<option value="WORKER"' + (d.role === 'WORKER' ? ' selected' : '') + '>근로자 — 본인 출퇴근만</option>' +
        '<option value="SITE_ADMIN"' + (d.role === 'SITE_ADMIN' ? ' selected' : '') + '>현장 관리자 — 담당 사업장 기록·승인·집계</option>' +
        '<option value="ADMIN"' + (d.role === 'ADMIN' ? ' selected' : '') + '>본사 총괄관리자 — 전체 통제</option></select></div>' +
      '<div class="field"><label for="emfSite">소속 사업장<span class="req">*</span></label><select class="input" id="emfSite">' + empSiteOpts + '</select></div></div>' +
      '<div class="field mt-12" id="emfAllowedWrap"><span class="field-label" id="emfAllowedLabel">출퇴근 가능 사업장 (근로자)</span><div class="check-list mt-8" id="emfAllowed">' + allowedChips + '</div>' +
        '<div class="hint mt-8">아무것도 고르지 않으면 소속 사업장만 가능합니다. <b>현장 관리자</b>는 고른 담당 사업장 범위에서만 기록·승인·집계를 할 수 있습니다. 본사 총괄관리자는 모든 사업장을 관리합니다.</div></div>' +
      (isEdit ? '<div class="alert alert-muted mt-12">' + icon('info') + '<div>기기 등록: ' + (d.hasDevice ? esc(d.deviceId) : '미등록') + ' — 기기 변경은 목록의 [기기 초기화]를 이용하세요.</div></div>'
        : '<div class="field mt-12"><label for="emfPin">초기 PIN (숫자 4~6자리)</label><input class="input" id="emfPin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="비우면 6자리 자동 생성"><div class="hint">직원에게 알려 줄 PIN입니다. 비워 두면 임시 PIN을 만들어 한 번만 보여 줍니다.</div></div>') +
      AU.errBoxHtml();

    ui.openModal({
      title: isEdit ? '직원 수정' : '직원 추가', sub: isEdit ? d.empNo + ' — 성명·권한·허용 사업장을 바꿉니다' : '새 직원의 사번과 PIN을 만듭니다', wide: true, body: body,
      footer: '<button type="button" class="btn btn-soft" data-modal-close>취소</button><button type="button" class="btn btn-primary" id="emfSave">' + (isEdit ? '수정 저장' : '직원 등록') + '</button>',
      onMount: function (modal) {
        var roleEl = modal.querySelector('#emfRole'), allowedWrap = modal.querySelector('#emfAllowedWrap');
        var allowedLabel = modal.querySelector('#emfAllowedLabel');
        function syncRole() {
          allowedWrap.style.display = roleEl.value === 'ADMIN' ? 'none' : '';
          if (allowedLabel) allowedLabel.textContent = roleEl.value === 'SITE_ADMIN' ? '담당 사업장 (현장 관리자 — 배정된 사업장만 관리)' : '출퇴근 가능 사업장 (근로자)';
        }
        roleEl.addEventListener('change', syncRole); syncRole();
        var noEl = modal.querySelector('#emfNo');
        if (noEl && !isEdit) noEl.addEventListener('input', function () { noEl.value = noEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10); });
        var pinEl = modal.querySelector('#emfPin');
        if (pinEl) pinEl.addEventListener('input', function () { pinEl.value = pinEl.value.replace(/\D/g, '').slice(0, 6); });
        modal.querySelector('#emfAllowed').addEventListener('change', function (e) {
          var c = e.target.closest('.check-chip'); if (c) c.classList.toggle('checked', e.target.checked);
        });
        modal.querySelector('#emfSave').addEventListener('click', async function () {
          var btn = this;
          var allowedSites = Array.prototype.map.call(modal.querySelectorAll('#emfAllowed input:checked'), function (c) { return c.value; });
          var employee = {
            empNo: modal.querySelector('#emfNo').value.trim().toUpperCase(), name: modal.querySelector('#emfName').value,
            position: modal.querySelector('#emfPos').value, status: modal.querySelector('#emfStatus').value,
            role: modal.querySelector('#emfRole').value, siteCode: modal.querySelector('#emfSite').value, allowedSites: allowedSites
          };
          var pin = pinEl ? pinEl.value : '';
          ui.setBusy(btn, true, '저장 중…');
          try {
            var res = await GA.api.call('saveEmployee', { employee: employee, pin: pin, isEdit: isEdit });
            S.emps = res.employees;
            ui.closeModal();
            if (res.tempPin) tempPinModal('초기 PIN 자동 생성', res.tempPin, employee.name + ' (' + employee.empNo + ')');
            else ui.toast(isEdit ? '직원 정보를 수정했습니다.' : '직원을 등록했습니다.', 'ok');
            paintEmployees(document.getElementById('view'));
          } catch (e) { ui.setBusy(btn, false); AU.modalError(modal, e.message); }
        });
      }
    });
  }

  function openResetPin(emp) {
    ui.openModal({
      title: 'PIN 초기화', sub: emp.name + ' (' + emp.empNo + ')', narrow: true,
      body:
        '<div class="alert alert-muted">' + icon('info') + '<div>직원이 PIN을 잊었을 때 새 PIN을 정해 줍니다. 새 PIN 값은 <b>한 번만</b> 표시되며 감사로그에는 남지 않습니다.</div></div>' +
        '<div class="field mt-12"><label for="rpPin">새 PIN (숫자 4~6자리)</label><input class="input" id="rpPin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="비우면 6자리 자동 생성"></div>' +
        '<div class="field"><label for="rpReason">사유</label><input class="input" id="rpReason" maxlength="200" placeholder="예: PIN 분실로 본인 요청"></div>' +
        AU.errBoxHtml(),
      footer: '<button type="button" class="btn btn-soft" data-modal-close>취소</button><button type="button" class="btn btn-primary" id="rpSave">PIN 초기화</button>',
      onMount: function (modal) {
        var pinEl = modal.querySelector('#rpPin');
        pinEl.addEventListener('input', function () { pinEl.value = pinEl.value.replace(/\D/g, '').slice(0, 6); });
        modal.querySelector('#rpSave').addEventListener('click', async function () {
          var btn = this;
          ui.setBusy(btn, true, '처리 중…');
          try {
            var res = await GA.api.call('resetPin', { empNo: emp.empNo, newPin: pinEl.value, reason: modal.querySelector('#rpReason').value });
            S.emps = res.employees;
            ui.closeModal();
            tempPinModal('PIN 초기화 완료', res.tempPin, emp.name + ' (' + emp.empNo + ')');
            paintEmployees(document.getElementById('view'));
          } catch (e) { ui.setBusy(btn, false); AU.modalError(modal, e.message); }
        });
      }
    });
  }

  /* ============================================================
     감사로그
  ============================================================ */
  var ACTION_LIST = ['', '수정', '삭제', '승인', '반려', '생성', '출근', '퇴근', '사업장생성', '사업장수정', '사업장삭제', '직원생성', '직원수정', 'PIN초기화', 'PIN변경', '기기등록', '기기초기화', '기기불일치감지', '로그인'];
  function actionBadge(a) {
    var cls = 'badge-info';
    if (a === '수정' || a === '사업장수정' || a === '직원수정' || a === 'PIN초기화' || a === 'PIN변경' || a === '기기초기화' || a === '기기등록') cls = 'badge-warn';
    else if (a === '삭제' || a === '사업장삭제' || a === '반려' || a === '기기불일치감지') cls = 'badge-danger';
    else if (a === '승인' || a === '생성' || a === '사업장생성' || a === '직원생성' || a === '출근' || a === '퇴근') cls = 'badge-ok';
    return '<span class="badge ' + cls + '">' + esc(a) + '</span>';
  }
  var KEY_KO = {
    name: '명칭', spec: '규격', qty: '대수', vendor: '업체', driver: '운전자', hours: '가동시간', memo: '비고', date: '일자', siteName: '사업장', siteCode: '사업장코드',
    trade: '공종', location: '위치', content: '작업내용', workers: '투입인원', nextPlan: '명일예정', notes: '특이사항', title: '작업명', risk: '위험성평가', measures: '안전대책',
    ppe: '보호구점검', attendees: '참석인원', attendeeNames: '참석자명단', signConfirm: '서명확인', inTime: '출근시각', outTime: '퇴근시각', inMemo: '출근메모', outMemo: '퇴근메모', late: '지각',
    status: '승인상태', type: '유형', address: '주소', lat: '위도', lng: '경도', radius: '허용반경(m)', outPolicy: '반경외정책', startTime: '출근기준시각', active: '활성',
    position: '직책', role: '권한', allowedSites: '허용사업장', 기기ID: '기기ID', 등록기기: '등록 기기', 시도기기: '시도 기기', 일자: '일자', 사업장: '사업장', 출근시각: '출근시각',
    위치판정: '위치판정', 거리m: '거리(m)', 퇴근시각: '퇴근시각', 승인상태: '승인상태', 사업장명: '사업장명', 기록ID: '기록ID', id: '기록ID'
  };
  function prettyData(s) {
    if (!s) return '(없음)';
    var obj = null;
    try { obj = JSON.parse(s); } catch (e) { return String(s); }
    if (obj == null || typeof obj !== 'object') return String(obj);
    var keys = Object.keys(obj);
    if (!keys.length) return '(변경 없음)';
    return keys.map(function (k) {
      var v = obj[k];
      if (Array.isArray(v)) v = v.join(', ');
      else if (v === true) v = '예'; else if (v === false) v = '아니오';
      else if (v === '' || v == null) v = '(비어 있음)';
      return '<b>' + esc(KEY_KO[k] || k) + '</b>: ' + esc(String(v));
    }).join('<br>');
  }

  async function renderAudit(host) {
    host.innerHTML = AU.loadingCard();
    var f = S.audit;
    var logs = [], total = 0;
    try {
      var res = await GA.api.call('getAuditLog', { from: f.from, to: f.to, q: f.q, actionType: f.actionType, limit: 300 });
      logs = res.logs || []; total = res.total || logs.length;
    } catch (e) { host.innerHTML = AU.errCard(e.message); return; }
    paintAudit(host, logs, total);
  }
  function paintAudit(host, logs, total) {
    var f = S.audit;
    var opts = ACTION_LIST.map(function (a) { return '<option value="' + esc(a) + '"' + (a === f.actionType ? ' selected' : '') + '>' + (a ? esc(a) : '전체 작업유형') + '</option>'; }).join('');
    var items = logs.map(function (r) {
      var hasDiff = (r.before || r.after) && !(r.before === '' && r.after === '');
      return '<div class="rec-card">' +
        '<div class="audit-top">' + actionBadge(r.action) + '<span class="audit-time">' + esc(r.at) + ' (서버)</span></div>' +
        '<div class="audit-who">' + esc(r.actorName) + ' <span class="muted small">(' + esc(r.actorEmpNo) + (r.role === 'ADMIN' ? ' · 본사 관리자' : r.role === 'SITE_ADMIN' ? ' · 현장 관리자' : r.role === 'WORKER' ? ' · 근로자' : '') + ')</span> · ' + esc(r.target) + ' <span class="mono small muted">' + esc(r.targetId) + '</span></div>' +
        (hasDiff ? '<div class="audit-diff">' +
          '<div class="diff-box before"><b>이전 값</b>' + prettyData(r.before) + '</div>' +
          '<div class="diff-box after"><b>변경 값</b>' + prettyData(r.after) + '</div></div>' : '') +
        (r.reason ? '<div class="audit-reason"><b>사유</b> · ' + esc(r.reason) + '</div>' : '') +
        (r.note ? '<div class="audit-reason muted">' + esc(r.note) + '</div>' : '') +
        '<div class="small muted mono mt-8">' + esc(r.id) + '</div></div>';
    }).join('');

    host.innerHTML =
      '<div class="page-head"><div><h1>감사로그</h1><div class="sub">관리자 수정·삭제·승인·기기·PIN 변경을 영구 보존 — 추가만 가능하며 수정·삭제 기능이 없습니다</div></div></div>' +
      '<div class="filter-card mb-12"><div class="filter-grid">' +
        '<div class="field"><label for="auFrom">시작일</label><input class="input" type="date" id="auFrom" value="' + esc(f.from) + '"></div>' +
        '<div class="field"><label for="auTo">종료일</label><input class="input" type="date" id="auTo" value="' + esc(f.to) + '"></div>' +
        '<div class="field"><label for="auAction">작업유형</label><select class="input" id="auAction">' + opts + '</select></div>' +
        '<div class="field"><label for="auQ">검색 (이름·사번·대상·사유)</label><input class="input" type="search" id="auQ" value="' + esc(f.q) + '" placeholder="예: 삭제 또는 W1001"></div>' +
      '</div><div class="mt-12"><button type="button" class="btn btn-primary btn-block" id="auSearch" style="max-width:220px">' + icon('search') + ' 조회</button></div></div>' +
      '<div class="small muted mb-12">총 ' + total + '건' + (total > logs.length ? ' 중 최근 ' + logs.length + '건 표시' : '') + '</div>' +
      '<div class="rec-list">' + (items || '<div class="card"><div class="empty">' + icon('shield') + '<b>감사로그가 없습니다</b>관리자 수정·삭제·승인·기기 초기화 시 여기에 기록됩니다.</div></div>') + '</div>';

    function apply() {
      S.audit.from = document.getElementById('auFrom').value;
      S.audit.to = document.getElementById('auTo').value;
      S.audit.actionType = document.getElementById('auAction').value;
      S.audit.q = document.getElementById('auQ').value.trim();
      renderAudit(host);
    }
    document.getElementById('auSearch').addEventListener('click', apply);
    document.getElementById('auQ').addEventListener('keydown', function (e) { if (e.key === 'Enter') apply(); });
  }

  /* ============================================================
     집계·다운로드
  ============================================================ */
  var REPORT_LABEL = { attendance: '출퇴근', equipment: '장비투입', work: '금일작업', tbm: 'TBM일지' };

  function computeReport(data, f) {
    var sites = data.sites || [], emps = data.employees || [];
    var attAll = data.attendance || [];
    var att = attAll.filter(function (r) { return f.empNo === 'ALL' || r.empNo === f.empNo; });
    var eqp = data.equipment || [], wrk = data.work || [], tbm = data.tbm || [];

    function isOutside(r) { return r.inPos !== '정상' || (r.outPos && r.outPos !== '정상'); }
    var unique = {}; att.forEach(function (r) { unique[r.empNo] = true; });
    var late = att.filter(function (r) { return r.late === '지각'; }).length;
    var outside = att.filter(isOutside).length;
    var eqpQty = eqp.reduce(function (s, r) { return s + (Number(r.qty) || 0); }, 0);
    var targetKeys = {}; attAll.forEach(function (r) { targetKeys[r.date + '|' + r.siteCode] = true; });
    var tbmKeys = {}; tbm.forEach(function (r) { tbmKeys[r.date + '|' + r.siteCode] = true; });
    var targetCount = Object.keys(targetKeys).length;
    var covered = Object.keys(tbmKeys).filter(function (k) { return targetKeys[k]; }).length;
    var tbmRate = targetCount ? Math.min(100, Math.round(covered / targetCount * 100)) : 0;

    /* 사업장별 */
    var siteMap = {};
    function ensureSite(code, name) { if (!siteMap[code]) siteMap[code] = { siteCode: code, siteName: name || siteNameOf(sites, code), att: 0, late: 0, outside: 0, eqpQty: 0, eqpCnt: 0, work: 0, tbm: 0 }; }
    function siteNameOf(list, code) { var s = list.find(function (x) { return x.code === code; }); return s ? s.name : code; }
    att.forEach(function (r) { ensureSite(r.siteCode, r.siteName); var x = siteMap[r.siteCode]; x.att++; if (r.late === '지각') x.late++; if (isOutside(r)) x.outside++; });
    eqp.forEach(function (r) { ensureSite(r.siteCode, r.siteName); siteMap[r.siteCode].eqpQty += Number(r.qty) || 0; siteMap[r.siteCode].eqpCnt++; });
    wrk.forEach(function (r) { ensureSite(r.siteCode, r.siteName); siteMap[r.siteCode].work++; });
    tbm.forEach(function (r) { ensureSite(r.siteCode, r.siteName); siteMap[r.siteCode].tbm++; });
    var siteOrder = sites.map(function (s) { return s.code; });
    var siteRows = Object.keys(siteMap).map(function (k) { return siteMap[k]; }).sort(function (a, b) {
      var ia = siteOrder.indexOf(a.siteCode), ib = siteOrder.indexOf(b.siteCode);
      if (ia < 0) ia = 999; if (ib < 0) ib = 999;
      return ia - ib;
    });

    /* 직원별 */
    var empMap = {};
    att.forEach(function (r) {
      if (!empMap[r.empNo]) empMap[r.empNo] = { empNo: r.empNo, name: r.name, days: 0, late: 0, outside: 0, totalMin: 0, workDays: 0 };
      var x = empMap[r.empNo]; x.days++; if (r.late === '지각') x.late++; if (isOutside(r)) x.outside++;
      var m = U.workMinutes(r.inTime, r.outTime); if (m != null) { x.totalMin += m; x.workDays++; }
    });
    var empRows = Object.keys(empMap).map(function (k) { return empMap[k]; }).sort(function (a, b) { return a.empNo < b.empNo ? -1 : 1; });

    return {
      kpi: { att: att.length, unique: Object.keys(unique).length, late: late, outside: outside, eqpQty: eqpQty, eqpCnt: eqp.length, workCnt: wrk.length, tbmCnt: tbm.length, tbmRate: tbmRate, covered: covered, targetCount: targetCount },
      siteRows: siteRows, empRows: empRows,
      attendance: att, equipment: eqp, work: wrk, tbm: tbm
    };
  }

  async function renderReport(host) {
    var R = S.report;
    if (R.period !== 'custom') { var r = AU.periodRange(R.period); R.from = r.from; R.to = r.to; }
    host.innerHTML = AU.loadingCard();
    var data;
    try {
      data = await AU.loadRecords({ siteCode: R.siteCode, from: R.from, to: R.to, q: '' });
    } catch (e) { host.innerHTML = AU.errCard(e.message); return; }
    var f = { siteCode: R.siteCode, empNo: R.empNo, period: R.period, from: R.from, to: R.to };
    R.data = data; R.criteria = f; R.result = computeReport(data, f);
    GA.state.sites = data.sites || GA.state.sites;
    paintReport(host);
  }

  function criteriaText(data, f) {
    var siteTxt = f.siteCode === 'ALL' ? '전체 사업장' : siteNameOf(data.sites, f.siteCode);
    var empTxt = '전체';
    if (f.empNo !== 'ALL') { var e = (data.employees || []).find(function (x) { return x.empNo === f.empNo; }); empTxt = e ? e.name + ' (' + e.empNo + ')' : f.empNo; }
    var periodTxt = f.from || f.to ? (f.from || '처음') + ' ~ ' + (f.to || '오늘') : '전체 기간';
    return { siteTxt: siteTxt, empTxt: empTxt, periodTxt: periodTxt, text: periodTxt + ' · ' + siteTxt + ' · 명단: ' + empTxt };
  }
  function siteNameOf(sites, code) { var s = (sites || []).find(function (x) { return x.code === code; }); return s ? s.name : code; }

  function siteSummaryTableHtml(res, compact) {
    var rows = res.siteRows;
    if (!rows.length) return '<div class="empty">선택한 조건에 해당하는 기록이 없습니다.</div>';
    var tot = { att: 0, late: 0, outside: 0, eqpQty: 0, work: 0, tbm: 0 };
    rows.forEach(function (r) { tot.att += r.att; tot.late += r.late; tot.outside += r.outside; tot.eqpQty += r.eqpQty; tot.work += r.work; tot.tbm += r.tbm; });
    return '<div class="table-wrap' + (compact ? ' narrow' : '') + '"><table class="tbl"><thead><tr><th>사업장</th><th class="num">출근(연인원)</th><th class="num">지각</th><th class="num">반경외</th><th class="num">장비(대)</th><th class="num">작업(건)</th><th class="num">TBM(건)</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td><b>' + esc(r.siteName) + '</b><br><span class="muted small mono">' + esc(r.siteCode) + '</span></td><td class="num">' + r.att + '</td><td class="num">' + r.late + '</td><td class="num">' + r.outside + '</td><td class="num">' + r.eqpQty + '</td><td class="num">' + r.work + '</td><td class="num">' + r.tbm + '</td></tr>';
      }).join('') +
      '</tbody><tfoot><tr><td>합계</td><td class="num">' + tot.att + '</td><td class="num">' + tot.late + '</td><td class="num">' + tot.outside + '</td><td class="num">' + tot.eqpQty + '</td><td class="num">' + tot.work + '</td><td class="num">' + tot.tbm + '</td></tr></tfoot></table></div>';
  }
  function empSummaryTableHtml(res) {
    var rows = res.empRows;
    if (!rows.length) return '<div class="empty">선택한 조건에 해당하는 출근 기록이 없습니다.</div>';
    return '<div class="table-wrap narrow"><table class="tbl"><thead><tr><th>사번</th><th>성명</th><th class="num">출근(일)</th><th class="num">지각</th><th class="num">반경외</th><th class="num">총 근무</th><th class="num">평균 근무</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td class="mono">' + esc(r.empNo) + '</td><td><b>' + esc(r.name) + '</b></td><td class="num">' + r.days + '</td><td class="num">' + r.late + '</td><td class="num">' + r.outside + '</td><td class="num">' + esc(U.fmtDur(r.totalMin)) + '</td><td class="num">' + (r.workDays ? esc(U.fmtDur(Math.round(r.totalMin / r.workDays))) : '-') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function paintReport(host) {
    var R = S.report, data = R.data, res = R.result, f = R.criteria, k = res.kpi;
    var ct = criteriaText(data, f);
    var sites = data.sites || [], emps = data.employees || [];
    var siteOpts = '<option value="ALL"' + (f.siteCode === 'ALL' ? ' selected' : '') + '>전체 사업장</option>' + sites.map(function (s) { return '<option value="' + esc(s.code) + '"' + (f.siteCode === s.code ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('');
    var empOpts = '<option value="ALL"' + (f.empNo === 'ALL' ? ' selected' : '') + '>전체 명단</option>' + emps.filter(function (e) { return e.role === 'WORKER'; }).map(function (e) { return '<option value="' + esc(e.empNo) + '"' + (f.empNo === e.empNo ? ' selected' : '') + '>' + esc(e.name) + ' (' + esc(e.empNo) + ')</option>'; }).join('');
    var periodOpts = [['today', '오늘'], ['week', '이번 주'], ['month', '이번 달'], ['all', '전체 기간'], ['custom', '직접 지정']].map(function (p) { return '<option value="' + p[0] + '"' + (f.period === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('');

    host.innerHTML =
      '<div class="page-head"><div><h1>집계·다운로드</h1><div class="sub">사업장별 · 기간별 · 명단별 조합 필터 → 요약 집계 → CSV · 엑셀(XLSX) · 인쇄 리포트</div></div></div>' +

      '<div class="filter-card mb-12"><div class="filter-grid">' +
        '<div class="field"><label for="rpSite">사업장</label><select class="input" id="rpSite">' + siteOpts + '</select></div>' +
        '<div class="field"><label for="rpEmp">명단 (성명/사번)</label><select class="input" id="rpEmp">' + empOpts + '</select></div>' +
        '<div class="field"><label for="rpPeriod">기간</label><select class="input" id="rpPeriod">' + periodOpts + '</select></div>' +
        '<div class="field"><button type="button" class="btn btn-primary btn-block" id="rpApply">' + icon('search') + ' 조회</button></div>' +
        '<div class="fg-full' + (f.period === 'custom' ? '' : ' hidden') + '" id="rpDateRow"><div class="field-row"><div class="field"><label for="rpFrom">시작일</label><input class="input" type="date" id="rpFrom" value="' + esc(f.from) + '"></div>' +
        '<div class="field"><label for="rpTo">종료일</label><input class="input" type="date" id="rpTo" value="' + esc(f.to) + '"></div></div></div>' +
      '</div>' +
      '<div class="small muted mt-8">' + icon('info', 'style="width:13px;height:13px;vertical-align:-2px"') + ' 명단을 고르면 출근·직원 요약은 그 사람 기준이며, 장비·작업·TBM은 사업장·기간 기준으로 집계됩니다.</div></div>' +

      '<div class="card card-pad mb-12" style="background:var(--navy);color:#fff;border:0">' +
        '<div class="small" style="color:#B9CEE4">조회 조건</div>' +
        '<div style="font-size:16px;font-weight:800;color:#fff;margin-top:2px">' + esc(ct.periodTxt) + ' · ' + esc(ct.siteTxt) + ' · ' + esc(ct.empTxt) + '</div>' +
      '</div>' +

      '<div class="kpi-grid cols-6">' +
        '<div class="kpi ok"><div class="k-label">출근 연인원</div><div class="k-val">' + k.att + '<small>명</small></div><div class="k-sub">고유 ' + k.unique + '명</div></div>' +
        '<div class="kpi warn"><div class="k-label">지각</div><div class="k-val">' + k.late + '<small>건</small></div><div class="k-sub">기준시각 초과</div></div>' +
        '<div class="kpi danger"><div class="k-label">반경외</div><div class="k-val">' + k.outside + '<small>건</small></div><div class="k-sub">경고·차단 포함</div></div>' +
        '<div class="kpi gold"><div class="k-label">장비 대수</div><div class="k-val">' + k.eqpQty + '<small>대</small></div><div class="k-sub">' + k.eqpCnt + '건</div></div>' +
        '<div class="kpi info"><div class="k-label">작업건수</div><div class="k-val">' + k.workCnt + '<small>건</small></div><div class="k-sub">금일작업</div></div>' +
        '<div class="kpi ' + (k.tbmRate >= 90 ? 'ok' : k.tbmRate >= 50 ? 'warn' : 'danger') + '"><div class="k-label">TBM 작성률</div><div class="k-val">' + k.tbmRate + '<small>%</small></div><div class="k-sub">' + k.covered + ' / ' + k.targetCount + ' 사업장·일자</div></div>' +
      '</div>' +

      '<div class="section-title"><h2>파일 다운로드</h2></div>' +
      '<div class="card card-pad">' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-primary" id="dlXlsx">' + icon('download') + ' 엑셀(XLSX) 다운로드</button>' +
          '<button type="button" class="btn btn-soft" id="dlPrint">' + icon('print') + ' 인쇄용 리포트</button>' +
        '</div>' +
        '<div class="divider"></div>' +
        '<div class="small muted mb-8">CSV는 UTF-8 BOM을 붙여 엑셀에서 한글이 깨지지 않습니다.</div>' +
        '<div class="btn-row tight">' +
          '<button type="button" class="btn btn-sm btn-soft" data-csv="attendance">' + icon('file') + ' 출퇴근 CSV (' + res.attendance.length + ')</button>' +
          '<button type="button" class="btn btn-sm btn-soft" data-csv="equipment">' + icon('file') + ' 장비투입 CSV (' + res.equipment.length + ')</button>' +
          '<button type="button" class="btn btn-sm btn-soft" data-csv="work">' + icon('file') + ' 금일작업 CSV (' + res.work.length + ')</button>' +
          '<button type="button" class="btn btn-sm btn-soft" data-csv="tbm">' + icon('file') + ' TBM일지 CSV (' + res.tbm.length + ')</button>' +
          '<button type="button" class="btn btn-sm btn-soft" data-csv="sitesum">' + icon('file') + ' 사업장별 요약 CSV</button>' +
        '</div>' +
      '</div>' +

      '<div class="section-title"><h2>사업장별 요약</h2><span class="small muted">' + res.siteRows.length + '개 사업장</span></div>' +
      siteSummaryTableHtml(res) +

      '<div class="section-title"><h2>직원별 요약</h2><span class="small muted">' + res.empRows.length + '명</span></div>' +
      empSummaryTableHtml(res) +
      '<div class="small muted mt-12">상세 내역(건별 기록)은 [4대 기록]에서 확인하거나 위 CSV·XLSX에 모두 들어 있습니다.</div>';

    /* 필터 이벤트 */
    var periodSel = document.getElementById('rpPeriod');
    periodSel.addEventListener('change', function () {
      var p = periodSel.value;
      if (p === 'custom') {
        var r = AU.periodRange(R.period === 'custom' ? 'month' : R.period);
        var fromEl = document.getElementById('rpFrom'), toEl = document.getElementById('rpTo');
        if (!fromEl.value) fromEl.value = r.from;
        if (!toEl.value) toEl.value = r.to;
        document.getElementById('rpDateRow').classList.remove('hidden');
      } else {
        document.getElementById('rpDateRow').classList.add('hidden');
      }
    });
    document.getElementById('rpApply').addEventListener('click', function () {
      R.siteCode = document.getElementById('rpSite').value;
      R.empNo = document.getElementById('rpEmp').value;
      R.period = periodSel.value;
      R.from = document.getElementById('rpFrom').value;
      R.to = document.getElementById('rpTo').value;
      if (R.from && R.to && R.from > R.to) { ui.toast('시작일이 종료일보다 늦습니다.', 'warn'); return; }
      renderReport(host);
    });

    /* 다운로드 */
    document.getElementById('dlXlsx').addEventListener('click', function () { exportXlsx(f, data, res); });
    document.getElementById('dlPrint').addEventListener('click', function () { openPrint(f, data, res); });
    host.querySelectorAll('[data-csv]').forEach(function (b) {
      b.addEventListener('click', function () { exportCsv(b.dataset.csv, f, data, res); });
    });
  }

  /* ---------- 내보내기 데이터 ---------- */
  function exportBaseName(f, data, kind) {
    var range = f.from || f.to ? ((f.from || '처음') + (f.to && f.to !== f.from ? '~' + f.to : (f.from ? '' : '~' + f.to)) ) : '전체기간';
    var site = f.siteCode === 'ALL' ? '전체사업장' : f.siteCode;
    return U.safeFileName('제너텍_' + kind + '_' + site + '_' + range);
  }
  function attExportRows(list) {
    var rows = [['일자', '사번', '성명', '사업장코드', '사업장명', '출근시각', '출근거리(m)', '출근위치판정', '출근기기판정', '출근사진', '출근메모', '퇴근시각', '퇴근거리(m)', '퇴근위치판정', '퇴근사진', '퇴근메모', '지각여부', '승인상태', '승인자', '수정자', '수정시각', '기록ID']];
    list.forEach(function (r) {
      rows.push([r.date, r.empNo, r.name, r.siteCode, r.siteName, r.inTime, r.inDist, r.inPos, r.inDeviceStatus, r.inPhoto ? '첨부' : '', r.inMemo, r.outTime, r.outDist, r.outPos, r.outPhoto ? '첨부' : '', r.outMemo, r.late, r.status, r.approver, r.editor, r.editedAt, r.id]);
    });
    return rows;
  }
  function eqpExportRows(list) {
    var rows = [['일자', '사업장코드', '사업장명', '장비명', '규격', '대수', '업체', '운전자', '가동시간(시간)', '비고', '승인상태', '등록자', '등록시각', '수정자', '수정시각', '기록ID']];
    list.forEach(function (r) { rows.push([r.date, r.siteCode, r.siteName, r.name, r.spec, r.qty, r.vendor, r.driver, r.hours, r.memo, r.status, r.createdBy, r.createdAt, r.editor, r.editedAt, r.id]); });
    return rows;
  }
  function workExportRows(list) {
    var rows = [['일자', '사업장코드', '사업장명', '공종', '위치', '작업내용', '투입인원', '명일예정', '특이사항', '승인상태', '등록자', '등록시각', '수정자', '수정시각', '기록ID']];
    list.forEach(function (r) { rows.push([r.date, r.siteCode, r.siteName, r.trade, r.location, r.content, r.workers, r.nextPlan, r.notes, r.status, r.createdBy, r.createdAt, r.editor, r.editedAt, r.id]); });
    return rows;
  }
  function tbmExportRows(list) {
    var rows = [['일자', '사업장코드', '사업장명', '작업명', '위험성평가', '안전대책', '보호구점검', '참석인원', '참석자명단', '서명확인', '서명이미지', '작성자', '작성시각', '승인상태', '수정자', '수정시각', '기록ID']];
    list.forEach(function (r) { rows.push([r.date, r.siteCode, r.siteName, r.title, r.risk, r.measures, r.ppe, r.attendees, r.attendeeNames, r.signConfirm, r.signImage ? '첨부(서명)' : '', r.createdBy, r.createdAt, r.status, r.editor, r.editedAt, r.id]); });
    return rows;
  }
  function siteSumExportRows(res) {
    var rows = [['사업장코드', '사업장명', '출근(연인원)', '지각', '반경외', '장비대수', '장비건수', '작업건수', 'TBM건수']];
    res.siteRows.forEach(function (r) { rows.push([r.siteCode, r.siteName, r.att, r.late, r.outside, r.eqpQty, r.eqpCnt, r.work, r.tbm]); });
    return rows;
  }
  function empSumExportRows(res) {
    var rows = [['사번', '성명', '출근일수', '지각', '반경외', '총근무(분)', '평균근무(분)']];
    res.empRows.forEach(function (r) { rows.push([r.empNo, r.name, r.days, r.late, r.outside, r.totalMin, r.workDays ? Math.round(r.totalMin / r.workDays) : '']); });
    return rows;
  }

  function exportCsv(kind, f, data, res) {
    var rows, label;
    if (kind === 'attendance') { rows = attExportRows(res.attendance); label = '출퇴근'; }
    else if (kind === 'equipment') { rows = eqpExportRows(res.equipment); label = '장비투입'; }
    else if (kind === 'work') { rows = workExportRows(res.work); label = '금일작업'; }
    else if (kind === 'tbm') { rows = tbmExportRows(res.tbm); label = 'TBM일지'; }
    else { rows = siteSumExportRows(res); label = '사업장별요약'; }
    var name = exportBaseName(f, data, label) + '.csv';
    var text = GA.export.downloadCsv(name, rows);
    ui.toast('CSV를 만들었습니다 · ' + name + ' (' + (rows.length - 1) + '행, UTF-8 BOM)', 'ok', 3500);
    return text;
  }
  function exportXlsx(f, data, res) {
    var ct = criteriaText(data, f);
    var k = res.kpi;
    var summaryRows = [
      ['제너텍 통합 출퇴근·현장일지 집계 요약'],
      ['조회 기간', ct.periodTxt],
      ['사업장', ct.siteTxt],
      ['명단', ct.empTxt],
      ['생성 시각 (서버 기준)', GA.clock.synced() ? U.kstDateTime(GA.clock.now()) : U.kstDateTime(new Date())],
      [],
      ['지표', '값'],
      ['출근 연인원(명)', k.att],
      ['출근 고유 인원(명)', k.unique],
      ['지각(건)', k.late],
      ['반경외(건)', k.outside],
      ['장비 대수 합계(대)', k.eqpQty],
      ['장비 등록(건)', k.eqpCnt],
      ['금일작업(건)', k.workCnt],
      ['TBM 일지(건)', k.tbmCnt],
      ['TBM 작성률(%)', k.tbmRate],
      ['TBM 작성 사업장·일자 / 출근 사업장·일자', k.covered + ' / ' + k.targetCount]
    ];
    var sheets = [
      { name: '요약', rows: summaryRows, widths: [30, 42] },
      { name: '사업장별 요약', rows: siteSumExportRows(res), widths: [12, 22, 14, 8, 8, 10, 10, 10, 10] },
      { name: '직원별 요약', rows: empSumExportRows(res), widths: [10, 14, 10, 8, 8, 12, 12] },
      { name: '출퇴근', rows: attExportRows(res.attendance), widths: [11, 9, 10, 11, 18, 19, 10, 13, 11, 9, 18, 19, 10, 13, 9, 18, 8, 9, 10, 10, 18, 18] },
      { name: '장비투입', rows: eqpExportRows(res.equipment), widths: [11, 11, 18, 18, 12, 6, 14, 10, 10, 24, 9, 10, 18, 10, 18, 18] },
      { name: '금일작업', rows: workExportRows(res.work), widths: [11, 11, 18, 18, 16, 36, 8, 28, 24, 9, 10, 18, 10, 18, 18] },
      { name: 'TBM일지', rows: tbmExportRows(res.tbm), widths: [11, 11, 18, 20, 36, 36, 24, 8, 22, 9, 12, 10, 18, 9, 10, 18, 18] }
    ];
    var name = exportBaseName(f, data, '현장일지_집계') + '.xlsx';
    GA.export.downloadXlsx(name, sheets);
    ui.toast('엑셀(XLSX) 파일을 만들었습니다 · ' + name + ' (7개 시트)', 'ok', 3500);
    return name;
  }

  /* ---------- 인쇄용 리포트 ---------- */
  function escTbl(rows, header) {
    return '<table>' + rows.map(function (row, i) {
      var tag = i === 0 ? 'th' : 'td';
      return '<tr>' + row.map(function (c) { return '<' + tag + '>' + esc(c == null ? '' : c) + '</' + tag + '>'; }).join('') + '</tr>';
    }).join('') + '</table>';
  }
  function buildPrintHtml(f, data, res) {
    var ct = criteriaText(data, f), k = res.kpi;
    var gen = GA.clock.synced() ? U.kstDateTime(GA.clock.now()) : U.kstDateTime(new Date());
    var html = '<h1>제너텍 통합 출퇴근·현장일지 — 집계 리포트</h1>' +
      '<div class="pr-meta">조회 기간: ' + esc(ct.periodTxt) + ' · 사업장: ' + esc(ct.siteTxt) + ' · 명단: ' + esc(ct.empTxt) + ' · 출력 시각(서버 기준): ' + esc(gen) + '</div>' +
      '<div class="pr-kpis">' +
        '<div class="pr-kpi">출근 연인원<b>' + k.att + '명</b>고유 ' + k.unique + '명</div>' +
        '<div class="pr-kpi">지각<b>' + k.late + '건</b></div>' +
        '<div class="pr-kpi">반경외<b>' + k.outside + '건</b></div>' +
        '<div class="pr-kpi">장비 대수<b>' + k.eqpQty + '대</b></div>' +
        '<div class="pr-kpi">작업건수<b>' + k.workCnt + '건</b></div>' +
        '<div class="pr-kpi">TBM 작성률<b>' + k.tbmRate + '%</b>' + k.covered + '/' + k.targetCount + '</div>' +
      '</div>' +
      '<h2>사업장별 요약</h2>' + escTbl(siteSumExportRows(res)) +
      '<h2>직원별 요약</h2>' + escTbl(empSumExportRows(res)) +
      '<h2>출퇴근 상세 (' + res.attendance.length + '건)</h2>' + escTbl(attExportRows(res.attendance).map(function (r) { return r.slice(0, 21); })) +
      '<h2>장비투입 상세 (' + res.equipment.length + '건)</h2>' + escTbl(eqpExportRows(res.equipment).map(function (r) { return r.slice(0, 12); })) +
      '<h2>금일작업 상세 (' + res.work.length + '건)</h2>' + escTbl(workExportRows(res.work).map(function (r) { return r.slice(0, 10); })) +
      '<h2>TBM 일지 상세 (' + res.tbm.length + '건)</h2>' + escTbl(tbmExportRows(res.tbm).map(function (r) { return r.slice(0, 10); }));
    return html;
  }
  var printBound = false;
  function openPrint(f, data, res) {
    var area = document.getElementById('printArea');
    area.innerHTML = buildPrintHtml(f, data, res);
    if (!printBound) {
      printBound = true;
      root.addEventListener('afterprint', function () { document.body.classList.remove('print-mode'); });
    }
    document.body.classList.add('print-mode');
    try { root.print(); } catch (e) {}
    setTimeout(function () { document.body.classList.remove('print-mode'); }, 800);
    ui.toast('인쇄 창을 열었습니다. 용지는 A4 가로를 권장합니다.', 'ok', 3000);
  }
  GA.adminUtil.computeReport = computeReport;
  GA.adminUtil.buildPrintHtml = function () { return buildPrintHtml(S.report.criteria, S.report.data, S.report.result); };
  GA.adminUtil.exportXlsx = function () { return exportXlsx(S.report.criteria, S.report.data, S.report.result); };
  GA.adminUtil.exportCsv = function (kind) { return exportCsv(kind, S.report.criteria, S.report.data, S.report.result); };
  GA.adminUtil.openChangePinModal = openChangePinModal;

  /* 로그인·로그아웃 시 화면 필터/캐시 상태 초기화 (다른 역할의 세션과 섞이지 않게) */
  GA.resetUiState = function () {
    S.dash.siteCode = 'ALL';
    S.rec.type = 'attendance'; S.rec.siteCode = 'ALL'; S.rec.period = 'month'; S.rec.from = ''; S.rec.to = ''; S.rec.q = ''; S.rec.data = null;
    S.audit = { from: '', to: '', q: '', actionType: '' };
    S.report = { siteCode: 'ALL', empNo: 'ALL', period: 'month', from: '', to: '', data: null, result: null, criteria: null };
    S.emps = null;
  };

  /* ============================================================
     관리 허브 / 설정
  ============================================================ */
  function renderManage(host) {
    host.innerHTML =
      '<div class="page-head"><div><h1>관리</h1><div class="sub">사업장·직원·감사로그를 관리합니다. PC에서는 왼쪽 메뉴로 바로 갈 수 있습니다.</div></div></div>' +
      '<div class="menu-list">' +
        '<a class="menu-item" href="#/admin/sites"><span class="mi">' + icon('building') + '</span><span class="mt"><b>사업장 관리</b><span>본사·공장·지사·현장 최대 50곳 · 좌표·허용 반경·반경외 정책</span></span><span class="arrow">›</span></a>' +
        '<a class="menu-item" href="#/admin/employees"><span class="mi">' + icon('users') + '</span><span class="mt"><b>직원 관리</b><span>사번·PIN·권한·허용 사업장·기기 초기화</span></span><span class="arrow">›</span></a>' +
        '<a class="menu-item" href="#/admin/audit"><span class="mi">' + icon('shield') + '</span><span class="mt"><b>감사로그</b><span>관리자 수정·삭제·승인·기기/PIN 변경 영구 보존</span></span><span class="arrow">›</span></a>' +
      '</div>' +
      '<div class="card card-pad mt-12"><div class="row between"><span class="small muted">권한 안내</span><span class="badge badge-navy">관리자 모드</span></div>' +
        '<div class="small mt-8" style="line-height:1.6">관리자만 사업장·직원 관리, 4대 기록 수정·삭제·승인, 감사로그 열람, 집계·다운로드를 할 수 있습니다. 모든 수정·삭제는 <b>이전값 → 변경값·사유·수정자·서버시각</b>이 감사로그에 남습니다.</div></div>';
  }

  function openChangePinModal() {
    ui.openModal({
      title: '내 PIN 변경', sub: '숫자 4~6자리', narrow: true,
      body:
        '<div class="field"><label for="acCur">현재 PIN</label><input class="input" id="acCur" type="password" inputmode="numeric" maxlength="6"></div>' +
        '<div class="field"><label for="acNew">새 PIN</label><input class="input" id="acNew" type="password" inputmode="numeric" maxlength="6"></div>' +
        '<div class="field"><label for="acNew2">새 PIN 확인</label><input class="input" id="acNew2" type="password" inputmode="numeric" maxlength="6"></div>' +
        AU.errBoxHtml(),
      footer: '<button type="button" class="btn btn-soft" data-modal-close>취소</button><button type="button" class="btn btn-primary" id="acSave">변경</button>',
      onMount: function (modal) {
        ['acCur', 'acNew', 'acNew2'].forEach(function (id) { var el = modal.querySelector('#' + id); el.addEventListener('input', function () { el.value = el.value.replace(/\D/g, '').slice(0, 6); }); });
        modal.querySelector('#acSave').addEventListener('click', async function () {
          var cur = modal.querySelector('#acCur').value, np = modal.querySelector('#acNew').value, np2 = modal.querySelector('#acNew2').value;
          if (!/^\d{4,6}$/.test(np)) return AU.modalError(modal, '새 PIN은 숫자 4~6자리여야 합니다.');
          if (np !== np2) return AU.modalError(modal, '새 PIN 확인이 일치하지 않습니다.');
          ui.setBusy(this, true, '변경 중…');
          try { await GA.api.call('changePin', { currentPin: cur, newPin: np }); ui.closeModal(); ui.toast('PIN을 변경했습니다.', 'ok'); }
          catch (e) { ui.setBusy(this, false); AU.modalError(modal, e.message); }
        });
      }
    });
  }

  function renderSettings(host) {
    var me = GA.state.user, s = GA.settings.get(), isDemo = s.mode === 'demo';
    var url = s.apiUrl ? s.apiUrl.replace(/^(https?:\/\/[^\/]+\/).*/, '$1…').slice(0, 48) : '미설정';
    host.innerHTML =
      '<div class="page-head"><div><h1>설정</h1><div class="sub">서버 연결·계정·보안 설정</div></div></div>' +
      '<div class="card"><div class="card-head"><h3>내 계정</h3><span class="badge badge-navy">관리자</span></div><div class="card-body"><div class="rec-meta">' +
        '<div class="m"><span>성명</span><b>' + esc(me.name) + '</b></div><div class="m"><span>사번</span><b class="mono">' + esc(me.empNo) + '</b></div>' +
        '<div class="m"><span>직책</span><b>' + esc(me.position || '-') + '</b></div><div class="m"><span>이 기기</span><b class="mono small">' + esc(GA.device.getId()) + '</b></div>' +
      '</div></div></div>' +

      '<div class="card"><div class="card-head"><h3>서버 연결</h3><span class="badge ' + (isDemo ? 'badge-gold' : 'badge-ok') + '">' + (isDemo ? '즉시 체험(데모) 모드' : '실연동 모드') + '</span></div><div class="card-body">' +
        (isDemo
          ? '<div class="small" style="line-height:1.6">지금은 이 브라우저 안에서만 작동하는 <b>데모 모드</b>입니다. 가상 사업장 8곳·가상 직원 6명 데이터로 모든 기능을 체험할 수 있고, 입력한 내용은 이 브라우저에만 저장됩니다.</div>'
          : '<div class="small" style="line-height:1.6">Google Apps Script 웹앱과 연결된 <b>실연동 모드</b>입니다. 기록은 구글 스프레드시트 7개 시트에 저장되고 사진은 구글 드라이브에 저장됩니다.<br><span class="muted mono">' + esc(url) + '</span></div>') +
        '<div class="btn-row mt-12"><button type="button" class="btn btn-soft" id="stServer">' + icon('wifi') + ' 서버 연결 설정</button>' +
        '<button type="button" class="btn btn-soft" id="stPing">' + icon('refresh') + ' 서버 응답 확인</button></div>' +
        '<div class="alert hidden mt-8" id="stPingRes"></div>' +
      '</div></div>' +

      '<div class="card"><div class="card-head"><h3>허위 출퇴근 방지 장치</h3></div><div class="card-body">' +
        '<div class="review-list">' +
        ['<b>서버 시각 강제 기록</b> — 휴대폰 시계를 쓰지 않고 서버 시각(Asia/Seoul)만 저장합니다.',
          '<b>GPS 반경 검증(하버사인)</b> — 사업장 좌표·허용 반경과의 거리를 서버에서 다시 계산합니다. 반경 밖은 [경고] 또는 [차단].',
          '<b>1인 1기기 바인딩</b> — 첫 출근 기기를 직원에게 묶고, 다른 기기에서 출근하면 차단·감사로그 기록. 초기화는 관리자만.',
          '<b>현장 사진·셀카 증빙</b> — 휴대폰 카메라로 촬영한 사진을 함께 저장합니다.',
          '<b>중복·역순 차단</b> — 같은 날 중복 출근, 출근 없는 퇴근, 중복 퇴근을 서버에서 거부합니다.',
          '<b>불변 감사로그</b> — 관리자 수정·삭제 시 이전값·변경값·사유·수정자·서버시각을 영구 기록합니다.'].map(function (t) { return '<div class="row" style="align-items:flex-start;gap:8px;padding:6px 0"><span style="color:var(--ok);flex:0 0 18px">' + icon('checkCircle', 'style="width:18px;height:18px"') + '</span><span class="small" style="line-height:1.55">' + t + '</span></div>'; }).join('') +
        '</div></div></div>' +

      '<div class="card"><div class="card-head"><h3>계정·화면·데이터</h3></div><div class="card-body menu-list">' +
        '<button type="button" class="menu-item" id="stPin" style="width:100%;text-align:left"><span class="mi">' + icon('key') + '</span><span class="mt"><b>내 PIN 변경</b><span>관리자 PIN을 새로 정합니다</span></span><span class="arrow">›</span></button>' +
        '<button type="button" class="menu-item" id="stTheme" style="width:100%;text-align:left"><span class="mi">' + icon('sun') + '</span><span class="mt"><b>화면 테마 전환</b><span>현재 ' + (document.documentElement.dataset.theme === 'dark' ? '다크' : '라이트') + ' 모드</span></span><span class="arrow">›</span></button>' +
        (isDemo ? '<button type="button" class="menu-item" id="stResetDemo" style="width:100%;text-align:left"><span class="mi" style="background:var(--danger)">' + icon('refresh') + '</span><span class="mt"><b>데모 데이터 초기화</b><span>가상 데이터를 처음 상태로 되돌립니다 (이 브라우저만)</span></span><span class="arrow">›</span></button>' : '') +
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
    document.getElementById('stPin').addEventListener('click', openChangePinModal);
    document.getElementById('stTheme').addEventListener('click', function () { GA.toggleTheme(); renderSettings(host); });
    document.getElementById('stLogout').addEventListener('click', function () { GA.logout(); });
    var resetBtn = document.getElementById('stResetDemo');
    if (resetBtn) resetBtn.addEventListener('click', async function () {
      var cf = await ui.confirm({ title: '데모 데이터 초기화', danger: true, confirmText: '초기화', requireReason: false, message: '이 브라우저의 데모 데이터를 처음 상태로 되돌립니다.\n체험 중 입력한 출퇴근·장비·작업·TBM 기록이 모두 사라집니다. (실제 서버 데이터는 영향 없음)' });
      if (!cf.ok) return;
      try { await GA.api.call('resetDemo', {}); ui.closeModal(); ui.toast('데모 데이터를 초기화했습니다. 다시 로그인해 주세요.', 'ok'); GA.session.clear(); GA.state.user = null; GA.onAuthExpired('데모 데이터를 초기화했습니다. 다시 로그인해 주세요.'); }
      catch (e) { ui.toast(e.message, 'error'); }
    });
  }

  GA.admin.views.sites = function (host) { return renderSites(host); };
  GA.admin.views.employees = function (host) { return renderEmployees(host); };
  GA.admin.views.audit = function (host) { return renderAudit(host); };
  GA.admin.views.report = function (host) { return renderReport(host); };
  GA.admin.views.manage = function (host) { return renderManage(host); };
  GA.admin.views.settings = function (host) { return renderSettings(host); };
})(window);
