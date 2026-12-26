'use strict';
// Галерея фонов: рисованные пейзажи, космос, градиенты и узоры. Всё рисуется здесь же,
// из кода: ни файлов, ни сети. Пейзажи и узоры — SVG в адресе blob:, градиенты — CSS.
// Выбранный фон — настройка bgScene (id отсюда), применяет его applyLook в app.js.
//
// tone — какой это фон для текста поверх него: на тёмном текст новой вкладки светлый,
// на светлом — тёмный, какой бы ни была тема окна.
const Backdrops = (() => {
  const W = 1600;
  const H = 900;

  // Случайные числа с зерном: один и тот же фон всегда рисуется одинаково.
  function rnd(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const n1 = (v) => Math.round(v * 10) / 10;

  // ---------- из чего собираются картинки ----------
  let gid = 0;
  const lin = (stops, x2 = 0, y2 = 1) => {
    const id = `g${gid++}`;
    return [`url(#${id})`, `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a == null ? '' : ` stop-opacity="${a}"`}/>`).join('')}</linearGradient>`];
  };
  const rad = (stops) => {
    const id = `g${gid++}`;
    return [`url(#${id})`, `<radialGradient id="${id}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a == null ? '' : ` stop-opacity="${a}"`}/>`).join('')}</radialGradient>`];
  };
  const fillAll = ([ref, def]) => `${def}<rect width="${W}" height="${H}" fill="${ref}"/>`;
  const sky = (...stops) => fillAll(lin(stops));
  function glow(x, y, r, c, a = 0.8, ry = r) {
    const [ref, def] = rad([[0, c, a], [0.45, c, a * 0.35], [1, c, 0]]);
    return `${def}<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}" fill="${ref}"/>`;
  }
  const disc = (x, y, r, c, a = 1) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity="${a}"/>`;
  // Настоящая Луна, уменьшенная из moon.jpg: рисунок фона картинку по адресу подгрузить не может.
  const MOON = 'data:image/jpeg;base64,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';
  const moon = (x, y, r) => `<clipPath id="mn"><circle cx="${x}" cy="${y}" r="${r}"/></clipPath><image href="${MOON}" x="${x - r * 1.015}" y="${y - r * 1.015}" width="${r * 2.03}" height="${r * 2.03}" clip-path="url(#mn)"/>`;
  function stars(seed, count, maxY, c = '#fff') {
    const r = rnd(seed);
    let s = `<g fill="${c}">`;
    for (let i = 0; i < count; i++) {
      const y = r() * maxY;
      const big = r() > 0.93;
      s += `<circle cx="${n1(r() * W)}" cy="${n1(y)}" r="${big ? n1(1.4 + r()) : n1(0.4 + r() * 0.8)}" opacity="${n1((0.25 + r() * 0.75) * (1 - (y / maxY) * 0.6))}"/>`;
    }
    return s + '</g>';
  }
  // Гребень гор: ломаная с делением пополам; rough — насколько он изрезан.
  function ridge(seed, y, amp, rough = 0.52, steps = 7) {
    const r = rnd(seed);
    let p = [y + (r() - 0.5) * amp, y + (r() - 0.5) * amp];
    let a = amp;
    for (let i = 0; i < steps; i++) {
      const q = [];
      for (let k = 0; k < p.length - 1; k++) q.push(p[k], (p[k] + p[k + 1]) / 2 + (r() - 0.5) * a);
      q.push(p[p.length - 1]);
      p = q;
      a *= rough;
    }
    return p;
  }
  const area = (p, fill, extra = '') => `<path d="M0 ${H}L${p.map((y, i) => `${n1((i / (p.length - 1)) * W)} ${n1(y)}`).join('L')}L${W} ${H}Z" fill="${fill}"${extra}/>`;
  // Слой, который книзу тает в дымку.
  function layer(p, top, low) {
    const [ref, def] = lin([[0, top], [1, low]]);
    return def + area(p, ref);
  }
  // Плавная волна: холмы, дюны, море.
  function wave(seed, y, amp, len) {
    const r = rnd(seed);
    const [a, b, c] = [r() * 7, r() * 7, r() * 7];
    const p = [];
    for (let i = 0; i <= 80; i++) {
      const x = (i / 80) * W;
      p.push(y + amp * (0.6 * Math.sin(x / len + a) + 0.3 * Math.sin((x / len) * 2.1 + b) + 0.1 * Math.sin((x / len) * 4.7 + c)));
    }
    return p;
  }
  // Ельник по линии p: каждая ель — ярусы веток.
  function firs(seed, p, size, gap, fill) {
    const r = rnd(seed);
    let d = '';
    for (let x = -10; x < W + 20; x += gap * (0.55 + r() * 0.9)) {
      const at = Math.max(0, Math.min(p.length - 1, Math.round((x / W) * (p.length - 1))));
      const base = p[at] + size * 0.12;
      const h = size * (0.55 + r() * 0.6);
      const w = h * 0.2;
      d += `M${n1(x)} ${n1(base - h)}`;
      for (let k = 1; k <= 4; k++) d += `L${n1(x + w * (k / 4))} ${n1(base - h + (h * k) / 4)}L${n1(x + w * (k / 4) * 0.5)} ${n1(base - h + (h * k) / 4 - h * 0.02)}`;
      for (let k = 4; k >= 1; k--) d += `L${n1(x - w * (k / 4) * 0.5)} ${n1(base - h + (h * k) / 4 - h * 0.02)}L${n1(x - w * (k / 4))} ${n1(base - h + (h * k) / 4)}`;
      d += 'Z';
    }
    return area(p, fill) + `<path d="${d}" fill="${fill}"/>`;
  }
  // Дорожка света на воде.
  function glitter(seed, x, y0, spread, c) {
    const r = rnd(seed);
    let s = `<g fill="${c}">`;
    for (let i = 0; i < 90; i++) {
      const t = r() ** 1.3;
      const w = 20 + 90 * t * r() + 10;
      s += `<rect x="${n1(x + (r() - 0.5) * spread * (0.25 + t) - w / 2)}" y="${n1(y0 + 4 + t * (H - y0))}" width="${n1(w)}" height="${n1(1 + t * 3)}" rx="1.5" opacity="${n1(0.55 - t * 0.35 + r() * 0.1)}"/>`;
    }
    return s + '</g>';
  }
  function cloud(seed, y, count, c, a) {
    const r = rnd(seed);
    let s = '';
    for (let i = 0; i < count; i++) s += glow(n1(r() * W), n1(y + (r() - 0.5) * 120), n1(160 + r() * 280), c, n1(a * (0.6 + r() * 0.4) * 10) / 10, n1(14 + r() * 24));
    return s;
  }

  // ---------- картинки ----------
  const scenes = {
    dawn: () => sky([0, '#27345e'], [0.42, '#b0668c'], [0.66, '#f5a37c'], [0.85, '#ffdca3']) + glow(1080, 560, 560, '#ffe3ae', 0.9) + disc(1080, 560, 42, '#fff3d6')
      + cloud(4, 330, 7, '#ffd0c0', 0.35) + layer(ridge(11, 560, 240), '#a56a8b', '#f0aa8d') + layer(ridge(23, 650, 230), '#6d4a78', '#b87488') + layer(ridge(31, 740, 200), '#402f5b', '#6e4a72') + firs(5, ridge(47, 830, 90, 0.45), 85, 17, '#1d1a38'),
    alps: () => sky([0, '#0a1330'], [0.55, '#1f3a6b'], [1, '#6d90b8']) + stars(3, 260, 520) + glow(380, 190, 260, '#cfe0ff', 0.55) + disc(380, 190, 34, '#f2f6ff')
      + layer(ridge(63, 520, 330), '#4a6c9c', '#7ea0c4') + layer(ridge(71, 640, 260), '#2a4470', '#466a97') + layer(ridge(85, 750, 180), '#152647', '#27426c') + firs(9, ridge(90, 850, 70, 0.45), 95, 18, '#091227'),
    fog: () => sky([0, '#9db7b5'], [0.5, '#c9d6cd'], [1, '#e6e6d8']) + firs(2, ridge(101, 470, 170), 70, 13, '#9db5b0') + cloud(8, 560, 8, '#e3e9e0', 0.9) + firs(3, ridge(112, 590, 170), 95, 17, '#6c8d88')
      + cloud(9, 690, 8, '#ccd8d0', 0.8) + firs(4, ridge(123, 720, 140), 125, 22, '#3f625f') + cloud(10, 830, 6, '#8fa8a3', 0.55) + firs(6, ridge(134, 850, 90), 160, 30, '#1c3a3b'),
    aurora: () => sky([0, '#050b1f'], [0.6, '#0c2b3f'], [1, '#164a54']) + stars(21, 320, 640)
      + Array.from({ length: 44 }, (_, i) => {
        const t = i / 43;
        const x = 120 + t * 1360;
        const y = 330 + 90 * Math.sin(t * 7.5) - t * 70;
        const c = ['#4dffb8', '#3df0c4', '#48e0e6', '#6fb4ff', '#a57bff'][Math.min(4, Math.floor(t * 5))];
        return glow(n1(x), n1(y), 62, c, n1(3.4 + 2 * Math.sin(i * 1.9)) / 10, n1(230 + 70 * Math.sin(i * 1.3)));
      }).join('')
      + layer(ridge(140, 700, 190), '#0c2734', '#123b46') + firs(12, ridge(151, 820, 80, 0.45), 110, 19, '#040c17'),
    dunes: () => sky([0, '#f7c98b'], [0.4, '#fbdcae'], [0.62, '#fde9cc']) + glow(420, 260, 420, '#fff6df', 0.95) + disc(420, 260, 50, '#fffaf0')
      + layer(wave(3, 520, 60, 330), '#e6ae74', '#dd9a5e') + layer(wave(14, 610, 90, 300), '#d38b52', '#bf7443') + layer(wave(25, 720, 90, 360), '#b3653a', '#974f2f') + layer(wave(37, 830, 60, 280), '#7f3f29', '#5e2c20'),
    canyon: () => sky([0, '#3b1f4f'], [0.45, '#b04a5a'], [0.75, '#f08d56'], [1, '#ffc878']) + glow(800, 610, 520, '#ffd28a', 0.85) + disc(800, 600, 60, '#ffe9bd')
      + layer(ridge(301, 620, 130, 0.75, 6), '#b2503f', '#d8704a') + layer(ridge(312, 700, 190, 0.72, 6), '#7b3038', '#a7463f') + layer(ridge(323, 810, 160, 0.7, 6), '#3c1a2b', '#5a2432'),
    sunset: () => sky([0, '#2a2157'], [0.3, '#a13d74'], [0.5, '#f2705d'], [0.62, '#ffb765']) + glow(800, 540, 520, '#ffd98f', 0.9) + disc(800, 520, 72, '#fff0c2') + cloud(16, 300, 8, '#ff9d8a', 0.4)
      + fillAll(lin([[0, '#000', 0], [0.619, '#000', 0], [0.62, '#d2606a'], [0.75, '#7a3a6e'], [1, '#1f1a45']])) + glitter(17, 800, 558, 380, '#ffe2a8') + layer(wave(48, 850, 14, 210), '#1b173d', '#0f0d28'),
    moonsea: () => sky([0, '#04081a'], [0.6, '#12275a']) + stars(33, 300, 520) + glow(1120, 250, 420, '#b9d0ff', 0.6) + disc(1120, 250, 58, '#eef4ff')
      + fillAll(lin([[0, '#000', 0], [0.619, '#000', 0], [0.62, '#1c3a75'], [1, '#050b20']])) + glitter(34, 1120, 558, 300, '#dfeaff') + layer(ridge(160, 600, 90), '#0a1534', '#0d1c42') + `<rect y="640" width="${W}" height="${H - 640}" fill="#0a1636" opacity=".55"/>` + glitter(35, 1120, 640, 300, '#dfeaff'),
    moonreal: () => sky([0, '#04081a'], [0.6, '#12275a']) + stars(33, 300, 520) + glow(1120, 250, 420, '#b9d0ff', 0.6) + moon(1120, 250, 92)
      + fillAll(lin([[0, '#000', 0], [0.619, '#000', 0], [0.62, '#1c3a75'], [1, '#050b20']])) + glitter(34, 1120, 558, 300, '#dfeaff') + layer(ridge(160, 600, 90), '#0a1534', '#0d1c42') + `<rect y="640" width="${W}" height="${H - 640}" fill="#0a1636" opacity=".55"/>` + glitter(35, 1120, 640, 300, '#dfeaff'),
    lake: () => {
      const back = ridge(171, 430, 300);
      const mid = ridge(182, 500, 190);
      const mirror = (g) => `<g transform="translate(0 1120) scale(1 -1)" opacity=".5">${g}</g>`;
      const hills = `${`<path d="M0 560L${back.map((y, i) => `${n1((i / (back.length - 1)) * W)} ${n1(Math.min(560, y))}`).join('L')}L${W} 560Z" fill="#7d9cb8"/>`}${`<path d="M0 560L${mid.map((y, i) => `${n1((i / (mid.length - 1)) * W)} ${n1(Math.min(560, y))}`).join('L')}L${W} 560Z" fill="#44688a"/>`}`;
      return sky([0, '#7fb2d9'], [0.55, '#dcebf0']) + cloud(18, 170, 8, '#ffffff', 0.8) + hills + `<rect y="560" width="${W}" height="340" fill="#a8cbdd"/>` + mirror(hills) + fillAll(lin([[0, '#000', 0], [0.62, '#5d94b5', 0], [1, '#2d6284', 0.85]])) + firs(19, wave(59, 870, 22, 300), 120, 24, '#173447');
    },
    winter: () => sky([0, '#b9cfe6'], [0.6, '#e9eff6']) + glow(1200, 200, 420, '#ffffff', 0.9) + layer(ridge(191, 520, 260), '#c0d2e5', '#e4ecf5') + layer(ridge(203, 620, 190), '#a3bbd4', '#d6e2ee') + firs(22, wave(70, 740, 30, 300), 110, 22, '#5e7d9b') + layer(wave(81, 790, 26, 340), '#f7fafd', '#dfe9f3') + (() => {
      const r = rnd(5);
      let s = '<g fill="#fff">';
      for (let i = 0; i < 160; i++) s += `<circle cx="${n1(r() * W)}" cy="${n1(r() * H)}" r="${n1(1 + r() * 2.4)}" opacity="${n1(0.4 + r() * 0.6)}"/>`;
      return s + '</g>';
    })(),
    sakura: () => sky([0, '#f7c6d3'], [0.55, '#fde4e3'], [1, '#fff3ea']) + disc(1150, 300, 130, '#f58a8f', 0.75) + layer(ridge(211, 560, 200, 0.42), '#dfa4bd', '#f4cdd5') + layer(wave(92, 680, 60, 280), '#c77d9f', '#e2a5b9') + layer(wave(103, 790, 50, 330), '#96527d', '#b56f92') + (() => {
      const r = rnd(8);
      let s = '<g fill="#ee8fab">';
      for (let i = 0; i < 70; i++) { const [x, y] = [n1(r() * W), n1(r() * H)]; s += `<ellipse cx="${x}" cy="${y}" rx="${n1(4 + r() * 4)}" ry="${n1(2 + r() * 2)}" transform="rotate(${Math.round(r() * 180)} ${x} ${y})" opacity="${n1(0.5 + r() * 0.5)}"/>`; }
      return s + '</g>';
    })(),
    meadow: () => sky([0, '#69b7e8'], [0.6, '#d5eef5']) + glow(300, 180, 330, '#fffbe0', 0.95) + disc(300, 180, 46, '#fffdf0') + cloud(26, 230, 9, '#ffffff', 0.9) + layer(ridge(221, 540, 130, 0.4), '#8fbecb', '#b9dbd2') + layer(wave(114, 620, 50, 320), '#7dbb79', '#a0cf83') + layer(wave(125, 720, 60, 280), '#4f9a5b', '#6fb364') + layer(wave(136, 830, 40, 340), '#2c6e47', '#3f8850'),
    city: () => sky([0, '#0d1030'], [0.55, '#45306e'], [0.85, '#c2567a'], [1, '#ff9a6b']) + stars(41, 160, 420) + glow(800, 760, 760, '#ff9f7a', 0.5) + [[7, 430, '#3a2b62', 0.25], [13, 560, '#231d49', 0.5], [19, 680, '#0f1028', 0.8]].map(([seed, top, c, lit]) => {
      const r = rnd(seed);
      let d = '';
      let w = '';
      for (let x = -10; x < W;) {
        const bw = Math.round(44 + r() * 70);
        const y = Math.round(top + r() * 170);
        d += `M${x} ${H}V${y}h${bw}V${H}Z`;
        if (r() > 0.8) d += `M${x + bw / 2 - 1.5} ${y}v-46h3v46Z`;
        for (let wy = y + 14; wy < H; wy += 17) for (let wx = x + 9; wx < x + bw - 10; wx += 13) if (r() < 0.2 * lit) w += `M${wx} ${wy}h5v7h-5Z`;
        x += bw + Math.round(r() * 8);
      }
      return `<path d="${d}" fill="${c}"/><path d="${w}" fill="#ffd58a" opacity="${lit}"/>`;
    }).join(''),
    island: () => sky([0, '#1c9fc4'], [0.5, '#9fe3e4'], [0.6, '#e8f9ee']) + glow(1250, 190, 360, '#fffbe2', 0.95) + disc(1250, 190, 52, '#fffdf2') + cloud(29, 300, 7, '#ffffff', 0.85) + fillAll(lin([[0, '#000', 0], [0.599, '#000', 0], [0.6, '#2bb5bf'], [0.85, '#0f7f9c'], [1, '#0a5a7b']])) + `<path d="M260 542Q420 400 560 452T900 542Z" fill="#2f8f6b"/><path d="M220 545Q560 520 960 545Q600 566 220 545Z" fill="#f3dfae"/>` + glitter(36, 1250, 548, 420, '#ffffff'),

    autumn: () => sky([0, '#f3c98f'], [0.6, '#fbe6c4']) + glow(1050, 230, 420, '#fff4d6', 0.9) + layer(ridge(231, 500, 190, 0.45), '#d9a06b', '#ecc391') + firs(61, ridge(232, 610, 130), 95, 15, '#c9763a') + cloud(62, 640, 6, '#fbe3bd', 0.6)
      + firs(63, ridge(233, 730, 110), 125, 19, '#9c4524') + firs(64, ridge(234, 850, 80), 160, 27, '#54241c'),
    lavender: () => sky([0, '#5b4a9c'], [0.5, '#e08bb0'], [0.62, '#ffd3a8']) + glow(1130, 500, 480, '#ffe3b0', 0.9) + disc(1130, 480, 46, '#fff3d6') + layer(ridge(241, 520, 110, 0.42), '#7a5fa3', '#a878b0') + '<rect y="570" width="1600" height="330" fill="#4c3684"/>' + (() => {
      const r = rnd(65);
      let q = '';
      // Ряды кустов сходятся к горизонту.
      for (let i = -16; i <= 16; i++) q += `<path d="M${800 + i * 26} 570L${800 + i * 190 - 62} 900h124Z" fill="${i % 2 ? '#7d5cc0' : '#6a4aac'}"/>`;
      q += '<g fill="#c9a4f0">';
      for (let i = 0; i < 700; i++) { const t = r() ** 0.6; const row = Math.round((r() - 0.5) * 32); q += `<circle cx="${n1(800 + row * (26 + 164 * t) + (r() - 0.5) * 100 * t)}" cy="${n1(572 + t * 328)}" r="${n1(0.6 + t * 3.4)}" opacity="${n1(0.3 + r() * 0.6)}"/>`; }
      return q + '</g>';
    })(),
    volcano: () => {
      const [cone, def] = lin([[0, '#5c2230'], [1, '#1c0f1c']]);
      return sky([0, '#120a1c'], [0.6, '#54202c'], [1, '#c24a2a']) + stars(66, 180, 380) + glow(800, 300, 420, '#ff6a2a', 0.7) + cloud(67, 190, 7, '#3a1a28', 0.7) + layer(ridge(251, 660, 150), '#48202c', '#7a2e2c') + def
        + `<path d="M330 900Q640 640 728 330Q800 350 872 330Q960 640 1270 900Z" fill="${cone}"/><path d="M728 330Q800 350 872 330Q800 312 728 330Z" fill="#ffd36b"/><path d="M770 340Q760 460 700 560T640 760L664 762Q700 660 742 580T800 344Z" fill="#ff7a2e"/><path d="M826 340Q850 470 880 540T950 720L934 726Q880 640 852 560T806 344Z" fill="#ff5a24"/>` + (() => {
          const r = rnd(68);
          let q = '<g fill="#ffb45e">';
          for (let i = 0; i < 90; i++) { const a = (r() - 0.5) * 2.2; const d = 40 + r() * 260; q += `<circle cx="${n1(800 + Math.sin(a) * d)}" cy="${n1(330 - Math.cos(a) * d)}" r="${n1(0.8 + r() * 2.4)}" opacity="${n1(1 - d / 330)}"/>`; }
          return q + '</g>';
        })() + firs(69, wave(151, 870, 18, 240), 80, 20, '#0c060e');
    },
    clouds: () => sky([0, '#4a7fc8'], [0.45, '#a9cdee'], [0.7, '#ffe2cf'], [1, '#fff3ea']) + glow(1180, 380, 420, '#fff6da', 0.95) + disc(1180, 380, 44, '#fffdf2') + layer(ridge(261, 590, 220), '#7d95ba', '#c9cfe0') + [[620, '#f2dfe0'], [700, '#fbe9e4'], [790, '#ffffff']].map(([y, c], k) => {
      const r = rnd(70 + k);
      let q = '';
      for (let x = -60; x < W + 80; x += 60 + r() * 60) q += disc(n1(x), n1(y + 40 + r() * 40), n1(70 + r() * 60), c);
      return `<g opacity=".85">${q}</g><rect y="${y + 60}" width="${W}" height="${H}" fill="${c}"/>`;
    }).join(''),
    underwater: () => sky([0, '#27a3c4'], [0.4, '#0d6a97'], [1, '#04203f']) + Array.from({ length: 7 }, (_, i) => { const [f, d] = lin([[0, '#d8fbff', 0.4], [1, '#d8fbff', 0]]); return `${d}<path d="M${180 + i * 190} -10h${50 + (i % 3) * 30}L${60 + i * 230 + 150} 760h-${140 + (i % 2) * 60}Z" fill="${f}"/>`; }).join('') + (() => {
      const r = rnd(73);
      let q = '<g fill="none" stroke="#cdf6ff" stroke-width="1.6">';
      for (let i = 0; i < 80; i++) q += `<circle cx="${n1(r() * W)}" cy="${n1(r() * H)}" r="${n1(2 + r() ** 3 * 16)}" opacity="${n1(0.2 + r() * 0.4)}"/>`;
      q += '</g><g fill="#06304f">';
      for (let i = 0; i < 26; i++) { const x = n1(940 + (r() - 0.5) * 420); const y = n1(330 + (r() - 0.5) * 190); q += `<path d="M${x} ${y}q14 -9 30 0l9 -6v12l-9 -6q-16 9 -30 0Z"/>`; }
      return q + '</g>';
    })() + layer(wave(152, 790, 46, 240), '#07395c', '#03182f') + (() => {
      const r = rnd(74);
      let q = '<g fill="none" stroke-linecap="round" stroke-width="9">';
      for (let i = 0; i < 46; i++) { const x = r() * W; const h = 60 + r() * 150; q += `<path d="M${n1(x)} 900q${n1(26 * (r() - 0.5))} -${n1(h / 2)} 0 -${n1(h / 2)}t${n1(20 * (r() - 0.5))} -${n1(h / 2)}" stroke="${['#0f6a5e', '#0a4c55', '#c2577a'][Math.floor(r() * 3)]}" opacity=".8"/>`; }
      return q + '</g>';
    })(),
    bamboo: () => sky([0, '#dcebc0'], [1, '#8db877']) + glow(800, 260, 620, '#fbffe2', 0.95) + [[75, 34, 9, '#a7c98c'], [76, 24, 18, '#6da05c'], [77, 13, 32, '#2f6b3d']].map(([seed, count, w, c]) => {
      const r = rnd(seed);
      let q = `<g fill="${c}">`;
      for (let i = 0; i < count; i++) {
        const x = n1(((i + r() * 0.8) / count) * W);
        for (let y = -r() * 120; y < H; y += w * 6.5) q += `<rect x="${x}" y="${n1(y)}" width="${w}" height="${n1(w * 6.5 - 3)}" rx="${n1(w / 7)}"/>`;
        for (let k = 0; k < 7; k++) { const [y, a] = [n1(r() * H), Math.round(r() * 60 + (r() > 0.5 ? 0 : 130))]; q += `<path d="M0 0q${w * 2.4} -${n1(w * 0.6)} ${n1(w * 4.6)} 0q-${n1(w * 2.2)} ${n1(w * 0.6)} -${n1(w * 4.6)} 0Z" transform="translate(${x + w / 2} ${y}) rotate(${a})"/>`; }
      }
      return q + '</g>';
    }).join(''),
    fjord: () => sky([0, '#33506e'], [0.4, '#8ea9b8'], [0.58, '#e5d9c6']) + cloud(78, 230, 8, '#dfe6e6', 0.5) + '<path d="M0 560V210L120 160L230 250L330 230L470 400L560 430L700 560Z" fill="#4b6577"/><path d="M1600 560V130L1490 190L1390 160L1260 320L1130 370L1010 500L930 560Z" fill="#3a5265"/><path d="M0 570V340L110 330L240 470L420 570Z" fill="#253a4a"/><path d="M1600 570V350L1480 400L1360 500L1200 570Z" fill="#1c2f3e"/><path d="M120 160L230 250L200 262L170 230L140 250L100 215L60 240L45 192ZM1490 190L1390 160L1340 224L1390 210L1420 250L1470 226L1510 262L1540 170Z" fill="#eef3f5" opacity=".9"/>' + fillAll(lin([[0, '#000', 0], [0.615, '#000', 0], [0.62, '#a9b7b8'], [0.75, '#557488'], [1, '#152a3a']])) + glitter(79, 800, 558, 420, '#fff3dc'),
    lighthouse: () => sky([0, '#101a3c'], [0.5, '#56407a'], [0.64, '#e08a7c']) + stars(80, 200, 380) + fillAll(lin([[0, '#000', 0], [0.639, '#000', 0], [0.64, '#6a4c80'], [1, '#0d1330']])) + glitter(81, 420, 576, 420, '#ffc9a8') + '<path d="M1168 300L-20 90V330Z" fill="#fff2c2" opacity=".2"/><path d="M1168 300L-20 170V260Z" fill="#fff2c2" opacity=".22"/>' + glow(1168, 300, 130, '#fff2c2', 0.9) + '<path d="M930 900Q960 700 1080 660T1300 650T1600 740V900Z" fill="#0c1024"/><path d="M1130 664L1146 330H1190L1206 664Z" fill="#e9e2dc"/><path d="M1142 420h52l4 74h-60ZM1134 580h68l4 74h-76Z" fill="#c8434a"/><path d="M1138 330h60v-8h-60ZM1150 322v-40h36v40ZM1144 282l24 -26l24 26Z" fill="#1b1e35"/><rect x="1155" y="288" width="26" height="28" fill="#fff6d2"/>',
    oasis: () => sky([0, '#0c1238'], [0.5, '#3a2a6b'], [0.72, '#c86a6b']) + stars(82, 320, 520) + disc(330, 200, 48, '#f6ecd2') + disc(350, 188, 46, '#141a45') + layer(wave(153, 600, 50, 300), '#7a3f63', '#8f4a5e') + layer(wave(154, 690, 60, 260), '#4f2a52', '#6a3553') + layer(wave(155, 800, 44, 330), '#26163a', '#1a102c') + [[1130, 800, 250], [1210, 815, 190], [1050, 820, 170]].map(([x, y, h]) => `<g fill="none" stroke="#120b22" stroke-linecap="round"><path d="M${x} ${y}q${h * 0.12} -${h * 0.5} ${h * 0.05} -${h}" stroke-width="${n1(h / 18)}"/>${[-150, -115, -70, -30, 10, 40, 175].map((a) => { const t = (a * Math.PI) / 180; const l = h * 0.42; return `<path d="M${x + h * 0.05} ${y - h}q${n1(Math.cos(t) * l * 0.6)} ${n1(Math.sin(t) * l * 0.6 - l * 0.16)} ${n1(Math.cos(t) * l)} ${n1(Math.sin(t) * l + l * 0.3)}" stroke-width="${n1(h / 22)}"/>`; }).join('')}</g>`).join(''),
    iceberg: () => sky([0, '#a9d3ea'], [0.42, '#e6f4f8']) + glow(380, 170, 330, '#ffffff', 0.9) + cloud(83, 150, 7, '#ffffff', 0.8) + fillAll(lin([[0, '#000', 0], [0.439, '#000', 0], [0.44, '#3aa0c4'], [0.7, '#0f5f8c'], [1, '#06304f']])) + '<path d="M610 396L700 236L760 270L840 150L930 260L1000 246L1090 396Z" fill="#f5fbfd"/><path d="M840 150L800 396H610L700 236L760 270Z" fill="#d3e8f1"/><path d="M560 400H1140L1080 560L1010 610L960 760L860 850L780 720L690 640L620 520Z" fill="#8fd6ea" opacity=".55"/><path d="M850 400L860 850L780 720L690 640L620 520L560 400Z" fill="#5fb4d2" opacity=".45"/>',
    mill: () => sky([0, '#f28f6b'], [0.45, '#ffcf8f'], [0.75, '#fff0cc']) + glow(560, 520, 480, '#fff3c9', 0.95) + disc(560, 520, 70, '#fffbe6') + cloud(84, 220, 7, '#ffe6cf', 0.7) + layer(wave(156, 640, 36, 340), '#cf9a5c', '#dcae6c') + '<path d="M1096 690L1112 480H1168L1184 690Z" fill="#6e3a34"/><path d="M1106 484Q1140 436 1174 484Z" fill="#4c2529"/><g fill="#5b2f2f"><g transform="rotate(24 1140 486)"><path d="M1136 486V330h26v130ZM1144 486V642h-26V512ZM1140 482H1296v26H1166ZM1140 490H984v-26H1114Z"/></g></g>' + layer(wave(157, 730, 40, 280), '#a96a3f', '#b87a45') + layer(wave(158, 830, 34, 320), '#6d3b2c', '#532a26'),
    rain: () => sky([0, '#1b2530'], [1, '#33485a']) + [['#ffb35c', 300, 620], ['#ff6b5c', 520, 700], ['#5cc8ff', 830, 640], ['#ffd98a', 1080, 690], ['#8fffb0', 1330, 620], ['#ff8fc0', 1480, 720], ['#ffe3b0', 110, 720], ['#ffb35c', 690, 560]].map(([c, x, y], i) => glow(x, y, 150 + (i % 3) * 40, c, 0.75) + disc(x, y, 34 + (i % 3) * 12, c, 0.3)).join('') + (() => {
      const r = rnd(85);
      let q = '';
      for (let i = 0; i < 360; i++) { const [x, y, d] = [n1(r() * W), n1(r() * H), n1(1.4 + r() ** 3 * 9)]; q += `<ellipse cx="${x}" cy="${y}" rx="${d}" ry="${n1(d * 1.15)}" fill="#dfeefa" opacity="${n1(0.15 + r() * 0.3)}"/>`; if (d > 6) q += `<path d="M${x} ${y}v-${n1(60 + r() * 200)}" stroke="#dfeefa" stroke-width="${n1(d * 0.7)}" stroke-linecap="round" opacity=".12"/>`; }
      return q;
    })(),

    starry: () => sky([0, '#03040f'], [1, '#0d1330']) + glow(500, 300, 700, '#28346e', 0.5) + stars(51, 620, 1500) + stars(52, 40, 1500, '#ffe6bd') + stars(53, 40, 1500, '#bcd4ff'),
    milky: () => sky([0, '#05060f'], [1, '#0b0f22']) + `<g transform="rotate(-28 800 450)">${glow(800, 450, 1150, '#6d6bb5', 0.5, 210)}${glow(800, 450, 900, '#d9a6c0', 0.35, 90)}${glow(520, 440, 320, '#ffd9b0', 0.4, 70)}${glow(1060, 470, 360, '#8fb7ff', 0.35, 80)}${(() => { const r = rnd(54); let s = '<g fill="#fff">'; for (let i = 0; i < 700; i++) { const g = (r() + r() + r() - 1.5) / 1.5; s += `<circle cx="${n1(r() * 1900 - 150)}" cy="${n1(450 + g * 210)}" r="${n1(0.3 + r() * 0.9)}" opacity="${n1(0.3 + r() * 0.6)}"/>`; } return s + '</g>'; })()}</g>` + stars(55, 260, 1500),
    nebula: () => sky([0, '#0a0618'], [1, '#120a2a']) + glow(420, 320, 620, '#c0378f', 0.5, 420) + glow(980, 540, 700, '#3b4fd8', 0.55, 460) + glow(700, 430, 420, '#ff8f6b', 0.4, 260) + glow(1240, 260, 380, '#27c4c9', 0.35, 280) + glow(640, 480, 180, '#ffe2c8', 0.45, 120) + stars(56, 420, 1500),
    planet: () => {
      const [body, d1] = lin([[0, '#f6b27a'], [0.35, '#d9775f'], [0.7, '#7a3f6b'], [1, '#2a1c47']], 0.9, 1);
      const [dark, d2] = lin([[0, '#000', 0], [0.55, '#05030f', 0.15], [1, '#05030f', 0.9]], 0.8, 0.8);
      return sky([0, '#070716'], [1, '#17122e']) + stars(57, 420, 1500) + glow(1150, 520, 620, '#c8644f', 0.28) + d1 + d2
        + '<g transform="rotate(-18 1150 520)"><path d="M730 520a420 92 0 0 1 840 0" fill="none" stroke="#e8c39a" stroke-width="26" opacity=".45"/></g>'
        + `<circle cx="1150" cy="520" r="250" fill="${body}"/><circle cx="1150" cy="520" r="250" fill="${dark}"/>`
        + '<g transform="rotate(-18 1150 520)" fill="none"><path d="M730 520a420 92 0 0 0 840 0" stroke="#f0d2ab" stroke-width="26" opacity=".85"/><path d="M768 520a382 74 0 0 0 764 0" stroke="#8d5f6e" stroke-width="7" opacity=".8"/></g>' + disc(330, 230, 26, '#b9c3e6') + disc(338, 236, 26, '#0b0a1c', 0.55);
    },

    galaxy: () => sky([0, '#04040f'], [1, '#0c0a20']) + stars(86, 420, 1500) + `<g transform="translate(860 440) rotate(-24) scale(1 .5)">${glow(0, 0, 620, '#5b57c9', 0.5)}${glow(0, 0, 260, '#ffd9ae', 0.95)}${(() => {
      const r = rnd(87);
      let q = '';
      for (let i = 0; i < 1100; i++) {
        const t = r();
        const a = t * 8.4 + (i % 2) * Math.PI + (r() - 0.5) * 0.8;
        const d = 40 + t * 560 + (r() - 0.5) * 60;
        q += `<circle cx="${n1(Math.cos(a) * d)}" cy="${n1(Math.sin(a) * d)}" r="${n1(0.8 + r() * 2.2)}" fill="${['#fff', '#b9c6ff', '#ffc8e0', '#ffe6bd'][Math.floor(r() * 4)]}" opacity="${n1(0.9 - t * 0.5)}"/>`;
      }
      return q;
    })()}</g>`,
    blackhole: () => sky([0, '#030308'], [1, '#0a0710']) + stars(88, 420, 1500) + glow(820, 440, 620, '#ff7a2e', 0.35, 420) + '<g fill="none"><circle cx="820" cy="440" r="172" stroke="#ffcf8a" stroke-width="16" opacity=".85"/><circle cx="820" cy="440" r="190" stroke="#ff8a3c" stroke-width="26" opacity=".35"/></g><circle cx="820" cy="440" r="164" fill="#000"/>' + `<g transform="rotate(-8 820 440)">${glow(820, 452, 560, '#ffb45e', 0.95, 36)}${glow(820, 452, 360, '#fff3d6', 0.95, 13)}</g>`,
    earthrise: () => {
      const [sea, d1] = lin([[0, '#6fc3f2'], [0.6, '#1f66b8'], [1, '#071a40']], 0.6, 1);
      return sky([0, '#020309'], [1, '#080b18']) + stars(89, 380, 1500) + glow(800, 360, 330, '#4c9ce8', 0.55) + d1 + `<clipPath id="ec"><circle cx="800" cy="360" r="190"/></clipPath><circle cx="800" cy="360" r="190" fill="${sea}"/><g clip-path="url(#ec)"><path d="M660 250q60 -50 130 -30t40 70t-70 50t-40 60t-70 -30ZM860 330q70 -40 120 10t-20 120t-90 -20ZM720 470q50 -20 80 20t-60 50Z" fill="#4f9a62" opacity=".85"/><g fill="none" stroke="#fff" stroke-linecap="round" opacity=".7"><path d="M640 320q90 -40 190 0t180 -20" stroke-width="14"/><path d="M620 420q100 30 200 0t190 20" stroke-width="10"/><path d="M700 220q80 20 160 -10" stroke-width="9"/></g></g>` + layer(wave(159, 760, 34, 380), '#8d8f98', '#3b3d47') + (() => { const r = rnd(90); let q = ''; for (let i = 0; i < 40; i++) { const [x, y, w] = [n1(r() * W), n1(810 + r() * 90), n1(8 + r() * 46)]; q += `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${n1(w * 0.24)}" fill="#2b2d36" opacity=".6"/><ellipse cx="${x}" cy="${n1(y + w * 0.06)}" rx="${n1(w * 0.9)}" ry="${n1(w * 0.18)}" fill="#6c6e78" opacity=".6"/>`; } return q; })();
    },
    mars: () => sky([0, '#2a1420'], [0.5, '#a8543c'], [0.75, '#e79b6b']) + stars(91, 120, 300) + glow(1180, 330, 260, '#dbe9ff', 0.6) + disc(1180, 330, 18, '#f4f8ff') + disc(420, 190, 16, '#d9b39a', 0.7) + layer(ridge(271, 590, 170, 0.62), '#b0553a', '#cc7650') + layer(ridge(272, 690, 110, 0.6), '#86382b', '#a34c36') + layer(wave(160, 800, 36, 260), '#5a231f', '#3c1719') + (() => { const r = rnd(92); let q = '<g fill="#2c1013">'; for (let i = 0; i < 60; i++) { const w = 4 + r() ** 2 * 30; q += `<ellipse cx="${n1(r() * W)}" cy="${n1(820 + r() * 75)}" rx="${n1(w)}" ry="${n1(w * 0.45)}"/>`; } return q + '</g>'; })(),
    comet: () => sky([0, '#040818'], [1, '#132248']) + stars(93, 420, 1500) + `<g transform="rotate(-26 1080 300)">${(() => { const [f, d] = lin([[0, '#bfe6ff', 0.75], [1, '#5c9cff', 0]], 1, 0); return `${d}<path d="M1080 284Q1500 180 1900 60V540Q1500 420 1080 316Z" fill="${f}" opacity=".6"/><path d="M1080 288Q1500 250 1900 230V370Q1500 350 1080 312Z" fill="${f}"/>`; })()}</g>` + glow(1080, 300, 110, '#e8f6ff', 1) + disc(1080, 300, 14, '#fff') + firs(94, ridge(281, 850, 90, 0.45), 95, 18, '#050a18'),

    waves: () => sky([0, '#0c1f3f'], [1, '#0c1f3f']) + ['#12305c', '#17427a', '#1b5796', '#2370ad', '#3a8fc4', '#6fb6d8'].map((c, i) => area(wave(400 + i * 7, 300 + i * 105, 62, 230), c)).join(''),
    peach: () => sky([0, '#fff1e6'], [1, '#fff1e6']) + ['#ffe0cc', '#ffcdb2', '#ffb4a2', '#e5989b', '#b5838d'].map((c, i) => area(wave(440 + i * 9, 370 + i * 110, 70, 250), c)).join(''),
    topo: () => {
      let s = '<g fill="none" stroke="#7fd1a0" stroke-width="1.4">';
      for (const [cx, cy, seed] of [[380, 330, 1], [1180, 600, 2]]) {
        const r = rnd(seed + 60);
        const ph = [r() * 7, r() * 7, r() * 7];
        for (let k = 1; k < 24; k++) {
          let d = '';
          for (let i = 0; i <= 72; i++) {
            const t = (i / 72) * Math.PI * 2;
            const q = k * 34 * (1 + 0.16 * Math.sin(2 * t + ph[0]) + 0.1 * Math.sin(3 * t + ph[1] + k * 0.12) + 0.05 * Math.sin(5 * t + ph[2]));
            d += `${i ? 'L' : 'M'}${n1(cx + q * 1.25 * Math.cos(t))} ${n1(cy + q * Math.sin(t))}`;
          }
          s += `<path d="${d}Z" opacity="${n1(0.38 - k * 0.012) || 0.1}"/>`;
        }
      }
      return sky([0, '#0d1a17'], [1, '#12241f']) + s + '</g>';
    },
    grid: () => sky([0, '#160b2e'], [0.6, '#3a1259'], [0.601, '#12071f'], [1, '#1f0b35']) + glow(800, 540, 620, '#ff4fa3', 0.5) + (() => {
      const [sun, def] = lin([[0, '#ffd45e'], [1, '#ff3f8e']]);
      let s = `${def}<clipPath id="sc"><path d="M0 0H1600V400H0ZM0 412H1600V440H0ZM0 454H1600V476H0ZM0 492H1600V508H0ZM0 526H1600V540H0Z"/></clipPath><circle cx="800" cy="400" r="190" fill="${sun}" clip-path="url(#sc)"/><rect y="540" width="${W}" height="360" fill="#14071f"/><g stroke="#ff5fc0" stroke-width="1.6" opacity=".75">`;
      for (let i = -24; i <= 24; i++) s += `<path d="M${800 + i * 34} 540L${800 + i * 190} 900"/>`;
      for (let i = 0; i < 13; i++) { const y = n1(540 + 360 * (i / 12) ** 2.1); s += `<path d="M0 ${y}H${W}"/>`; }
      return s + '</g>';
    })() + stars(61, 120, 360),
    hex: () => {
      const r = rnd(62);
      let s = '';
      const q = 46;
      for (let row = 0; row < 14; row++) for (let col = -1; col < 21; col++) {
        const x = col * q * 1.732 + (row % 2 ? q * 0.866 : 0);
        const y = row * q * 1.5;
        const v = r();
        s += `<path d="M${n1(x)} ${n1(y - q + 2)}l${n1(q * 0.866 - 1.7)} ${q / 2 - 1}v${q - 2}l${n1(1.7 - q * 0.866)} ${q / 2 - 1}l${n1(1.7 - q * 0.866)} ${1 - q / 2}v${2 - q}Z" fill="${v > 0.93 ? '#4c7dff' : v > 0.82 ? '#28407e' : '#18213c'}" opacity="${n1(0.45 + r() * 0.55)}"/>`;
      }
      return sky([0, '#0b1020'], [1, '#0b1020']) + s;
    },
    poly: () => {
      const r = rnd(63);
      const [nx, ny] = [14, 8];
      const pt = [];
      for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) pt.push([(x + (x && x < nx ? (r() - 0.5) * 0.7 : 0)) * (W / nx), (y + (y && y < ny ? (r() - 0.5) * 0.7 : 0)) * (H / ny)]);
      let s = '';
      const tri = (a, b, c) => {
        const cx = (a[0] + b[0] + c[0]) / 3 / W;
        const cy = (a[1] + b[1] + c[1]) / 3 / H;
        const col = `hsl(${Math.round(265 - cx * 85 + cy * 20)} ${Math.round(48 + r() * 8)}% ${Math.round(20 + cx * 12 + cy * 10 + r() * 7)}%)`;
        s += `<path d="M${[a, b, c].map((p) => p.map(n1).join(' ')).join('L')}Z" fill="${col}" stroke="${col}"/>`;
      };
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        const i = y * (nx + 1) + x;
        const [a, b, c, d] = [pt[i], pt[i + 1], pt[i + nx + 1], pt[i + nx + 2]];
        if (r() > 0.5) { tri(a, b, c); tri(b, d, c); } else { tri(a, b, d); tri(a, d, c); }
      }
      return s;
    },
    bauhaus: () => {
      const r = rnd(64);
      const cs = ['#e4572e', '#f3a712', '#29335c', '#669bbc', '#f0ead6', '#a8c686'];
      const q = 200;
      let s = '';
      for (let y = 0; y < 5; y++) for (let x = 0; x < 8; x++) {
        const [a, b] = [Math.floor(r() * 6), 1 + Math.floor(r() * 5)];
        const [c1, c2] = [cs[a], cs[(a + b) % 6]];
        const [px, py] = [x * q, y * q];
        const k = Math.floor(r() * 4);
        const turn = `transform="rotate(${Math.floor(r() * 4) * 90} ${px + q / 2} ${py + q / 2})"`;
        s += `<rect x="${px}" y="${py}" width="${q + 1}" height="${q + 1}" fill="${c1}"/>` + [
          `<path d="M${px} ${py}h${q}a${q} ${q} 0 0 1 ${-q} ${q}Z" fill="${c2}" ${turn}/>`,
          `<circle cx="${px + q / 2}" cy="${py + q / 2}" r="${q * 0.36}" fill="${c2}"/>`,
          `<path d="M${px} ${py}h${q}L${px} ${py + q}Z" fill="${c2}" ${turn}/>`,
          `<path d="M${px} ${py + q / 2}a${q / 2} ${q / 2} 0 0 1 ${q} 0Z" fill="${c2}" ${turn}/>`][k];
      }
      return s;
    },
    dots: () => {
      let s = '<g fill="#8b9cff">';
      for (let y = 0; y < 23; y++) for (let x = 0; x < 41; x++) {
        const [px, py] = [x * 40, y * 40 + 10];
        const v = 0.5 + 0.5 * Math.sin(px / 210 + Math.sin(py / 170) * 1.8);
        s += `<circle cx="${px}" cy="${py}" r="${n1(1.2 + v * 6)}" opacity="${n1(0.12 + v * 0.5)}"/>`;
      }
      return sky([0, '#10121c'], [1, '#171a2b']) + s + '</g>';
    },
    maze: () => {
      const r = rnd(101);
      let d = '';
      for (let y = 0; y < 23; y++) for (let x = 0; x < 40; x++) d += r() > 0.5 ? `M${x * 40} ${y * 40}l40 40` : `M${x * 40 + 40} ${y * 40}l-40 40`;
      return sky([0, '#101820'], [1, '#101820']) + `<path d="${d}" stroke="#3ad1b8" stroke-width="5" stroke-linecap="round" opacity=".45"/>`;
    },
    truchet: () => {
      const r = rnd(102);
      let d = '';
      for (let y = 0; y < 12; y++) for (let x = 0; x < 20; x++) { const [a, b] = [x * 80, y * 80]; d += r() > 0.5 ? `M${a + 40} ${b}a40 40 0 0 1 -40 40M${a + 80} ${b + 40}a40 40 0 0 0 -40 40` : `M${a + 40} ${b}a40 40 0 0 0 40 40M${a} ${b + 40}a40 40 0 0 1 40 40`; }
      return sky([0, '#f4e9dc'], [1, '#f4e9dc']) + `<path d="${d}" fill="none" stroke="#d9734e" stroke-width="22"/><path d="${d}" fill="none" stroke="#f4e9dc" stroke-width="7"/>`;
    },
    scales: () => {
      const cs = ['#0f4c5c', '#146a75', '#1f8a8c', '#0b3a4a', '#e0a458'];
      const r = rnd(103);
      let q = '';
      for (let y = 0; y < 26; y++) for (let x = 0; x < 22; x++) { const [a, b] = [x * 80 + (y % 2 ? 40 : 0) - 40, y * 38]; const c = cs[r() > 0.95 ? 4 : Math.floor(r() * 4)]; q = `<g fill="none"><circle cx="${a}" cy="${b}" r="40" fill="${c}" stroke="#072a36" stroke-width="2"/><circle cx="${a}" cy="${b}" r="26" stroke="#fff" stroke-opacity=".16" stroke-width="2.5"/><circle cx="${a}" cy="${b}" r="13" stroke="#fff" stroke-opacity=".16" stroke-width="2.5"/></g>${q}`; }
      return q;
    },
    terrazzo: () => {
      const r = rnd(104);
      let q = '';
      for (let i = 0; i < 420; i++) { const [x, y, z] = [r() * W, r() * H, 6 + r() ** 2 * 26]; const n = 4 + Math.floor(r() * 3); q += `<path d="M${Array.from({ length: n }, (_, k) => { const a = (k / n) * 6.283 + r() * 0.7; const d = z * (0.6 + r() * 0.5); return `${n1(x + Math.cos(a) * d)} ${n1(y + Math.sin(a) * d)}`; }).join('L')}Z" fill="${['#d98f7a', '#7fa08f', '#e3bb6b', '#56687a', '#c9b7a6'][Math.floor(r() * 5)]}"/>`; }
      return sky([0, '#f3efe8'], [1, '#f3efe8']) + q;
    },
    circuit: () => {
      const r = rnd(105);
      let d = '';
      let q = '';
      for (let i = 0; i < 150; i++) {
        let [x, y] = [Math.round((r() * W) / 20) * 20, Math.round((r() * H) / 20) * 20];
        q += `<circle cx="${x}" cy="${y}" r="4.5"/>`;
        d += `M${x} ${y}`;
        let a = Math.floor(r() * 8);
        for (let k = 0; k < 4; k++) { const l = 20 * (1 + Math.floor(r() * 6)); x += Math.sign(Math.round(Math.cos((a * Math.PI) / 4) * 2)) * l; y += Math.sign(Math.round(Math.sin((a * Math.PI) / 4) * 2)) * l; d += `L${x} ${y}`; a += r() > 0.5 ? 1 : 7; }
        q += `<circle cx="${x}" cy="${y}" r="4.5"/>`;
      }
      return sky([0, '#06170f'], [1, '#0a2418']) + `<path d="${d}" fill="none" stroke="#2fbf71" stroke-width="2" opacity=".4"/><g fill="#0a2418" stroke="#6bf0a6" stroke-width="2" opacity=".6">${q}</g>`;
    },
    memphis: () => {
      const r = rnd(106);
      const cs = ['#ff6f91', '#ffc75f', '#2c73d2', '#00c9a7', '#845ec2'];
      let q = '';
      for (let y = 0; y < 7; y++) for (let x = 0; x < 12; x++) {
        const c = cs[Math.floor(r() * 5)];
        q += `<g transform="translate(${n1(x * 140 + r() * 90)} ${n1(y * 140 + r() * 90)}) rotate(${Math.round(r() * 360)})">${[`<path d="M-34 0q9 -20 17 0t17 0t17 0t17 0" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round"/>`, `<circle r="17" fill="none" stroke="${c}" stroke-width="7"/>`, `<path d="M0 -22L20 14H-20Z" fill="${c}"/>`, `<path d="M-14 0h28M0 -14v28" stroke="${c}" stroke-width="8" stroke-linecap="round"/>`, `<path d="M-24 0a24 24 0 0 1 48 0Z" fill="${c}"/>`, `<g fill="${c}"><circle cx="-14" r="4"/><circle r="4"/><circle cx="14" r="4"/><circle cx="-14" cy="14" r="4"/><circle cy="14" r="4"/><circle cx="14" cy="14" r="4"/></g>`][Math.floor(r() * 6)]}</g>`;
      }
      return sky([0, '#fff7ec'], [1, '#fff7ec']) + q;
    },
    notebook: () => {
      let d = '';
      for (let x = 0; x <= W; x += 32) d += `M${x} 0V${H}`;
      for (let y = 0; y <= H; y += 32) d += `M0 ${y}H${W}`;
      return sky([0, '#fbfaf5'], [1, '#fbfaf5']) + `<path d="${d}" stroke="#a9c1dc" stroke-width="1.2" opacity=".7"/><path d="M160 0V900" stroke="#e08a8a" stroke-width="2.4"/>`;
    },
    blueprint: () => {
      let d = '';
      let e = '';
      for (let x = 0; x <= W; x += 25) { const l = `M${x} 0V${H}`; if (x % 125) d += l; else e += l; }
      for (let y = 0; y <= H; y += 25) { const l = `M0 ${y}H${W}`; if (y % 125) d += l; else e += l; }
      return sky([0, '#12407a'], [1, '#0d3061']) + `<g stroke="#bcd8ff" fill="none"><path d="${d}" opacity=".12"/><path d="${e}" opacity=".28"/><g stroke-width="2.4" opacity=".55"><circle cx="1140" cy="470" r="210"/><circle cx="1140" cy="470" r="120"/><path d="M880 470H1400M1140 210V730M230 640L430 290L630 640ZM430 250V680" stroke-dasharray="16 7"/><path d="M230 640L430 290L630 640Z"/></g></g>`;
    },
    stripes: () => ['#1f2a44', '#e8594f', '#f0a94b', '#f6d98b', '#6bb5a5', '#2f6f86', '#1f2a44'].map((c, i) => `<path d="M${i * 210 - 60} -20h${i === 6 ? 900 : 212}l-520 940h-${i === 6 ? 900 : 212}Z" fill="${c}"/>`).join('') + '<path d="M-20 -20H-58L-600 920H-20Z" fill="#1f2a44"/>',
    rings: () => sky([0, '#1b1226'], [1, '#1b1226']) + Array.from({ length: 24 }, (_, i) => { const k = 24 - i; return `<circle cx="1180" cy="760" r="${k * 52}" fill="hsl(${250 + k * 5} ${50 + (k % 2) * 10}% ${13 + (24 - k) * 1.9 + (k % 2) * 3}%)"/>`; }).join(''),
    bokeh: () => sky([0, '#1d1030'], [1, '#3a1638']) + (() => { const r = rnd(107); let q = ''; for (let i = 0; i < 70; i++) { const [x, y, z, c] = [n1(r() * W), n1(r() * H), n1(14 + r() * 74), ['#ffb86b', '#ff7eb6', '#ffe08a', '#a98bff'][Math.floor(r() * 4)]]; q += disc(x, y, z, c, n1(0.1 + r() * 0.25)) + `<circle cx="${x}" cy="${y}" r="${z}" fill="none" stroke="${c}" opacity=".35"/>`; } return q; })(),
    knit: () => {
      let q = '';
      for (let y = -1; y < 40; y++) for (let x = 0; x < 50; x++) {
        const v = y % 13;
        const d = Math.abs((x % 10) - 5);
        const c = v === 1 || v === 11 ? '#f2e8dc' : v > 2 && v < 10 && Math.abs(v - 6) + d === 3 ? '#f2e8dc' : v === 6 && d === 0 ? '#e9b44c' : '#8c2434';
        q += `<path d="M${x * 32} ${y * 24}l16 14v18l-16 -14ZM${x * 32 + 32} ${y * 24}l-16 14v18l16 -14Z" fill="${c}"/>`;
      }
      return sky([0, '#5e1622'], [1, '#5e1622']) + q;
    },
  };

  // Градиент из пятен цвета (mesh): база и пятна [цвет, x%, y%, размер%].
  const mesh = (base, ...spots) => [...spots.map(([c, x, y, s]) => `radial-gradient(${s}% ${s}% at ${x}% ${y}%,${c},transparent)`), `linear-gradient(${base},${base})`].join(',');

  const D = 'dark';
  const L = 'light';
  const groups = [
    ['Пейзажи', [['dawn', 'Рассвет в горах', D], ['alps', 'Ночные Альпы', D], ['aurora', 'Северное сияние', D], ['fog', 'Туманный лес', L], ['lake', 'Горное озеро', L], ['winter', 'Зима', L], ['sunset', 'Закат на море', D], ['moonsea', 'Лунное море', D], ['moonreal', 'Настоящая Луна', D], ['island', 'Остров', L], ['meadow', 'Луга', L], ['sakura', 'Сакура', L], ['dunes', 'Дюны', L], ['canyon', 'Каньон', D], ['city', 'Ночной город', D],
      ['autumn', 'Осенний лес', L], ['lavender', 'Лаванда', D], ['volcano', 'Вулкан', D], ['clouds', 'Над облаками', L], ['underwater', 'Под водой', D], ['bamboo', 'Бамбук', L], ['fjord', 'Фьорд', D], ['lighthouse', 'Маяк', D], ['oasis', 'Оазис', D], ['iceberg', 'Айсберг', D], ['mill', 'Мельница', L], ['rain', 'Дождь за окном', D]]],
    ['Космос', [['starry', 'Звёзды', D], ['milky', 'Млечный Путь', D], ['nebula', 'Туманность', D], ['planet', 'Планета', D], ['galaxy', 'Галактика', D], ['blackhole', 'Чёрная дыра', D], ['earthrise', 'Земля с Луны', D], ['mars', 'Марс', D], ['comet', 'Комета', D]]],
    ['Градиенты', [
      ['g-dusk', 'Сумерки', D, mesh('#1a1033', ['#7a3cff', 15, 20, 70], ['#ff5f8f', 85, 25, 60], ['#2747d8', 60, 95, 75])],
      ['g-lagoon', 'Лагуна', D, mesh('#04222f', ['#0fb5ae', 20, 15, 70], ['#1561b8', 85, 40, 70], ['#0b7a6b', 40, 100, 65])],
      ['g-fire', 'Огонь', D, mesh('#2a0a12', ['#ff7a3c', 80, 90, 75], ['#d21f4b', 20, 70, 65], ['#6b1a6b', 50, 0, 60])],
      ['g-violet', 'Фиалка', D, mesh('#150f2b', ['#5b3fd9', 50, 0, 80], ['#a63fd9', 100, 90, 60], ['#253a9c', 0, 90, 65])],
      ['g-emerald', 'Изумруд', D, mesh('#04170f', ['#0f8f5a', 25, 20, 70], ['#1a5f4a', 90, 70, 70], ['#3a8f2f', 50, 110, 55])],
      ['g-night', 'Полночь', D, mesh('#070b18', ['#1c3a7a', 70, 10, 70], ['#2a1f5c', 10, 90, 70])],
      ['g-wine', 'Вино', D, mesh('#1a0710', ['#8f1f4a', 25, 30, 70], ['#5c1f6b', 90, 80, 65])],
      ['g-steel', 'Сталь', D, mesh('#12161c', ['#3a4a5c', 30, 10, 75], ['#26303b', 90, 90, 70])],
      ['g-candy', 'Леденец', L, mesh('#ffd9ec', ['#ffb3d1', 15, 20, 65], ['#b9c7ff', 90, 25, 70], ['#ffe6b8', 60, 100, 70])],
      ['g-morning', 'Утро', L, mesh('#fff1dc', ['#ffc9a8', 85, 15, 70], ['#bfe0ff', 10, 30, 70], ['#ffe08f', 60, 105, 55])],
      ['g-mint', 'Мята', L, mesh('#e2f7ee', ['#a8ecd0', 20, 20, 70], ['#b8e0ff', 90, 70, 70], ['#f4ffc9', 60, 0, 50])],
      ['g-lilac', 'Сирень', L, mesh('#efe6ff', ['#cfb8ff', 20, 80, 70], ['#ffc9e8', 90, 20, 65], ['#c2dcff', 40, 0, 55])],
      ['g-sand', 'Песок', L, mesh('#f6ecdc', ['#ecd2a8', 80, 80, 70], ['#fff8ea', 20, 10, 60])],
      ['g-paper', 'Светло-серый', L, mesh('#eef0f3', ['#ffffff', 25, 10, 70], ['#dfe4ea', 90, 90, 70])],
      ['g-ocean', 'Океан', D, mesh('#03152b', ['#0a4f9c', 20, 10, 75], ['#0c8fb0', 90, 80, 65], ['#13306b', 40, 100, 60])],
      ['g-neon', 'Неон', D, mesh('#0b0618', ['#ff2e93', 10, 90, 60], ['#2ef0ff', 95, 15, 55], ['#6a2eff', 55, 45, 65])],
      ['g-ember', 'Угли', D, mesh('#140a08', ['#b3401f', 50, 110, 75], ['#5c1f14', 10, 20, 60])],
      ['g-plum', 'Слива', D, mesh('#1b0b22', ['#7a2f7a', 80, 20, 70], ['#3a1f5c', 15, 85, 70])],
      ['g-forest', 'Хвоя', D, mesh('#0a1410', ['#2f5a3a', 15, 80, 70], ['#1a3f4a', 85, 15, 65])],
      ['g-gold', 'Тёмное золото', D, mesh('#15100a', ['#8a6220', 75, 20, 65], ['#4a3014', 15, 90, 70])],
      ['g-aurora', 'Полярный', D, mesh('#061420', ['#1fbf8f', 30, 0, 60], ['#3a5fd9', 90, 40, 65], ['#7a3fb0', 10, 100, 60])],
      ['g-coal', 'Графит', D, mesh('#0e0f12', ['#2a2c33', 50, 0, 80], ['#1b1d24', 90, 100, 60])],
      ['g-coral', 'Коралл', L, mesh('#ffe3d6', ['#ff9f8a', 85, 80, 65], ['#ffd08a', 10, 20, 65], ['#ffc2dc', 50, 0, 50])],
      ['g-sky', 'Небо', L, mesh('#dff0ff', ['#9cccff', 80, 10, 70], ['#ffffff', 20, 60, 60], ['#c4e8ff', 60, 110, 60])],
      ['g-lime', 'Лайм', L, mesh('#f3fbd8', ['#c6ec7a', 15, 85, 65], ['#a8e8c8', 90, 20, 65], ['#fff3a8', 45, 0, 50])],
      ['g-rose', 'Роза', L, mesh('#ffe9ee', ['#ffb3c4', 80, 20, 65], ['#ffd9c2', 15, 85, 65])],
      ['g-opal', 'Опал', L, mesh('#f1f3fa', ['#c9f0ea', 15, 20, 60], ['#e3ccff', 85, 25, 60], ['#ffdcc4', 50, 105, 60])],
      ['g-cream', 'Крем', L, mesh('#fbf3e6', ['#f3dcc0', 20, 90, 65], ['#ffffff', 80, 10, 60])],
    ]],
    ['Узоры', [['waves', 'Волны', D], ['peach', 'Персиковые волны', L], ['topo', 'Карта высот', D], ['grid', 'Ретровейв', D], ['poly', 'Грани', D], ['hex', 'Соты', D], ['dots', 'Точки', D], ['bauhaus', 'Баухаус', D],
      ['maze', 'Лабиринт', D], ['truchet', 'Петли', L], ['scales', 'Чешуя', D], ['terrazzo', 'Терраццо', L], ['circuit', 'Микросхема', D], ['memphis', 'Мемфис', L], ['notebook', 'Тетрадь', L], ['blueprint', 'Чертёж', D], ['stripes', 'Полосы', D], ['rings', 'Круги', D], ['bokeh', 'Боке', D], ['knit', 'Свитер', D]]],
  ].map(([name, items]) => ({ name, items: items.map(([id, title, tone, css]) => ({ id, name: title, tone, css })) }));
  const all = new Map(groups.flatMap((g) => g.items.map((it) => [it.id, it])));

  // SVG-картинка для движка — целый документ со своей памятью, и живёт она, пока жив её адрес.
  // Поэтому полный рисунок держим один — тот, что стоит фоном, а в галерее вместо рисунков
  // маленькие снимки: на каждый — несколько килобайт.
  function draw(id) {
    gid = 0;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">${scenes[id]()}</svg>`;
    return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  }
  let now = { id: '', url: '' };
  // Готовое значение background-image для фона окна.
  function css(id) {
    const it = all.get(id);
    if (!it) return '';
    if (it.css) return it.css;
    if (now.id !== id) {
      const old = now.url;
      now = { id, url: draw(id) };
      // Прежний ещё на экране, пока не нарисовался новый.
      if (old) setTimeout(() => URL.revokeObjectURL(old), 2000);
    }
    return `url("${now.url}")`;
  }

  // ---------- галерея ----------
  const [TW, TH] = [320, 180];
  const thumbs = new Map(); // id → адрес снимка
  // Фон — на холст, во весь его размер (canvas той же формы 16:9).
  async function sketch(id, canvas) {
    const g = canvas.getContext('2d');
    if (all.get(id).css) { g.fillStyle = '#0b1226'; g.fillRect(0, 0, canvas.width, canvas.height); return; }
    const url = draw(id);
    const im = new Image();
    try {
      im.src = url;
      await im.decode();
      g.drawImage(im, 0, 0, canvas.width, canvas.height);
    } finally {
      im.src = '';
      URL.revokeObjectURL(url);
    }
  }
  async function shoot(id, canvas) {
    await sketch(id, canvas);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.88));
    if (blob && !thumbs.has(id)) thumbs.set(id, URL.createObjectURL(blob));
  }
  // Готовое ставим сразу, остальное снимаем по очереди, чтобы галерея открылась мгновенно.
  // Закрыли её — бросаем. list — [элемент, id].
  async function paint(list) {
    const put = (el, id) => { el.style.backgroundImage = all.get(id).css || `url("${thumbs.get(id)}")`; };
    const wait = [];
    for (const [el, id] of list) if (all.get(id).css || thumbs.has(id)) put(el, id); else wait.push([el, id]);
    if (!wait.length) return;
    const canvas = Object.assign(document.createElement('canvas'), { width: TW, height: TH });
    for (const [el, id] of wait) {
      if (!el.isConnected) break;
      try {
        if (!thumbs.has(id)) await shoot(id, canvas);
        if (thumbs.has(id)) put(el, id);
      } catch { /* останется пустая карточка с названием */ }
    }
    canvas.width = 0;
  }
  // Случайный фон, но не тот, что уже стоит.
  const any = (not) => { const ids = [...all.keys()].filter((id) => id !== not); return ids[Math.floor(Math.random() * ids.length)]; };
  return { groups, css, paint, any, sketch, has: (id) => all.has(id), tone: (id) => all.get(id)?.tone || '' };
})();
