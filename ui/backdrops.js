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
    moonsea: () => sky([0, '#04081a'], [0.6, '#12275a']) + stars(33, 300, 520) + glow(1120, 250, 420, '#b9d0ff', 0.6) + disc(1120, 250, 58, '#eef4ff') + disc(1102, 238, 10, '#cfdcf5') + disc(1138, 268, 14, '#d5e1f7')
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
  };

  // Градиент из пятен цвета (mesh): база и пятна [цвет, x%, y%, размер%].
  const mesh = (base, ...spots) => [...spots.map(([c, x, y, s]) => `radial-gradient(${s}% ${s}% at ${x}% ${y}%,${c},transparent)`), `linear-gradient(${base},${base})`].join(',');

  const D = 'dark';
  const L = 'light';
  const groups = [
    ['Пейзажи', [['dawn', 'Рассвет в горах', D], ['alps', 'Ночные Альпы', D], ['aurora', 'Северное сияние', D], ['fog', 'Туманный лес', L], ['lake', 'Горное озеро', L], ['winter', 'Зима', L], ['sunset', 'Закат на море', D], ['moonsea', 'Лунное море', D], ['island', 'Остров', L], ['meadow', 'Луга', L], ['sakura', 'Сакура', L], ['dunes', 'Дюны', L], ['canyon', 'Каньон', D], ['city', 'Ночной город', D]]],
    ['Космос', [['starry', 'Звёзды', D], ['milky', 'Млечный Путь', D], ['nebula', 'Туманность', D], ['planet', 'Планета', D]]],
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
    ]],
    ['Узоры', [['waves', 'Волны', D], ['peach', 'Персиковые волны', L], ['topo', 'Карта высот', D], ['grid', 'Ретровейв', D], ['poly', 'Грани', D], ['hex', 'Соты', D], ['dots', 'Точки', D], ['bauhaus', 'Баухаус', D]]],
  ].map(([name, items]) => ({ name, items: items.map(([id, title, tone, css]) => ({ id, name: title, tone, css })) }));
  const all = new Map(groups.flatMap((g) => g.items.map((it) => [it.id, it])));

  // Готовое значение background-image. Картинку рисуем один раз, когда её впервые попросили.
  function css(id) {
    const it = all.get(id);
    if (!it) return '';
    if (!it.css) {
      gid = 0;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">${scenes[id]()}</svg>`;
      it.css = `url("${URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))}")`;
    }
    return it.css;
  }
  return { groups, css, has: (id) => all.has(id), tone: (id) => all.get(id)?.tone || '' };
})();
