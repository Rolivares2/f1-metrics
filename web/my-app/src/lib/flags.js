// Banderas simplificadas en SVG (Windows no dibuja los emojis de banderas). Lienzo de 60 × 40.

const rect = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const bg = (fill) => rect(0, 0, 60, 40, fill);
const disc = (cx, cy, r, fill) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
const path = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const line = (d, color, w) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}"/>`;
const rows = (...c) => c.map((f, i) => rect(0, (40 / c.length) * i, 60, 40 / c.length + 0.1, f)).join('');
const cols = (...c) => c.map((f, i) => rect((60 / c.length) * i, 0, 60 / c.length + 0.1, 40, f)).join('');
function star(cx, cy, r, fill, points = 5, inner = 0.4) {
  const pts = Array.from({ length: points * 2 }, (_, i) => {
    const a = (Math.PI * i) / points - Math.PI / 2;
    const d = i % 2 ? r * inner : r;
    return `${(cx + d * Math.cos(a)).toFixed(2)},${(cy + d * Math.sin(a)).toFixed(2)}`;
  });
  return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`;
}
const unionJack = (w, h) => `<svg x="0" y="0" width="${w}" height="${h}" viewBox="0 0 60 40" preserveAspectRatio="none">${bg('#012169')}
  ${line('M0 0L60 40M60 0L0 40', '#fff', 8)}${line('M0 0L60 40M60 0L0 40', '#C8102E', 3)}
  ${line('M30 0V40M0 20H60', '#fff', 13)}${line('M30 0V40M0 20H60', '#C8102E', 8)}</svg>`;
// borde dentado (Baréin y Catar)
const serrated = (x, teeth, depth, fill) => {
  const h = 40 / teeth;
  let d = `M0 0H${x}`;
  for (let i = 0; i < teeth; i++) d += `L${x + depth} ${h * (i + 0.5)}L${x} ${h * (i + 1)}`;
  return path(`${d}H0Z`, fill);
};

const FLAGS = {
  de: ['Alemania', () => rows('#000', '#DD0000', '#FFCE00')],
  tr: ['Turquía', () => `${bg('#E30A17')}${disc(21, 20, 10, '#fff')}${disc(23.5, 20, 8, '#E30A17')}${star(33.5, 20, 5, '#fff', 5, 0.42)}`],
  my: ['Malasia', () => `${rows(...Array.from({ length: 14 }, (_, i) => (i % 2 ? '#fff' : '#CC0001')))}${rect(0, 0, 30, 22.9, '#010066')}${disc(11, 11.5, 6.2, '#FFCC00')}${disc(13, 11.5, 5.2, '#010066')}${star(19.5, 11.5, 5.4, '#FFCC00', 14, 0.55)}`],
  au: ['Australia', () => `${bg('#012169')}${unionJack(30, 20)}${star(15, 30, 6, '#fff', 7, 0.45)}${star(45, 7, 2.6, '#fff', 7)}${star(38, 18, 2.6, '#fff', 7)}${star(52, 15, 2.6, '#fff', 7)}${star(45, 33, 3, '#fff', 7)}${star(48, 22, 1.5, '#fff')}`],
  cn: ['China', () => `${bg('#DE2910')}${star(11, 11, 7, '#FFDE00')}${star(22, 4, 2.3, '#FFDE00')}${star(26, 9, 2.3, '#FFDE00')}${star(26, 16, 2.3, '#FFDE00')}${star(22, 21, 2.3, '#FFDE00')}`],
  jp: ['Japón', () => `${bg('#fff')}${disc(30, 20, 12, '#BC002D')}`],
  bh: ['Baréin', () => `${bg('#CE1126')}${serrated(15, 5, 8, '#fff')}`],
  sa: ['Arabia Saudí', () => `${bg('#006C35')}${line('M14 14q4-5 8 0t8 0t8 0t8 0M17 19h26', '#fff', 2)}${line('M15 28h28', '#fff', 1.8)}${path('M43 25.5l5 2.5-5 2.5z', '#fff')}`],
  us: ['Estados Unidos', () => `${rows(...Array.from({ length: 13 }, (_, i) => (i % 2 ? '#fff' : '#B22234')))}${rect(0, 0, 26, 21.5, '#3C3B6E')}${[4, 9, 14].flatMap((y) => [3, 8, 13, 18, 23].map((x) => star(x, y + 1.5, 1.7, '#fff'))).join('')}`],
  it: ['Italia', () => cols('#009246', '#fff', '#CE2B37')],
  mc: ['Mónaco', () => rows('#CE1126', '#fff')],
  es: ['España', () => `${rows('#AA151B', '#F1BF00', '#F1BF00', '#AA151B')}${rect(13, 15, 7, 10, '#AA151B')}${rect(14, 13, 5, 2, '#8A6D00')}`],
  ca: ['Canadá', () => `${bg('#fff')}${rect(0, 0, 15, 40, '#D52B1E')}${rect(45, 0, 15, 40, '#D52B1E')}${path('M30 7l3 6 3-1.5-1.5 9 5-5 1 3 5-1-2 7 2 1.5-9 7 1 3-7-1v7h-1.4v-7l-7 1 1-3-9-7 2-1.5-2-7 5 1 1-3 5 5-1.500-9 3 1.500z', '#D52B1E')}`],
  at: ['Austria', () => rows('#ED2939', '#fff', '#ED2939')],
  gb: ['Gran Bretaña', () => unionJack(60, 40)],
  be: ['Bélgica', () => cols('#000', '#FDDA24', '#EF3340')],
  hu: ['Hungría', () => rows('#CE2939', '#fff', '#477050')],
  nl: ['Países Bajos', () => rows('#AE1C28', '#fff', '#21468B')],
  az: ['Azerbaiyán', () => `${rows('#00B5E2', '#EF3340', '#509E2F')}${disc(29, 20, 5.6, '#fff')}${disc(30.6, 20, 4.6, '#EF3340')}${star(36, 20, 3.2, '#fff', 8, 0.5)}`],
  sg: ['Singapur', () => `${rows('#EF3340', '#fff')}${disc(12, 10, 7, '#fff')}${disc(15, 10, 7, '#EF3340')}${[[19, 5], [15, 8.5], [23, 8.5], [16.5, 13.5], [21.5, 13.5]].map(([x, y]) => star(x, y, 2, '#fff')).join('')}`],
  mx: ['México', () => `${cols('#006847', '#fff', '#CE1126')}${disc(30, 20, 5, '#8C6D3F')}${line('M23 22a8 8 0 0 0 14 0', '#006847', 1.8)}`],
  br: ['Brasil', () => `${bg('#009C3B')}${path('M30 4L56 20L30 36L4 20Z', '#FFDF00')}${disc(30, 20, 9, '#002776')}${line('M21.5 18q9-2 17 4', '#fff', 1.6)}`],
  qa: ['Catar', () => `${bg('#8A1538')}${serrated(16, 9, 6, '#fff')}`],
  ae: ['Emiratos Árabes Unidos', () => `${rows('#00732F', '#fff', '#000')}${rect(0, 0, 15, 40, '#FF0000')}`],
};

// palabra que aparece en el nombre de la ronda -> país
const COUNTRY = [
  ['australia', 'au'], ['china', 'cn'], ['japon', 'jp'], ['barein', 'bh'], ['arabia', 'sa'], ['miami', 'us'],
  ['emilia', 'it'], ['monaco', 'mc'], ['espana', 'es'], ['canada', 'ca'], ['austria', 'at'], ['bretana', 'gb'],
  ['belgica', 'be'], ['hungria', 'hu'], ['paises bajos', 'nl'], ['italia', 'it'], ['azerbaiyan', 'az'],
  ['singapur', 'sg'], ['estados unidos', 'us'], ['mexico', 'mx'], ['sao paulo', 'br'], ['las vegas', 'us'],
  ['catar', 'qa'], ['abu dabi', 'ae'], ['malasia', 'my'], ['turquia', 'tr'], ['alemania', 'de'],
];

/** Bandera del Gran Premio a partir de su nombre; vacío si no se reconoce (nombres propios). */
export function flag(name = '') {
  const plain = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const code = COUNTRY.find(([word]) => plain.includes(word))?.[1];
  if (!code) return '';
  const [country, draw] = FLAGS[code];
  return `<svg class="flag" viewBox="0 0 60 40" role="img" aria-label="Bandera de ${country}"><title>${country}</title>${draw()}</svg>`;
}
