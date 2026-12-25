// 가계부 빠른 입력 Service Worker
var CACHE_NAME = 'gagyebu-pwa-v4';
var SHARE_CACHE = 'gagyebu-share-v1';
var ASSETS = ['./', './index.html', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) { return cache.addAll(ASSETS); }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      // 이전 앱 셸 캐시만 삭제하고, 공유 데이터 캐시는 보존
      return Promise.all(keys.filter(function (k) {
        return k !== CACHE_NAME && k !== SHARE_CACHE && k.indexOf('gagyebu-pwa-') === 0;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function isShareFile(v) {
  return v && typeof v === 'object' && typeof v.size === 'number' && v.size > 0 && typeof Blob !== 'undefined' && v instanceof Blob;
}

function combineShareText(parts) {
  var out = [];
  parts.forEach(function (p) {
    p = String(p || '').trim();
    if (!p) return;
    // 이미 포함된 조각이면 건너뜀
    for (var i = 0; i < out.length; i++) {
      if (out[i].indexOf(p) !== -1) return;
    }
    // 새 조각이 기존 조각을 포함하면 기존 조각을 대체
    out = out.filter(function (q) { return p.indexOf(q) === -1; });
    out.push(p);
  });
  return out.join('\n');
}

function handleShareTarget(request) {
  var scope = self.registration.scope;
  var redirect = function () {
    return Response.redirect(new URL('./?shared=1', scope).href, 303);
  };
  return request.formData().then(function (formData) {
    var image = formData.get('image');
    if (!isShareFile(image)) {
      image = null;
      var values = [];
      formData.forEach(function (v) { values.push(v); });
      for (var i = 0; i < values.length; i++) {
        if (isShareFile(values[i])) { image = values[i]; break; }
      }
    }
    var str = function (k) { var v = formData.get(k); return typeof v === 'string' ? v : ''; };
    var text = combineShareText([str('title'), str('text'), str('url')]);

    var imgKey = new URL('./__share_image__', scope).href;
    var txtKey = new URL('./__share_text__', scope).href;
    return caches.open(SHARE_CACHE).then(function (cache) {
      return Promise.all([cache.delete(imgKey), cache.delete(txtKey)]).then(function () {
        if (image) {
          var headers = { 'Content-Type': image.type || 'application/octet-stream' };
          try { headers['X-Share-Filename'] = encodeURIComponent(image.name || 'shared-image'); } catch (e) { /* ignore */ }
          return cache.put(imgKey, new Response(image, { headers: headers }));
        }
        if (text) {
          return cache.put(txtKey, new Response(JSON.stringify({ text: text }), { headers: { 'Content-Type': 'application/json;charset=utf-8' } }));
        }
      });
    });
  }).then(redirect, redirect);
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  var url = new URL(req.url);
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/share-target')) {
    event.respondWith(handleShareTarget(req));
    return;
  }
  if (req.method !== 'GET') return;
  // Apps Script 호출은 항상 네트워크로 직접 전달
  if (url.hostname === 'script.google.com' || url.hostname === 'script.googleusercontent.com') return;
  if (url.origin !== self.location.origin) return;
  // manifest는 절대 캐시에서 주지 않음 (재설치 시 공유 타겟 누락 방지) — 항상 네트워크
  if (url.pathname.endsWith('/manifest.webmanifest')) return;

  if (req.mode === 'navigate') {
    // 네트워크 우선, 오프라인이면 캐시
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE_NAME).then(function (cache) { cache.put('./index.html', copy); });
        return res;
      }).catch(function () {
        return caches.match('./index.html').then(function (r) { return r || caches.match('./'); });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(function (cached) {
      return cached || fetch(req);
    })
  );
});
