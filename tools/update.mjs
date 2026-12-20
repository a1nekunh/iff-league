// Auto-update of the IFF site from Strikers Hub. Runs in GitHub Actions (see .github/workflows/update.yml).
// Reads public Hub pages in a headless browser, the same way a visitor sees them:
//  - Draft Tournament: score of every finished match -> league.json (hs/as),
//    player stats of each finished match -> hub.json, field "draft" of each player (kept apart, not shown
//    on the site; counted once, ids kept in hub.json "draftCounted").
//  - Friday Cup: registered teams of the current edition -> friday.json (+ new team logos in logos/).
//  - Master League / Excellence League seasons in progress (master-s2.json, excellence-s2.json, ...): results,
//    technical results, table, season player stats (per-match rows kept in league-stats.json).
//  - Transfers between league clubs, found by comparing the rosters -> moves.json.
// Changes nothing when the Hub does not answer or a page does not load.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const HUB = 'https://thestrikershub.com';
const f = n => path.join(ROOT, n);
const readJson = n => JSON.parse(fs.readFileSync(f(n), 'utf8'));
const log = (...a) => console.log(...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const kyivDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());

let browser, page;
async function open(url, ready, timeout = 25000) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const ok = await page.evaluate(ready).catch(() => false);
    if (ok) return true;
    await sleep(700);
  }
  return false;
}

// ---------- match page ----------
async function readMatch(id) {
  const ok = await open(`${HUB}/match/${id}`, () => {
    const m = document.querySelector('main');
    return !!m && !/Loading match details/i.test(m.innerText) && [...document.querySelectorAll('.font-bebas')].length > 3;
  });
  if (!ok) return null;
  await sleep(1500); // let the stats tables render
  return page.evaluate(() => {
    const main = document.querySelector('main').innerText;
    const done = /\bCompleted\b|МАТЧ ОКОНЧЕН|MATCH (OVER|ENDED|FINISHED)/i.test(main);
    const b = [...document.querySelectorAll('.font-bebas')].map(e => e.innerText.trim());
    const si = b.findIndex(t => /^(\d+|DF)\s*[–-]\s*(\d+|DF)$/.test(t.replace(/\s+/g, '')));
    let score = null, home = null, away = null;
    if (si > 0) {
      const s = b[si].replace(/\s+/g, '').split(/[–-]/);
      score = s.map(x => (/^\d+$/.test(x) ? +x : x));
      home = b[si - 1]; away = b[si + 1];
    }
    const tables = [...document.querySelectorAll('table')].map(t => {
      let h = t; while (h && h.parentElement && !/\d+ G/.test(h.innerText.slice(0, 200))) h = h.parentElement;
      const team = (h ? h.innerText : '').trim().split('\n')[0].trim();
      const rows = [...t.querySelectorAll('tbody tr')].map(r => {
        const c = [...r.cells];
        const nm = c[0].querySelector('span.font-semibold');
        const pos = c[0].querySelectorAll('span')[1];
        const num = i => parseInt((c[i] ? c[i].innerText : '0').split('/')[0], 10) || 0;
        const av = c[0].querySelector('img[alt$="avatar"]');  // ник на Хабе — из подписи аватара
        return { name: nm ? nm.innerText.trim() : c[0].innerText.trim(), user: av ? av.alt.replace(/'s avatar$/, '') : '', r: parseFloat(c[8] ? c[8].innerText : '') || 0, pos: pos ? pos.innerText.trim() : '', g: num(1), a: num(2), p: num(3), df: num(4), ct: num(5), pk: num(6), sl: num(7) };
      }).filter(r => r.name);
      return { team, rows };
    });
    return { done, score, home, away, tables };
  });
}

// ---------- Draft Tournament ----------
function writeLeague(text, id, hs, as) {
  const re = new RegExp(`("id":\\s*"${id}"[^\\n]*?"hs":\\s*)null(,\\s*"as":\\s*)null`);
  if (!re.test(text)) return text;
  return text.replace(re, `$1${hs}$2${as}`);
}

function hubSerialize(h) {
  const head = Object.entries(h).filter(([k]) => k !== 'players')
    .map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n');
  const pl = Object.entries(h.players).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  return `{\n${head}\n  "players": {\n${pl}\n  }\n}\n`;
}

async function draft() {
  let text = fs.readFileSync(f('league.json'), 'utf8');
  const L = JSON.parse(text);
  const hub = readJson('hub.json');
  hub.draftCounted = hub.draftCounted || [];
  const byName = {};
  for (const [k, v] of Object.entries(hub.players)) {
    byName[k.toLowerCase()] = k;
    if (v.hubName) byName[v.hubName.toLowerCase()] = k;
  }
  // roster names on the Hub -> draft names (only when a hub.json key matches the roster name)
  const now = Date.now();
  let changed = false, statsChanged = false;
  for (const m of L.matches) {
    const started = Date.parse(m.at) <= now + 60 * 60 * 1000; // Hub times can differ from the plan by up to an hour
    const needScore = m.hs == null || m.as == null;
    const needStats = !hub.draftCounted.includes(m.id);
    if (!started || (!needScore && !needStats)) continue;
    const r = await readMatch(m.id);
    if (!r) { log(`match ${m.id}: page did not load`); continue; }
    if (!r.done || !r.score) { log(`match r${m.r} ${m.home}-${m.away}: not finished`); continue; }
    const [hs, as] = r.score;
    if (needScore) {
      if (typeof hs === 'number' && typeof as === 'number') {
        const t2 = writeLeague(text, m.id, hs, as);
        if (t2 !== text) { text = t2; changed = true; log(`score r${m.r} ${m.home} ${hs}:${as} ${m.away}`); }
      } else log(`match r${m.r} ${m.home}-${m.away}: double forfeit, score left empty`);
    }
    if (needStats && r.tables.length) {
      const homeWon = typeof hs === 'number' && hs > as, awayWon = typeof hs === 'number' && as > hs;
      r.tables.forEach((t, i) => {
        const side = t.team && r.away && t.team === r.away ? 1 : t.team && r.home && t.team === r.home ? 0 : i;
        const won = side === 0 ? homeWon : awayWon;
        for (const p of t.rows) {
          const key = byName[p.name.toLowerCase()];
          if (!key) { log(`  stats: ${p.name} is not in hub.json, skipped`); continue; }
          // Статистика драфт-турнира хранится отдельно (поле draft) и на сайте не показывается
          const s = hub.players[key];
          const d = s.draft || (s.draft = {goals: 0, assists: 0, passes: 0, def: 0, gk: 0, matches: 0, wins: 0});
          d.goals += p.g;
          d.assists += p.a;
          d.passes += p.p;
          d.def += p.pk + p.sl;
          d.gk += p.df + p.ct;
          d.matches += 1;
          d.wins += won ? 1 : 0;
          if (!s.pos && p.pos) s.pos = p.pos;
        }
      });
      hub.draftCounted.push(m.id);
      statsChanged = true;
      log(`stats r${m.r} ${m.home}-${m.away} added`);
    } else if (needStats && r.done) {
      hub.draftCounted.push(m.id); // finished without stats (technical result)
      statsChanged = true;
    }
  }
  const today = kyivDate();
  if (changed) {
    text = text.replace(/("updated":\s*")[^"]*(")/, `$1${today}$2`);
    fs.writeFileSync(f('league.json'), text);
  }
  if (statsChanged) {
    hub.updated = today;
    fs.writeFileSync(f('hub.json'), hubSerialize(hub));
  }
}

// ---------- Friday Cup ----------
const slug = s => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'team';

async function saveLogo(url, key) {
  for (const ext of ['webp', 'png', 'jpg']) {
    for (const pre of ['ml-', 't-']) if (fs.existsSync(f(`logos/${pre}${key}.${ext}`))) return `logos/${pre}${key}.${ext}`;
  }
  if (!/^https:\/\/supabase\.thestrikershub\.com\/storage\/v1\/object\/public\/team-avatars\//.test(url)) return null;
  const res = await fetch(url);
  if (!res.ok) return null;
  const b = Buffer.from(await res.arrayBuffer());
  if (b.length > 2 * 1024 * 1024) return null;
  const ext = b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP' ? 'webp'
    : b[0] === 0x89 && b.slice(1, 4).toString('latin1') === 'PNG' ? 'png'
    : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : null;
  if (!ext) return null;
  const rel = `logos/t-${key}.${ext}`;
  fs.writeFileSync(f(rel), b);
  return rel;
}

async function friday() {
  const F = readJson('friday.json');
  const today = kyivDate();
  // current edition: the nearest one that is not over yet
  const ed = F.editions.filter(e => e.id >= today && e.status !== 'Cancelled').sort((a, b) => a.id.localeCompare(b.id))[0];
  if (!ed) return;
  // the Hub first shows a "not found / no teams" placeholder while loading, so wait for real team cards
  const ok = await open(`${HUB}/tournaments/${ed.hub}?tab=teams`, () => !!document.querySelector('main img[alt$=" logo"]'), 35000);
  if (!ok) { log('friday: teams page did not load'); return; }
  await sleep(1500);
  const list = await page.evaluate(() => {
    const first = document.querySelector('main img[alt$=" logo"]');
    if (!first) return [];
    let c = first; while (c && !/\d+\/\d+/.test(c.innerText || '')) c = c.parentElement;
    if (!c || !c.parentElement) return [];
    return [...c.parentElement.children].map(el => {
      const img = el.querySelector('img[alt$=" logo"]');
      const lines = (el.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
      const players = lines.find(s => /^\d+\/\d+$/.test(s)) || '';
      const name = img ? img.alt.replace(/ logo$/, '') : lines[0];
      const id = img ? (img.src.match(/team-avatars\/([\w-]+)\//) || [])[1] : null;
      return { name, id, logo: img ? img.src : null, players };
    }).filter(t => t.name);
  });
  if (!list.length) { log('friday: no teams found on the page'); return; }
  let changed = false;
  for (const t of list) {
    let cur = ed.teams.find(x => (t.id && x.hub === t.id) || x.name === t.name);
    if (!cur) {
      const key = slug(t.name);
      const logo = t.logo ? await saveLogo(t.logo, key).catch(() => null) : null;
      cur = { key, name: t.name, hub: t.id || '', logo: logo || '', country: '', players: t.players };
      if (!cur.logo) delete cur.logo;
      ed.teams.push(cur);
      changed = true;
      log(`friday: new team ${t.name}`);
    } else if (t.players && cur.players !== t.players) { cur.players = t.players; changed = true; }
  }
  if (changed) {
    F.updated = today;
    fs.writeFileSync(f('friday.json'), JSON.stringify(F, null, 2) + '\n');
  }
}

// ---------- Master League / Excellence League: seasons in progress ----------
// Files of seasons from master.json / excellence.json "seasons" (the ones with their own file), not yet Completed.
function leagueFiles() {
  const out = [];
  for (const base of ['master.json', 'excellence.json']) {
    let j; try { j = readJson(base); } catch (e) { continue; }
    for (const s of j.seasons || []) {
      if (!s.file || s.soon || !/^[\w.-]+\.json$/.test(s.file) || !fs.existsSync(f(s.file))) continue;
      if (readJson(s.file).tournament?.status !== 'Completed') out.push(s.file);
    }
  }
  return out;
}

// Matches tab: every round. res: id -> [hs, as] for matches with a result, null for the rest;
// pairs: id -> [home, away] as Hub team ids (from the logo addresses), when both logos are there
async function hubResults(tid) {
  const isRound = () => [...document.querySelectorAll('main button, main [role=tab]')]
    .filter(e => /^(ТУР|TOUR|ROUND)\s*\d+(\s+\d+\/\d+)?$/i.test((e.innerText || '').trim().replace(/\s+/g, ' ')));
  const ok = await open(`${HUB}/tournaments/${tid}?tab=matches`, () => {
    const b = [...document.querySelectorAll('main button, main [role=tab]')].filter(e => /^(ТУР|TOUR|ROUND)\s*\d+(\s+\d+\/\d+)?$/i.test((e.innerText || '').trim().replace(/\s+/g, ' ')));
    return b.length > 0 && !!document.querySelector('main a[href*="/match/"]');
  }, 40000);
  if (!ok) return null;
  const n = await page.evaluate(`(${isRound})().length`);
  const res = {}, pairs = {};
  for (let i = 0; i < n; i++) {
    await page.evaluate(`(${isRound})()[${i}].click()`);
    await sleep(1500);
    const part = await page.evaluate(() => {
      const out = {}, pairs = {};
      for (const a of document.querySelectorAll('main a[href*="/match/"]')) {
        const id = (a.getAttribute('href').match(/\/match\/([\w-]+)/) || [])[1];
        if (!id || id in out) continue;
        let e = a, t = '';
        for (let k = 0; k < 6 && e; k++) { t = (e.innerText || '').replace(/\s+/g, ' ').trim(); if (t.length > 5) break; e = e.parentElement; }
        const m = t.match(/(?:^|\s)(\d+|DF)\s*–\s*(\d+|DF)(?:\s|$)/);
        out[id] = m ? [m[1], m[2]] : null;
        const hubs = e ? [...e.querySelectorAll('img[alt$=" logo"]')].map(i => (i.src.match(/team-avatars\/([\w-]+)\//) || [])[1]).filter(Boolean) : [];
        if (hubs.length === 2) pairs[id] = hubs;
      }
      return { out, pairs };
    });
    Object.assign(res, part.out); Object.assign(pairs, part.pairs);
  }
  return { res, pairs };
}

// Table tab: rows in Hub order, team found by its Hub id (from the logo address)
async function hubTable(tid) {
  const ok = await open(`${HUB}/tournaments/${tid}?tab=table`, () => document.querySelectorAll('main table tbody tr img[alt$=" logo"]').length > 1, 35000);
  if (!ok) return null;
  await sleep(1000);
  return page.evaluate(() => [...document.querySelectorAll('main table tbody tr')].map(r => {
    const img = r.querySelector('img[alt$=" logo"]');
    const c = [...r.cells].map(x => x.innerText.replace(/\s+/g, ' ').trim());
    // # | команда | И | В | Н | П | ЗМ | ПМ | РМ | О | форма
    return { hub: img ? (img.src.match(/team-avatars\/([\w-]+)\//) || [])[1] : null, name: img ? img.alt.replace(/ logo$/, '') : '', logo: img ? img.src : '', n: c.slice(2, 8).map(Number), pts: Number(c[9]), form: c.slice(10).join('').replace(/[^WDL]/g, '') };
  }));
}

// Teams tab: each team's roster from its "view roster" window, by the team's Hub id
async function hubRosters(tid) {
  const ok = await open(`${HUB}/tournaments/${tid}?tab=teams`, () => document.querySelectorAll('main button[title="Посмотреть состав"], main button[title="View roster"]').length > 1, 35000);
  if (!ok) { log(`rosters ${tid}: teams page did not load`); return null; }
  await sleep(1000);
  return page.evaluate(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const box = () => { const h = [...document.querySelectorAll('div, span, h2, h3')].find(e => /^(Состав|Roster) /.test(e.innerText?.trim() || '') && e.children.length === 0);
      let b = h; while (b && !b.querySelector('a[href^="/profile/"]')) b = b.parentElement; return b; };
    const out = {};
    for (const btn of [...document.querySelectorAll('main button[title="Посмотреть состав"], main button[title="View roster"]')]) {
      const img = btn.parentElement.querySelector('img[alt$=" logo"]');
      const hub = img ? (img.src.match(/team-avatars\/([\w-]+)\//) || [])[1] : null;
      btn.click();
      let b = null; for (let i = 0; i < 20 && !(b = box()); i++) await sleep(250);
      if (!b || !hub) continue;
      // аватары грузятся лениво: прокрутить список и дождаться картинок, иначе вместо ника на Хабе — буква-заглушка
      for (const a of b.querySelectorAll('a[href^="/profile/"]')) a.scrollIntoView({ block: 'nearest' });
      await sleep(1200);
      out[hub] = [...b.querySelectorAll('a[href^="/profile/"]')].map(a => {
        const av = a.querySelector('img[alt$="avatar"]'), t = a.innerText.split('\n').map(s => s.trim()).filter(Boolean);
        // строки: [буква-заглушка аватара], ник, [позиция] — позицию узнаём по виду, ник — последняя строка перед ней
        const pos = t.length > 1 && /^(GK|[LRC]B|[LR]WB|[CDA]M|CDM|CAM|[LR]M|[LR]W|ST|CF|SS)$/.test(t[t.length - 1]) ? t.pop() : '';
        return [t[t.length - 1] || '', av ? av.alt.replace(/'s avatar$/, '') : '', pos, a.getAttribute('href').split('/').pop()];
      }).filter(r => r[0]);
      const close = [...b.querySelectorAll('button')].find(x => x.querySelector('svg.lucide-x') || /close|закрыть/i.test(x.getAttribute('aria-label') || ''));
      if (close) close.click(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await sleep(500);
    }
    return out;
  });
}

// A team can be replaced during the season (the Hub puts another club in its place): clubs new in the Hub table are
// added, clubs no longer in it are marked "left" (they keep the matches they played), and every match gets the pair
// shown on the Hub, together with its rows in league-stats.json. Returns [file changed, stats changed].
async function syncTeams(file, L, tb, pairs, ms) {
  let changed = false, stats = false;
  if (tb && tb.length >= L.table.length && tb.every(x => x.hub && x.name)) {
    for (const x of tb) {
      if (L.teams.some(t => t.hub === x.hub)) continue;
      let key = slug(x.name); while (L.teams.some(t => t.key === key)) key += '-2';
      const logo = await saveLogo(x.logo, key).catch(() => null);
      L.teams.push({ key, ...(logo ? { logo } : {}), name: x.name, hub: x.hub, country: '', captain: '', color: '#64748b', roster: [] });
      changed = true; log(`${file}: new team ${x.name}`);
    }
    for (const t of L.teams) {
      const left = !tb.some(x => x.hub === t.hub);
      if (left === !!t.left) continue;
      if (left) t.left = true; else delete t.left;
      changed = true; log(`${file}: ${t.name} ${left ? 'left the season' : 'is back'}`);
    }
  }
  const keyOf = Object.fromEntries(L.teams.map(t => [t.hub, t.key]));
  for (const m of L.matches) {
    const [h, a] = (pairs[m[1]] || []).map(x => keyOf[x]);
    if (!h || !a || h === a || (h === m[3] && a === m[4])) continue;
    log(`${file}: r${m[0]} ${m[3]}-${m[4]} is now ${h}-${a}`);
    const swapped = h === m[4] || a === m[3];   // те же клубы поменялись сторонами — строки игроков уже верные
    if (!swapped && ms[m[1]]) { for (const r of ms[m[1]]) r[0] = r[0] === m[3] ? h : r[0] === m[4] ? a : r[0]; stats = true; }
    m[3] = h; m[4] = a; changed = true;
  }
  return [changed, stats];
}

function leagueSerialize(j) {
  const J = JSON.stringify, big = ['teams', 'table', 'matches', 'players'];
  const head = Object.entries(j).filter(([k]) => !big.includes(k)).map(([k, v]) => k === 'tournament' && v
    ? `  "tournament": {\n${Object.entries(v).map(([a, b]) => `    ${J(a)}: ${J(b)}`).join(',\n')}\n  },`
    : `  ${J(k)}: ${J(v)},`);
  return `{\n${head.join('\n')}\n${big.map(k => `  ${J(k)}: [\n${(j[k] || []).map(x => '    ' + J(x)).join(',\n')}\n  ]`).join(',\n')}\n}\n`;
}

// Season player stats = sum of the per-match rows kept in league-stats.json (so a result turned technical drops out)
function seasonPlayers(L, ms, old) {
  const num = {}, agg = {};
  for (const p of old) num[(p[1] || p[0]).toLowerCase() + '|' + p[2]] = p[13];
  for (const m of L.matches) {
    if (m[7] !== 1 || !ms[m[1]]) continue;
    for (const [team, name, user, pos, g, a, p, sv, df, r] of ms[m[1]]) {
      const mine = team === m[3] ? m[5] : m[6], theirs = team === m[3] ? m[6] : m[5];
      const k = (user || name).toLowerCase() + '|' + team;
      const x = agg[k] || (agg[k] = { name, user, team, pos: {}, apps: 0, w: 0, d: 0, g: 0, a: 0, p: 0, df: 0, sv: 0, rs: 0, cs: 0 });
      x.name = name; if (pos) x.pos[pos] = (x.pos[pos] || 0) + 1;
      x.apps++; x.w += mine > theirs ? 1 : 0; x.d += mine === theirs ? 1 : 0;
      x.g += g; x.a += a; x.p += p; x.df += df; x.sv += sv; x.rs += r; x.cs += theirs === 0 ? 1 : 0;   // игра на ноль
    }
  }
  return Object.entries(agg).map(([k, x]) => [x.name, x.user, x.team, Object.entries(x.pos).sort((a, b) => b[1] - a[1])[0]?.[0] || '',
    x.apps, x.w, x.d, x.g, x.a, x.p, x.df, x.sv, Math.round(x.rs / x.apps * 100) / 100, num[k] ?? null, x.cs])
    .sort((a, b) => a[2].localeCompare(b[2]) || b[7] - a[7] || a[0].localeCompare(b[0]));
}

async function leagues() {
  const files = leagueFiles();
  if (!files.length) return;
  const statsFile = 'league-stats.json';
  const ST = fs.existsSync(f(statsFile)) ? readJson(statsFile) : {};
  let statsChanged = false;
  for (const file of files) {
    const L = readJson(file), tid = L.tournament.id, ms = ST[tid] || (ST[tid] = {});
    const { res, pairs } = await hubResults(tid) || {};
    if (!res || !Object.keys(res).length) { log(`${file}: matches page did not load`); continue; }
    const tb = await hubTable(tid);
    let [changed, moved] = await syncTeams(file, L, tb, pairs, ms);
    if (moved) statsChanged = true;
    const teamOf = name => L.teams.find(t => t.name === name)?.key;
    // ник на Хабе берётся из подписи аватара, а аватар может не успеть загрузиться — тогда берём уже известный
    const known = {};
    const learn = (team, name, user) => { if (team && name && user) known[team + '|' + name.toLowerCase()] = user; };
    for (const p of L.players || []) learn(p[2], p[0], p[1]);
    for (const t of L.teams) for (const r of t.roster || []) learn(t.key, r[0], r[1]);
    for (const rows of Object.values(ms)) for (const r of rows) learn(r[0], r[1], r[2]);
    const userOf = (team, name, user) => user || known[team + '|' + name.toLowerCase()] || '';
    for (const m of L.matches) {
      if (!(m[1] in res)) continue;
      const h = res[m[1]];
      const fileScore = m[5] == null ? null : m[7] === 2 ? ['DF', 'DF'] : [String(m[5]), String(m[6])];
      const scoreNew = (h ? h.join() : '') !== (fileScore ? fileScore.join() : '');
      const needStats = m[7] === 1 && !ms[m[1]];
      if (!h || (!scoreNew && !needStats)) continue;
      const r = await readMatch(m[1]);
      if (!r) { log(`${file}: match ${m[1]} did not load`); continue; }
      if (!r.done || !r.score) { log(`${file}: r${m[0]} ${m[3]}-${m[4]} not finished`); continue; }
      const [hs, as] = r.score;
      const rows = [];
      r.tables.forEach((t, i) => {
        const team = teamOf(t.team) || (i === 0 ? m[3] : m[4]);
        for (const p of t.rows) rows.push([team, p.name, userOf(team, p.name, p.user), p.pos, p.g, p.a, p.p, p.df + p.ct, p.pk + p.sl, p.r]);
      });
      const st = hs === 'DF' || as === 'DF' ? 2 : rows.length ? 1 : 0;
      const nm = st === 2 ? [0, 0, 2] : [+hs, +as, st];
      if (Number.isNaN(nm[0]) || Number.isNaN(nm[1])) continue;
      if (st === 1) ms[m[1]] = rows; else delete ms[m[1]];
      statsChanged = true;
      if (m[5] !== nm[0] || m[6] !== nm[1] || m[7] !== nm[2]) {
        log(`${file}: r${m[0]} ${m[3]} ${hs}:${as} ${m[4]}${st === 0 ? ' (technical)' : ''}${m[5] != null ? ` (was ${m[5]}:${m[6]})` : ''}`);
        m[5] = nm[0]; m[6] = nm[1]; m[7] = nm[2]; changed = true;
      }
    }
    // таблица — как на Хабе; не загрузилась или не сошлась с командами — оставляем прежнюю
    const byHub = Object.fromEntries(L.teams.map(t => [t.hub, t.key]));
    if (tb && tb.length >= L.table.length && tb.every(x => byHub[x.hub] && x.n.every(Number.isFinite) && Number.isFinite(x.pts))) {
      const nt = tb.map(x => [byHub[x.hub], ...x.n, x.pts, x.form]);
      if (JSON.stringify(nt) !== JSON.stringify(L.table)) { L.table = nt; changed = true; log(`${file}: table updated`); }
    } else log(`${file}: table page did not load or did not match, kept`);
    // заявки команд (Teams → иконка состава): ник, ник на Хабе, позиция, id профиля
    const ros = await hubRosters(tid);
    for (const t of L.teams) {
      const nr = ros?.[t.hub]?.map(r => { const o = (t.roster || []).find(x => x[3] === r[3]);   // тот же профиль
        return [r[0] || o?.[0] || '', r[1] || o?.[1] || userOf(t.key, r[0], ''), r[2] || o?.[2] || '', r[3]]; });
      if (!nr || !nr.length || JSON.stringify(nr) === JSON.stringify(t.roster)) continue;
      t.roster = nr; changed = true; log(`${file}: roster of ${t.name} — ${nr.length} players`);
    }
    // выбывшая команда: убираем из её заявки тех, кто уже заявлен за другую
    const taken = new Set(L.teams.filter(t => !t.left).flatMap(t => (t.roster || []).map(r => r[3])).filter(Boolean));
    for (const t of L.teams) if (t.left && (t.roster || []).some(r => taken.has(r[3]))) { t.roster = t.roster.filter(r => !taken.has(r[3])); changed = true; }
    // игроки сезона — заново из статистики матчей, когда она есть по каждому матчу со статистикой
    if (L.matches.every(m => m[7] !== 1 || ms[m[1]])) {
      const np = seasonPlayers(L, ms, L.players || []);
      if (JSON.stringify(np) !== JSON.stringify(L.players)) { L.players = np; changed = true; log(`${file}: ${np.length} players`); }
    }
    if (L.matches.length && L.matches.every(m => m[5] != null) && L.tournament.status !== 'Completed') {
      L.tournament.status = 'Completed'; L.tournament.champion = L.table[0]?.[0] || null; changed = true;
      log(`${file}: season complete, champion ${L.tournament.champion}`);
    }
    if (changed) { L.updated = kyivDate(); fs.writeFileSync(f(file), leagueSerialize(L)); }
  }
  if (statsChanged) {
    const J = JSON.stringify;
    const body = Object.entries(ST).map(([t, m]) => `  ${J(t)}: {\n${Object.entries(m).map(([id, rows]) => `    ${J(id)}: ${J(rows)}`).join(',\n')}\n  }`).join(',\n');
    fs.writeFileSync(f(statsFile), `{\n${body}\n}\n`);
  }
}

// ---------- Transfers between Master League / Excellence League clubs ----------
// Compares the rosters of the current seasons with moves.json "home" (the club each Hub profile belongs to).
// A player can be registered in both leagues, drop out of a roster and come back, so a move counts only when
// the home club no longer has the player and another club does. lists: [{league, teams}], Master League first.
function applyMoves(M, lists, at) {
  const now = {}, who = {}; let changed = false;
  for (const { league, teams } of lists) {
    for (const t of [...teams].sort((a, b) => !!a.left - !!b.left)) {
      if (!t.hub) continue;
      const c = { color: t.color, league, logo: t.logo, name: t.name }, o = M.clubs[t.hub];
      if (!o || Object.keys(c).some(k => o[k] !== c[k])) { M.clubs[t.hub] = c; changed = true; }
      for (const r of t.roster || []) if (r[3]) { (now[r[3]] ||= []).push(t.hub); who[r[3]] ||= r; }
    }
  }
  for (const [pid, hubs] of Object.entries(now)) {
    const home = M.home[pid];
    if (home && hubs.includes(home)) continue;
    M.home[pid] = hubs[0]; changed = true;
    if (!home) continue;   // впервые в лигах — это не переход
    M.moves.unshift([at, pid, who[pid][0], who[pid][1], home, hubs[0]]);
    log(`transfer: ${who[pid][0]} ${M.clubs[home]?.name} -> ${M.clubs[hubs[0]].name}`);
  }
  return changed;
}

function movesSerialize(M) {
  const J = JSON.stringify, obj = o => `{\n${Object.entries(o).map(([k, v]) => `    ${J(k)}: ${J(v)}`).join(',\n')}\n  }`;
  return `{\n  "_comment": ${J(M._comment)},\n  "updated": ${J(M.updated)},\n  "clubs": ${obj(M.clubs)},\n  "home": ${obj(M.home)},\n  "moves": [\n${M.moves.map(x => '    ' + J(x)).join(',\n')}\n  ]\n}\n`;
}

async function moves() {
  if (!fs.existsSync(f('moves.json'))) return;
  const M = readJson('moves.json'), lists = [];
  for (const league of ['master', 'excellence']) {
    // последний сезон, в котором уже есть заявки команд (завершённый тоже: игроки остаются в своих клубах)
    const s = [...(readJson(`${league}.json`).seasons || [])].reverse().find(s => s.file && !s.soon && /^[\w.-]+\.json$/.test(s.file)
      && fs.existsSync(f(s.file)) && (readJson(s.file).teams || []).some(t => t.roster?.length));
    if (s) lists.push({ league, teams: readJson(s.file).teams });
  }
  const at = new Date().toISOString().slice(0, 19) + 'Z';
  if (!applyMoves(M, lists, at)) return;
  M.updated = kyivDate();
  fs.writeFileSync(f('moves.json'), movesSerialize(M));
}

// ---------- run ----------
browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'ru-RU', timezoneId: 'Europe/Kyiv' });
page = await ctx.newPage();
for (const [name, fn] of [['draft', draft], ['friday', friday], ['leagues', leagues], ['moves', moves]]) {
  try { await fn(); } catch (e) { console.error(`${name} failed:`, e.message); process.exitCode = 1; }
}
await browser.close();
