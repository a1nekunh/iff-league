// Auto-update of the IFF site from Strikers Hub. Runs in GitHub Actions (see .github/workflows/update.yml).
// Reads public Hub pages in a headless browser, the same way a visitor sees them:
//  - Draft Tournament: score of every finished match -> league.json (hs/as),
//    player stats of each finished match -> hub.json (counted once, ids kept in hub.json "draftCounted").
//  - Friday Cup: registered teams of the current edition -> friday.json (+ new team logos in logos/).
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
        return { name: nm ? nm.innerText.trim() : c[0].innerText.trim(), pos: pos ? pos.innerText.trim() : '', g: num(1), a: num(2), p: num(3), df: num(4), ct: num(5), pk: num(6), sl: num(7) };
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
          const s = hub.players[key];
          const games = s.matches || 0;
          const wins = Math.round(((s.winrate || 0) * games) / 100) + (won ? 1 : 0);
          s.goals = (s.goals || 0) + p.g;
          s.assists = (s.assists || 0) + p.a;
          s.passes = (s.passes || 0) + p.p;
          s.def = (s.def || 0) + p.pk + p.sl;
          s.gk = (s.gk || 0) + p.df + p.ct;
          s.matches = games + 1;
          s.winrate = Math.round((wins / s.matches) * 100);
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
    if (!/Draft Tournament/.test(hub._comment)) hub._comment = hub._comment.replace('Play-offs.', 'Play-offs, Draft Tournament.');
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

// ---------- run ----------
browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'ru-RU', timezoneId: 'Europe/Kyiv' });
page = await ctx.newPage();
for (const [name, fn] of [['draft', draft], ['friday', friday]]) {
  try { await fn(); } catch (e) { console.error(`${name} failed:`, e.message); process.exitCode = 1; }
}
await browser.close();
