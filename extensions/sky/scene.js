'use strict';
// Погода на полотне: одна сцена для страницы и для окошка выбора.
const SKY = {
  none: { t: 'Ничего', n: 0 },
  snow: { t: 'Снег', n: 90 },
  rain: { t: 'Дождь', n: 130 },
  petals: { t: 'Лепестки', n: 34 },
  leaves: { t: 'Листья', n: 26 },
  fireflies: { t: 'Светлячки', n: 30 },
};
const SKY_COLORS = {
  petals: ['#ffc2d4', '#ffa9c3', '#ffd9e4'],
  leaves: ['#d9822b', '#c4532d', '#e3a935', '#a8562a'],
  bulbs: ['#ff5b52', '#ffc53d', '#4cc96b', '#4aa8ff', '#d678ff'],
};

/// Сцена для полотна W×H (в точках CSS). `amount` — 0.5…2, `fade` — непрозрачность.
class SkyScene {
  constructor(kind, width, height, amount = 1) {
    this.kind = kind;
    this.width = width;
    this.height = height;
    // Плотность одна и та же и на телефонной ширине, и на 4K, но не бесконечная.
    const area = Math.min(2.2, (width * height) / (1280 * 720));
    this.parts = Array.from({ length: Math.round(SKY[kind].n * Math.max(0.2, area) * amount) }, () => this.spawn(true));
  }
  spawn(anywhere) {
    const r = Math.random;
    const depth = r();
    return {
      depth, x: r() * this.width, y: anywhere ? r() * this.height : -20 - r() * 40,
      phase: r() * 6.28, turn: r() * 6.28, spin: (r() - 0.5) * 2.4,
      color: SKY_COLORS[this.kind]?.[Math.floor(r() * SKY_COLORS[this.kind].length)],
    };
  }
  move(delta, time) {
    for (const p of this.parts) {
      const near = 0.45 + p.depth * 0.75;
      if (this.kind === 'fireflies') {
        p.x += Math.cos(time * 0.35 + p.phase) * 16 * near * delta;
        p.y += Math.sin(time * 0.5 + p.phase * 2) * 13 * near * delta;
        p.x = (p.x + this.width) % this.width;
        p.y = (p.y + this.height) % this.height;
        continue;
      }
      const speed = { snow: 46, rain: 900, petals: 50, leaves: 62 }[this.kind] * near;
      const sway = { snow: 16, rain: 0, petals: 34, leaves: 44 }[this.kind];
      const wind = { snow: 5, rain: -130, petals: 16, leaves: 12 }[this.kind] * near;
      p.x += (wind + Math.sin(time * 0.9 + p.phase) * sway) * delta;
      p.y += speed * delta;
      p.turn += p.spin * delta;
      if (p.y > this.height + 20) Object.assign(p, this.spawn(false));
      if (p.x < -30) p.x = this.width + 25; else if (p.x > this.width + 30) p.x = -25;
    }
  }
  draw(c, time) {
    c.clearRect(0, 0, this.width, this.height);
    for (const p of this.parts) {
      const near = 0.45 + p.depth * 0.75;
      if (this.kind === 'snow') {
        // Тонкая тень: белый снег виден и на белой странице.
        const size = 1 + near * 2.3;
        c.globalAlpha = 0.3;
        c.fillStyle = '#33507a';
        c.beginPath(); c.arc(p.x, p.y, size + 0.9, 0, 6.29); c.fill();
        c.globalAlpha = 0.5 + p.depth * 0.5;
        c.fillStyle = '#fff';
        c.beginPath(); c.arc(p.x, p.y, size, 0, 6.29); c.fill();
      } else if (this.kind === 'rain') {
        c.globalAlpha = 0.16 + p.depth * 0.3;
        c.strokeStyle = '#7fa3cf';
        c.lineWidth = 0.7 + near * 0.8;
        c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - 2.6 * near, p.y + 18 * near); c.stroke();
      } else if (this.kind === 'fireflies') {
        const glow = 0.5 + 0.5 * Math.sin(time * 1.6 + p.phase * 3);
        const size = 9 + near * 11;
        const light = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, size);
        light.addColorStop(0, 'rgb(255 232 120/.95)');
        light.addColorStop(0.18, 'rgb(240 214 80/.6)');
        light.addColorStop(1, 'rgb(220 200 60/0)');
        c.globalAlpha = 0.12 + glow * 0.88;
        c.fillStyle = light;
        c.fillRect(p.x - size, p.y - size, size * 2, size * 2);
      } else {
        const size = (this.kind === 'petals' ? 7 : 10) * near;
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.turn);
        // Кувыркается: то плашмя, то ребром.
        c.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(time * 1.3 + p.phase)));
        c.globalAlpha = 0.65 + p.depth * 0.35;
        c.fillStyle = p.color;
        c.beginPath();
        c.moveTo(0, -size);
        if (this.kind === 'petals') {
          c.bezierCurveTo(size, -size * 0.7, size * 0.8, size * 0.7, 0, size);
          c.bezierCurveTo(-size * 0.8, size * 0.7, -size, -size * 0.7, 0, -size);
          c.fill();
        } else {
          c.quadraticCurveTo(size * 1.05, 0, 0, size);
          c.quadraticCurveTo(-size * 1.05, 0, 0, -size);
          c.fill();
          c.strokeStyle = 'rgb(70 30 10/.45)';
          c.lineWidth = 1;
          c.beginPath(); c.moveTo(0, -size * 0.8); c.lineTo(0, size * 1.35); c.stroke();
        }
        c.restore();
      }
    }
    c.globalAlpha = 1;
  }
}

/// Гирлянда по верхнему краю.
function drawGarland(c, width, time) {
  const span = 150;
  const count = Math.max(2, Math.ceil(width / span));
  const step = width / count;
  c.strokeStyle = '#2f5d3d';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(0, -2);
  for (let i = 0; i < count; i++) c.quadraticCurveTo((i + 0.5) * step, 38, (i + 1) * step, -2);
  c.stroke();
  const per = 5;
  for (let i = 0; i < count * per; i++) {
    const t = ((i % per) + 0.5) / per;
    const x = (Math.floor(i / per) + t) * step;
    const y = -2 * (1 - t) ** 2 + 2 * t * (1 - t) * 38 - 2 * t ** 2;
    const color = SKY_COLORS.bulbs[i % SKY_COLORS.bulbs.length];
    // Лампочки перемигиваются волной.
    const on = 0.5 + 0.5 * Math.sin(time * 2.2 - (i % 3) * 2.1);
    const glow = c.createRadialGradient(x, y + 8, 0, x, y + 8, 18);
    glow.addColorStop(0, color);
    glow.addColorStop(1, `${color}00`);
    c.globalAlpha = 0.5 * on;
    c.fillStyle = glow;
    c.fillRect(x - 18, y - 10, 36, 36);
    c.globalAlpha = 1;
    c.fillStyle = '#2f5d3d';
    c.fillRect(x - 2, y, 4, 4);
    c.globalAlpha = 0.55 + 0.45 * on;
    c.fillStyle = color;
    c.beginPath(); c.ellipse(x, y + 9, 4, 6, 0, 0, 6.29); c.fill();
  }
  c.globalAlpha = 1;
}
