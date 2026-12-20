// Distances are in metres; prices are in KZT. Both the editor and the Worker
// use this module. Catalogue data never comes from a submitted plan.
import { catalogPage } from './catalog-reference.js';
import { playAdditions } from './catalog-play.js';
import { sportAdditions } from './catalog-sport.js';
import { suppliedPlay } from './catalog-uct-play.js';
import { suppliedSport } from './catalog-uct-sport.js';
export { priceList } from './catalog-reference.js';
export const MAX_SIDE = 60;
export const MIN_SIDE = 3;
export const MAX_ITEMS = 40;
export const PRICE_DATE = '2024-07-01';
export const spacingCode = 'https://new-shop.ksm.kz/media/egfntd/ntdgo/SP_RK_3.01-105-2013.pdf';
export const regulation = 'https://adilet.zan.kz/rus/docs/H17EV000021';

// The catalogue lists overall zone dimensions only. Actual passport drawings
// take priority. clear = [left, top, right, bottom] in the unrotated preview.
const products = [
  { id: 'slide', name: {ru: 'Горка «Малыш»', kk: '«Малыш» сырғанағы'}, category: 'play', sku: 'ИО 41.01.01',
    w: 2.67, d: 0.85, h: 2.1, publishedZone: [6.17, 3.85], clear: [1.5, 1.5, 2, 1.5], price: 660100, age: {min: 3, max: 12}, page: 14, color: '#ed835a' },
  { id: 'swing', name: {ru: 'Качели М1', kk: 'М1 әткеншегі'}, category: 'play', sku: 'ИО 11.М.01.03',
    w: 1.995, d: 1.45, h: 2.07, publishedZone: [2, 7], clear: [1.5, 5.55, 1.5, 5.55], price: 253800, age: {min: 3, max: null}, page: 1, color: '#e2b857' },
  { id: 'toddlerSwing', name: {ru: 'Качели-люлька М1', kk: 'М1 бесік-әткеншегі'}, category: 'play', sku: 'ИО 11.М.04.03',
    w: 1.995, d: 1.45, h: 2.07, publishedZone: [2, 7], clear: [1.5, 5.55, 1.5, 5.55], price: 271400, age: {min: 1, max: 3}, page: 1, color: '#d49c6a' },
  { id: 'balance', name: {ru: 'Качалка-балансир', kk: 'Теңселме әткеншек'}, category: 'play', sku: 'ИО 21.Д.01.04',
    w: 2, d: 0.35, h: 0.6, publishedZone: [4, 2.35], clear: [2, 1, 2, 1], price: 69000, age: {min: 4, max: 8}, page: 7, color: '#a7a2d7' },
  { id: 'sandbox', name: {ru: 'Песочница', kk: 'Құмсалғыш'}, category: 'play', sku: 'ИО 5.01.02-01',
    w: 1.7, d: 1.7, h: 0.244, publishedZone: [2.7, 2.7], clear: [0.5, 0.5, 0.5, 0.5], price: 174400, age: {min: 2, max: null}, page: 17, color: '#e3c77b' },
  { id: 'play', name: {ru: 'Комплекс «Карапуз»', kk: '«Карапуз» ойын кешені'}, category: 'play', sku: 'ДИК 1.001.06-02',
    w: 3.06, d: 2.67, h: 1.6, publishedZone: [6.06, 6.17], clear: [3, 3.5, 3, 3.5], price: 1373790, priceDate: '2026-11-27', priceSource: 'https://batr.kz/p101511267-karapuz-eko-dik.html', age: {min: 3, max: 7}, page: 25, color: '#d89473' },
  { id: 'climber', name: {ru: 'Рукоход', kk: 'Аспалы саты'}, category: 'sport', sku: 'СО 1.30.01-01',
    w: 2.2, d: 0.58, h: 1.5, publishedZone: [5.2, 3.58], clear: [1.5, 1.5, 1.5, 1.5], price: 103200, age: {min: 3, max: 7}, page: 101, color: '#83b7ac' },
  { id: 'bars', name: {ru: 'Параллельные брусья', kk: 'Қоссырық'}, category: 'sport', sku: 'СО 2.50.01-01',
    w: 2.9, d: 0.58, h: 1.2, publishedZone: [5.9, 3.58], clear: [1.5, 1.5, 1.5, 1.5], price: 103200, age: {min: 5, max: 12}, page: 103, color: '#7daad1' },
  { id: 'workout', name: {ru: 'Турник', kk: 'Керме'}, category: 'sport', sku: 'СО 2.20.07',
    w: 1.06, d: 0.08, h: 2.4, publishedZone: [4.06, 3.08], clear: [1.5, 1.5, 1.5, 1.5], price: 162430, priceDate: '2026-11-27', priceSource: 'https://batr.kz/p73888261-turnik-bolshoj-22007.html', age: {min: 5, max: 12}, page: 103, color: '#82aa96' },
  { id: 'bench', name: {ru: 'Скамья для пресса', kk: 'Пресс орындығы'}, category: 'sport', sku: 'СО 2.40.05',
    w: 1.8, d: 0.61, h: 0.7, publishedZone: [2.8, 1.61], clear: [0.5, 0.5, 0.5, 0.5], price: 122700, age: {min: 10, max: null}, page: 103, color: '#bd9d79' },
  { id: 'parkBench', name: {ru: 'Парковая скамья со спинкой', kk: 'Арқалығы бар саябақ орындығы'}, category: 'rest', sku: 'МФ 42.01.16',
    w: 1.95, d: 0.695, h: 0.8, publishedZone: [2.95, 1.695], clear: [0.5, 0.5, 0.5, 0.5], price: 175000,
    priceDate: '2026-11-28', priceSource: 'https://batr.kz/p98574721-skamya-parkovaya-420116.html', age: {min: null, max: null}, page: 84, color: '#a67c52' }
];

const originalActivities = {
  slide: 'slide', swing: 'swing', toddlerSwing: 'swing', balance: 'balance',
  sandbox: 'sandbox', play: 'playStructure', climber: 'climb', bars: 'parallelBars',
  workout: 'pullup', bench: 'core', parkBench: 'seating'
};
const supplied = [...suppliedPlay,...suppliedSport].map(p=>({...p,collection:p.catalogSection}));
const updatedSkus = new Set(supplied.map(p=>p.sku.toUpperCase().replace(/[^\p{L}\p{N}]/gu,'')));
const previous = [...products,...playAdditions,...sportAdditions].map(p=>({...p,collection:'reference',
  archived:updatedSkus.has(p.sku.toUpperCase().replace(/[^\p{L}\p{N}]/gu,''))}));
export const CATALOG = [...supplied,...previous].map(product => {
  const source = product.source ?? catalogPage(product.page);
  return {
    ...product, source, kind: product.kind ?? product.id,
    activityGroup: product.activityGroup ?? originalActivities[product.id],
    clearanceSource: product.clearanceSource ?? source,
    priceDate: product.priceDate === undefined && product.collection==='reference' ? PRICE_DATE : product.priceDate ?? null, priceSource: product.priceSource ?? source
  };
});
// A saved order keeps its own model revision even if a later sheet reuses the SKU.
export const activeCatalog = CATALOG.filter(p=>!p.archived);
export const placementCatalog = activeCatalog.filter(p=>p.placeable!==false);
const byId = new Map(CATALOG.map(product => [product.id, product]));
export const catalogById = id => byId.get(id);
const dimensionsOK = (w, d) => [w, d].every(n => Number.isInteger(n) && n >= MIN_SIDE && n <= MAX_SIDE);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function makePlan(w = 25, d = 25) {
  if (!dimensionsOK(w, d)) throw new RangeError('Invalid site dimensions');
  return {w, d, holes: [], items: []};
}

const rotations = [0, 90, 180, 270];
const round = n => Math.round(n * 1000000) / 1000000;
export function bounds(item) {
  const product = catalogById(item?.productId);
  if (!product || !rotations.includes(item.r)) return null;
  const turns = item.r / 90;
  const clear = product.clear;
  const left = clear[(4 - turns) % 4];
  const top = clear[(5 - turns) % 4];
  const right = clear[(6 - turns) % 4];
  const bottom = clear[(7 - turns) % 4];
  const body = {x: item.x, y: item.y, w: turns % 2 ? product.d : product.w, d: turns % 2 ? product.w : product.d};
  return {body, zone: {x: round(body.x - left), y: round(body.y - top), w: round(body.w + left + right), d: round(body.d + top + bottom)}};
}

// Integral image of excluded cells makes each rectangular zone lookup O(1).
function fieldIndex(plan) {
  const stride = plan.w + 1;
  const mask = new Uint16Array(stride * (plan.d + 1));
  for (const index of plan.holes) mask[(1 + Math.floor(index / plan.w)) * stride + 1 + index % plan.w] = 1;
  for (let y = 1; y <= plan.d; y++) {
    let rowSum = 0;
    for (let x = 1; x <= plan.w; x++) {
      const i = y * stride + x;
      rowSum += mask[i];
      mask[i] = rowSum + mask[i - stride];
    }
  }
  return {w: plan.w, d: plan.d, stride, mask};
}

function fits(zone, field, neighbours) {
  const lastX = round(zone.x + zone.w);
  const lastY = round(zone.y + zone.d);
  if (zone.x < 0 || zone.y < 0 || lastX > field.w || lastY > field.d) return false;
  const x1 = Math.floor(zone.x), x2 = Math.ceil(lastX);
  const row1 = Math.floor(zone.y) * field.stride, row2 = Math.ceil(lastY) * field.stride;
  const m = field.mask;
  if (m[row2+x2] - m[row2+x1] - m[row1+x2] + m[row1+x1] > 0) return false;
  return !neighbours.some(other => zone.x < round(other.x + other.w) && lastX > other.x &&
    zone.y < round(other.y + other.d) && lastY > other.y);
}

function validCoordinates(item) {
  return record(item) && byId.has(item.productId) && byId.get(item.productId).placeable!==false && Number.isInteger(item.x) && Number.isInteger(item.y) && rotations.includes(item.r);
}

export function canPlace(plan, item, ignoreId = item?.id) {
  if (!validCoordinates(item) || !plan || !dimensionsOK(plan.w,plan.d) || !Array.isArray(plan.holes) || !Array.isArray(plan.items)) return false;
  const neighbours = plan.items.filter(i => i.id !== ignoreId).map(i => bounds(i)?.zone);
  return neighbours.every(Boolean) && fits(bounds(item).zone, fieldIndex(plan), neighbours);
}

export const entranceSides = ['top','right','bottom','left'];
const planFields = new Set(['w','d','holes','items','entrance']);
const itemFields = new Set(['id','productId','x','y','r']);
const failure = error => ({ok: false, errors: [error]});

export function validatePlan(plan) {
  if (!record(plan) || Object.keys(plan).some(k => !planFields.has(k)) || !dimensionsOK(plan.w, plan.d)) return failure('dimensions');
  if (Object.hasOwn(plan,'entrance') && !entranceSides.includes(plan.entrance)) return failure('entrance');
  if (!Array.isArray(plan.holes) || plan.holes.length >= plan.w * plan.d || plan.holes.some(i => !Number.isInteger(i) || i < 0 || i >= plan.w * plan.d) || new Set(plan.holes).size !== plan.holes.length) return failure('holes');
  if (!Array.isArray(plan.items) || plan.items.length > MAX_ITEMS) return failure('items');
  const seen = new Set();
  const neighbours = [];
  const field = fieldIndex(plan);
  for (const item of plan.items) {
    if (!validCoordinates(item) || Object.keys(item).some(k => !itemFields.has(k)) ||
      typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(item.id) || seen.has(item.id)) return failure('item');
    const {zone} = bounds(item);
    if (!fits(zone, field, neighbours)) return failure('clearance');
    seen.add(item.id);
    neighbours.push(zone);
  }
  return {ok: true, errors: []};
}

export function estimate(plan) {
  return plan.items.reduce((total, item) => total + catalogById(item.productId).price, 0);
}

// Search clockwise orientations around a target, in increasing grid distance.
// In a mixed selection the preferred targets distribute work and play equipment.
function findInField(plan, productId, target, field, neighbours) {
  const product = catalogById(productId);
  const candidates = [];
  // The target is the desired centre of the (unrotated) equipment in metres.
  const centreX = target.x - product.w / 2;
  const centreY = target.y - product.d / 2;
  for (let y = 0; y < plan.d; y++) {
    for (let x = 0; x < plan.w; x++) candidates.push({x, y, dist: (x-centreX)**2 + (y-centreY)**2});
  }
  candidates.sort((a,b) => a.dist - b.dist);
  const variants = rotations.map(r => ({r, zone: bounds({productId, x: 0, y: 0, r}).zone}));
  for (const {x,y} of candidates) {
    for (const {r,zone} of variants) {
      if (fits({...zone, x: round(x + zone.x), y: round(y + zone.y)}, field, neighbours)) return {x,y,r};
    }
  }
  return null;
}

export function findPlacement(plan, productId, target = {x: plan.w / 2, y: plan.d / 2}) {
  if (!byId.has(productId) || byId.get(productId).placeable===false || !validatePlan(plan).ok || plan.items.length >= MAX_ITEMS) return null;
  return findInField(plan, productId, target, fieldIndex(plan), plan.items.map(item => bounds(item).zone));
}

export function parseField(input) {
  if (typeof input !== 'string' || !input.trim() || input.length > 800) return null;
  const text = input.normalize('NFKC').toLowerCase().replace(/ё/g,'е');
  // Local grammar covers rectangles and one positioned rectangular cutout.
  // A prompt outside it is passed to the server editor, never guessed here.
  if (/[-+−]\s*\d|\d[.,]\d|треуг|трапец|круг|дөңгелек|үшбұрыш|радиус|диаметр|кругл|көлбеу|окруж|диагонал|полукруг|овал|көпбұрыш/.test(text)) return null;
  const pairs = [...text.matchAll(/(\d+)\s*(?:метр(?:а|ов)?\s*|м\s*)?(?:[xх×*]|на|by|[-–]?(?:ға|ге|қа|ке))\s*(\d+)/gu)];
  if (!pairs.length || pairs.length > 2) return null;
  if ((text.match(/\d+/g) || []).length !== pairs.length * 2) return null;
  const w = Number(pairs[0][1]), d = Number(pairs[0][2]);
  if (!dimensionsOK(w,d)) return null;
  const plan = makePlan(w,d);
  const cutout = /дыр|отверсти|вырез|исключ|пуст|выреж|вырез|убер|убра|қуы[сз]|ойық|алып\s*таста|тесік|шұңқыр|кесік|бос/u.test(text);
  if (pairs.length === 1) return cutout || /[глп]-образ|тәрізд|угол|бұрышта|бұрышын|пруд|дерев|ағаш|газон|уступ|выступ|центре|ортасында/u.test(text) ? null : plan;
  if (!cutout) return null;
  const hw = Number(pairs[1][1]), hd = Number(pairs[1][2]);
  if (hw < 1 || hd < 1 || hw > w || hd > d || hw * hd >= w * d) return null;
  const middle = /центр|середин|ортас|ортаң/u.test(text);
  const left = /лев|сол/u.test(text), right = /прав|оң/u.test(text);
  const top = /верх|сверху|жоғар|үстің/u.test(text), bottom = /ниж|снизу|төмен/u.test(text);
  if ((!middle && !(left || right || top || bottom)) || left && right || top && bottom) return null;
  const x0 = left ? 0 : right ? w - hw : Math.floor((w - hw) / 2);
  const y0 = top ? 0 : bottom ? d - hd : Math.floor((d - hd) / 2);
  for (let y = y0; y < y0 + hd; y++) {
    for (let x = x0; x < x0 + hw; x++) plan.holes.push(y * w + x);
  }
  return plan;
}

export { optimizeLayout, autoPlace } from "./layout-search.js";
