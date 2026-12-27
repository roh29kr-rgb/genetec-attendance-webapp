/* live-server.js — Google Apps Script 웹앱(backend/Code.gs)과 통신하는 실연동 클라이언트 */
(function (root) {
  'use strict';
  var GA = root.GA;

  function mkErr(code, message) { var e = new Error(message); e.code = code; return e; }

  function normalizeUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https:\/\//i.test(u)) {
      if (/^http:\/\//i.test(u)) throw mkErr('INVALID_URL', 'Apps Script 웹앱 주소는 https:// 로 시작해야 합니다.');
      u = 'https://' + u;
    }
    return u;
  }

  async function call(action, payload, token) {
    var url;
    try { url = normalizeUrl(GA.settings.get().apiUrl); } catch (e) { throw e; }
    if (!url) throw mkErr('NO_SERVER_URL', '실연동 서버 주소가 설정되지 않았습니다. [서버 연결 설정]에서 Apps Script 웹앱 URL을 입력해 주세요.');
    var body = JSON.stringify({ action: action, token: token || null, payload: payload || {}, v: 1 });
    var res;
    try {
      // Content-Type: text/plain → CORS 사전요청(preflight) 없이 전송되는 단순 요청 (Apps Script 웹앱 호환)
      res = await root.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: body,
        redirect: 'follow',
        cache: 'no-store'
      });
    } catch (e) {
      var en = mkErr('NETWORK_ERROR', '서버에 연결하지 못했습니다. 인터넷 연결과 웹앱 배포 주소를 확인해 주세요.');
      en.cause = e; throw en;
    }
    var text = await res.text();
    var json = null;
    try { json = JSON.parse(text); } catch (e2) {}
    if (!json) {
      if (/accounts\.google|signin|로그인/i.test(text) || res.redirected) {
        throw mkErr('DEPLOY_ACCESS', '웹앱이 로그인을 요구합니다. 배포 설정에서 [액세스: 모든 사용자]로 다시 배포해 주세요.');
      }
      throw mkErr('BAD_RESPONSE', '서버 응답을 해석하지 못했습니다. (HTTP ' + res.status + ') 웹앱 배포 설정을 확인해 주세요.');
    }
    return json;
  }

  /* 연결 테스트: POST fetch → 실패하면 JSONP(GET)로라도 응답 확인 */
  function jsonpPing(url) {
    return new Promise(function (resolve, reject) {
      var cbName = '__gaJsonp_' + Date.now() + '_' + Math.floor(Math.random() * 1e6);
      var script = root.document.createElement('script');
      var done = false;
      var timer = setTimeout(function () { finish(mkErr('TIMEOUT', '서버 응답이 없습니다. (12초 초과)')); }, 12000);
      function finish(err, data) {
        if (done) return; done = true;
        clearTimeout(timer);
        try { delete root[cbName]; } catch (e) { root[cbName] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
        if (err) reject(err); else resolve(data);
      }
      root[cbName] = function (data) { finish(null, data); };
      script.onerror = function () { finish(mkErr('JSONP_FAILED', '웹앱 주소에 연결하지 못했습니다.')); };
      script.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'callback=' + cbName + '&t=' + Date.now();
      root.document.head.appendChild(script);
    });
  }

  async function ping(urlRaw) {
    var url = normalizeUrl(urlRaw);
    if (!url) throw mkErr('INVALID_URL', '웹앱 URL을 입력해 주세요.');
    try {
      var res = await root.fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'ping', payload: {} }), redirect: 'follow', cache: 'no-store' });
      var text = await res.text();
      var json = null; try { json = JSON.parse(text); } catch (e) {}
      if (json && json.ok) return { ok: true, via: 'post', info: json.data || {} };
    } catch (e) { /* CORS 등 → JSONP 시도 */ }
    try {
      var data = await jsonpPing(url);
      if (data && data.ok) return { ok: true, via: 'jsonp', info: data.data || {} };
      throw mkErr('PING_FAILED', '웹앱 응답이 올바르지 않습니다.');
    } catch (e2) {
      if (e2 && e2.code === 'JSONP_FAILED') throw mkErr('PING_FAILED', '웹앱에 연결하지 못했습니다. URL과 배포 설정([모든 사용자])을 확인해 주세요.');
      throw e2;
    }
  }

  GA.live = { call: call, ping: ping, normalizeUrl: normalizeUrl };
})(window);
