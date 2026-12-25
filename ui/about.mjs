import {stationCheck} from './station.mjs';
import { TERM_DICT, clear, el, pageHead } from './dom.mjs';

export function renderAbout(container, ctx) {
  clear(container);

  const sources = [
    { name: 'FAO-56', desc: 'Ekin koeffitsiyentlari, rivojlanish davrlari, sug‘orish chegarasi va tuproq nam sig‘imi.' },
    { name: 'FAO-29', desc: 'Suv sho‘rligi va ekinning tuzga chidamliligiga qarab qo‘shimcha sho‘r yuvish ulushi.' },
    { name: 'AquaCrop 7.2', desc: 'Sizot suvi chuqurligi va tuproq turiga qarab pastdan ko‘tariladigan suv hisobi.' },
    { name: 'Bespalov (1986) / CAWATERinfo', desc: 'Gidromodul tumanlari (I–IX) va Farg‘ona vodiysi uchun mavsumiy solishtirma me’yorlar.' },
    { name: 'fergana-gmr.uz (MKSK ilmiy-axborot markazi)', desc: 'Andijon, Namangan va Farg‘ona gidromodul xaritasi: rayon, tuproq turi va sizot suvi sinfi. 2026-yil 23-dekabrdagi nusxa, ilova ichida saqlanadi. G‘o‘za va makka me’yorlari: NIIIVP, 2022.' },
    { name: 'ISRIC SoilGrids 2.0', desc: '0–60 sm chuqurlikdagi tuproq tarkibi xarita taxmini.' },
    { name: 'Copernicus Sentinel-2 (Planetary Computer)', desc: 'Mavsumiy ko‘karish belgisi (faqat kuzatish uchun).' },
    { name: 'Open-Meteo', desc: 'Ko‘p manbali kunlik va soatlik ob-havo prognozi hamda tarixiy haroratlar.' },
    { name: 'O‘zbekiston Suv kodeksi (33-modda)', desc: 'Suv olishdan 10 kun oldin ariza topshirish eslatmasi.' },
    { name: 'Farg‘ona tumani tavsiyasi (2026) va Umarov va b. (1989)', desc: 'O‘g‘it me’yorlari va muddatlari (manbasi yo‘q qismlar taxminiy deb belgilanadi).' },
  ];

  container.appendChild(
    el('div', { className: 'view' },
      pageHead('Ma’lumot va manbalar'),
      el('section', { className: 'sec' },
        el('p', {
          text: 'Drip Irrigation ildiz qatlamidagi suvni oddiy kirim-chiqim kabi hisoblaydi: har kuni bug‘langan suv ayiriladi, yomg‘ir, sizot suvidan ko‘tarilgan suv va siz yozgan sug‘orish qo‘shiladi.',
        }),
        el('p', {
          className: 'field-hint',
          text: 'Ilova pestitsid nomi yoki dozasini bermaydi va hosil miqdorini va’da qilmaydi.',
        })
      ),
      el('section', { className: 'sec' },
        el('h2', { className: 'sec-title', text: 'Atamalar lug‘ati' }),
        el('dl', { className: 'dict-list' },
          Object.values(TERM_DICT).map((t) =>
            el('div', { className: 'dict-row' },
              el('dt', { className: 'dict-term', text: t.label }),
              el('dd', { className: 'dict-def', text: t.def })
            )
          )
        )
      ),
      el('section', { className: 'sec' },
        el('h2', { className: 'sec-title', text: 'Ilmiy va ob-havo manbalari' }),
        el('ul', { className: 'row-list' },
          sources.map((s) =>
            el('li', { className: 'row' },
              el('div', { className: 'row-main' },
                el('span', { text: s.name }),
                el('span', { className: 'row-sub', text: s.desc })
              )
            )
          )
        )
      ),
      el('section', { className: 'sec' },
        el('h2', { className: 'sec-title', text: 'Telefondan nima chiqadi?' }),
        el('ul', { className: 'row-list' },
          el('li', { className: 'row' }, el('span', { className: 'row-sub', text: 'Ob-havo (Open-Meteo) va tuproq (SoilGrids) so‘rovlariga faqat yaxlitlangan nuqta (taxminan 1 km) yuboriladi.' })),
          el('li', { className: 'row' }, el('span', { className: 'row-sub', text: 'Xarita ochilganda OpenStreetMap ko‘rilgan hududni oladi. Yo‘ldosh tahlili yoqilsa, Microsoft Planetary Computer xizmatiga dala nuqtasi va kontur yoki taxminiy kvadrat yuboriladi.' })),
          ctx?.account?.available ? el('li', { className: 'row' }, el('span', { className: 'row-sub', text: 'Hisobga kirsangiz, dalalar (joyi bilan) va barcha yozuvlar hisob serverida saqlanadi. Email ochiq holda emas, shifrlangan belgi ko‘rinishida turadi. «Hisobni butunlay o‘chirish» serverdagi nusxani ham o‘chiradi.' })) : null,
          el('li', { className: 'row' }, el('span', { className: 'row-sub', text: 'Nasos qutisi ulanganda dala ma’lumotlari va sug‘orish yozuvlari shu qutiga yuboriladi.' })),
          el('li', { className: 'row' }, el('span', { className: 'row-sub', text: 'Qutida Telegram sozlangan bo‘lsa, unga dala nomi, sug‘orish rejasi va suv hajmi yuboriladi.' })),
          el('li', { className: 'row' }, el('span', { className: 'row-sub', text: 'Ob-havo va xarita ma’lumotlari taxminiydir — daladagi namlikni vaqti-vaqti bilan qo‘lda tekshiring.' })),
          el('li', { className: 'row' }, el('span', { className: 'row-sub', text: 'Hisob ochiq dala uchun. Issiqxona uchun alohida nazorat kerak.' })),
          el('li', { className: 'row' }, el('span', { className: 'row-sub', text: 'Nasos elektr qismini ulash va issiqlik himoyasini qo‘yish — elektrik mutaxassis ishi. Nasos yonida qo‘lda o‘chirish tugmasi bo‘lishi shart.' }))
        )
      ),
      ctx ? stationCheck(ctx) : null,
      ctx
        ? el('section', { className: 'sec' },
            el('h2', { className: 'sec-title', text: 'Namuna bilan sinash' }),
            el('p', { className: 'field-hint', text: 'Andijondagi 1 gektar g‘o‘za maydoni misolida ilovani ko‘ring. Haqiqiy dalalaringizga aralashmaydi.' }),
            el('button', { type: 'button', className: 'btn btn-secondary btn-block', text: 'Namunani ko‘rish', onClick: () => ctx.enterDemo() })
          )
        : null
    )
  );
}
