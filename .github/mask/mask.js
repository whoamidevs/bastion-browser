// Слепок браузера: всё, по чему страница отличит один браузер от другого. Строка на
// примету, `имя → значение`; сравнивает слепки diff.js. Одинаковые движки должны давать
// одинаковые слепки: чем меньше отличий от Edge, тем меньше Bastion выделяется.
async function mask() {
  const out = {};
  const put = (k, v) => { try { out[k] = typeof v === 'string' ? v : JSON.stringify(v) ?? String(v); } catch { out[k] = '?'; } };
  const wait = (p, ms = 4000) => Promise.race([Promise.resolve(p).catch((e) => `ошибка ${e && e.name}`), new Promise((ok) => setTimeout(() => ok('долго'), ms))]);
  const err = (f) => { try { const r = f(); if (r instanceof Promise) r.catch(() => {}); return `нет ошибки: ${typeof r}`; } catch (e) { return `${e.name}: ${e.message}`.slice(0, 160); } };

  // ---------- что вообще есть ----------
  // Каждая функция и свойство: вид, текст, имя, длина и как она ведёт себя, если её
  // вызвать не так (по этому и находят подмену).
  const probe = (key, fn, brief) => {
    const own = Reflect.ownKeys(fn).map(String).sort().join();
    const text = Function.prototype.toString.call(fn);
    const facts = [text.length > 200 ? `${text.slice(0, 120)}…${text.length}` : text, fn.name, fn.length, own];
    if (!brief) {
      facts.push(err(() => fn.call(undefined)), err(() => fn.call(null)), err(() => fn.call({})), err(() => Object.create(fn).toString()), err(() => { class X extends fn {} return X; }), err(() => fn.caller), err(() => fn.arguments),
        String(Object.getPrototypeOf(fn) === Function.prototype), 'prototype' in fn);
      // Стек ошибки: лишних строк быть не должно.
      try { const r = fn.call({}); if (r instanceof Promise) r.catch(() => {}); } catch (e) { facts.push(String(e.stack).split('\n').slice(1).map((l) => l.replace(/https?:\S+/g, 'адрес').replace(/\(?<anonymous>:\d+:\d+\)?/g, 'безымянный').trim()).slice(0, 5).join(' | ')); }
      facts.push(err(() => { const p = Object.setPrototypeOf(Object.create(fn), Object.create(fn)); return p.x; }));
    }
    put(key, facts);
  };
  const seen = new Set();
  const deep = /^(Navigator|WorkerNavigator|NavigatorUAData|Screen|History|Date|Intl|Function|HTMLCanvasElement|OffscreenCanvas|CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D|WebGLRenderingContext|WebGL2RenderingContext|AudioBuffer|OfflineAudioContext|AnalyserNode|EventTarget|MutationObserver|Document|HTMLElement|Element|FontFace|FontFaceSet|SpeechSynthesis|MediaDevices|NetworkInformation|Keyboard|KeyboardLayoutMap|StorageManager|URL|Worker|RTCPeerConnection|BatteryManager|GPU|GPUAdapterInfo|GPUAdapter|Permissions|Performance|Range|Event|MediaQueryList|Storage|Number|HTMLIFrameElement|Window)\b/;
  const walk = (path, obj, level) => {
    if (seen.has(obj) || level > 3) return;
    seen.add(obj);
    let keys;
    try { keys = Reflect.ownKeys(obj); } catch { return; }
    put(`${path} ключи`, keys.map(String).join());
    for (const k of keys) {
      const name = `${path}.${String(k)}`;
      let d;
      try { d = Object.getOwnPropertyDescriptor(obj, k); } catch { continue; }
      if (!d) continue;
      put(`${name} вид`, [!!d.enumerable, !!d.configurable, 'value' in d ? `${typeof d.value} ${!!d.writable}` : `${d.get ? 'get' : ''} ${d.set ? 'set' : ''}`].join());
      const brief = !deep.test(path.replace(/^window\./, ''));
      if (d.get) probe(`${name} get`, d.get, brief);
      if (d.set) probe(`${name} set`, d.set, true);
      if (typeof d.value === 'function' && !/^[a-z]+$/.test(String(k)) === false && k === 'constructor') continue;
      if (typeof d.value === 'function') {
        probe(name, d.value, brief);
        if (d.value.prototype && path === 'window') walk(`${String(k)}.prototype`, d.value.prototype, level + 1);
        if (path === 'window') for (const s of Reflect.ownKeys(d.value)) { const x = Object.getOwnPropertyDescriptor(d.value, s); if (x && typeof x.value === 'function' && s !== 'prototype') probe(`${String(k)}.${String(s)}`, x.value, brief); }
      } else if (d.value && typeof d.value === 'object' && ['chrome', 'Intl', 'CSS', 'Temporal', 'external', 'webview', 'app', 'runtime', 'loadTimes', 'csi', 'Now'].includes(String(k))) walk(name, d.value, level + 1);
      else if (d.value === null || ['string', 'number', 'boolean'].includes(typeof d.value)) put(`${name} значение`, d.value);
    }
  };
  walk('window', window, 0);
  walk('document', document, 0);
  walk('navigator', navigator, 0);
  walk('screen', screen, 0);

  // ---------- значения ----------
  for (const [name, obj] of [['navigator', navigator], ['screen', screen], ['history', history], ['performance', performance], ['document', document]]) {
    for (const k in obj) { try { const v = obj[k]; if (v === null || ['string', 'number', 'boolean', 'undefined'].includes(typeof v)) put(`${name}.${k}`, v); } catch { /* запрещено */ } }
  }
  put('navigator.languages', navigator.languages);
  put('plugins', [...navigator.plugins].map((p) => p.name));
  put('mimeTypes', [...navigator.mimeTypes].map((p) => p.type));
  for (const k of ['innerWidth', 'innerHeight', 'outerWidth', 'outerHeight', 'screenX', 'screenY', 'devicePixelRatio', 'isSecureContext', 'crossOriginIsolated', 'origin', 'name', 'length']) put(`window.${k}`, window[k]);
  const c = navigator.connection;
  if (c) for (const k of ['rtt', 'downlink', 'effectiveType', 'saveData', 'type', 'downlinkMax']) put(`connection.${k}`, c[k]);
  if (navigator.userAgentData) {
    put('ua.brands', navigator.userAgentData.brands);
    put('ua.details', await wait(navigator.userAgentData.getHighEntropyValues(['architecture', 'bitness', 'brands', 'formFactors', 'fullVersionList', 'model', 'platformVersion', 'uaFullVersion', 'wow64'])));
  }
  if (navigator.getBattery) put('battery', await wait(navigator.getBattery().then((b) => [b.charging, b.level, String(b.chargingTime), String(b.dischargingTime)])));
  if (navigator.storage) put('storage', await wait(navigator.storage.estimate().then((e) => [e.quota])));
  if (navigator.keyboard) put('keyboard', await wait(navigator.keyboard.getLayoutMap().then((m) => [...m].join(' '))));
  if (navigator.mediaDevices) put('media', await wait(navigator.mediaDevices.enumerateDevices().then((l) => l.map((d) => `${d.kind}:${!!d.deviceId}:${!!d.label}`))));
  for (const name of ['geolocation', 'notifications', 'camera', 'microphone', 'midi', 'clipboard-read', 'clipboard-write', 'persistent-storage', 'background-sync', 'accelerometer', 'gyroscope', 'magnetometer', 'ambient-light-sensor', 'screen-wake-lock', 'payment-handler', 'local-fonts', 'window-management', 'storage-access', 'idle-detection', 'push', 'display-capture', 'local-network-access', 'speaker-selection', 'captured-surface-control', 'top-level-storage-access']) {
    put(`permission ${name}`, await wait(navigator.permissions.query({ name, userVisibleOnly: true }).then((p) => p.state), 1500));
  }
  put('Notification', typeof Notification === 'function' ? Notification.permission : 'нет');
  speechSynthesis.getVoices();
  await new Promise((ok) => setTimeout(ok, 700));
  put('voices', speechSynthesis.getVoices().map((v) => v.name));
  const media = ['prefers-color-scheme: dark', 'prefers-reduced-motion: reduce', 'prefers-contrast: more', 'prefers-reduced-transparency: reduce', 'prefers-reduced-data: reduce', 'forced-colors: active', 'inverted-colors: inverted', 'color-gamut: p3', 'color-gamut: srgb', 'dynamic-range: high', 'pointer: fine', 'any-pointer: coarse', 'hover: hover', 'any-hover: hover', 'display-mode: browser', 'display-mode: standalone', 'update: fast', 'scripting: enabled', 'monochrome', 'overflow-block: scroll', `device-width: ${screen.width}px`, `device-height: ${screen.height}px`, `width: ${innerWidth}px`];
  for (const q of media) put(`media ${q.replace(/\d+px/, 'N')}`, matchMedia(`(${q})`).matches);
  const scroll = document.createElement('div');
  scroll.style.cssText = 'width:100px;height:100px;overflow:scroll;position:absolute';
  document.body.append(scroll);
  put('scrollbar', scroll.offsetWidth - scroll.clientWidth);
  const probeEl = document.createElement('div');
  document.body.append(probeEl);
  for (const k of ['Canvas', 'CanvasText', 'LinkText', 'Highlight', 'HighlightText', 'AccentColor', 'ButtonFace', 'Field', 'Mark', 'GrayText']) { probeEl.style.color = k; put(`color ${k}`, getComputedStyle(probeEl).color); }
  for (const k of ['caption', 'icon', 'menu', 'message-box', 'small-caption', 'status-bar']) { probeEl.style.font = k; put(`font ${k}`, getComputedStyle(probeEl).font); }
  const video = document.createElement('video');
  for (const t of ['video/mp4; codecs="avc1.42E01E"', 'video/mp4; codecs="hvc1.1.6.L93.B0"', 'video/webm; codecs="vp9"', 'video/mp4; codecs="av01.0.05M.08"', 'audio/mp4; codecs="mp4a.40.2"', 'audio/ogg; codecs="vorbis"', 'audio/mp4; codecs="ec-3"', 'video/x-matroska']) put(`codec ${t}`, [video.canPlayType(t), window.MediaSource && MediaSource.isTypeSupported(t)]);
  for (const ks of ['com.widevine.alpha', 'com.microsoft.playready', 'org.w3.clearkey', 'com.microsoft.playready.recommendation']) put(`drm ${ks}`, await wait(navigator.requestMediaKeySystemAccess(ks, [{ initDataTypes: ['cenc'], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }] }]).then(() => 'есть')));
  for (const n of ['webgl', 'webgl2']) {
    const gl = document.createElement('canvas').getContext(n);
    if (!gl) { put(n, 'нет'); continue; }
    const d = gl.getExtension('WEBGL_debug_renderer_info');
    put(`${n} карта`, d && [gl.getParameter(d.UNMASKED_VENDOR_WEBGL), gl.getParameter(d.UNMASKED_RENDERER_WEBGL)]);
    put(`${n} расширения`, gl.getSupportedExtensions());
    put(`${n} пределы`, [3379, 34076, 34024, 34930, 35660, 35661, 34921, 36347, 36348, 36349, 3386, 33901, 33902, 7936, 7937, 7938, 35724].map((p) => { const v = gl.getParameter(p); return v && v.length && typeof v !== 'string' ? [...v] : v; }));
    put(`${n} точность`, ['VERTEX_SHADER', 'FRAGMENT_SHADER'].flatMap((s) => ['HIGH_FLOAT', 'MEDIUM_FLOAT', 'LOW_FLOAT', 'HIGH_INT'].map((p) => { const f = gl.getShaderPrecisionFormat(gl[s], gl[p]); return [f.rangeMin, f.rangeMax, f.precision].join(); })));
  }
  // Картинка и звук: сами по себе и дважды — не прыгает ли ответ.
  const paint = () => {
    const cv = document.createElement('canvas');
    cv.width = 240; cv.height = 60;
    const x = cv.getContext('2d');
    x.textBaseline = 'top'; x.font = '14px Arial'; x.fillStyle = '#f60'; x.fillRect(125, 1, 62, 20);
    x.fillStyle = '#069'; x.fillText('Cwm fjordbank glyphs vext quiz, \ud83d\ude03', 2, 15);
    return cv.toDataURL();
  };
  const digest = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
  const [a, b] = [paint(), paint()];
  put('canvas', await digest(a)); put('canvas повторяется', a === b);
  // Чистый цвет обязан читаться ровно: по нему проверяют, не примешан ли шум.
  const flat = document.createElement('canvas'); flat.width = flat.height = 64;
  const fx = flat.getContext('2d'); fx.fillStyle = 'rgb(120,130,140)'; fx.fillRect(0, 0, 64, 64);
  put('canvas ровный цвет', new Set(new Uint32Array(fx.getImageData(0, 0, 64, 64).data.buffer)).size);
  const audio = async () => {
    const ac = new OfflineAudioContext(1, 5000, 44100);
    const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = 10000;
    const k = ac.createDynamicsCompressor(); o.connect(k); k.connect(ac.destination); o.start(0);
    const r = await ac.startRendering();
    return r.getChannelData(0).slice(4500).reduce((s, v) => s + Math.abs(v), 0);
  };
  put('audio', await wait(audio())); put('audio повторяется', (await wait(audio())) === (await wait(audio())));
  // Часовой пояс: разные способы спросить обязаны сходиться.
  put('zone', [Intl.DateTimeFormat().resolvedOptions().timeZone, new Date(1700000000000).getTimezoneOffset(), String(new Date(1700000000000)), new Date(1700000000000).toLocaleString()]);
  const f = document.createElement('iframe');
  document.body.append(f);
  const w = f.contentWindow;
  put('frame', [w.navigator.hardwareConcurrency, w.navigator.languages, w.Intl.DateTimeFormat().resolvedOptions().timeZone, w.screen.width, w.Function.prototype.toString.call(navigator.__lookupGetter__('hardwareConcurrency'))]);
  put('frame ключи', Reflect.ownKeys(w).map(String).join());
  f.remove();
  // То же из воркеров: из blob: и по адресу.
  const inside = `(async () => { const n = navigator; let gl; try { const g = new OffscreenCanvas(9, 9).getContext('webgl'); const d = g.getExtension('WEBGL_debug_renderer_info'); gl = g.getParameter(d.UNMASKED_RENDERER_WEBGL); } catch (e) { gl = 'нет'; }
    postMessage({ ua: n.userAgent, cores: n.hardwareConcurrency, memory: n.deviceMemory, languages: n.languages, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, gl, brands: n.userAgentData && n.userAgentData.brands, rtt: n.connection && n.connection.rtt, disk: await n.storage.estimate().then((e) => e.quota).catch(() => 0), keys: Reflect.ownKeys(self).map(String).join() }); })()`;
  for (const [name, url] of [['blob', URL.createObjectURL(new Blob([inside], { type: 'text/javascript' }))], ['адрес', 'worker.js']]) {
    const got = await wait(new Promise((ok) => { const k = new Worker(url); k.onmessage = (e) => ok(e.data); k.onerror = () => ok('ошибка'); }));
    if (typeof got === 'object') for (const k of Object.keys(got)) put(`воркер ${name} ${k}`, got[k]); else put(`воркер ${name}`, got);
  }
  put('стек', new Error('x').stack.split('\n').length);
  put('gpu', navigator.gpu ? await wait(navigator.gpu.requestAdapter().then((g) => g && [g.info.vendor, g.info.architecture, [...g.features].sort()])) : 'нет');
  return out;
}
