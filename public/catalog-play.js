import {catalogPage} from './catalog-reference.js';

const doubleSlide = 'https://batr.kz/p101506686-gorka-dvojnaya-malysh.html';
const spiralSlide = 'https://batr.kz/p98207281-gorka-vintovaya-2000.html';
const castle = 'https://batr.kz/p101541257-zamok-srednevekovyj-dik.html';
const farm = 'https://batr.kz/p98536121-220101-igrovaya-panel.html';
const train = catalogPage(34);
const checked = '2026-11-28';

export const playAdditions = [
  {
    id:'slideDouble', kind:'slideDouble', activityGroup:'slide', category:'play',
    name:{ru:'Двойная горка «Малыш Эко»', kk:'«Малыш Эко» қос сырғанағы'},
    sku:'ИО 41.01.02-02', w:2.67, d:2.69, h:1.50, color:'#b38854',
    // The supplier drawing shows one landing to the right and another below.
    publishedZone:[6.17,6.19], clear:[1.5,1.5,2,2], source:doubleSlide, clearanceSource:doubleSlide,
    price:1094100, priceDate:checked, priceSource:doubleSlide, page:14, age:{min:3,max:6},
    clearanceNote:{
      ru:'На чертеже BATR у выхода двух скатов оставлено по 2 м, с двух других сторон по 1,5 м. Для подбора принят возраст 3–6 лет из описания изделия. В прайсе 2024 года указан диапазон 3–12 лет.',
      kk:'BATR сызбасында екі сырғанау жолының шығаберісінде 2 м, қалған екі жағында 1,5 м бос орын көрсетілген. Іріктеуге бұйым сипаттамасындағы 3–6 жас алынды. 2024 жылғы баға тізімінде 3–12 жас көрсетілген.'
    },
    media:{file:'slideDouble.webp',source:doubleSlide,supplier:'BATR.kz'}
  },
  {
    id:'slideSpiral', kind:'slideSpiral', activityGroup:'slide', category:'play',
    name:{ru:'Винтовая горка «Город»', kk:'«Город» бұрандалы сырғанағы'},
    sku:'ИО 43.01.01-01', w:4.05, d:1.775, h:3.0, color:'#d18c55',
    publishedZone:[7.05,4.77], clear:[3,3,3,3], source:spiralSlide, clearanceSource:spiralSlide,
    price:3078900, priceDate:checked, priceSource:spiralSlide, page:17, age:{min:5,max:12},
    clearanceNote:{
      ru:'В карточке опубликованы общие размеры зоны. До получения монтажной схемы конструктор оставляет с каждой стороны полный запас соответствующей оси, округлённый вверх до 3 м. Возраст взят из прайса BATR, стр. 17.',
      kk:'Карточкада аймақтың жалпы өлшемдері берілген. Орнату сызбасы алынғанша құрастырғыш әр жағынан сол бағыттағы толық айырманы жоғары дөңгелектеп, 3 м бос орын қалдырады. Жас шегі BATR баға тізімінің 17-бетінен алынды.'
    },
    media:{file:'slideSpiral.webp',source:spiralSlide,supplier:'BATR.kz'}
  },
  {
    id:'playTrain', kind:'playTrain', activityGroup:'playStructure', category:'play',
    name:{ru:'Игровой комплекс «Паровозик»', kk:'«Паровозик» ойын кешені'},
    sku:'ДИК 1.03.5.01-01', w:4.02, d:1.74, h:2.38, color:'#5689ab',
    publishedZone:[7.52,4.74], clear:[3.5,3,3.5,3], source:train, clearanceSource:train,
    price:1248500, priceDate:'2024-07-01', priceSource:train, page:34, age:{min:3,max:7},
    clearanceNote:{
      ru:'Цена и общие размеры зоны взяты из прайса BATR от 01.07.2024. Для эскиза полный запас по каждой оси оставлен с обеих сторон. Точную схему и актуальную цену уточняют у поставщика.',
      kk:'Бағасы мен аймақтың жалпы өлшемдері BATR компаниясының 01.07.2024 күнгі баға тізімінен алынды. Нобайда әр бағыттағы толық айырма екі жағынан да қалдырылған. Нақты сызба мен қазіргі бағаны жеткізушіден анықтау қажет.'
    },
    media:{file:'playTrain.webp',source:train,supplier:'BATR.kz'}
  },
  {
    id:'playCastle', kind:'playCastle', activityGroup:'playStructure', category:'play',
    name:{ru:'Игровой комплекс «Средневековый замок»', kk:'«Ортағасырлық қамал» ойын кешені'},
    sku:'ДИК 2.18.04-02', w:3.22, d:4.68, h:3.96, color:'#b66d57',
    publishedZone:[6.22,7.68], clear:[1.5,1.5,1.5,1.5], source:castle, clearanceSource:castle,
    price:2162770, priceDate:checked, priceSource:castle, page:52, age:{min:5,max:12},
    clearanceNote:{
      ru:'На плане BATR показаны отступы по 1,5 м. Конструктор использует внешний прямоугольник этой зоны. Возраст 5–12 лет указан в прайсе BATR, стр. 52.',
      kk:'BATR жоспары әр жағынан 1,5 м бос орын көрсетеді. Құрастырғыш осы аймақты сыртынан қамтитын тіктөртбұрышты қолданады. BATR баға тізімінің 52-бетінде 5–12 жас көрсетілген.'
    },
    media:{file:'playCastle.webp',source:castle,supplier:'BATR.kz'}
  },
  {
    id:'farmPanel', kind:'farmPanel', activityGroup:'sensoryPlay', category:'play',
    name:{ru:'Игровая панель «Весёлая ферма»', kk:'«Көңілді ферма» ойын панелі'},
    sku:'МФ 22.01.01-01', w:1.23, d:0.14, h:1.25, color:'#88ae61',
    publishedZone:[2.23,3.14], clear:[1,3,1,3], source:farm, clearanceSource:farm,
    price:187090, priceDate:checked, priceSource:farm, page:78, age:{min:2,max:null},
    clearanceNote:{
      ru:'В карточке BATR приведены общие размеры зоны. Для эскиза полный запас по каждой оси оставлен с обеих сторон. Местный прайс BATR на стр. 78 указывает возраст от 2 лет.',
      kk:'BATR карточкасында аймақтың жалпы өлшемдері берілген. Нобайда әр бағыттағы толық айырма екі жағынан да қалдырылған. BATR баға тізімінің 78-бетіндегі жас шегі — 2 жастан бастап.'
    },
    media:{file:'farmPanel.webp',source:farm,supplier:'BATR.kz'}
  }
];
