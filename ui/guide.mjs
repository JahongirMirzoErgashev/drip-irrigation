import { clear, el, pageHead } from './dom.mjs';

// A picture of the app with numbered marks; the list below the picture explains each number.
// Marks are [x, y] in percent of the picture.
function shot(file, width, height, alt, points) {
  return [
    el('div', { className: 'guide-shot' },
      el('img', { src: `./ui/guide/${file}.jpg`, width, height, alt, decoding: 'async' }),
      points.map(([x, y], i) =>
        el('span', { className: 'guide-mark', 'aria-hidden': 'true', style: `left:${x}%;top:${y}%`, text: i + 1 }))
    ),
    list(points.map((point) => point[2])),
  ];
}

const list = (items) => el('ol', { className: 'guide-list' }, items.map((text) => el('li', { text })));
const p = (text) => el('p', { text });
const note = (text, tone = 'info') => el('p', { className: `note is-${tone}`, text });
const sub = (text) => el('h3', { className: 'guide-sub', text });
const topic = (title, ...body) =>
  el('details', { className: 'fold' },
    el('summary', { text: title }),
    el('div', { className: 'fold-body guide-body' }, body));

export function renderGuide(container, ctx) {
  clear(container);
  const go = (text, onClick, kind = 'btn-secondary') =>
    el('button', { type: 'button', className: `btn ${kind} btn-block`, text, onClick });

  container.appendChild(
    el('div', { className: 'view' },
      pageHead('Qo‘llanma'),
      el('section', { className: 'sec' },
        el('p', { className: 'sec-lead', text: 'Ilova bitta savolga javob beradi: qachon va qancha suv berish kerak? Sizdan uchta ish kerak.' }),
        list([
          'Dalangizni bir marta kiriting. Bu taxminan 3 daqiqa oladi.',
          'Har kuni ertalab «Bugun» bo‘limini oching. Eng tepadagi katta yozuv nima qilishni aytadi.',
          'Sug‘organ kuningiz «Sug‘ordim» tugmasini bosing. Buni yozmasangiz, ilova suv berilganini bilmaydi.',
        ]),
        note('Mavsum tugagan yoki hali boshlanmagan bo‘lsa, «Bugun» da sug‘orish kuni chiqmaydi, lekin yomg‘ir, havo namligi, bug‘lanish va quyosh ko‘rinib turadi. Yozda qanday ishlashini namunada ko‘ring: undagi raqamlar 15-iyul kunidan, sizning dalangizga ta’sir qilmaydi.'),
        go('Namunani ko‘rish', () => ctx.enterDemo(), 'btn-primary'),
        go('Yangi dala qo‘shish', () => ctx.goToNewField())
      ),

      el('p', { className: 'guide-hint', text: 'Kerakli mavzuni bosing:' }),

      topic('1. Dalani qanday qo‘shaman?',
        p('Ilova 5 ta savol beradi. Bilmagan joyingizda «Bilmayman» ni bosing, keyin to‘ldirsangiz ham bo‘ladi.'),
        sub('1-savol. Dala qayerda?'),
        shot('joy', 640, 1188, 'Dala joyini tanlash ekrani', [
          [85.9, 45.2, 'Dalaning o‘zida turgan bo‘lsangiz, shuni bosing. Telefon ruxsat so‘raydi, ruxsat bering.'],
          [79.3, 57.9, 'Dalada bo‘lmasangiz, viloyatni tanlang. Bunda hisob taxminiyroq bo‘ladi va xaritadagi rayon chiqmaydi.'],
          [87.7, 94.6, 'Keyingi savolga o‘tish.'],
        ]),
        sub('2 va 3-savol. Ekin, sana, maydon'),
        p('Ekinni bosing va ekkan sanangizni to‘g‘ri qo‘ying: ekinning davri va suvga ehtiyoji shu sanadan hisoblanadi. Maydonni gektar yoki sotixda yozing.'),
        p('G‘o‘za eksangiz, navini ham tanlang. Tezpishar nav oldinroq pishadi, shuning uchun suvni to‘xtatish, barg to‘kish va terim kunlari ham oldinroq chiqadi.'),
        sub('4-savol. Tuproq va sizot suvi'),
        p('Dala Andijon, Namangan yoki Farg‘onada bo‘lsa va aniq joyini bergan bo‘lsangiz, gidromodul rayoni, tuproq va sizot suvi xaritadan o‘zi chiqadi. To‘g‘ri bo‘lsa, «Keyingisi» ni bosing. Boshqa joylarda quyidagi ekran ochiladi:'),
        shot('tuproq', 640, 1064, 'Tuproq va sizot suvini kiritish ekrani', [
          [79.3, 45.7, 'Tuproq turini tanlang. Tagida uning qanday bo‘lishi yozilgan.'],
          [68.5, 70.9, 'Yaqin quduq yoki zovurda suv necha metr pastda tursa, shuni yozing. Sizot suvi yuza bo‘lsa, ekin suvning bir qismini pastdan oladi.'],
          [85.1, 79.5, 'Bilmasangiz, shuni bosing. Lekin keyin aniqlab yozing: bu raqam natijani ancha o‘zgartiradi.'],
        ]),
        sub('5-savol. Tizim qancha suv beradi?'),
        shot('sarf', 640, 706, 'Tizim suv sarfini kiritish ekrani', [
          [87.7, 8.1, 'Suv hisoblagichi bo‘lsa «Hisoblagich», bo‘lmasa «Tomizgich» ni tanlang.'],
          [58.1, 46.5, 'Bitta tomizgich soatiga necha litr berishi. Odatda shlang yoki uning qadog‘ida yozilgan.'],
          [68.5, 69, 'Ikki shlang qatori orasi necha metr.'],
          [68.5, 91.4, 'Shlangdagi ikki tomizgich orasi necha metr.'],
        ]),
        p('Shu ekranning pastida dala necha navbatga bo‘linishini tanlang va «Saqlash» ni bosing.'),
        note('Suv sarfini yozmasangiz, ilova necha m³ kerakligini aytadi, lekin necha soat sug‘orishni aniq ayta olmaydi.', 'warn')
      ),

      topic('2. «Bugun» — har kuni shuni oching',
        shot('bugun', 640, 1621, 'Bugun bo‘limining yuqori qismi', [
          [70, 6, 'Asosiy javob. Qolganini o‘qimasangiz ham bo‘ladi.'],
          [86, 9.3, 'Qaysi kuni va soatda boshlash.'],
          [90.2, 19.3, 'Tizim necha soat ishlashi kerak.'],
          [42, 18.1, 'Dalaga jami qancha suv berish.'],
          [96, 80.5, 'Dala bo‘laklarga bo‘lingan bo‘lsa, har birining vaqti va suvi.'],
        ]),
        p('Pastroqda bugun daladan qancha suv bug‘lanishi, soatma-soat harorat, eng chanqoq soatlar, yomg‘ir, havo namligi, quyosh, shamol va bugungi ishlar turadi. «Nega shunday?» ni bossangiz, hisob qanday chiqqanini ko‘rasiz.'),
        note('«Eng chanqoq soatlar» sug‘orish vaqti emas. Suvni ilova ko‘rsatgan «Boshlash» vaqtida bering.')
      ),

      topic('3. Sug‘ordim, endi nima qilaman?',
        shot('tugmalar', 640, 572, 'Bugun bo‘limidagi tugmalar', [
          [27, 32, 'Tuproqdagi suv zaxirasi. Qora nuqta «Quruq» tomonga surilsa, sug‘orish yaqin.'],
          [88.6, 70.4, 'Har safar sug‘organingizda bosing.'],
          [44, 80, 'Tuproqni qo‘lda tekshirganda bosing.'],
          [94, 80, 'Telefon kalendariga eslatma qo‘yadi. Reja o‘zgarsa, eskisini o‘chirib, yangisini qo‘ying.'],
        ]),
        sub('Sug‘orishni yozish'),
        p('«Hisoblagich orqali yozish»ga oldingi va keyingi m³ ko‘rsatkichini kiriting. Ularning farqi haqiqiy sarfga yoziladi. Suv rejadagidan farq qilsa, sababini «Reja va farq sababi» da yozib qo‘yishingiz mumkin.'),
        shot('sugordim', 640, 916, 'Sug‘orishni yozish oynasi', [
          [45.7, 15, 'Vaqtni bilsangiz «Soat bilan», hisoblagich raqamini bilsangiz «m³ bilan».'],
          [91.8, 41.5, 'Rejadagidek sug‘organ bo‘lsangiz, bir bosishda yoziladi.'],
          [70.9, 81.5, 'Kecha sug‘organ bo‘lsangiz, sanani o‘zgartiring.'],
          [45.7, 93, 'Oxirida albatta «Saqlash» ni bosing.'],
        ]),
        sub('Haftada bir marta tuproqni tekshiring'),
        shot('namlik', 640, 838, 'Tuproqni qo‘lda tekshirish oynasi', [
          [91, 23, 'Tomizgich tagidan 20 sm kovlab, bir hovuch tuproq oling va siqing.'],
          [85.1, 56.2, 'O‘xshashini tanlang va pastdagi «Saqlash» ni bosing. Hisob dalangizga moslanadi.'],
        ])
      ),

      topic('4. «Reja» va suv arizasi',
        shot('prognoz', 640, 289, '15 kunlik bug‘lanish, yomg‘ir va sug‘orish kunlari', [
          [33.6, 12.6, 'Yashil uchburchak: sug‘orish kuni.'],
          [16.8, 42.7, 'Och ustun: shu kuni bug‘lanadigan suv.'],
          [59.2, 32.3, 'To‘q ustun: yomg‘ir.'],
        ]),
        p('«Barcha 15 kunni ko‘rish»ni oching. Har bir kunning bug‘lanishi, yomg‘iri, havo namligi va harorati alohida yozilgan. Birinchi 5–7 kun aniqroq, 10 kundan keyingisi taxminiy.'),
        sub('Suv arizasi'),
        p('«Dala» bo‘limida mavsum limiti, suv olish nuqtasi va tashkilotni saqlang. Kanal tanlangan bo‘lsa, «Reja»da qoralama tuzing. Buyurtmani topshirgach holatni o‘zingiz belgilang. Tasdiqlangan hajmni, keyin olingan suvni yozing. Qoldiq olingan suvdan hisoblanadi.'),
        shot('ariza', 640, 805, 'Suv arizasi bo‘limi', [
          [49.5, 36.7, 'Suv kerak bo‘ladigan kunlar.'],
          [91, 29.5, 'Shu kunlarga jami qancha suv so‘rash.'],
          [46.3, 47.4, 'Arizani qachon topshirish. Suv olishdan 10 kun oldin beriladi.'],
          [87.6, 92, 'Qoralama matnni nusxalaydi. Tasdiqlangan shaklni o‘zingiz topshirasiz.'],
        ])
      ),

      topic('5. «Ekin» — o‘g‘it va dala ishlari',
        shot('ekin', 640, 980, 'Ekin bo‘limining yuqori qismi', [
          [92, 4.5, 'Ekin hozir qaysi davrda.'],
          [67.1, 45.4, 'Yashil chiziq: bugungi kun mavsumning qayerida.'],
          [88.7, 75, 'Bu davrda suv qanchalik muhim.'],
        ]),
        p('Pastda hozirgi ishlar, o‘g‘it miqdori (shu dalaga necha kg), keyingi sanalar va kelasi mavsum ekish muddati bor. Ishni qilgach «Bajarildi» ni bosing.'),
        p('Ekin gullagani yoki boshqa davrga o‘tganini ko‘rsangiz, «Bugun ko‘rdim» ni bosing. Shunda sanalar sizning dalangizga moslanadi.'),
        note('O‘g‘it miqdori o‘rtacha yer uchun. Kasallik, dori va tuproq tahlili bo‘yicha agronom bilan maslahatlashing.', 'warn')
      ),

      topic('6. «Dala» — yer va sozlamalar',
        p('Dala chegarasini xaritada burchaklarni bosib belgilang yoki nuqtalarni satrma-satr yozing. Yo‘ldosh tahlili ixtiyoriy. Maydonni tekshirib, kerak bo‘lsa «Dala ma’lumotlarini tahrirlash»da yangilang.'),
        p('Barcha yozuvlar «Tarix»da turadi. Ularni Excel uchun ham yuklab olsa bo‘ladi.'),
        p('Bu yerda tuproq tarkibi, gidromodul rayoni, sizot suvi, navbatlar va suv sarfi turadi. «Sizot suvini hisobga qo‘shish» tugmasi chiqsa, bosing: xaritadagi chuqurlik suv hisobiga kiradi. Quduqda o‘zingiz o‘lchagan raqam esa xaritadan aniqroq. Xato kiritgan bo‘lsangiz yoki o‘lchov aniqlangan bo‘lsa, «Dala ma’lumotlarini tahrirlash» ni bosib o‘zgartiring.'),
        p('Yozuvlar shu telefonda saqlanadi. Oyda bir marta nusxasini oling: yuqoridagi tishli g‘ildirak → «Zaxira nusxa» → «Zaxira nusxa saqlash». Telefon almashsa, hammasini qaytarasiz. Tishli g‘ildirak ichida «Hisobga kirish» chiqsa, email bilan kiring: shunda nusxa o‘zi saqlanib boradi.')
      ),

      topic('7. «Nasos» — avtomatik sug‘orish',
        p('Yuqoridagi tishli g‘ildirak → «Nasos» ni oching. Ulangach «Nasos» pastki menyuda chiqadi. Nasosni o‘zingiz yoqsangiz ham ilova to‘liq ishlaydi, uni hozircha ochmasangiz ham bo‘ladi.'),
        p('Nasosni ilova boshqarishi uchun nasos yonida kichik kompyuter («nasos qutisi») va rele bo‘lishi kerak. Ularni elektrik o‘rnatadi. Keyin:'),
        list([
          'Telefonni nasos turgan joydagi Wi-Fi ga ulang va usta bergan manzilni oching.',
          'Usta bergan 8 xonali kodni kiriting.',
          'Har bir jo‘mrakni «1 daqiqa sinash» bilan tekshiring, yonida turib qarang.',
          'Hammasi to‘g‘ri ishlasa, «Avto sug‘orish» ni yoqing.',
        ]),
        note('Birinchi bir necha sug‘orishda nasos yonida bo‘ling. Nasos yonida qo‘lda o‘chirish tugmasi bo‘lishi shart.', 'bad')
      ),

      topic('Qachon nima qilaman?',
        el('dl', { className: 'dict-list' },
          [
            ['Har kuni ertalab', '«Bugun» ni ochib, katta yozuvni o‘qing.'],
            ['Har sug‘organda', '«Sug‘ordim» ni bosib, soat yoki m³ ni yozing.'],
            ['Haftada bir marta', 'Tuproqni qo‘lda tekshiring va filtrni yuving.'],
            ['Har 10 kunda', '«Reja» dagi suv arizasini ko‘ring.'],
            ['Oyda bir marta', 'Tomizgichlarni idish bilan tekshiring va zaxira nusxa saqlang.'],
            ['Yangi mavsumda', '«Dala ma’lumotlarini tahrirlash» da ekin va ekish sanasini yangilang.'],
          ].map(([when, what]) => el('div', { className: 'dict-row' },
            el('dt', { className: 'dict-term', text: when }), el('dd', { className: 'dict-def', text: what }))))
      ),

      topic('Telefonga qanday o‘rnataman?',
        p('Yuqoridagi tishli g‘ildirak → «Telefonga o‘rnatish» ni bosing. Ilova bosh ekranda belgi bo‘lib turadi va internetsiz ham ochiladi.')
      ),

      topic('Ko‘rinishni o‘zgartirish',
        p('Yuqoridagi tishli g‘ildirak tugmasini bosing va «Klassik» yoki «Shaffof» ni tanlang. Klassik quyoshda aniqroq o‘qiladi. Hisob va yozuvlaringiz o‘zgarmaydi.')
      ),

      topic('Tushunarsiz so‘zlar',
        el('dl', { className: 'dict-list' },
          [
            ['m³ (kub metr)', '1 000 litr suv.'],
            ['mm (millimetr)', 'Suv qatlamining qalinligi. 1 mm — har 1 m² ga 1 litr, 1 gektarga 10 m³.'],
            ['Bug‘lanish (ET)', 'Tuproq va ekin bir kunda havoga chiqaradigan suv. Sug‘orish shuni qaytaradi.'],
            ['Sizot suvi', 'Yer ostidagi suv. Yuza bo‘lsa, paxta suvni shimganidek tuproq uni yuqoriga tortadi.'],
            ['Navbat', 'Navbat bilan sug‘oriladigan dala bo‘lagi.'],
            ['Suv sarfi', 'Tizim bir soatda beradigan suv, m³/soat.'],
            ['Gidromodul rayoni', 'Tuproq va sizot suviga qarab yerlar 9 guruhga bo‘lingan. Har birining suv me’yori har xil.'],
            ['MJ/m²', 'Bir kunda 1 m² yerga tushgan quyosh kuchi. Ko‘p bo‘lsa, suv tez bug‘lanadi.'],
          ].map(([word, meaning]) => el('div', { className: 'dict-row' },
            el('dt', { className: 'dict-term', text: word }), el('dd', { className: 'dict-def', text: meaning }))))
      ),

      topic('Muammo bo‘lsa',
        sub('«Internet yo‘q» deb yozyapti'),
        p('Ilova saqlangan yoki o‘rtacha ob-havo bilan ishlayveradi. Internet kelgach, yuqoridagi aylana strelkali tugmani bosing.'),
        sub('Suv juda ko‘p yoki kam chiqyapti'),
        p('Avval maydon, sizot suvi chuqurligi va suv sarfini tekshiring. Keyin tuproqni qo‘lda ko‘rib, «Tuproqni tekshirdim» ga yozing. Tuproq ho‘l bo‘lsa, ilova aytsa ham sug‘ormang.'),
        sub('Sug‘orishni noto‘g‘ri yozib qo‘ydim'),
        p('«Tarix» bo‘limini oching, o‘sha yozuvni o‘chirib, qaytadan yozing.'),
        sub('Issiqxonam bor'),
        p('Bu ilova faqat ochiq dala uchun. Issiqxonada uning raqamlaridan foydalanmang.')
      )
    )
  );
}
