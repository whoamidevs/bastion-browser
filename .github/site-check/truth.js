// Независимый свидетель для проверки щита: ставится раньше shield.js и записывает сами
// вызовы, а не выводы из них. Со скриптом щита ничего общего, иначе ошибка была бы общей.
(() => {
  if (!/^https?:$/.test(location.protocol)) return;
  const { apply, construct, getOwnPropertyDescriptor: descOf, defineProperty: define } = Reflect;
  const fire = EventTarget.prototype.dispatchEvent;
  const NEvent = CustomEvent;
  const say = JSON.stringify;
  const doc = document;
  const NError = Error;
  const told = new Map();
  const tell = (kind, info = '') => {
    const old = NError.stackTraceLimit;
    NError.stackTraceLimit = 50;
    const stack = new NError().stack || '';
    NError.stackTraceLimit = old;
    const urls = [...new Set(stack.match(/https?:\/\/[^\s)]+?(?=:\d+:\d+)/g) || [])].map((u) => u.split(/[?#]/)[0].slice(0, 160));
    const key = `${kind}|${info}|${urls.join()}`;
    if (told.has(key) || told.size > 6000) return;
    told.set(key, 1);
    apply(fire, doc, [new NEvent('__TRUTH__', { detail: say([kind, String(info).slice(0, 200), urls.slice(0, 6)]) })]);
  };
  const method = (obj, name, before) => {
    const d = obj && descOf(obj, name);
    if (!d || typeof d.value !== 'function') return;
    const native = d.value;
    define(obj, name, { ...d, value: new Proxy(native, { apply(t, self, a) { try { before(self, a); } catch { /* свидетель молчит */ } return apply(t, self, a); } }) });
  };
  const getter = (obj, name, before) => {
    const d = obj && descOf(obj, name);
    if (!d || !d.get) return;
    define(obj, name, { ...d, get: new Proxy(d.get, { apply(t, self, a) { try { before(self); } catch { /* свидетель молчит */ } return apply(t, self, a); } }) });
  };
  const P = (n) => window[n] && window[n].prototype;

  // Мышь и клавиши: на что вешают и как — методом или свойством on….
  const WATCH = /^(mouse(move|down|up)|pointer(move|down|rawupdate)|touch(move|start)|key(down|up|press)|input|change|click|scroll|wheel|copy|paste|cut|selectionchange|visibilitychange)$/;
  const where = (o) => (o == null || o === window ? 'window' : o === doc ? 'document' : o === doc.documentElement ? 'html' : o === doc.body ? 'body' : '');
  method(EventTarget.prototype, 'addEventListener', (self, a) => { if (WATCH.test(a[0]) && where(self)) tell('listen', `${a[0]}@${where(self)}${a[2] === true || (a[2] && a[2].capture) ? ' capture' : ''}${a[2] && a[2].passive ? ' passive' : ''}`); });
  for (const [o, label] of [[window, 'window'], [Document.prototype, 'document'], [HTMLElement.prototype, 'element'], [P('GlobalEventHandlers'), '']]) {
    for (const n of ['onmousemove', 'onkeydown', 'onkeyup', 'onkeypress', 'onclick', 'onpointermove']) {
      const d = o && descOf(o, n);
      if (!d || !d.set) continue;
      define(o, n, { ...d, set: new Proxy(d.set, { apply(t, self, a) { if (where(self) && a[0]) tell('listen', `${n}=@${where(self)}`); return apply(t, self, a); } }) });
    }
  }

  // Запись страницы: кто следит за каждым её изменением и кто отправляет данные.
  method(P('MutationObserver'), 'observe', (_, [t, o]) => { if (where(t) && o) tell('mutations', `${where(t)} ${Object.keys(o).filter((k) => o[k]).sort()}`); });
  method(Navigator.prototype, 'sendBeacon', (_, a) => tell('send', `beacon ${String(a[0]).split(/[?#]/)[0]}`));
  method(window, 'fetch', (_, a) => { const m = (a[1] && a[1].method) || (a[0] && a[0].method); if (m && m.toUpperCase() === 'POST') tell('send', `fetch ${String(a[0].url || a[0]).split(/[?#]/)[0]}`); });
  method(P('XMLHttpRequest'), 'open', (_, a) => { if (String(a[0]).toUpperCase() === 'POST') tell('send', `xhr ${String(a[1]).split(/[?#]/)[0]}`); });
  method(P('WebSocket'), 'send', (self) => tell('send', `ws ${self.url.split(/[?#]/)[0]}`));

  // Холст: что читают и сколько на нём нарисовано.
  const drawn = new WeakMap();
  const step = (c, what) => { const s = drawn.get(c) || {}; s[what] = (s[what] || 0) + 1; drawn.set(c, s); };
  for (const n of ['CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D']) {
    for (const m of ['fillText', 'strokeText', 'arc', 'drawImage', 'fillRect', 'putImageData']) method(P(n), m, (self) => step(self.canvas, m));
    method(P(n), 'getImageData', (self, a) => { const c = self.canvas; tell('canvas', `getImageData ${c.width}x${c.height} ${a[2]}x${a[3]} ${c.isConnected ? 'виден' : 'скрыт'} ${Object.keys(drawn.get(c) || {}).sort()}`); });
  }
  for (const [n, m] of [['HTMLCanvasElement', 'toDataURL'], ['HTMLCanvasElement', 'toBlob'], ['OffscreenCanvas', 'convertToBlob']]) {
    method(P(n), m, (c, a) => tell('canvas', `${m} ${c.width}x${c.height} ${a[m === 'toBlob' ? 1 : 0] || ''} ${c.isConnected ? 'виден' : 'скрыт'} ${Object.keys(drawn.get(c) || {}).sort()}`));
  }
  for (const n of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    method(P(n), 'getParameter', (_, a) => { if (a[0] === 37445 || a[0] === 37446) tell('gpu', 'unmasked'); else if (a[0] === 7936 || a[0] === 7937) tell('gpu-weak', 'masked'); });
    method(P(n), 'readPixels', (_, a) => tell('webgl-read', `${a[2]}x${a[3]}`));
    method(P(n), 'getSupportedExtensions', () => tell('webgl-ext'));
    method(P(n), 'getShaderPrecisionFormat', () => tell('webgl-precision'));
  }
  if (window.GPU) method(GPU.prototype, 'requestAdapter', () => tell('webgpu'));

  // Шрифты: сколько семейств перемерили (холстом, элементами, document.fonts).
  const count = (kind, marks) => {
    const all = new Set();
    return (v) => { if (!v || all.has(v) || all.size > 400) return; all.add(v); if (marks.includes(all.size)) tell(kind, all.size); };
  };
  const byCanvas = count('fonts-canvas', [5, 10, 20, 40, 80]);
  for (const n of ['CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D']) method(P(n), 'measureText', (self) => byCanvas(self.font.replace(/^.*?\d[\d.]*px\S*\s*/, '')));
  const bySize = count('fonts-size', [5, 10, 20, 40, 80]);
  const sized = (el) => { const f = el.style && el.style.fontFamily; if (f) bySize(f); };
  for (const n of ['offsetWidth', 'offsetHeight']) getter(HTMLElement.prototype, n, sized);
  for (const n of ['getBoundingClientRect', 'getClientRects']) method(Element.prototype, n, sized);
  const byCheck = count('fonts-check', [5, 10, 20, 40]);
  method(P('FontFaceSet'), 'check', (_, a) => byCheck(String(a[0])));
  if (window.FontFace) { const byLocal = count('fonts-local', [5, 10, 20, 40]); window.FontFace = new Proxy(FontFace, { construct(t, a, nt) { if (/local\(/.test(a[1])) byLocal(String(a[1])); return construct(t, a, nt); } }); }
  if (window.queryLocalFonts) method(window, 'queryLocalFonts', () => tell('fonts-local', 'queryLocalFonts'));

  for (const n of ['OfflineAudioContext', 'BaseAudioContext', 'AudioContext']) {
    method(P(n), 'startRendering', () => tell('audio', 'offline'));
    getter(P(n), 'baseLatency', () => tell('audio-weak', 'baseLatency'));
  }
  method(Intl.DateTimeFormat.prototype, 'resolvedOptions', () => tell('timezone', 'resolvedOptions'));
  method(Date.prototype, 'getTimezoneOffset', () => tell('timezone', 'offset'));

  const N = Navigator.prototype;
  for (const n of ['hardwareConcurrency', 'deviceMemory', 'languages', 'language', 'plugins', 'mimeTypes', 'maxTouchPoints', 'webdriver', 'connection', 'doNotTrack', 'globalPrivacyControl', 'userAgentData', 'mediaCapabilities', 'keyboard', 'pdfViewerEnabled']) getter(N, n, () => tell('nav', n));
  method(P('NavigatorUAData'), 'getHighEntropyValues', (_, a) => tell('ua-details', [...a[0]].sort().join()));
  method(N, 'getBattery', () => tell('battery'));
  method(N, 'getGamepads', () => tell('gamepads'));
  method(P('MediaDevices'), 'enumerateDevices', () => tell('media-devices'));
  method(P('Permissions'), 'query', (_, a) => tell('permissions', a[0] && a[0].name));
  method(P('StorageManager'), 'estimate', () => tell('storage-size'));
  method(P('SpeechSynthesis'), 'getVoices', () => tell('voices'));
  for (const n of ['width', 'height', 'availWidth', 'availHeight', 'availLeft', 'availTop', 'colorDepth', 'pixelDepth', 'isExtended']) getter(P('Screen'), n, () => tell('screen', n));
  if (window.RTCPeerConnection) window.RTCPeerConnection = new Proxy(RTCPeerConnection, { construct(t, a, nt) { tell('rtc', say(a[0] || {})); return construct(t, a, nt); } });
  for (const n of ['Worker', 'SharedWorker']) if (window[n]) window[n] = new Proxy(window[n], { construct(t, a, nt) { tell('worker', `${n} ${String(a[0]).split(/[?#]/)[0]}`); return construct(t, a, nt); } });
  method(P('ServiceWorkerContainer'), 'register', (_, a) => tell('worker', `sw ${String(a[0]).split(/[?#]/)[0]}`));
})();
