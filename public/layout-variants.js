// A variant keeps the installed equipment and the function of each purchased
// slot. Catalogue replacements are still subject to the actual placement test.
import {placementCatalog as CATALOG, catalogById} from './model.js';

const countIds = ids => {
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
};
const mixKey = ids => [...ids].sort().join('/');

export function absentFrom(ids, present) {
  const remaining = countIds(present);
  return ids.filter(id => {
    const count = remaining.get(id) ?? 0;
    if (!count) return true;
    remaining.set(id, count - 1);
    return false;
  });
}

function possibleReplacements(source, policy) {
  if (policy === 'local') {
    // Without an age brief keep a meaningful age interval in common. In
    // particular a toddler cradle and the standard swing only meet at age 3.
    return CATALOG.filter(other => (!Number.isFinite(source.age.min) || Number.isFinite(other.age.min))
      && Math.min(source.age.max ?? Infinity, other.age.max ?? Infinity)
      > Math.max(source.age.min ?? 0, other.age.min ?? 0)).map(p => p.id);
  }
  const options = policy?.substitutions?.[source.id];
  return Array.isArray(options) ? options : [];
}

// “In one option A + B, in another C + D” ties the participating
// activities into one purchase. Other activities and installed items stay free.
export function linkedKitRule(policy) {
  if (!Array.isArray(policy?.linkedKits)) return null;
  const kits = policy.linkedKits.filter(kit => Array.isArray(kit) && kit.length && kit.every(id => catalogById(id)));
  if (!kits.length) return null;
  const groups = new Set(kits.flat().map(id => catalogById(id).activityGroup));
  const keys = new Set(kits.map(mixKey));
  const contains = id => groups.has(catalogById(id).activityGroup);
  const matches = ids => keys.has(mixKey(ids.filter(contains)));
  return {kits, contains, matches};
}

export function planVariants(plan, opt, available, freeArea, fits, areaOf, linked) {
  if (!opt.excluded.length || !opt.requested || opt.mode !== 'add' || typeof opt.budget !== 'number' || !(available >= 0) || opt.requested.length > opt.limit) return null;
  const accepted = opt.requested, original = opt.originalRequested;
  const policy = opt.variantPolicy;
  const omitted = original && absentFrom(accepted, original).length === 0
    ? absentFrom(original, accepted).slice(0, opt.limit - accepted.length) : [];
  if (!policy && !omitted.length) return null;
  const installed = plan.items.map(item => item.productId), fixed = new Set(installed);
  const history = opt.excluded.map(layout => layout ? layout.split('|').map(row => row.split('/')[0]) : []);
  const known = new Set(history.map(mixKey));
  const last = opt.referenceIds ? [...installed, ...opt.referenceIds] : history.at(-1), lastKey = mixKey(last);
  const pins = opt.purchasedPins ?? [];
  const minimum = Math.max(accepted.length, ...history.map(ids => ids.length - installed.length));
  const options = new Map(), seen = new Set(), pool = [];
  let fallback = null;

  function candidates(id) {
    if (!options.has(id)) {
      const source = catalogById(id);
      const permitted = opt.category === 'all' || source.category === opt.category || source.category === 'rest';
      // Injective assignments below protect distinct models within the order.
      // Installed equipment counts too: a replacement should not introduce an
      // extra copy of something already on site.
      // The accepted first kit may itself be a fallback for a kit that did
      // not fit. Pair membership is symmetric even when the SKU map is not.
      const kitChoices = linked?.kits.some(kit => kit.includes(id)) ? linked.kits.flat() : [];
      const allowed = [...possibleReplacements(source, policy), ...kitChoices];
      const ids = [id, ...allowed.filter(other => !fixed.has(other))];
      options.set(id, permitted ? [...new Set(ids)].filter(other => {
        const target = catalogById(other);
        return target?.activityGroup === source.activityGroup && target.category === source.category && (pins.includes(other) || fits(other));
      }) : []);
    }
    return options.get(id);
  }

  function explore(slots) {
    if (slots.length < minimum) return;
    // Bind physical pins to eligible slots in the *original* programme. A
    // spiral slide already accepted as a replacement for a double slide must
    // fill that slot, even though the original SKU no longer appears on site.
    // Augmenting paths handle two different source models with shared choices.
    const pinForSlot = new Map();
    const eligibleSlots = pins.map(target => slots.map((source,i) => i)
      .filter(i => candidates(slots[i]).includes(target))
      .sort((a,b) => Number(slots[b]===target)-Number(slots[a]===target)));
    function bind(pin, visited) {
      for (const slot of eligibleSlots[pin]) {
        if (visited.has(slot)) continue;
        visited.add(slot);
        if (!pinForSlot.has(slot) || bind(pinForSlot.get(slot), visited)) {
          pinForSlot.set(slot,pin);
          return true;
        }
      }
      return false;
    }
    if (!pins.every((_,i) => bind(i,new Set()))) return;
    const freeSlots = slots.filter((_,i) => !pinForSlot.has(i));
    const counts = countIds(freeSlots), sources = [...counts.keys()];
    const lockedFrom = new Map();
    for (const [slot,pin] of pinForSlot) {
      if (!lockedFrom.has(pins[pin])) lockedFrom.set(pins[pin],new Set());
      lockedFrom.get(pins[pin]).add(slots[slot]);
    }
    const assignment = new Map(), used = new Set();
    const combinations=sources.reduce((n,id)=>Math.min(10001,n*candidates(id).length),1);
    let visited=0,pass=0;
    function assign(index, cost, area) {
      if(combinations>10000 && ++visited>Math.max(200,sources.length*8))return;
      if (index < sources.length) {
        const id = sources[index], units = counts.get(id);
        const choices=candidates(id);
        const offset=pass?Math.floor((pass*(index+1)*.61803398875%1)*choices.length):0;
        for(let i=0;i<choices.length;i++){
          const target=choices[(i+offset)%choices.length];
          if (used.has(target) || lockedFrom.has(target) && !lockedFrom.get(target).has(id) || !fits(target)) continue;
          const product = catalogById(target);
          const price = cost + product.price * units, space = area + areaOf(product) * units;
          if (price > available || space > freeArea + 1e-6) continue;
          used.add(target); assignment.set(id, target);
          assign(index + 1, price, space);
          used.delete(target); assignment.delete(id);
        }
        return;
      }
      const ids = slots.map((id,i) => pinForSlot.has(i) ? pins[pinForSlot.get(i)] : assignment.get(id));
      if (new Set(ids).size < new Set(slots).size) return;
      const full = [...installed, ...ids], key = mixKey(full);
      if (linked && ids.some(linked.contains) && !linked.matches(ids)) return;
      if (key === lastKey) { fallback = ids; return; }
      if (known.has(key) || seen.has(key)) return;
      seen.add(key);
      const changed = absentFrom(full, last);
      const groups = new Set(changed.map(id => catalogById(id).activityGroup)).size;
      // Count physical substitutions across groups. Extra quantities can only
      // come from missing slots in the original brief.
      pool.push({ids, cost, area, key, changes: changed.length, groups});
    }
    const pinCost=pins.reduce((sum,id)=>sum+catalogById(id).price,0);
    const pinArea=pins.reduce((sum,id)=>sum+areaOf(catalogById(id)),0);
    if(pinCost<=available && pinArea<=freeArea+1e-6){
      // Small declared choices are exhaustive. On a large catalogue, vary
      // the starting choice in each slot instead of expanding their product.
      const passes=combinations>10000?48:1;
      for(pass=0;pass<passes;pass++){visited=0;assign(0,pinCost,pinArea);}
    }
  }

  explore(accepted);
  if(!fallback && last.length-installed.length===accepted.length){
    const previous=absentFrom(last,installed);
    if(previous.reduce((sum,id)=>sum+catalogById(id).price,0)<=available)fallback=previous;
  }
  if (omitted.length) {
    // Keep the accepted slots in every recipe. Try to recover an entire brief,
    // then smaller affordable/compact subsets without a powerset search.
    const orders = [omitted, [...omitted].sort((a,b) => catalogById(a).price - catalogById(b).price),
      [...omitted].sort((a,b) => areaOf(catalogById(a)) - areaOf(catalogById(b)))];
    const recipes = new Set();
    const sizes = new Set([1, 2, minimum - accepted.length, omitted.length - 1, Math.ceil(omitted.length/2), omitted.length]);
    for (const order of orders) for (const size of sizes) {
      if (size < 1 || size > omitted.length) continue;
      const recovered = [...accepted, ...order.slice(0, size)], key = mixKey(recovered);
      if (!recipes.has(key)) { recipes.add(key); explore(recovered); }
    }
  }
  pool.sort((a,b) => b.ids.length-a.ids.length || b.groups-a.groups || b.changes-a.changes || a.key.localeCompare(b.key));
  // Limit expensive spatial trials. Sample a compact candidate too: the two
  // largest simultaneous substitutions may be impossible on a trimmed site.
  const shortlisted = pool.slice(0, 3);
  if (pool.length > 3) {
    const compact = pool.slice(3).sort((a,b) => a.area-b.area || a.cost-b.cost)[0];
    shortlisted.push(compact);
    // If none of the high-diversity trials physically fit, also try nearby
    // mixes with fewer replacements before falling back to moving the last one.
    const secondary = pool.filter(record => !shortlisted.includes(record)).sort((a,b) =>
      b.ids.length-a.ids.length || a.changes-b.changes || a.area-b.area).slice(0, 3);
    shortlisted.push(...secondary.map(record => ({...record, secondary:true})));
  }
  return {shortlisted, fallback};
}
