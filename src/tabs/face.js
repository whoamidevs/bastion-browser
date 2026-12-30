// Что страница узнаёт о компьютере: те же вопросы, которые задают скрипты отпечатков.
// Спрашивают дважды: у открытой страницы и у интерфейса Bastion, где защиты нет, — по
// разнице видно, что подменено (src/app/shield.rs). Свои вопросы щит не считает слежкой:
// перед ними ему говорят «тихо» событием, имени которого сайт не знает.
(() => {
  const hush = (on) => { try { dispatchEvent(new CustomEvent('__BASTION__', { detail: { n: 'hush', a: [on] } })); } catch { /* нет окна */ } };
  const from = (read) => { try { const v = read(); return v === undefined || v === null ? '' : String(v); } catch { return ''; } };
  hush(true);
  try {
    const n = navigator;
    const ua = n.userAgentData;
    const brand = () => {
      const list = (ua && ua.brands) || [];
      const own = list.find((b) => /^(Microsoft Edge|Google Chrome|Opera|Vivaldi|YaBrowser)$/.test(b.brand)) || list.find((b) => b.brand === 'Chromium');
      if (own) return `${own.brand} ${own.version}`;
      const m = /(Edg|OPR|Firefox|Chrome|Version)\/([\d.]+)/.exec(n.userAgent);
      return m ? `${{ Edg: 'Microsoft Edge', OPR: 'Opera', Version: 'Safari' }[m[1]] || m[1]} ${m[2]}` : '';
    };
    const card = () => {
      const g = document.createElement('canvas').getContext('webgl');
      if (!g) return '';
      const e = g.getExtension('WEBGL_debug_renderer_info');
      const name = g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER);
      const lose = g.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      const m = /ANGLE \([^,]+, (.+?)(?: \(0x[0-9a-f]+\))?(?: Direct3D.*)?(?:,.*)?\)$/i.exec(name);
      return m ? m[1] : name;
    };
    const drawing = () => {
      const c = Object.assign(document.createElement('canvas'), { width: 220, height: 40 });
      const x = c.getContext('2d');
      x.font = '18px serif';
      x.fillStyle = '#069';
      x.fillText('Bastion Cwm fjord 😀', 4, 26);
      let h = 0;
      for (const v of x.getImageData(0, 0, 220, 40).data) h = (Math.imul(h, 31) + v) | 0;
      return (h >>> 0).toString(16).padStart(8, '0').toUpperCase();
    };
    const net = n.connection;
    return {
      browser: from(brand),
      system: from(() => (ua && ua.platform) || n.platform),
      langs: from(() => n.languages.join(', ')),
      zone: from(() => Intl.DateTimeFormat().resolvedOptions().timeZone),
      screen: from(() => `${screen.width}×${screen.height}`),
      window: from(() => `${outerWidth}×${outerHeight}, место ${screenX}:${screenY}`),
      page: from(() => `${innerWidth}×${innerHeight}`),
      cpu: from(() => n.hardwareConcurrency),
      memory: from(() => n.deviceMemory),
      gpu: from(card),
      canvas: from(drawing),
      net: from(() => (net ? `${net.effectiveType}, ${net.downlink} Мбит/с, ${net.rtt} мс` : '')),
      voices: from(() => (window.speechSynthesis ? speechSynthesis.getVoices().length : '')),
      from: from(() => document.referrer),
      gpc: from(() => (n.globalPrivacyControl ? 1 : '')),
    };
  } finally {
    hush(false);
  }
})()
