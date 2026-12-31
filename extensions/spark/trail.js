'use strict';
// Искры: частицы за курсором. Один и тот же код рисует на странице и в окошке.
const TRAILS = {
  spark: { t: 'Искры', colors: ['#ffd54a', '#ff9f43', '#fff1b8', '#ff6b4a'], gap: 7, life: 0.65, size: [1.4, 3.2], fall: 190, speed: 70 },
  stars: { t: 'Звёзды', colors: ['#8ea2ff', '#c7b6ff', '#ffe27a', '#7fd8ff'], gap: 16, life: 0.95, size: [4, 9], fall: 35, speed: 26 },
  hearts: { t: 'Сердечки', colors: ['#ff5c8a', '#ff8fb1', '#ff3d6e', '#c86bff'], gap: 20, life: 1.1, size: [5, 10], fall: -60, speed: 24 },
  bubbles: { t: 'Пузыри', colors: ['#6cc8ff', '#a0e4ff', '#b3b8ff', '#8ff0dd'], gap: 20, life: 1.3, size: [4, 11], fall: -70, speed: 20 },
  rainbow: { t: 'Радуга', colors: [], gap: 3, life: 0.5, size: [5, 5], fall: 0, speed: 0 },
  none: { t: 'Без следа' },
};
const CONFETTI = ['#ff5c5c', '#ffb02e', '#ffe14a', '#4cd471', '#3fa9ff', '#a970ff', '#ff7ac8'];
class Trail {
  constructor(kind) { this.kind = kind; this.items = []; this.last = null; this.hue = 0; }
  between(a, b) { return a + Math.random() * (b - a); }
  /// Курсор пришёл в точку: частицы ложатся ровно вдоль пути, как бы быстро он ни двигался.
  move(x, y) {
    const from = this.last;
    this.last = [x, y];
    const kind = TRAILS[this.kind];
    if (!from || !kind.gap) return;
    const [dx, dy] = [x - from[0], y - from[1]];
    const path = Math.hypot(dx, dy);
    if (path > 600) return;
    this.rest = (this.rest || 0) + path;
    const count = Math.min(60, Math.floor(this.rest / kind.gap));
    this.rest -= count * kind.gap;
    for (let i = 1; i <= count; i++) this.add(from[0] + (dx * i) / count, from[1] + (dy * i) / count);
  }
  add(x, y) {
    const kind = TRAILS[this.kind];
    if (this.items.length > 500) this.items.shift();
    const angle = Math.random() * Math.PI * 2;
    const speed = Math.random() * kind.speed;
    this.hue = (this.hue + 3) % 360;
    this.items.push({
      form: this.kind, x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, fall: kind.fall, age: 0,
      life: kind.life * this.between(0.7, 1.15), size: this.between(...kind.size), turn: this.between(-0.6, 0.6), spin: this.between(-2, 2),
      color: kind.colors.length ? kind.colors[Math.floor(Math.random() * kind.colors.length)] : `hsl(${this.hue} 95% 62%)`,
    });
  }
  burst(x, y, count = 26) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = this.between(60, 330);
      this.items.push({
        form: 'confetti', x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 120, fall: 620, age: 0, life: this.between(0.7, 1.2),
        size: this.between(3, 6), turn: angle, spin: this.between(-14, 14), color: CONFETTI[Math.floor(Math.random() * CONFETTI.length)],
      });
    }
  }
  /// Сдвинуть и нарисовать. false — рисовать больше нечего.
  draw(context, width, height, delta) {
    context.clearRect(0, 0, width, height);
    this.items = this.items.filter((p) => (p.age += delta) < p.life);
    for (const p of this.items) {
      p.vy += p.fall * delta;
      if (p.form === 'confetti') p.vx *= 1 - 1.8 * delta;
      p.x += p.vx * delta;
      p.y += p.vy * delta;
      p.turn += p.spin * delta;
      const left = 1 - p.age / p.life;
      context.globalAlpha = Math.min(1, left * 1.8);
      context.fillStyle = context.strokeStyle = p.color;
      this[p.form](context, p, left);
    }
    context.globalAlpha = 1;
    return this.items.length > 0;
  }
  spark(c, p, left) { c.beginPath(); c.arc(p.x, p.y, p.size * (0.35 + left * 0.65), 0, 7); c.fill(); }
  rainbow(c, p, left) { c.beginPath(); c.arc(p.x, p.y, p.size * left, 0, 7); c.fill(); }
  bubbles(c, p, left) {
    const r = p.size * (1.15 - left * 0.35);
    c.lineWidth = 1.5;
    c.beginPath(); c.arc(p.x, p.y, r, 0, 7); c.stroke();
    c.globalAlpha *= 0.2; c.fill(); c.globalAlpha *= 5;
    c.beginPath(); c.arc(p.x - r * 0.35, p.y - r * 0.38, r * 0.17, 0, 7); c.fill();
  }
  place(c, p, scale, draw) { c.save(); c.translate(p.x, p.y); c.rotate(p.turn); c.scale(scale, scale); c.beginPath(); draw(); c.fill(); c.restore(); }
  stars(c, p, left) {
    this.place(c, p, p.size * (0.4 + left * 0.6), () => {
      for (let i = 0; i < 8; i++) { const r = i % 2 ? 0.32 : 1; c.lineTo(Math.sin((i * Math.PI) / 4) * r, -Math.cos((i * Math.PI) / 4) * r); }
      c.closePath();
    });
  }
  hearts(c, p, left) {
    this.place(c, p, p.size * (0.5 + left * 0.5), () => {
      c.moveTo(0, 0.9);
      c.bezierCurveTo(-1.5, -0.15, -0.85, -1.15, 0, -0.4);
      c.bezierCurveTo(0.85, -1.15, 1.5, -0.15, 0, 0.9);
    });
  }
  confetti(c, p) { c.save(); c.translate(p.x, p.y); c.rotate(p.turn); c.scale(1, Math.cos(p.turn * 1.7)); c.fillRect(-p.size, -p.size / 2, p.size * 2, p.size); c.restore(); }
}
