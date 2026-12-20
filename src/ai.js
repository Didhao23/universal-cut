import { placementCatalog as CATALOG, MAX_ITEMS, catalogById, estimate, findPlacement } from '../public/model.js';
import { canRecommendModel, seatsForActivityZones, suggestedLayoutSize } from '../public/layout-search.js';
import { cleanPlan } from './orders.js';
import { cleanText, fail, isRecord, json, parseBody } from './security.js';

const obj = properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const integer = {type:'integer'};
const shapeSchema = obj({width:integer,depth:integer,rectangles:{type:'array',items:obj({action:{type:'string',enum:['remove','restore']},x:integer,y:integer,width:integer,depth:integer})}});
const positions=['center','corner','edge','auto'];
const seatingPositions=['nearQuiet','nearSport','both','auto'];
const position={type:'string',enum:positions};
const activeIds=new Set(CATALOG.map(p=>p.id));
const zoningSchema=obj({quiet:position,sport:position,active:position,seating:{type:'string',enum:seatingPositions}});
function layoutSchema(catalogue) {
  const productList={type:'array',items:{$ref:'#/$defs/productId'}};
  const schema=obj({productIds:productList,budget:{type:['integer','null']},zoning:zoningSchema,seatingEvidence:{type:['string','null']},
    programme:obj({scope:{type:'string',enum:['design','list']},repeatableIds:productList,excludedIds:productList})});
  return {...schema,$defs:{productId:{type:'string',enum:catalogue.map(p=>p.id)}}};
}
const layoutInstructions=[
  'Interpret the Russian or Kazakh customer brief, including colloquial phrasing. Select catalogue items to ADD and encode the requested spatial relationships in zoning. Match a requested article by its exact sku, including numeric and letter suffixes. An explicit article is binding. Model names in the two languages refer to the same product. A child-oriented product with age.min=null can be proposed for a general playground, but its age suitability is unverified. A deterministic solver checks the footprint, clearances, available area and total budget.',
  'A general design, a description of activity zones, or an empty brief is programme.scope=design. Use current.capacity as a spatial upper guide. Use the full catalogue and its activityGroup field to offer different experiences: sensory play, sliding, climbing, games with balls, balancing and strength activities among others. A larger site should gain distinct suitable activities first. Leave open circulation or free play space once suitable choices are exhausted. Unspecified family sites normally need one or two sandboxes and one or two swings in total, including different models; avoid rows of identical training stations. A spacious site with no budget limit does not require buying duplicates. Respect the lower count for open space. Supply repeatableIds that match the requested ages and activities and excludedIds for prohibited models. An exact shopping list is scope=list and must not be padded. Keep numbered requests fixed even within a broad programme. Budget is a ceiling, not a spending target; never invent one.',
  'Use protected zoneW × zoneD for real footprints and preserve paths. Age-appropriate slides and play structures offer variety; locate school-age play outside a quiet toddler core, and reserve that core for toddler-compatible calm play including sand and sensory panels. An older sibling is not by itself a request for a 14+ adult fitness machine. Models without a published age range cannot satisfy a stated child age requirement.',
  'Return one product ID per new physical unit in preference order. Preserve explicit numeric or written counts and repeats; do not deduplicate. For example, “две песочницы” or “екі құмсалғыш” means two sandbox IDs. The plan supports at most '+MAX_ITEMS+' total units. Existing items are fixed in place and their cost already counts toward the total budget. For a requested final total or a named pair, recommend only what is missing in a compatible combination. An explicit request for more means additional units. Do not silently replace a specifically requested product with another kind.',
  'Cover each requested activity. An affirmative unnumbered plural “песочницы” or “құмсалғыштар” means plan TWO sandbox units by default. Respect exact counts, exclusions, already-installed units, available area and budget. The singular “песочница” or “құмсалғыш” can mean one. “Качели” or “әткеншек” may denote one swing. For older children training separately from toddlers (“ребята постарше”, “ересектеу балалар”), choose at least one school-age training model such as bars or workout if ages are unspecified. Both cover ages 5–12; climber covers only ages 3–7. Follow exact ages and equipment requests. Do not give a teenage rating to equipment ending at age 12.',
  'For “совсем маленькие”, “малыши”, “бүлдіршіндер”, “ең кішкентайлар” or ages 1–3 asking for a swing, prefer toddlerSwing (cradle, ages 1–3). The ordinary swing M1 starts at 3. Sandboxes start at 2 and can share the family area; these two items overlap for ages 2–3. Preserve requested mixed-age activities without claiming every item covers the entire age range.',
  'quiet is the calm family area (sandboxes); sport is the older children’s training area; active is the moving play area for swings. “В середине”, “по середине”, “по центру”, “ортасында” → center; “в угол”, “бұрышқа” → corner; “по краю”, “шетіне” → edge. Scope each location to the activity described. For a central calm zone with a sandbox and swing together, choose quiet=center and active=center: the solver offsets the moving swing to the periphery of that calm zone. Place a separately requested older sports cluster in the requested corner. Use auto for unspecified positions.',
  'For “скамейки”, “лавочки”, “орындықтар”, or a place for parents to sit, use parkBench (rest). The sports model bench is an abdominal exercise bench, only for an explicit training request. For unspecified plural rest seating, prefer at least two parkBench units if space and budget allow. On a mixed children’s and sports site, general seating defaults to both. Only choose nearQuiet or nearSport if the customer explicitly attaches benches to that beneficiary or location, e.g. “лавки для родителей” or “керменің жанына орындықтар”. Mentioning one group immediately before requesting general benches does not assign the benches to that group. For a one-sided assignment supply the shortest verbatim excerpt of the customer brief that states both the bench and its intended beneficiary/location in seatingEvidence. Otherwise seatingEvidence=null.',
  'For an open-ended family playground or mixed play/sport brief without an exclusive shopping list, allow for one ordinary park bench per active zone (play or sport), within the requested category. Count seats already installed and prioritise the requested activities when budget or space is tight. Respect requests excluding seats, and do not append seats to an exact list of equipment.',
  'Return the requested total equipment budget in whole Kazakhstan tenge if stated, otherwise null; an explicit form budget is binding. Do not substitute an invented public price for a private manufacturing cost.'
].join(' ');

function validatedZoning(value) {
  if(!isRecord(value) || Object.keys(value).length!==4 ||
      !['quiet','sport','active'].every(key=>positions.includes(value[key])) ||
      !seatingPositions.includes(value.seating)) fail(422,'ai_invalid_result');
  return {quiet:value.quiet,sport:value.sport,active:value.active,seating:value.seating};
}

const letters='[\\p{L}-]*';
const seat='(?:скаме[йе]|скамь|лавоч|лавк|лавок|орынды[қғ]|отырғыш)'+letters;
// Only placement verbs, modifiers and short particles can connect a bench to its
// destination. A mention of another activity in the same sentence is not evidence.
const bridge='(?:\\s+(?:только|именно|лишь|лучше|бы|надо|нужно|хочу|можно|также|будут|были|стоят|стоять|'+
  '(?:размест|постав|располож|расстав|установ|остав|размещ|тұр|қой|орналастыр)'+letters+'|тек|ғана|да|де)){0,4}\\s+';
const relation='(?:рядом\\s+с|ближе\\s+к|около|возле|вблизи|вдоль|напротив|вокруг|для|при|у|в|на|к)';
const kkRelation='(?:қас|жан|маң|қатар|арналған|аймағ|алаңын|бөлігін|шет|бұрыш)'+letters;
function seatingRule(side,ru,kk,kkRecipient) {
  const ruTarget='(?:'+ru+')'+letters;
  const kkTarget='(?:'+kk+')'+letters;
  const ruDestination=relation+'\\s+(?:(?:сам|наш|маленьк|детск|спортивн)'+letters+'\\s+){0,2}'+ruTarget;
  const kkDestination='(?:'+kkTarget+'(?:\\s+(?:ойын|спорт|тыныш))?\\s+'+kkRelation+'|(?:'+kkRecipient+'))';
  const destination='(?:'+ruDestination+'|'+kkDestination+')';
  const pattern=new RegExp('(?<![\\p{L}\\p{N}])(?:'+seat+bridge+destination+'|'+destination+bridge+seat+')(?![\\p{L}\\p{N}])','u');
  return {side,pattern,destination,ruTarget,where:new RegExp(destination,'u')};
}
const seatingRules=[
  seatingRule('nearQuiet','песочниц|малыш|родител|семейн|детск|тих|спокойн',
    'құмсалғыш|бүлдіршін|кішкентай|балдырған|ата[- ]ана|тыныш|балалар','ата[- ]ана[\\p{L}-]*(?:ға|ге)|бүлдіршіндерге'),
  seatingRule('nearSport','турник|брусь|рукоход|спорт|тренаж|тренир|зрител|воркаут',
    'керме|турник|қоссырық|спорт|жаттығу|жаттығатын|көрермен', 'спортшыларға|көрермендерге')
];
const twoDestinations=seatingRules.map((first,index)=>{
  const other=seatingRules[1-index];
  return first.destination+'\\s+(?:и|также|және|мен)\\s+(?:'+other.destination+'|'+other.ruTarget+')';
}).join('|');
const sharedSeats=new RegExp('(?:'+seat+bridge+'(?:'+twoDestinations+')|(?:'+twoDestinations+')'+bridge+seat+')','u');
function fold(text) {
  return text.normalize('NFKC').toLowerCase().replaceAll('ё','е').replace(/[—–]/gu,' ')
    .replace(/[.,;:!?]\s*(?=(?:только|тек)\s)/gu,' ').replace(/\s+/gu,' ').trim();
}
function mixedSeating(description, evidence, proposed) {
  if(evidence!=null && (typeof evidence!=='string' || evidence.length>600))fail(422,'ai_invalid_result');
  const text=fold(description);
  const quote=evidence && description.includes(evidence) ? fold(evidence) : '';
  if(sharedSeats.test(text))return 'both';
  const destinations=seatingRules.filter(({side,pattern,where})=>{
    const match=pattern.exec(text);
    if(!match)return false;
    const before=text.slice(0,match.index);
    if(/(?:^|\s)(?:не|без)\s+(?:[\p{L}-]+\s+){0,2}$/u.test(before))return false;
    if(side!==proposed || !evidence)return true;
    // A quote such as “только у спорта” may omit the noun if the original
    // sentence directly attaches those words to a bench.
    return Boolean(quote && (pattern.test(quote) || (match[0].includes(quote) && where.test(quote))));
  });
  return destinations.length===1 ? destinations[0].side : 'both';
}

function schoolAgeSports(description,existing,proposed) {
  const ids=existing.concat(proposed);
  const hasSchoolAgeEquipment=ids.some(id=>{
    const {category,age}=catalogById(id);
    return category==='sport' && age.min!==null && (age.max===null || age.max>7);
  });
  const at=proposed.indexOf('climber');
  if(at<0 || hasSchoolAgeEquipment)return proposed;
  const text=fold(description);
  // Keep an explicit model request and its count. For a generic older group,
  // parallel bars cover ages 5–12 and have the same listed price as the climber.
  if(!/(?:спорт|тренир|тренаж|воркаут|жаттығ|жаттыға|шынық)/u.test(text) ||
      !/(?:по\s*старше|старши[ехм]|старшег|ересектеу|үлкенірек|ересек\s+бал|үлкен\s+бал)/u.test(text) ||
      /(?:рукоход|аспалы\s+саты|брусь|қоссырық)/u.test(text) ||
      catalogById('bars').price>catalogById('climber').price)return proposed;
  const result=[...proposed];
  result[at]='bars';
  return result;
}

const quantityNouns=[
  {id:'parkBench',words:/^(?:скамейк[аиеу]?|скамеек|скамь[яиею]|скамей|лавк[аиеу]|лавок|лавочк[аиеу]|лавочек|орынды[қғ][\p{L}]*|отырғыш[\p{L}]*)$/u,
    plural:/^(?:скамейки|скамьи|лавки|лавочки|орындықтар(?:ды)?|отырғыштар(?:ды)?)$/u,
    singular:/^(?:скамейк[ау]|скамь[яю]|лавк[ау]|лавочк[ау]|орындық(?:ты)?|отырғыш(?:ты)?)$/u},
  {id:'sandbox',words:/^(?:песочниц[аыеу]?|құмсалғыш[\p{L}]*)$/u,
    plural:/^(?:песочницы|құмсалғыштар(?:ды)?)$/u,singular:/^(?:песочниц[ау]|құмсалғыш(?:ты)?)$/u}
];
const writtenNumbers=new Map();
for(const [value,forms] of [
  [0,'ноль нөл'],[1,'один одна одну одной бір біреу'],[2,'два две двух екі'],[3,'три трех үш'],[4,'четыре четырех төрт'],
  [5,'пять бес'],[6,'шесть алты'],[7,'семь жеті'],[8,'восемь сегіз'],[9,'девять тоғыз'],[10,'десять он'],
  [11,'одиннадцать'],[12,'двенадцать'],[13,'тринадцать'],[14,'четырнадцать'],[15,'пятнадцать'],
  [16,'шестнадцать'],[17,'семнадцать'],[18,'восемнадцать'],[19,'девятнадцать'],[20,'двадцать жиырма'],
  [30,'тридцать отыз'],[40,'сорок қырық']
])for(const word of forms.split(' '))writtenNumbers.set(word,value);

function quantityBefore(left) {
  const words=left.replace(/(?:\s+(?:(?:парков|детск|разн|одинаков|игров|спортивн|двойн|винтов|обычн)[\p{L}]*|демалыс|саябақ|түрлі|әртүрлі|ойын|қос|бұрандалы|общую))+$/u,'').split(/\s+/u);
  const last=words.at(-1),previous=words.at(-2);
  if(!last || previous==='по')return null;
  if(/^\d+$/u.test(last))return Math.min(MAX_ITEMS,Number(last));
  const count=writtenNumbers.get(last),tens=writtenNumbers.get(previous);
  if(count===undefined)return null;
  return count>0 && count<10 && tens>=10 && tens%10===0 ? Math.min(MAX_ITEMS,tens+count) : count;
}

function requestedQuantity(text,rule) {
  let count=0,additional=false;
  for(const clause of text.split(/[.,;:!?]|\s+(?:а|но|бірақ|ал)\s+/u)) {
    for(const match of clause.matchAll(/[\p{L}\p{N}-]+/gu)) {
      if(!rule.words.test(match[0]))continue;
      const left=clause.slice(0,match.index).trim(),right=clause.slice(match.index+match[0].length).trim();
      if(rule.id==='parkBench' && /^(?:для\s+пресса|пресске)/u.test(right))continue;
      const location=/^(?:у|около|рядом|возле|в|на|к|для)\s/u.test(right);
      const negBefore=/(?:^|\s)(?:без|никаких|не\s+(?:хочу|нужны?|(?:став|устан|добав|размещ|расстав)[\p{L}]*))(?:\s+[\p{L}-]+\s+и)?(?:\s+(?:нов|парков|детск|игров|двойн|винтов)[\p{L}]*)?$/u;
      const negAfter=/^(?:(?:и|және|мен|пен)\s+(?:ойын\s+)?[\p{L}-]+\s+)?(?:(?:мне\s+)?не\s+нуж|(?:керек|қажет)\s+емес|болмасын|қоспа|қойма)/u;
      if(negBefore.test(left) || negAfter.test(right) || /(?:сыз|сіз)$/u.test(match[0])) {
        if(location)continue;
        return {count:0,exact:true};
      }
      // A Russian plural nominative can look identical to a singular genitive.
      // “У скамейки” and “возле песочницы” describe a location, not a unit.
      const relationContext=left.split(/\s+/u).filter(w=>!writtenNumbers.has(w) && !/^\d+$/u.test(w)).join(' ');
      if(/(?:^|\s)(?:возле|у|около|напротив|от|вокруг|вдоль|из|для|до|вместо|размер|цвет)(?:\s+(?:этой|старой|новой|нашей|детской|парковой)){0,2}$/u.test(relationContext) ||
          /(?:тың|тің|дың|дің|ның|нің)$/u.test(match[0]) || /^(?:қасын|жанын|маңын)[\p{L}]*/u.test(right))continue;
      const add=/(?:^|\s)(?:еще|дополни[\p{L}]*|добав[\p{L}]*|тағы|қосымша)(?:\s+[\p{L}\d-]+){0,4}$/u.test(left) ||
        /^(?:(?:да|де)\s+)?(?:қосыңыз|қосып|қос)(?:\s|$)/u.test(right);
      const exact=quantityBefore(left);
      if(exact!==null)return {count:exact,additional:add,exact:true};
      if(rule.plural.test(match[0]) || /(?:^|\s)(?:несколько|пару|бірнеше)$/u.test(left))count=2;
      else if(rule.singular.test(match[0]))count=Math.max(1,count);
      additional||=add;
    }
  }
  return count?{count,additional}:null;
}

function envelopeArea(id) {
  const {w,d,clear:[l,t,r,b]}=catalogById(id);
  return (w+l+r)*(d+t+b);
}
function rectangularCapacity(plan,id) {
  const {w,d,clear:[l,t,r,b]}=catalogById(id);
  const slots=(side,size,start,end)=>Math.max(0,1+Math.floor((side-Math.ceil(start)-size-end)/Math.ceil(size+start+end)));
  return Math.max(slots(plan.w,w,l,r)*slots(plan.d,d,t,b),slots(plan.d,w,l,r)*slots(plan.w,d,t,b));
}
function applyRequestedQuantities(description,plan,productIds,budget) {
  const text=fold(description),extra=[];
  let ids=productIds;
  for(const rule of quantityNouns) {
    const intent=requestedQuantity(text,rule);
    if(!intent)continue;
    const existing=plan.items.filter(i=>i.productId===rule.id).length;
    const wanted=Math.max(0,intent.count-(intent.additional?0:existing));
    const selected=ids.filter(id=>id===rule.id).length;
    if(intent.exact && selected>wanted) {
      let kept=0;
      ids=ids.filter(id=>id!==rule.id || ++kept<=wanted);
    }
    for(let i=selected;i<wanted;i++)extra.push({id:rule.id,ordinal:existing+i+1});
  }
  if(!extra.length)return ids;
  const all=plan.items.map(item=>item.productId).concat(ids);
  let space=plan.w*plan.d-plan.holes.length-all.reduce((area,id)=>area+envelopeArea(id),0);
  let money=(budget??Infinity)-all.reduce((sum,id)=>sum+catalogById(id).price,0);
  // If resources are scarce, supply a missing type before adding a second copy.
  for(const {id,ordinal} of extra.sort((a,b)=>a.ordinal-b.ordinal)) {
    const area=envelopeArea(id),cost=catalogById(id).price;
    if(plan.items.length+ids.length>=MAX_ITEMS || cost>money || area>space || ordinal>rectangularCapacity(plan,id))continue;
    ids=ids.concat(id);
    space-=area;
    money-=cost;
  }
  return ids;
}

// Repeats fit a programme for an entire site; a catalogue shopping list stays
// finite. Published age ranges, exclusions, exact counts and cash limits still
// apply if the upstream model ignores a part of the brief.
const aliases={
  slide:'горк|горок|гороч|сырғанақ|сырғанағ',swing:'качел|әткенш',toddlerSwing:'качел|әткенш|люльк|бесік-әткенш',
  balance:'балансир|качалк|теңселме',play:'комплекс|карапуз|кешен',climber:'рукоход|аспалы',
  bars:'брусь|брусе|қоссырық',workout:'турник|керме',bench:'пресс',
  basketball:'баскетбол','pdf-sport-st-010-01':'эллипти|эллипс','pdf-sport-st-011-01':'жим',wallBars:'шведск',balanceBeam:'бревн|бөрене',
  farmPanel:'ферм|сенсор|тақта',playTrain:'паровоз|поезд|пойыз',playCastle:'замок|қамал'
};
const never=/(?!)/u;
const programmeRules=Object.entries(aliases).map(([id,root])=>({id,words:new RegExp('^(?:'+root+')[\\p{L}-]*$','u'),plural:never,singular:never})).concat(quantityNouns);
const modelTerms={
  slideDouble:/двойн[\p{L}]*|малыш\s+эко|(?<!\p{L})қос(?=\s+(?:(?:немесе|яки)\s+бұрандалы\s+)?сырғана)/u,
  slideSpiral:/винтов[\p{L}]*|спиральн[\p{L}]*|бұрандалы|[«“„"]город[»”"]/u,
  slide:/(?:обычн|стандартн)[\p{L}]*\s+(?:горк|горок)|(?:обычная|кәдімгі)(?:\s*[,;]|$)|[«„“"]малыш[»”“"]/u,
  playTrain:/паровоз|пойыз/u,playCastle:/замок|замк|қамал/u,play:/карапуз/u
};
// Use complete identifiers. In particular, BS-1, BS-10 and BS-101 must
// never collide, and the letter after “15/” identifies a different play set.
const articlePattern=/(?<![\p{L}\p{N}])(?:(?:воркаут\s+)?bs[\s-]*(\d+)|(?:ст|ct)[\s-]*(\d{3})\s*[-/]\s*(\d{2})|(?:(?:модель|модели|модел[ью]|үлгі(?:сі)?|игровой\s+комплекс)\s*(?:no\.?|номер|нөмірі?)?\s*|no\.?\s*)(\d{1,2})(?:\s*\/\s*([нh]))?)(?![\p{L}\p{N}/]|\s*\/)/gu;
function articleReferences(text) {
  return [...text.matchAll(articlePattern)].map(m=>{
    const id=m[1]?'pdf-sport-bs-'+m[1]:m[2]?'pdf-sport-st-'+m[2]+'-'+m[3]:'uctPlay'+m[4].padStart(2,'0')+(m[5]?'H':'');
    return {id,index:m.index};
  });
}
function articleOnly(text,refs) {
  if(!refs.length)return false;
  const rest=text.replace(articlePattern,' ').replace(/(?:игров[\p{L}]*\s+комплекс[\p{L}]*|ойын\s+кешен[\p{L}]*|тренаж[её]р[\p{L}]*|воркаут|модел[\p{L}]*|артикул[\p{L}]*)/gu,' ');
  const tokens=rest.match(/[\p{L}-]+/gu)??[];
  return !/(?:площадк|алаң|зон|аймақ|спортоборудован|комплекс|кешен|басқа\s+түр|другие\s+вид)/u.test(rest) &&
    !tokens.some(w=>programmeRules.some(r=>r.words.test(w))) && !/(?:велосип|футбол|фитнес|кардио|теннис|таған|велотрен|ойыншық)/u.test(rest);
}
function labelIndex(text,label) {
  let at=text.indexOf(label);
  while(at>=0){
    if(!/[\p{L}\p{N}]/u.test(text[at-1]??'')&&!/[\p{L}\p{N}/]/u.test(text[at+label.length]??''))return at;
    at=text.indexOf(label,at+1);
  }
  return -1;
}
function catalogueMentions(text,articles=articleReferences(text)) {
  const articleAt=new Map(articles.map(ref=>[ref.id,ref.index]));
  const groups=new Map(),denied=new Set(),choices=new Set(),pinned=new Set(),references=new Map();
  for(const p of CATALOG) {
    let match=modelTerms[p.id]?.exec(text);
    if(match && p.id==='slideDouble' && /^двойн[\p{L}]*$/u.test(match[0])) {
      const before=text.slice(Math.max(0,match.index-90),match.index),after=text.slice(match.index+match[0].length);
      if(!/^\s+(?:горк|горок|сырғана)/u.test(after) &&
          (!/(?:горк|сырғана)[^.;!?]{0,55}$/u.test(before) || /^\s+(?:качел|турник|әткенш|керме)/u.test(after)))match=null;
    }
    const numericArticle=p.collection==='workout'||p.id.startsWith('uctPlay');
    const generic=programmeRules.find(rule=>rule.id===p.id);
    const names=[p.name.ru,p.name.kk].map(fold).filter(label=>!generic?.words.test(label));
    const markers=numericArticle?[]:[fold(p.sku),...names];
    const index=markers.map(label=>labelIndex(text,label)).concat(articleAt.get(p.id)??-1,match?.index??-1).filter(i=>i>=0).sort((a,b)=>a-b)[0];
    if(index===undefined)continue;
    const clause=/[.,;:!?]|\s+(?:но|бірақ|ал)\s+/u;
    const left=text.slice(0,index).split(clause).at(-1),right=text.slice(index).split(clause)[0];
    if(/(?:^|\s)(?:у|возле|около|напротив|вокруг|вдоль|рядом\s+с)\s*$/u.test(left))continue;
    if(/(?:^|\s)(?:без|кроме|вместо|исключая|не\s+(?:хочу|нужн[\p{L}]*|став[\p{L}]*|добав[\p{L}]*))(?:\s+[\p{L}-]+){0,3}\s*$/u.test(left) ||
        /^(?:[^\s.,;:!?]{1,60}\s+){1,5}(?:не\s+нуж|(?:керек|қажет)\s+емес|болмасын)/u.test(right)) {
      denied.add(p.id);continue;
    }
    if(!groups.has(p.activityGroup))groups.set(p.activityGroup,new Set());
    groups.get(p.activityGroup).add(p.id);references.set(p.id,index);
  }
  for(const [group,ids] of groups) {
    const locations=[...ids].map(id=>references.get(id)).sort((a,b)=>a-b);
    // A choice links models of this group, not names in unrelated clauses.
    const alternative=locations.slice(1).some((at,i)=>/(?:^|\s)(?:или|либо|немесе|яки)(?:\s|$)/u
      .test(text.slice(locations[i],at)) && !/[.!?;]/u.test(text.slice(locations[i],at)));
    if(alternative)choices.add(group);
    else for(const id of ids)pinned.add(id);
  }
  return {groups,choices,pinned,denied};
}

function specifiedCollection(text) {
  const workout=/(?:воркаут|workout)/u.test(text),fitness=/(?:тренажер|фитнес|жаттықтырғыш)/u.test(text);
  if(workout===fitness)return null;
  if(/(?:только|исключительно|тек)\s+(?:воркаут|workout|фитнес|(?:уличн[\p{L}]*\s+)?тренажер|жаттықтырғыш)/u.test(text))
    return workout?'workout':'fitness';
  // Mixed briefs can mention several disciplines. Apply a collection constraint
  // only to a standalone workout/fitness request.
  if(/детск|игров|ойын|семей|отбас|скамей|орындық|качел|горк|песоч|спортоборудован|және|(?:^|\s)и\s/u.test(text))return null;
  return workout?'workout':'fitness';
}
function promptCatalogue(text,options,plan,articles,mentions) {
  const exactOnly=articleOnly(text,articles);
  const requested=new Set([...mentions.groups.values()].flatMap(set=>[...set]));
  for(const ref of articles)if(activeIds.has(ref.id))requested.add(ref.id);
  if(exactOnly && requested.size)return CATALOG.filter(p=>requested.has(p.id));
  const category=options.category;
  const collection=specifiedCollection(text);
  const playOnly=/(?:детск|игров|балалар|ойын)[\p{L} -]{0,15}(?:площадк|алаң)/u.test(text) && !/(?:спорт|тренир|жаттығ|воркаут)/u.test(text);
  const groupSizes=new Map(),offer=[];
  // Retain explicit models, then a small range of representatives across
  // activities and price points. Actual fitting still has the whole catalogue.
  const pool=CATALOG.filter(p=>!requested.has(p.id) && (category==='all'||p.category===category||p.category==='rest') &&
    (!playOnly||p.category!=='sport') && (!collection||p.collection===collection));
  for(const p of pool.sort((a,b)=>Number(b.collection==='reference')-Number(a.collection==='reference')||a.price-b.price)){
    const key=p.collection+'/'+p.activityGroup,n=groupSizes.get(key)??0;
    if(n>=3 || rectangularCapacity(plan,p.id)===0)continue;
    groupSizes.set(key,n+1);offer.push(p);
  }
  const models=CATALOG.filter(p=>requested.has(p.id)).concat(offer);
  // The JSON schema must retain a nonempty enum even on a 3×3 site.
  return models.length?models:CATALOG.filter(p=>category==='all'||p.category===category).slice(0,1);
}

function pairedProgrammes(text) {
  const start=/(?:в\s+(?:одном|первом)\s+варианте|(?:бір|бірінші)\s+нұсқада)/u.exec(text);
  if(!start)return [];
  const remainder=text.slice(start.index+start[0].length);
  const sections=remainder.split(/(?<!\p{L})(?:в\s+другом|во\s+втором|в\s+третьем)(?:\s+варианте)?(?!\p{L}|\s+(?:углу|месте|районе|конце|секторе))|(?:екінші|үшінші|басқа)\s+нұсқада|екіншісінде/gu);
  if(sections.length<2||sections.length>5)return [];
  const parts=sections.map(section=>catalogueMentions(section).groups);
  // Only link groups explicitly represented in each variant. A park bench
  // requested after both examples is outside their two-way choice.
  const groups=[...parts[0].keys()].filter(group=>parts.every(part=>part.get(group)?.size===1)&&
    new Set(parts.map(part=>[...part.get(group)][0])).size>1);
  if(groups.length<2)return [];
  const kits=parts.map(part=>groups.map(group=>[...part.get(group)][0]));
  return new Set(kits.map(kit=>kit.join('/'))).size===kits.length?kits:[];
}
const unrestrictedBudget=/(?:без\s+(?:ограничени[\p{L}]*\s+(?:по\s+|в\s+)?бюджет|лимита|бюджетн[\p{L}]*\s+огранич)|нет[\p{L}]*\s+ограничени[\p{L}]*\s+(?:в|по)\s+бюджет|бюджет[\p{L}]*\s+(?:не\s+огранич|без\s+огранич|шектеу[\p{L}]*\s+жоқ|шектеусіз))/u;
const moneyCue=/(?:бюджет|тыс(?:яч)?|млн|миллион|тысяч|мың|₸|теңге|тенге|тг(?!\p{L})|kzt)/u;
function textBudget(text) {
  const amount='(\\d+(?:[\\s\\u00a0]+\\d{3})*(?:[.,]\\d+)?|один|одна|два|две|три|четыре|пять|бір|екі|үш|төрт|бес)';
  const factor='(млрд|миллиард[\\p{L}]*|млн|миллион[\\p{L}]*|тыс[\\p{L}]*|мың)?';
  const labelled=new RegExp('(?:бюджет[\\p{L}]*|лимит[\\p{L}]*|не дороже)\\s*[:=]?\\s*(?:(?:до|в|не более|шамамен)\\s+)?'+amount+'\\s*'+factor,'u');
  const currency=new RegExp(amount+'\\s*'+factor+'\\.?\\s*(?:₸|теңге|тенге|тг|kzt)(?!\\p{L})','u');
  const match=labelled.exec(text) || currency.exec(text);
  if(!match)return null;
  const n=writtenNumbers.get(match[1])??Number(match[1].replace(/\s/gu,'').replace(',','.'));
  const scale=/млрд|миллиард/u.test(match[2])?1e9:/млн|миллион/u.test(match[2])?1e6:/тыс|мың/u.test(match[2])?1e3:1;
  return Math.min(1e10,Math.floor(n*scale));
}
const broadBrief=/(?:зон|аймақ|алаң|площадк|аула|игровое\s+и\s+спортивное|спорт[\p{L}]*\s+оборудован|оборудован[\p{L}]*\s+для|жабдық|семейн|отбас|спорт(?:тық|зал)|балаларға|для\s+(?:детей|всех)|на\s+свое\s+усмотрение|өз\s+қалауы|заполн|толтыр|подбер|подбор|ірікте|вариант|без\s+ограничен)/u;
const sparseBrief=/(?:больше\s+(?:свободн|пространств)|много\s+свободн|остав[\p{L}]*\s+(?:побольше\s+|много\s+)?(?:места|пространств|свободн)|минимум\s+(?:объект|оборудован)|поменьше\s+оборудован|бос\s+(?:кеңістік|орын|алаң)[\p{L}]*\s+(?:көп|қал)|көбірек\s+бос)/u;
const toddlerBrief=/(?:совсем\s+маленьк|малыш|ясл|бүлдіршін|ең\s+кішкентай|бөбек|1\s*[-–—]\s*3\s*(?:лет|года|жас))/u;
function layoutPreferences(data,text) {
  const priority=data.priority??'balanced',category=data.category??'all',entrance=data.entrance??'top';
  if(!['balanced','variety','open'].includes(priority)||!['all','play','sport'].includes(category)||
    !['top','right','bottom','left'].includes(entrance))fail(422,'invalid_layout_options');
  return {priority:sparseBrief.test(text)?'open':priority,category,entrance};
}
function fitProgramme(description,plan,ids,budget,options,capacity,programme) {
  const text=fold(description),existing=plan.items.map(e=>e.productId),tokens=text.match(/[\p{L}\p{N}-]+/gu)??[];
  const named=new Set(programmeRules.filter(rule=>tokens.some(w=>rule.words.test(w))).map(r=>r.id));
  const articles=articleReferences(text),onlyArticles=articleOnly(text,articles);
  const mentions=catalogueMentions(text,articles),variants=mentions.groups,collection=specifiedCollection(text);
  const linked=pairedProgrammes(text),linkedGroups=new Set((linked[0]??[]).map(id=>catalogById(id).activityGroup));
  for(const kit of linked)for(const id of kit){
    mentions.pinned.delete(id);const group=catalogById(id).activityGroup;
    mentions.choices.add(group);
    if(!variants.has(group))variants.set(group,new Set());
    variants.get(group).add(id);
  }
  for(const ids of variants.values())for(const id of ids)named.add(id);
  const confirmed=new Set([...variants.values()].flatMap(ids=>[...ids]));
  const denied=new Set([...(programme?.excludedIds??[]).filter(id=>!confirmed.has(id)),...mentions.denied]),locked=new Map(),minimum=new Map(),groupRequests=new Map();
  // “Малыш Эко” is a catalogue model name; it does not set the users' ages.
  const ageDescription=description.toLowerCase().replace(/малыш\s+эко|[«„“"]малыш[»”“"]|горк[\p{L}]*\s+малыш(?!\p{L})/gu,'');
  const younger=toddlerBrief.test(ageDescription),twoGroups=younger && /(?:старш|подрост|взросл|ересек|үлкенірек|жасөспірім)/u.test(text);
  const age=/(\d{1,2})\s*(?:[-–—]|до|ден|тен)\s*(\d{1,2})\s*(?:лет|год|жас)|(\d{1,2})\s*(?:лет|год|жас)/u.exec(description.toLowerCase());
  const under=age?.[3] && /(?:^|\s)до\s+\d+\s*(?:лет|год)/u.test(text) && !text.includes('включительно');
  const ageMin=age?(under?0:Number(age[1]??age[3])):null,ageMax=age?Number(age[2]??age[3])-(under?1:0):null;
  for(const rule of programmeRules) {
    const request=catalogById(rule.id)&&named.has(rule.id)?requestedQuantity(text,rule):null;
    if(request?.count>0 && ['swing','toddlerSwing'].includes(rule.id) &&
      rule.id!==(younger||/люльк|бесік/u.test(text)?'toddlerSwing':'swing'))continue;
    if(request) {
      const group=catalogById(rule.id).activityGroup;
      if(request.exact && ['slide','play'].includes(rule.id)){
        if(request.count===0 && [...mentions.denied].some(id=>catalogById(id).activityGroup===group))continue;
        const installed=existing.filter(id=>catalogById(id).activityGroup===group).length;
        groupRequests.set(group,{count:Math.max(0,request.count-(request.additional?0:installed)),additional:request.additional,
          different:/(?:разн|түрлі|әртүрлі)/u.test(text),defaultId:rule.id});
        continue;
      }
      const count=Math.max(0,request.count-(request.additional?0:existing.filter(id=>id===rule.id).length));
      minimum.set(rule.id,count);
      if(request.exact || request.additional || request.count===1 && count===0 && (programme?.scope==='list'||!broadBrief.test(text)))locked.set(rule.id,count);
    }
    if(request?.count===0)denied.add(rule.id);
  }
  const lockedGroups=new Set([...groupRequests.keys(),...[...locked.keys()].map(id=>catalogById(id).activityGroup)]);
  const exactList=named.size>0 && !broadBrief.test(text) && (programme?.scope==='list'||[...named].every(id=>lockedGroups.has(catalogById(id)?.activityGroup)&&!denied.has(id)));
  const exclusive=onlyArticles || exactList || [...text.matchAll(/(?:только|исключительно|строго|тек)\s+([\p{L}\d -]+)/gu)].some(match=>{
    const words=match[1].split(/\s+/u).filter(w=>!writtenNumbers.has(w) && !/^\d+$/u.test(w));
    return programmeRules.some(rule=>rule.words.test(words[0])) && !/^(?:жан|қас|маң)/u.test(words[1]);
  })||/(?:по\s+списку|ничего\s+(?:больше|другого)|больше\s+ничего|басқа\s+ештеңе|басқа\s+жабдық\s+қоспа)/u.test(text);
  const design=!text || !exclusive && (broadBrief.test(text)||unrestrictedBudget.test(text)) && (programme?.scope!=='list' || !named.size || /зон|аймақ/u.test(text));
  const forbiddenSport=/(?:без\s+(?:спорта|спортоборудования|спортивн)|спорт[\p{L}]*\s+(?:керек|қажет)\s+емес)/u.test(text);
  const forbiddenPlay=/(?:без\s+(?:игрового|игровых)|ойын\s+жабдық[\p{L}]*\s+(?:керек|қажет)\s+емес)/u.test(text);
  const sportSite=/(?:спортивн[\p{L}]*\s+площадк|площадк[\p{L}]*\s+для\s+спорт|спорт(?:тық)?\s+алаң|(?:^|[.!?;:,]\s*)(?:только|тек)\s+спорт)/u.test(text) &&
    !/(?:детск|игров|игр(?!\p{L})|песочниц|качел|малыш|семейн|ойын|құмсалғыш|әткенш|отбас)/u.test(text);
  const excludesFurniture=/(?:без\s+(?:(?:уличной|парковой)\s+)?мебели|без\s+мест\s+(?:для\s+)?(?:отдыха|сидения)|мебель\s+не\s+нужна|жиһазсыз|жиһаз[\p{L}]*\s+(?:керек|қажет)\s+емес)/u.test(text);
  const equipmentOnly=/(?:(?:только|исключительно)\s+(?:(?:игровое|спортивное)\s+)?(?:оборудование|тренажер[\p{L}]*)|тек\s+(?:спорт(?:тық)?\s+)?(?:тренажер[\p{L}]*|жабдық[\p{L}]*))/u.test(text);
  const wantsSeating=named.has('parkBench') || /посидеть|мест[оа]\s+(?:для\s+)?(?:отдыха|сидения)|отыратын\s+орын/u.test(text);
  if(excludesFurniture || !wantsSeating && (programme?.scope==='list' || equipmentOnly || options.category!=='all'))denied.add('parkBench');
  const playSite=/(?:игров[\p{L}]*\s+площадк|ойын\s+алаң|(?:^|[.!?;:,]\s*)(?:только\s+игров|тек\s+ойын))/u.test(text) && !/(?:спорт|тренир|жаттығ)/u.test(text);
  const childAges=younger || age!==null || /детск|детей|детям|ребенк|дошкольн|школьник|семейн|отбас|балалар|бүлдіршін|мектеп/u.test(text);
  const needsAge=younger || age!==null || /дошкольн|школьник|мектеп|подрост|жасөспірім|взросл|ересектер/u.test(text);
  const adultExercise=/(?:взросл|подрост|жасөспірім|ересектер)/u.test(text) || ageMax>=14;
  function eligible(id) {
    const p=catalogById(id);
    const selections=variants.get(p.activityGroup);
    const genericType=p.activityGroup==='slide'&&named.has('slide')||p.activityGroup==='playStructure'&&named.has('play');
    if(collection && p.collection!==collection && !confirmed.has(id))return false;
    if(!activeIds.has(id)||onlyArticles&&!confirmed.has(id)||denied.has(id)||exclusive&&!named.has(id)&&!genericType&&!groupRequests.has(p.activityGroup) ||
        selections && !selections.has(id))return false;
    if(options.category!=='all' && p.category!=='rest' && p.category!==options.category)return false;
    if((forbiddenSport||playSite)&&p.category==='sport'||(forbiddenPlay||sportSite)&&p.category==='play')return false;
    if(p.category==='rest')return true;
    if(p.age.min===null && (needsAge || childAges && p.category!=='play'))return false;
    if(childAges && !adultExercise && p.age.min>=14)return false;
    if(younger && (p.activityGroup==='swing'&&p.age.min>2 || !twoGroups && (p.category==='sport'||p.age.min>3)))return false;
    if(age && !twoGroups && (p.age.min>ageMax || p.age.max!==null&&p.age.max<ageMin))return false;
    return true;
  }
  // A concrete name/SKU survives an incomplete model selection. Alternatives
  // joined by “or” are one choice; including every option would inflate it.
  for(const id of mentions.pinned) {
    const p=catalogById(id);
    if(!denied.has(id) && !existing.includes(id) && !minimum.has(id) && !groupRequests.has(p.activityGroup) &&
        (articles.some(ref=>ref.id===id)||CATALOG.some(other=>other.id!==id&&other.activityGroup===p.activityGroup)))minimum.set(id,1);
  }
  // An article is a specific unit, including when a new design retains it
  // in the fixed base. Its SKU digits are never interpreted as a quantity.
  for(const ref of articles) {
    if(!mentions.pinned.has(ref.id)||!activeIds.has(ref.id))continue;
    const left=text.slice(0,ref.index).trim().replace(/(?:артикул[\p{L}]*|тренажер[\p{L}]*|воркаут|модел[\p{L}]*|единиц[\p{L}]*|дана|бірлік|штук[\p{L}]*)\s*$/u,'').trim();
    const units=quantityBefore(left)??1;
    const extra=/(?:еще|дополнительно|тағы|қосымша)(?:\s+[\p{L}\d-]+){0,3}$/u.test(left);
    const need=Math.max(0,units-(extra?0:existing.filter(id=>id===ref.id).length));
    minimum.set(ref.id,need);locked.set(ref.id,need);
  }
  for(const group of mentions.choices)if(!groupRequests.has(group)) {
    const ids=variants.get(group);
    const installed=existing.filter(id=>ids.has(id)).length;
    groupRequests.set(group,{count:Math.max(0,1-installed),different:false,defaultId:ids.values().next().value});
    lockedGroups.add(group);
  }
  const base=[],counts=new Map(),standing=new Map(),groupCounts=new Map();
  const served=new Set(existing.map(id=>catalogById(id).category));
  for(const id of existing){
    standing.set(id,(standing.get(id)??0)+1);
    const group=catalogById(id).activityGroup;groupCounts.set(group,(groupCounts.get(group)??0)+1);
  }
  const countOf=id=>(counts.get(id)??0)+(standing.get(id)??0);
  const siteArea=plan.w*plan.d-plan.holes.length;
  const totalMention=/([\p{L}\d -]+)\s+(?:элемент[\p{L}]*|маф(?:а|ов)?|объект[\p{L}]*|бірлік|нысан)(?!\p{L})/u.exec(text);
  const total=totalMention?quantityBefore(totalMention[1]):null;
  const limit=Math.max(0,Math.min(MAX_ITEMS-existing.length,total===null?MAX_ITEMS:total-existing.length));
  const fixedBill=[...minimum].reduce((sum,[id,count])=>sum+(linkedGroups.has(catalogById(id).activityGroup)?0:catalogById(id).price*count),estimate(plan));
  const kitBill=kit=>kit.reduce((sum,id)=>sum+catalogById(id).price,0);
  // Each linked option currently has one SKU per activity. Match the fixed
  // equipment against the complete option, then price, place and expose only
  // its missing slots. A train already installed rules out the castle option.
  const missingKits=[];
  for(const kit of linked) {
    const matchesStanding=kit.every(id=>{
      const group=catalogById(id).activityGroup;
      return eligible(id) && (groupRequests.get(group)?.additional ||
        existing.every(fixed=>catalogById(fixed).activityGroup!==group||fixed===id));
    });
    if(matchesStanding)missingKits.push(kit.filter(id=>!standing.has(id)||groupRequests.get(catalogById(id).activityGroup)?.additional));
  }
  const feasibleKits=missingKits.filter(kit=>kit.length<=limit && kit.every(id=>rectangularCapacity(plan,id)>0) &&
    kit.reduce((sum,id)=>sum+envelopeArea(id),0)<=capacity.availableArea && (budget===null||fixedBill+kitBill(kit)<=budget));
  // A linked set is atomic. Pick the first feasible named programme, then
  // reserve its slots so a poor upstream answer cannot mix two programmes.
  const selectedKit=feasibleKits[0]??[];
  if(linked.length) {
    for(const group of linkedGroups) {
      const n=selectedKit.filter(id=>catalogById(id).activityGroup===group).length;
      groupRequests.set(group,{count:n,different:groupRequests.get(group)?.different??false,defaultId:selectedKit.find(id=>catalogById(id).activityGroup===group)});
    }
    ids=selectedKit.concat(ids.filter(id=>!linkedGroups.has(catalogById(id).activityGroup)));
  }
  const newGroupCount=group=>base.filter(id=>catalogById(id).activityGroup===group).length;
  function allowedCopy(p) {
    const request=groupRequests.get(p.activityGroup);
    if(request)return newGroupCount(p.activityGroup)<request.count && (!request.different || !countOf(p.id));
    return locked.has(p.id)||!lockedGroups.has(p.activityGroup)&&canRecommendModel(p,countOf(p.id),groupCounts.get(p.activityGroup)??0,siteArea);
  }
  function add(id) {
    const {category,activityGroup:group}=catalogById(id);
    served.add(category);
    base.push(id);counts.set(id,(counts.get(id)??0)+1);groupCounts.set(group,(groupCounts.get(group)??0)+1);
  }
  function finish() {
    const substitutions={};
    for(const id of new Set(base)) {
      const p=catalogById(id),group=p.activityGroup;
      if(mentions.pinned.has(id)||locked.has(id) ||
          /одинаков|бірдей/u.test(text)&&groupRequests.has(group))continue;
      if(named.has(id)&&!['slide','playStructure'].includes(group)&&!mentions.choices.has(group))continue;
      const alternatives=CATALOG.filter(candidate=>{
        if(candidate.activityGroup!==group||candidate.category!==p.category||base.includes(candidate.id)||
            existing.includes(candidate.id)||locked.has(candidate.id)||mentions.pinned.has(candidate.id)||
            !eligible(candidate.id)||rectangularCapacity(plan,candidate.id)===0)return false;
        // Unknown-age products are alternatives only when the brief sets no age.
        if(p.age.min===null || candidate.age.min===null)return !needsAge && p.id!=='toddlerSwing' && candidate.id!=='toddlerSwing';
        const oldMax=p.age.max??Infinity,newMax=candidate.age.max??Infinity;
        // A cradle (1–3) and standard swing (3+) merely share an endpoint.
        // An explicitly requested age range keeps every age the original served.
        if(Math.max(p.age.min,candidate.age.min)>=Math.min(oldMax,newMax))return false;
        if(!age)return true;
        const lo=Math.max(ageMin,p.age.min),hi=Math.min(ageMax,oldMax);
        return lo>hi || candidate.age.min<=lo && newMax>=hi;
      }).map(candidate=>candidate.id);
      if(alternatives.length)substitutions[id]=alternatives;
    }
    if(budget!==null) {
      // An inexpensive second swap can offset a costlier first swap. Filter
      // only prices impossible even at the cheapest combination. The solver
      // validates the actual combined bill, including the installed equipment.
      const price=id=>catalogById(id).price,floors=new Map();
      for(const id of new Set(base))floors.set(id,Math.min(price(id),...(substitutions[id]??[]).map(price)));
      const floor=base.reduce((sum,id)=>sum+floors.get(id),estimate(plan));
      for(const [id,choices] of Object.entries(substitutions)) {
        const affordable=choices.filter(other=>floor-floors.get(id)+price(other)<=budget);
        if(affordable.length)substitutions[id]=affordable;else delete substitutions[id];
      }
    }
    if(selectedKit.length) {
      const other=base.filter(id=>!linkedGroups.has(catalogById(id).activityGroup));
      const otherFloor=other.reduce((sum,id)=>sum+Math.min(catalogById(id).price,
        ...(substitutions[id]??[]).map(otherId=>catalogById(otherId).price)),estimate(plan));
      const kits=feasibleKits.filter(kit=>kit.length+other.length+existing.length<=MAX_ITEMS &&
        (budget===null||kitBill(kit)+otherFloor<=budget) && kit.every(id=>{
          const before=selectedKit.find(source=>catalogById(source).activityGroup===catalogById(id).activityGroup);
          return before && base.includes(before) && (id===before || substitutions[before]?.includes(id));
        }));
      for(const id of selectedKit)if(substitutions[id]){
        const allowed=substitutions[id].filter(otherId=>kits.some(kit=>kit.includes(otherId)));
        if(allowed.length)substitutions[id]=allowed;else delete substitutions[id];
      }
      if(kits.length)return {productIds:base,variantPolicy:{substitutions,linkedKits:kits}};
    }
    return {productIds:base,variantPolicy:{substitutions}};
  }
  let money=(budget??Infinity)-estimate(plan);
  // Reserve the lowest bill for the remaining requested types. Otherwise an
  // expensive first suggestion can displace an entire second activity although
  // an allowed, less expensive pair fits the project budget.
  const budgetModels=new Map();
  if(budget!==null)for(const group of groupRequests.keys()) {
    budgetModels.set(group,CATALOG.filter(p=>p.activityGroup===group&&eligible(p.id)&&rectangularCapacity(plan,p.id)>0)
      .sort((a,b)=>a.price-b.price));
  }
  function remainingMinimum(nextId) {
    let total=0;
    for(const [id,count] of minimum) {
      const p=catalogById(id);
      if(!groupRequests.has(p.activityGroup))total+=p.price*Math.max(0,count-(counts.get(id)??0)-Number(nextId===id));
    }
    for(const [group,request] of groupRequests) {
      const missing=request.count-newGroupCount(group)-Number(catalogById(nextId)?.activityGroup===group);
      if(missing<=0)continue;
      const models=budgetModels.get(group)??[];
      if(!request.different) {
        if(!models.length)return Infinity;
        total+=missing*models[0].price;
      }else {
        const free=models.filter(p=>p.id!==nextId&&!countOf(p.id));
        if(free.length<missing)return Infinity;
        total+=free.slice(0,missing).reduce((sum,p)=>sum+p.price,0);
      }
    }
    return total;
  }
  const reserveBudget=budget!==null && groupRequests.size>0 && remainingMinimum(null)<=money;
  const affordable=p=>p.price<=money && (!reserveBudget || p.price+remainingMinimum(p.id)<=money);
  const prescribed=[...locked.values(),...[...groupRequests.values()].map(v=>v.count)].reduce((sum,n)=>sum+n,0);
  let ordinarySlots=design ? Math.max(0,capacity.upper-prescribed) : Infinity;
  let ordered=ids;
  if(design && ids.length>Math.min(limit,capacity.upper)) {
    // Providers often group all seats together. If this site needs a shorter
    // programme, cover each activity once before allocating second copies.
    const seen=new Map();
    ordered=ids.map(id=>{
      const index=seen.get(id)??0;
      seen.set(id,index+1);
      return {id,index};
    }).sort((a,b)=>a.index-b.index).map(entry=>entry.id);
  }
  const missing=[...mentions.pinned].filter(id=>minimum.get(id)>0 && !ordered.includes(id));
  if(missing.length)ordered=missing.concat(ordered);
  if(selectedKit.length)ordered=selectedKit.concat(ordered.filter(id=>!linkedGroups.has(catalogById(id).activityGroup)));
  let space=capacity.availableArea;
  function takeSuggestion(input) {
    const id=younger && input==='swing' && !denied.has('toddlerSwing')?'toddlerSwing':input;
    const count=counts.get(id)??0,p=catalogById(id);
    const fixed=locked.has(id)||groupRequests.has(p.activityGroup);
    if(!eligible(id) || !allowedCopy(p) || countOf(id)>=rectangularCapacity(plan,id) || envelopeArea(id)>space || count>=(locked.get(id)??Infinity) || !affordable(p) || base.length>=limit || !fixed&&ordinarySlots<=0)return false;
    add(id);money-=p.price;space-=envelopeArea(id);
    if(!fixed)ordinarySlots--;
    return true;
  }
  // For a general design, cover the requested activities before spending on
  // rest seats. Other optional equipment can then use the remaining budget.
  const furnish=design && programme?.scope!=='list' && !named.has('parkBench') && eligible('parkBench');
  const later=[];
  for(const id of ordered) {
    if(furnish && id==='parkBench')continue;
    const {category,activityGroup}=catalogById(id);
    if(furnish && served.has(category) && !named.has(id) && !minimum.has(id) && !groupRequests.has(activityGroup))later.push(id);
    else takeSuggestion(id);
  }
  for(const [id,required] of minimum) {
    const p=catalogById(id),area=envelopeArea(id),installed=existing.filter(item=>item===id).length;
    while(eligible(id) && allowedCopy(p) && (counts.get(id)??0)<required && affordable(p) && area<=space && base.length<limit &&
        installed+(counts.get(id)??0)<rectangularCapacity(plan,id)) {
      add(id);money-=p.price;space-=area;
    }
  }
  for(const [group,request] of groupRequests) {
    const models=CATALOG.filter(p=>p.activityGroup===group&&eligible(p.id));
    models.sort((a,b)=>Number(b.id===request.defaultId)-Number(a.id===request.defaultId));
    while(newGroupCount(group)<request.count && base.length<limit) {
      const p=models.find(p=>allowedCopy(p) && affordable(p) && envelopeArea(p.id)<=space && countOf(p.id)<rectangularCapacity(plan,p.id));
      if(!p)break;
      add(p.id);money-=p.price;space-=envelopeArea(p.id);
    }
  }
  function furnishZones(maxNewItems){
    if(!furnish)return;
    const wanted=seatsForActivityZones(served.has('play'),served.has('sport'));
    for(let i=countOf('parkBench');i<wanted && base.length<maxNewItems;i++){
      if(!takeSuggestion('parkBench'))break;
    }
  }
  furnishZones(limit);
  for(const id of later)takeSuggestion(id);
  const target=Math.min(limit,capacity.target);
  const cautious=/(?:эконом|недорог|дешев|үнем|арзан|небольшой\s+бюджет|шектеулі\s+бюджет)/u.test(text);
  if(!design || budget!==null || cautious || capacity.availableArea<1000 && target-base.length<4)return finish();
  // A general programme uses the full supplier catalogue. Prioritise a new
  // activity, then a different model within its group, before any repeat.
  const pool=CATALOG.filter(p=>eligible(p.id) && !(furnish && p.id==='parkBench') && !lockedGroups.has(p.activityGroup)
    && rectangularCapacity(plan,p.id)>0
    && !(twoGroups && p.category==='sport' && p.age.max!==null && p.age.max<8 && !named.has(p.id)));
  const preferred=new Set(programme?.repeatableIds??[]);
  while(base.length<target) {
    let next=null,best=-Infinity;
    for(const p of pool) {
      const units=countOf(p.id),groupUnits=groupCounts.get(p.activityGroup)??0,area=envelopeArea(p.id);
      if(!allowedCopy(p) || units>=rectangularCapacity(plan,p.id) || area>space)continue;
      const grade=100*Number(groupUnits===0)+25*Number(units===0)-6*groupUnits-2*units+
        2*Number(preferred.has(p.id))+Number(named.has(p.id))+Math.min(1,area/100);
      if(grade>best){best=grade;next=p;}
    }
    if(!next)break;
    add(next.id);space-=envelopeArea(next.id);
    ordinarySlots--;
    furnishZones(target);
  }
  return finish();
}
const inRange = (n,lo,hi)=>Number.isSafeInteger(n) && n>=lo && n<=hi;

// Older open tabs expect a validated plan in the reply. Newer clients run the
// multi-layout search in a separate browser worker after receiving this list.
function placeForOlderClient(plan, productIds, budget) {
  const result={...plan,items:[...plan.items]};
  let total=estimate(plan);
  for(const productId of productIds) {
    if(result.items.length>=MAX_ITEMS)break;
    const cost=catalogById(productId).price;
    if(budget!==null && total+cost>budget)continue;
    const position=findPlacement(result,productId);
    if(!position)continue;
    result.items.push({id:crypto.randomUUID(),productId,...position});
    total+=cost;
  }
  return result;
}

export async function runAI(req,env) {
  if (!env.OPENAI_API_KEY || !env.DB) fail(503,'ai_unavailable');
  const data=await parseBody(req);
  if (!['shape','layout'].includes(data.mode)) fail(422,'invalid_mode');
  if(data.proposalOnly!==undefined && typeof data.proposalOnly!=='boolean')fail(422,'invalid_mode');
  const shape=data.mode==='shape';
  const description=cleanText(data.description??'',shape?2:0,600), plan=cleanPlan(data.plan),text=fold(description);
  const userBudget=data.budget ?? null;
  if (userBudget!==null && !inRange(userBudget,0,10000000000)) fail(422,'invalid_budget');
  const options=shape?null:layoutPreferences(data,text);
  const capacity=shape?null:suggestedLayoutSize(plan,options);
  const writtenBudget=shape?null:textBudget(text);
  const supplied=[userBudget,writtenBudget].filter(n=>n!==null);
  const declared=supplied.length?Math.min(...supplied):null;
  const system=shape
    ? 'Translate the Russian or Kazakh field description into a one-metre grid. Return overall width and depth from 3 through 60 and up to 40 rectangular edits in order relative to top left (x right, y down). Start with a full rectangle. For a central hole take floor((field - hole)/2) on each axis. Dimensions and coordinates are integer metres. If dimensions are missing keep the current base dimensions. Output the complete desired field. No equipment.'
    : layoutInstructions;
  const current={width:plan.w,depth:plan.d};
  if (shape) current.holes=plan.holes;
  else {current.existing=plan.items.map(e=>e.productId); current.existingCost=estimate(plan); current.siteArea=plan.w*plan.d-plan.holes.length;current.capacity=capacity;current.preferences=options;}
  const input={description,current,budget:declared};
  const articles=shape?[]:articleReferences(text);
  const catalogue=shape?[]:promptCatalogue(text,options,plan,articles,catalogueMentions(text,articles));
  if (!shape) input.catalog=catalogue.map(p=>({id:p.id,sku:p.sku,name:p.name,category:p.category,activityGroup:p.activityGroup,price:p.price,w:p.w,d:p.d,zoneW:p.w+p.clear[0]+p.clear[2],zoneD:p.d+p.clear[1]+p.clear[3],age:p.age}));
  let resp;
  try {
    resp = await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',redirect:'manual',headers:{Authorization:'Bearer '+env.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({
      model:env.OPENAI_MODEL||'gpt-4o-mini',store:false,max_completion_tokens:1200,
      messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(input)}],response_format:{type:'json_schema',json_schema:{name:shape?'field_shape':'equipment_order',strict:true,schema:shape?shapeSchema:layoutSchema(catalogue)}}
    }),signal:AbortSignal.timeout(18000)});
  } catch { fail(503,'ai_unavailable'); }
  if(resp.status===429) fail(429,'ai_provider_rate_limited');
  if(!resp.ok) fail(503,'ai_unavailable');
  let output;
  try {
    const result=await resp.json();
    output=JSON.parse(result.choices[0].message.content);
  } catch { fail(422,'ai_invalid_result'); }
  if (!isRecord(output)) fail(422,'ai_invalid_result');
  if (shape) {
    if (!inRange(output.width,3,60) || !inRange(output.depth,3,60) || !Array.isArray(output.rectangles) || output.rectangles.length>40) fail(422,'ai_invalid_result');
    const holes=new Set();
    for (const r of output.rectangles) {
      if (!isRecord(r) || !['remove','restore'].includes(r.action) || !inRange(r.x,0,output.width-1) || !inRange(r.y,0,output.depth-1)
        || !inRange(r.width,1,output.width-r.x) || !inRange(r.depth,1,output.depth-r.y)) fail(422,'ai_invalid_result');
      for(let y=r.y;y<r.y+r.depth;y++) for(let x=r.x;x<r.x+r.width;x++) {
        if(r.action==='remove') holes.add(y*output.width+x); else holes.delete(y*output.width+x);
      }
    }
    return json({plan:cleanPlan({w:output.width,d:output.depth,holes:[...holes],items:[]})});
  }
  if (!Array.isArray(output.productIds) || output.productIds.length>MAX_ITEMS
    || output.productIds.some(id=>!catalogById(id)) || !(output.budget===null || inRange(output.budget,0,10000000000))) fail(422,'ai_invalid_result');
  if(output.programme!==undefined && (!isRecord(output.programme) || !['design','list'].includes(output.programme.scope) ||
    ['repeatableIds','excludedIds'].some(k=>!Array.isArray(output.programme[k])||output.programme[k].length>MAX_ITEMS||
      output.programme[k].some(id=>!catalogById(id)))))fail(422,'ai_invalid_result');
  const zoning=validatedZoning(output.zoning);
  const existing=plan.items.map(item=>item.productId);
  const budgets=[declared,writtenBudget===null&&moneyCue.test(text)&&!unrestrictedBudget.test(text)?output.budget:null].filter(n=>n!==null);
  const budget=budgets.length?Math.min(...budgets):null;
  const sports=schoolAgeSports(description,existing,output.productIds.filter(id=>activeIds.has(id)));
  const programme=applyRequestedQuantities(description,plan,sports,budget);
  const {productIds,variantPolicy}=fitProgramme(description,plan,programme,budget,options,capacity,output.programme);
  const categories=new Set(existing.concat(productIds).map(id=>catalogById(id).category));
  if(categories.has('play') && categories.has('sport')) {
    zoning.seating=mixedSeating(description,output.seatingEvidence,zoning.seating);
  }
  if(data.proposalOnly)return json({productIds,budget,zoning,variantPolicy,...(options.priority==='open' && data.priority!=='open'?{priority:'open'}:{})});
  return json({plan:cleanPlan(placeForOlderClient(plan,productIds,budget))});
}
