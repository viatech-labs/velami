const test = require('node:test');
const assert = require('node:assert/strict');
const PG = require('../src/detector.js');
const walk = require('../src/json-walk.js');

const types = (text, opts) => PG.detect(text, opts).map((f) => `${f.type}:${f.value}`);

test('контрольные суммы', () => {
  const c = PG.checks;
  assert.ok(c.luhn('4111111111111111'));
  assert.ok(!c.luhn('4111111111111112'));
  assert.ok(c.ibanValid('IT60X0542811101000000123456'));
  assert.ok(c.ibanValid('DE89370400440532013000'));
  assert.ok(c.ibanValid('GB82WEST12345698765432'));
  assert.ok(!c.ibanValid('IT61X0542811101000000123456'));
  assert.ok(c.cfValid('RSSMRA85T10A562S'));
  assert.ok(!c.cfValid('RSSMRA85T10A562T'));
  assert.ok(c.pivaValid('12345678903'));
  assert.ok(!c.pivaValid('12345678904'));
  assert.ok(c.innValid('7707083893'));
  assert.ok(c.innValid('500100732259'));
  assert.ok(!c.innValid('7707083894'));
  assert.ok(c.snilsValid('11223344595'));
  assert.ok(!c.snilsValid('11223344596'));
});

test('находит типовые данные', () => {
  const found = types([
    'mail: Maria.Rossi@example.com, tel +39 333 123 4567, моб. 8 (916) 123-45-67',
    'карта 4111 1111 1111 1111, IBAN IT60 X054 2811 1010 0000 0123 456',
    'CF RSSMRA85T10A562S, P.IVA 12345678903, ИНН 7707083893, СНИЛС 112-233-445 95',
    'паспорт 4510 123456, сервер 10.0.12.7',
    'ключ sk-proj-Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z и password: Hunter2!x',
  ].join('\n'));
  for (const expected of [
    'EMAIL:Maria.Rossi@example.com', 'PHONE:+39 333 123 4567', 'PHONE:8 (916) 123-45-67',
    'CARD:4111 1111 1111 1111', 'IBAN:IT60 X054 2811 1010 0000 0123 456',
    'CF:RSSMRA85T10A562S', 'PIVA:12345678903', 'INN:7707083893', 'SNILS:112-233-445 95',
    'PASSPORT:4510 123456', 'IP:10.0.12.7',
    'SECRET:sk-proj-Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z', 'SECRET:Hunter2!x',
  ]) assert.ok(found.includes(expected), `нет ${expected} в ${JSON.stringify(found)}`);
});

test('не трогает обычные числа и даты', () => {
  const found = types('Заказ 1234567890123456 от 2026-11-09 на 1 250,00 €, версия 2.4.1, 11 цифр 12345678903 без контекста, ИНН не указан 7707083893?');
  assert.deepEqual(found.filter((f) => !f.startsWith('INN')), []);
});

test('номер с ошибкой в контрольной цифре скрывается, когда подписан или узнаётся по виду', () => {
  /* Опечатка в последнем знаке: суммы не сходятся, но человек написал свой номер. */
  for (const [text, expected] of [
    ['Il mio IBAN è IT60 X054 2811 1010 0000 0123 457.', 'IBAN:IT60 X054 2811 1010 0000 0123 457'],
    ['bonifico su IT60X0542811101000000123457', 'IBAN:IT60X0542811101000000123457'],
    ['iban it60x0542811101000000123457 grazie', 'IBAN:it60x0542811101000000123457'],
    ['IT60 X054 2811 1010 0000 0123 457', 'IBAN:IT60 X054 2811 1010 0000 0123 457'],
    /* Распознавание текста прочитало ноль как букву O. */
    ['IT60 X054 2811 1O10 0000 0123 456', 'IBAN:IT60 X054 2811 1O10 0000 0123 456'],
    ['carta di credito 4111-1111-1111-1112 scad 12/27', 'CARD:4111-1111-1111-1112'],
    ['Оплата картой 4111 1111 1111 1112', 'CARD:4111 1111 1111 1112'],
    ['codice fiscale RSSMRA85T10A562T', 'CF:RSSMRA85T10A562T'],
    ['RSSMRA85T10A562T', 'CF:RSSMRA85T10A562T'],
    ['P.IVA 12345678901', 'PIVA:12345678901'],
    ['Partita IVA: 12345678901', 'PIVA:12345678901'],
    ['ИНН 7707083894', 'INN:7707083894'],
    ['СНИЛС 112-233-445 96', 'SNILS:112-233-445 96'],
    ['112-233-445 96', 'SNILS:112-233-445 96'],
    ['снилс 11223344596', 'SNILS:11223344596'],
  ]) assert.deepEqual(types(text), [expected], text);
});

test('без подписи число с несошедшейся контрольной цифрой остаётся числом', () => {
  for (const text of [
    'Заказ 1234567890123456 оплачен',
    'ordine 4111 1111 1111 1112 spedito',
    'pratica 12345678901 aperta',
    'IT 12345678901',
    'private 12345678901',
    'инновация 7707083894',
    'заявка 7707083894 принята',
    'ho IT20 anni di esperienza nel settore bancario',
    'it60x0542811101000000123457',
    'IT60 anni dopo la fine della guerra mondiale',
  ]) assert.deepEqual(types(text), [], text);
  /* Буквы на месте цифр в codice fiscale: без верной контрольной буквы это может быть слово. */
  assert.deepEqual(types('RSSMRA85T10A5S2T'), []);
});

test('IBAN с ошибкой в сумме обрезается по длине своей страны и не съедает соседний', () => {
  const found = types('IBAN DE89 3704 0044 0532 0130 01 BIC COBADEFFXXX e IT60X0542811101000000123456 ok');
  assert.deepEqual(found, ['IBAN:DE89 3704 0044 0532 0130 01', 'IBAN:IT60X0542811101000000123456']);
});

test('IBAN обрезается по контрольной сумме и не съедает соседний', () => {
  const found = types('IBAN DE89 3704 0044 0532 0130 00 BIC COBADEFFXXX e IT60X0542811101000000123456 ok');
  assert.deepEqual(found, ['IBAN:DE89 3704 0044 0532 0130 00', 'IBAN:IT60X0542811101000000123456']);
});

test('словарь: падежи для русских слов, регистр для латиницы', () => {
  const dictionary = [{ term: 'Петров', type: 'PERSON' }, { term: 'Mario Rossi', type: 'PERSON' }, { term: 'Иван', type: 'PERSON' }];
  const found = types('Пишу Петрову и Петровой, а не Петровскому. MARIO  ROSSI в копии. Иванов не Иван.', { dictionary });
  assert.deepEqual(found, ['PERSON:Петрову', 'PERSON:Петровой', 'PERSON:MARIO  ROSSI', 'PERSON:Иван']);
});

test('маскирование: одинаковые значения дают одну метку, вся цепочка обратима', () => {
  const vault = new PG.Vault();
  const text = 'Напиши a@b.it и копию на A@B.IT, второй адрес c@d.it, карта 4111-1111-1111-1111';
  const r = PG.maskText(text, { vault, commit: true });
  assert.equal(r.text, 'Напиши [[EMAIL_1]] и копию на [[EMAIL_1]], второй адрес [[EMAIL_2]], карта [[CARD_1]]');
  const again = PG.maskText('ещё раз c@d.it и новый e@f.it', { vault, commit: true });
  assert.equal(again.text, 'ещё раз [[EMAIL_2]] и новый [[EMAIL_3]]');
  const back = PG.rehydrate('Ответ для [[EMAIL_2]], [[ EMAIL 1 ]] и [[CARD_1]], [[EMAIL_9]] не знаем', vault.data.byToken);
  assert.equal(back.text, 'Ответ для c@d.it, a@b.it и 4111-1111-1111-1111, [[EMAIL_9]] не знаем');
  assert.equal(back.spans.length, 3);
});

test('метка без скобок из ответа модели возвращается, если она есть в хранилище', () => {
  const vault = new PG.Vault();
  PG.maskText('Firmato: Luca Bianchi, email l.b@example.com', { vault, commit: true, auto: [{ term: 'Luca Bianchi', type: 'PERSON' }] });
  const t = vault.data.byToken;
  assert.equal(PG.rehydrate('Il documento è firmato da PERSON_1.', t).text, 'Il documento è firmato da Luca Bianchi.');
  assert.equal(PG.rehydrate('Firma: [PERSON_1], mail EMAIL_1', t).text, 'Firma: Luca Bianchi, mail l.b@example.com');
  const r = PG.rehydrate('PERSON_7, UTF_8, ERROR_404, xPERSON_1, PERSON_1x, PERSON_12', t);
  assert.equal(r.text, 'PERSON_7, UTF_8, ERROR_404, xPERSON_1, PERSON_1x, PERSON_12');
  assert.equal(r.spans.length, 0);
});

test('предпросмотр без commit не меняет хранилище и нумерует новые значения по порядку', () => {
  const vault = new PG.Vault();
  const r = PG.maskText('x@y.it и z@y.it', { vault, commit: false });
  assert.equal(r.text, '[[EMAIL_1]] и [[EMAIL_2]]');
  assert.equal(vault.size, 0);
});

test('исключения и уже готовые метки', () => {
  const vault = new PG.Vault();
  const r = PG.maskText('a@b.it и c@d.it', { vault, exclusions: ['EMAIL:a@b.it'], commit: true });
  assert.equal(r.text, 'a@b.it и [[EMAIL_1]]');
  const twice = PG.maskText(r.text, { vault, exclusions: ['EMAIL:a@b.it'], commit: true });
  assert.equal(twice.text, r.text);
});

test('словарная метка раскрывается в каноническую форму', () => {
  const vault = new PG.Vault();
  const dictionary = [{ term: 'Петров', type: 'PERSON' }];
  const r = PG.maskText('Позвони Петрову', { vault, dictionary, commit: true });
  assert.equal(r.text, 'Позвони [[PERSON_1]]');
  assert.equal(PG.rehydrate(r.text, vault.data.byToken).text, 'Позвони Петров');
});

test('сторож: ищет только значения из набранного текста', () => {
  const candidates = PG.candidatesFrom(['мой адрес a@b.it']);
  assert.equal(PG.findLeaks('{"q":"привет","n":"4111111111111111"}', { candidates }).leak, false);
  assert.deepEqual(PG.findLeaks('{"typed":"мой адрес A@B.IT"}', { candidates }).types, ['EMAIL']);
  const excluded = PG.candidatesFrom(['a@b.it'], { exclusions: ['EMAIL:a@b.it'] });
  assert.equal(PG.findLeaks('a@b.it', { candidates: excluded }).leak, false);
});

test('известные значения: буквально, в URL-кодировке, по границам слов, не трогая токены', () => {
  const vault = new PG.Vault();
  const typed = 'Я Мария Петрова, почта m.p@example.com, карта 4111 1111 1111 1111';
  const dictionary = [{ term: 'Мария Петрова', type: 'PERSON' }];
  const candidates = PG.candidatesFrom([typed], { dictionary });
  const form = 'prompt=' + encodeURIComponent(typed).replace(/%20/g, '+') + '&token=gAAA4111111111111111xyz&n=Марияшка';
  const r = PG.maskKnown(form, { vault, candidates, commit: true });
  assert.ok(!r.text.includes(encodeURIComponent('m.p@example.com')), r.text);
  assert.ok(r.text.includes(encodeURIComponent('[[EMAIL_1]]')));
  assert.ok(r.text.includes(encodeURIComponent('[[CARD_1]]')));
  assert.ok(r.text.includes(encodeURIComponent('[[PERSON_1]]')));
  assert.ok(r.text.endsWith('&token=gAAA4111111111111111xyz&n=Марияшка'), r.text);
  const json = PG.maskKnown('{"t":"' + typed + '"}', { vault, candidates, commit: true });
  assert.equal(json.text, '{"t":"Я [[PERSON_1]], почта [[EMAIL_1]], карта [[CARD_1]]"}');
});

test('известные значения: экранирование Markdown и HTML, неразрывные пробелы, переносы строк', () => {
  const typed = 'Я Анна Сергеевна Миронова, почта anna.mironova@example.com, телефон +7 916 123-45-67, фирма Rossi & Figli, '
    + 'IBAN IT60 X054 2811 1010 0000 0123 456, ключ sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd';
  const dictionary = [{ term: 'Анна Сергеевна Миронова', type: 'PERSON' }, { term: 'Rossi & Figli', type: 'ORG' }];
  const candidates = PG.candidatesFrom([typed], { dictionary });
  const mask = (text) => PG.maskKnown(text, { vault: new PG.Vault(), candidates, commit: true }).text;
  const clean = (text, ...gone) => {
    const out = mask(text);
    for (const g of gone) assert.ok(!out.includes(g), `осталось «${g}»: ${out}`);
    return out;
  };

  /* Так сайт сохраняет редактируемый блок ответа: Markdown с обратной чертой перед знаками. */
  assert.equal(mask('Пишу с anna.mironova\\@example.com.'), 'Пишу с [[EMAIL_1]].');
  assert.equal(mask('{"content":"почта anna.mironova\\\\@example.com, тел. \\\\+7 916 123\\\\-45\\\\-67"}'), '{"content":"почта [[EMAIL_1]], тел. [[PHONE_1]]"}');
  clean('ключ sk\\-proj\\-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd', 'AbCdEfGh');
  clean('anna\\.mironova\\@example\\.com', 'mironova', 'example');

  /* HTML: именованные и числовые сущности, в любом регистре шестнадцатеричных цифр. */
  for (const amp of ['&amp;', '&#38;', '&#x26;', '&#X26;', '&#038;']) clean(`<p>Rossi ${amp} Figli</p>`, 'Rossi', 'Figli');
  clean('Anna.Mironova&#64;Example.com', 'Mironova', 'Example');
  clean('anna.mironova&#x40;example&#46;com', 'mironova', 'example');
  clean('тел. &#43;7 916 123&#45;45&#45;67', '916', '123');

  /* Пробел между словами значения: неразрывный, сущность, перенос строки, перенос Markdown. */
  for (const sp of ['\u00a0', '&nbsp;', '&#160;', '&#xa0;', '\n', '\r\n', '\\\n', '  ', '&#x20;']) {
    clean(`Анна${sp}Сергеевна${sp}Миронова`, 'Анна', 'Миронова');
    clean(`IT60${sp}X054${sp}2811${sp}1010${sp}0000${sp}0123${sp}456`, 'X054', '2811');
  }

  /* Границы слов сохраняются и в терпимом режиме: кусок другого слова значением не считается. */
  const inside = 'xanna.mironova\\@example.community и Rossi &amp; Figlio';
  assert.equal(mask(inside), inside);
  /* Сами метки и чужой текст не меняются. */
  const plain = 'Напиши \\[\\[EMAIL\\_1\\]\\] и [[PERSON_1]] &amp; &nbsp; \\- конец';
  assert.equal(mask(plain), plain);
  /* Сторож видит то же самое. */
  assert.deepEqual(PG.findLeaks('{"c":"anna.mironova\\\\@example.com"}', { candidates }).types, ['EMAIL']);
  assert.equal(PG.findLeaks('{"c":"anna.mironov\\\\@example.com"}', { candidates }).leak, false);
});

test('известные значения: большой текст без знаков экранирования проверяется с прежней скоростью', () => {
  const typed = Array.from({ length: 400 }, (_, i) => `user${i}@example.com`).join(', ');
  const candidates = PG.candidatesFrom([typed]);
  const big = 'слово за словом, строка за строкой\n'.repeat(8000);
  const t = process.hrtime.bigint();
  assert.equal(PG.findLeaks(big, { candidates }).leak, false);
  assert.equal(PG.findLeaks(big + 'user7\\@example.com', { candidates }).leak, true);
  assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 1500, 'проверка большого текста стала медленной');
});

test('служебные base64-токены не принимаются за IBAN и карты', () => {
  const token = 'gAAAAABq8X-lLZR41tnIOD_mOYqo5icZntaX5K9nVIsHvXZro4eiJ2mETPYHKHz00VJcwM4XThtaXZSjaTm8DbSvYfiwzLg2JB0k1g7nXWqzThHjdXU8VkX92QdGfTO7WUQA';
  assert.deepEqual(types(token + ' DE89370400440532013000x-' + 'a_4111111111111111 v1.4111111111111111.2'), []);
});

test('обход JSON пропускает идентификаторы и служебные поля', () => {
  const body = {
    action: 'next',
    conversation_id: '9b1c-4111111111111111',
    messages: [{ id: 'abc', author: { role: 'user' }, content: { content_type: 'text', parts: ['почта a@b.it'] } }],
    model: 'gpt-x',
  };
  const refs = walk.collect(body);
  assert.deepEqual(refs.map((r) => r.holder[r.k]), ['почта a@b.it']);
  assert.ok(walk.isUserText(refs[0]));
});

test('адреса с типом улицы и номером дома, на трёх языках', () => {
  const addr = (t) => PG.detect(t).filter((f) => f.type === 'ADDRESS').map((f) => f.value);
  assert.deepEqual(addr('Адрес: 620014, г. Екатеринбург, ул. Малышева, д. 51, кв. 17. Звоните.'), ['620014, г. Екатеринбург, ул. Малышева, д. 51, кв. 17']);
  assert.deepEqual(addr('Санкт-Петербург, Невский проспект, 28, кв. 5.'), ['Санкт-Петербург, Невский проспект, 28, кв. 5']);
  assert.deepEqual(addr('Giulia abita in Via Indipendenza 18, 40121 Bologna, interno 6.'), ['Via Indipendenza 18, 40121 Bologna, interno 6']);
  assert.deepEqual(addr('Spedire a Corso Vittorio Emanuele II 45, 20122 Milano (MI).'), ['Corso Vittorio Emanuele II 45, 20122 Milano (MI)']);
  assert.deepEqual(addr('Ship to 1420 Maple Avenue, Apt 3B, Springfield, IL 62704.'), ['1420 Maple Avenue, Apt 3B, Springfield, IL 62704']);
  assert.deepEqual(addr('He lives at 221B Baker Street, London NW1 6XE.'), ['221B Baker Street, London NW1 6XE']);
  for (const t of [
    'В 2024 году улица стала шире, дом 5 этажей.',
    'Ho pagato via bonifico 300 euro.',
    'Il corso di 12 ore inizia lunedì.',
    'Collegato via USB 2 e via Vercel Dashboard',
    'via SumSub.\n4. Verifica',
    'Read chapter 12 Main Points today.',
  ]) assert.deepEqual(addr(t), [], t);
});

test('варианты имени из находки модели: отчество и инициалы, без одной фамилии', () => {
  assert.deepEqual(PG.nameVariants('Олег Викторович Мельников'), ['Олег Викторович', 'О. В. Мельников', 'О.В. Мельников', 'Мельников О. В.', 'Мельников О.В.']);
  assert.deepEqual(PG.nameVariants('Тихонов Максим Игоревич').slice(0, 2), ['Максим Игоревич', 'М. И. Тихонов']);
  assert.deepEqual(PG.nameVariants('Francesca Moretti'), ['F. Moretti']);
  assert.deepEqual(PG.nameVariants('Ахмед'), []);
  assert.deepEqual(PG.nameVariants('К. А. Белов'), []);
  assert.deepEqual(PG.nameVariants('Иван Петров Сидоров'), []);
});

test('находка модели в косвенном падеже ловит другие падежи', () => {
  const found = 'Ивану Сергеевичу Кузнецову';
  const auto = [found, ...PG.nameVariants(found)].map((term) => ({ term, type: 'PERSON', score: 0.9 }));
  assert.deepEqual(
    types('Иван Сергеевич Кузнецов пришёл. Кузнецов И. С. подписал. Иван Сергеевич ушёл.', { auto }),
    ['PERSON:Иван Сергеевич Кузнецов', 'PERSON:Кузнецов И. С.', 'PERSON:Иван Сергеевич'],
  );
  const inflected = [{ term: 'Анне Мироновой', type: 'PERSON', score: 0.9 }];
  assert.deepEqual(types('Анна Миронова', { auto: inflected }), ['PERSON:Анна Миронова']);
  assert.deepEqual(types('Анна Миронова', { dictionary: inflected }), []);
});

test('русские ФИО по отчеству и инициалам, без глагола в начале предложения', () => {
  const people = (t) => PG.detect(t).filter((f) => f.type === 'PERSON').map((f) => f.value);
  assert.deepEqual(people('Передай Ахмедову Руслану Тимуровичу привет. Подпись: Ахмедов Р. Т.'), ['Ахмедову Руслану Тимуровичу', 'Ахмедов Р. Т.']);
  assert.deepEqual(people('Передай Руслану Тимуровичу привет.'), ['Руслану Тимуровичу']);
  assert.deepEqual(people('Спасибо, Елена Петровна! Ольга Ильинична тоже придёт.'), ['Елена Петровна', 'Ольга Ильинична']);
  assert.deepEqual(people('Передал И. О. Петрову бумаги, Шевчук А. В. подписал.'), ['И. О. Петрову', 'Шевчук А. В.']);
  for (const t of ['Москва и Санкт-Петербург, Россия.', 'См. гл. 5, Т. 2 издания.', 'США и ЕС подписали.']) assert.deepEqual(people(t), [], t);
});

test('дата рождения, госномер, полис ОМС, документы: только по формату и контексту', () => {
  const kinds = (t) => PG.detect(t).map((f) => `${f.type}:${f.value}`);
  assert.deepEqual(kinds('Дата рождения: 12.03.1985, город Москва.'), ['DOB:12.03.1985']);
  assert.deepEqual(kinds('Родился 5 марта 1990 г. в Казани.'), ['DOB:5 марта 1990 г.']);
  assert.deepEqual(kinds('Nato a Roma il 12/03/1985.'), ['DOB:12/03/1985']);
  assert.deepEqual(kinds('Date of birth: March 12, 1985'), ['DOB:March 12, 1985']);
  assert.deepEqual(kinds('Встреча 12.03.2026 в 10:00, дедлайн 15.04.2026.'), []);
  assert.deepEqual(kinds('Дата рождения 31.02.2090'), []);
  assert.deepEqual(kinds('Моя машина А123ВС77.'), ['PLATE:А123ВС77']);
  assert.deepEqual(kinds('La mia auto targata AB 123 CD'), ['PLATE:AB 123 CD']);
  assert.deepEqual(kinds('Codice prodotto AB123CD in magazzino'), []);
  assert.deepEqual(kinds('Полис ОМС 1234 5678 9012 3456'), ['OMS:1234 5678 9012 3456']);
  assert.deepEqual(kinds('Carta d’identità CA12345AB'), ['IDDOC:CA12345AB']);
  assert.deepEqual(kinds('passaporto YA1234567, загранпаспорт 75 1234567'), ['PASSPORT:YA1234567', 'PASSPORT:75 1234567']);
  assert.deepEqual(kinds('Ordine n. AB12345CD spedito'), []);
  const a = PG.detect('госномер А123ВС77')[0];
  const b = PG.detect('госномер A123BC77')[0];
  assert.equal(a.id, b.id, 'кириллица и латиница в госномере дают одну метку');
});

test('организации по организационно-правовой форме на трёх языках, без союзов и вводных слов', () => {
  const orgs = (t, o) => PG.detect(t, o).filter((f) => f.type === 'ORG').map((f) => f.value);
  assert.deepEqual(orgs('Договор с ООО «Ромашка» и ПАО Сбербанк подписан.'), ['ООО «Ромашка»', 'ПАО Сбербанк']);
  assert.deepEqual(orgs('Поставщик: АО "Газпром нефть", Банк «Открытие», Группа компаний «Самолёт».'), ['АО "Газпром нефть"', 'Банк «Открытие»', 'Группа компаний «Самолёт»']);
  assert.deepEqual(orgs('Fattura a Rossi S.r.l. e a Bianchi & Figli S.n.c., sede a Milano.'), ['Rossi S.r.l.', 'Bianchi & Figli S.n.c.']);
  assert.deepEqual(orgs('La ditta Alfa Trading S.p.A., lo Studio Legale Moretti e i F.lli Neri.'), ['Alfa Trading S.p.A.', 'Studio Legale Moretti', 'F.lli Neri']);
  assert.deepEqual(orgs('Contract with Acme Holdings Ltd and Globex Corp. signed by Deloitte LLP.'), ['Acme Holdings Ltd', 'Globex Corp.', 'Deloitte LLP']);
  assert.deepEqual(orgs('Mueller GmbH & Co. KG, Nordic Oy, Société Générale S.A.'), ['Mueller GmbH & Co. KG', 'Nordic Oy', 'Société Générale S.A.']);
  assert.deepEqual(orgs('Spettabile Rossi S.r.l., in allegato la fattura. Yesterday Acme Ltd announced results.'), ['Rossi S.r.l.', 'Acme Ltd']);
  for (const t of ['Hotel Spa e centro benessere.', 'Я работаю в ООО и ИП одновременно.', 'Il sas è un software statistico.', 'Siamo arrivati al Polo Nord.']) {
    assert.deepEqual(orgs(t), [], t);
  }
  assert.deepEqual(orgs('Cliente\tRossi S.r.l.\tImporto'), ['Rossi S.r.l.'], 'табуляция отделяет соседнюю ячейку');
  assert.deepEqual(orgs('Договор с ООО «Ромашка» и Rossi S.r.l.', { orgs: false }), [], 'выключатель orgs');
  const a = PG.detect('ООО «Ромашка»')[0];
  const b = PG.detect('ООО "Ромашка"')[0];
  assert.equal(a.type, 'ORG');
  assert.equal(a.id, b.id, 'вид кавычек не меняет метку');
  const auto = [{ term: 'Сбербанк', type: 'ORG', score: 0.9 }];
  assert.deepEqual(orgs('Счёт в Сбербанке открыт.', { auto }), ['Сбербанке']);
  assert.deepEqual(orgs('Счёт в Сбербанке открыт.', { auto, orgs: false }), [], 'без orgs находки модели ORG не применяются');
});

test('словарь колонок таблицы: одна метка на значение в любом регистре, источник column', () => {
  const dictionary = [
    { term: 'Rossi S.r.l.', type: 'ORG', column: true },
    { term: 'Alfa Trading', type: 'ORG', column: true },
    { term: 'Nord Ovest', type: 'CUSTOM', column: true },
    { term: 'ООО «Ромашка»', type: 'ORG', column: true },
  ];
  const text = 'Cliente\tReparto\nRossi S.r.l.\tNord Ovest\nAlfa Trading\tNord Ovest\nROSSI S.R.L.\tCentro\nRiordino Alfa Trading a marzo. Платёж от ООО "Ромашка".';
  const vault = new PG.Vault();
  const r = PG.maskText(text, { vault, dictionary, commit: true });
  assert.equal(r.text, 'Cliente\tReparto\n[[ORG_1]]\t[[CUSTOM_1]]\n[[ORG_2]]\t[[CUSTOM_1]]\n[[ORG_1]]\tCentro\nRiordino [[ORG_2]] a marzo. Платёж от [[ORG_3]].');
  assert.ok(r.findings.every((f) => f.source === 'column'));
  assert.equal(PG.detect('ООО «Ромашка»')[0].id, r.findings.at(-1).id, 'правило и колонка дают одну метку');
  assert.equal(vault.data.byToken['[[ORG_1]]'], 'Rossi S.r.l.', 'в хранилище каноническая форма из колонки');
  assert.equal(PG.maskText('Nota per Rossi S.r.l.', { vault, dictionary: [], commit: false }).text, 'Nota per [[ORG_1]]', 'правило формы в другом тексте даёт ту же метку, что колонка');
});

test('словарь на тысячи терминов и длинная таблица: поиск по указателю слов остаётся быстрым', () => {
  const dictionary = [];
  for (let i = 0; i < 3000; i++) dictionary.push({ term: `Società Numero ${i} S.r.l.`, type: 'ORG', column: true });
  const rows = [];
  for (let i = 0; i < 3000; i++) rows.push(`Società Numero ${i} S.r.l.\tNord\t${i * 10}`);
  const text = rows.join('\n');
  PG.detect(text, { dictionary });
  const t0 = performance.now();
  const found = PG.detect(text, { dictionary });
  const ms = performance.now() - t0;
  assert.equal(found.length, 3000);
  assert.ok(found.every((f) => f.source === 'column'), 'значение колонки важнее общего правила формы');
  assert.ok(ms < 1500, 'второй проход ' + Math.round(ms) + ' мс');
  /* Общее начало у всех терминов: «ООО «Фирма …»» в 3000 строк, в тексте термин в других кавычках. */
  const ru = [];
  for (let i = 0; i < 3000; i++) ru.push({ term: `ООО «Фирма ${i}»`, type: 'ORG', column: true });
  const ruText = ru.map((d, i) => `${d.term}\tМосква\t${i}`).join('\n') + '\nПлатёж от ООО "Фирма 7" получен.';
  PG.detect(ruText, { dictionary: ru });
  const t1 = performance.now();
  const ruFound = PG.detect(ruText, { dictionary: ru });
  const ruMs = performance.now() - t1;
  assert.equal(ruFound.length, 3001);
  assert.equal(ruFound.at(-1).value, 'ООО "Фирма 7"');
  assert.equal(ruFound.at(-1).source, 'column');
  assert.equal(ruFound.at(-1).id, ruFound[7].id, 'кавычки не меняют метку');
  assert.ok(ruMs < 1500, 'русский проход ' + Math.round(ruMs) + ' мс');
});
