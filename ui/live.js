'use strict';
// Живые обои новой вкладки: рисованные сцены и своё видео (настройки bgKind = 'live' | 'video').
//
// Сцены двух видов. Шейдеры (gl) рисует видеокарта, весь кадр целиком. Частицы (fx) — снег,
// дождь, светлячки — ложатся прозрачным слоем на рисованный фон из галереи (ui/backdrops.js).
// Кадр зависит только от времени, поэтому сцену можно остановить, выгрузить и продолжить с
// того же места.
//
// Когда обои стоят: открыта не новая вкладка, окно свёрнуто или закрыто другими окнами (это
// знает Rust: команда front), а по желанию — когда Bastion не активен. Простояли FREE_MS —
// отдают память: холст с видеокартой или плеер убирается, а на странице остаётся снимок.
// Он же виден за панелями окна: размывать под ними каждый кадр было бы дорого.
const Live = (() => {
  const D = 'dark';
  const L = 'light';

  // ---------- шейдеры ----------
  // Общее начало: t — секунды, uv — 0…1 снизу вверх, p — от середины, высота кадра = 2.
  const HEAD = `precision highp float;uniform float t;uniform vec2 res;
float h1(float n){return fract(sin(n)*43758.5453);}
float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*ns(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
float stars(vec2 p,float d){vec2 i=floor(p),f=fract(p)-.5;float r=h2(i);vec2 o=(vec2(h2(i+7.),h2(i+13.))-.5)*.7;float tw=.65+.35*sin(t*(1.+r*2.)+r*40.);return step(1.-d,r)*smoothstep(.09,.0,length(f-o))*tw;}
`;
  const TAIL = 'void main(){vec2 uv=gl_FragCoord.xy/res;vec2 p=(gl_FragCoord.xy*2.-res)/res.y;vec3 c=scene(uv,p);c+=(h2(gl_FragCoord.xy+fract(t))-.5)/255.;gl_FragColor=vec4(c,1.);}';
  // Мягкие цветные пятна, которые медленно перетекают друг в друга.
  const mesh = (bg, cols) => `vec3 scene(vec2 uv,vec2 p){float k=t*.12;p+=.35*vec2(sin(p.y*1.7+k*2.1),cos(p.x*1.4-k*1.7));vec3 c=vec3(${bg});vec2 o;float w;
${cols.map((c, i) => {
    const a = (0.9 + i * 0.23).toFixed(2);
    const b = (1.1 + i * 0.17).toFixed(2);
    return `o=p-vec2(1.3*sin(k*${a}+${(i * 1.9).toFixed(1)}),.95*cos(k*${b}+${(i * 2.4).toFixed(1)}));w=exp(-.95*dot(o,o));c=mix(c,vec3(${c}),w*.85);`;
  }).join('\n')}
return c;}`;
  const GL = {
    aurora: `float band(vec2 p,float s){float x=p.x*.9+s*3.7;float y=.15+.32*sin(x*1.1+t*.11+s)+.16*sin(x*2.7-t*.17+s*2.)+.12*(fbm(vec2(x*1.6,t*.09+s))-.5);
float d=p.y-y;float ray=.55+.45*ns(vec2(x*9.+t*.35,s*9.))*(.6+.8*ns(vec2(x*30.-t*.5,s)));return (d>0.?exp(-d*2.6):exp(d*13.))*ray;}
vec3 scene(vec2 uv,vec2 p){vec3 c=mix(vec3(.02,.09,.14),vec3(.01,.02,.07),uv.y);c+=stars(p*22.,.12)*uv.y;
float a=band(p,0.),b=band(p+vec2(.4,-.22),1.3);vec3 g=mix(vec3(.12,.95,.55),vec3(.45,.25,.95),smoothstep(-.1,1.1,p.y));
c+=a*g*.75+b*mix(vec3(.1,.7,.8),vec3(.75,.2,.7),smoothstep(0.,1.,p.y))*.4;
float m=-.62+.24*fbm(vec2(p.x*1.6+4.,2.))+.05*fbm(vec2(p.x*7.,9.));float f=-.8+.2*fbm(vec2(p.x*2.3+9.,5.));
c=mix(c,vec3(.02,.06,.09)+a*.03,smoothstep(.006,-.006,p.y-m));c=mix(c,vec3(.008,.02,.035),smoothstep(.006,-.006,p.y-f));return c;}`,
    silk: `vec3 scene(vec2 uv,vec2 p){float k=t*.09;vec2 q=p*.8;for(int i=0;i<4;i++){float n=float(i)+1.;q+=vec2(.55/n*sin(n*1.7*q.y+k*2.+n),.5/n*cos(n*1.5*q.x-k*1.6+n*2.));}
float s=.5+.5*sin(q.x*2.2+q.y*1.6);float e=pow(.5+.5*sin(q.x*3.1-q.y*2.4+k),6.);
vec3 c=mix(vec3(.05,.03,.16),vec3(.35,.13,.62),s);c=mix(c,vec3(.93,.32,.55),smoothstep(.55,1.,s)*.65);return c+e*vec3(.32,.26,.5)*.55;}`,
    lava: `vec3 scene(vec2 uv,vec2 p){float s=0.;for(int i=0;i<9;i++){float n=float(i);float r=.13+.17*h1(n*3.1);float v=.05+.07*h1(n*7.7);
vec2 o=vec2((h1(n*1.7)*2.-1.)*1.5+.16*sin(t*.23+n*2.),1.25*sin(t*v*2.2+n*2.399));vec2 d=p-o;d.y*=.86;s+=r*r/(dot(d,d)+.004);}
float b=smoothstep(.93,1.07,s);vec3 bg=mix(vec3(.24,.04,.17),vec3(.07,.02,.13),uv.y)+.10*vec3(.9,.25,.2)*smoothstep(.2,1.,s);
vec3 w=mix(vec3(1.,.42,.1),vec3(.95,.12,.35),uv.y);w+=vec3(.35,.28,.1)*smoothstep(1.1,3.2,s);return mix(bg,w,b);}`,
    sea: `vec3 sky(vec2 p,float sun){float h=clamp(p.y*.8,0.,1.);vec3 c=mix(vec3(1.,.55,.28),vec3(.55,.22,.42),smoothstep(0.,.45,h));c=mix(c,vec3(.10,.10,.30),smoothstep(.35,1.,h));
float d=length(p-vec2(0.,.17));c+=vec3(1.,.62,.3)*exp(-d*3.2)*.55;c=mix(c,vec3(1.,.93,.75),smoothstep(.165,.155,d)*sun);
float cl=fbm(vec2(p.x*1.1+t*.018,p.y*5.));c=mix(c,vec3(.98,.5,.42),smoothstep(.5,.8,cl)*.45*smoothstep(.05,.4,p.y));return c;}
vec3 scene(vec2 uv,vec2 p){float hz=-.08;p.y-=hz;if(p.y>0.)return sky(p,1.);float z=1./(-p.y+.035);
float w=.6*ns(vec2(p.x*z*3.,z*6.+t*.8))+.55*ns(vec2(p.x*z*7.+t*.4,z*15.-t*1.1))+.45*ns(vec2(p.x*z*15.,z*34.+t*1.6))-.8;
vec2 q=vec2(p.x+w*.10,-p.y+w*.16*(-p.y+.15));vec3 c=sky(vec2(q.x,abs(q.y)),0.)*vec3(.62,.55,.68);c=mix(c,vec3(.05,.06,.18),smoothstep(0.,1.1,-p.y)*.75);
float gl=smoothstep(.22,.6,w)*exp(-abs(p.x)*(3.2-1.6*min(-p.y,1.)))*smoothstep(1.,.45,-p.y);return c+vec3(1.,.72,.42)*gl*.8;}`,
    nebula: `vec3 scene(vec2 uv,vec2 p){float k=t*.02;vec2 q=p*1.1+vec2(k,k*.4);float a=fbm(q+vec2(0.,k*2.));vec2 r=vec2(fbm(q+a*2.+vec2(1.7,9.2)+k*3.),fbm(q+a*2.+vec2(8.3,2.8)-k*2.));float f=fbm(q+r*2.2);
vec3 c=mix(vec3(.015,.015,.05),vec3(.22,.07,.42),smoothstep(.25,.8,f));c=mix(c,vec3(.95,.30,.48),smoothstep(.45,.95,r.x)*f*.95);c=mix(c,vec3(.15,.60,.95),smoothstep(.5,.95,r.y)*f*.85);c+=vec3(1.,.8,.6)*pow(f,5.)*1.6;
return c+stars(p*16.+k*4.,.10)*vec3(.9,.95,1.)+stars(p*38.+k*7.,.09)*.55;}`,
    warp: `vec3 scene(vec2 uv,vec2 p){vec3 c=mix(vec3(.03,.03,.10),vec3(.0,.0,.02),length(p)*.6);float an=atan(p.y,p.x);float r=length(p);
for(int i=0;i<3;i++){float n=float(i);float seg=70.+n*50.;float id=floor((an/6.28318+.5)*seg);float fa=abs(fract((an/6.28318+.5)*seg)-.5);
float h=h1(id+n*131.7);float z=fract(h*17.-t*(.10+.13*h));float pr=.10/z;float len=.05+pr*.28;
float s=smoothstep(pr-len,pr,r)*smoothstep(pr+.012,pr,r)*smoothstep(.5,.0,fa*(1.+r*.6))*step(.35,h);c+=s*mix(vec3(.5,.7,1.),vec3(1.,.85,.95),h1(id*3.3))*(1.-z)*1.3;}
return c+vec3(.25,.35,.9)*exp(-r*5.)*.35;}`,
    ink: `vec3 scene(vec2 uv,vec2 p){float k=t*.05;vec2 q=p*.9;q+=.7*vec2(fbm(q*1.3+k),fbm(q*1.3-k+5.))-.35;q+=.5*vec2(fbm(q*2.+vec2(k*2.,3.)),fbm(q*2.+vec2(7.,-k*2.)))-.25;
float f=fbm(q*1.8);float e=smoothstep(.32,.72,f);vec3 c=mix(vec3(.02,.05,.08),vec3(.03,.32,.40),e);c=mix(c,vec3(.98,.62,.30),smoothstep(.56,.80,f)*.8);return c+vec3(.2,.5,.55)*pow(1.-abs(f-.5)*2.,14.)*.28;}`,
    synth: `vec3 scene(vec2 uv,vec2 p){float hz=-.12;float y=p.y-hz;vec3 c;if(y>0.){c=mix(vec3(.95,.22,.55),vec3(.10,.03,.24),smoothstep(0.,.75,y));c+=stars(p*20.,.09)*smoothstep(.25,.9,y);
float d=length(p-vec2(0.,.27));float cut=step(.0,sin((p.y)*46.+t*.6)+smoothstep(-.1,.65,p.y)*2.4-.55);vec3 s=mix(vec3(1.,.2,.55),vec3(1.,.86,.3),smoothstep(-.1,.7,p.y));c=mix(c,s,smoothstep(.43,.42,d)*cut);c+=vec3(1.,.3,.5)*exp(-max(d-.42,0.)*5.)*.28;
float m=.03+.30*abs(p.x)*fbm(vec2(p.x*2.6+3.,1.));c=mix(c,vec3(.07,.02,.17),smoothstep(.004,-.004,y-m));}
else{float z=1./(-y+.02);vec2 g=vec2(p.x*z*1.1,z*1.0+t*.55);vec2 w=vec2(.022,.030)*(.6+z*.32);vec2 a=abs(fract(g)-.5);vec2 l=smoothstep(.5-w,vec2(.5),a);float fade=exp(-z*.055);c=vec3(.06,.01,.16)+vec3(.95,.25,.85)*max(l.x,l.y)*fade+vec3(.8,.15,.5)*exp(y*9.)*.45;}return c;}`,
    pool: `vec3 scene(vec2 uv,vec2 p){float k=t*.45+20.;vec2 q=mod(p*3.2,6.28318)-250.;vec2 i=q;float c=1.;for(int n=0;n<4;n++){float s=k*(1.-3.5/float(n+1));i=q+vec2(cos(s-i.x)+sin(s+i.y),sin(s-i.y)+cos(s+i.x));c+=1./length(vec2(q.x/(sin(i.x+s)/.005),q.y/(cos(i.y+s)/.005)));}
c/=4.;c=1.17-pow(c,1.4);float v=pow(abs(c),8.);vec3 b=mix(vec3(.18,.68,.80),vec3(.42,.86,.92),uv.y);return min(b+v*vec3(.55,.5,.42),1.);}`,
    sky: `vec3 scene(vec2 uv,vec2 p){vec3 s=mix(vec3(.72,.87,.98),vec3(.28,.58,.92),smoothstep(-.1,1.,uv.y));vec2 q=p*.85+vec2(t*.022,0.);float f=fbm(q+vec2(0.,t*.006));f=fbm(q*1.6+f*.9+vec2(t*.012,0.));float m=smoothstep(.42,.74,f+.10*(1.-uv.y));
float sh=fbm(q*1.6+f*.9+vec2(-.09,.11)+vec2(t*.012,0.));vec3 c=mix(vec3(1.),vec3(.76,.83,.92),smoothstep(-.02,.16,sh-f+.06)*.8);return mix(s,c,m*.96);}`,
    flow: mesh('.03,.03,.09', ['.20,.32,.98', '.78,.20,.72', '.05,.62,.78', '.98,.40,.32', '.35,.14,.80']),
    dew: mesh('.96,.95,.99', ['.72,.84,1.0', '1.0,.80,.87', '.80,.96,.90', '1.0,.91,.74', '.86,.80,1.0']),
  };

  // ---------- частицы ----------
  // Каждая — от своего номера и времени: x, y в долях кадра. s — масштаб (высота кадра / 900).
  const rn = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  const wrap = (v) => v - Math.floor(v);
  const { PI, sin, cos, min, max, floor } = Math;
  function dots(g, w, h, n, f) {
    for (let i = 0; i < n; i++) {
      const [x, y, r, a] = f(i);
      if (a <= 0.01) continue;
      g.globalAlpha = min(1, a);
      g.beginPath();
      g.arc(x * w, y * h, max(0.4, r * h / 900), 0, PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  }
  // Мягкое пятно света: рисуем один раз и ставим картинкой, градиент на каждую точку дорог.
  const sprites = new Map();
  function spark(rgb) {
    if (!sprites.has(rgb)) {
      const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
      const g = c.getContext('2d');
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      for (const [o, a] of [[0, 1], [0.12, 0.85], [0.3, 0.28], [1, 0]]) r.addColorStop(o, `rgba(${rgb},${a})`);
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
      sprites.set(rgb, c);
    }
    return sprites.get(rgb);
  }
  function glows(g, w, h, n, rgb, f) {
    const img = spark(rgb);
    for (let i = 0; i < n; i++) {
      const [x, y, r, a] = f(i);
      if (a <= 0.01) continue;
      const d = r * h / 900;
      g.globalAlpha = min(1, a);
      g.drawImage(img, x * w - d, y * h - d, d * 2, d * 2);
    }
    g.globalAlpha = 1;
  }
  function leaves(g, w, h, t, n, cols, size, fall) {
    for (let i = 0; i < n; i++) {
      const z = 0.45 + rn(i, 1) * 0.75;
      const y = wrap(rn(i, 2) + t * fall * z) * 1.16 - 0.08;
      const x = wrap(rn(i, 3) + t * 0.012 * z + 0.035 * sin(t * 0.7 * z + i)) * 1.1 - 0.05;
      const s = size * z * h / 900;
      g.save();
      g.translate(x * w, y * h);
      g.rotate(t * (0.3 + rn(i, 4)) + i);
      g.scale(1, 0.35 + 0.65 * Math.abs(sin(t * (0.6 + rn(i, 5)) + i * 2)));
      g.globalAlpha = 0.55 + 0.4 * rn(i, 6);
      g.fillStyle = cols[i % cols.length];
      g.beginPath();
      g.moveTo(-s, 0);
      g.quadraticCurveTo(0, -s * 0.85, s, 0);
      g.quadraticCurveTo(0, s * 0.85, -s, 0);
      g.fill();
      g.restore();
    }
  }
  const FX = {
    snow(g, w, h, t) {
      g.fillStyle = '#fff';
      dots(g, w, h, 240, (i) => {
        const z = rn(i, 1) ** 2;
        return [wrap(rn(i, 2) + t * 0.006 + (0.008 + 0.014 * z) * sin(t * (0.3 + z * 0.4) + i)), wrap(rn(i, 3) + t * (0.018 + 0.055 * z)) * 1.04 - 0.02, 1 + 3.6 * z, 0.35 + 0.55 * z];
      });
    },
    rain(g, w, h, t) {
      g.lineCap = 'round';
      for (let i = 0; i < 230; i++) {
        const z = rn(i, 1);
        const y = wrap(rn(i, 2) + t * (0.75 + z * 0.9)) * 1.2 - 0.1;
        const x = wrap(rn(i, 3) + 0.013 * i) * 1.1 - y * 0.05;
        g.strokeStyle = `rgba(190,215,255,${0.10 + z * 0.26})`;
        g.lineWidth = (0.7 + z * 0.9) * h / 900;
        g.beginPath();
        g.moveTo(x * w, y * h);
        g.lineTo(x * w - (0.8 + z) * 0.0021 * w, (y + 0.022 + z * 0.035) * h);
        g.stroke();
      }
      // Редкая дальняя молния: небо светлеет на миг.
      const k = floor(t / 13);
      const q = t - k * 13 - 4 - rn(k, 9) * 6;
      if (q > 0 && q < 0.7) { g.fillStyle = `rgba(190,205,255,${0.2 * (1 - q / 0.7) * (0.55 + 0.45 * cos(q * 34))})`; g.fillRect(0, 0, w, h * 0.7); }
    },
    petals: (g, w, h, t) => leaves(g, w, h, t, 60, ['#ffffff', '#f4749f', '#ffe3ec', '#e85d8c'], 11, 0.032),
    leaves: (g, w, h, t) => leaves(g, w, h, t, 46, ['#d9622b', '#e8932f', '#b8431f', '#f0b840', '#8f3a1c'], 13, 0.038),
    fireflies(g, w, h, t) {
      glows(g, w, h, 70, '255,226,120', (i) => {
        const v = 0.05 + 0.09 * rn(i, 5);
        return [rn(i, 1) + 0.05 * sin(t * v * 2.3 + i * 3) + 0.02 * sin(t * 0.31 + i), 0.45 + 0.52 * rn(i, 2) + 0.045 * cos(t * v * 3.1 + i * 5), 9 + 13 * rn(i, 3), max(0, sin(t * (0.35 + 0.5 * rn(i, 4)) + i * 7)) ** 1.6 * 0.95];
      });
    },
    meteors(g, w, h, t) {
      glows(g, w, h, 90, '225,235,255', (i) => [rn(i, 1), rn(i, 2) * 0.8, 3 + 5 * rn(i, 3), 0.15 + 0.75 * (0.5 + 0.5 * sin(t * (0.5 + 1.6 * rn(i, 4)) + i * 5)) ** 3]);
      g.lineCap = 'round';
      for (let n = 0; n < 4; n++) {
        const T = 5 + n * 2.3;
        const k = floor(t / T);
        const q = (t - k * T) / 1.1 - rn(k, n + 20) * 2;
        if (q <= 0 || q >= 1) continue;
        const x = (0.25 + 0.85 * rn(k, n + 1) - q * 0.34) * w;
        const y = (0.02 + 0.33 * rn(k, n + 5) + q * 0.2) * h;
        const len = 0.13 * w * min(1, q * 3);
        const e = g.createLinearGradient(x, y, x + len, y - len * 0.33);
        const a = min(1, (1 - q) * 2);
        e.addColorStop(0, `rgba(255,255,255,${a})`);
        e.addColorStop(1, 'rgba(160,190,255,0)');
        g.strokeStyle = e;
        g.lineWidth = 2.2 * h / 900;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + len, y - len * 0.33);
        g.stroke();
      }
    },
    bubbles(g, w, h, t) {
      g.strokeStyle = 'rgba(215,245,255,.75)';
      for (let i = 0; i < 60; i++) {
        const z = 0.3 + rn(i, 1) * 0.7;
        const y = 1.06 - wrap(rn(i, 2) + t * (0.018 + 0.045 * z)) * 1.12;
        const x = rn(i, 3) + 0.012 * sin(t * (0.6 + z) + i * 3);
        const r = (2 + 11 * z * rn(i, 4)) * h / 900;
        g.globalAlpha = 0.25 + 0.5 * z * min(1, y * 5);
        g.lineWidth = max(0.7, r * 0.12);
        g.beginPath();
        g.arc(x * w, y * h, r, 0, PI * 2);
        g.stroke();
        g.beginPath();
        g.arc(x * w, y * h, r * 0.62, PI * 1.05, PI * 1.4);
        g.stroke();
      }
      g.globalAlpha = 1;
    },
    embers(g, w, h, t) {
      glows(g, w, h, 90, '255,140,50', (i) => {
        const z = 0.35 + rn(i, 1) * 0.65;
        const q = wrap(rn(i, 2) + t * (0.03 + 0.06 * z));
        const x = 0.5 + (rn(i, 3) - 0.5) * (0.07 + q * 0.95) + 0.02 * sin(t * (0.7 + z) + i * 4);
        return [x, 0.38 - q * 0.5, 3 + 8 * z, min(1, q * 8) * (1 - q) * (0.7 + 0.3 * sin(t * 6 * z + i))];
      });
    },
    net(g, w, h, t) {
      const pts = [];
      for (let i = 0; i < 90; i++) pts.push([(rn(i, 1) * 1.1 - 0.05 + 0.05 * sin(t * (0.05 + 0.08 * rn(i, 3)) + i * 2)) * w, (rn(i, 2) * 1.1 - 0.05 + 0.07 * cos(t * (0.06 + 0.07 * rn(i, 4)) + i * 3)) * h]);
      const R = 0.24 * h;
      g.lineWidth = max(0.8, h / 900);
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
          if (d > R) continue;
          g.strokeStyle = `rgba(150,180,255,${0.42 * (1 - d / R)})`;
          g.beginPath();
          g.moveTo(...pts[i]);
          g.lineTo(...pts[j]);
          g.stroke();
        }
      }
      glows(g, w, h, pts.length, '200,218,255', (i) => [pts[i][0] / w, pts[i][1] / h, 7, 0.95]);
    },
    code(g, w, h, t) {
      const s = 18 * h / 900;
      const cols = Math.ceil(w / s);
      const rows = Math.ceil(h / s);
      g.font = `600 ${s * 0.86}px ui-monospace,"Cascadia Mono",Consolas,monospace`;
      g.textBaseline = 'top';
      const AB = 'アイウエオカキクケコサシスセソタチツテト0123456789<>*+=';
      for (let c = 0; c < cols; c++) {
        const len = 8 + floor(rn(c, 1) * 14);
        const head = floor(wrap(rn(c, 2) + t * (0.05 + 0.09 * rn(c, 3))) * (rows + len));
        for (let k = 0; k < len; k++) {
          const y = head - k;
          if (y < 0 || y >= rows) continue;
          g.fillStyle = k ? `rgba(60,235,130,${0.75 * (1 - k / len)})` : '#d8ffe6';
          g.fillText(AB[floor(rn(c * 31 + y, floor(t * 0.6 + rn(c, y) * 9)) * AB.length)], c * s, y * s);
        }
      }
    },
  };

  // ---------- список ----------
  // base — что под частицами (фон из галереи) или чем закрыть место шейдера, пока нет снимка.
  const flat = (a, b) => `linear-gradient(180deg,${a},${b})`;
  const groups = [
    ['Живые сцены', [
      ['aurora', 'Полярное сияние', D, flat('#040916', '#0a2a2c')], ['sea', 'Закат на море', D, flat('#1d1a4d', '#c4603f')], ['sky', 'Облака', L, flat('#4a94ea', '#b8def9')], ['pool', 'Вода', L, flat('#6bdbea', '#2eadcc')],
      ['nebula', 'Туманность', D, flat('#0a0818', '#381a5c')], ['warp', 'Гиперпрыжок', D, flat('#02020a', '#08081a')], ['synth', 'Ретровейв', D, flat('#2a0a45', '#8a2468')], ['flow', 'Перелив', D, flat('#23285f', '#5b2f73')],
      ['dew', 'Светлый перелив', L, flat('#e3e6fb', '#f9e6e6')], ['silk', 'Шёлк', D, flat('#1f0f40', '#7a3278')], ['lava', 'Лава', D, flat('#220a2c', '#5a1a2c')], ['ink', 'Чернила', D, flat('#04161c', '#0c5058')],
    ]],
    ['Ожившие фоны', [
      ['snow', 'Снегопад', D, 'alps'], ['rain', 'Дождь над городом', D, 'city'], ['meteors', 'Звездопад', D, 'milky'], ['fireflies', 'Светлячки', D, 'lavender'], ['petals', 'Лепестки сакуры', L, 'sakura'],
      ['leaves', 'Листопад', L, 'autumn'], ['bubbles', 'Пузырьки', D, 'underwater'], ['embers', 'Искры вулкана', D, 'volcano'], ['net', 'Созвездия', D, 'g-night'], ['code', 'Цифровой дождь', D, flat('#020a06', '#04140b')],
    ]],
  ].map(([name, items]) => ({ name, items: items.map(([id, title, tone, base]) => ({ id, name: title, tone, base })) }));
  const all = new Map(groups.flatMap((g) => g.items.map((it) => [it.id, it])));
  const under = (it) => (Backdrops.has(it.base) ? Backdrops.css(it.base) : it.base);

  // ---------- кадр ----------
  // Рисовальщик сцены на своём холсте: draw(t), free(). null — видеокарта недоступна.
  function painter(id, canvas) {
    if (FX[id]) {
      const g = canvas.getContext('2d');
      return {
        draw(t) { g.clearRect(0, 0, canvas.width, canvas.height); FX[id](g, canvas.width, canvas.height, t); },
        free() { canvas.width = 0; },
      };
    }
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) return null;
    const free = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}'], [gl.FRAGMENT_SHADER, HEAD + GL[id] + TAIL]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('живые обои:', id, gl.getAttachedShaders(prog)?.map((s) => gl.getShaderInfoLog(s)).join('\n'));
      free();
      return null;
    }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    const ut = gl.getUniformLocation(prog, 't');
    const ur = gl.getUniformLocation(prog, 'res');
    return {
      draw(t) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1f(ut, t);
        gl.uniform2f(ur, canvas.width, canvas.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      free,
    };
  }

  // ---------- снимки ----------
  // Один и тот же снимок идёт в галерею, под холст, пока тот не готов, и за панели окна.
  // Снимок стоящих обоев помним между запусками, чтобы новая вкладка не начиналась с пустоты.
  const [SW, SH] = [480, 270];
  const START = 40; // с какой секунды начинается сцена: в нуле частицы ещё не разошлись
  const KEEP = 'bastion.live.still';
  const stills = new Map(); // 'live:id' или 'video:версия' → адрес снимка
  let onStill = () => {};
  function restore() {
    try {
      const { key, data } = JSON.parse(localStorage.getItem(KEEP) || '{}');
      if (!key || !/^data:image\/jpeg;base64,/.test(data)) return;
      const bytes = Uint8Array.from(atob(data.slice(23)), (c) => c.charCodeAt(0));
      stills.set(key, URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })));
    } catch { /* снимок сделаем заново */ }
  }
  restore();
  function keep(key, canvas) {
    try { localStorage.setItem(KEEP, JSON.stringify({ key, data: canvas.toDataURL('image/jpeg', 0.85) })); } catch { /* без памяти тоже работает */ }
  }
  async function toStill(key, canvas) {
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.88));
    if (blob && !stills.has(key)) stills.set(key, URL.createObjectURL(blob));
    return stills.get(key) || '';
  }
  const surface = () => Object.assign(document.createElement('canvas'), { width: SW, height: SH });
  async function shoot(id) {
    const key = `live:${id}`;
    if (stills.has(key)) return stills.get(key);
    const it = all.get(id);
    const canvas = surface();
    const p = painter(id, canvas);
    if (!p) return '';
    const out = surface();
    const g = out.getContext('2d');
    if (Backdrops.has(it.base)) await Backdrops.sketch(it.base, out);
    else { g.fillStyle = '#06100b'; g.fillRect(0, 0, SW, SH); }
    p.draw(id === 'meteors' ? 44.3 : START);
    g.drawImage(canvas, 0, 0);
    p.free();
    const url = await toStill(key, out);
    if (cur.kind === 'live' && cur.id === id) keep(key, out);
    return url;
  }
  // Галерея: сцены снимаем по очереди; закрыли её — бросаем. list — [элемент, id].
  async function paint(list) {
    for (const [el, id] of list) el.style.backgroundImage = stills.has(`live:${id}`) ? `url("${stills.get(`live:${id}`)}")` : Backdrops.has(all.get(id).base) ? '' : all.get(id).base;
    for (const [el, id] of list) {
      if (!el.isConnected) return;
      if (stills.has(`live:${id}`)) continue;
      const url = await shoot(id).catch(() => '');
      if (url) el.style.backgroundImage = `url("${url}")`;
      // Между сценами — вздох, чтобы открытая галерея не замирала.
      await new Promise((done) => setTimeout(done, 16));
    }
  }

  // ---------- что стоит фоном ----------
  let A = {};
  let cur = { kind: '', id: '' };
  // Значение --wall для этих обоев; снимка ещё нет — делаем и зовём onStill.
  function css(look) {
    const video = look.bgKind === 'video';
    const it = video ? null : all.get(look.bgLive) || all.get('aurora');
    // Частицы лежат на своём фоне: он и есть картинка, снимок нужен только галерее.
    if (it && FX[it.id]) return under(it);
    const key = video ? `video:${look.bgVideo}` : `live:${it.id}`;
    const url = stills.get(key);
    if (url) return `url("${url}")`;
    if (video) return 'linear-gradient(var(--pg),var(--pg))';
    const id = it.id;
    // После первого кадра самих обоев: они важнее.
    if (cur.asked !== key) { cur.asked = key; setTimeout(() => shoot(id).then((u) => { if (u && cur.id === id) onStill(); }, () => {}), 400); }
    return it.base;
  }
  const videoTone = () => { try { return JSON.parse(localStorage.getItem(`${KEEP}.tone`) || '{}'); } catch { return {}; } };
  function tone(look) {
    if (look.bgKind === 'live') return (all.get(look.bgLive) || all.get('aurora')).tone;
    const v = videoTone();
    return v.v === look.bgVideo ? v.tone : D;
  }

  // ---------- показ ----------
  const FREE_MS = 20000;
  const ASK_MS = 1200;
  const QUALITY = { eco: { px: 0.45e6, fps: 24 }, normal: { px: 1.1e6, fps: 30 }, max: { px: 3.7e6, fps: 60 } };
  let host = null;
  let send = () => {};
  let shown = false; // открыта новая вкладка
  let covered = false; // её целиком закрыл обзор вкладок
  let seen = true;
  let focused = true;
  let act = null; // то, что на странице: { key, el, run(), pause(), free() }
  let freeTimer = 0;
  let askTimer = 0;
  const clocks = new Map(); // сцена → на какой секунде остановилась

  function place(el) {
    // Холст — во всё окно, как и сам фон: так он совпадает со снимком за панелями.
    const r = host.getBoundingClientRect();
    if (!r.width) return;
    Object.assign(el.style, { left: `${-r.left}px`, top: `${-r.top}px`, width: `${innerWidth}px`, height: `${innerHeight}px` });
  }

  function scene(id) {
    const el = document.createElement('canvas');
    const p = painter(id, el);
    if (!p) return null;
    let raf = 0;
    let last = 0;
    let scale = 1;
    let slow = 0;
    let t = clocks.get(id) ?? START;
    const q = () => QUALITY[A.liveQuality] || QUALITY.normal;
    function size() {
      place(el);
      const dpr = min(devicePixelRatio || 1, 2);
      const k = min(1, Math.sqrt(q().px / (innerWidth * innerHeight * dpr * dpr))) * dpr * scale;
      const w = max(2, Math.round(innerWidth * k));
      const h = max(2, Math.round(innerHeight * k));
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; return true; }
      return false;
    }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = now - last;
      const step = 1000 / q().fps;
      if (dt < step - 3) return;
      // Не успевает (слабая видеокарта или её нет) — рисуем мельче, а не реже.
      if (last && dt > step * 1.9 && dt < 1500) {
        if (++slow > 12 && scale > 0.3) { scale *= 0.75; slow = 0; size(); }
      } else if (slow > 0) slow -= 0.5;
      if (last) t += (min(dt, 100) / 1000) * (+A.liveSpeed || 1);
      last = now;
      p.draw(t);
      el.classList.add('on');
    }
    el.addEventListener('webglcontextlost', () => { if (act?.el === el) drop(); });
    return {
      el,
      size() { if (size() && !raf) p.draw(t); },
      run() { if (raf) return; last = 0; slow = 0; size(); raf = requestAnimationFrame(frame); },
      pause() { cancelAnimationFrame(raf); raf = 0; clocks.set(id, t); },
      free() { p.free(); },
      get playing() { return !!raf; },
    };
  }

  const VIDEO = (v) => `wallpaper.video?v=${v}`;
  // Плеер берёт файл по адресу и кусками. Где движок так не умеет (Linux), файл сначала
  // собирается в памяти страницы.
  async function whole(url) {
    const parts = [];
    let at = 0;
    for (;;) {
      const r = await fetch(url, { headers: { Range: `bytes=${at}-` } });
      if (!r.ok) throw new Error('нет видео');
      const part = await r.blob();
      parts.push(part);
      at += part.size;
      const total = +(r.headers.get('Content-Range') || '').split('/')[1];
      if (r.status !== 206 || !part.size || !(at < total)) return URL.createObjectURL(new Blob(parts, { type: part.type }));
    }
  }
  function film(v) {
    const el = document.createElement('video');
    Object.assign(el, { muted: true, loop: true, playsInline: true, preload: 'auto', disablePictureInPicture: true });
    let play = false;
    let blob = '';
    let dead = false;
    const go = () => { if (play && !dead) el.play().catch(() => {}); };
    el.addEventListener('error', async () => {
      if (blob || dead) return;
      blob = 'wait';
      try {
        const url = await whole(VIDEO(v));
        if (dead) { URL.revokeObjectURL(url); return; }
        blob = url;
        el.src = url;
        el.currentTime = clocks.get('video') || 0;
        go();
      } catch { /* остаётся снимок */ }
    });
    el.addEventListener('loadeddata', () => { snap(el, v); el.classList.add('on'); go(); });
    el.src = VIDEO(v);
    el.currentTime = clocks.get('video') || 0;
    return {
      el,
      size() { place(el); },
      run() { play = true; place(el); el.playbackRate = el.defaultPlaybackRate = max(0.25, min(2, +A.liveSpeed || 1)); go(); },
      pause() { play = false; el.pause(); clocks.set('video', el.currentTime); },
      free() { dead = true; el.removeAttribute('src'); el.load(); if (blob.startsWith('blob:')) URL.revokeObjectURL(blob); },
      get playing() { return play; },
    };
  }
  // Снимок видео: за панели окна и на время, пока плеер загружается. По нему же видно,
  // светлое видео или тёмное.
  async function snap(el, v) {
    const key = `video:${v}`;
    if (stills.has(key) || !el.videoWidth) return;
    const c = surface();
    const g = c.getContext('2d', { willReadFrequently: true });
    const k = max(SW / el.videoWidth, SH / el.videoHeight);
    try {
      g.drawImage(el, (SW - el.videoWidth * k) / 2, (SH - el.videoHeight * k) / 2, el.videoWidth * k, el.videoHeight * k);
      const px = g.getImageData(0, 0, SW, SH).data;
      let sum = 0;
      for (let i = 0; i < px.length; i += 64) sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      localStorage.setItem(`${KEEP}.tone`, JSON.stringify({ v, tone: sum / (px.length / 64) > 150 ? L : D }));
      if (cur.kind === 'video' && cur.id === v) keep(key, c);
      if (await toStill(key, c)) onStill();
    } catch { /* без снимка: видео играет и так */ }
  }

  function drop() {
    clearTimeout(freeTimer);
    freeTimer = 0;
    if (!act) return;
    if (act.playing) act.pause();
    act.el.remove();
    act.free();
    act = null;
  }
  const want = () => !!cur.kind && shown && A.bgNewtab !== false;
  function sync() {
    if (!host) return;
    const on = want();
    if (on && !askTimer) { askTimer = setInterval(ask, ASK_MS); ask(); }
    if (!on && askTimer) { clearInterval(askTimer); askTimer = 0; }
    const key = `${cur.kind}:${cur.id}`;
    if (act && act.key !== key) drop();
    const run = on && !covered && !document.hidden && seen && (focused || !A.liveIdle);
    if (run) {
      clearTimeout(freeTimer);
      freeTimer = 0;
      if (!act) {
        const made = cur.kind === 'video' ? film(cur.id) : scene(cur.id);
        // Видеокарта недоступна: остаётся неподвижный фон.
        if (!made) return;
        act = made;
        act.key = key;
        host.append(act.el);
      }
      act.run();
    } else if (act) {
      if (act.playing) act.pause();
      if (!freeTimer) freeTimer = setTimeout(drop, FREE_MS);
    }
  }
  const ask = () => { if (!document.hidden) send({ cmd: 'front' }); };
  document.addEventListener('visibilitychange', () => { if (want()) ask(); sync(); });
  // Вернулись в окно — не ждём очередного вопроса.
  addEventListener('focus', () => { if (want()) ask(); });

  // Вид применён (applyLook): какие обои выбраны. kind пустой — живых нет.
  function apply(look, kind) {
    A = look;
    const id = kind === 'video' ? look.bgVideo : kind ? (all.has(look.bgLive) ? look.bgLive : 'aurora') : '';
    if (cur.kind !== kind || cur.id !== id) cur = { kind, id };
    act?.size();
    sync();
  }

  // ---------- выбор своего видео ----------
  const MAX_VIDEO = 200 * 1024 * 1024;
  // Подходит ли файл: движок должен показать хоть кадр. Ответ — текст ошибки или ''.
  function check(file) {
    if (!/\.(mp4|m4v|mov|webm)$/i.test(file.name) && !/^video\/(mp4|webm|quicktime)$/.test(file.type)) return Promise.resolve('Подойдёт видео MP4 или WebM');
    if (file.size > MAX_VIDEO) return Promise.resolve('Видео больше 200 МБ. Возьмите покороче или сожмите его');
    return new Promise((done) => {
      const v = document.createElement('video');
      const url = URL.createObjectURL(file);
      const end = (text) => { clearTimeout(timer); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); done(text); };
      const timer = setTimeout(() => end('Это видео не открылось'), 15000);
      v.muted = true;
      v.preload = 'auto';
      v.onloadeddata = () => end(v.videoWidth ? '' : 'В этом файле нет видео');
      v.onerror = () => end('Bastion не проигрывает такое видео. Подойдёт MP4 (H.264) или WebM');
      v.src = url;
    });
  }
  // Видео убрали: не должно остаться и снимка.
  function forget() {
    for (const [key, url] of stills) if (key.startsWith('video:')) { URL.revokeObjectURL(url); stills.delete(key); }
    clocks.delete('video');
    try {
      if ((localStorage.getItem(KEEP) || '').includes('"video:')) localStorage.removeItem(KEEP);
      localStorage.removeItem(`${KEEP}.tone`);
    } catch { /* нечего убирать */ }
  }

  return {
    groups, css, tone, paint, apply, check, forget,
    has: (id) => all.has(id),
    videoStill: (v) => stills.get(`video:${v}`) || '',
    any: (not) => { const ids = [...all.keys()].filter((id) => id !== not); return ids[floor(Math.random() * ids.length)]; },
    start(o) {
      host = o.host;
      send = o.send;
      onStill = o.onStill;
      new ResizeObserver(() => act?.size()).observe(host);
      addEventListener('resize', () => act?.size());
    },
    cover(on) { if (covered !== on) { covered = on; sync(); } },
    show(on) { if (shown !== on) { shown = on; sync(); } },
    front(m) { if (seen !== m.seen || focused !== m.focused) { seen = m.seen; focused = m.focused; sync(); } },
    // Для проверок: играет ли сейчас и что на странице.
    state: () => ({ playing: !!act?.playing, held: !!act, key: act?.key || '' }),
  };
})();
