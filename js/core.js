/* core.js — 공통 유틸, 설정/세션/기기, API 파사드, 서버시계, CSV/XLSX 내보내기 */
(function (root) {
  'use strict';
  var GA = root.GA = root.GA || {};
  var KST_MS = 9 * 60 * 60 * 1000;

  function pad(n, len) { n = String(n); while (n.length < (len || 2)) n = '0' + n; return n; }

  /* ---------- KST 시간 ---------- */
  function kstShift(date) { return new Date((date ? date.getTime() : Date.now()) + KST_MS); }
  function kstDate(date) {
    var d = kstShift(date);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function kstTime(date) {
    var d = kstShift(date);
    return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds());
  }
  function kstDateTime(date) { return kstDate(date) + ' ' + kstTime(date); }
  function kstHHMM(date) { return kstTime(date).slice(0, 5); }
  function kstDow(date) { return kstShift(date).getUTCDay(); }
  function kstAddDays(dateStr, n) {
    var p = dateStr.split('-').map(Number);
    var t = Date.UTC(p[0], p[1] - 1, p[2]) + n * 86400000;
    var d = new Date(t);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function parseKst(s) {
    // 'YYYY-MM-DD HH:mm[:ss]' 또는 'YYYY-MM-DD'
    if (!s) return null;
    var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (!m) return null;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - KST_MS);
  }
  function fmtDateKR(dateStr) {
    if (!dateStr) return '';
    var p = String(dateStr).slice(0, 10).split('-');
    if (p.length !== 3) return dateStr;
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    var dow = ['일', '월', '화', '수', '목', '금', '토'][d.getUTCDay()];
    return (+p[1]) + '월 ' + (+p[2]) + '일 (' + dow + ')';
  }
  function fmtTimeHM(s) { return s ? String(s).slice(11, 16) : ''; }
  function fmtDateTimeShort(s) {
    if (!s) return '';
    var d = String(s);
    return d.slice(5, 10).replace('-', '.') + ' ' + d.slice(11, 16);
  }
  function hmToMin(hm) {
    var m = String(hm || '').match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    return (+m[1]) * 60 + (+m[2]);
  }
  function timeToMin(s) { return hmToMin(String(s || '').slice(11, 16)); }
  function workMinutes(inTime, outTime) {
    var a = timeToMin(inTime), b = timeToMin(outTime);
    if (a == null || b == null) return null;
    var diff = b - a;
    if (diff < 0) diff += 1440; // 자정 넘김 보정
    return diff;
  }
  function fmtDur(min) {
    if (min == null) return '-';
    var h = Math.floor(min / 60), m = min % 60;
    if (h > 0) return h + '시간 ' + (m ? m + '분' : '').trim();
    return m + '분';
  }

  /* ---------- 문자열/숫자 ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(v, def) { var n = Number(v); return isFinite(n) ? n : (def == null ? 0 : def); }
  function fmtNum(n) { return (Math.round(n * 10) / 10).toLocaleString('ko-KR'); }
  function uid(prefix) {
    var a = new Uint8Array(4);
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(a);
    else for (var i = 0; i < 4; i++) a[i] = Math.floor(Math.random() * 256);
    var hex = Array.prototype.map.call(a, function (x) { return pad(x.toString(16), 2); }).join('').toUpperCase();
    return (prefix || 'ID') + '-' + hex.slice(0, 2) + hex.slice(2, 4) + '-' + hex.slice(4, 8);
  }

  /* ---------- Haversine (서버와 동일 공식) ---------- */
  function haversine(lat1, lng1, lat2, lng2) {
    var R = 6371000;
    var rad = Math.PI / 180;
    var dLat = (lat2 - lat1) * rad;
    var dLng = (lng2 - lng1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function validCoord(lat, lng) {
    lat = Number(lat); lng = Number(lng);
    return isFinite(lat) && isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
  }
  // 위치 판정: 반환 {dist, verdict: '정상'|'반경외(경고)'|'반경외(차단)'}
  function judgePosition(site, lat, lng) {
    var dist = haversine(Number(site.lat), Number(site.lng), Number(lat), Number(lng));
    var d = Math.round(dist);
    if (dist <= Number(site.radius)) return { dist: d, verdict: '정상' };
    return { dist: d, verdict: site.outPolicy === '차단' ? '반경외(차단)' : '반경외(경고)' };
  }

  /* ---------- localStorage 래퍼 ---------- */
  function lsGet(key, def) {
    try { var raw = root.localStorage.getItem(key); return raw ? JSON.parse(raw) : def; } catch (e) { return def; }
  }
  function lsSet(key, val) {
    try { root.localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
  }
  function lsDel(key) { try { root.localStorage.removeItem(key); } catch (e) {} }

  /* ---------- Settings ---------- */
  var SETTINGS_KEY = 'gt_att_settings_v1';
  GA.settings = {
    get: function () {
      var s = lsGet(SETTINGS_KEY, null) || {};
      return {
        mode: s.mode === 'live' ? 'live' : 'demo',
        apiUrl: typeof s.apiUrl === 'string' ? s.apiUrl : ''
      };
    },
    set: function (patch) {
      var cur = GA.settings.get();
      var next = { mode: cur.mode, apiUrl: cur.apiUrl };
      if (patch && patch.mode) next.mode = patch.mode === 'live' ? 'live' : 'demo';
      if (patch && typeof patch.apiUrl === 'string') next.apiUrl = patch.apiUrl.trim();
      lsSet(SETTINGS_KEY, next);
      return next;
    }
  };

  /* ---------- Session ---------- */
  var SESSION_KEY = 'gt_att_session_v1';
  GA.session = {
    get: function () {
      var s = lsGet(SESSION_KEY, null);
      if (!s || !s.token) return null;
      if (s.mode !== GA.settings.get().mode) return null;
      return s;
    },
    set: function (s) { lsSet(SESSION_KEY, s); },
    clear: function () { lsDel(SESSION_KEY); },
    isAdmin: function () { var s = GA.session.get(); return !!(s && s.user && s.user.role === 'ADMIN'); }
  };

  /* ---------- Device token (1인 1기기) ---------- */
  var DEVICE_KEY = 'gt_att_device_id';
  GA.device = {
    getId: function () {
      var id = null;
      try { id = root.localStorage.getItem(DEVICE_KEY); } catch (e) {}
      if (!id || !/^DEV-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(id)) {
        var a = new Uint8Array(6);
        if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(a);
        else for (var i = 0; i < 6; i++) a[i] = Math.floor(Math.random() * 256);
        var hex = Array.prototype.map.call(a, function (x) { return pad(x.toString(16), 2); }).join('').toUpperCase();
        id = 'DEV-' + hex.slice(0, 4) + '-' + hex.slice(4, 8) + '-' + hex.slice(8, 12);
        try { root.localStorage.setItem(DEVICE_KEY, id); } catch (e) {}
      }
      return id;
    },
    short: function (id) {
      if (!id) return '-';
      id = String(id);
      return id.length > 14 ? id.slice(0, 8) + '…' + id.slice(-4) : id;
    }
  };

  /* ---------- 서버 시계 ---------- */
  var offsetMs = 0, synced = false;
  GA.clock = {
    sync: function (serverTimeStr) {
      var d = parseKst(serverTimeStr);
      if (!d) return;
      // 서버 시각은 초 단위 문자열이므로 1초 이내 오차는 무시
      offsetMs = d.getTime() - Date.now();
      synced = true;
    },
    now: function () { return new Date(Date.now() + offsetMs); },
    nowStr: function () { return kstDateTime(GA.clock.now()); },
    dateStr: function () { return kstDate(GA.clock.now()); },
    timeStr: function () { return kstTime(GA.clock.now()); },
    hm: function () { return kstHHMM(GA.clock.now()); },
    synced: function () { return synced; },
    reset: function () { offsetMs = 0; synced = false; }
  };

  /* ---------- API 파사드 ---------- */
  GA.api = {
    call: async function (action, payload) {
      var mode = GA.settings.get().mode;
      var sess = GA.session.get();
      var token = sess ? sess.token : null;
      var res;
      try {
        if (mode === 'live') res = await GA.live.call(action, payload || {}, token);
        else res = await GA.demo.call(action, payload || {}, token);
      } catch (e) {
        if (e && e.code) throw e;
        var err0 = new Error('서버에 연결하지 못했습니다. 인터넷 연결과 서버 주소를 확인해 주세요.');
        err0.code = 'NETWORK_ERROR';
        throw err0;
      }
      if (res && res.serverTime) GA.clock.sync(res.serverTime);
      if (!res || res.ok !== true) {
        var info = (res && res.error) || {};
        var err = new Error(info.message || '요청을 처리하지 못했습니다.');
        err.code = info.code || 'ERROR';
        if (err.code === 'AUTH_EXPIRED' || err.code === 'AUTH_REQUIRED') {
          if (token) { GA.session.clear(); if (typeof GA.onAuthExpired === 'function') GA.onAuthExpired(err.message); }
        }
        throw err;
      }
      return res.data;
    }
  };

  /* ---------- CSV ---------- */
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function toCsv(rows) {
    return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
  }
  function safeFileName(name) { return String(name).replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim(); }
  function downloadBlob(filename, blob) {
    var url = root.URL.createObjectURL(blob);
    var a = root.document.createElement('a');
    a.href = url; a.download = safeFileName(filename); a.style.display = 'none';
    root.document.body.appendChild(a);
    a.click();
    setTimeout(function () { try { root.document.body.removeChild(a); root.URL.revokeObjectURL(url); } catch (e) {} }, 1500);
  }
  function downloadCsv(filename, rows) {
    var text = '\uFEFF' + toCsv(rows);
    downloadBlob(filename, new Blob([text], { type: 'text/csv;charset=utf-8' }));
    return text;
  }

  /* ---------- XLSX (무압축 ZIP + 최소 OOXML) ---------- */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(str) { return new TextEncoder().encode(str); }
  function zipStore(files) {
    var parts = [], central = [], offset = 0;
    var now = new Date();
    var dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
    var dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
    files.forEach(function (f) {
      var name = utf8(f.name), data = f.data, crc = crc32(data);
      var lh = new Uint8Array(30 + name.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true); dv.setUint16(10, dosTime, true); dv.setUint16(12, dosDate, true);
      dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true);
      dv.setUint16(26, name.length, true); dv.setUint16(28, 0, true);
      lh.set(name, 30);
      parts.push(lh, data);
      var ch = new Uint8Array(46 + name.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    var cdSize = central.reduce(function (s, c) { return s + c.length; }, 0);
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);
    return new Blob(parts.concat(central, [eocd]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function xmlEsc(s) {
    return String(s == null ? '' : s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function colName(i) {
    var s = ''; i = i + 1;
    while (i > 0) { var r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  function sheetXml(rows, widths) {
    var out = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
    if (widths && widths.length) {
      out += '<cols>';
      widths.forEach(function (w, i) { out += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; });
      out += '</cols>';
    }
    out += '<sheetData>';
    (rows || []).forEach(function (row, ri) {
      out += '<row r="' + (ri + 1) + '">';
      (row || []).forEach(function (val, ci) {
        var ref = colName(ci) + (ri + 1);
        var style = ri === 0 ? ' s="1"' : '';
        if (val == null || val === '') { return; }
        if (typeof val === 'number' && isFinite(val)) {
          out += '<c r="' + ref + '"' + style + '><v>' + val + '</v></c>';
        } else {
          out += '<c r="' + ref + '" t="inlineStr"' + style + '><is><t xml:space="preserve">' + xmlEsc(val) + '</t></is></c>';
        }
      });
      out += '</row>';
    });
    out += '</sheetData></worksheet>';
    return out;
  }
  function uniqueSheetNames(names) {
    var used = {};
    return names.map(function (n, i) {
      var base = String(n || ('시트' + (i + 1))).replace(/[\[\]\:\*\?\/\\]/g, ' ').trim().slice(0, 31) || ('시트' + (i + 1));
      var name = base, k = 2;
      while (used[name]) { var suffix = ' (' + k + ')'; name = base.slice(0, 31 - suffix.length) + suffix; k++; }
      used[name] = true;
      return name;
    });
  }
  function buildXlsx(sheets) {
    var names = uniqueSheetNames(sheets.map(function (s) { return s.name; }));
    var files = [];
    var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
    var wbSheets = '', wbRels = '', wbRelList = '';
    sheets.forEach(function (s, i) {
      var idx = i + 1;
      ct += '<Override PartName="/xl/worksheets/sheet' + idx + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      wbSheets += '<sheet name="' + xmlEsc(names[i]) + '" sheetId="' + idx + '" r:id="rId' + idx + '"/>';
      wbRelList += '<Relationship Id="rId' + idx + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + idx + '.xml"/>';
      files.push({ name: 'xl/worksheets/sheet' + idx + '.xml', data: utf8(sheetXml(s.rows, s.widths)) });
    });
    ct += '</Types>';
    var stylesRelId = sheets.length + 1;
    wbRelList += '<Relationship Id="rId' + stylesRelId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';
    var workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets>' + wbSheets + '</sheets></workbook>';
    var wbRelsXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + wbRelList + '</Relationships>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2"><font><sz val="11"/><name val="Malgun Gothic"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Malgun Gothic"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF0F2744"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>';
    files.unshift({ name: '[Content_Types].xml', data: utf8(ct) });
    files.push({ name: '_rels/.rels', data: utf8(rels) });
    files.push({ name: 'xl/workbook.xml', data: utf8(workbook) });
    files.push({ name: 'xl/_rels/workbook.xml.rels', data: utf8(wbRelsXml) });
    files.push({ name: 'xl/styles.xml', data: utf8(styles) });
    files.push({ name: 'docProps/core.xml', data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>제너텍 통합 출퇴근·현장일지</dc:title></cp:coreProperties>') });
    return zipStore(files);
  }
  function downloadXlsx(filename, sheets) {
    var blob = buildXlsx(sheets);
    downloadBlob(filename, blob);
    return blob;
  }

  /* ---------- 아이콘 ---------- */
  var ICONS = {
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    list: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4a3 3 0 016 0M9 10h6M9 14h6M9 18h4"/>',
    chart: '<path d="M3 20h18M6 16v-5M12 16V7M18 16v-8"/>',
    settings: '<path d="M4 6h8M16 6h4M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="14" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>',
    pin: '<path d="M12 22s7-6.2 7-12A7 7 0 005 10c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
    refresh: '<path d="M20 12a8 8 0 01-14.6 4.5M4 12a8 8 0 0114.6-4.5"/><path d="M19 4v4h-4M5 20v-4h4"/>',
    login: '<path d="M14 4h5v16h-5M10 8l4 4-4 4M14 12H3"/>',
    logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 9v5M12 17.5v.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>',
    print: '<path d="M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7z"/>',
    file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 15c2.6 0 4.5 1.3 5.5 4"/>',
    building: '<path d="M4 21V5l8-3v19M12 8h8v13M2 21h20M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2"/>',
    history: '<path d="M3 12a9 9 0 109-9 9 9 0 00-7 3.3M3 4v4h4M12 7v5l3 2"/>',
    tool: '<path d="M14 4l6 6-3 3-2-2-8 8-3-3 8-8-2-2z"/><path d="M15 5l4 4"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16.5 9"/>',
    xCircle: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l2 2M19 4l2 2"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M10 18.5h4"/>',
    wifi: '<path d="M2.5 9a15 15 0 0119 0M5.5 12.5a10 10 0 0113 0M8.5 16a5 5 0 017 0"/><circle cx="12" cy="19.5" r="1"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-8 9"/>'
  };
  GA.icon = function (name, extra) {
    var body = ICONS[name] || ICONS.info;
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra ? ' ' + extra : '') + '>' + body + '</svg>';
  };

  /* ---------- 역할(3단계 권한) ---------- */
  var ROLE_INFO = {
    ADMIN: { key: 'ADMIN', label: '본사 총괄관리자', short: '관리자', mode: '관리자 모드', section: 'admin', def: 'dashboard' },
    SITE_ADMIN: { key: 'SITE_ADMIN', label: '현장 관리자', short: '현장 관리자', mode: '현장 관리자 모드', section: 'site', def: 'dashboard' },
    WORKER: { key: 'WORKER', label: '근로자', short: '근로자', mode: '근로자 모드', section: 'worker', def: 'home' }
  };
  GA.role = {
    normalize: function (r) { return ROLE_INFO[r] ? r : 'WORKER'; },
    info: function (r) { return ROLE_INFO[GA.role.normalize(r)]; },
    label: function (r) { return ROLE_INFO[GA.role.normalize(r)].label; },
    isAdmin: function (r) { return r === 'ADMIN'; },
    isSiteAdmin: function (r) { return r === 'SITE_ADMIN'; },
    isManager: function (r) { return r === 'ADMIN' || r === 'SITE_ADMIN'; },
    section: function (r) { return ROLE_INFO[GA.role.normalize(r)].section; },
    homeHash: function (r) { var i = ROLE_INFO[GA.role.normalize(r)]; return '#/' + i.section + '/' + i.def; },
    of: function () { var u = (GA.state && GA.state.user) || null; return u ? GA.role.normalize(u.role) : 'WORKER'; }
  };

  /* ---------- 노출 ---------- */
  GA.util = {
    pad: pad, kstDate: kstDate, kstTime: kstTime, kstDateTime: kstDateTime, kstHHMM: kstHHMM, kstDow: kstDow,
    kstAddDays: kstAddDays, parseKst: parseKst, fmtDateKR: fmtDateKR, fmtTimeHM: fmtTimeHM, fmtDateTimeShort: fmtDateTimeShort,
    hmToMin: hmToMin, timeToMin: timeToMin, workMinutes: workMinutes, fmtDur: fmtDur,
    esc: esc, num: num, fmtNum: fmtNum, uid: uid, haversine: haversine, validCoord: validCoord, judgePosition: judgePosition,
    lsGet: lsGet, lsSet: lsSet, lsDel: lsDel, csvCell: csvCell, toCsv: toCsv, safeFileName: safeFileName
  };
  GA.export = {
    toCsv: toCsv, downloadCsv: downloadCsv, buildXlsx: buildXlsx, downloadXlsx: downloadXlsx, downloadBlob: downloadBlob, crc32: crc32
  };
})(typeof window !== 'undefined' ? window : globalThis);
