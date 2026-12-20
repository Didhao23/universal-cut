export const priceList = 'https://www.gov.kz/api/v2/files/' + encodeURIComponent('CqBHuRhlqiUbUZo_Прайс 2024 ТОО BATR.KZ. Уличные игровые и спортивные оборудование от 1.07.2024-1 (1).pdf');
export const catalogPage = page => priceList + '#page=' + page;

const yearsRu = new Intl.PluralRules('ru');
export function ageRange(age,lang) {
  if(!Number.isFinite(age?.min))return '';
  if(!Number.isFinite(age.max))return age.min+'+';
  const years=lang==='kk'?'жас':({one:'год',few:'года',many:'лет',other:'лет'})[yearsRu.select(age.max)];
  return age.min+'–'+age.max+' '+years;
}
