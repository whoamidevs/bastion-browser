// Сложные веб-приложения и веб-API, которые могли задеть защита и перехват запросов.
// `api-*` — одни и те же вопросы к движку: ответы Bastion и Edge должны совпасть.
import { spawnSync } from 'node:child_process';

/// Ответ на запрос разрешения: в Bastion — кнопкой окошка, в Edge — заранее.
const allow = async (t, edgeNames) => {
  if (t.edge) { await t.page.context().grantPermissions(edgeNames, { origin: new URL(t.page.url()).origin }).catch((e) => t.note('grant', String(e).slice(0, 100))); return () => {}; }
  const timer = setInterval(() => { for (let id = 1; id < 30; id++) t.ipc({ cmd: 'permission', id, answer: 'allow' }).catch(() => {}); }, 700);
  return () => clearInterval(timer);
};
/// Настоящие клавиши Windows (SendKeys): только они доходят до горячих клавиш Bastion.
const keys = (list) => spawnSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms; Add-Type 'using System; using System.Runtime.InteropServices; public static class K { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); }';
  $h = (Get-Process bastion, msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle;
  [void][K]::ShowWindow($h, 6); [void][K]::ShowWindow($h, 3); [K]::keybd_event(0x12,0,0,[UIntPtr]::Zero); [K]::keybd_event(0x12,0,2,[UIntPtr]::Zero); [void][K]::SetForegroundWindow($h); Start-Sleep 1;
  [void][K]::SetCursorPos(900, 620); [K]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [K]::mouse_event(4,0,0,0,[UIntPtr]::Zero); Start-Sleep 1;
  Write-Output ([K]::GetForegroundWindow() -eq $h); ${list.map((k) => `[System.Windows.Forms.SendKeys]::SendWait('${k}'); Start-Sleep -Milliseconds 700`).join('; ')}`], { encoding: 'utf8' });
const count = (page, css) => page.locator(css).count();
/// Родное ли: имя, длина, текст, ключи, свойство.
const shape = () => {
  const out = {};
  const one = (label, obj, key) => {
    try {
      const d = Object.getOwnPropertyDescriptor(obj, key);
      if (!d) { out[label] = 'нет'; return; }
      const f = d.value ?? d.get;
      const said = (run) => { try { return String(run()).slice(0, 80); } catch (e) { return `${e.name}: ${e.message}`.slice(0, 160); } };
      out[label] = typeof f !== 'function' ? typeof f : [f.name, f.length, Function.prototype.toString.call(f), Object.getOwnPropertyNames(f).join(), 'prototype' in f, [d.enumerable, d.configurable, d.writable].join(),
        d.get ? said(() => f.call({})) : '', said(() => new f()), said(() => Object.create(f).toString())].join(' | ');
    } catch (e) { out[label] = String(e); }
  };
  const P = (n) => globalThis[n]?.prototype;
  for (const [n, ...k] of [['Navigator', 'languages', 'language', 'hardwareConcurrency', 'deviceMemory', 'getBattery', 'webkitTemporaryStorage', 'getInstalledRelatedApps', 'userAgentData', 'platform', 'vendor'], ['NavigatorUAData', 'brands', 'toJSON', 'getHighEntropyValues'], ['HTMLCanvasElement', 'getContext', 'toDataURL', 'toBlob'], ['CanvasRenderingContext2D', 'getImageData', 'fillText', 'measureText'], ['EventTarget', 'addEventListener'], ['MutationObserver', 'observe'], ['History', 'length'], ['Document', 'cookie', 'referrer'], ['CookieStore', 'set'], ['MouseEvent', 'screenX', 'screenY'], ['Screen', 'width', 'availWidth', 'availLeft', 'isExtended'], ['StorageManager', 'estimate'], ['CredentialsContainer', 'get'], ['MediaDevices', 'enumerateDevices', 'getUserMedia'], ['HTMLElement', 'offsetWidth'], ['HTMLMediaElement', 'volume', 'play'], ['AudioNode', 'connect'], ['Date', 'getTimezoneOffset'], ['OfflineAudioContext', 'startRendering'], ['SpeechSynthesis', 'getVoices'], ['MediaSession', 'setActionHandler'], ['Function', 'toString'], ['GPU', 'requestAdapter'], ['NetworkInformation', 'rtt'], ['MediaQueryList', 'media']]) for (const key of k) one(`${n}.${key}`, P(n) ?? {}, key);
  for (const n of ['matchMedia', 'screenX', 'outerWidth', 'Worker', 'RTCPeerConnection', 'Date', 'URL', 'Notification', 'SharedWorker']) one(n, globalThis, n);
  one('URL.createObjectURL', URL, 'createObjectURL');
  return out;
};
const PROBES = {
  // Ответы функций, у которых стоит замена.
  answers: async () => {
    const o = {};
    const on = async (n, f) => { try { const v = await Promise.race([f(), new Promise((_, no) => setTimeout(() => no(new Error('долго')), 6000))]); o[n] = v; } catch (e) { o[n] = `${e.name}: ${e.message}`.slice(0, 200); } };
    await on('classes', () => { class W extends Worker {} class R extends RTCPeerConnection { x() { return 1; } } const r = new R(); const w = new W(URL.createObjectURL(new Blob(['postMessage(1)']))); const v = [r instanceof RTCPeerConnection, r.x(), r.constructor === R, w instanceof Worker, w instanceof W, new RTCPeerConnection().constructor === RTCPeerConnection, Object.prototype.toString.call(r)]; r.close(); w.terminate(); return v.join(); });
    await on('detached', () => { const { matchMedia: m, addEventListener: a } = window; a('x', () => {}); return m('(min-width: 1px)').matches; });
    await on('listener', () => { let n = 0; const h = { handleEvent() { n++; } }; const t = new EventTarget(); t.addEventListener('q', h, { once: true }); t.dispatchEvent(new Event('q')); t.dispatchEvent(new Event('q')); const c = new AbortController(); t.addEventListener('z', () => { n += 10; }, { signal: c.signal }); c.abort(); t.dispatchEvent(new Event('z')); return n; });
    await on('iframe', async () => { const f = document.createElement('iframe'); document.body.append(f); const w = f.contentWindow; const v = [w.Function.prototype.toString.call(HTMLCanvasElement.prototype.getContext), Function.prototype.toString.call(w.HTMLCanvasElement.prototype.getContext), typeof w.chrome, w.navigator.languages.join(), new w.Worker('data:,postMessage(1)') instanceof w.Worker, w.history.length === history.length]; f.remove(); return v.join(' | '); });
    await on('srcdoc', () => new Promise((done) => { addEventListener('message', (e) => done(e.data), { once: true }); const f = document.createElement('iframe'); f.srcdoc = '<script>onload=()=>parent.postMessage([typeof Worker, navigator.userAgentData.brands.length, innerWidth>0].join(),"*")</script>'; document.body.append(f); }));
    await on('sandbox', () => new Promise((done) => { addEventListener('message', (e) => done(e.data), { once: true }); const f = document.createElement('iframe'); f.sandbox = 'allow-scripts'; f.srcdoc = '<script>let r=[];try{localStorage}catch(e){r.push(e.name)}try{new Worker(URL.createObjectURL(new Blob(["postMessage(7)"]))).onmessage=(e)=>{r.push(e.data);parent.postMessage(r.join(),"*")}}catch(e){r.push(e.message);parent.postMessage(r.join(),"*")}</script>'; document.body.append(f); }));
    await on('idle', () => new Promise((d) => requestIdleCallback((x) => d(typeof x.timeRemaining()), { timeout: 2000 })));
    await on('idb', () => new Promise((d, no) => { const q = indexedDB.open('p', 1); q.onupgradeneeded = () => q.result.createObjectStore('s'); q.onerror = () => no(q.error); q.onsuccess = () => { const t = q.result.transaction('s', 'readwrite'); t.objectStore('s').put(new Blob(['x']), 1); t.oncomplete = () => d('ok'); }; }));
    await on('opfs', async () => { const r = await navigator.storage.getDirectory(); const f = await r.getFileHandle('a', { create: true }); const w = await f.createWritable(); await w.write('hi'); await w.close(); return (await f.getFile()).size; });
    await on('caches', async () => { const c = await caches.open('a'); await c.put('/x', new Response('1')); return (await c.match('/x')).status; });
    await on('locks', () => navigator.locks.request('a', () => 'ok'));
    await on('channel', () => new Promise((d) => { const a = new BroadcastChannel('a'); a.onmessage = (e) => d(e.data); new BroadcastChannel('a').postMessage('ok'); }));
    await on('worker', () => new Promise((d, no) => { const w = new Worker(URL.createObjectURL(new Blob(['"use strict"; const c = new OffscreenCanvas(20, 20); const x = c.getContext("2d"); x.fillText("a", 2, 9); const g = new OffscreenCanvas(2, 2).getContext("webgl"); postMessage([typeof x.getImageData(0, 0, 1, 1).data, !!g, (function () { return this === undefined; })(), self.name, location.protocol, navigator.userAgentData.brands.length, Date.length, typeof navigator.gpu, self.constructor.name].join())'])), { name: 'nm' }); w.onmessage = (e) => d(e.data); w.onerror = (e) => no(new Error(e.message)); }));
    await on('module worker', () => new Promise((d, no) => { const dep = URL.createObjectURL(new Blob(['export const a = 5'], { type: 'text/javascript' })); const w = new Worker(URL.createObjectURL(new Blob([`import { a } from '${dep}'; postMessage(a + ':' + typeof import.meta.url)`], { type: 'text/javascript' })), { type: 'module' }); w.onmessage = (e) => d(e.data); w.onerror = (e) => no(new Error(e.message || 'ошибка')); }));
    await on('worker error', () => new Promise((d) => { const w = new Worker(URL.createObjectURL(new Blob(['\n\nthrow new Error("boom")']))); w.onerror = (e) => { e.preventDefault(); d(`${e.message} ${e.lineno}`); }; }));
    await on('worker revoked', () => new Promise((d, no) => { const u = URL.createObjectURL(new Blob(['postMessage(3)'])); const w = new Worker(u); URL.revokeObjectURL(u); w.onmessage = (e) => d(e.data); w.onerror = () => no(new Error('не запустился')); }));
    // Потоки Emscripten: воркер заводит такие же по своему адресу, и нередко не сразу.
    await on('worker self', () => new Promise((d, no) => { const u = URL.createObjectURL(new Blob(['if (self.name === "in") postMessage("дошло"); else onmessage = () => { const w = new Worker(self.location.href, { name: "in" }); w.onmessage = (e) => postMessage(e.data); w.onerror = () => postMessage("не запустился"); }'])); window.late = new Worker(u); window.late.onerror = () => no(new Error('сломан')); window.late.onmessage = (e) => d(e.data); window.late.postMessage(1); }));
    await on('shared', () => new Promise((d, no) => { const w = new SharedWorker(URL.createObjectURL(new Blob(['onconnect = (e) => e.ports[0].postMessage("ok")']))); w.port.onmessage = (e) => d(e.data); w.onerror = () => no(new Error('ошибка')); }));
    await on('rtc', async () => { const [a, b] = [new RTCPeerConnection(), new RTCPeerConnection()]; a.onicecandidate = (e) => e.candidate && b.addIceCandidate(e.candidate); b.onicecandidate = (e) => e.candidate && a.addIceCandidate(e.candidate); const c = a.createDataChannel('x'); const got = new Promise((d) => { b.ondatachannel = (e) => { e.channel.onmessage = (m) => d(m.data); }; }); await a.setLocalDescription(); await b.setRemoteDescription(a.localDescription); await b.setLocalDescription(); await a.setRemoteDescription(b.localDescription); c.onopen = () => c.send('привет'); const v = await got; a.close(); b.close(); return v; });
    await on('webgl', () => { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); if (!g) return 'нет'; g.clearColor(1, 0, 0, 1); g.clear(g.COLOR_BUFFER_BIT); const p = new Uint8Array(4); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); return [p.join(), typeof g.getParameter(g.VERSION), g.constructor.name, g.getSupportedExtensions().length].join(); });
    await on('gpu', async () => { if (!navigator.gpu) return 'нет'; const a = await navigator.gpu.requestAdapter(); return a ? [typeof a.info.vendor, !!(await a.requestDevice())].join() : 'нет адаптера'; });
    await on('canvas', async () => { const c = document.createElement('canvas'); c.width = c.height = 20; const x = c.getContext('2d'); x.fillStyle = '#f00'; x.fillRect(0, 0, 20, 20); const b = await new Promise((d) => c.toBlob(d)); return [x.getImageData(1, 1, 1, 1).data.join(), b.type, (await createImageBitmap(b)).width].join(); });
    await on('wasm', async () => (await WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))).instance.constructor.name);
    await on('selection', () => { const s = getSelection(); s.selectAllChildren(document.querySelector('h1')); return `${s}`; });
    await on('drop', () => { const d = new DataTransfer(); d.items.add(new File(['a'], 'a.txt')); d.setData('text/plain', 'q'); let r; const z = document.body; z.addEventListener('drop', (e) => { r = [e.dataTransfer.files.length, e.dataTransfer.getData('text/plain')].join(); }, { once: true }); z.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true })); return r; });
    await on('permissions', async () => { const r = {}; for (const name of ['notifications', 'geolocation', 'camera', 'microphone', 'clipboard-read', 'clipboard-write', 'persistent-storage', 'midi', 'local-fonts', 'window-management', 'screen-wake-lock', 'accelerometer']) r[name] = await navigator.permissions.query({ name }).then((p) => p.state, (e) => e.name); r.n = Notification.permission; return r; });
    await on('features', () => ['showOpenFilePicker', 'showSaveFilePicker', 'EyeDropper', 'documentPictureInPicture', 'launchQueue', 'queryLocalFonts', 'getScreenDetails', 'PushManager', 'PaymentRequest', 'speechSynthesis', 'webkitSpeechRecognition', 'SpeechRecognition', 'Notification', 'PublicKeyCredential', 'IdentityCredential', 'navigation', 'scheduler', 'cookieStore', 'Translator', 'LanguageModel', 'CompressionStream', 'VideoEncoder', 'ImageDecoder', 'MediaRecorder', 'PressureObserver', 'IdleDetector', 'NDEFReader', 'webkitRTCPeerConnection', 'SharedArrayBuffer', 'external', 'chrome'].filter((n) => !(n in window)).concat(['serial', 'usb', 'hid', 'bluetooth', 'share', 'canShare', 'wakeLock', 'keyboard', 'clipboard', 'virtualKeyboard', 'setAppBadge', 'registerProtocolHandler', 'requestMIDIAccess', 'credentials', 'serviceWorker', 'pdfViewerEnabled', 'windowControlsOverlay', 'requestMediaKeySystemAccess', 'ink', 'login'].filter((n) => !(n in navigator)).map((n) => `navigator.${n}`)));
    await on('codecs', async () => { const v = document.createElement('video'); return [v.canPlayType('video/mp4; codecs="avc1.42E01E"'), v.canPlayType('audio/mp4; codecs="mp4a.40.2"'), MediaSource.isTypeSupported('video/mp4; codecs="av01.0.05M.08"')].join(); });
    await on('wakelock', async () => { const w = await navigator.wakeLock.request('screen'); await w.release(); return w.released; });
    await on('keyboard', async () => (await navigator.keyboard.getLayoutMap()).size);
    await on('estimate', async () => { const e = await navigator.storage.estimate(); return [typeof e.quota, typeof e.usage, e.quota > e.usage].join(); });
    await on('errors', () => { const r = []; for (const f of [() => document.addEventListener(), () => document.addEventListener('a', 5), () => new Worker(), () => Worker('a'), () => new RTCPeerConnection({ iceServers: 5 }), () => matchMedia(), () => navigator.__lookupGetter__('languages').call({}), () => document.createElement('canvas').getContext(), () => new MutationObserver(() => {}).observe(document), () => URL.createObjectURL(5)]) try { f(); r.push('нет ошибки'); } catch (e) { r.push(`${e.name}: ${e.message} @${(e.stack || '').split('\n').length}`); } return r; });
    await on('storage', () => { document.cookie = 'plain=1; path=/; max-age=1000'; document.cookie = 'plain2=абв; path=/; expires=' + new Date(Date.now() + 1e7).toUTCString(); document.cookie = 'plain=; max-age=0; path=/'; return document.cookie; });
    await on('history', () => { const n = history.length; for (let i = 0; i < 3; i++) history.pushState(i, '', `#${i}`); return history.length - n; });
    await on('date', () => [new Date(2026, 0, 1).getFullYear(), new Date('2026-01-01') instanceof Date, Intl.DateTimeFormat().constructor === Intl.DateTimeFormat, typeof Date()].join());
    return o;
  },
};
const api = (name, steps, more = {}) => ({ name: `api-${name}`, url: 'https://example.com/', wait: 1500, steps, ...more });

export default [
  api('shape', ({ page }) => page.evaluate(shape)),
  api('answers', ({ page }) => page.evaluate(PROBES.answers), { limit: 100000 }),
  // Воркер жив дольше, чем наш собственный адрес его кода.
  api('late-worker', async ({ page, wait }) => {
    await page.evaluate(() => { const u = URL.createObjectURL(new Blob(['if (self.name === "in") postMessage("дошло"); else onmessage = () => { const w = new Worker(self.location.href, { name: "in" }); w.onmessage = (e) => postMessage(e.data); w.onerror = () => postMessage("не запустился"); }'])); window.late = new Worker(u); window.late.onmessage = (e) => { window.said = e.data; }; });
    await wait(33000);
    await page.evaluate(() => window.late.postMessage(1));
    await wait(2500);
    return page.evaluate(() => window.said ?? 'молчит');
  }, { limit: 50000 }),
  api('notification', async (t) => {
    const done = await allow(t, ['notifications']);
    const r = await t.page.evaluate(async () => {
      const wait = (ms) => new Promise((d) => setTimeout(d, ms));
      const asked = await Promise.race([Notification.requestPermission(), wait(12000).then(() => 'долго')]);
      const shown = () => new Promise((d) => { const n = new Notification('a'); n.onshow = () => d('показано'); n.onerror = () => d('ошибка'); setTimeout(() => d('молчит'), 4000); });
      return { asked, now: Notification.permission, query: (await navigator.permissions.query({ name: 'notifications' })).state, shown: await shown() };
    });
    done();
    // Назавтра: страница уже не спрашивает, а смотрит, что ей разрешено.
    await t.page.reload();
    const later = await t.page.evaluate(() => new Promise((d) => { const n = new Notification('b'); n.onshow = () => d(`${Notification.permission}, показано`); n.onerror = () => d(`${Notification.permission}, ошибка`); setTimeout(() => d(`${Notification.permission}, молчит`), 4000); }));
    // Забрали разрешение в настройках.
    if (t.edge) await t.page.context().clearPermissions(); else await t.ipc({ cmd: 'site_permission', site: 'https://example.com', kind: 'notifications', decision: null });
    await t.wait(1000);
    await t.page.reload();
    return { ...r, later, taken: await t.page.evaluate(() => Notification.permission) };
  }),
  api('clipboard', async (t) => {
    const done = await allow(t, ['clipboard-read', 'clipboard-write']);
    await t.page.bringToFront(); await t.page.mouse.click(300, 300);
    const r = await t.page.evaluate(async () => { const r = []; const go = (f) => Promise.race([f().catch((e) => `${e.name}: ${e.message}`), new Promise((d) => setTimeout(() => d('долго'), 9000))]); r.push(await go(() => navigator.clipboard.writeText('привет'))); r.push(await go(() => navigator.clipboard.readText())); r.push(await go(async () => { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob(['<b>a</b>'], { type: 'text/html' }), 'text/plain': new Blob(['a'], { type: 'text/plain' }) })]); return (await navigator.clipboard.read())[0].types.join(); })); return r.map(String); });
    done();
    return r;
  }),
  // Переход с сайта на программу этого компьютера (вход из консоли, dev-сервер): можно всегда.
  api('to-localhost', async ({ page, until }) => { const out = []; for (const tail of ['plain', '?a=1', '#/route']) { await page.goto('https://example.com/'); await page.evaluate((u) => { location.href = u; }, `http://localhost:8019/${tail}`); await until(() => page.url().startsWith('http://localhost:8019'), 8000); await page.waitForLoadState('load').catch(() => {}); out.push(await page.evaluate(() => [performance.getEntriesByType('navigation')[0]?.responseStatus, document.title, location.href].join(' '))); } return out; }),
  api('file', async ({ page }) => { await page.evaluate(() => { document.body.innerHTML = '<input type=file multiple>'; }); const [c] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), page.click('input')]); await c.setFiles([{ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') }]); return page.evaluate(async () => { const f = document.querySelector('input').files[0]; return `${f.name} ${await f.text()}`; }); }),
  api('mouse', async ({ page }) => { await page.evaluate(() => { document.body.innerHTML = '<div id=a draggable=true style="position:fixed;left:50px;top:50px;width:100px;height:100px;background:red">a</div><div id=b style="position:fixed;left:400px;top:50px;width:200px;height:200px;background:blue">b</div>'; window.seen = []; b.ondragover = (e) => e.preventDefault(); b.ondrop = (e) => { e.preventDefault(); seen.push(`drop ${e.dataTransfer.getData('text')}`); }; a.ondragstart = (e) => e.dataTransfer.setData('text', 'Q'); addEventListener('mousemove', (e) => { if (seen.length < 1) seen.push([e.screenX - screenX - e.clientX, e.movementX !== undefined].join()); }); }); await page.mouse.move(60, 60); await page.dragAndDrop('#a', '#b'); return page.evaluate(() => seen.slice(1)); }),
  // Горячие клавиши, которые в Edge сначала видит сайт.
  api('keys', async ({ page, tabs, edge, wait, targets, screen, shell, note }) => {
    await page.bringToFront();
    await page.evaluate(() => { document.body.innerHTML = '<textarea style="position:fixed;inset:0;width:100%;height:100%"></textarea>'; window.got = []; window.down = []; addEventListener('mousedown', (e) => down.push(`${e.clientX},${e.clientY}`), true); addEventListener('keydown', (e) => { if (e.ctrlKey && e.key !== 'Control') { got.push(e.key); e.preventDefault(); } }, true); });
    const before = edge ? 0 : (await tabs()).length;
    if (!edge) await shell.evaluate(() => { window.heardKeys = []; addEventListener('keydown', (e) => heardKeys.push(e.key), true); addEventListener('mousedown', (e) => heardKeys.push(`мышь ${e.clientX},${e.clientY} ${e.target.id || e.target.className}`), true); });
    const out = keys(['^s', '^g', '^m', '^k', '^u']);
    await wait(1500);
    screen('keys');
    const source = (await targets()).filter((x) => x.url.startsWith('view-source')).length;
    note('куда попало', await page.evaluate(() => [down, document.hasFocus(), document.activeElement?.tagName, innerWidth, innerHeight]), edge ? '' : await shell.evaluate(() => [heardKeys, document.hasFocus(), innerWidth, innerHeight]));
    console.log('api-keys', edge ? 'edge' : 'bastion', JSON.stringify(await page.evaluate(() => [down, document.hasFocus(), document.activeElement?.tagName])), edge ? '' : JSON.stringify(await shell.evaluate(() => [heardKeys, document.hasFocus()])));
    return { got: await page.evaluate(() => got), front: out.stdout.trim(), fresh: edge ? 0 : (await tabs()).length - before, source, error: out.stderr?.slice(0, 200) };
  }),

  { name: 'github', url: 'https://github.com/microsoft/vscode', steps: async ({ page, until }) => { await page.click('#ref-picker-repos-header-ref-selector, [data-testid="anchor-button"]', { timeout: 8000 }).catch(() => {}); const branches = !!(await until(() => page.locator('[role=dialog], [role=listbox]').first().isVisible(), 5000)); await page.keyboard.press('Escape'); await page.keyboard.press('t'); const files = !!(await until(() => page.url().includes('/tree/') || page.locator('input[aria-label*="file" i]').first().isVisible(), 8000)); return { branches, files }; } },
  { name: 'gitlab', url: 'https://gitlab.com/gitlab-org/gitlab-runner', wait: 9000, steps: ({ page }) => count(page, 'table tr').then((n) => n > 3) },
  { name: 'figma', url: 'https://www.figma.com/community', wait: 9000 },
  { name: 'canva', url: 'https://www.canva.com/templates/', wait: 9000 },
  { name: 'photopea', url: 'https://www.photopea.com/', wait: 12000, steps: async ({ page, wait }) => { await page.keyboard.press('Escape'); await page.evaluate(() => window.postMessage('app.documents.add(200,200,72,"t"); app.echoToOE("ok")', '*')); await wait(4000); return { canvas: await count(page, 'canvas') > 0 }; } },
  { name: 'excalidraw', url: 'https://excalidraw.com/', steps: async ({ page, wait }) => { await page.keyboard.press('r'); await page.mouse.move(700, 400); await page.mouse.down(); await page.mouse.move(950, 600, { steps: 5 }); await page.mouse.up(); await wait(1500); return page.evaluate(() => JSON.parse(localStorage.getItem('excalidraw') || '[]').map((e) => `${e.type} ${Math.round(e.width)}`)); } },
  { name: 'tldraw', url: 'https://www.tldraw.com/', wait: 9000, steps: async ({ page, wait }) => { await page.keyboard.press('r'); await page.mouse.move(700, 400); await page.mouse.down(); await page.mouse.move(950, 600, { steps: 5 }); await page.mouse.up(); await wait(1500); return count(page, '.tl-shape'); } },
  { name: 'drawio', url: 'https://app.diagrams.net/?splash=0&ui=min', wait: 9000, steps: ({ page }) => count(page, '.geDiagramContainer') },
  { name: 'codepen', url: 'https://codepen.io/trending', wait: 8000 },
  { name: 'codesandbox', url: 'https://codesandbox.io/embed/new?codemirror=1', wait: 15000, steps: async ({ page }) => page.frames().length > 1 },
  { name: 'stackblitz', url: 'https://stackblitz.com/edit/vitejs-vite-starter?embed=1&file=index.html', wait: 20000, steps: async ({ page }) => page.frames().map((f) => new URL(f.url(), 'http://x').hostname.replace(/^[^.]*--|^[a-z0-9-]{20,}\./, '')).slice(0, 5) },
  { name: 'vscode', url: 'https://vscode.dev/', wait: 15000, steps: async ({ page, until }) => { await page.keyboard.press('F1'); const palette = !!(await until(() => page.locator('.quick-input-widget').first().isVisible(), 6000)); return { palette, workbench: await count(page, '.monaco-workbench') }; } },
  { name: 'notion', url: 'https://www.notion.com/templates', wait: 8000 },
  { name: 'miro', url: 'https://miro.com/templates/', wait: 8000 },
  { name: 'chatgpt', url: 'https://chatgpt.com/', wait: 10000, steps: ({ page }) => count(page, '#prompt-textarea') },
  { name: 'claude', url: 'https://claude.ai/login', wait: 9000 },
  { name: 'gemini', url: 'https://gemini.google.com/app', wait: 10000, steps: ({ page }) => count(page, 'rich-textarea, .ql-editor') },
  { name: 'perplexity', url: 'https://www.perplexity.ai/', wait: 9000 },
  { name: 'deepl', url: 'https://www.deepl.com/en/translator', wait: 8000, steps: async ({ page, until }) => { await page.locator('d-textarea, [contenteditable=true]').first().click({ timeout: 8000 }); await page.keyboard.type('good morning'); return !!(await until(async () => (await page.locator('d-textarea').nth(1).innerText()).trim().length > 2, 12000)); } },
  { name: 'translate', url: 'https://translate.google.com/?sl=en&tl=ru&text=good%20morning&op=translate', steps: async ({ page, until }) => !!(await until(() => page.evaluate(() => /доброе утро/i.test(document.body.innerText)), 10000)) },
  { name: 'desmos', url: 'https://www.desmos.com/calculator', steps: async ({ page, wait }) => { await page.keyboard.type('y=x^2'); await wait(1500); return page.evaluate(() => window.Calc?.getExpressions?.().map((e) => e.latex)); } },
  { name: 'geogebra', url: 'https://www.geogebra.org/calculator', wait: 15000, steps: ({ page }) => count(page, 'canvas').then((n) => n > 0) },
  { name: 'shadertoy', url: 'https://www.shadertoy.com/view/XsX3RB', wait: 9000, steps: ({ page }) => page.evaluate(() => document.querySelector('#myFramerate')?.innerText !== '0.0 fps') },
  { name: 'threejs', url: 'https://threejs.org/examples/webgl_animation_keyframes.html', wait: 9000, steps: ({ page }) => count(page, 'canvas') },
  { name: 'webgpu', url: 'https://webgpu.github.io/webgpu-samples/?sample=rotatingCube', wait: 8000, steps: ({ page }) => page.frames().length },
  { name: 'speedtest', url: 'https://www.speedtest.net/', wait: 9000, steps: async ({ page, until }) => { await page.click('.start-text, .js-start-test', { timeout: 8000 }); return !!(await until(() => page.evaluate(() => parseFloat(document.querySelector('.download-speed')?.innerText) > 0), 40000)); }, limit: 70000 },
  { name: 'jitsi', url: 'https://meet.jit.si/BastionApiCheck#config.prejoinConfig.enabled=true', wait: 12000, steps: ({ page }) => page.evaluate(() => !!document.querySelector('[data-testid="prejoin.joinMeeting"], #premeeting-name-input')) },
  { name: 'chess', url: 'https://www.chess.com/play/computer', wait: 9000, steps: ({ page }) => count(page, 'wc-chess-board .piece, .board .piece') },
  { name: 'lichess', url: 'https://lichess.org/analysis', steps: async ({ page, until }) => { const sw = await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length)); await page.click('.ceval .switch, .ceval label', { timeout: 6000 }).catch(() => {}); return { pieces: await count(page, 'cg-board piece'), sw, engine: !!(await until(() => page.evaluate(() => /[-+]?\d\.\d/.test(document.querySelector('.ceval pearl')?.innerText || '')), 15000)) }; } },
  { name: '2048', url: 'https://play2048.co/', steps: ({ page }) => count(page, 'canvas, .tile').then((n) => n > 0) },
  { name: 'webrtc', url: 'https://webrtc.github.io/samples/src/content/datachannel/basic/', steps: async ({ page, until }) => { await page.click('#startButton'); await until(() => page.locator('#sendButton').isEnabled(), 6000); await page.fill('#dataChannelSend', 'ping'); await page.click('#sendButton'); await until(() => page.inputValue('#dataChannelReceive'), 4000); return page.inputValue('#dataChannelReceive'); } },
  { name: 'pdfjs', url: 'https://mozilla.github.io/pdf.js/web/viewer.html', wait: 8000, steps: ({ page }) => count(page, '.textLayer span').then((n) => n > 50) },
  { name: 'squoosh', url: 'https://squoosh.app/', wait: 5000, steps: async ({ page, until }) => { const data = await page.evaluate(() => new Promise((d) => { const c = document.createElement('canvas'); c.width = c.height = 300; c.getContext('2d').fillRect(0, 0, 150, 150); c.toBlob((b) => { const r = new FileReader(); r.onload = () => d(r.result.split(',')[1]); r.readAsDataURL(b); }); })); await page.setInputFiles('input[type=file]', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }); return !!(await until(() => page.evaluate(() => /\d+(\.\d+)?\s*(k?B)/.test(document.body.innerText) && document.querySelectorAll('canvas').length >= 2), 20000)); } },
  { name: 'monaco', url: 'https://microsoft.github.io/monaco-editor/playground.html', wait: 9000, steps: ({ page }) => count(page, '.monaco-editor').then((n) => n > 1) },
  { name: 'typescript', url: 'https://www.typescriptlang.org/play?#code/MYewdgzgLgBAbgQwE4QFwwEYFMZA', wait: 9000, steps: async ({ page, until }) => !!(await until(() => page.evaluate(() => window.ts && window.sandbox?.getRunnableJS && window.sandbox.getRunnableJS().then((x) => x.length > 0)), 12000)) },
  { name: 'pyodide', url: 'https://pyodide.org/en/stable/console.html', wait: 15000, limit: 70000, steps: async ({ page, until }) => { await page.keyboard.type('6*7'); await page.keyboard.press('Enter'); return !!(await until(() => page.evaluate(() => /\n\s*42/.test(document.body.innerText)), 40000)); } },
  { name: 'godbolt', url: 'https://godbolt.org/', wait: 9000, steps: async ({ page, until }) => !!(await until(() => page.evaluate(() => /imul|mov/.test(document.body.innerText)), 12000)) },
  { name: 'jupyterlite', url: 'https://jupyter.org/try-jupyter/lab/', wait: 15000, steps: ({ page }) => count(page, '.jp-LauncherCard').then((n) => n > 1) },
  { name: 'sketchfab', url: 'https://sketchfab.com/3d-models?features=downloadable', wait: 8000 },
  { name: 'deepseek', url: 'https://chat.deepseek.com/', wait: 9000 },
  { name: 'copilot', url: 'https://copilot.microsoft.com/', wait: 9000, steps: ({ page }) => count(page, 'textarea, [contenteditable=true]') },
  { name: 'grok', url: 'https://grok.com/', wait: 9000, steps: ({ page }) => count(page, 'textarea, [contenteditable=true]') },
  { name: 'huggingface', url: 'https://huggingface.co/spaces', wait: 7000 },
  { name: 'poki', url: 'https://poki.com/en/g/subway-surfers', wait: 15000, steps: async ({ page }) => page.frames().length > 1 },
  { name: 'webglreport', url: 'https://webglreport.com/?v=2', steps: ({ page }) => page.evaluate(() => /This browser supports WebGL 2/.test(document.body.innerText)) },
  { name: 'regex101', url: 'https://regex101.com/', wait: 8000, steps: ({ page }) => count(page, '.cm-editor, .CodeMirror') },
  { name: 'monkeytype', url: 'https://monkeytype.com/', wait: 9000, steps: ({ page }) => count(page, '#words .word').then((n) => n > 5) },
];
