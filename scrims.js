// Скримы: поиск соперника, комната с чатом, отчёт матча из игры, рейтинг клубов.
// База — ../online/scrims.sql (функции scr_*), там все проверки. Подключается после account.js и пользуется его функциями.
// Отчёт капитан скачивает сам кнопкой «Download stat report» на странице матча strikersclub.gg: чужие сайты к данным матча не пускают.

const SC = {
  on: false,       // scrims.sql установлен
  st: null,        // ответ scr_state
  room: null,      // {id, scrim, side, silent, msgs}
  text: '',        // набранное сообщение
  seen: null,      // id открытых матчей моего клуба: новый id = нашёлся соперник
  busy: false
};
const scGame = /^https:\/\/strikersclub\.gg\/match\//;
const scOpen = () => SC.st?.me?.active?.filter(s => s.status === 'open') || [];
const scTodo = () => { const me = SC.st?.me; return me?.role === 'captain' ? me.active.filter(s => s.status === 'open' || s.status === 'reported' && s.by !== me.club).length : 0; };
const scSig = () => JSON.stringify(SC.st && {...SC.st, searching: 0}) + (SC.on ? 1 : 0);
const scLogo = (id, cls) => { const c = acClub(id); return c ? crestSvg(c, cls) : `<span class="dava">?</span>`; };
const scTime = t => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
const scHoursText = () => {
  const s = SC.st; return s.from === s.to ? 'all day' : `${s.from}–${s.to} Kyiv time`;
};

const scMonth = id => new Date(id + '-15T12:00:00Z').toLocaleDateString('en-GB', {month: 'long', year: 'numeric'});
const scLast = id => { const [y, m] = id.split('-'); return new Date(Date.UTC(+y, +m, 0, 12)).toLocaleDateString('en-GB', {day: 'numeric', month: 'long'}); };

async function loadScrims() {
  if (!acReady()) return;
  try { scTake(await acRpc('scr_state')); } catch (e) { if (e.status === 404) SC.on = false; }
  scNav();
}
function scNav() {
  const a = $('nav').querySelector('[data-r="scrims"]'), g = $('nav').querySelector('[data-r="guide"]'), n = scTodo();
  if (g) g.hidden = !SC.on;
  if (a) { a.hidden = !SC.on; a.innerHTML = 'Scrims' + (n ? ` <b class="cnt">${n}</b>` : ''); }
}
// Новое состояние; если соперник нашёлся — зовём капитана в комнату
function scTake(st) {
  SC.on = true; SC.st = st;
  const ids = scOpen().map(s => s.id), fresh = SC.seen && ids.find(i => !SC.seen.includes(i));
  SC.seen = ids; scNav();
  if (fresh) {
    toast('Opponent found! Open the match room');
    if (/^#\/scrims\/?$/.test(location.hash)) location.hash = '#/scrims/' + fresh;
    else if (document.hidden) { const t = document.title; document.title = 'Opponent found!'; document.addEventListener('visibilitychange', () => { document.title = t; }, {once: true}); }
  }
}

// ---------- страницы ----------
const scScore = s => s.sa == null ? 'vs' : `${s.sa} : ${s.sb}`;
const scDelta = d => d ? `<span class="${d > 0 ? 'up1' : 'dn1'}">${d > 0 ? '+' : ''}${d}</span>` : '';
const SC_ST = {open: 'Not played yet', reported: 'Waiting for confirmation', disputed: 'Disputed', done: 'Finished', void: 'Annulled', cancelled: 'Cancelled'};
function scRow(s) {
  return `<a class="offer scm" href="#/scrims/${s.id}"><span class="scl">${esc(s.an)} ${scLogo(s.a, '')}</span><b class="scs">${scScore(s)}</b><span class="scl r">${scLogo(s.b, '')} ${esc(s.bn)}</span>
    <span class="muted">${s.status === 'done' ? acWhen(s.closed) + (s.rated ? ` · <b>${Math.abs(s.da)}</b> pts${s.half ? ' (half)' : ''}` : ' · no points') : SC_ST[s.status]}</span></a>`;
}
function scSearchBox() {
  const me = SC.st.me, acc = acMe(), box = s => `<div class="box"><h4>Find a match</h4>${s}</div>`;
  if (!AC.ses) return box(`<p>Sign in, join or create a club, then search for an opponent in prime time.</p>${acIn()}`);
  if (!acc) return box('<p>Create your player profile first.</p><a class="btn" href="#/my">Create profile</a>');
  if (!me?.club) return box('<p>Scrims are played by clubs. Create your own or apply to one.</p><p class="acrow"><a class="btn" href="#/fc/new">Create a club</a> <a class="btn ghost" href="#/clubs">Find a club</a></p>');
  const act = me.active.length ? `<div class="scact">${me.active.map(scRow).join('')}</div>` : '';
  const link = me.gid ? '' : '<p>Link your game profile on the <a class="lnk" href="#/my">Account</a> page: without it your stats will not count.</p>';
  if (me.role !== 'captain') return box(`${link}${act || '<p class="muted">Your captain starts the search. The match room will appear here.</p>'}`);
  if (scOpen().length) return box(act + '<p class="muted">Play or cancel this match to search again.</p>');
  if (me.queue) return box(`<p class="scwait"><i></i><b>Searching for an opponent…</b></p><p class="muted">Since ${scTime(me.queue)}. Keep this page open.</p>${acBtn('scstop', 'Stop searching', 'ghost')}${act}`);
  return box(`${link}${me.linked < 3 ? `<p>At least 3 players of your club must link their game profiles. Linked now: <b>${me.linked}</b>.</p>` : ''}
    ${SC.st.open ? '' : `<p>Search opens in prime time: <b>${scHoursText()}</b>.</p>`}
    <button class="btn" data-ac="scfind" ${SC.st.open && me.linked >= 3 ? '' : 'disabled'}>Find opponent</button>${act}`);
}
function scrimsPage(arg) {
  if (!SC.on) return `<div class="wrap"><section><div class="sh"><h3>Scrims</h3></div><div class="soon">Scrims open soon.</div></section></div>`;
  if (arg) return roomPage(+arg);
  const st = SC.st, host = ME?.role === 'host';
  return `<div class="wrap"><section><div class="sh"><h3>Scrims</h3><span class="muted">Prime time: ${scHoursText()}</span></div>
    <div class="grid2">${scSearchBox()}<div class="box"><h4>How it works</h4><p><a class="lnk" href="#/guide">Step-by-step guide with pictures</a></p><ol class="schow"><li>The captain presses “Find opponent”. The site pairs two clubs with a close rating.</li><li>Both clubs get a shared chat. Agree on who hosts and send the lobby name and password.</li><li>After the game a captain uploads the stat report from strikersclub.gg.</li><li>The other captain confirms it. Rating and player stats update.</li></ol></div></div></section>
    <section><div class="sh"><h3>${scMonth(st.season)}</h3><span class="muted">Season ends on ${scLast(st.season)}</span></div>${st.table.length ? `<div class="box tscroll">${scTable(st.table)}</div>` : '<p class="empty">No rated matches this season yet.</p>'}
      <p class="muted">A new season starts on the 1st of every month: every club is back at 1000. A place is given after 5 rated matches. From the 5th match against the same club within 7 days, rating points are halved.</p></section>
    <section><div class="sh"><h3>Results</h3></div>${st.matches.length ? `<div class="box">${st.matches.map(scRow).join('')}</div>` : '<p class="empty">No matches yet.</p>'}</section>
    ${st.players.length ? `<section><div class="sh"><h3>Scrim stats</h3><span class="muted">${scMonth(st.season)}</span></div><div class="box tscroll"><table class="sct"><thead><tr><th>Player</th><th>P</th><th>Wins</th><th>Goals</th><th>Assists</th><th>Passes</th><th>Tackles</th><th>Saves</th></tr></thead><tbody>${st.players.map(p => `<tr><td><span class="scc">${acAva(p)}<b>${esc(p.nick)}</b></span></td><td>${p.games}</td><td>${p.wins}</td><td>${p.goals}</td><td>${p.assists}</td><td>${p.passes}</td><td>${p.tackles}</td><td>${p.saves}</td></tr>`).join('')}</tbody></table></div><p class="muted">Scrim stats are separate from league stats and do not change player values.</p></section>` : ''}
    ${st.seasons.length ? `<section><div class="sh"><h3>Past seasons</h3></div>${st.seasons.map(scPast).join('')}</section>` : ''}
    ${host ? `<section><div class="box"><h4>Prime time (host)</h4><form class="acrow" id="schrs"><label>From <input name="f" type="time" value="${st.from}" required></label><label>To <input name="t" type="time" value="${st.to}" required></label><button class="btn">Save</button><span class="muted">Kyiv time. The same time twice means all day.</span></form></div></section>` : ''}</div>`;
}
function scTable(list) {
  return `<table class="sct"><thead><tr><th>#</th><th>Club</th><th>Rating</th><th>P</th><th>W</th><th>D</th><th>L</th><th>Goals</th></tr></thead><tbody>${list.map((t, i) => { const n = t.w + t.d + t.l, name = `${scLogo(t.club, '')}<b>${esc(t.name)}</b>`;
    return `<tr class="${n < 5 ? 'few' : ''}"><td>${n < 5 ? '–' : i + 1}</td><td>${acClub(t.club) ? `<a class="scc" href="#/fc/${t.club}">${name}</a>` : `<span class="scc">${name}</span>`}</td><td><b>${t.rating}</b></td><td>${n}</td><td>${t.w}</td><td>${t.d}</td><td>${t.l}</td><td>${t.gf}:${t.ga}</td></tr>`; }).join('')}</tbody></table>`;
}
// Прошлый сезон: чемпион, лучшие игроки, раскрывается итоговая таблица
function scPast(s) {
  const top = (k, label) => { const p = s.players.reduce((a, b) => b[k] > (a?.[k] || 0) ? b : a, null); return p ? `<span>${label}: <b>${esc(p.nick)}</b> (${p[k]})</span>` : ''; };
  return `<details class="box scpast"><summary><b>${scMonth(s.id)}</b><span>${s.champion ? `Champion: <b>${esc(s.champion)}</b>` : 'No champion: nobody played 5 matches'}</span></summary>
    <p class="scbest">${top('goals', 'Goals')}${top('assists', 'Assists')}${top('saves', 'Saves')}</p><div class="tscroll">${scTable(s.table)}</div></details>`;
}
function scMsg(m) {
  return `<div class="msg ${m.mine ? 'mine' : ''} ${m.club === SC.room.scrim.b ? 'b' : ''}"><small>${esc(m.nick)} · ${scTime(m.at)}</small><p>${esc(m.body)}</p></div>`;
}
function scReportTable(s) {
  const side = t => `<tbody><tr class="cl"><td colspan="7">${esc(t === 'a' ? s.an : s.bn)}</td></tr>${s.players.filter(p => p.t === t).map(p => `<tr><td>${esc(p.nick)}${p.pid ? '' : ' <span class="badge">guest</span>'}</td><td>${p.goals}</td><td>${p.assists}</td><td>${p.passes}</td><td>${p.tackles}</td><td>${p.saves}</td></tr>`).join('')}</tbody>`;
  return `<div class="box tscroll"><h4>Match stats</h4><table class="sct"><thead><tr><th>Player</th><th>Goals</th><th>Assists</th><th>Passes</th><th>Tackles</th><th>Saves</th></tr></thead>${side('a')}${side('b')}</table>
    <p class="muted"><a class="lnk" href="https://strikersclub.gg/match/${encodeURIComponent(s.match)}" target="_blank" rel="noopener noreferrer">Open the original report on strikersclub.gg</a>. “Guest” is a player who is not in the club or has not linked a game profile.</p></div>`;
}
function scActions(r) {
  const s = r.scrim, me = SC.st?.me, cap = me?.role === 'captain' && r.side, id = `data-id="${s.id}"`;
  if (s.status === 'open') return `<div class="box"><h4>After the match</h4><ol class="schow"><li>Open your match history on strikersclub.gg and press “View results” on this match.</li><li>Press “Download stat report” at the bottom of the page.</li><li>${cap ? 'Upload that file here.' : 'Your captain uploads that file here.'}</li></ol>
    ${cap ? `<div class="acrow">${me.gid ? `<a class="btn ghost" href="https://strikersclub.gg/players/${encodeURIComponent(me.gid)}" target="_blank" rel="noopener noreferrer">My match history</a>` : ''}<label class="btn up">Upload report<input type="file" id="scfile" accept=".json,application/json"></label>${acBtn('sccancel', s.cancel_by && s.cancel_by !== r.side ? 'Agree to cancel' : 'Cancel match', 'no', id + ' data-sure="Cancel this match?"')}</div>
      <p><a class="lnk" href="#/guide">How to do it, with pictures</a></p><p class="muted">${s.cancel_by === r.side ? 'You asked to cancel. The other captain must agree.' : s.cancel_by ? 'The other captain asks to cancel the match.' : 'Both captains must agree to cancel. If the other club stays silent for 10 minutes, you can cancel alone.'}</p>` : ''}</div>`;
  if (s.status === 'reported') return `<div class="box"><h4>Confirm the result</h4>${cap && s.by !== r.side ? `<p>The other captain uploaded the report. Compare it with the original before you answer.</p><div class="acrow">${acBtn('scyes', 'Confirm', '', id)}${acBtn('scno', 'Dispute', 'no', id + ' data-sure="Really dispute?"')}</div>` : '<p>Waiting for the other captain.</p>'}<p class="muted">Without an answer the result counts 24 hours after the upload.</p></div>`;
  if (s.status === 'disputed') return `<div class="box"><h4>Disputed</h4><p>The host decides this match.</p>${ME?.role === 'host' ? `<div class="acrow">${acBtn('schyes', 'Count the result', '', id)}${acBtn('schno', 'Annul', 'no', id + ' data-sure="Annul?"')}</div>` : ''}</div>`;
  return '';
}
function roomPage(id) {
  const r = SC.room;
  if (r?.id !== id) { scEnter(id); return '<div class="wrap"><p class="empty">Loading…</p></div>'; }
  if (r.err) return `<div class="wrap"><p class="empty">${esc(r.err)}. <a class="lnk" href="#/scrims">All scrims</a></p></div>`;
  const s = r.scrim, live = ['open', 'reported', 'disputed'].includes(s.status);
  const club = (i, n, d) => `<div class="scside">${scLogo(i, 'lg')}<b>${i && acClub(i) ? `<a href="#/fc/${i}">${esc(n)}</a>` : esc(n)}</b>${s.status === 'done' && s.rated ? scDelta(d) : ''}</div>`;
  return `<div class="wrap"><section><div class="sh"><h3>Match room</h3><a href="#/scrims">All scrims →</a></div>
    <div class="box schead">${club(s.a, s.an, s.da)}<div class="scmid"><strong>${scScore(s)}</strong><span class="badge">${SC_ST[s.status]}</span><span class="muted">${!s.rated ? 'No rating points' : s.half ? 'Rated match: half points' : 'Rated match'}</span></div>${club(s.b, s.bn, s.db)}</div></section>
    <section><div class="${r.side ? 'grid2' : ''}">${r.side ? `<div class="box scchat"><h4>Chat</h4><div class="msgs" id="scmsgs" tabindex="0" aria-live="polite">${r.msgs.map(scMsg).join('') || '<p class="muted">Say hello and agree on who creates the lobby.</p>'}</div>
      ${live ? `<form class="acrow" id="scsay"><input id="sctext" maxlength="300" placeholder="Message, lobby name, password" aria-label="Message" autocomplete="off" value="${esc(SC.text)}"><button class="btn">Send</button></form>` : ''}<p class="muted">Only players of these two clubs see the chat. It is deleted after 7 days.</p></div>` : ''}
      <div class="acol">${scActions(r)}${s.players ? scReportTable(s) : ''}</div></div></section></div>`;
}
async function scEnter(id) {
  SC.room = {id, loading: true, msgs: []};
  try { SC.room = {id, ...await acRpc('scr_room', {p_id: id, p_after: 0})}; } catch (e) { SC.room = {id, err: e.message, msgs: []}; }
  if (location.hash === '#/scrims/' + id) { route(); scDown(); }
}
const scDown = () => { const m = $('scmsgs'); if (m) m.scrollTop = m.scrollHeight; };
const scKeep = r => JSON.stringify([r.scrim, r.side]);
// Ответ scr_room: новые сообщения дописываем, страницу перерисовываем, только если изменился сам матч
function scRoomTake(id, j) {
  const r = SC.room; if (r?.id !== id) return;
  const last = r.msgs.at(-1)?.id || 0, add = j.msgs.filter(m => m.id > last), same = scKeep(r) === scKeep(j);
  SC.room = {id, ...j, msgs: [...r.msgs, ...add]};
  const box = $('scmsgs');
  if (!same || !box) { if (location.hash === '#/scrims/' + id) { const f = document.activeElement?.id === 'sctext'; route(); scDown(); if (f) $('sctext')?.focus(); } return; }
  if (!add.length) return;
  const end = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  if (!r.msgs.length) box.innerHTML = '';
  box.insertAdjacentHTML('beforeend', add.map(scMsg).join('')); if (end || add.some(m => m.mine)) scDown();
}
function bindScrims() {
  const f = $('scsay'), h = $('schrs');
  if (f) f.onsubmit = async e => {
    e.preventDefault();
    const id = SC.room.id, t = SC.text.trim(); if (!t) return;
    SC.text = ''; $('sctext').value = '';
    try { scRoomTake(id, await acRpc('scr_say', {p_id: id, p_text: t, p_after: SC.room.msgs.at(-1)?.id || 0})); }
    catch (x) { toast(x.message, true); if (!SC.text) { SC.text = t; if ($('sctext')) $('sctext').value = t; } }
  };
  if (h) h.onsubmit = e => { e.preventDefault(); const d = new FormData(h); scDo(null, 'scr_host_hours', {c: CODE, p_from: d.get('f'), p_to: d.get('t')}, 'Prime time saved'); };
  if (f) scDown();
}
// Блок на странице Account: номер в игре
function scLinkBox() {
  if (!SC.on || !acMe()) return '';
  const g = SC.st.me?.gid;
  return `<div class="box"><h4>Game profile</h4><form class="form" id="sclink"><label>Link from strikersclub.gg/players/…<input name="l" value="${g ? 'https://strikersclub.gg/players/' + esc(g) : ''}" placeholder="https://strikersclub.gg/players/123456" autocomplete="off"></label>
    <button class="btn">${g ? 'Update link' : 'Link profile'}</button><span class="muted">${g ? `<a class="lnk" href="https://strikersclub.gg/players/${encodeURIComponent(g)}" target="_blank" rel="noopener noreferrer">Check that this page is yours</a>` : 'Open any of your match reports and click your name to get this link.'} <a class="lnk" href="#/guide">Guide with pictures</a></span></form></div>`;
}
function bindLink() {
  const f = $('sclink');
  if (f) f.onsubmit = e => { e.preventDefault(); scDo(f.querySelector('.btn'), 'scr_link', {p_link: new FormData(f).get('l')}, 'Game profile saved'); };
}

// ---------- действия ----------
async function scDo(btn, fn, args, done) {
  if (btn) btn.disabled = true;
  try {
    const j = await acRpc(fn, args);
    if (done) toast(done);
    if (j.scrim) { scRoomTake(j.scrim.id, {...j, msgs: []}); await loadScrims(); }
    else { const h = location.hash; scTake(j); if (SC.room && fn === 'scr_host_decide') return scEnter(SC.room.id); if (location.hash === h) route(); }
  } catch (e) { toast(e.message, true); }
  finally { if (btn) btn.disabled = false; }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-ac^="sc"]');
  // «точно?» первым нажатием ставит обработчик account.js; к этому моменту кнопка уже взведена, поэтому смотрим метку времени
  if (!b || b.disabled) return;
  if (b.dataset.sure) { if (!b.dataset.ready) { b.dataset.ready = '1'; setTimeout(() => delete b.dataset.ready, 4000); return; } }
  const id = +b.dataset.id, a = b.dataset.ac;
  if (a === 'scfind') scDo(b, 'scr_find');
  else if (a === 'scstop') scDo(b, 'scr_stop');
  else if (a === 'sccancel') scDo(b, 'scr_cancel', {p_id: id});
  else if (a === 'scyes') scDo(b, 'scr_answer', {p_id: id, p_yes: true}, 'Result confirmed');
  else if (a === 'scno') scDo(b, 'scr_answer', {p_id: id, p_yes: false}, 'The host will decide');
  else if (a === 'schyes') scDo(b, 'scr_host_decide', {c: CODE, p_id: id, p_yes: true}, 'Result counted');
  else if (a === 'schno') scDo(b, 'scr_host_decide', {c: CODE, p_id: id, p_yes: false}, 'Match annulled');
});
document.addEventListener('input', e => { if (e.target.id === 'sctext') SC.text = e.target.value; });
document.addEventListener('change', async e => {
  const t = e.target; if (t.id !== 'scfile' || !t.files[0]) return;
  const file = t.files[0], id = SC.room.id; t.value = '';
  let j; try { if (file.size > 200000) throw 0; j = JSON.parse(await file.text()); } catch (x) { return toast('This is not a match report. Use the file from “Download stat report”', true); }
  scDo(null, 'scr_report', {p_id: id, p_file: j}, 'Report uploaded');
});
// Опрос: комната — раз в 3 с, список и поиск — раз в 6 с. Пока идёт поиск, опрашиваем с любой страницы: иначе база уберёт клуб из очереди
let scTick = 0;
setInterval(async () => {
  if (!SC.on || SC.busy) return;
  scTick++;
  const room = location.hash.match(/^#\/scrims\/(\d+)$/), list = /^#\/scrims\/?$/.test(location.hash), queue = SC.st?.me?.queue;
  SC.busy = true;
  try {
    if (room && !document.hidden && SC.room?.id === +room[1] && SC.room.scrim && SC.room.side) scRoomTake(+room[1], await acRpc('scr_room', {p_id: +room[1], p_after: SC.room.msgs.at(-1)?.id || 0}));
    if (scTick % 2 === 0 && (queue || list && !document.hidden)) {
      const was = scSig(), h = location.hash; scTake(await acRpc('scr_state'));
      if (was !== scSig() && /^#\/scrims\/?$/.test(h) && location.hash === h && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) route();
    }
  } catch (e) { /* сеть моргнула — попробуем на следующем круге */ }
  SC.busy = false;
}, 3000);
