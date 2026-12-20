// Аккаунты: вход через Discord, профиль, свои клубы с формой и гербом, заявки в клуб.
// База — ../online/accounts.sql (функции iff_*). Здесь только показ: все проверки на сервере.
// Подключается до основного скрипта index.html и берёт из него $, esc, toast, route, SUPABASE_URL, SUPABASE_KEY, CODE, ME.
// Вступить в клуб можно только по заявке, которую принял капитан, — кнопки «Join» нет и функции для неё в базе нет.

const AC = {
  on: false,     // вход через Discord включён в Supabase
  db: false,     // accounts.sql установлен
  st: null,      // ответ iff_state: {me, max, clubs}
  ses: null,     // {access, refresh, exp} — вошедший пользователь
  msg: ''        // набранный текст заявки переживает перерисовку
};
const AC_POS = {'': 'Any position', GK: 'Goalkeeper', CB: 'Centre-back', LB: 'Left-back', RB: 'Right-back', CM: 'Midfielder', LW: 'Left winger', RW: 'Right winger', ST: 'Striker'};

// ---------- вход (PKCE, без библиотеки) ----------
const acStore = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* хранилище закрыто — вход не переживёт перезагрузку */ } return null; };
const acB64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const acRead = () => { try { return JSON.parse(acStore('iff_auth') || 'null'); } catch (e) { return null; } };
function acSave(j) {
  AC.ses = j ? {access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000} : null;
  acStore('iff_auth', AC.ses ? JSON.stringify(AC.ses) : null);
}
async function acAuth(path, body, token) {
  const r = await fetch(SUPABASE_URL + '/auth/v1/' + path, {method: 'POST',
    headers: {apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token ? {Authorization: 'Bearer ' + token} : {})}, body: JSON.stringify(body || {})});
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(j?.msg || j?.error_description || j?.message || 'Sign-in failed'), {status: r.status});
  return j;
}
async function acSignIn() {
  const v = acB64(crypto.getRandomValues(new Uint8Array(48)));
  const c = acB64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  acStore('iff_pkce', JSON.stringify({v, back: location.hash}));
  location.href = SUPABASE_URL + '/auth/v1/authorize?' + new URLSearchParams({provider: 'discord', redirect_to: location.origin + location.pathname, code_challenge: c, code_challenge_method: 's256'});
}
// Возврат из Discord: ?code=… меняем на сессию и сразу убираем из адреса
async function acReturn() {
  const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.replace(/^#/, ''));
  const code = q.get('code'), bad = q.get('error_description') || q.get('error') || (h.has('error') ? h.get('error_description') || h.get('error') : '');
  if (!code && !bad) return;
  let p = null; try { p = JSON.parse(acStore('iff_pkce') || 'null'); } catch (e) { /* битая запись */ }
  acStore('iff_pkce', null);
  history.replaceState(null, '', location.pathname + (p?.back || '#/my'));
  if (bad) return toast(bad, true);
  if (!p?.v) return toast('Sign-in expired. Please try again', true);
  try { acSave(await acAuth('token?grant_type=pkce', {auth_code: code, code_verifier: p.v})); }
  catch (e) { toast(e.message, true); }
}
// Действующий токен. Обновляет одна вкладка за раз: старый refresh-токен второй раз не сработает
async function acToken(force) {
  AC.ses = acRead();
  if (!AC.ses) return null;
  const old = AC.ses.access, fresh = () => AC.ses && AC.ses.exp - Date.now() > 60000 && !(force && AC.ses.access === old);
  if (fresh()) return AC.ses.access;
  const go = async () => {
    AC.ses = acRead();
    if (!AC.ses || fresh()) return;
    try { acSave(await acAuth('token?grant_type=refresh_token', {refresh_token: AC.ses.refresh})); }
    catch (e) { if (e.status >= 400 && e.status < 500 && e.status !== 429) acSave(null); else throw e; }
  };
  await (navigator.locks ? navigator.locks.request('iff_auth', go) : go());
  return AC.ses?.access || null;
}
async function acSignOut() {
  const t = AC.ses?.access;
  acSave(null);
  if (t) acAuth('logout?scope=local', {}, t).catch(() => {});
  await loadAccounts(); await loadScrims();
}
async function acRpc(fn, args, again) {
  const t = await acToken(again);
  const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + fn, {method: 'POST',
    headers: {apikey: SUPABASE_KEY, Authorization: 'Bearer ' + (t || SUPABASE_KEY), 'Content-Type': 'application/json'}, body: JSON.stringify(args || {})});
  if (r.status === 401 && t && !again) return acRpc(fn, args, true);
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(j?.message || 'Database answered ' + r.status), {status: r.status});
  return j;
}
let acBoot = null;
async function loadAccounts() {
  await (acBoot ||= acReturn());
  try {
    if (!AC.on) {
      const r = await fetch(SUPABASE_URL + '/auth/v1/settings', {headers: {apikey: SUPABASE_KEY}});
      if (r.ok) AC.on = !!(await r.json()).external?.discord;
    }
    if (AC.on) { AC.st = await acRpc('iff_state'); AC.db = true; await acLogos(); }
  } catch (e) { if (e.status === 404) AC.db = false; /* сеть моргнула — остаёмся на прежних данных */ }
  acNav();
}
// Логотипы клубов: id → {ver, data}; просим только новые
const LOGOS = new Map();
async function acLogos() {
  const need = (AC.st?.clubs || []).filter(c => c.logo && LOGOS.get(c.id)?.ver !== c.logo).map(c => c.id);
  try {
    for (let i = 0; i < need.length; i += 20)
      for (const l of await acRpc('iff_get_logos', {p_clubs: need.slice(i, i + 20)})) if (/^[A-Za-z0-9+/]+=*$/.test(l.data)) LOGOS.set(l.club, l);
  } catch (e) { /* без логотипа покажем нарисованный герб */ }
}
// Картинку с устройства вписываем в квадрат 200×200 без обрезки: заодно пропадают EXIF и всё лишнее
async function acPicture(file) {
  if (file.size > 15e6) throw new Error('The picture is too big: 15 MB at most');
  let b; try { b = await createImageBitmap(file); } catch (e) { throw new Error('Cannot read this picture. Use PNG, JPG or WebP'); }
  const N = 200, k = Math.min(N / b.width, N / b.height), cv = document.createElement('canvas'), g = cv.getContext('2d');
  // большие снимки уменьшаем в два раза за шаг — так чётче
  let src = b, w = b.width, h = b.height;
  while (Math.max(w, h) > N * 4) {
    const t = document.createElement('canvas'); w = t.width = Math.max(1, w >> 1); h = t.height = Math.max(1, h >> 1);
    t.getContext('2d').drawImage(src, 0, 0, w, h); src = t;
  }
  cv.width = cv.height = N; g.imageSmoothingQuality = 'high';
  g.drawImage(src, (N - b.width * k) / 2, (N - b.height * k) / 2, b.width * k, b.height * k);
  return cv.toDataURL('image/png').split(',')[1];
}
const acMe = () => AC.ses ? AC.st?.me : null;
const acReady = () => AC.on && AC.db;
const acClub = id => AC.st?.clubs.find(c => c.id === +id);
const acSig = () => JSON.stringify([AC.on, AC.db, AC.st, !!AC.ses, LOGOS.size]);
function acNav() {
  const a = $('nav').querySelector('[data-r="my"]'), n = acMe()?.inbox?.length || 0;
  if (a) a.hidden = !acReady();   // пока вход не включён, пункта в меню нет
  if (a) a.innerHTML = (AC.ses ? 'Account' : 'Sign in') + (n ? ` <b class="cnt">${n}</b>` : '');
}

// ---------- герб и форма (SVG) ----------
const PATS = {solid: 'Plain', stripes: 'Stripes', pinstripes: 'Pinstripes', hoops: 'Hoops', halves: 'Halves', sash: 'Sash', chevron: 'Chevron', band: 'Chest band', center: 'Centre stripe', yoke: 'Shoulders', checks: 'Checks', diagonal: 'Diagonal'};
const SHAPES = {shield: ['Shield', 'M6 8Q50 20 94 8V58Q92 92 50 108Q8 92 6 58Z'], round: ['Circle', 'M50 5A50 50 0 1 1 49.9 5Z'], diamond: ['Diamond', 'M50 2L96 55L50 108L4 55Z'], hex: ['Hexagon', 'M50 3L95 28V82L50 107L5 82V28Z']};
const COLLARS = {crew: 'Round', v: 'V-neck', polo: 'Polo'};
const KITS = {home: 'Home', away: 'Away', gk: 'Goalkeeper'};
const hex = (c, d = '#888888') => /^#[0-9a-f]{6}$/i.test(c) ? c : d;
let acUid = 0;
// Рисунок на поле 200×160 цветом c
function patShapes(p, c) {
  const r = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`, g = s => `<g fill="${c}">${s}</g>`, seq = (n, f) => Array.from({length: n}, (_, i) => f(i)).join('');
  switch (p) {
    case 'stripes': return g(seq(5, i => r(10 + i * 40, 0, 20, 170)));
    case 'pinstripes': return g(seq(17, i => r(4 + i * 12, 0, 2, 170)));
    case 'hoops': return g(seq(4, i => r(0, 18 + i * 40, 200, 20)));
    case 'halves': return g(r(100, 0, 100, 170));
    case 'sash': return g('<path d="M40 0H78L166 170H128Z"/>');
    case 'chevron': return g('<path d="M0 34L100 92L200 34V62L100 120L0 62Z"/>');
    case 'band': return g(r(0, 66, 200, 30));
    case 'center': return g(r(82, 0, 36, 170));
    case 'yoke': return g('<path d="M0 0H200V50Q100 74 0 50Z"/>');
    case 'checks': return g(seq(40, i => (i % 8 + (i >> 3)) % 2 ? r(i % 8 * 25, (i >> 3) * 34, 25, 34) : ''));
    case 'diagonal': return g(seq(7, i => `<path d="M${-60 + i * 48} 0h22l-70 170h-22z"/>`));
    default: return '';
  }
}
function crestSvg(c, cls = '') {
  const own = c.pic !== undefined ? c.pic : c.logo && LOGOS.get(c.id)?.data;   // pic — ещё не сохранённый логотип в редакторе
  if (own) return `<svg class="crest ${cls}" viewBox="0 0 100 110" role="img" aria-label="${esc(c.name || 'Club')} logo"><image href="data:image/png;base64,${own}" y="5" width="100" height="100"/></svg>`;
  const x = c.design?.crest || {}, id = 'ac' + ++acUid, d = (SHAPES[x.shape] || SHAPES.shield)[1], t = c.tag || '';
  return `<svg class="crest ${cls}" viewBox="0 0 100 110" role="img" aria-label="${esc(c.name || 'Club')} crest"><clipPath id="${id}"><path d="${d}"/></clipPath>
    <g clip-path="url(#${id})"><rect width="100" height="110" fill="${hex(x.c1)}"/><g transform="scale(.5 .6875)">${patShapes(x.pat, hex(x.c2))}</g></g>
    <path d="${d}" fill="none" stroke="${hex(x.c3)}" stroke-width="4"/>
    <text x="50" y="${t.length > 3 ? 66 : 69}" text-anchor="middle" font-size="${[0, 44, 40, 34, 26][t.length] || 26}" font-weight="700" fill="${hex(x.c3)}" stroke="${hex(x.c1)}" stroke-width="5" paint-order="stroke" stroke-linejoin="round">${esc(t)}</text></svg>`;
}
const SHIRT = 'M70 14L52 20L12 46L26 80L50 68V150Q100 158 150 150V68L174 80L188 46L148 20L130 14Q100 34 70 14Z';
// o: {back, name, num, only} — вид сзади с именем и номером; only — одна футболка
function kitSvg(c, k, o = {}) {
  const x = c.design?.[k] || {}, id = 'ac' + ++acUid, c1 = hex(x.c1), c2 = hex(x.c2), c3 = hex(x.c3);
  const txt = (y, s, t, w) => `<text x="100" y="${y}" text-anchor="middle" font-size="${s}" font-weight="700" fill="${c3}" stroke="${c1}" stroke-width="${s > 30 ? 5 : 3}" paint-order="stroke" stroke-linejoin="round"${t.length * s * .5 > w ? ` textLength="${w}" lengthAdjust="spacingAndGlyphs"` : ''}>${esc(t)}</text>`;
  const neck = o.back ? `<path d="M70 14Q100 26 130 14" fill="none" stroke="${c3}" stroke-width="6"/>`
    : x.collar === 'v' ? `<path d="M70 14L100 46L130 14Q100 22 70 14Z" fill="#0b0c10"/><path d="M70 14L100 46L130 14" fill="none" stroke="${c3}" stroke-width="6"/>`
    : x.collar === 'polo' ? `<path d="M70 14Q100 22 130 14L100 40Z" fill="#0b0c10"/><path d="M70 12L64 30L84 42L100 32L116 42L136 30L130 12L100 32Z" fill="${c3}"/>`
    : `<path d="M70 14Q100 34 130 14Q100 20 70 14Z" fill="#0b0c10"/><path d="M70 14Q100 36 130 14" fill="none" stroke="${c3}" stroke-width="6"/>`;
  const mid = o.back ? (o.name ? txt(56, 15, o.name.toUpperCase(), 84) : '') + (o.num ? txt(122, 62, String(o.num), 90) : '')
    : (c.design?.sponsor ? txt(98, 18, c.design.sponsor.toUpperCase(), 88) : '') + `<g transform="translate(118 46) scale(.2)">${crestSvg(c).replace('<svg ', '<svg width="100" height="110" ')}</g>`;
  const low = o.only ? '' : `<path d="M54 158H146L153 212L106 215L100 186L94 215L47 212Z" fill="${hex(x.shorts)}" stroke="rgba(255,255,255,.28)"/><path d="M54 158H146L147 165H53Z" fill="rgba(0,0,0,.16)"/>
    ${[60, 116].map(s => `<rect x="${s}" y="224" width="24" height="42" rx="4" fill="${hex(x.socks)}" stroke="rgba(255,255,255,.28)"/><rect x="${s}" y="228" width="24" height="6" fill="${c3}"/>`).join('')}`;
  return `<svg class="kit" viewBox="0 0 200 ${o.only ? 164 : 270}" role="img" aria-label="${esc(KITS[k])} kit${o.back ? ', back' : ''}"><clipPath id="${id}"><path d="${SHIRT}"/></clipPath>
    <g clip-path="url(#${id})"><rect width="200" height="170" fill="${c1}"/>${patShapes(x.pat, c2)}
      <path d="M12 46L26 80M188 46L174 80" stroke="${c3}" stroke-width="10"/>
      <path d="M50 68L58 40M150 68L142 40" stroke="rgba(0,0,0,.22)" stroke-width="2"/><path d="M50 60V156H64Q54 110 50 60ZM150 60V156H136Q146 110 150 60Z" fill="rgba(0,0,0,.16)"/></g>
    <path d="${SHIRT}" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1.5"/>${neck}${mid}${low}</svg>`;
}

// ---------- страницы ----------
const acAva = p => `<span class="dava">${esc([...(p.nick || '?')][0].toUpperCase())}${/^https:\/\/cdn\.discordapp\.com\//.test(p.avatar || '') ? `<img src="${esc(p.avatar)}" alt="" onerror="this.remove()">` : ''}</span>`;
const acBtn = (act, label, cls = '', data = '') => `<button class="btn ${cls}" data-ac="${act}" ${data}>${label}</button>`;
const acSoon = `<div class="soon">Sign-in with Discord opens soon. You will be able to create a club, design its kits and apply to other clubs here.</div>`;
const acIn = () => acBtn('in', 'Sign in with Discord');
const acWhen = t => new Date(t).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});

function acClubCard(c) {
  const cap = c.players.find(p => p.role === 'captain'), full = c.players.length >= AC.st.max;
  return `<a class="club fc" href="#/fc/${c.id}" style="--c1:${hex(c.design.home?.c1)};--c2:${hex(c.design.home?.c2)};--tc:${hex(c.design.home?.c1)}">
    <div class="top">${crestSvg(c, 'md')}<div class="nm"><h4>${esc(c.name)}</h4><div class="cap">${esc(cap?.nick || '')} · captain</div></div>${kitSvg(c, 'home', {only: 1})}</div>
    <div class="nums"><div><b>${c.players.length} / ${AC.st.max}</b><span>Players</span></div><div><b>${full ? 'Full' : c.open ? 'Open' : 'Closed'}</b><span>Applications</span></div></div></a>`;
}
// Раздел на странице Clubs
function acClubsSection() {
  if (!acReady()) return '';   // вход ещё не включён — раздела не видно
  const me = acMe(), list = AC.st?.clubs || [];
  return `<section><div class="sh"><h3>Community clubs</h3>${me?.club ? `<a href="#/fc/${me.club}">My club →</a>` : `<a href="#/fc/new">Create a club →</a>`}</div>
    <p class="muted acnote">Created by players on this site. They do not play in an IFF league yet.</p>
    ${list.length ? `<div class="clubs">${list.map(acClubCard).join('')}</div>` : '<p class="empty">No clubs yet. Create the first one.</p>'}</section>`;
}
function acInbox() {
  const me = acMe();
  if (me?.role !== 'captain') return '';
  return `<div class="box"><h4>Applications to your club ${me.inbox.length ? `<b class="cnt">${me.inbox.length}</b>` : ''}</h4>
    ${me.inbox.map(a => `<div class="offer">${acAva(a)}<div class="who"><b>${esc(a.nick)}</b> ${a.pos ? `<span class="badge">${esc(a.pos)}</span>` : ''}
      <div class="sub">Discord: ${esc(a.discord || '—')} · ${acWhen(a.created)}</div>${a.message ? `<div class="say">${esc(a.message)}</div>` : ''}${a.about ? `<div class="sub">${esc(a.about)}</div>` : ''}</div>
      ${acBtn('yes', 'Accept', '', `data-id="${a.id}"`)}${acBtn('no', 'Reject', 'no', `data-id="${a.id}"`)}</div>`).join('') || '<p class="muted">No new applications.</p>'}</div>`;
}
const AC_ST = {pending: 'Waiting for the captain', accepted: 'Accepted', rejected: 'Rejected', cancelled: 'Closed'};
function accountPage() {
  const head = t => `<div class="wrap"><section><div class="sh"><h3>${t}</h3></div>`;
  if (!acReady()) return head('Account') + acSoon + '</section></div>';
  if (!AC.ses) return head('Sign in') + `<div class="box acin"><p>Use your Discord account to create a player profile, start a club, design its kits or apply to a club.</p>
    ${acIn()}<p class="muted">We receive your Discord name, avatar and email. The email is never shown; your Discord name is seen only by captains you apply to.</p></div></section></div>`;
  const me = acMe(), c = me?.club && acClub(me.club);
  return head('Account') + `<div class="grid2">
    <div class="box"><h4>${me ? 'Player profile' : 'Create your player profile'}</h4><form class="form" id="acpf">
      <label>Nickname<input name="nick" maxlength="24" required value="${esc(me?.nick)}" placeholder="As in Strikers Club" autocomplete="off"></label>
      <label>Position<select name="pos">${Object.entries(AC_POS).map(([k, v]) => `<option value="${k}" ${k === (me?.pos || '') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>About you<textarea name="about" maxlength="200" rows="3" placeholder="Experience, when you can play">${esc(me?.about)}</textarea></label>
      <button class="btn">${me ? 'Save profile' : 'Create profile'}</button></form></div>
    <div class="acol">
      ${me ? `<div class="box"><h4>Your club</h4>${c ? `<a class="offer" href="#/fc/${c.id}">${crestSvg(c, 'md')}<div class="who"><b>${esc(c.name)}</b><div class="sub">${me.role === 'captain' ? 'You are the captain' : 'Player'}</div></div><span class="btn ghost">Open</span></a>`
        : `<p class="muted">You are not in a club. Create your own or apply to one.</p><p class="acrow"><a class="btn" href="#/fc/new">Create a club</a> <a class="btn ghost" href="#/clubs">Find a club</a></p>`}</div>` : ''}
      ${scLinkBox()}${acInbox()}
      ${me?.apps.length ? `<div class="box"><h4>Your applications</h4>${me.apps.map(a => `<div class="offer"><div class="who"><a href="#/fc/${a.club}"><b>${esc(a.name)}</b></a><div class="sub">${AC_ST[a.status]} · ${acWhen(a.decided || a.created)}</div></div>
        ${a.status === 'pending' ? acBtn('cancel', 'Withdraw', 'ghost', `data-id="${a.id}"`) : ''}</div>`).join('')}</div>` : ''}
      <div class="box"><h4>Session</h4><p class="acrow">${acBtn('out', 'Sign out', 'ghost')} ${acBtn('delacc', 'Delete account', 'no', 'data-sure="Delete everything?"')}</p></div>
    </div></div></section></div>`;
}
function acApplyBox(c) {
  const me = acMe(), p = me?.apps.find(a => a.club === c.id && a.status === 'pending'), box = s => `<div class="box"><h4>Apply to this club</h4>${s}</div>`;
  if (me?.club === c.id) return '';
  if (me?.club) return box('<p class="muted">You are already in a club. Leave it first to apply here.</p>');
  if (p) return box(`<p>Your application was sent on ${acWhen(p.created)}. The captain has not answered yet.</p>${acBtn('cancel', 'Withdraw', 'ghost', `data-id="${p.id}"`)}`);
  if (c.players.length >= AC.st.max) return box('<p class="muted">The squad is full.</p>');
  if (!c.open) return box('<p class="muted">This club does not take applications now.</p>');
  if (!AC.ses) return box(`<p>The captain reads every application and decides who joins.</p>${acIn()}`);
  if (!me) return box('<p>Create your player profile first: the captain will see it.</p><a class="btn" href="#/my">Create profile</a>');
  return box(`<div class="form"><label>Message to the captain<textarea id="acmsg" maxlength="200" rows="3" placeholder="Your position, experience, when you can play">${esc(AC.msg)}</textarea></label>
    ${acBtn('apply', 'Send application', '', `data-id="${c.id}"`)}<span class="muted">You join only after the captain accepts.</span></div>`);
}
function fcPage(arg) {
  if (!acReady()) return `<div class="wrap"><section><div class="sh"><h3>Community clubs</h3></div>${acSoon}</section></div>`;
  if (arg === 'new' || arg === 'edit') return editorPage(arg);
  const c = acClub(arg);
  if (!c) return '<div class="wrap"><p class="empty">No such club. <a href="#/clubs">All clubs</a></p></div>';
  const me = acMe(), boss = me?.club === c.id && me.role === 'captain', mine = me?.club === c.id;
  return `<div class="wrap"><section>
    <div class="me fchead" style="--c1:${hex(c.design.home?.c1)}">${crestSvg(c, 'lg')}<div class="nm"><h4>${esc(c.name)}</h4><span class="muted">${esc(c.tag)} · created ${acWhen(c.created)} · <span class="badge">Not in a league</span></span>${c.about ? `<p>${esc(c.about)}</p>` : ''}</div>
      <div class="acrow">${boss ? '<a class="btn" href="#/fc/edit">Edit club and kits</a>' : ''}${mine && !boss ? acBtn('leave', 'Leave club', 'no', 'data-sure="Leave the club?"') : ''}${ME?.role === 'host' && c.logo ? acBtn('hostlogo', 'Remove logo (host)', 'no', `data-id="${c.id}" data-sure="Remove logo?"`) : ''}${ME?.role === 'host' ? acBtn('hostdel', 'Remove club (host)', 'no', `data-id="${c.id}" data-sure="Remove for good?"`) : ''}</div></div></section>
    <section><div class="sh"><h3>Kits</h3></div><div class="kits">${Object.keys(KITS).map(k => `<figure class="box">${kitSvg(c, k)}<figcaption>${KITS[k]}</figcaption></figure>`).join('')}</div></section>
    <section><div class="sh"><h3>Squad</h3><span class="muted">${c.players.length} / ${AC.st.max}</span></div><div class="squad">${c.players.map(p => `<div class="box sq">
      ${kitSvg(c, p.pos === 'GK' ? 'gk' : 'home', {only: 1, back: 1, name: p.nick, num: p.num})}
      <div class="sqn">${acAva(p)}<div><b>${esc(p.nick)}</b><span class="muted">${p.role === 'captain' ? 'Captain · ' : ''}${esc(AC_POS[p.pos] || '')}</span></div></div>
      ${boss ? `<div class="acrow sqt"><label>No. <input type="number" min="1" max="99" data-num="${p.id}" value="${p.num ?? ''}" aria-label="Number of ${esc(p.nick)}"></label>
        ${p.id !== me.id ? acBtn('cap', 'Make captain', 'ghost', `data-id="${p.id}" data-sure="Hand over?"`) + acBtn('kick', 'Remove', 'no', `data-id="${p.id}" data-sure="Remove player?"`) : ''}</div>` : ''}</div>`).join('')}</div></section>
    <section>${boss ? acInbox() : acApplyBox(c)}</section></div>`;
}

// ---------- редактор клуба ----------
let ED = null;   // pic: base64 логотипа, null — нарисованный герб, picNew — менялся
                 // {key, name, tag, about, open, design, tab}
const acDesign = () => ({sponsor: '', crest: {shape: 'shield', pat: 'halves', c1: '#1d4ed8', c2: '#0f172a', c3: '#ffffff'},
  home: {pat: 'stripes', collar: 'crew', c1: '#1d4ed8', c2: '#0f172a', c3: '#ffffff', shorts: '#0f172a', socks: '#1d4ed8'},
  away: {pat: 'sash', collar: 'v', c1: '#f4f4f0', c2: '#1d4ed8', c3: '#0f172a', shorts: '#f4f4f0', socks: '#f4f4f0'},
  gk: {pat: 'solid', collar: 'polo', c1: '#16a34a', c2: '#14532d', c3: '#ffffff', shorts: '#14532d', socks: '#16a34a'}});
function editorPage(mode) {
  const me = acMe(), stop = s => `<div class="wrap"><section><div class="sh"><h3>${mode === 'new' ? 'Create a club' : 'Edit club'}</h3></div><div class="box acin">${s}</div></section></div>`;
  if (!AC.ses) return stop(`<p>Sign in to ${mode === 'new' ? 'create a club' : 'edit your club'}.</p>${acIn()}`);
  if (!me) return stop('<p>Create your player profile first.</p><a class="btn" href="#/my">Create profile</a>');
  if (mode === 'new' && me.club) return stop(`<p>You are already in a club. One player can be in one club only.</p><a class="btn" href="#/fc/${me.club}">Open my club</a>`);
  if (mode === 'edit' && me.role !== 'captain') return stop('<p>Only the captain can edit a club.</p><a class="btn" href="#/clubs">All clubs</a>');
  const key = mode === 'new' ? 'new' : 'c' + me.club;
  if (ED?.key !== key) {
    const c = mode === 'edit' ? acClub(me.club) : null, pic = c?.logo && LOGOS.get(c.id)?.data || null;
    ED = {key, tab: 'home', pic, picNew: false, name: c?.name || '', tag: c?.tag || '', about: c?.about || '', open: c?.open ?? true, design: c ? JSON.parse(JSON.stringify(c.design)) : acDesign()};
  }
  return `<div class="wrap"><section><div class="sh"><h3>${mode === 'new' ? 'Create a club' : 'Edit club'}</h3>${mode === 'edit' ? `<a href="#/fc/${me.club}">Back to the club →</a>` : ''}</div>
    <div class="edit"><div class="acol"><div class="box form"><h4>Club</h4>
        <label>Name<input data-ed="name" maxlength="28" value="${esc(ED.name)}" autocomplete="off"></label>
        <label>Short name (2–4 letters, on the crest)<input data-ed="tag" maxlength="4" value="${esc(ED.tag)}" autocomplete="off"></label>
        <label>Text on the shirt<input data-ed="sponsor" maxlength="14" value="${esc(ED.design.sponsor)}" autocomplete="off"></label>
        <label>About the club<textarea data-ed="about" maxlength="300" rows="3">${esc(ED.about)}</textarea></label>
        <label class="chk"><input type="checkbox" data-ed="open" ${ED.open ? 'checked' : ''}> Accept applications</label></div></div>
      <div class="acol"><div class="box edprev" id="edprev"></div><div class="box" id="edset"></div>
      <div class="acrow">${acBtn('save', mode === 'new' ? 'Create club' : 'Save changes')}${mode === 'edit' ? acBtn('delclub', 'Delete club', 'no', 'data-sure="Delete for good?"') : ''}</div>
    </div></div></section></div>`;
}
const edClub = () => ({name: ED.name, tag: ED.tag.toUpperCase(), design: ED.design, pic: ED.pic});
function edPreview() {
  const c = edClub(), k = ED.tab === 'crest' ? 'home' : ED.tab, me = acMe();
  $('edprev').innerHTML = `<div class="edtop">${crestSvg(c, 'lg')}<b>${esc(ED.name || 'Your club')}</b></div><div class="edkits">${kitSvg(c, k)}${kitSvg(c, k, {back: 1, name: me?.nick || 'Player', num: 10})}</div><p class="muted">${KITS[k]} kit, front and back</p>`;
}
function edSettings() {
  const t = ED.tab, o = ED.design[t], c = edClub();
  const opts = (f, list, draw) => `<div class="pick">${Object.entries(list).map(([k, v]) => `<button type="button" class="${o[f] === k ? 'on' : ''}" aria-pressed="${o[f] === k}" data-ac="edpick" data-f="${f}" data-v="${k}">${draw ? draw(k) : ''}<span>${Array.isArray(v) ? v[0] : v}</span></button>`).join('')}</div>`;
  const mini = k => { const d = {...c, tag: '', design: {sponsor: '', crest: {}, [t]: {...o, pat: k}}}; return t === 'crest' ? crestSvg({...c, pic: null, design: {crest: {...o, pat: k}}}) : kitSvg(d, t, {only: 1, back: 1}); };
  const cols = t === 'crest' ? {c1: 'Main', c2: 'Pattern', c3: 'Letters and edge'} : {c1: 'Shirt', c2: 'Pattern', c3: 'Details and text', shorts: 'Shorts', socks: 'Socks'};
  const pic = t === 'crest' && AC.st.logos ? `<h4>Your own logo</h4><div class="acrow"><label class="btn up">${ED.pic ? 'Change picture' : 'Upload picture'}<input type="file" id="edfile" accept="image/png,image/jpeg,image/webp"></label>${ED.pic ? acBtn('nopic', 'Remove', 'ghost') : ''}</div>
    <p class="muted">${ED.pic ? 'Your logo is used instead of the drawn crest.' : 'PNG, JPG or WebP. A square picture with a transparent background looks best. Or draw a crest below.'}</p>` : '';
  $('edset').innerHTML = `<div class="edtabs">${Object.entries({...KITS, crest: 'Crest / logo'}).map(([k, v]) => `<button type="button" class="${t === k ? 'on' : ''}" aria-pressed="${t === k}" data-ac="edtab" data-v="${k}">${v}</button>`).join('')}</div>${pic}${t === 'crest' && ED.pic ? '' : `
    <h4>Colours</h4><div class="cols">${Object.entries(cols).map(([k, v]) => `<label><input type="color" data-col="${k}" value="${hex(o[k])}"><span>${v}</span></label>`).join('')}</div>
    <h4>Pattern</h4>${opts('pat', PATS, mini)}${t === 'crest' ? `<h4>Shape</h4>${opts('shape', SHAPES, k => crestSvg({...c, pic: null, design: {crest: {...o, shape: k}}}))}` : `<h4>Collar</h4>${opts('collar', COLLARS)}`}`}`;
}
function bindAccount() {
  if ($('edprev')) { edPreview(); edSettings(); }
  const f = $('acpf');
  if (f) f.onsubmit = e => { e.preventDefault(); const d = new FormData(f); acDo(f.querySelector('.btn'), 'iff_save_profile', {p_nick: d.get('nick'), p_pos: d.get('pos'), p_about: d.get('about')}, 'Profile saved'); };
}

// ---------- действия ----------
async function acDo(btn, fn, args, done) {
  if (btn) btn.disabled = true;
  try {
    const st = await acRpc(fn, args);
    if (st) AC.st = st;
    if (done) toast(done);
    await acLogos(); acNav(); if (!$('edprev')) route();
    return true;
  } catch (e) {
    toast(e.message, true);
    // набранное в профиле и редакторе не трогаем; на остальных страницах отказ значит, что экран устарел
    if (!$('edprev') && fn !== 'iff_save_profile') { await loadAccounts(); route(); }
    return false;
  } finally { if (btn) btn.disabled = false; }
}
// Опасное действие срабатывает со второго нажатия
function acSure(b) {
  if (!b.dataset.sure || b.dataset.armed) return true;
  const t = b.textContent; b.dataset.armed = '1'; b.textContent = b.dataset.sure;
  setTimeout(() => { delete b.dataset.armed; b.textContent = t; }, 4000);
  return false;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-ac]');
  if (!b || b.disabled || !acSure(b)) return;
  const id = +b.dataset.id, a = b.dataset.ac;
  if (a === 'in') { b.disabled = true; acSignIn().catch(x => { b.disabled = false; toast(x.message, true); }); }
  else if (a === 'out') { await acSignOut(); route(); }
  else if (a === 'apply') { if (await acDo(b, 'iff_apply', {p_club: id, p_message: AC.msg}, 'Application sent')) AC.msg = ''; }
  else if (a === 'cancel') acDo(b, 'iff_cancel', {p_app: id}, 'Application withdrawn');
  else if (a === 'yes') acDo(b, 'iff_decide', {p_app: id, p_yes: true}, 'Player accepted');
  else if (a === 'no') acDo(b, 'iff_decide', {p_app: id, p_yes: false}, 'Application rejected');
  else if (a === 'leave') acDo(b, 'iff_leave', {}, 'You left the club');
  else if (a === 'kick') acDo(b, 'iff_manage', {p_player: id, p_act: 'kick', p_num: null}, 'Player removed');
  else if (a === 'cap') acDo(b, 'iff_manage', {p_player: id, p_act: 'captain', p_num: null}, 'Captaincy handed over');
  else if (a === 'hostdel') { if (await acDo(b, 'iff_host_remove_club', {c: CODE, p_club: id}, 'Club removed')) location.hash = '#/clubs'; }
  else if (a === 'delacc') {
    b.disabled = true;
    try { await acRpc('iff_delete_account'); acSave(null); ED = null; await loadAccounts(); toast('Account deleted'); } catch (x) { toast(x.message, true); }
    route();
  }
  else if (a === 'delclub') { if (await acDo(b, 'iff_delete_club', {}, 'Club deleted')) { ED = null; location.hash = '#/my'; } }
  else if (a === 'save') {
    const args = {p_name: ED.name, p_tag: ED.tag, p_about: ED.about, p_design: ED.design}, isNew = ED.key === 'new';
    if (await acDo(b, isNew ? 'iff_create_club' : 'iff_update_club', isNew ? args : {...args, p_open: ED.open}, isNew ? 'Club created' : 'Club saved')) {
      // «Accept applications» при создании: клуб создаётся открытым, закрываем вторым запросом
      if (isNew && !ED.open) await acDo(null, 'iff_update_club', {...args, p_open: false});
      if (ED.picNew) await acDo(null, 'iff_set_logo', {p_data: ED.pic});
      ED = null; location.hash = '#/fc/' + acMe().club;
    }
  }
  else if (a === 'nopic') { ED.pic = null; ED.picNew = true; edPreview(); edSettings(); }
  else if (a === 'hostlogo') acDo(b, 'iff_host_remove_logo', {c: CODE, p_club: id}, 'Logo removed');
  else if (a === 'edtab') { ED.tab = b.dataset.v; edPreview(); edSettings(); }
  else if (a === 'edpick') { ED.design[ED.tab][b.dataset.f] = b.dataset.v; edPreview(); edSettings(); $('edset').querySelector(`[data-f="${b.dataset.f}"][data-v="${b.dataset.v}"]`)?.focus(); }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'acmsg') AC.msg = t.value;
  if (!ED) return;
  if (t.dataset.col) { ED.design[ED.tab][t.dataset.col] = t.value; edPreview(); }
  else if (t.dataset.ed) { const k = t.dataset.ed; if (k === 'sponsor') ED.design.sponsor = t.value; else ED[k] = k === 'open' ? t.checked : t.value; edPreview(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'edfile' && ED && t.files[0]) {
    acPicture(t.files[0]).then(p => { if (ED) { ED.pic = p; ED.picNew = true; } }, x => toast(x.message, true)).then(() => { if (ED && $('edprev')) { edPreview(); edSettings(); } });
    return;
  }
  if (t.dataset.col && ED) edSettings();   // миниатюры перекрашиваем, когда цвет выбран: иначе закроется палитра
  if (t.dataset.num) acDo(null, 'iff_manage', {p_player: +t.dataset.num, p_act: 'number', p_num: t.value ? +t.value : null}, 'Number saved');
});
