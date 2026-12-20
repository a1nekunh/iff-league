// Инструкция для новичков: #/guide. Три языка, картинки нарисованы вёрсткой (без файлов).
// Названия кнопок в тексте — в [[ ]], они английские на всех языках: так кнопка подписана на сайте.
// Изменил кнопку на сайте → поправь её и здесь.

const GD_LANG = {en: 'English', ru: 'Русский', tr: 'Türkçe'};
let gdLang = acStore('iff_lang') || ((navigator.language || '').slice(0, 2) in GD_LANG ? navigator.language.slice(0, 2) : 'en');
if (!(gdLang in GD_LANG)) gdLang = 'en';

// Картинки: сайт лиги (красный) и strikersclub.gg (жёлтый). hit — то, на что нажимать
const gdWin = (url, body, sc) => `<div class="gw ${sc ? 'sc' : ''}" aria-hidden="true"><div class="gu"><i></i><i></i><i></i><span>${url}</span></div><div class="gb">${body}</div></div>`;
const GL = 'a1nekunh.github.io/iff-league', GS = 'strikersclub.gg';
const gdRow = (a, b, hit) => `<div class="gr"><span>${a}</span><u class="${hit ? 'hit' : ''}">${b}</u></div>`;
const GD_PIC = {
  signin: () => gdWin(GL, `<div class="gn"><span>Home</span><span>Clubs</span><span>Scrims</span><b class="hit">Sign in</b></div><u class="p">Sign in with Discord</u>`),
  profile: () => gdWin(GL, `<small>Nickname</small><div class="gi">Striker10</div><small>Position</small><div class="gi">Right winger</div><u class="p hit">Create profile</u>`),
  name: () => gdWin(GS + '/match/01a2b3c4…', `<h6>Home <b>5 : 1</b> Away</h6>${['Fresh', 'Striker10', 'Final'].map((n, i) => `<div class="gr"><span class="${i === 1 ? 'hit' : ''}">${n}</span><em>${[1, 3, 0][i]}</em></div>`).join('')}`, 1),
  address: () => gdWin('<mark class="hit">strikersclub.gg/players/123456</mark>', `<h6>Striker10</h6><small>The last 10 matches this player has played.</small>${gdRow('Football', 'View results')}`, 1),
  link: () => gdWin(GL, `<h6>Game profile</h6><div class="gi">https://strikersclub.gg/players/123456</div><u class="p hit">Link profile</u>`),
  apply: () => gdWin(GL, `<h6>Night Owls FC</h6><small>Message to the captain</small><div class="gi">Hi! I play right winger</div><u class="p hit">Send application</u>`),
  club: () => gdWin(GL, `<div class="gk"><svg viewBox="0 0 200 164"><path d="${SHIRT}" fill="#1d4ed8"/><g fill="#0f172a"><path d="M62 20h14v136H62zM93 26h14v130H93zM124 20h14v136h-14z"/></g></svg><div><small>Name</small><div class="gi">Night Owls FC</div></div></div><u class="p hit">Create club</u>`),
  accept: () => gdWin(GL, `<h6>Applications to your club <b class="cnt">1</b></h6><div class="gr"><span>Striker10 · RW</span><span><u class="p hit">Accept</u> <u>Reject</u></span></div>`),
  find: () => gdWin(GL, `<h6>Find a match</h6><u class="p hit">Find opponent</u><small>Searching for an opponent…</small>`),
  chat: () => gdWin(GL, `<h6>Chat</h6><div class="gm">Lobby: iff-night, password: 4821</div><div class="gm me">OK, joining!</div><div class="gr"><div class="gi">Message</div><u class="p hit">Send</u></div>`),
  history: () => gdWin(GS + '/players/123456', `<h6>Striker10</h6>${gdRow('Football · <b class="gwin">WIN</b> · 21:40', 'View results', 1)}${gdRow('Football · LOSS · 20:15', 'View results')}`, 1),
  download: () => gdWin(GS + '/match/01a2b3c4…', `<h6>Home <b>5 : 1</b> Away</h6>${gdRow('Striker10', '3')}<u class="p hit">Download stat report</u>`, 1),
  upload: () => gdWin(GL, `<h6>After the match</h6><u class="p hit">Upload report</u><small>strikers-club-match-01a2b3c4….json</small>`),
  confirm: () => gdWin(GL, `<h6>Night Owls <b>5 : 1</b> Red Foxes</h6><div class="gr"><u class="p hit">Confirm</u><u>Dispute</u></div>`)
};

const GD = {
  en: {
    title: 'How to play scrims', intro: 'Never used the site before? Follow the steps in order. It takes about 5 minutes, and you do it only once.',
    parts: [
      ['For every player', [
        ['signin', 'Sign in', 'Press [[Sign in]] in the menu, then [[Sign in with Discord]]. Discord asks for permission: agree. You come back to the site by yourself.'],
        ['profile', 'Create your player profile', 'Write the same nickname you use in the game, choose your position and press [[Create profile]].'],
        ['name', 'Find yourself on strikersclub.gg', 'Open the results page of any match you played. Its address starts with strikersclub.gg/match/. Click your own name in the table. No link? Ask anyone who played with you: one link works for the whole match.'],
        ['address', 'Copy the address of your page', 'Your page opens with your last 10 matches. Check that the name at the top is yours. Now copy the whole address from the top line of the browser. It looks like strikersclub.gg/players/ and a number.'],
        ['link', 'Paste it on our site', 'Go back to our site and open [[Account]]. Find the “Game profile” box, paste the address and press [[Link profile]]. Now the site knows which goals are yours.'],
        ['apply', 'Join a club', 'Open [[Clubs]], scroll down to “Community clubs”, choose a club and press [[Send application]]. You are in the club when the captain accepts you.']]],
      ['For captains: play a match', [
        ['club', 'Create a club', 'Open [[Account]] and press [[Create a club]]. Write a name, draw a crest or upload your logo, choose the colours of the kit and press [[Create club]].'],
        ['accept', 'Accept players', 'Applications appear in [[Account]]. Press [[Accept]]. At least 3 players of the club must link their game profiles (steps 3–5 above), and these 3 must play in the match.'],
        ['find', 'Find an opponent', 'Open [[Scrims]] in prime time and press [[Find opponent]]. Do not close the page: when a club is found, the match room opens.'],
        ['chat', 'Agree in the chat', 'The chat is shared by both clubs. One captain creates a custom lobby in the game and writes its name and password here. Everybody joins and plays.'],
        ['history', 'Open the match results', 'After the match go to the match room and press [[My match history]]. Your page on strikersclub.gg opens. The newest match is at the top: press [[View results]].'],
        ['download', 'Download the report', 'Scroll down and press [[Download stat report]]. A small file is saved to your “Downloads” folder. Do not open or change it.'],
        ['upload', 'Upload it to our site', 'Go back to the match room, press [[Upload report]] and choose the file that starts with “strikers-club-match”. One captain is enough.'],
        ['confirm', 'The other captain confirms', 'The other captain opens the same room, checks the score and presses [[Confirm]]. The rating and the stats update at once. No answer for 24 hours: the result counts by itself.']]]],
    faq: ['If something went wrong', [
      ['The [[Find opponent]] button does not work', 'Either it is not prime time yet (the hours are written at the top of the Scrims page), or fewer than 3 players of your club have linked their game profiles.'],
      ['“Not enough known players”', 'Fewer than 3 linked players of one of the clubs were in that match. Ask the players to link their game profiles and upload the same file again.'],
      ['“This is not a match report”', 'You chose another file. You need the one that the [[Download stat report]] button saved. Its name starts with “strikers-club-match” and ends with “.json”.'],
      ['“This match was not played after you were paired”', 'This is an old match. Choose the one you played after the site found you an opponent.'],
      ['“This game profile is already linked to another player”', 'Somebody linked your page, maybe by mistake. Write to the IFF staff.'],
      ['I do not see my match', 'strikersclub.gg shows only the last 10 matches of a player. Upload the report right after the game. The other captain can do it too.'],
      ['The opponent does not answer', 'If they write nothing for 10 minutes, press [[Cancel match]] and search again.'],
      ['The score in the report is wrong', 'Do not confirm it. Press [[Dispute]]: the IFF staff will decide.']]]
  },
  ru: {
    title: 'Как играть скримы', intro: 'Впервые на сайте? Просто иди по шагам. Это займёт минут пять, и делать это нужно один раз.',
    parts: [
      ['Для каждого игрока', [
        ['signin', 'Войди на сайт', 'Нажми [[Sign in]] в меню, потом [[Sign in with Discord]]. Discord спросит разрешение — согласись. На сайт ты вернёшься сам.'],
        ['profile', 'Создай профиль игрока', 'Напиши тот же ник, что и в игре, выбери позицию и нажми [[Create profile]].'],
        ['name', 'Найди себя на strikersclub.gg', 'Открой страницу результатов любого матча, в котором ты играл. Её адрес начинается с strikersclub.gg/match/. Нажми в таблице на свой ник. Нет ссылки? Попроси у любого, кто играл с тобой: одна ссылка подходит для всего матча.'],
        ['address', 'Скопируй адрес своей страницы', 'Откроется твоя страница с последними 10 матчами. Проверь, что вверху написан твой ник. Теперь скопируй весь адрес из верхней строки браузера. Он выглядит как strikersclub.gg/players/ и номер.'],
        ['link', 'Вставь его на нашем сайте', 'Вернись на наш сайт и открой [[Account]]. Найди блок «Game profile», вставь адрес и нажми [[Link profile]]. Теперь сайт знает, какие голы твои.'],
        ['apply', 'Вступи в клуб', 'Открой [[Clubs]], прокрути вниз до «Community clubs», выбери клуб и нажми [[Send application]]. Ты в клубе, когда капитан примет заявку.']]],
      ['Для капитанов: как сыграть матч', [
        ['club', 'Создай клуб', 'Открой [[Account]] и нажми [[Create a club]]. Напиши название, нарисуй герб или загрузи свой логотип, выбери цвета формы и нажми [[Create club]].'],
        ['accept', 'Прими игроков', 'Заявки приходят в [[Account]]. Нажми [[Accept]]. Хотя бы 3 игрока клуба должны связать игровой профиль (шаги 3–5 выше), и эти трое должны играть в матче.'],
        ['find', 'Найди соперника', 'Открой [[Scrims]] в прайм-тайм и нажми [[Find opponent]]. Не закрывай страницу: когда клуб найдётся, откроется комната матча.'],
        ['chat', 'Договоритесь в чате', 'Чат общий для двух клубов. Один капитан создаёт в игре своё лобби и пишет сюда его название и пароль. Все заходят и играют.'],
        ['history', 'Открой результаты матча', 'После игры зайди в комнату матча и нажми [[My match history]]. Откроется твоя страница на strikersclub.gg. Последний матч — самый верхний, нажми [[View results]].'],
        ['download', 'Скачай отчёт', 'Прокрути вниз и нажми [[Download stat report]]. Маленький файл сохранится в папку «Загрузки». Открывать и менять его не нужно.'],
        ['upload', 'Загрузи его на наш сайт', 'Вернись в комнату матча, нажми [[Upload report]] и выбери файл, который начинается с «strikers-club-match». Достаточно, чтобы это сделал один капитан.'],
        ['confirm', 'Второй капитан подтверждает', 'Второй капитан открывает ту же комнату, проверяет счёт и нажимает [[Confirm]]. Рейтинг и статистика сразу обновятся. Если он молчит 24 часа, результат засчитается сам.']]]],
    faq: ['Если что-то не получилось', [
      ['Кнопка [[Find opponent]] не нажимается', 'Либо прайм-тайм ещё не начался (часы написаны вверху страницы Scrims), либо игровой профиль связали меньше 3 игроков клуба.'],
      ['«Not enough known players»', 'В матче было меньше 3 связанных игроков одного из клубов. Попроси игроков связать игровой профиль и загрузи тот же файл ещё раз.'],
      ['«This is not a match report»', 'Выбран не тот файл. Нужен тот, который сохранила кнопка [[Download stat report]]. Его имя начинается с «strikers-club-match» и заканчивается на «.json».'],
      ['«This match was not played after you were paired»', 'Это старый матч. Выбери тот, который вы сыграли после того, как сайт нашёл соперника.'],
      ['«This game profile is already linked to another player»', 'Кто-то уже связал твою страницу, возможно по ошибке. Напиши администрации IFF.'],
      ['Я не вижу свой матч', 'strikersclub.gg показывает только последние 10 матчей игрока. Загружай отчёт сразу после игры. Это может сделать и второй капитан.'],
      ['Соперник не отвечает', 'Если он ничего не написал за 10 минут, нажми [[Cancel match]] и ищи снова.'],
      ['В отчёте неправильный счёт', 'Не подтверждай. Нажми [[Dispute]], и решит администрация IFF.']]]
  },
  tr: {
    title: 'Scrim nasıl oynanır', intro: 'Siteyi ilk kez mi kullanıyorsun? Adımları sırayla takip et. Yaklaşık 5 dakika sürer ve yalnızca bir kez yaparsın.',
    parts: [
      ['Her oyuncu için', [
        ['signin', 'Giriş yap', 'Menüde [[Sign in]], sonra [[Sign in with Discord]] düğmesine bas. Discord izin ister, kabul et. Siteye kendiliğinden geri dönersin.'],
        ['profile', 'Oyuncu profilini oluştur', 'Oyundaki takma adını yaz, mevkini seç ve [[Create profile]] düğmesine bas.'],
        ['name', 'strikersclub.gg sitesinde kendini bul', 'Oynadığın herhangi bir maçın sonuç sayfasını aç. Adresi strikersclub.gg/match/ ile başlar. Tabloda kendi adına tıkla. Bağlantın yok mu? Seninle oynayan birinden iste: tek bağlantı tüm maç için geçerlidir.'],
        ['address', 'Sayfanın adresini kopyala', 'Son 10 maçının olduğu sayfan açılır. Üstteki adın senin adın olduğunu kontrol et. Şimdi tarayıcının üst satırındaki adresin tamamını kopyala. strikersclub.gg/players/ ve bir numara şeklindedir.'],
        ['link', 'Sitemize yapıştır', 'Sitemize dön ve [[Account]] sayfasını aç. “Game profile” kutusunu bul, adresi yapıştır ve [[Link profile]] düğmesine bas. Artık site hangi gollerin senin olduğunu bilir.'],
        ['apply', 'Bir kulübe katıl', '[[Clubs]] sayfasını aç, “Community clubs” bölümüne in, bir kulüp seç ve [[Send application]] düğmesine bas. Kaptan kabul edince kulüptesin.']]],
      ['Kaptanlar için: maç oynamak', [
        ['club', 'Kulüp kur', '[[Account]] sayfasını aç ve [[Create a club]] düğmesine bas. İsim yaz, arma çiz ya da kendi logonu yükle, forma renklerini seç ve [[Create club]] düğmesine bas.'],
        ['accept', 'Oyuncuları kabul et', 'Başvurular [[Account]] sayfasında görünür. [[Accept]] düğmesine bas. Kulüpten en az 3 oyuncu oyun profilini bağlamalı (yukarıdaki 3–5. adımlar) ve bu 3 oyuncu maçta oynamalı.'],
        ['find', 'Rakip bul', 'Prime time saatlerinde [[Scrims]] sayfasını aç ve [[Find opponent]] düğmesine bas. Sayfayı kapatma: rakip bulununca maç odası açılır.'],
        ['chat', 'Sohbette anlaşın', 'Sohbet iki kulüp için ortaktır. Bir kaptan oyunda özel lobi kurar, adını ve şifresini buraya yazar. Herkes girer ve oynar.'],
        ['history', 'Maç sonucunu aç', 'Maçtan sonra maç odasına gir ve [[My match history]] düğmesine bas. strikersclub.gg sayfan açılır. En yeni maç en üsttedir: [[View results]] düğmesine bas.'],
        ['download', 'Raporu indir', 'Aşağı in ve [[Download stat report]] düğmesine bas. Küçük bir dosya “İndirilenler” klasörüne kaydedilir. Dosyayı açma ve değiştirme.'],
        ['upload', 'Sitemize yükle', 'Maç odasına dön, [[Upload report]] düğmesine bas ve adı “strikers-club-match” ile başlayan dosyayı seç. Tek kaptanın yapması yeterli.'],
        ['confirm', 'Diğer kaptan onaylar', 'Diğer kaptan aynı odayı açar, skoru kontrol eder ve [[Confirm]] düğmesine basar. Puan ve istatistikler hemen güncellenir. 24 saat cevap gelmezse sonuç kendiliğinden geçerli olur.']]]],
    faq: ['Bir şey ters giderse', [
      ['[[Find opponent]] düğmesi çalışmıyor', 'Ya prime time henüz başlamadı (saatler Scrims sayfasının üstünde yazar) ya da kulübünden 3’ten az oyuncu oyun profilini bağladı.'],
      ['“Not enough known players”', 'Maçta kulüplerden birinin 3’ten az bağlı oyuncusu vardı. Oyunculardan oyun profillerini bağlamalarını iste ve aynı dosyayı tekrar yükle.'],
      ['“This is not a match report”', 'Yanlış dosyayı seçtin. [[Download stat report]] düğmesinin kaydettiği dosya gerekir. Adı “strikers-club-match” ile başlar ve “.json” ile biter.'],
      ['“This match was not played after you were paired”', 'Bu eski bir maç. Site rakip bulduktan sonra oynadığınız maçı seç.'],
      ['“This game profile is already linked to another player”', 'Biri senin sayfanı bağlamış, belki yanlışlıkla. IFF yönetimine yaz.'],
      ['Maçımı göremiyorum', 'strikersclub.gg bir oyuncunun yalnızca son 10 maçını gösterir. Raporu maçtan hemen sonra yükle. Diğer kaptan da yükleyebilir.'],
      ['Rakip cevap vermiyor', '10 dakika boyunca hiçbir şey yazmazsa [[Cancel match]] düğmesine bas ve yeniden ara.'],
      ['Rapordaki skor yanlış', 'Onaylama. [[Dispute]] düğmesine bas: kararı IFF yönetimi verir.']]]
  }
};
const gdText = s => esc(s).replace(/\[\[(.+?)\]\]/g, '<b class="gkey">$1</b>');
function guidePage() {
  const g = GD[gdLang];
  return `<div class="wrap guide" lang="${gdLang}"><section><div class="sh"><h3>${g.title}</h3><div class="edtabs">${Object.entries(GD_LANG).map(([k, v]) => `<button type="button" lang="${k}" class="${k === gdLang ? 'on' : ''}" aria-pressed="${k === gdLang}" data-gl="${k}">${v}</button>`).join('')}</div></div>
    <p class="gintro">${g.intro}</p><p class="acrow">${[...g.parts.map(p => p[0]), g.faq[0]].map((t, i) => `<button class="btn ${i ? 'ghost' : ''}" data-gs="${i}">${t}</button>`).join('')}</p></section>
    ${g.parts.map(([t, steps], i) => `<section id="gs${i}"><div class="sh"><h3>${t}</h3></div><ol class="gsteps">${steps.map(([pic, h, text], n) => `<li class="box"><span class="gno">${n + 1}</span><div><h4>${h}</h4><p>${gdText(text)}</p></div>${GD_PIC[pic]()}</li>`).join('')}</ol></section>`).join('')}
    <section id="gs${g.parts.length}"><div class="sh"><h3>${g.faq[0]}</h3></div>${g.faq[1].map(([q, a]) => `<details class="box scpast"><summary><b>${gdText(q)}</b></summary><p>${gdText(a)}</p></details>`).join('')}</section></div>`;
}
document.addEventListener('click', e => {
  const l = e.target.closest('[data-gl]'), s = e.target.closest('[data-gs]');
  if (l) { gdLang = l.dataset.gl; acStore('iff_lang', gdLang); route(); document.querySelector(`[data-gl="${gdLang}"]`)?.focus({preventScroll: true}); }
  if (s) { const el = $('gs' + s.dataset.gs); FX.sm ? FX.sm.scrollTo(el, true, 'top 130px') : el.scrollIntoView({behavior: RM.matches ? 'auto' : 'smooth'}); }
});
