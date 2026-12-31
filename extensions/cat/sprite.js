'use strict';
// Кот из точек: 26×20, смотрит вправо. Буквы — цвета окраса, точка — пусто.
// o контур, a шерсть, b полоски, w грудка и лапы, e глаз, n нос.
const CAT_COATS = {
  ginger: { t: 'Рыжий', o: '#5a2e14', a: '#f09a45', b: '#cf6f22', w: '#fff1dd', e: '#2c1a10', n: '#e8707a' },
  gray: { t: 'Серый', o: '#2f343d', a: '#99a3b1', b: '#727d8d', w: '#eef1f5', e: '#1c2026', n: '#e08a93' },
  black: { t: 'Чёрный', o: '#121217', a: '#3b3b46', b: '#2d2d36', w: '#53535f', e: '#ffd84d', n: '#b8707a' },
  white: { t: 'Белый', o: '#7d7f8c', a: '#fbfbfd', b: '#e6e7ee', w: '#ffffff', e: '#3f8fd0', n: '#f09aa4' },
  siamese: { t: 'Сиамский', o: '#3e2f2a', a: '#efe0c8', b: '#6d5147', w: '#f8eddb', e: '#3aa0e8', n: '#6d5147' },
};
const CAT_W = 26;
const CAT_H = 20;

/// Кадр: набор точек { x, y, цвет } одной позы.
function catFrame(pose, step) {
  const grid = Array.from({ length: CAT_H }, () => Array(CAT_W).fill('.'));
  const put = (x, y, c) => { if (grid[y]?.[x] !== undefined) grid[y][x] = c; };
  const box = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, c); };
  const art = (x, y, rows) => rows.forEach((row, j) => [...row].forEach((c, i) => { if (c !== '.') put(x + i, y + j, c); }));
  const HEAD = [
    'a........a',
    'aa......aa',
    'aaa.bb.aaa',
    'aaaabbaaaa',
    'aaaaaaaaaa',
    'aaeaaaaeaa',
    'aaeaaaaeaa',
    'aawwnnwwaa',
    '.awwwwwwa.',
  ];
  const head = (x, y, { shut = false, happy = false } = {}) => {
    art(x, y, HEAD);
    if (shut || happy) {
      for (const eye of [2, 7]) { put(x + eye, y + 5, 'a'); put(x + eye, y + 6, 'a'); }
      const y0 = y + (happy ? 5 : 6);
      for (const eye of [2, 7]) { put(x + eye - 1, y0 + (happy ? 1 : 0), 'e'); put(x + eye, y0, 'e'); put(x + eye + 1, y0 + (happy ? 1 : 0), 'e'); }
    }
  };
  if (pose === 'walk' || pose === 'run') {
    const phase = step % 4;
    const bob = phase % 2;
    // Хвост трубой, кончик покачивается.
    box(2, 5 + bob, 2, 6, 'a');
    box(phase < 2 ? 1 : 2, 3 + bob, 2, 3, 'b');
    box(3, 10 + bob, 14, 5, 'a');
    box(4, 9 + bob, 12, 1, 'a');
    for (const x of [6, 9, 12]) box(x, 9 + bob, 1, 3, 'b');
    box(5, 14 + bob, 10, 1, 'w');
    const legs = [[[4, 0], [8, 1], [12, 1], [15, 0]], [[5, 0], [7, 0], [13, 0], [14, 0]], [[4, 1], [8, 0], [12, 0], [15, 1]], [[5, 0], [7, 0], [13, 0], [14, 0]]][phase];
    for (const [x, up] of legs) { box(x, 15 + bob, 2, 3 - up - bob, 'a'); box(x, 18 - up, 2, 1, 'w'); }
    head(13, 2 + bob);
  } else if (pose === 'sleep') {
    const breath = step % 2;
    box(4, 12 - breath, 13, 7 + breath, 'a');
    box(6, 11 - breath, 9, 1, 'a');
    for (const x of [7, 10]) box(x, 11 - breath, 1, 4, 'b');
    head(12, 10, { shut: true });
    box(3, 16, 9, 3, 'a');
    box(10, 16, 3, 3, 'b');
  } else if (pose === 'held') {
    // На руках: лапы и хвост свисают.
    head(8, 1);
    box(9, 10, 8, 7, 'a');
    box(11, 10, 4, 6, 'w');
    for (const x of [9, 15]) { box(x, 11, 2, 4, 'a'); box(x, 15, 2, 1, 'w'); }
    for (const x of [10, 14]) { box(x, 17, 2, 2, 'a'); box(x, 18, 2, 1, 'w'); }
    box(step % 2 ? 6 : 7, 14, 2, 5, 'b');
  } else {
    // Сидит (sit) или радуется (happy).
    const wag = step % 2;
    box(3, 16, 5, 2, 'a');
    box(wag ? 1 : 2, wag ? 14 : 15, 2, 3, 'b');
    box(7, 10, 10, 8, 'a');
    box(6, 13, 3, 5, 'a');
    for (const y of [11, 13]) box(6 + (y === 11 ? 1 : 0), y, 3, 1, 'b');
    box(12, 11, 4, 5, 'w');
    for (const x of [11, 14]) { box(x, 15, 2, 3, 'a'); box(x, 18, 3, 1, 'w'); }
    box(6, 18, 5, 1, 'a');
    head(9, 1, { happy: pose === 'happy', shut: pose === 'sit' && step % 12 === 11 });
  }
  // Контур вокруг всего силуэта.
  const out = [];
  for (let y = -1; y <= CAT_H; y++) {
    for (let x = -1; x <= CAT_W; x++) {
      const c = grid[y]?.[x];
      if (c && c !== '.') out.push([x, y, c]);
      else if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => (grid[y + dy]?.[x + dx] ?? '.') !== '.')) out.push([x, y, 'o']);
    }
  }
  return out;
}

/// Нарисовать кадр: `size` — точек экрана в одной точке кота. Полотно — (CAT_W + 2) × (CAT_H + 2).
function drawCat(context, pose, step, coat, size, left) {
  const { width, height } = context.canvas;
  const colors = CAT_COATS[coat] || CAT_COATS.ginger;
  context.clearRect(0, 0, width, height);
  for (const [x, y, c] of catFrame(pose, step)) {
    context.fillStyle = colors[c];
    const at = (left ? CAT_W - 1 - x : x) + 1;
    context.fillRect(at * size, (y + 1) * size, size, size);
  }
}
