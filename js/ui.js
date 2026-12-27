/* ui.js — 공통 UI 조각: 토스트, 모달, 확인창, 사진 압축, 위치, 서명패드, 배지 */
(function (root) {
  'use strict';
  var GA = root.GA, U = GA.util, esc = U.esc;

  function h(html) { var t = document.createElement('template'); t.innerHTML = String(html).trim(); return t.content.firstElementChild; }

  /* ---------- toast ---------- */
  function toast(msg, kind, ms) {
    var rootEl = document.getElementById('toastRoot');
    if (!rootEl) return;
    var el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.setAttribute('role', 'status');
    el.textContent = String(msg == null ? '' : msg);
    rootEl.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .25s'; el.style.opacity = '0';
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, ms || 3000);
  }

  /* ---------- modal ---------- */
  var modalState = null;
  function openModal(opts) {
    opts = opts || {};
    closeModal();
    var rootEl = document.getElementById('modalRoot');
    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    var cls = 'modal' + (opts.wide ? ' wide' : '') + (opts.narrow ? ' narrow' : '');
    backdrop.innerHTML =
      '<div class="' + cls + '" role="dialog" aria-modal="true" aria-label="' + esc(opts.title || '') + '">' +
        '<div class="modal-head"><div><h2>' + esc(opts.title || '') + '</h2>' + (opts.sub ? '<div class="sub">' + esc(opts.sub) + '</div>' : '') + '</div>' +
        '<button type="button" class="modal-close" data-modal-close aria-label="닫기">' + GA.icon('x') + '</button></div>' +
        '<div class="modal-body">' + (typeof opts.body === 'string' ? opts.body : '') + '</div>' +
        (opts.footer ? '<div class="modal-foot">' + opts.footer + '</div>' : '') +
      '</div>';
    var modal = backdrop.querySelector('.modal');
    var body = backdrop.querySelector('.modal-body');
    if (opts.body && typeof opts.body !== 'string') body.appendChild(opts.body);
    rootEl.appendChild(backdrop);
    document.body.style.overflow = 'hidden';
    // 입력을 고치기 시작하면 이전 오류 안내를 숨긴다
    function hideModalErr() { var e = body.querySelector('.modal-err'); if (e) e.classList.add('hidden'); }
    body.addEventListener('input', hideModalErr);
    body.addEventListener('change', hideModalErr);
    backdrop.addEventListener('mousedown', function (e) {
      if (e.target === backdrop && !opts.locked) closeModal();
    });
    backdrop.addEventListener('click', function (e) {
      var c = e.target.closest ? e.target.closest('[data-modal-close]') : null;
      if (c && !opts.locked) closeModal();
    });
    modalState = { backdrop: backdrop, opts: opts };
    if (typeof opts.onMount === 'function') opts.onMount(modal, body);
    // 첫 입력칸 포커스 (모바일 키보드가 화면을 가리지 않게 자동 포커스는 생략)
    return modalState;
  }
  function closeModal() {
    if (!modalState) return;
    var st = modalState; modalState = null;
    try { if (st.backdrop && st.backdrop.parentNode) st.backdrop.parentNode.removeChild(st.backdrop); } catch (e) {}
    document.body.style.overflow = '';
    if (typeof st.opts.onClose === 'function') { try { st.opts.onClose(); } catch (e) {} }
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modalState && !modalState.opts.locked) closeModal();
  });

  /* ---------- confirm / reason prompt ---------- */
  function confirm(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var reasonLabel = opts.reasonLabel || '사유';
      var reasonReq = opts.requireReason !== false;
      var reasonHtml = (opts.requireReason || opts.reasonLabel) ? (
        '<div class="field" style="margin-top:4px">' +
          '<label for="cfmReason">' + esc(reasonLabel) + (reasonReq ? '<span class="req">*</span>' : ' (선택)') + '</label>' +
          '<textarea class="input" id="cfmReason" maxlength="200" rows="2" placeholder="' + esc(opts.reasonPlaceholder || '감사로그에 기록됩니다. 사유를 입력해 주세요.') + '"></textarea>' +
        '</div>'
      ) : '';
      var resolved = false;
      var st = openModal({
        title: opts.title || '확인',
        sub: opts.sub || '',
        narrow: true,
        body: '<div class="small" style="line-height:1.6;white-space:pre-wrap">' + (opts.messageHtml || esc(opts.message || '')) + '</div>' + reasonHtml +
          '<div class="alert alert-danger mt-8 hidden" id="cfmErr">' + GA.icon('alert') + '<div></div></div>',
        footer: '<button type="button" class="btn btn-soft" data-modal-close>' + esc(opts.cancelText || '취소') + '</button>' +
          '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" id="cfmOk">' + esc(opts.confirmText || '확인') + '</button>',
        onMount: function (modal) {
          var okBtn = modal.querySelector('#cfmOk');
          var reasonEl = modal.querySelector('#cfmReason');
          var errEl = modal.querySelector('#cfmErr');
          if (reasonEl) setTimeout(function () { try { reasonEl.focus(); } catch (e) {} }, 60);
          okBtn.addEventListener('click', function () {
            var reason = reasonEl ? reasonEl.value.trim() : '';
            if (reasonEl && reasonReq && !reason) {
              errEl.classList.remove('hidden');
              errEl.querySelector('div').textContent = reasonLabel + '을(를) 입력해 주세요.';
              reasonEl.focus();
              return;
            }
            resolved = true;
            closeModal();
            resolve({ ok: true, reason: reason });
          });
        },
        onClose: function () { if (!resolved) resolve({ ok: false, reason: '' }); }
      });
      if (opts.onMount) opts.onMount(st.backdrop);
    });
  }

  /* ---------- 버튼 로딩 ---------- */
  function setBusy(btn, busy, busyText) {
    if (!btn) return;
    if (busy) {
      if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span>' + (busyText ? ' ' + esc(busyText) : '');
    } else {
      btn.disabled = false;
      if (btn.dataset.origHtml) { btn.innerHTML = btn.dataset.origHtml; delete btn.dataset.origHtml; }
    }
  }

  /* ---------- 사진 압축 ---------- */
  function readFileAsDataURL(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(new Error('파일을 읽지 못했습니다.')); };
      fr.readAsDataURL(file);
    });
  }
  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('사진을 해석하지 못했습니다.')); };
      img.src = src;
    });
  }
  async function compressImage(file, opts) {
    opts = opts || {};
    var maxSide = opts.maxSide || 960, quality = opts.quality || 0.68, maxChars = opts.maxChars || 320000;
    if (!file || !/^image\//.test(file.type)) throw new Error('이미지 파일만 첨부할 수 있습니다.');
    if (file.size > 25 * 1024 * 1024) throw new Error('사진 용량이 너무 큽니다(25MB 이하).');
    var dataUrl = await readFileAsDataURL(file);
    var img = await loadImage(dataUrl);
    var w = img.naturalWidth || img.width, hgt = img.naturalHeight || img.height;
    var scale = Math.min(1, maxSide / Math.max(w, hgt));
    var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(hgt * scale));
    var canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);
    var out = canvas.toDataURL('image/jpeg', quality);
    var q = quality;
    while (out.length > maxChars && q > 0.32) {
      q -= 0.1;
      var c2 = document.createElement('canvas');
      var s2 = q < 0.45 ? 0.72 : 0.86;
      c2.width = Math.max(1, Math.round(cw * s2)); c2.height = Math.max(1, Math.round(ch * s2));
      var x2 = c2.getContext('2d'); x2.fillStyle = '#fff'; x2.fillRect(0, 0, c2.width, c2.height);
      x2.drawImage(img, 0, 0, c2.width, c2.height);
      out = c2.toDataURL('image/jpeg', q);
    }
    if (out.length > maxChars) throw new Error('사진을 충분히 줄이지 못했습니다. 더 작은 사진으로 다시 시도해 주세요.');
    return out;
  }

  /* ---------- 위치 ---------- */
  function geoErrorMessage(err) {
    if (!err) return '위치를 가져오지 못했습니다.';
    if (err.code === 1) return '위치 권한이 거부되었습니다. 브라우저 설정에서 이 사이트의 위치 권한을 "허용"으로 바꿔 주세요.';
    if (err.code === 2) return '현재 위치를 확인할 수 없습니다. GPS·Wi-Fi가 켜져 있는지 확인해 주세요.';
    if (err.code === 3) return '위치 확인 시간이 초과되었습니다. 하늘이 보이는 곳에서 다시 시도해 주세요.';
    return '위치를 가져오지 못했습니다.';
  }
  function geo(opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      if (!root.navigator || !root.navigator.geolocation) {
        var e0 = new Error('이 브라우저에서는 위치 기능을 사용할 수 없습니다.'); e0.code = 'GPS_UNAVAILABLE'; reject(e0); return;
      }
      root.navigator.geolocation.getCurrentPosition(function (pos) {
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy != null ? Math.round(pos.coords.accuracy) : null });
      }, function (err) {
        var e = new Error(geoErrorMessage(err)); e.code = 'GPS_' + (err && err.code ? err.code : 'ERR'); reject(e);
      }, { enableHighAccuracy: true, timeout: opts.timeout || 10000, maximumAge: opts.maximumAge || 0 });
    });
  }

  /* ---------- 서명 패드 ---------- */
  function signaturePad(canvas) {
    var W = 480, H = 150;
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#122238'; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    var drawing = false, empty = true, last = null;
    function pos(e) {
      var r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
    }
    function down(e) {
      if (e.button !== undefined && e.pointerType === 'mouse' && e.button !== 0) return;
      drawing = true; last = pos(e); empty = false;
      try { canvas.setPointerCapture(e.pointerId); } catch (x) {}
      ctx.beginPath(); ctx.arc(last.x, last.y, 1.2, 0, Math.PI * 2); ctx.fillStyle = '#122238'; ctx.fill();
      e.preventDefault();
    }
    function move(e) {
      if (!drawing) return;
      var p = pos(e);
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      last = p; e.preventDefault();
    }
    function up() { drawing = false; last = null; }
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', up);
    return {
      isEmpty: function () { return empty; },
      clear: function () { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#122238'; ctx.strokeStyle = '#122238'; empty = true; },
      dataURL: function () {
        if (empty) return '';
        var c = document.createElement('canvas'); c.width = W; c.height = H;
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(canvas, 0, 0);
        return c.toDataURL('image/jpeg', 0.62);
      }
    };
  }

  /* ---------- 배지 ---------- */
  function posBadge(v) {
    if (!v) return '';
    if (v === '정상') return '<span class="badge badge-ok">' + GA.icon('check', 'style="width:11px;height:11px"') + ' 정상</span>';
    if (v === '반경외(차단)') return '<span class="badge badge-danger">반경외 차단</span>';
    if (v === '반경외(경고)') return '<span class="badge badge-warn">반경외 경고</span>';
    return '<span class="badge badge-muted">' + esc(v) + '</span>';
  }
  function statusBadge(s) {
    if (s === '승인') return '<span class="badge badge-ok">승인</span>';
    if (s === '반려') return '<span class="badge badge-danger">반려</span>';
    return '<span class="badge badge-info">승인대기</span>';
  }
  function deviceBadge(s) {
    if (!s) return '';
    if (s === '정상') return '';
    if (s === '신규등록') return '<span class="badge badge-gold">기기 신규등록</span>';
    if (s === '불일치') return '<span class="badge badge-danger">기기 불일치</span>';
    return '<span class="badge badge-muted">' + esc(s) + '</span>';
  }
  function lateBadge(late) {
    return late === '지각' ? '<span class="badge badge-warn">지각</span>' : '';
  }
  function roleBadge(role) {
    if (role === 'ADMIN') return '<span class="badge badge-navy">본사 관리자</span>';
    if (role === 'SITE_ADMIN') return '<span class="badge badge-gold">현장 관리자</span>';
    return '<span class="badge badge-muted">근로자</span>';
  }

  GA.ui = {
    h: h, toast: toast, openModal: openModal, closeModal: closeModal, confirm: confirm, setBusy: setBusy,
    compressImage: compressImage, geo: geo, signaturePad: signaturePad,
    posBadge: posBadge, statusBadge: statusBadge, deviceBadge: deviceBadge, lateBadge: lateBadge, roleBadge: roleBadge
  };
})(window);
