// Свидетель телеметрии: что ещё сайты узнают о компьютере и человеке, вдобавок к
// .github/site-check/truth.js. Записывает сами вызовы и сайт скрипта, ничего не меняет.
(() => {
  if (!/^https?:$/.test(location.protocol)) return;
  const { apply, construct, getOwnPropertyDescriptor: descOf, defineProperty: define } = Reflect;
  const fire = EventTarget.prototype.dispatchEvent;
  const NEvent = CustomEvent;
  const say = JSON.stringify;
  const doc = document;
  const NError = Error;
  const told = new Set();
  const tell = (kind, info = '') => {
    if (told.size > 4000) return;
    const old = NError.stackTraceLimit;
    NError.stackTraceLimit = 30;
    const stack = new NError().stack || '';
    NError.stackTraceLimit = old;
    const urls = [...new Set(stack.match(/https?:\/\/[^\s)]+?(?=:\d+:\d+)/g) || [])].map((u) => u.split(/[?#]/)[0].slice(0, 160));
    const key = `${kind}|${info}|${urls.join()}`;
    if (told.has(key)) return;
    told.add(key);
    apply(fire, doc, [new NEvent('__TRUTH__', { detail: say([kind, String(info).slice(0, 160), urls.slice(0, 4)]) })]);
  };
  const method = (obj, name, before) => {
    const d = obj && descOf(obj, name);
    if (!d || typeof d.value !== 'function') return;
    define(obj, name, { ...d, value: new Proxy(d.value, { apply(t, self, a) { try { before(self, a); } catch { /* свидетель молчит */ } return apply(t, self, a); } }) });
  };
  const getter = (obj, name, before) => {
    const d = obj && descOf(obj, name);
    if (!d || !d.get) return;
    define(obj, name, { ...d, get: new Proxy(d.get, { apply(t, self, a) { try { before(self); } catch { /* свидетель молчит */ } return apply(t, self, a); } }) });
  };
  const setter = (obj, name, before) => {
    const d = obj && descOf(obj, name);
    if (!d || !d.set) return;
    define(obj, name, { ...d, set: new Proxy(d.set, { apply(t, self, a) { try { before(self, a); } catch { /* свидетель молчит */ } return apply(t, self, a); } }) });
  };
  const P = (n) => window[n] && window[n].prototype;
  const each = (kind, obj, names) => names.forEach((n) => method(obj, n, () => tell(kind, n)));

  // Окно, история, откуда пришёл.
  for (const n of ['outerWidth', 'outerHeight', 'screenX', 'screenLeft', 'devicePixelRatio']) getter(window, n, () => tell('window', n));
  getter(P('History'), 'length', () => tell('history-length'));
  getter(Document.prototype, 'referrer', () => tell('referrer'));
  method(window, 'matchMedia', (_, a) => { const q = String(a[0]); if (/prefers-|color-gamut|dynamic-range|inverted|forced|pointer|hover|monochrome|resolution|device-/.test(q)) tell('media-query', q.toLowerCase().replace(/\s+/g, ' ').slice(0, 80)); });
  getter(P('Performance'), 'memory', () => tell('memory'));
  for (const n of ['rtt', 'downlink', 'effectiveType', 'saveData', 'type']) getter(P('NetworkInformation'), n, () => tell('connection', n));

  // Что умеет компьютер: кодеки, DRM, клавиатура, датчики, устройства.
  const formats = new Set();
  const format = (kind) => (_, a) => { formats.add(kind + a[0]); if ([10, 30].includes(formats.size)) tell('codecs', formats.size); };
  method(P('HTMLMediaElement'), 'canPlayType', format('c'));
  if (window.MediaSource) method(MediaSource, 'isTypeSupported', format('m'));
  method(P('MediaCapabilities'), 'decodingInfo', () => tell('media-capabilities'));
  method(Navigator.prototype, 'requestMediaKeySystemAccess', (_, a) => tell('drm', a[0]));
  if (window.RTCRtpSender) method(RTCRtpSender, 'getCapabilities', () => tell('rtc-codecs'));
  method(P('Keyboard'), 'getLayoutMap', () => tell('keyboard-layout'));
  each('installed-apps', Navigator.prototype, ['getInstalledRelatedApps']);
  each('devices', P('Bluetooth'), ['getAvailability', 'getDevices']);
  each('devices', P('USB'), ['getDevices']);
  each('devices', P('HID'), ['getDevices']);
  each('devices', P('Serial'), ['getPorts']);
  each('devices', P('XRSystem'), ['isSessionSupported']);
  each('devices', Navigator.prototype, ['requestMIDIAccess']);
  for (const n of ['getScreenDetails', 'queryLocalFonts']) method(window, n, () => tell('devices', n));
  for (const n of ['AudioContext', 'webkitAudioContext', 'OfflineAudioContext']) {
    const N = window[n];
    if (N) window[n] = new Proxy(N, { construct(t, a, nt) { tell('audio-context', n); return construct(t, a, nt); } });
  }
  each('audio-nodes', P('BaseAudioContext'), ['createDynamicsCompressor', 'createOscillator', 'createAnalyser']);
  getter(P('AudioDestinationNode'), 'maxChannelCount', () => tell('audio-weak', 'maxChannelCount'));
  method(EventTarget.prototype, 'addEventListener', (self, a) => { if (self === window && /^(device(motion|orientation)|gamepadconnected|beforeunload|pagehide|unload|storage|online|offline|appinstalled)/.test(a[0])) tell('window-event', a[0]); });
  for (const n of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    const asked = new Set();
    method(P(n), 'getParameter', (_, a) => { asked.add(a[0]); if ([10, 25, 50].includes(asked.size)) tell('webgl-params', asked.size); });
    method(P(n), 'getContextAttributes', () => tell('webgl-attributes'));
  }
  const css = new Set();
  method(window.CSS, 'supports', (_, a) => { css.add(a.join()); if ([20, 60].includes(css.size)) tell('css-supports', css.size); });

  // Проверяют, не подменено ли что: смотрят текст родных функций и описания свойств.
  const NText = Function.prototype.toString;
  let probes = 0;
  method(Function.prototype, 'toString', (self) => { if (probes < 40 && /\[native code\]/.test(apply(NText, self, []))) { probes++; if (probes === 1 || probes === 15 || probes === 40) tell('lie-check', `toString ${probes}`); } });
  const guarded = new Set([Navigator.prototype, navigator, Screen.prototype, screen, HTMLCanvasElement.prototype, P('WebGLRenderingContext'), P('CanvasRenderingContext2D'), P('AudioBuffer')]);
  for (const n of ['getOwnPropertyDescriptor', 'getOwnPropertyNames', 'getOwnPropertyDescriptors']) method(Object, n, (_, a) => { if (guarded.has(a[0])) tell('lie-check', `${n} ${String(a[1] || '').slice(0, 30)}`); });

  // Рекламные API движка и доступ к кукам чужого сайта.
  each('ads-api', Document.prototype, ['browsingTopics', 'hasPrivateToken']);
  each('ads-api', Navigator.prototype, ['joinAdInterestGroup', 'runAdAuction', 'getInterestGroupAdAuctionData', 'createAuctionNonce', 'deprecatedRunAdAuctionEnforcesKAnonymity']);
  each('ads-api', P('SharedStorage'), ['set', 'append', 'run', 'selectURL']);
  each('ads-api', P('SharedStorageWorklet'), ['addModule']);
  each('storage-access', Document.prototype, ['hasStorageAccess', 'requestStorageAccess', 'requestStorageAccessFor']);
  each('incognito', P('IDBFactory'), ['databases']);
  each('incognito', P('StorageManager'), ['getDirectory', 'persisted']);
  each('incognito', window, ['webkitRequestFileSystem']);

  // Метки человека: куки и записи хранилища, которые ставят скрипты.
  setter(Document.prototype, 'cookie', (_, a) => tell('cookie-set', String(a[0]).split('=')[0].trim().slice(0, 60)));
  method(P('CookieStore'), 'set', (_, a) => tell('cookie-set', String((a[0] && a[0].name) || a[0]).slice(0, 60)));
  method(P('Storage'), 'setItem', (self, a) => tell(self === window.localStorage ? 'local-set' : 'session-set', String(a[0]).slice(0, 60)));

  // Замеры страницы: скорость, ошибки.
  method(P('PerformanceObserver'), 'observe', (_, a) => tell('performance', (a[0] && (a[0].type || (a[0].entryTypes || []).join())) || ''));
  method(P('ReportingObserver'), 'observe', () => tell('performance', 'reporting'));

  // Воркеры из blob: что спрашивают в них. Скрипту воркера приписываем начало, которое
  // пересказывает вызовы через BroadcastChannel с секретным именем.
  const name = `t${Math.random().toString(36).slice(2)}`;
  const inside = `(() => {
    const ch = new BroadcastChannel('${name}'); const told = new Set();
    const tell = (k) => { if (!told.has(k)) { told.add(k); ch.postMessage(k); } };
    const g = (o, n, k) => { const d = o && Object.getOwnPropertyDescriptor(o, n); if (d && d.get) Object.defineProperty(o, n, { ...d, get() { tell(k + ' ' + n); return d.get.call(this); } }); };
    const m = (o, n, k) => { const d = o && Object.getOwnPropertyDescriptor(o, n); if (d && typeof d.value === 'function') Object.defineProperty(o, n, { ...d, value(...a) { tell(k + ' ' + n); return d.value.apply(this, a); } }); };
    const N = self.WorkerNavigator && WorkerNavigator.prototype;
    for (const n of ['hardwareConcurrency', 'deviceMemory', 'languages', 'language', 'userAgent', 'platform', 'userAgentData', 'connection', 'gpu']) g(N, n, 'nav');
    m(self.NavigatorUAData && NavigatorUAData.prototype, 'getHighEntropyValues', 'ua');
    m(self.OffscreenCanvas && OffscreenCanvas.prototype, 'getContext', 'canvas'); m(self.OffscreenCanvas && OffscreenCanvas.prototype, 'convertToBlob', 'canvas');
    m(self.OffscreenCanvasRenderingContext2D && OffscreenCanvasRenderingContext2D.prototype, 'getImageData', 'canvas');
    for (const c of ['WebGLRenderingContext', 'WebGL2RenderingContext']) m(self[c] && self[c].prototype, 'getParameter', 'webgl');
    m(Intl.DateTimeFormat.prototype, 'resolvedOptions', 'timezone'); m(Date.prototype, 'getTimezoneOffset', 'timezone');
    m(self.StorageManager && StorageManager.prototype, 'estimate', 'storage'); m(self.Permissions && Permissions.prototype, 'query', 'permissions');
    m(self, 'fetch', 'send'); m(self.XMLHttpRequest && XMLHttpRequest.prototype, 'send', 'send');
  })();\n`;
  try {
    const ch = new BroadcastChannel(name);
    let from = '';
    ch.onmessage = (e) => { from = String(e.data); const urls = [...new Set(makers)].slice(0, 3); apply(fire, doc, [new NEvent('__TRUTH__', { detail: say(['in-worker', from, urls]) })]); };
    const makers = [];
    const blobs = new Map();
    const NBlob = Blob;
    const make = URL.createObjectURL;
    URL.createObjectURL = new Proxy(make, { apply(t, self, a) { const u = apply(t, self, a); if (a[0] instanceof NBlob && a[0].size < 8e6 && blobs.size < 200) blobs.set(u, a[0]); return u; } });
    const NWorker = window.Worker;
    if (NWorker) {
      window.Worker = new Proxy(NWorker, { construct(t, a, nt) {
        const blob = blobs.get(String(a[0]));
        const stack = (new NError().stack || '').match(/https?:\/\/[^\s)]+?(?=:\d+:\d+)/g) || [];
        makers.push((stack[0] || 'inline').split(/[?#]/)[0].slice(0, 160));
        if (blob) { tell('worker-blob', a[1] && a[1].type === 'module' ? 'module' : 'classic'); a = [apply(make, URL, [new NBlob([inside, blob], { type: 'text/javascript' })]), ...a.slice(1)]; }
        return construct(t, a, nt === window.Worker ? t : nt);
      } });
    }
  } catch { /* нет воркеров */ }
})();
