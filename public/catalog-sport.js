import {catalogPage} from './catalog-reference.js';

// Current product pages give the dimensions, zone, image and KZT price. The
// dated manufacturer's catalogue also lists the intended ages for these SKUs.
const models = [
  {
    id: 'elliptical', activityGroup: 'cardio', sku: 'СТ 010-01',
    name: {ru: 'Эллиптический тренажёр', kk: 'Эллипстік тренажер'},
    page: 115, url: 'https://batr.kz/p73888418-trenazher-ulichnyj-ellipticheskij.html',
    age: {min: 14, max: null}, price: 319440, w: 1.25, d: .56, h: 1.37,
    publishedZone: [2.11, 2], clear: [1.5, 1.5, 1.5, 1.5], color: '#b65444',
    clearanceNote: {
      ru: 'Эскиз оставляет по 1,5 м вокруг тренажёра. Рабочий ход педалей и рукоятей уточняют по монтажному чертежу.',
      kk: 'Эскизде тренажердің айналасына 1,5 м қалдырылған. Басқыштар мен тұтқалардың қозғалыс ауқымы монтаж сызбасынан тексеріледі.'
    }
  },
  {
    id: 'legPress', activityGroup: 'strength', sku: 'СТ 011-01',
    name: {ru: 'Уличный тренажёр «Жим ногами»', kk: 'Аяқпен итеру тренажері'},
    page: 115, url: 'https://batr.kz/p73888419-trenazher-ulichnyj-zhim.html',
    age: {min: 14, max: null}, price: 231000, w: .954, d: .56, h: 1.8,
    publishedZone: [2, 2.5], clear: [1.5, 1.94, 1.5, 1.94], color: '#a34842',
    clearanceNote: {
      ru: 'Эскиз добавляет по 1,5 м вдоль длины и по 1,94 м вдоль ширины. Поперечный запас равен разнице между шириной зоны и изделия. Ход сиденья проверяют по монтажному чертежу.',
      kk: 'Эскизде ұзын жағынан 1,5 м, енінен 1,94 м қосылған. Көлденең қор аймақ ені мен тренажер енінің айырмасына тең. Орындықтың жүрісін монтаж сызбасынан тексереді.'
    }
  },
  {
    id: 'latPulldown', activityGroup: 'upperBodyPull', sku: 'СТ 007-01',
    name: {ru: 'Уличный тренажёр «Верхняя тяга»', kk: 'Жоғарыдан тарту тренажері'},
    page: 114, url: 'https://batr.kz/p73888415-trenazher-ulichnyj-tyaga.html',
    age: {min: 14, max: null}, price: 386520, w: 1.015, d: .7, h: 1.8,
    publishedZone: [2, 2], clear: [1.5, 1.5, 1.5, 1.5], color: '#bc4243',
    clearanceNote: {
      ru: 'Эскиз оставляет по 1,5 м вокруг тренажёра. Ход верхнего рычага проверяют по монтажному чертежу.',
      kk: 'Эскизде тренажердің айналасына 1,5 м қалдырылған. Жоғарғы иінтіректің қозғалыс ауқымы монтаж сызбасынан тексеріледі.'
    }
  },
  {
    id: 'basketball', activityGroup: 'ballPlay', sku: 'СО 2.70.02',
    name: {ru: 'Баскетбольная стойка с кольцом', kk: 'Шығыршығы бар баскетбол тіреуі'},
    page: 105, url: 'https://batr.kz/p73888273-stojka-basketbolnaya-27002.html',
    age: {min: 6, max: 14}, price: 267040, w: 1.22, d: 1.835, h: 3.6,
    publishedZone: [4.22, 4.835], clear: [1.5, 1.5, 1.5, 4.5], color: '#477396',
    clearanceNote: {
      ru: 'Для бросков эскиз оставляет 4,5 м со стороны кольца и по 1,5 м с остальных сторон. Полноразмерный корт рассчитывается отдельно.',
      kk: 'Доп лақтыру үшін шығыршық жағынан 4,5 м, қалған жақтардан 1,5 м қалдырылған. Толық баскетбол алаңы бөлек есептеледі.'
    }
  },
  {
    id: 'wallBars', activityGroup: 'climb', sku: 'СО 2.20.01',
    name: {ru: 'Гимнастическая стенка', kk: 'Гимнастикалық қабырға'},
    page: 102, url: 'https://batr.kz/p73888257-gimnasticheskaya-stenka-22001.html',
    age: {min: 10, max: null}, price: 250340, w: 1.06, d: .61, h: 2.5,
    publishedZone: [4.06, 3.61], clear: [2.2, 2.2, 2.2, 2.2], color: '#518a6d',
    clearanceNote: {
      ru: 'Для стенки высотой 2,5 м эскиз предусматривает запас 2,2 м со всех сторон. Зону падения и подходящее покрытие уточняют по паспорту изделия.',
      kk: 'Биіктігі 2,5 м қабырғаның барлық жағынан эскизде 2,2 м қалдырылған. Құлау аймағы мен тиісті жабын бұйым паспортынан нақтыланады.'
    }
  },
  {
    id: 'balanceBeam', activityGroup: 'balanceWalk', sku: 'СО 1.55.01',
    name: {ru: 'Дорожка для равновесия «Змей»', kk: '«Змей» тепе-теңдік жолы'},
    page: 101, url: 'https://batr.kz/p73888542-bum-zmej-15501.html',
    age: {min: 3, max: 7}, price: 231350, w: 4.15, d: .8, h: .45,
    publishedZone: [7.15, 3.8], clear: [1.5, 1.5, 1.5, 1.5], color: '#d1a53e',
    clearanceNote: {
      ru: 'Прямоугольник зоны из карточки изделия расположен по центру дорожки, с отступами по 1,5 м.',
      kk: 'Өнім карточкасындағы тікбұрышты аймақ жолдың ортасына орналастырылған. Әр жағынан 1,5 м қалдырылған.'
    }
  }
];

export const sportAdditions = models.map(({url, ...product}) => ({
  ...product, kind: product.id, category: 'sport',
  source: catalogPage(product.page), clearanceSource: url,
  priceSource: url, priceDate: '2026-11-28',
  media: {file: product.id + '.webp', source: url, supplier: 'BATR.kz'}
}));
