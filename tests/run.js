// Prove automatiche di RDDC: avvia un piccolo server statico, apre l'app in Chromium
// (Playwright) e controlla le funzioni principali. La sincronizzazione usa una finta API GitHub.
// Uso: npm test   (oppure: node tests/run.js)
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const SERVE = new Set(['index.html', 'sw.js', 'manifest.webmanifest', 'traduzioni.json', 'telefoni.json', 'icon.svg', 'icon-192.png', 'icon-512.png']);
const TYPES = { html: 'text/html', js: 'application/javascript', json: 'application/json', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png' };
const server = http.createServer((req, res) => {
  const f = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)) || 'index.html';
  if (!SERVE.has(f)) { res.writeHead(404); return res.end(); }   // niente collezione.json: si parte da vuoto
  res.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' });
  fs.createReadStream(path.join(ROOT, f)).pipe(res);
});

// ---------- finta API GitHub (Git Data API) ----------
const gh = { blobs: new Map(), trees: new Map(), commits: new Map(), ref: 'c0', n: 0 };
const sha = b => crypto.createHash('sha1').update(b).digest('hex');
const putBlob = buf => { const s = sha(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])); gh.blobs.set(s, buf); return s; }; // impronta come la calcola Git
const putTree = ents => { const s = sha(JSON.stringify(ents) + Math.random()); gh.trees.set(s, ents); return s; };
gh.commits.set('c0', { tree: putTree([{ path: 'index.html', sha: putBlob(Buffer.from('x')), type: 'blob', mode: '100644' }]), parents: [] });
const ghFiles = () => new Map(gh.trees.get(gh.commits.get(gh.ref).tree).map(e => [e.path, gh.blobs.get(e.sha)]));
// 2.39: file messi (o tolti con null) direttamente nel repository finto, con un commit
const ghSeed = files => { const base = new Map(gh.trees.get(gh.commits.get(gh.ref).tree).map(e => [e.path, e])); for (const [p, b] of Object.entries(files)) b === null ? base.delete(p) : base.set(p, { path: p, sha: putBlob(b), type: 'blob', mode: '100644' }); const c = 'c' + (++gh.n); gh.commits.set(c, { tree: putTree([...base.values()]), parents: [gh.ref], message: 'prova', date: new Date(Date.now() + gh.n * 1000).toISOString() }); gh.ref = c; };
const wav = (sec, hz) => { const sr = 8000, n = sr * sec, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * hz / sr) * 6000), 44 + i * 2); return b; };
async function ghApi(route) {
  const req = route.request(), m = req.method(), p = new URL(req.url()).pathname.replace(/^\/repos\/test\/RDDC\/?/, '');
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS', 'content-type': 'application/json' };
  const J = (o, s = 200) => route.fulfill({ status: s, headers: H, body: JSON.stringify(o) });
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
  if (req.headers()['authorization'] !== 'Bearer TOKEN') return J({ message: 'Bad credentials' }, 401);
  if (p === '') return J({ full_name: 'test/RDDC' });
  if (m === 'GET' && p === 'git/ref/heads/main') return J({ object: { sha: gh.ref } });
  let x;
  if (m === 'GET' && (x = p.match(/^git\/commits\/(\w+)$/))) return J({ tree: { sha: gh.commits.get(x[1]).tree } });
  if (m === 'GET' && (x = p.match(/^git\/trees\/(\w+)$/))) return J({ tree: gh.trees.get(x[1]) });
  if (m === 'GET' && (x = p.match(/^git\/blobs\/(\w+)$/))) return route.fulfill({ status: 200, headers: { ...H, 'content-type': 'application/octet-stream' }, body: gh.blobs.get(x[1]) });
  const b = m === 'GET' ? null : JSON.parse(req.postData() || '{}');
  if (m === 'POST' && p === 'git/blobs') return J({ sha: putBlob(Buffer.from(b.content, b.encoding === 'base64' ? 'base64' : 'utf8')) }, 201);
  if (m === 'POST' && p === 'git/trees') { const base = new Map(gh.trees.get(b.base_tree).map(e => [e.path, e])); b.tree.forEach(e => e.sha === null ? base.delete(e.path) : base.set(e.path, e)); return J({ sha: putTree([...base.values()]) }, 201); }
  if (m === 'POST' && p === 'git/commits') { const s = 'c' + (++gh.n); gh.commits.set(s, { tree: b.tree, parents: b.parents, message: b.message, date: new Date(Date.now() + gh.n * 1000).toISOString() }); return J({ sha: s }, 201); }
  if (m === 'GET' && p === 'commits') { const out = []; for (let c = gh.ref; c && gh.commits.get(c); c = (gh.commits.get(c).parents || [])[0]) { const x = gh.commits.get(c); out.push({ sha: c, commit: { message: x.message || 'inizio', committer: { date: x.date || '2026-01-01T00:00:00Z' } } }); } return J(out); }
  if (m === 'PATCH' && p === 'git/refs/heads/main') { if (gh.commits.get(b.sha).parents[0] !== gh.ref) return J({ message: 'Update is not a fast forward' }, 422); gh.ref = b.sha; return J({ object: { sha: b.sha } }); }
  /* 2.39: cartella musica/ (elenco e file grezzo) */
  if (m === 'GET' && p === 'contents/musica') { const L = gh.trees.get(gh.commits.get(gh.ref).tree).filter(e => /^musica\/[^/]+$/.test(e.path)); return L.length ? J(L.map(e => ({ type: 'file', name: e.path.slice(7), sha: e.sha, size: gh.blobs.get(e.sha).length, download_url: null }))) : J({ message: 'Not Found' }, 404); }
  if (m === 'GET' && (x = p.match(/^contents\/musica\/(.+)$/))) { const f = ghFiles().get('musica/' + decodeURIComponent(x[1])); return f ? route.fulfill({ status: 200, headers: { ...H, 'content-type': 'audio/wav' }, body: f }) : J({ message: 'Not Found' }, 404); }
  return J({ message: 'not mocked ' + m + ' ' + p }, 404);
}

// ---------- mini harness ----------
let failed = 0, passed = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); passed++; results.push('  ✓ ' + name); }
  catch (e) { failed++; results.push('  ✗ ' + name + '\n      ' + String(e && e.message || e).split('\n')[0]); }
}
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg || 'valore'}: atteso ${JSON.stringify(b)}, ottenuto ${JSON.stringify(a)}`); }
function ok(v, msg) { if (!v) throw new Error(msg || 'condizione falsa'); }

(async () => {
  await new Promise(r => server.listen(0, r));
  const URL0 = `http://localhost:${server.address().port}/index.html`;
  const browser = await chromium.launch();
  const errors = [];
  async function phone(name, opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', ...opts });
    await ctx.route('https://api.github.com/**', ghApi);
    await ctx.route(/^https:\/\/(api\.mymemory|cdn\.jsdelivr|[^/]*everymac|[^/]*wikipedia\.org|www\.ifixit\.com|theapplewiki\.com|live\.icecat\.biz|api\.microlink\.io)/, r => r.abort());
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    await p.goto(URL0); await p.waitForFunction(() => typeof devices !== 'undefined' && typeof saveDev === 'function');
    return p;
  }
  const seed = (p, list) => p.evaluate(async L => { for (const d of L) { d.creato = Date.now(); await saveDev(d); } render(); }, list);

  const p = await phone('A');
  await seed(p, [
    { id: 'a', nome: 'iMac G3 Bondi', marca: 'Apple', tipologia: 'All-in-one', anno: 1998, luogo: 'Damiano', stato: 'Funzionante', acq_anno: 2010, acq_prezzo: 50, valore: 200, seriale: 'W88401234AB' },
    { id: 'b', nome: 'iMac G3 Blueberry', marca: 'Apple', tipologia: 'All-in-one', anno: 1999, luogo: 'Damiano', acq_anno: 2015, acq_prezzo: 80, valore: 150 },
    { id: 'c', nome: 'MacBook Pro 13"', marca: 'Apple', tipologia: 'Portatile', anno: 2012, luogo: 'Alex', ram: '4 GB DDR3', identifier: 'MacBookPro9,2' },
    { id: 'r', nome: 'RAM 4 GB', tipologia: 'Ricambio', part_cat: 'RAM', quantita: 2, compat: ['c'], luogo: 'Alex' },
    { id: 'r2', nome: 'Batteria A1322', tipologia: 'Ricambio', part_cat: 'Batteria', part_compat: 'MacBookPro9,2', luogo: 'Alex' },
  ]);

  await test('la lista mostra gli oggetti e la ricerca filtra', async () => {
    eq(await p.locator('#list [data-id]').count(), 5, 'oggetti in lista');
    await p.fill('#q', 'blueberry'); await p.waitForTimeout(250);
    eq(await p.locator('#list [data-id]').count(), 1, 'risultati della ricerca');
    await p.fill('#q', ''); await p.waitForTimeout(250);
  });

  await test('decodifica del numero di serie Apple', async () => {
    const r = await p.evaluate(() => [decodeSerial('W88401234AB', 1998), decodeSerial('C02J1234DTY3', 2012), decodeSerial('1234567890', 2000)]);
    ok(/Shanghai/.test(r[0].fabbrica) && r[0].anno === 1998, 'seriale a 11 caratteri: ' + JSON.stringify(r[0]));
    ok(r[1].anno === 2012 && /China|Cina/i.test(r[1].fabbrica), 'seriale a 12 caratteri: ' + JSON.stringify(r[1]));
    ok(r[2] && r[2].nota, 'seriale a 10 caratteri: solo una nota');
  });

  await test('magazzino ricambi: compatibili sicuri e probabili', async () => {
    const r = await p.evaluate(() => { const x = partsFor(devices.find(d => d.id === 'c')); return { s: x.sure.map(d => d.id), m: x.maybe.map(d => d.id) }; });
    eq(r.s, ['r'], 'ricambi collegati'); eq(r.m, ['r2'], 'ricambi probabili');
  });

  await test('selezione multipla: sposta di luogo e registra lo spostamento', async () => {
    await p.click('[data-selon]');
    await p.click('[data-id="a"]'); await p.click('[data-id="b"]');
    eq(await p.evaluate(() => SELM.size), 2, 'selezionati');
    await p.click('[data-b="luogo"]'); await p.click('[data-l="Alex"]'); await p.waitForTimeout(500);
    const r = await p.evaluate(() => ['a', 'b'].map(id => { const d = devices.find(x => x.id === id); return [d.luogo, d.spostamenti.length, d.spostamenti[0].da]; }));
    eq(r, [['Alex', 1, 'Damiano'], ['Alex', 1, 'Damiano']], 'luogo e storico');
    eq(await p.evaluate(() => [SELM, stack.length, history.state.p]), [null, 0, 0], 'uscita dalla selezione');
  });

  await test('selezione multipla: elimina e annulla', async () => {
    await p.click('[data-selon]'); await p.click('[data-id="b"]');
    await p.click('[data-b="del"]'); await p.click('.modal [data-y]'); await p.waitForTimeout(300);
    ok(!(await p.evaluate(() => devices.some(d => d.id === 'b'))), 'eliminato');
    await p.click('#toast button'); await p.waitForTimeout(300);
    ok(await p.evaluate(() => devices.some(d => d.id === 'b')), 'ripristinato');
  });

  await test('confronto affiancato con «solo differenze»', async () => {
    await p.evaluate(() => openCompare(devices.filter(d => d.id === 'a' || d.id === 'b')));
    const all = await p.locator('.cmp .lab').count();
    await p.check('#onlyd');
    const diff = await p.locator('.cmp .lab').count();
    ok(diff < all && diff > 1, `righe ${all} → ${diff}`);
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('inventario per luogo: presente, non trovato, altrove', async () => {
    await p.evaluate(() => openInventory()); await p.click('[data-il="Alex"]');
    await p.click('[data-ivd="a"] [data-iv="ok"]'); await p.waitForTimeout(150);
    await p.click('[data-ivd="b"] [data-iv="no"]'); await p.waitForTimeout(150);
    await p.click('[data-ivd="c"] [data-iv="mv"]'); await p.click('[data-cl="Damiano"]'); await p.waitForTimeout(300);
    const r = await p.evaluate(() => { const g = id => devices.find(x => x.id === id); return [!!g('a').verificato, !!g('b').verificato, g('c').luogo, g('c').spostamenti.length, Object.keys(LS.get('rd_inv').st).length]; });
    eq(r, [true, false, 'Damiano', 1, 3], 'esito inventario');
    await p.click('#ivend'); await p.click('#ivtag'); await p.click('#ivclose'); await p.waitForTimeout(400);
    eq(await p.evaluate(() => [LS.get('rd_inv', null), devices.find(x => x.id === 'b').tags]), [null, ['Da cercare']], 'chiusura');
  });

  await test('statistiche e ordinamenti per valore', async () => {
    await p.evaluate(() => openStats());
    const t = await p.evaluate(() => stack[stack.length - 1].textContent);
    for (const k of ['Spesa per anno di acquisto', 'Valore per luogo', 'Da quanto li possiedi']) ok(t.includes(k), 'manca: ' + k);
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
    eq(await p.evaluate(() => { S.sort = 'valore_d'; return devices.slice().sort(sorter()).slice(0, 2).map(d => d.id); }), ['a', 'b'], 'ordine per valore');
    await p.evaluate(() => { S.sort = 'nome'; render(); });
  });

  await test('unione per campo: modifiche a campi diversi non si perdono', async () => {
    const r = await p.evaluate(() => {
      const base = { id: 'm', nome: 'X', luogo: 'Alex', note: '', modificato: 1, fts: { nome: 1, luogo: 1, note: 1 } };
      const l = { ...base, luogo: 'Damiano', modificato: 5, fts: { ...base.fts, luogo: 5 } };
      const rr = { ...base, note: 'nuova', modificato: 6, fts: { ...base.fts, note: 6 } };
      const out = fieldMerge(l, rr).out; return [out.luogo, out.note];
    });
    eq(r, ['Damiano', 'nuova'], 'unione');
  });

  await test('sincronizzazione GitHub: foto in foto/, unione tra due telefoni, file orfani rimossi', async () => {
    const A = await phone('A2'), B = await phone('B2');
    for (const x of [A, B]) await x.evaluate(() => LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }));
    const sync = x => x.evaluate(() => ghSync(true));
    const img = await A.evaluate(() => { const v = document.createElement('canvas'); v.width = v.height = 40; v.getContext('2d').fillRect(0, 0, 40, 40); return v.toDataURL('image/jpeg', .8); });
    await A.evaluate(async img => { await saveDev({ id: 's', nome: 'Macintosh SE', luogo: 'Alex', foto: [img], thumb: img, creato: Date.now() }); }, img);
    await sync(A);
    let files = [...ghFiles().keys()];
    ok(files.includes('collezione.json'), 'collezione.json');
    eq(files.filter(f => f.startsWith('foto/')).length, 1, 'foto caricate in foto/');
    ok(!files.some(f => /^\d+\//.test(f)), 'nessuna cartella numerata');
    await sync(B);
    await A.evaluate(async () => { const d = devices.find(x => x.id === 's'); d.luogo = 'Damiano'; await saveDev(d); });
    await B.evaluate(async () => { const d = devices.find(x => x.id === 's'); d.note = 'Revisionato'; await saveDev(d); });
    await sync(B); await sync(A); await sync(B);
    for (const x of [A, B]) eq(await x.evaluate(() => { const d = devices.find(y => y.id === 's'); return [d.luogo, d.note]; }), ['Damiano', 'Revisionato'], 'unione tra telefoni');
    await A.evaluate(async () => { const d = devices.find(x => x.id === 's'); d.foto = []; d.thumb = ''; await saveDev(d); });
    await sync(A);
    files = [...ghFiles().keys()];
    eq(files.filter(f => f.startsWith('foto/')).length, 0, 'foto non più usata rimossa');
    const ref = gh.ref; await sync(A); await sync(B); await sync(A);
    eq(gh.ref, ref, 'nessun commit inutile');
    await A.context().close(); await B.context().close();
  });

  await test('accessori: dizionario dei codici e scelta della sezione giusta nelle pagine raggruppate', async () => {
    const r = await p.evaluate(() => {
      const l = accLocal('a1424'), m = accLocal('Mouse M5769');
      const secs = ['Magic Mouse', 'Magic Mouse – 1st generation (A1296)', 'Magic Mouse – 2nd generation (A1657)', 'Apple Pro Mouse (M5769)'];
      const best = q => secs.slice().sort((a, b) => secScore(q, b) - secScore(q, a))[0];
      return [l.fields.nome, l.fields.acc_connettore, m.fields.nome, best('Magic Mouse 2'), best('A1296'), best('apple pro mouse'), accTipo('Apple keyboards'), accTipo('MagSafe')];
    });
    eq(r, ['Alimentatore MagSafe 2 da 85 W', 'MagSafe 2', 'Apple Pro Mouse', 'Magic Mouse – 2nd generation (A1657)', 'Magic Mouse – 1st generation (A1296)', 'Apple Pro Mouse (M5769)', 'Tastiera', 'Alimentatore / caricabatterie'], 'risultati');
  });

  await test('accessori: ricerca dal menu «+» compila il modulo (anche senza rete)', async () => {
    await p.click('#fab'); await p.click('[data-a="lookacc"]');
    await p.fill('#lq', 'A1424'); await p.click('#lg');
    await p.waitForSelector('[data-a="0"]', { timeout: 20000 });
    await p.click('[data-a="0"]'); await p.waitForSelector('[data-use]'); await p.click('[data-use]');
    await p.waitForSelector('#f', { timeout: 20000 });
    const v = await p.evaluate(() => ['nome', 'tipologia', 'modello', 'acc_connettore', 'acc_uscita'].map(n => document.querySelector(`#f [name="${n}"]`).value));
    eq(v, ['Alimentatore MagSafe 2 da 85 W', 'Alimentatore / caricabatterie', 'A1424', 'MagSafe 2', '20 V 4,25 A – 85 W'], 'modulo');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('esemplari dentro l\'oggetto: «duplica» → schede dei pezzi, colori propri, filtri, una voce nell\'elenco, unisci', async () => {
    await seed(p, [{ id: 'm1', nome: 'iPod touch 5', marca: 'Apple', tipologia: 'Lettore musicale', anno: 2012, quantita: 1, stato: 'Funzionante', luogo: 'Alex', colore: 'Nero', storage: '32 GB', acq_prezzo: '20' },
      { id: 'k1', nome: 'Apple Pro Keyboard', tipologia: 'Tastiera', stato: 'Funzionante', luogo: 'Alex', seriale: 'KY1' },
      { id: 'k2', nome: 'Apple Pro Keyboard', tipologia: 'Tastiera', stato: 'Non funzionante', luogo: 'Damiano', note: 'tasto E rotto' }]);
    await p.evaluate(() => openForm(devices.find(d => d.id === 'm1'))); await p.waitForSelector('.usub [data-udup]');
    eq(await p.evaluate(() => { const pg = stack[stack.length - 1]; return [pg.querySelector('[name="quantita"]').closest('.uhid') !== null, /1 esemplare/.test(pg.querySelector('.usub').textContent)]; }), [true, true], 'la quantità non si scrive a mano: la contano gli esemplari');
    await p.evaluate(() => stack[stack.length - 1].querySelector('.usub [data-udup]').click()); await p.waitForTimeout(200);
    eq(await p.evaluate(() => { const pg = stack[stack.length - 1]; return [pg.querySelectorAll('.usub [data-uct]').length, pg.querySelector('[name="stato"]').closest('.uhid') !== null, pg.querySelector('.usub [data-uf="colore"]').value, pg.querySelector('.usub [data-uf="storage"]').value, pg.querySelector('.usub .utab.on').dataset.uct]; }), [2, true, 'Nero', '32 GB', '1'], '«duplica»: compare il secondo esemplare con gli stessi dati, da modificare (stato e colore dell\'oggetto nascosti)');
    await p.evaluate(() => { const pg = stack[stack.length - 1]; pg.querySelector('[data-uct="1"]').click(); const set = (k, v) => { const f = pg.querySelector(`.usub [data-uf="${k}"]`); f.value = v; f.dispatchEvent(new Event(f.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }; set('colore', 'Blu'); set('storage', '64 GB'); set('stato', 'Blocco iCloud'); set('acq_prezzo', '15'); set('valore', '40'); set('luogo', 'Damiano'); pg.querySelector('[data-save]').click(); }); await p.waitForTimeout(900);
    eq(await p.evaluate(() => { const d = devices.find(x => x.id === 'm1'); return [d.quantita, d.istanze.map(u => [u.colore, u.storage, u.stato].join('/')), d.acq_prezzo, d.valore, unitsSummary(d), vals(d, 'luogo').sort(), vals(d, 'colore').sort()]; }), [2, ['Nero/32 GB/Funzionante', 'Blu/64 GB/Blocco iCloud'], '35', '40', '1 funzionante, 1 blocco icloud', ['Alex', 'Damiano'], ['Blu', 'Nero']], 'due esemplari con colore, memoria e stato propri; pagato e valore sommati sull\'oggetto');
    eq(await p.evaluate(() => { S.sel = { stato: ['Blocco iCloud'] }; const r = devices.filter(d => pass(d)).map(d => d.id).sort(); S.sel = {}; return r; }), ['m1'], 'filtro per stato: «Blocco iCloud» trova l\'oggetto con quell\'esemplare');
    await p.evaluate(() => goBase()); await p.waitForTimeout(400);
    eq(await p.evaluate(() => [document.querySelectorAll('#list [data-id="m1"]').length, /×2/.test(document.querySelector('#list [data-id="m1"]').textContent)]), [1, true], 'nell\'elenco una sola voce, con ×2');
    await p.evaluate(() => openDetail('m1')); await p.waitForTimeout(400);
    eq(await p.evaluate(() => [...document.querySelectorAll('.page.det .utab[data-ut]')].map(b => b.textContent.trim())), ['n. 1 Nero · 32 GB', 'n. 2 Blu · 64 GB'], 'nella scheda una piccola scheda per esemplare');
    await p.evaluate(() => document.querySelectorAll('.page.det [data-ut]')[1].click()); await p.waitForTimeout(400);
    eq(await p.evaluate(() => { const ub = stack[stack.length - 1].querySelector('.ublock'); return [/Esemplare n\. 2 di 2/.test(ub.textContent), /Blocco iCloud/.test(ub.querySelector('.ukv').textContent), /64 GB/.test(ub.querySelector('.ukv').textContent)]; }), [true, true, true], 'toccando la seconda si vedono i suoi dati (stato, memoria) nella sua scheda');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
    await p.click('[data-selon]'); await p.click('[data-id="k1"]'); await p.click('[data-id="k2"]'); await p.click('[data-b="merge"]'); await p.click('.modal [data-y]'); await p.waitForTimeout(400);
    eq(await p.evaluate(() => [devices.some(x => x.id === 'k2'), devices.find(x => x.id === 'k1').istanze.map(u => u.stato + '/' + u.luogo), devices.find(x => x.id === 'k1').istanze[1].note]), [false, ['Funzionante/Alex', 'Non funzionante/Damiano'], 'tasto E rotto'], 'unisci come esemplari: una voce sola, ognuno con i suoi dati');
    await p.click('#toast button'); await p.waitForTimeout(300);
    eq(await p.evaluate(() => [devices.some(x => x.id === 'k2'), !!devices.find(x => x.id === 'k1').istanze]), [true, false], 'annulla unione');
  });

  await test('ricerca per nome: tabelle dei modelli con rowspan e scelta del modello', async () => {
    const r = await p.evaluate(() => {
      const wt = '\n{| class="wikitable"\n! Generation\n! "A" or "M" Number\n! Internal Name\n! Color\n|-\n| iMac G3\n| rowspan="2" | M4984\n| rowspan="2" | iMac,1\n| Bondi Blue\n|-\n| iMac G3 (Fruit Colors)\n| Blueberry\n|}';
      const t = wikiTable(wt)[0];
      const idx = [['iMac G3', 'M4984', 'iMac,1', 'Mac'], ['iMac G3 (Fruit Colors)', 'M4984', 'iMac,1', 'Mac'], ['iMac G4 (Flat Panel)', '', 'PowerMac4,2', 'Mac'], ['PowerBook G4 (12-inch DVI)', 'A1010', '', 'Mac']];
      return [t.rows[1], nameMatches('imac g3', idx).map(x => x[0]), nameMatches('powerbook 12', idx).map(x => x[1]), looksLikeCode('iMac G3'), looksLikeCode('PowerMac2,1'), looksLikeCode('A1424')];
    });
    eq(r, [['iMac G3 (Fruit Colors)', 'M4984', 'iMac,1', 'Blueberry'], ['iMac G3', 'iMac G3 (Fruit Colors)'], ['A1010'], false, true, true], 'risultati');
  });

  await test('annunci: link condiviso → anteprima → nuovo desiderio con prezzo', async () => {
    await p.route('https://r.jina.ai/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ data: { title: 'Macintosh Classic II | Vinted', description: 'Funzionante', content: '![](https://x/logo.svg) Prezzo 1.180,50 € ' } }) }));
    await p.evaluate(() => openShared({ files: [], meta: { title: '', text: 'Guarda: https://www.vinted.it/items/1-mac', url: '' } }));
    await p.waitForSelector('[data-sa="wish"]'); await p.click('[data-sa="wish"]');
    await p.waitForSelector('[data-to="new"]');
    eq(await p.evaluate(() => [$('#at').value, $('#ap').value, $('#as').value]), ['Macintosh Classic II', '1180.5', 'Vinted'], 'anteprima');
    await p.fill('#ap', '150'); await p.click('[data-to="new"]'); await p.waitForSelector('#f');
    await p.fill('#f [name=w_budget]', '200'); await p.evaluate(() => document.querySelector('[data-save]').click()); await p.waitForTimeout(500);
    const r = await p.evaluate(() => { const d = devices.find(x => x.wish && x.nome === 'Macintosh Classic II'); return [d.annunci.length, d.annunci[0].prezzo, d.w_link, annMeta(d).replace(/<[^>]+>/g, '')]; });
    eq(r, [1, '150', 'https://www.vinted.it/items/1-mac', '🏷️ 1 annuncio · € 150 ✓'], 'desiderio');
    await p.unroute('https://r.jina.ai/**'); await p.evaluate(() => { S.view = 'col'; goBase(); render(); }); await p.waitForTimeout(300);
  });

  await test('annunci da screenshot: dal testo letto a titolo, prezzo, descrizione', async () => {
    const r = await p.evaluate(() => {
      const ocr = '12:41 87%\n< Indietro Condividi Salva\nMacintosh Classic Il con tastiera e\nmouse\n180 €\nMilano (MI) - Oggi alle 10:15\nSpedizione disponibile\nDescrizione\nVendo Macintosh Classic Il perfettamente funzionante,\navvia System 7.1.\nCaratteristiche\nCondizione Usato - Buone condizioni\nAnnunci simili\niMac G3 Bondi 90 €\nContatta';
      const ebay = 'eBay\nApple iMac G3 233 MHz Bondi Blue\nEUR 249,00\nSpedizione gratuita\nDescrizione dell\'oggetto\nFunziona, tastiera inclusa\nInformazioni sul venditore';
      const a = parseListingText(ocr), b = parseListingText(ebay);
      return [a.titolo, a.prezzo, a.luogo, a.condizione, a.desc, b.titolo, b.prezzo, b.sito, b.desc, annTitle('Guarda Apple iMac G3 su eBay!')];
    });
    eq(r, ['Macintosh Classic II con tastiera e mouse', '180', 'Milano (MI)', 'Usato - Buone condizioni', 'Vendo Macintosh Classic II perfettamente funzionante, avvia System 7.1.',
      'Apple iMac G3 233 MHz Bondi Blue', '249', 'eBay', 'Funziona, tastiera inclusa', 'Apple iMac G3'], 'lettura');
  });

  await test('annunci: note, caratteristiche e configurazione per ogni annuncio', async () => {
    await p.evaluate(async () => { await saveDev({ id: 'w9', wish: true, nome: 'MacBook 2008 - 2015', annunci: [{ id: 'a9', url: 'https://www.subito.it/x.htm', sito: 'Subito', titolo: 'MacBook Pro 17" 2010', prezzo: '380' }], creato: Date.now() }); openDetail('w9'); });
    await p.click('[data-annedit="a9"]'); await p.fill('#acf', '17" 2010, i7'); await p.click('[data-atg="Caricabatterie incluso"]'); await p.fill('#ant', 'Graffi sul coperchio'); await p.click('#eok'); await p.waitForTimeout(400);
    const r = await p.evaluate(() => { const a = devices.find(d => d.id === 'w9').annunci[0]; return [a.config, a.etichette, a.note, devices.find(d => d.id === 'w9')._i.includes('graffi'), !!document.querySelector('.annn')]; });
    eq(r, ['17" 2010, i7', ['Caricabatterie incluso'], 'Graffi sul coperchio', true, true], 'note annuncio');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('transizioni: la scheda si apre e si chiude senza lasciare pagine o nomi di transizione', async () => {
    await p.evaluate(() => { S.view = 'col'; S.q = ''; render(); });
    const id = await p.evaluate(() => document.querySelector('#list [data-id]').dataset.id);
    await p.click(`#list [data-id="${id}"]`); await p.waitForTimeout(600);
    eq(await p.evaluate(() => stack.length), 1, 'scheda aperta');
    await p.evaluate(() => history.back()); await p.waitForTimeout(700);
    eq(await p.evaluate(() => [stack.length, document.querySelectorAll('.page').length, [...document.querySelectorAll('*')].filter(x => x.style && x.style.viewTransitionName).length]), [0, 0, 0], 'dopo indietro');
    eq(await p.evaluate(() => /class="ldr ld-ann"/.test(loader('ann', 'x')) && /ld-mac/.test(loader(ldKind('Cerco su EveryMac…'), 'x'))), true, 'animazioni di attesa');
  });

  await test('manutenzione: giro di accensioni e ricariche, stato batteria, Oggi e calendario', async () => {
    await p.evaluate(async () => {
      const old = addMonths(today(), -8), rec = addMonths(today(), -1);
      for (const d of [
        { id: 'mp', nome: 'PowerBook G4', tipologia: 'Portatile', luogo: 'Alex', man_on: old, man_charge: old, batt_stato: 'Regge' },
        { id: 'mi', nome: 'iBook G3', tipologia: 'Portatile', luogo: 'Alex', man_on: rec, batt_stato: 'Morta' },
        { id: 'ms', nome: 'Macintosh SE', tipologia: 'All-in-one', luogo: 'Damiano', man_on: rec },
        { id: 'mu', nome: 'MacBook Pro 2017', tipologia: 'Portatile', ruolo: 'In uso' }]) { d.creato = Date.now(); await saveDev(d); }
      S.view = 'col'; S.q = ''; S.sel = {}; render();
    });
    const due = await p.evaluate(() => manDue().filter(t => ['mp', 'mi', 'ms', 'mu'].includes(t.d.id)).map(t => t.d.id + (t.st.dueOn ? '+on' : '') + (t.st.dueCh ? '+ch' : '')));
    eq(due, ['mp+on+ch'], 'da fare (batteria morta, fissi recenti e oggetti in uso esclusi)');
    eq(await p.evaluate(() => [manTargets(devices.find(d => d.id === 'mu')).length, missing(devices.find(d => d.id === 'mu')).length, !!document.querySelector('.oggi #manB'), !!document.querySelector('.oggi #warB')]), [0, 0, true, false], 'oggetti in uso e scheda Oggi');
    await p.click('#manB'); await p.click('[data-mid="mp"] [data-mg="on"]'); await p.click('[data-mid="mp"] [data-mg="charge"]'); await p.waitForTimeout(300);
    eq(await p.evaluate(() => { const d = devices.find(x => x.id === 'mp'); return [d.man_on === today(), d.man_charge === today(), d.manutenzioni.map(m => m.tipo), manState({ d, u: null }).dueOn]; }), [true, true, ['on', 'charge'], false], 'giro');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
    const ics = await p.evaluate(() => buildICS());
    ok(/BEGIN:VCALENDAR/.test(ics) && /SUMMARY:⚡ Accendere: PowerBook G4/.test(ics) && /SUMMARY:🔋 Ricaricare: PowerBook G4/.test(ics) && !/garanzia/i.test(ics) && !/Ricaricare: iBook/.test(ics), 'calendario');
    eq(await p.evaluate(() => buildICS() === buildICS()), true, 'calendario stabile (nessun commit inutile)');
  });

  await test('raccolte, ruolo e «Va con» per singolo esemplare', async () => {
    await p.evaluate(async () => { for (const d of [{ id: 'atv', nome: 'Apple TV', tipologia: 'Lettore multimediale', raccolta: 'Apple' }, { id: 'gba', nome: 'GBA SP', tipologia: 'Console', raccolta: 'Console' }, { id: 'rem', nome: 'Apple Remote', tipologia: 'Accessorio', quantita: 2 }]) { d.creato = Date.now(); await saveDev(d); } render(); });
    eq(await p.evaluate(() => { const r = museumItems().filter(d => ['atv', 'gba'].includes(d.id)).map(roomOf); return [r, val(devices.find(d => d.id === 'mu'), 'ruolo')]; }), [['Apple', 'Console'], 'In uso'], 'sale per raccolta e ruolo');
    await p.evaluate(async () => { const r = devices.find(d => d.id === 'rem'); r.istanze = [{ id: 'ru1', collegato: 'atv' }, { id: 'ru2' }]; syncUnits(r); await saveDev(r); });
    await p.evaluate(() => openDetail('atv')); await p.waitForTimeout(300);
    ok(await p.evaluate(() => /Accessori collegati \(1\)/.test(stack[stack.length - 1].textContent) && /esemplare n\. 1/.test(stack[stack.length - 1].textContent)), 'telecomando collegato come esemplare');
    eq(await p.evaluate(() => missing(devices.find(d => d.id === 'rem')).includes('collegato')), false, 'esemplare sciolto non conta come mancante');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('laboratorio: collaudo con guasti → progetto di restauro con fasi', async () => {
    await p.evaluate(async () => { for (const d of [{ id: 'lt', nome: 'PowerBook G3 Pismo', tipologia: 'Portatile', luogo: 'Alex', stato: 'Da testare', marca: 'Apple' }]) { d.creato = Date.now(); await saveDev(d); } S.view = 'col'; S.q = ''; S.sel = {}; render(); });
    ok(await p.evaluate(() => !!document.querySelector('.oggi #labC') && toTest().some(x => x.d.id === 'lt')), 'Oggi: da collaudare');
    eq(await p.evaluate(() => vals(devices.find(d => d.id === 'lt'), 'lab')), ['Da collaudare', 'Mai collaudato'], 'filtro laboratorio');
    await p.evaluate(() => openDetail('lt')); await p.click('[data-colnew]');
    eq(await p.evaluate(() => [...document.querySelectorAll('.crow>span')].map(x => x.firstChild.textContent).slice(0, 2)), ['Si accende', 'Avvia il sistema operativo'], 'voci per portatile');
    const bi = await p.evaluate(() => [...document.querySelectorAll('.crow')].findIndex(x => /^Batteria/.test(x.textContent)));
    await p.click(`.crow[data-ci="${bi}"] [data-ce="ko"]`); await p.fill(`[data-cm="${bi}"]`, 'non tiene la carica');
    await p.click('.crow[data-ci="8"] [data-ce="na"]'); await p.click('[data-call]');
    await p.click('#csv'); await p.click('.modal [data-y]'); await p.waitForTimeout(400);
    const r = await p.evaluate(() => { const d = devices.find(x => x.id === 'lt'), c = d.collaudi[0], pr = d.progetti[0]; return [c.esito, c.r.filter(x => x.e === 'ko').map(x => x.t + ':' + x.m), d.stato, d.man_on === today(), pr.fasi.map(f => f.t), !!document.querySelector('#ptt')]; });
    eq(r, ['ko', ['Batteria:non tiene la carica'], 'Funzionante', true, ['Riparare: Batteria (non tiene la carica)', 'Collaudo finale'], true], 'collaudo, stato e progetto');
    eq(await p.evaluate(() => devices.find(x => x.id === 'lt').batt_stato), 'Tampona ma non regge', '2.36: la batteria va nel suo campo');
    ok(await p.evaluate(() => /1 ✗ \(Batteria: non tiene la carica\)/.test(collSum(devices.find(x => x.id === 'lt').collaudi[0]))), 'riassunto del collaudo');
  });

  await test('laboratorio: pezzi, lista della spesa, magazzino, cronometro e chiusura nel registro', async () => {
    await p.fill('#pzn', 'Batteria Pismo nuova'); await p.fill('#pzp', '45,50'); await p.click('[data-pza]'); await p.waitForTimeout(200);
    eq(await p.evaluate(() => shopList().map(x => [x.z.t, x.z.prezzo, x.z.stato])), [['Batteria Pismo nuova', '45.5', 'Da comprare']], 'lista della spesa');
    await p.click('[data-pzs]'); await p.waitForTimeout(150); await p.click('[data-pzs]'); await p.click('.modal [data-y]'); await p.waitForTimeout(300);
    const part = await p.evaluate(() => { const d = devices.find(x => x.id === 'lt'), z = d.progetti[0].pezzi[0], pt = devices.find(x => x.id === z.part); return [z.stato, pt && pt.tipologia, pt && pt.part_cat, pt && pt.compat, shopList().length]; });
    eq(part, ['Arrivato', 'Ricambio', 'Batteria', ['lt'], 0], 'arrivato → magazzino');
    await p.click('[data-ptim]'); await p.waitForTimeout(100);
    await p.evaluate(() => { const t = timerGet(); t.t0 -= 30 * 60000; LS.set('rd_timer', t); });
    ok(await p.evaluate(() => /cronometro acceso/.test(oggiHTML()) && /⏱/.test(labBadge(devices.find(x => x.id === 'lt')))), 'cronometro in Oggi e sulla scheda');
    await p.click('[data-ptim]'); await p.click('[data-padd="15"]'); await p.waitForTimeout(200);
    await p.click('.pf input[type=checkbox]'); await p.waitForTimeout(200);
    eq(await p.evaluate(() => { const pr = devices.find(x => x.id === 'lt').progetti[0]; return [pr.min, pr.sess.length, pr.fasi[0].ok, pr.stato, timerGet()]; }), [45, 2, true, 'In corso', null], 'tempo e fasi');
    await p.fill('#pno', 'Pismo: batteria sostituita'); await p.dispatchEvent('#pno', 'change'); await p.waitForTimeout(150);
    await p.evaluate(() => { const i = document.querySelector('#psc'); i.value = addDays(today(), 10); i.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(150);
    ok(await p.evaluate(() => /Scadenza progetto: Riparazione: batteria/.test(buildICS())), 'scadenza nel calendario');
    await p.click('[data-pend]'); await p.click('.modal [data-y]'); await p.waitForTimeout(300); await p.click('.modal [data-n]'); await p.waitForTimeout(300);
    const fin = await p.evaluate(() => { const d = devices.find(x => x.id === 'lt'), pr = d.progetti[0], i = d.interventi.find(x => x.proj === pr.id), pt = devices.find(x => x.id === pr.pezzi[0].part); return [pr.stato, pr.fine === today(), i && i.costo, i && /45 min di lavoro/.test(i.desc), pt.montato_su, pr.pezzi[0].stato]; });
    eq(fin, ['Finito', true, '45.5', true, 'lt', 'Montato'], 'chiusura: registro interventi e ricambio montato');
    await p.evaluate(() => openLab('prog')); await p.waitForTimeout(200);
    ok(await p.evaluate(() => /Finiti \(1 · 45 min · € 45,50\)/.test(stack[stack.length - 1].textContent)), 'elenco progetti finiti');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('laboratorio: collaudo pianificato, esito ok → funzionante, guida iFixit nel progetto', async () => {
    await p.evaluate(async () => { await saveDev({ id: 'lc', nome: 'Trinitron KV-21', tipologia: 'Televisore CRT', stato: 'Da riparare', creato: Date.now() }); render(); });
    await p.evaluate(() => openPlanColl(devices.find(d => d.id === 'lc'), null)); await p.click('[data-pn="1"]'); await p.click('#pcs'); await p.waitForTimeout(300);
    ok(await p.evaluate(() => dueList().some(x => x.d.id === 'lc' && x.i.coll) && /Collaudo/.test(buildICS())), 'collaudo in programma');
    await p.evaluate(() => openCollaudo(devices.find(d => d.id === 'lc'), null)); await p.click('[data-call]'); await p.click('#csv'); await p.waitForTimeout(300);
    eq(await p.evaluate(() => { const d = devices.find(x => x.id === 'lc'); return [d.stato, d.collaudi[0].esito, d.interventi[0].fatto, /^Collaudo: 7 ✓/.test(d.interventi[0].desc), collKind(d)]; }), ['Funzionante', 'ok', true, true, 'tv'], 'collaudo ok');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
    await p.context().route('https://www.ifixit.com/api/2.0/search/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ results: [{ guideid: 7, title: 'Trinitron Capacitor Replacement', subject: 'Capacitors', category: 'Sony Trinitron' }] }) }));
    await p.context().route('https://www.ifixit.com/api/2.0/guides/7', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ title: 'Trinitron Capacitor Replacement', url: 'https://www.ifixit.com/Guide/x/7', difficulty: 'Moderate', time_required: '1 hour', steps: [{}, {}], parts: [{ text: 'Capacitor kit' }], tools: [{ text: 'Soldering Iron' }] }) }));
    await p.evaluate(() => { const d = devices.find(x => x.id === 'lc'); const pr = newProject(d, { titolo: 'Revisione CRT', fasi: ['Pulizia interna', 'Collaudo finale'] }); return saveDev(d).then(() => openProject(d, pr.id)); });
    await p.click('[data-pg]'); await p.waitForSelector('[data-gid="7"]'); await p.click('[data-gid="7"]'); await p.waitForSelector('#gadd'); await p.click('#gadd'); await p.waitForTimeout(500);
    eq(await p.evaluate(() => { const pr = devices.find(x => x.id === 'lc').progetti[0]; return [pr.guide.length, pr.pezzi.map(z => z.t + '/' + z.stato), pr.attrezzi, pr.fasi.map(f => f.t), !!document.querySelector('#ptt'), document.querySelectorAll('[data-pzs]').length]; }),
      [1, ['Capacitor kit/Da comprare'], ['Soldering Iron'], ['Pulizia interna', 'Seguire la guida: Trinitron Capacitor Replacement', 'Collaudo finale'], true, 1], 'guida aggiunta e pagina aggiornata');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('laboratorio: statistiche ed esportazioni CSV', async () => {
    await p.evaluate(() => openLab('stat')); await p.waitForTimeout(300);
    const txt = await p.evaluate(() => stack[stack.length - 1].textContent);
    ok(/Progetti finiti\s*1 di 2/.test(txt) && /Ore di lavoro per mese/.test(txt) && /Guasti più frequenti nei collaudi/.test(txt) && /Batteria/.test(txt) && /Stato della collezione/.test(txt), 'statistiche');
    const c = await p.evaluate(() => [LAB_CSV.progetti[1](), LAB_CSV.collaudi[1](), LAB_CSV.pezzi[1](), LAB_CSV.interventi[1](), LAB_CSV.sessioni[1]()]);
    const rows = c.map(x => x.replace(/^﻿/, '').split('\n'));
    ok(rows[0][0].startsWith('"Oggetto";"Esemplare";"Progetto"') && rows[0].some(r => /"PowerBook G3 Pismo";"";"Riparazione: batteria";"Riparazione";"Finito"/.test(r) && /"45";"0,75";"45,5"/.test(r)), 'CSV progetti');
    ok(rows[1].some(r => /"Problemi";"\d+";"Batteria: non tiene la carica"/.test(r)), 'CSV collaudi');
    ok(rows[2].some(r => /"Batteria Pismo nuova";"1";"45,5";"Montato";"sì";"sì"/.test(r)), 'CSV pezzi');
    ok(rows[3].some(r => /"Riparazione";".*45 min di lavoro";"45,5"/.test(r)) && rows[4].length === 3, 'CSV registro e sessioni');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-csv="collaudi"]')]);
    ok(/^rddc-collaudi-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), 'download');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('laboratorio: le foto prima/dopo dei progetti vanno su GitHub come file', async () => {
    const A = await phone('A3');
    await A.evaluate(() => LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }));
    await A.evaluate(async () => { const v = document.createElement('canvas'); v.width = v.height = 30; const c = v.getContext('2d'); c.fillStyle = '#c33'; c.fillRect(0, 0, 30, 30); const a = v.toDataURL('image/jpeg', .8); c.fillStyle = '#3c3'; c.fillRect(0, 0, 30, 30); const b = v.toDataURL('image/jpeg', .8);
      const d = { id: 'pp', nome: 'Macintosh Classic', creato: Date.now() }; const pr = newProject(d, { titolo: 'Retrobright' }); pr.prima = [a]; pr.dopo = [b]; await saveDev(d); await ghSync(true); });
    const j = JSON.parse(ghFiles().get('collezione.json').toString()), pr = j.devices.find(d => d.id === 'pp').progetti[0];
    ok(/^foto\/[0-9a-f]{40}\.jpg$/.test(pr.prima[0]) && /^foto\/[0-9a-f]{40}\.jpg$/.test(pr.dopo[0]) && ghFiles().has(pr.prima[0]) && ghFiles().has(pr.dopo[0]), 'foto del progetto come file');
    const ref = gh.ref; await A.evaluate(() => ghSync(true)); eq(gh.ref, ref, 'nessun commit inutile');
    const B = await phone('B3'); await B.evaluate(() => LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' })); await B.evaluate(() => ghSync(true));
    ok(await B.evaluate(() => /^data:image/.test(devices.find(d => d.id === 'pp').progetti[0].dopo[0])), 'sull\'altro telefono le foto tornano immagini');
    await A.context().close(); await B.context().close();
  });

  await test('versione: visibile accanto al logo e uguale a quella del service worker', async () => {
    const v = await p.evaluate(() => [APP_VER, document.querySelector('#bVer').textContent, NOVITA[0][0]]);
    const sw = (fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/const V='rddc-([^']+)'/) || [])[1];
    eq(v, [sw, sw, sw], 'versione in app, logo, novità e sw.js');
    await p.click('#bVer'); ok(await p.evaluate(() => /Versione \d/.test(stack[stack.length - 1].textContent)), 'pagina novità');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('Gemini: chiave, scelta del modello, ricerca sul web e modulo compilato', async () => {
    const G = await phone('G');
    const calls = [];
    const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'content-type': 'application/json' };
    let mode = 'ok';
    await G.context().route('https://generativelanguage.googleapis.com/**', r => {
      const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      const u = new URL(q.url()); calls.push([q.method(), u.pathname, q.headers()['x-goog-api-key'], q.postData() ? JSON.parse(q.postData()) : null]);
      const keyOk = q.headers()['x-goog-api-key'] === 'AIzaTEST' || q.headers()['authorization'] === 'Bearer AIzaTEST';
      if (!keyOk) return r.fulfill({ status: 400, headers: H, body: JSON.stringify([{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }]) });
      if (u.pathname.endsWith('/openai/models')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ object: 'list', data: ['gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-pro', 'gemini-3.6-flash-preview', 'gemini-3.5-flash-image', 'text-embedding-004'].map(n => ({ id: 'models/' + n, object: 'model' })) }) });
      if (u.pathname.endsWith('/models')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ models: ['gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-pro', 'gemini-3.6-flash-preview', 'gemini-3.5-flash-image', 'text-embedding-004'].map(n => ({ name: 'models/' + n, supportedGenerationMethods: n.includes('embedding') ? ['embedContent'] : ['generateContent'] })) }) });
      const body = JSON.parse(q.postData()), conv = !body.tools;
      const obj = { nome: 'Olivetti M24', marca: 'Olivetti', tipologia: 'computer desktop', anno: 'introdotto nel 1984', cpu: 'Intel 8086 a 8 MHz', ram: '128 KB (espandibile a 640 KB)', os_orig: 'MS-DOS 2.11', tv_formato: '5:4', descrizione: 'Personal computer IBM compatibile prodotto da Olivetti.', specs: [['Tastiera', '102 tasti'], { etichetta: 'Video', valore: 'CGA 640×400' }], incerti: ['ram'], immagine: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Olivetti_M24.jpg' };
      const text = mode === 'prosa' && !conv ? 'L\'Olivetti M24 è un personal computer del 1984 con processore 8086.' : '```json\n' + JSON.stringify(obj) + '\n```';
      return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'ragionamento', thought: true }, { text }] }, groundingMetadata: conv ? undefined : { groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc', title: 'wikipedia.org' } }, { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/def', title: 'oldcomputers.net' } }] } }] }) });
    });
    eq(await G.evaluate(() => gemPick(['gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-pro', 'gemini-3.6-flash-preview', 'gemini-flash-latest'])), 'gemini-3.5-flash', 'Flash stabile più recente');
    await G.evaluate(() => openAdd()); await G.click('[data-a="gem"]'); await G.waitForSelector('#gk');
    await G.fill('#gk', 'sbagliata'); await G.click('#gks'); await G.waitForFunction(() => /Chiave API non valida/.test(document.querySelector('#gkm').textContent));
    await G.fill('#gk', 'AIzaTEST'); await G.click('#gks'); await G.waitForSelector('#gmq', { timeout: 5000 });
    eq(await G.evaluate(() => [gemCfg().ok, gemCfg().model, [...document.querySelectorAll('.page')].length]), ['gemini-3.5-flash', '', 2], 'chiave provata con una richiesta vera, modello Flash stabile più recente, pagina Gemini al posto delle impostazioni');
    await G.fill('#gmq', 'Olivetti M24'); await G.fill('#gmm', 'Olivetti'); await G.click('#gmb'); await G.waitForSelector('[data-use]');
    const req = calls.filter(c => c[0] === 'POST').pop();
    ok(/models\/gemini-3\.5-flash:generateContent$/.test(req[1]) && req[3].tools[0].google_search && /Olivetti M24/.test(req[3].contents[0].parts[0].text) && /marca: Olivetti/.test(req[3].contents[0].parts[0].text) && !/"luogo"|"acq_prezzo"|"stato"/.test(req[3].contents[0].parts[0].text), 'richiesta con ricerca Google, senza dati personali');
    ok(await G.evaluate(() => { const t = stack[stack.length - 1].textContent; return /Fonti consultate \(2\)/.test(t) && /Dati incerti secondo Gemini: RAM/.test(t) && /campi compilati/.test(t); }), 'anteprima con fonti e dati incerti');
    await G.evaluate(() => { window.fetchBlob = async () => { throw new Error('offline'); }; });
    await G.click('[data-use]'); await G.waitForSelector('[name="cpu"]');
    eq(await G.evaluate(() => ['nome', 'marca', 'tipologia', 'anno', 'cpu', 'ram', 'os_orig', 'tv_formato'].map(k => (document.querySelector(`[name="${k}"]`) || {}).value)), ['Olivetti M24', 'Olivetti', 'Computer desktop', '1984', 'Intel 8086 a 8 MHz', '128 KB (espandibile a 640 KB)', 'MS-DOS 2.11', ''], 'modulo compilato (tipologia e anno normalizzati, valore non ammesso scartato)');
    mode = 'prosa'; const n0 = calls.length;
    const r2 = await G.evaluate(() => gemAsk('Olivetti M24', '').then(r => [r.fields.nome, r.sources.length, r.specs.length]));
    eq([r2, calls.slice(n0).filter(c => c[0] === 'POST').map(c => !!c[3].tools)], [['Olivetti M24', 2, 2], [true, false]], 'risposta in prosa → seconda chiamata che la trasforma in JSON');
    await G.context().close();
  });

  await test('Gemini: errori di Google spiegati, cambio di modello sul 429 e ricerca senza web come ultima risorsa', async () => {
    const G = await phone('G2');
    const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'content-type': 'application/json' };
    let plan = {}; const posts = [];
    const q429 = (msg, quotaId, val, retry) => ({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: msg, details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests', quotaId, quotaValue: val }] }, ...(retry ? [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: retry }] : [])] } });
    await G.context().route('https://generativelanguage.googleapis.com/**', r => {
      const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      const u = new URL(q.url());
      if (u.pathname.endsWith('/openai/models')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ data: ['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].map(n => ({ id: 'models/' + n })) }) });
      if (u.pathname.endsWith('/models')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ models: ['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].map(n => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] })) }) });
      const model = u.pathname.match(/models\/([^:]+):/)[1], body = JSON.parse(q.postData()), search = !!body.tools; posts.push(model + (search ? '+web' : ''));
      const f = plan[model + (search ? '+web' : '')] || plan[model];
      if (f) return r.fulfill({ status: f.status || 429, headers: H, body: JSON.stringify(f.body) });
      return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ nome: 'Psion Series 5mx', marca: 'Psion', anno: 1999 }) }] } }] }) });
    });
    await G.evaluate(() => LS.set('rd_gem', { key: 'AIzaTEST', model: '', ok: '' }));
    // 1) il modello più nuovo non ha richieste gratuite (limite 0): si passa da soli al successivo e lo si ricorda
    plan = { 'gemini-3.5-flash': { body: q429('Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-3.5-flash', 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', '0') } };
    const r1 = await G.evaluate(() => gemAsk('Psion Series 5mx', '').then(r => [r.fields.nome, r.tried.map(t => t.join(':')), gemCfg().ok, gemCooling('gemini-3.5-flash').kind]));
    eq(r1, ['Psion Series 5mx', ['gemini-3.5-flash:ricerca gratis0', 'gemini-3.5-flash:gratis0'], 'gemini-2.5-flash', 'gratis0'], 'Piano B dopo il limite 0 (prima senza ricerca, poi altro modello)');
    posts.length = 0; await G.evaluate(() => gemAsk('Psion Series 5mx', ''));
    eq(posts, ['gemini-2.5-flash+web'], 'la volta dopo parte subito dal modello che funziona e salta quello esaurito');
    // 2) nessun modello con quota gratuita → spiegazione chiara con i modelli provati
    await G.evaluate(() => { LS.set('rd_gem_cd', {}); LS.set('rd_gem', { key: 'AIzaTEST', model: '', ok: '' }); });
    plan = Object.fromEntries(['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].map(m => [m, { body: q429(`Quota exceeded ... limit: 0, model: ${m}`, 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', '0') }]));
    await G.evaluate(() => openGemini({ q: 'Psion Series 5mx', onResult() {} })); await G.waitForSelector('.errc');
    ok(await G.evaluate(() => { const t = document.querySelector('.errc').textContent; return /Nessun modello gratuito per questa chiave/.test(t) && /modelli provati: gemini-3\.5-flash → ricerca gratis0, gemini-3\.5-flash → gratis0, gemini-2\.5-flash → ricerca gratis0, gemini-2\.5-flash → gratis0/.test(t) && /limit: 0/.test(t) && !!document.querySelector('.errc [data-eretry]') && !!document.querySelector('.errc [data-eset="gem"]'); }), 'scheda d\'errore con rimedio, dettagli, Riprova e Impostazioni');
    await G.evaluate(() => goBase()); await G.waitForTimeout(300);
    // 3) limite giornaliero su tutti: si dice a che ora torna disponibile
    await G.evaluate(() => { LS.set('rd_gem_cd', {}); });
    plan = Object.fromEntries(['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].map(m => [m, { body: q429('Quota exceeded for metric: generate_content_free_tier_requests, limit: 20', 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', '20') }]));
    eq(await G.evaluate(() => gemAsk('x', '').catch(e => { const i = errInfo(e); return [e.kind, /Richieste gratuite di oggi finite/.test(i.title), /si azzera alle \d{2}:\d{2}/.test(i.remedy)]; })), ['giorno', true, true], 'limite giornaliero con orario');
    // 4) limite al minuto con retryDelay di Google
    await G.evaluate(() => { LS.set('rd_gem_cd', {}); });
    plan = Object.fromEntries(['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].map(m => [m, { body: q429('Resource has been exhausted (e.g. check quota).', 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', '10', '34s') }]));
    eq(await G.evaluate(() => gemAsk('x', '').catch(e => [e.kind, Math.round(gemCooling('gemini-2.5-flash').until - Date.now()) > 30000 && Math.round(gemCooling('gemini-2.5-flash').until - Date.now()) <= 34000, /riprova tra \d+ secondi/.test(errInfo(e).remedy)])), ['minuto', true, true], 'limite al minuto con attesa di Google');
    // 5) solo la ricerca Google è esaurita: si riprova senza ricerca web e lo si dice
    await G.evaluate(() => { LS.set('rd_gem_cd', {}); LS.set('rd_gem', { key: 'AIzaTEST', model: '', ok: '' }); });
    plan = Object.fromEntries(['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].map(m => [m + '+web', { body: q429('Quota exceeded for Google Search grounding requests per day', 'SearchGroundingRequestsPerDay-FreeTier', '500') }]));
    posts.length = 0;
    eq(await G.evaluate(() => gemAsk('Psion Series 5mx', '').then(r => [r.noSearch, r.fields.nome]).catch(e => e.kind + ' ' + e.message)), [true, 'Psion Series 5mx'], 'risultato senza ricerca web');
    eq(posts.slice(-1), ['gemini-3.5-flash'], 'ultimo tentativo senza strumenti di ricerca');
    // 5b) la ricerca web ha limite 0 (messaggio generico, senza parlare di ricerca): stesso modello senza ricerca, e la volta dopo niente ricerca
    await G.evaluate(() => { LS.set('rd_gem_cd', {}); LS.set('rd_gem_ns', null); LS.set('rd_gem', { key: 'AIzaTEST', model: '', ok: '' }); });
    plan = Object.fromEntries(['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].map(m => [m + '+web', { body: q429(`Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: ${m}`, 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', '0') }]));
    posts.length = 0;
    eq(await G.evaluate(() => gemAsk('Psion Series 5mx', '').then(r => [r.noSearch, r.searchBlocked, r.fields.nome, gemCooling('gemini-3.5-flash') || null, gemNoSearch()])), [true, true, 'Psion Series 5mx', null, true], 'stesso modello senza ricerca, modello non segnato come esaurito');
    eq(posts, ['gemini-3.5-flash+web', 'gemini-3.5-flash'], 'due sole richieste');
    posts.length = 0; await G.evaluate(() => gemAsk('Psion Series 5mx', '')); eq(posts, ['gemini-3.5-flash'], 'la volta dopo direttamente senza ricerca');
    await G.evaluate(() => LS.set('rd_gem_ns', null));
    // 5c) messaggio reale di Google: «You exceeded your current quota, please check your plan and billing details» senza dettagli → non è fatturazione: si prova il modello successivo
    await G.evaluate(() => { LS.set('rd_gem_cd', {}); LS.set('rd_gem_ns', null); LS.set('rd_gem', { key: 'AIzaTEST', model: '', ok: '' }); });
    const generic = { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://ai.dev/rate-limit.' } };
    plan = { 'gemini-3.5-flash': { body: generic }, 'gemini-2.5-flash-lite': { body: generic } };
    posts.length = 0;
    eq(await G.evaluate(() => gemAsk('Psion Series 5mx', '').then(r => [r.fields.nome, gemCfg().ok, r.tried.map(t => t.join(':')), gemCooling('gemini-3.5-flash').kind]).catch(e => 'ERRORE ' + e.kind)), ['Psion Series 5mx', 'gemini-2.5-flash', ['gemini-3.5-flash:ricerca quota', 'gemini-3.5-flash:quota'], 'quota'], 'quota generica: si passa al modello successivo');
    eq(await G.evaluate(() => { const e = new AppErr('x', 'y'); return [errInfo(new AppErr('quota', 'q')).title, ERR_INFO.credito[1]]; }), ['Quota del modello esaurita o non disponibile', 'Fatturazione o credito'], 'messaggi');
    // 6) chiave sbagliata: si ferma subito, senza provare altri modelli
    plan = { 'gemini-3.5-flash+web': { status: 400, body: { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }] } } } };
    await G.evaluate(() => { LS.set('rd_gem_cd', {}); LS.set('rd_gem', { key: 'AIzaTEST', model: '', ok: '' }); }); posts.length = 0;
    eq(await G.evaluate(() => gemAsk('x', '').catch(e => e.kind)), 'chiave', 'chiave non valida'); eq(posts, ['gemini-3.5-flash+web'], 'nessun altro modello provato');
    // 7) registro degli errori
    ok(await G.evaluate(() => { const a = LS.get('rd_errlog', []); return a.length >= 1 && a.some(x => x.kind === 'gratis0tutti' && /limit: 0/.test(x.d)); }), 'errori nel registro');
    await G.evaluate(() => openErrLog()); ok(await G.evaluate(() => /Nessun modello gratuito/.test(stack[stack.length - 1].textContent)), 'pagina del registro');
    await G.context().close();
  });

  await test('Gemini: modelli scansionati e da provare, scelta manuale, ingresso compatibile come ARGOS', async () => {
    const G = await phone('G3');
    const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'content-type': 'application/json' };
    const seen = []; let nativeDown = false;
    await G.context().route('https://generativelanguage.googleapis.com/**', r => {
      const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      const u = new URL(q.url()); seen.push(q.method() + ' ' + u.pathname.replace('/v1beta', ''));
      if (u.pathname.endsWith('/openai/models')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ data: [{ id: 'models/gemini-2.5-flash' }, { id: 'models/gemini-2.5-flash-lite' }, { id: 'models/text-embedding-004' }] }) });
      if (u.pathname.endsWith('/openai/chat/completions')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ nome: 'Olivetti M24', marca: 'Olivetti', anno: 1984 }) } }] }) });
      if (nativeDown) return r.abort();
      return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ nome: 'Olivetti M24', marca: 'Olivetti', anno: 1984 }) }] } }] }) });
    });
    await G.evaluate(() => openGemSettings()); await G.fill('#gk', 'AIzaTEST1234567890abcdefghij'); await G.waitForFunction(() => /2 modelli trovati \(ingresso compatibile\)/.test(document.querySelector('#gmi').textContent), null, { timeout: 5000 });
    const opts = await G.evaluate(() => [...document.querySelectorAll('#gmd optgroup')].map(g => [g.label, [...g.querySelectorAll('option')].map(o => o.value)]));
    eq(opts[0], ['Trovati con la tua chiave (2)', ['gemini-2.5-flash', 'gemini-2.5-flash-lite']], 'modelli scansionati');
    ok(opts[1][1].includes('gemini-3.6-flash') && opts[1][1].includes('gemini-3.6-flash-lite') && opts[1][1].includes('gemini-3.5-flash'), 'nomi da provare a mano');
    await G.selectOption('#gmd', 'gemini-3.6-flash');
    eq(await G.evaluate(() => [gemCfg().model, gemOrder(['gemini-2.5-flash', 'gemini-2.5-flash-lite'])[0]]), ['gemini-3.6-flash', 'gemini-3.6-flash'], 'il modello scelto a mano si usa anche se non è nell\'elenco');
    await G.fill('#gmn', 'models/gemini-9.9-flash'); await G.dispatchEvent('#gmn', 'change');
    eq(await G.evaluate(() => gemCfg().model), 'gemini-9.9-flash', 'nome scritto a mano');
    seen.length = 0;
    eq(await G.evaluate(() => gemAsk('Olivetti M24', '').then(r => [r.fields.nome, r.noSearch, r.via || 'nativo'])), ['Olivetti M24', false, 'nativo'], 'ingresso nativo con ricerca');
    ok(seen.some(x => x === 'POST /models/gemini-9.9-flash:generateContent'), 'chiamata al modello scelto');
    nativeDown = true;
    eq(await G.evaluate(() => gemAsk('Olivetti M24', '').then(r => [r.fields.anno, r.noSearch, r.via])), [1984, true, 'compatibile'], 'ingresso nativo irraggiungibile → compatibile senza ricerca');
    await G.context().close();
  });

  await test('OpenRouter: riserva quando Gemini non risponde, e da solo senza Gemini', async () => {
    const O = await phone('O');
    const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'content-type': 'application/json' };
    const orCalls = []; let orPlan = {};
    await O.context().route('https://generativelanguage.googleapis.com/**', r => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      const u = new URL(r.request().url());
      if (/\/models$/.test(u.pathname)) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ data: [{ id: 'models/gemini-2.5-flash' }] }) });
      return r.fulfill({ status: 429, headers: H, body: JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota, please check your plan and billing details.' } }) });
    });
    await O.context().route('https://openrouter.ai/api/v1/**', r => {
      const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      const u = new URL(q.url());
      if (u.pathname.endsWith('/models')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ data: [
        { id: 'openai/gpt-5', pricing: { prompt: '0.00001', completion: '0.00003' }, context_length: 400000 },
        { id: 'meta-llama/llama-3.3-70b-instruct:free', pricing: { prompt: '0', completion: '0' }, context_length: 131072 },
        { id: 'deepseek/deepseek-chat-v3.1:free', pricing: { prompt: '0', completion: '0' }, context_length: 163840 },
        { id: 'qwen/qwen2.5-vl-32b-instruct:free', pricing: { prompt: '0', completion: '0' }, context_length: 32000 }] }) });
      const b = JSON.parse(q.postData()); orCalls.push([b.model, q.headers()['authorization']]);
      const f = orPlan[b.model]; if (f) return r.fulfill({ status: f.status, headers: H, body: JSON.stringify(f.body) });
      return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: '```json\n' + JSON.stringify({ nome: 'Sony KV-1400', marca: 'Sony', tipologia: 'Televisore CRT', anno: 1968 }) + '\n```' } }] }) });
    });
    // impostazioni: solo modelli gratuiti, ordinati
    await O.evaluate(() => openORSettings()); await O.waitForFunction(() => /3 modelli gratuiti/.test(document.querySelector('#ori').textContent), null, { timeout: 5000 });
    eq(await O.evaluate(() => [...document.querySelectorAll('#orm optgroup option')].map(o => o.value)), ['deepseek/deepseek-chat-v3.1:free', 'meta-llama/llama-3.3-70b-instruct:free', 'qwen/qwen2.5-vl-32b-instruct:free'], 'gratuiti, i migliori prima');
    await O.fill('#ork', 'sk-or-v1-test'); await O.click('#ors'); await O.waitForFunction(() => /OpenRouter collegato/.test(document.querySelector('#orb').textContent), null, { timeout: 5000 });
    eq(orCalls[0], ['deepseek/deepseek-chat-v3.1:free', 'Bearer sk-or-v1-test'], 'prova della chiave');
    await O.evaluate(() => goBase()); await O.waitForTimeout(300);
    // da solo (senza Gemini)
    eq(await O.evaluate(() => aiAsk('Sony KV-1400', '').then(r => [r.via, r.fields.nome, r.fields.tipologia, r.noSearch, /OpenRouter \(deepseek/.test(r.fonteNome)])), ['openrouter', 'Sony KV-1400', 'Televisore CRT', true, true], 'OpenRouter da solo');
    // riserva: Gemini 429 su tutto → OpenRouter, con il primo modello al limite giornaliero
    await O.evaluate(() => LS.set('rd_gem', { key: 'AIzaTEST', model: '', ok: '' }));
    orPlan = { 'deepseek/deepseek-chat-v3.1:free': { status: 429, body: { error: { code: 429, message: 'Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day' } } } };
    const r = await O.evaluate(() => aiAsk('Sony KV-1400', '').then(r => [r.via, r.gemErr && r.gemErr.kind, orCfg().ok, r.tried.map(t => t.join(':')), orCooling('deepseek/deepseek-chat-v3.1:free').kind]));
    eq(r, ['openrouter', 'gratis0tutti', 'meta-llama/llama-3.3-70b-instruct:free', ['deepseek/deepseek-chat-v3.1:free:giorno'], 'giorno'], 'Gemini esaurito → OpenRouter, modello al limite saltato');
    // nella pagina: nota della riserva
    await O.evaluate(() => openGemini({ q: 'Sony KV-1400', onResult() {} })); await O.waitForSelector('[data-use]');
    ok(await O.evaluate(() => /Gemini non ha risposto .*riserva OpenRouter/.test(stack[stack.length - 1].textContent) && /Senza ricerca web/.test(stack[stack.length - 1].textContent)), 'nota della riserva nella pagina');
    await O.evaluate(() => goBase()); await O.waitForTimeout(300);
    // chiave OpenRouter sbagliata: messaggio specifico
    orPlan = { 'meta-llama/llama-3.3-70b-instruct:free': { status: 401, body: { error: { code: 401, message: 'No auth credentials found' } } } };
    eq(await O.evaluate(() => aiAsk('x', '').catch(e => [e.kind, e.via, errInfo(e).title, /prima Gemini/.test(e.raw)])), ['chiave', 'openrouter', 'Chiave OpenRouter non valida', true], 'errore OpenRouter con la storia di Gemini');
    await O.context().close();
  });

  await test('errori di rete nelle ricerche: scheda con spiegazione e Riprova', async () => {
    await p.evaluate(() => openLookup({ prefill: 'Psion', marca: 'Psion', onResult() {} })); await p.click('#lg'); await p.waitForSelector('.errc', { timeout: 8000 });
    ok(await p.evaluate(() => { const c = document.querySelector('.errc'); return /Nessuna connessione|Qualcosa non ha funzionato/.test(c.textContent) && !!c.querySelector('[data-eretry]') && !!c.querySelector('pre'); }), 'scheda d\'errore nella ricerca');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('vetro liquido: mappe calcolate dal modello WebGL e applicate come filtro', async () => {
    const r = await p.evaluate(async () => { lgSet('full'); await new Promise(r => setTimeout(r, 300));
      const f = document.querySelector('#' + ($('#top .search').style.backdropFilter.match(/#(lgf\d+)/) || [])[1]);
      const fab = document.querySelector('#' + ($('#fab').style.backdropFilter.match(/#(lgf\d+)/) || [])[1]);
      const m = [...LG.maps.values()][0];
      const out = [document.documentElement.classList.contains('lg'), !!f, !!fab, f && f.querySelectorAll('feDisplacementMap').length, /^data:image\/png/.test(m.disp) && /^data:image\/png/.test(m.spec)];
      lgSet('lite'); await new Promise(r => setTimeout(r, 300));
      const f2 = document.querySelector('#' + ($('#top .search').style.backdropFilter.match(/#(lgf\d+)/) || [])[1]);
      out.push(f2 && f2.querySelectorAll('feDisplacementMap').length);
      lgSet('off'); out.push(document.documentElement.classList.contains('lg'), $('#top .search').style.backdropFilter);
      lgSet('full'); return out; });
    eq(r, [true, true, true, 3, true, 1, false, ''], 'completo (dispersione RGB), leggero, spento');
    eq(await p.evaluate(() => { const c = document.createElement('canvas'), g = lgGL(), im = new Image(); return new Promise(res => { im.onload = () => { c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const mid = x.getImageData(im.width >> 1, im.height >> 1, 1, 1).data, edge = x.getImageData(2, im.height >> 1, 1, 1).data; res([Math.abs(mid[0] - 128) < 3, Math.abs(edge[0] - 128) > 8]); }; im.src = lgMaps(120, 60, 30, { ext: [0, 0, 0, 0] }).disp; }); }), [true, true], 'nessuno spostamento al centro, rifrazione sul bordo');
  });

  await test('niente scorrimento laterale: link lunghi a capo, fonte abbreviata, testo della scheda animato', async () => {
    await p.evaluate(async () => { await saveDev({ id: 'lng', nome: 'PowerBook G4 400 (Original - Titanium) con un nome lunghissimo', tipologia: 'Portatile', fonte: 'https://everymac.com/systems/apple/powerbook_g4/specs/powerbook_g4_400_original_titanium_specifications_very_long_url.html', note: 'https://example.com/' + 'x'.repeat(160), creato: Date.now() }); render(); openDetail('lng'); });
    await p.waitForTimeout(900);
    const r = await p.evaluate(() => { const b = stack[stack.length - 1].querySelector('.body'); return [b.scrollWidth <= b.clientWidth + 1, document.documentElement.scrollWidth <= innerWidth + 1, /^everymac\.com · powerbook g4 400 original titanium .*…$/.test([...b.querySelectorAll('a')].find(a => /everymac/.test(a.href)).textContent), stack[stack.length - 1].classList.contains('det'), getComputedStyle(stack[stack.length - 1].querySelector('.cap h1')).animationName]; });
    eq(r, [true, true, true, true, 'tx-in'], 'pagina larga quanto lo schermo, fonte abbreviata, titolo animato');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('ricambi: niente sezione Manutenzione né anno, fuori dal giro di ricarica', async () => {
    await p.evaluate(async () => { await saveDev({ id: 'bip', nome: 'Batteria iPod Nano', tipologia: 'Ricambio', part_cat: 'Batteria', anno: 2006, creato: Date.now() }); render(); });
    eq(await p.evaluate(() => [manTargets(devices.find(d => d.id === 'bip')).length, manHTML(devices.find(d => d.id === 'bip')), /class="yr"/.test(card(devices.find(d => d.id === 'bip')))]), [0, '', false], 'giro, scheda ed elenco');
    await p.evaluate(() => openForm(devices.find(d => d.id === 'bip'))); await p.waitForTimeout(300);
    const vis = () => p.evaluate(() => { const pg = stack[stack.length - 1], sec = [...pg.querySelectorAll('.sec-t')].find(x => x.textContent === 'Manutenzione').parentElement, an = pg.querySelector('[name="anno"]').closest('[data-when]'); return [sec.hidden, an.hidden]; });
    eq(await vis(), [true, true], 'nascosti per un ricambio');
    await p.evaluate(() => { const f = stack[stack.length - 1].querySelector('[name="tipologia"]'); f.value = 'Portatile'; f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(100);
    eq(await vis(), [false, false], 'ricompaiono cambiando tipologia');
    await p.evaluate(() => goBase()); await p.waitForTimeout(300);
  });

  await test('doppione all\'inserimento: aggiunto come esemplare dell\'oggetto che c\'è già', async () => {
    const D = await phone('D');
    await D.evaluate(async () => { await saveDev({ id: 'dpa', nome: 'Macintosh Classic II', modello: 'M4150', tipologia: 'All-in-one', stato: 'Funzionante', luogo: 'Damiano', creato: Date.now() }); render(); openForm({ nome: 'Macintosh Classic II', modello: 'M-4150', tipologia: 'All-in-one', stato: 'Da riparare' }); });
    await D.waitForTimeout(300); await D.click('[data-save]'); await D.waitForSelector('.modal .chs');
    ok(await D.evaluate(() => /Hai già «Macintosh Classic II» \(Damiano\)/.test(document.querySelector('.modal').textContent)), 'avviso');
    await D.click('.modal [data-c="0"]'); await D.waitForTimeout(700);
    eq(await D.evaluate(() => { const d = devices.find(x => x.id === 'dpa'); return [d.istanze.length, d.istanze.map(u => u.stato), devices.filter(x => x.nome === 'Macintosh Classic II').length]; }), [2, ['Funzionante', 'Da riparare'], 1], 'aggiunto come secondo esemplare dell\'oggetto che c\'è già');
    await D.context().close();
  });

  await test('filtri salvati: si salvano dalla pagina Filtri e si applicano con un tocco', async () => {
    await p.evaluate(() => { S.view = 'col'; S.q = ''; S.sel = { luogo: ['Alex'] }; render(); openFilters(); }); await p.waitForTimeout(300);
    await p.fill('#sName', 'Da Alex'); await p.click('[data-ssave]'); await p.waitForTimeout(200);
    await p.evaluate(() => { goBase(); S.sel = {}; render(); }); await p.waitForTimeout(300);
    ok(await p.evaluate(() => !$('#smart').hidden && /★ Da Alex/.test($('#smart').textContent)), 'capsula sotto la ricerca');
    await p.click('#smart [data-smart]'); await p.waitForTimeout(150);
    eq(await p.evaluate(() => [S.sel.luogo, $('#smart .chip').classList.contains('on'), render.items.every(id => vals(devices.find(d => d.id === id), 'luogo').includes('Alex'))]), [['Alex'], true, true], 'filtro applicato');
    await p.click('#smart [data-smart]'); await p.waitForTimeout(150);
    eq(await p.evaluate(() => Object.values(S.sel).flat().length), 0, 'secondo tocco: filtro tolto');
  });

  await test('scheda: si passa all\'oggetto vicino nell\'ordine dell\'elenco', async () => {
    await p.evaluate(() => { S.view = 'col'; S.q = ''; S.sel = {}; render(); openDetail(render.items[1]); }); await p.waitForTimeout(500);
    const r = await p.evaluate(() => [stack[stack.length - 1].querySelector('.hpos').textContent, render.items.length]);
    eq(r[0], `2 / ${r[1]}`, 'posizione nell\'elenco');
    await p.evaluate(() => detailStep(render.items[1], 1)); await p.waitForTimeout(500);
    eq(await p.evaluate(() => [stack.length, stack[stack.length - 1].dataset.did === render.items[2], stack[stack.length - 1].classList.contains('sw-snap'), document.querySelectorAll('.sw-peek').length]), [1, true, true, 0], 'scheda successiva al posto della precedente (scorre come un carosello)');
    await p.evaluate(() => goBase()); await p.waitForTimeout(400);
  });

  await test('versioni precedenti: si recupera un oggetto eliminato dalla cronologia su GitHub', async () => {
    const A = await phone('A4');
    await A.evaluate(() => LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }));
    await A.evaluate(async () => { const v = document.createElement('canvas'); v.width = v.height = 20; v.getContext('2d').fillRect(0, 0, 20, 20); const img = v.toDataURL('image/jpeg', .8);
      await saveDev({ id: 'vr1', nome: 'Apple IIc', luogo: 'Alex', foto: [img], thumb: img, creato: Date.now() }); await saveDev({ id: 'vr2', nome: 'Commodore 64', luogo: 'Damiano', creato: Date.now() }); await ghSync(true);
      const d = devices.find(x => x.id === 'vr1'); await DB.del(d.id); markDeleted(d.id); devices = devices.filter(x => x.id !== 'vr1');
      const c = devices.find(x => x.id === 'vr2'); c.luogo = 'Alex'; await saveDev(c); await ghSync(true); render(); });
    await A.evaluate(() => openVersions()); await A.waitForSelector('[data-ver]');
    const n = await A.evaluate(() => document.querySelectorAll('[data-ver]').length); ok(n >= 2, 'cronologia: ' + n + ' versioni');
    await A.click('[data-ver]:nth-child(2)'); await A.waitForSelector('[data-vr]');
    ok(await A.evaluate(() => { const t = stack[stack.length - 1].textContent; return /Apple IIc/.test(t) && /eliminato da allora/.test(t) && /Commodore 64/.test(t) && /modificato da allora/.test(t); }), 'differenze con oggi');
    await A.click('[data-vr="vr1"]'); await A.waitForTimeout(600);
    eq(await A.evaluate(() => { const d = devices.find(x => x.id === 'vr1'); return d ? [d.nome, /^data:image/.test(d.foto[0]), deletedMap().has('vr1')] : null; }), ['Apple IIc', true, false], 'oggetto eliminato ripristinato con la foto');
    await A.context().close();
  });

  await test('Fold aperto: elenco a sinistra e scheda nel pannello a destra', async () => {
    const W = await phone('W', { viewport: { width: 760, height: 900 } });
    await W.evaluate(async () => { for (const [id, n] of [['w1', 'iBook G3'], ['w2', 'PowerBook G4']]) await saveDev({ id, nome: n, tipologia: 'Portatile', creato: Date.now() }); render(); });
    const r = await W.evaluate(() => { const lw = $('#list').getBoundingClientRect().width; return [Math.round(lw), getComputedStyle($('#pane0')).display]; });
    ok(r[0] >= 300 && r[0] <= 440 && r[1] === 'grid', 'colonna dell\'elenco e pannello vuoto: ' + r);
    await W.click('#list [data-id="w1"]'); await W.waitForTimeout(600);
    const pg = await W.evaluate(() => { const b = stack[stack.length - 1].getBoundingClientRect(); return [Math.round(b.left), stack.length]; });
    ok(pg[0] >= 300 && pg[1] === 1, 'scheda nel pannello destro: ' + pg);
    await W.click('#list [data-id="w2"]'); await W.waitForTimeout(600);
    eq(await W.evaluate(() => [stack.length, stack[stack.length - 1].dataset.did]), [1, 'w2'], 'un altro oggetto sostituisce la scheda');
    await W.context().close();
  });

  await test('dati dalle fonti online: il modulo è pronto subito, senza scaricare foto né aspettare la traduzione', async () => {
    const hits = []; await p.context().route('https://img.esempio.test/**', r => { hits.push(r.request().url()); return new Promise(() => {}); });
    const r = await p.evaluate(async () => { LS.set('rd_tr', true); const t0 = performance.now();
      const m = await mergeFetched({ wish: false }, { fields: { nome: 'PowerBook G4 400', descrizione: 'The PowerBook G4 400 is a laptop computer that was introduced by Apple in January 2001 as part of the titanium line. It features a PowerPC G4 processor running at 400 MHz.' }, specs: [['RAM', '128 MB']], imageUrl: 'https://img.esempio.test/foto.jpg', imageAlt: ['https://img.esempio.test/altra.jpg'] }, true);
      return [Math.round(performance.now() - t0) < 300, m.nome, !!(m.foto && m.foto.length), /^The PowerBook/.test(m.descrizione)]; });
    eq(r, [true, 'PowerBook G4 400', false, true], 'pronto in meno di 0,3 s, senza foto, descrizione da tradurre dopo');
    eq(hits.length, 0, 'nessun tentativo di scaricare la foto');
  });

  await test('2.7: interventi leggibili (data sopra al testo) e niente manutenzione per gli accessori', async () => {
    const U = await phone('U');
    await U.evaluate(async () => { await saveDev({ id: 'pb', nome: 'PowerBook G4 400', tipologia: 'Portatile', creato: Date.now(), interventi: [{ id: 'i1', data: '2026-04-20', tipo: 'Retrobright', desc: 'Riverniciatura cardini e restauro completo angolari', costo: '15' }], valori: [{ id: 'v1', data: '2026-01-02', valore: 500, fonte: 'Stima' }], valore: 500 });
      await saveDev({ id: 'ch', nome: 'PowerBook G4 Power Adapter', tipologia: 'Alimentatore / caricabatterie', collegato: 'pb', creato: Date.now() }); render(); openDetail('pb'); });
    await U.waitForTimeout(500);
    const r = await U.evaluate(() => [...document.querySelectorAll('.page.det .li')].map(li => { const a = li.querySelector('.ld').getBoundingClientRect(), b = li.querySelector('.lb').getBoundingClientRect(); return [a.bottom <= b.top + 1, b.width > 250]; }));
    ok(r.length >= 2 && r.every(x => x[0] && x[1]), 'data sopra e testo largo (interventi e valutazioni): ' + JSON.stringify(r));
    eq(await U.evaluate(() => { const c = devices.find(x => x.id === 'ch'); return [manTargets(c).length, manBadge(c), manHTML(c)]; }), [0, '', ''], 'caricabatterie fuori dal giro');
    await U.evaluate(() => goBase(() => openForm(devices.find(x => x.id === 'ch')))); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [...stack[stack.length - 1].querySelectorAll('.sec-t')].find(x => x.textContent === 'Manutenzione').parentElement.hidden), true, 'sezione Manutenzione nascosta per un accessorio');
    await U.evaluate(() => goBase(() => openForm({ nome: 'iMac G3', tipologia: 'All-in-one' }))); await U.waitForTimeout(400);
    eq(await U.evaluate(() => { const pg = stack[stack.length - 1]; return [pg.querySelector('[name="man_freq"]').value, !!pg.querySelector('header [data-save]')]; }), ['6', true], 'accensione e ricarica ogni 6 mesi di serie, Salva in alto');
    await U.evaluate(() => goBase()); await U.waitForTimeout(300);
    await U.context().close();
  });

  await test('2.7: prezzo chiesto quando un pezzo diventa «Ordinato»', async () => {
    const U = await phone('U2');
    await U.evaluate(async () => { await saveDev({ id: 'pp', nome: 'iBook G3', tipologia: 'Portatile', creato: Date.now(), progetti: [{ id: 'pj', titolo: 'Restauro', stato: 'In attesa pezzi', creato: '2026-01-01', pezzi: [{ id: 'z1', t: 'Batteria', qta: 2, stato: 'Da comprare' }, { id: 'z2', t: 'Viti', qta: 1, prezzo: 3, stato: 'Da comprare' }] }] }); });
    U.evaluate(() => { const d = devices.find(x => x.id === 'pp'), p = d.progetti[0]; window._pz = pzNext(d, p, p.pezzi[0]); });
    await U.waitForSelector('#apv'); ok(await U.evaluate(() => /×2/.test(document.querySelector('.modal').textContent)), 'ricorda che è il prezzo di un pezzo');
    await U.fill('#apv', '12.5'); await U.click('.modal [data-y]'); await U.evaluate(() => window._pz);
    eq(await U.evaluate(() => { const z = devices.find(x => x.id === 'pp').progetti[0].pezzi[0]; return [z.stato, z.prezzo]; }), ['Ordinato', 12.5], 'prezzo salvato');
    await U.evaluate(async () => { const d = devices.find(x => x.id === 'pp'), p = d.progetti[0]; await pzNext(d, p, p.pezzi[1]); });
    eq(await U.evaluate(() => [!!document.querySelector('.modal:not(.out) #apv'), devices.find(x => x.id === 'pp').progetti[0].pezzi[1].stato]), [false, 'Ordinato'], 'con il prezzo già scritto non chiede nulla');
    await U.context().close();
  });

  await test('2.7: tasti della scheda ordinati, foglio «Altro», menu semplificato con Esporta…', async () => {
    const U = await phone('U3');
    await U.evaluate(async () => { await saveDev({ id: 'ac', nome: 'Macintosh SE', tipologia: 'All-in-one', creato: Date.now() }); render(); openDetail('ac'); }); await U.waitForTimeout(500);
    eq(await U.evaluate(() => [...document.querySelectorAll('.page.det .acts2>.btn')].map(b => b.textContent.trim())), ['Modifica', '🔎 Aggiorna', '⋯'], 'due tasti principali e «Altro»');
    await U.click('.page.det [data-moreacts]'); await U.waitForSelector('.modal.sheet');
    const it = await U.evaluate(() => [...document.querySelectorAll('.modal.sheet .shi')].map(b => [b.textContent.trim(), b.classList.contains('dng')]));
    ok(it.some(x => /Duplica/.test(x[0])) && it[it.length - 1][0].includes('Elimina') && it[it.length - 1][1], 'azioni raggruppate, Elimina in rosso: ' + JSON.stringify(it));
    await U.evaluate(() => [...document.querySelectorAll('.modal.sheet .shi')].find(b => /Duplica/.test(b.textContent)).click()); await U.waitForTimeout(500);
    ok(await U.evaluate(() => devices.some(x => x.nome === 'Macintosh SE (copia)')), 'la voce del foglio esegue l\'azione');
    await U.evaluate(() => goBase(() => openSettings())); await U.waitForTimeout(400);
    eq(await U.evaluate(() => ['ai', 'db', 'exp', 'imp'].map(k => !!document.querySelector(`[data-m="${k}"]`)).concat([!!document.querySelector('#px'), !!document.querySelector('[data-m="gem"]')])), [true, true, true, true, false, false], 'voci raggruppate, proxy personale tolto');
    await U.evaluate(() => { window._dl = []; window.dl = (n, t, c) => window._dl.push(n); });
    await U.click('[data-m="exp"]'); await U.waitForSelector('.modal.sheet');
    eq(await U.evaluate(() => document.querySelectorAll('.modal.sheet .shi').length), 4, 'quattro modi di esportare');
    await U.click('.modal.sheet [data-c="1"]'); await U.waitForTimeout(200);
    eq(await U.evaluate(() => window._dl), ['rddc.csv'], 'scelta la tabella CSV');
    await U.click('[data-m="ai"]'); await U.waitForTimeout(400);
    eq(await U.evaluate(() => ['gem', 'orset', 'errlog'].map(k => !!stack[stack.length - 1].querySelector(`[data-m="${k}"]`))), [true, true, true], 'Collegamento IA: Gemini, OpenRouter e registro errori');
    await U.evaluate(() => history.back()); await U.waitForTimeout(300); await U.click('[data-m="db"]'); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [stack[stack.length - 1].querySelectorAll('#dbi').length, !!stack[stack.length - 1].querySelector('#ght'), !!stack[stack.length - 1].querySelector('[data-m="vers"]')]), [1, true, true], 'Database su GitHub in una pagina');
    await U.context().close();
  });

  await test('2.7: la scheda si chiude tirandola in basso e torna sulla sua miniatura', async () => {
    const U = await phone('U4', { hasTouch: true, isMobile: true });
    await U.evaluate(async () => { const v = document.createElement('canvas'); v.width = 400; v.height = 300; v.getContext('2d').fillRect(0, 0, 400, 300); const img = v.toDataURL('image/jpeg', .8);
      await saveDev({ id: 'pd', nome: 'Apple IIe', tipologia: 'Computer', foto: [img], thumb: img, creato: Date.now() }); render(); openDetail('pd'); }); await U.waitForTimeout(600);
    const c = await U.context().newCDPSession(U), T = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await T('touchStart', 200, 300); for (let i = 1; i <= 5; i++) { await T('touchMove', 200, 300 + i * 12); await U.waitForTimeout(20); }
    ok(await U.evaluate(() => { const m = new DOMMatrix(getComputedStyle(stack[0]).transform); return m.a < 1 && m.f > 0; }), 'la scheda segue il dito e si rimpicciolisce');
    await T('touchEnd'); await U.waitForTimeout(500);
    eq(await U.evaluate(() => stack.length), 1, 'trascinamento corto: torna a posto');
    await T('touchStart', 200, 300); for (let i = 1; i <= 12; i++) { await T('touchMove', 200, 300 + i * 20); await U.waitForTimeout(16); }
    await T('touchEnd'); await U.waitForTimeout(800);
    eq(await U.evaluate(() => [stack.length, document.querySelectorAll('.page,.pd-dim').length]), [0, 0], 'chiusa, senza pagine rimaste');
    await U.context().close();
  });

  await test('2.7.1: la foto vola tra miniatura e scheda con lo stesso ritaglio, anche se non è quadrata', async () => {
    const U = await phone('U6', { hasTouch: true, isMobile: true });
    await U.evaluate(async () => { const v = document.createElement('canvas'); v.width = 1200; v.height = 900; v.getContext('2d').fillRect(0, 0, 1200, 900); const img = v.toDataURL('image/jpeg', .8);
      await saveDev({ id: 'fl', nome: 'Apple Lisa', tipologia: 'Computer', foto: [img], thumb: img, creato: Date.now() }); render();
      window._fly = []; const o = heroFly; window.heroFly = (a, b, f, t, op) => { const T = typeof t === 'function' ? t : () => t; const done = op.onDone; return o(a, b, f, t, { ...op, onDone() { const x = T(); window._fly.push([f.r, x && x.r]); done && done(); } }); }; });
    await U.waitForTimeout(300);
    await U.click('#list [data-id="fl"] .th img'); await U.waitForTimeout(800);
    const r1 = await U.evaluate(() => { const h = stack[0].querySelector('.hero').getBoundingClientRect(), th = document.querySelector('#list [data-id="fl"] .th img'); return [window._fly.length, document.querySelectorAll('.hfly').length, stack[0].classList.contains('fly-in'), th.style.visibility, Math.round(window._fly[0][1].width) === Math.round(h.width) && Math.round(window._fly[0][1].height) === Math.round(h.height)]; });
    eq(r1, [1, 0, false, '', true], 'apertura: atterra sulla foto grande e poi sparisce');
    await U.evaluate(() => history.back()); await U.waitForTimeout(800);
    const r2 = await U.evaluate(() => { const t = document.querySelector('#list [data-id="fl"] .th img').getBoundingClientRect(), x = window._fly[1][1]; return [stack.length, document.querySelectorAll('.page,.hfly').length, Math.abs(x.left - t.left) < 1 && Math.abs(x.width - t.width) < 1]; });
    eq(r2, [0, 0, true], 'chiusura: torna esattamente sulla miniatura');
    await U.click('#list [data-id="fl"] .th img'); await U.waitForTimeout(800);
    const c = await U.context().newCDPSession(U), T = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await T('touchStart', 200, 300); for (let i = 1; i <= 12; i++) { await T('touchMove', 200, 300 + i * 20); await U.waitForTimeout(16); } await T('touchEnd'); await U.waitForTimeout(900);
    eq(await U.evaluate(() => [stack.length, history.state && history.state.p, document.querySelectorAll('.page,.hfly,.pd-dim').length, window._fly.length]), [0, 0, 0, 4], 'tirata in basso: un solo passo indietro, la foto vola sulla miniatura');
    await U.context().close();
  });

  await test('2.8: worker Cloudflare per EveryMac, codici vecchi risolti dall\'indice e tasto «Inserisci i dati»', async () => {
    const U = await phone('U7'); const seen = [];
    const SPEC = `<html><head><title>PowerBook G4 400 (Original - Ti) Specs: EveryMac.com</title></head><body><h1>PowerBook G4 400 (Original - Ti) Specs</h1><table>
      <tr><td>Introduction Date:</td><td>January 9, 2001</td><td>Discontinued Date:</td><td>October 16, 2001</td></tr>
      <tr><td>Processor Speed:</td><td>400 MHz</td><td>Processor Type:</td><td>PowerPC 7410 (G4)</td></tr>
      <tr><td>Standard RAM:</td><td>128 MB</td><td>Maximum RAM:</td><td>1 GB</td></tr>
      <tr><td>Apple Order No:</td><td>M7952LL/A</td><td>Apple Model No:</td><td>M5884</td></tr>
      <tr><td>Model ID:</td><td>PowerBook3,2</td><td>EMC:</td><td>1854</td></tr></table></body></html>`;
    await U.context().route('https://rddc.prova.workers.dev/**', r => { const u = new URL(r.request().url()).searchParams.get('url') || ''; seen.push(u); const H = { 'access-control-allow-origin': '*', 'content-type': 'text/html' };
      if (!u) return r.fulfill({ status: 200, headers: H, body: 'RDDC worker attivo' });
      if (/search_keywords=A1278/.test(u)) return r.fulfill({ status: 200, headers: H, body: '<a class="specs" href="/systems/apple/macbook/specs/macbook-a-specs.html">MacBook A</a><a class="specs" href="/systems/apple/macbook/specs/macbook-b-specs.html">MacBook B</a>' });
      if (/search_keywords=M5884/.test(u)) return r.fulfill({ status: 200, headers: H, body: '<html><body><div id="contentcenter_4colwrapper"><br></div><textarea id="results">PowerBook G4 400 (Original - Ti)\n</textarea></body></html>' });
      if (/\/systems\/apple\/powerbook_g4\/$/.test(u)) return r.fulfill({ status: 200, headers: H, body: '<a href="/systems/apple/powerbook_g4/specs/powerbook_g4_400.html">PowerBook G4 400 (Original - Ti)</a><a href="/systems/apple/powerbook_g4/specs/powerbook_g4_500.html">PowerBook G4 500 (Original - Ti)</a>' });
      if (/powerbook_g4_400\.html$/.test(u)) return r.fulfill({ status: 200, headers: H, body: SPEC });
      return r.fulfill({ status: 404, headers: H, body: '' }); });
    await U.evaluate(() => goBase(() => openSettings())); await U.waitForTimeout(300); await U.click('[data-m="emw"]'); await U.waitForTimeout(300);
    ok(await U.evaluate(() => /export default/.test(stack[stack.length - 1].querySelector('pre').textContent)), 'codice del worker nella pagina');
    await U.fill('#px', 'rddc.prova.workers.dev'); await U.click('[data-w="save"]'); await U.waitForFunction(() => /Funziona|⚠️/.test(document.querySelector('#pxo').textContent));
    eq(await U.evaluate(() => [LS.get('rd_proxy'), /✅ Funziona/.test(document.querySelector('#pxo').textContent), proxies()]), ['https://rddc.prova.workers.dev', true, ['https://rddc.prova.workers.dev']], 'collegato e provato; si usa solo il worker');
    await U.evaluate(() => goBase(() => openLookup({ prefill: 'M5884', onResult: r => { window._used = r.fields.nome } }))); await U.waitForTimeout(400);
    await U.click('#lg'); await U.waitForSelector('#lg.use', { timeout: 8000 });
    eq(await U.evaluate(() => [document.querySelector('#lg').textContent.trim(), !!document.querySelector('.btn.again'), /PowerBook G4 400/.test(document.querySelector('#lo').textContent)]), ['✓ Inserisci i dati', true, true], 'codice vecchio → scheda trovata dall\'indice; il tasto diventa «Inserisci i dati»');
    ok(seen.some(u => /\/systems\/apple\/powerbook_g4\/$/.test(u)), 'indice della famiglia consultato');
    await U.fill('#lq', 'A1278'); eq(await U.evaluate(() => [document.querySelector('#lg').textContent.trim(), !!document.querySelector('.btn.again')]), ['Cerca', false], 'cambiando il codice torna «Cerca»');
    await U.fill('#lq', 'M5884'); await U.click('#lg'); await U.waitForSelector('#lg.use', { timeout: 8000 });
    const n = seen.length; await U.click('.btn.again'); await U.waitForSelector('#lg.use', { timeout: 8000 }); ok(seen.length > n, 'il piccolo ↻ ripete la ricerca');
    await U.click('#lg'); await U.waitForTimeout(200); eq(await U.evaluate(() => window._used), 'PowerBook G4 400 (Original - Ti)', 'il tasto grande inserisce i dati');
    await U.context().close();
  });

  await test('2.8: da EveryMac con «Condividi» la scheda si compila da sola', async () => {
    const U = await phone('U8');
    const txt = 'PowerBook G4 400 (Original - Ti) Specs\nIntroduction Date:\nJanuary 9, 2001\nProcessor Speed:\n400 MHz\nProcessor Type:\nPowerPC 7410 (G4)\nStandard RAM:\n128 MB\nApple Model No:\nM5884\nModel ID:\nPowerBook3,2\nEMC:\n1854\n';
    await U.evaluate(t => openShared({ files: [], meta: { title: '', text: t, url: '' } }), txt); await U.waitForSelector('#pa.use', { timeout: 8000 });
    eq(await U.evaluate(() => [stack[stack.length - 1].querySelector('h2').textContent, /PowerBook3,2/.test(document.querySelector('#po').textContent)]), ['Incolla da EveryMac', true], 'testo condiviso analizzato subito');
    await U.click('#pa'); await U.waitForTimeout(500);
    eq(await U.evaluate(() => stack[stack.length - 1].querySelector('[name="nome"]').value), 'PowerBook G4 400 (Original - Ti)', 'modulo compilato');
    await U.context().close();
  });

  await test('2.8.1: RAM e memoria anche da iPhone/iPod e Mac vecchi, tagli di memoria con un tocco', async () => {
    const U = await phone('U9');
    const r = await U.evaluate(() => { const t = 'iPhone 3G 8, 16 GB Specs\nIntroduction Date:\nJuly 11, 2008\nProcessor Type:\nSamsung ARM 11\nOnboard RAM:\n128 MB\nStorage Capacity:\n8, 16 GB\nApple Model No:\nA1241\n';
      const c = 'Macintosh Classic II Specs\nIntroduction Date:\nOctober 21, 1991\nProcessor Speed:\n16 MHz\nStandard RAM:\n2 MB\nMaximum RAM:\n10 MB\nStandard Hard Drive:\n40 MB, 80 MB\nApple Model No:\nM4150\n';
      const a = importEM({ text: t }), b = importEM({ text: c }); return [a.fields.ram, a.fields.storage, a.fields.tagli.map(x => x.opts), b.fields.ram, b.fields.storage, memCuts('32 MB, 64 MB PC66').opts, memCuts('1 GB, 2 GB, 4 GB').opts, memCuts('128 MB')]; });
    eq(r, ['128 MB', '8, 16 GB', [['8 GB', '16 GB']], '2 MB (max 10 MB)', '40 MB, 80 MB', ['32 MB', '64 MB'], ['1 GB', '2 GB', '4 GB'], null], 'letture e tagli');
    await U.evaluate(async () => { const a = importEM({ text: 'iPhone 3G 8, 16 GB Specs\nIntroduction Date:\nJuly 11, 2008\nOnboard RAM:\n128 MB\nStorage Capacity:\n8, 16 GB\n' }); openForm(await mergeFetched({}, a, true), { fromLookup: true }); });
    await U.waitForTimeout(400);
    eq(await U.evaluate(() => [...document.querySelectorAll('.page .chips.cuts [data-cut]')].map(b => b.textContent)), ['8 GB', '16 GB'], 'scelte sotto Archiviazione');
    await U.click('.page .chips.cuts [data-cut="16 GB"]');
    eq(await U.evaluate(() => { const f = stack[stack.length - 1].querySelector('form'); return [f.nome.value, f.storage.value, document.querySelector('.chips.cuts .on').textContent]; }), ['iPhone 3G 16 GB', '16 GB', '16 GB'], 'un tocco aggiorna memoria e nome');
    await U.click('.page .chips.cuts [data-cut="8 GB"]');
    eq(await U.evaluate(() => { const f = stack[stack.length - 1].querySelector('form'); return [f.nome.value, f.storage.value]; }), ['iPhone 3G 8 GB', '8 GB'], 'si può cambiare taglio');
    await U.context().close();
  });

  await test('2.8.2: foto verticali centrate nelle miniature, il volo atterra sul riquadro, barra in fondo allineata', async () => {
    const U = await phone('U10');
    await U.evaluate(async () => { const v = document.createElement('canvas'); v.width = 900; v.height = 1200; v.getContext('2d').fillRect(0, 0, 900, 1200); const img = v.toDataURL('image/jpeg', .8);
      await saveDev({ id: 'vt', nome: 'iPhone 3G', tipologia: 'Smartphone', foto: [img], thumb: img, creato: Date.now() }); render(); });
    await U.waitForTimeout(400);
    const r = await U.evaluate(() => { const th = document.querySelector('#list [data-id="vt"] .th'), im = th.querySelector('img'), a = th.getBoundingClientRect(), b = im.getBoundingClientRect(), t = thumbOf('vt');
      return [Math.round(b.height) === Math.round(a.height), Math.round(b.top) === Math.round(a.top), Math.round(t.r.height) === Math.round(a.height)]; });
    eq(r, [true, true, true], 'la foto riempie il riquadro (centrata) e il volo usa il riquadro visibile');
    await U.waitForTimeout(400);
    const d = await U.evaluate(() => { const R = e => e.getBoundingClientRect(), dk = R($('#dock')), fb = R($('#fab')), on = R($('#seg button.on')), i = R($('.segi'));
      return [Math.abs((dk.top + dk.height / 2) - (fb.top + fb.height / 2)) < 1, Math.abs(on.left - i.left) < 1.5, Math.abs(on.width - i.width) < 1.5]; });
    eq(d, [true, true, true], 'barra e + centrati, goccia sul pulsante attivo');
    await U.context().close();
  });

  await test('2.9: Oggi — una voce si rimanda scorrendola (Domani, Rimanda…, scorrimento completo) e si ritrova', async () => {
    const U = await phone('V1', { hasTouch: true, isMobile: true });
    await U.evaluate(async () => { await saveDev({ id: 'm1', nome: 'PowerBook G3', tipologia: 'Portatile', creato: Date.now() }); await saveDev({ id: 'm2', nome: 'iBook', tipologia: 'Portatile', creato: Date.now(), interventi: [{ id: 'x', tipo: 'Pulizia', prossimo: '2026-01-01' }] }); render(); });
    await U.waitForTimeout(300);
    const c = await U.context().newCDPSession(U), T = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const box = async id => U.evaluate(id => { const b = document.querySelector('#' + id).getBoundingClientRect(); return { x: b.x, y: b.y + b.height / 2, w: b.width }; }, id);
    let b = await box('manB');
    await T('touchStart', b.x + b.w - 30, b.y); for (let i = 1; i <= 8; i++) { await T('touchMove', b.x + b.w - 30 - i * 15, b.y); await U.waitForTimeout(16); } await T('touchEnd'); await U.waitForTimeout(400);
    ok(await U.evaluate(() => document.querySelector('.ogw[data-ogk="manB"]').classList.contains('open')), 'scorrendo un po\' compaiono i tasti');
    await U.click('.ogw[data-ogk="manB"] [data-snz="pick"]'); await U.waitForSelector('.modal.sheet');
    await U.click('.modal.sheet [data-c="2"]'); await U.waitForTimeout(500);
    eq(await U.evaluate(() => [LS.get('rd_snooze').manB === addDays(today(), 7), !document.querySelector('#manB'), !!document.querySelector('[data-snzshow]')]), [true, true, true], '«Fra una settimana»: voce nascosta, richiamo presente');
    b = await box('dueB');
    await T('touchStart', b.x + b.w - 20, b.y); for (let i = 1; i <= 14; i++) { await T('touchMove', b.x + b.w - 20 - i * 20, b.y); await U.waitForTimeout(16); } await T('touchEnd'); await U.waitForTimeout(700);
    eq(await U.evaluate(() => [LS.get('rd_snooze').dueB === addDays(today(), 1), /2 voci rimandate/.test(document.querySelector('[data-snzshow]').textContent)]), [true, true], 'scorrimento completo: a domani');
    await U.click('[data-snzshow]'); await U.waitForTimeout(300);
    eq(await U.evaluate(() => [!!document.querySelector('#manB'), !!document.querySelector('#dueB')]), [true, true], '«mostra» le riporta');
    await U.evaluate(() => LS.set('rd_snooze', { manB: today() })); await U.evaluate(() => render());
    ok(await U.evaluate(() => !!document.querySelector('#manB')), 'alla data scelta la voce torna da sola');
    await U.context().close();
  });

  await test('2.9: anteprima a pressione lunga con azioni rapide (acceso, sposta, intervento)', async () => {
    const U = await phone('V2');
    await U.evaluate(async () => { await saveDev({ id: 'q1', nome: 'iMac G4', tipologia: 'All-in-one', luogo: 'Damiano', creato: Date.now() }); render(); openPeek('q1', document.querySelector('#list [data-id="q1"]')); });
    await U.waitForSelector('.peek [data-pk="on"]');
    eq(await U.evaluate(() => [...document.querySelectorAll('.peek [data-pk]')].map(b => b.dataset.pk)), ['open', 'edit', 'on', 'mv', 'int', 'sel', 'mu', 'del'], 'azioni nell\'anteprima, Elimina in fondo');
    await U.click('.peek [data-pk="on"]'); await U.waitForTimeout(500);
    eq(await U.evaluate(() => devices.find(d => d.id === 'q1').man_on), await U.evaluate(() => today()), 'segnato acceso oggi');
    await U.evaluate(() => openPeek('q1', document.querySelector('#list [data-id="q1"]'))); await U.waitForSelector('.peek [data-pk="mv"]');
    await U.click('.peek [data-pk="mv"]'); await U.waitForSelector('.modal [data-cl="Alex"]'); await U.click('.modal [data-cl="Alex"]'); await U.waitForTimeout(400);
    eq(await U.evaluate(() => { const d = devices.find(d => d.id === 'q1'); return [d.luogo, d.spostamenti.length]; }), ['Alex', 1], 'spostato, con lo storico degli spostamenti');
    await U.context().close();
  });

  await test('2.9: Gemini legge l\'etichetta dalla foto e stima il valore (con le fonti) nello storico', async () => {
    const U = await phone('V3'); const seen = [];
    const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
    await U.context().route('https://generativelanguage.googleapis.com/**', r => { const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      const u = new URL(q.url()); if (/\/models$/.test(u.pathname)) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ data: [{ id: 'gemini-3.5-flash' }], models: [{ name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] }] }) });
      const b = JSON.parse(q.postData()), parts = b.contents[0].parts; seen.push({ img: parts.some(p => p.inline_data), web: !!b.tools });
      const txt = parts.some(p => p.inline_data) ? JSON.stringify({ marca: 'Apple', nome: 'iBook G3', modello: 'M2453', seriale: 'UV0123ABCDE', identifier: 'PowerBook2,1', anno: 2000, alimentazione: '24V 1.875A', certezza: 'alta' })
        : JSON.stringify({ min: 60, max: 140, tipico: 95, valuta: 'EUR', base: 'Vendite eBay 2025-2026', fattori: ['batteria', 'cerniere'], certezza: 'media' });
      return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: txt }] }, finishReason: 'STOP', groundingMetadata: b.tools ? { groundingChunks: [{ web: { uri: 'https://www.ebay.it/x', title: 'eBay' } }] } : undefined }] }) }); });
    await U.evaluate(() => { LS.set('rd_gem', { key: 'AIzaTEST', model: 'gemini-3.5-flash' }); openLabel({ onResult: r => openForm(r.fields, { fromLookup: true }) }); });
    await U.waitForTimeout(300);
    const v = await U.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 200; c.getContext('2d').fillRect(0, 0, 400, 200); return c.toDataURL('image/jpeg').split(',')[1]; });
    const [fc] = await Promise.all([U.waitForEvent('filechooser'), U.click('[data-lb="gal"]')]); await fc.setFiles({ name: 'etichetta.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(v, 'base64') });
    await U.waitForSelector('[data-lb="look"]', { timeout: 8000 });
    eq(await U.evaluate(() => [document.querySelector('[data-lb="look"]').textContent.trim(), /UV0123ABCDE/.test(document.querySelector('#lbo').textContent)]), ['🔎 Cerca la scheda con «PowerBook2,1»', true], 'dati letti, ricerca proposta con il Model ID');
    ok(seen[0].img && !seen[0].web, 'foto inviata, senza ricerca web');
    await U.click('[data-lb="only"]'); await U.waitForTimeout(400);
    eq(await U.evaluate(() => { const f = stack[stack.length - 1].querySelector('form'); return [f.seriale.value, f.modello.value, f.anno.value, /24V/.test(f.note.value)]; }), ['UV0123ABCDE', 'M2453', '2000', true], 'modulo compilato dall\'etichetta');
    await U.evaluate(async () => { await saveDev({ id: 've', nome: 'iBook G3', tipologia: 'Portatile', acq_prezzo: 50, creato: Date.now() }); goBase(() => openValEst(devices.find(d => d.id === 've'))); });
    await U.waitForSelector('[data-ve="add"]', { timeout: 8000 });
    eq(await U.evaluate(() => [document.querySelector('.vest b').textContent, /eBay/.test(document.querySelector('#veo').textContent)]), ['€ 95', true], 'forbice, valore tipico e fonti');
    await U.click('[data-ve="add"]'); await U.waitForTimeout(600);
    eq(await U.evaluate(() => { const d = devices.find(d => d.id === 've'); return [d.valore, d.valori.slice(-1)[0].fonte, d.valori.slice(-1)[0].note]; }), [95, 'Stima Gemini', 'forbice € 60–140'], 'aggiunta allo storico del valore');
    await U.context().close();
  });

  await test('2.9: Cosa manca — linee Apple con i modelli mancanti, in wishlist con un tocco', async () => {
    const U = await phone('V4');
    await U.evaluate(async () => { AWIDX = [['iPod nano (1st generation)', 'A1137', '', 'iPod'], ['iPod nano (2nd generation)', 'A1199', '', 'iPod'], ['iPod nano (3rd generation)', 'A1236', '', 'iPod'], ['iMac G3', 'M4984', 'iMac,1', 'Mac'], ['iMac G3 (Fruit Colors)', 'M4984', 'iMac,1', 'Mac'], ['iMac G3 (Slot Loading)', 'M5521', 'PowerMac2,1', 'Mac'], ['iBook', 'M2453', 'PowerBook2,1', 'Mac'], ['iBook SE', 'M2453', 'PowerBook2,1', 'Mac'], ['iBook Firewire', 'M6411', 'PowerBook2,2', 'Mac']];
      for (const d of [{ id: 'n1', nome: 'iPod nano Original 1 GB', modello: 'A1137', tipologia: 'Lettore musicale' }, { id: 'n2', nome: 'iMac G3/333 (Fruit Colors)', modello: 'M4984', identifier: 'iMac,1', tipologia: 'All-in-one' }, { id: 'n3', nome: 'iBook G3/366 SE (Original/Clamshell)', modello: 'M2453', identifier: 'PowerBook2,1', tipologia: 'Portatile' }]) await saveDev({ ...d, creato: Date.now() }); render(); });
    const g = await U.evaluate(() => gapsData(AWIDX).map(x => [x.f, x.n, x.tot, x.rows.filter(r => r.own.length).map(r => r.x[0])]));
    eq(g.sort(), [['iBook', 1, 3, ['iBook SE']], ['iMac G3', 1, 3, ['iMac G3 (Fruit Colors)']], ['iPod nano', 1, 3, ['iPod nano (1st generation)']]].sort(), 'un modello per oggetto, linee giuste');
    await U.evaluate(() => openGaps()); await U.waitForSelector('[data-trw]', { state: 'attached' }); await U.evaluate(() => document.querySelector('[data-trw]').click()); await U.waitForTimeout(400);
    ok(await U.evaluate(() => devices.some(d => d.wish && d.marca === 'Apple' && d.linea)), 'modello mancante aggiunto alla wishlist');
    await U.context().close();
  });

  await test('2.13: Cosa manca per scocca — varianti dello stesso computer contate una volta', async () => {
    const U = await phone('V4b');
    await U.evaluate(async () => { AWIDX = [['MacBook Pro (15-inch, Early 2008)', 'A1260', 'MacBookPro4,1', 'Mac'], ['MacBook Pro (17-inch, Early 2008)', 'A1261', 'MacBookPro4,1', 'Mac'], ['MacBook Pro (15-inch, Late 2006)', 'A1211', 'MacBookPro2,2', 'Mac'], ['MacBook Pro (15-inch, Mid 2009)', 'A1286', 'MacBookPro5,4', 'Mac'], ['MacBook Pro (Retina, 15-inch, Mid 2015)', 'A1398', 'MacBookPro11,4', 'Mac'], ['MacBook Pro (15-inch, 2016)', 'A1707', 'MacBookPro13,3', 'Mac'], ['MacBook (13-inch, Late 2008)', 'A1278', 'MacBook5,1', 'Mac'], ['MacBook (13-inch, Mid 2006)', 'A1181', 'MacBook1,1', 'Mac'],
        ['iBook', 'M2453', 'PowerBook2,1', 'Mac'], ['iBook Firewire', 'M6411', 'PowerBook2,2', 'Mac'], ['iBook (Dual USB)', 'M6497', 'PowerBook4,1', 'Mac'], ['iBook (12-inch, Mid 2005)', 'A1133', 'PowerBook6,7', 'Mac'], ['iBook (14-inch, Mid 2005)', 'A1134', 'PowerBook6,7', 'Mac'], ['PowerBook 5300', 'M2785', '', 'Mac'], ['PowerBook 5300c', 'M2785', '', 'Mac'], ['PowerBook 190', 'M3047', '', 'Mac'], ['PowerBook 1400c', 'M3571', '', 'Mac']];
      for (const d of [{ id: 'g1', nome: 'MacBook Pro "Core 2 Duo" 2.6 17" (08)', modello: 'A1261', identifier: 'MacBookPro4,1', tipologia: 'Portatile' }, { id: 'g2', nome: 'iBook G4/1.42 14-Inch (Mid-2005 - Op)', modello: 'A1134', identifier: 'PowerBook6,7', tipologia: 'Portatile' }, { id: 'g3', nome: 'PowerBook 5300c', modello: 'M2785', tipologia: 'Portatile' }]) await saveDev({ ...d, creato: Date.now() }); render(); });
    const g = await U.evaluate(() => Object.fromEntries(gapsData(AWIDX, 'gen').map(x => [x.f, x.rows.map(r => (r.own.length ? '✓' : '') + r.x[0])])));
    eq(g['MacBook Pro'], ['✓MacBook Pro in alluminio (2006–2008)', 'MacBook Pro unibody e Retina (2008–2015)', 'MacBook Pro USB-C e Touch Bar (2016–2022)'], 'MacBook Pro: misure e processori nella stessa scocca, unibody e Retina insieme');
    eq(g.iBook, ['iBook G3 Clamshell (1999–2000)', 'iBook G3 bianco «Dual USB» (2001–2003)', '✓iBook G4 (2003–2005)'], 'iBook per scocca');
    eq(g.PowerBook, ['PowerBook 190 e 5300 (1995)', 'PowerBook 1400 (1996)'].map((x, i) => i ? x : '✓' + x), 'PowerBook classici per scocca');
    ok(!g.MacBook, 'il MacBook unibody (stesso codice A1278 del MacBook Pro 13") resta nella sua linea, non posseduta');
    eq(await U.evaluate(() => gapsData(AWIDX).find(x => x.f === 'MacBook Pro').tot), 6, '«Tutti i modelli» resta disponibile');
    await U.evaluate(() => { LS.set('rd_gapmode', 'gen'); openGaps(); }); await U.waitForSelector('[data-trw]', { state: 'attached' });
    ok(await U.evaluate(() => /Portatili pro/.test(document.querySelector('#gpo').textContent) && [...document.querySelectorAll('.tr-n.own')].some(n => /MacBook Pro in alluminio/.test(n.textContent)) && document.querySelector('[data-gm="gen"]').classList.contains('on')), 'vista per scocca predefinita, linee della metro con le stazioni accese');
    await U.evaluate(() => { const b = [...document.querySelectorAll('[data-trw]')].find(b => /unibody e Retina/.test(b.textContent)); b.click(); }); await U.waitForTimeout(400);
    eq(await U.evaluate(() => { const w = devices.find(d => d.wish && /unibody e Retina/.test(d.nome)); return w && [w.linea, w.modello]; }), ['MacBook Pro', ''], 'scocca in wishlist con la sua linea');
    await U.click('[data-gm="models"]'); await U.waitForTimeout(200);
    ok(await U.evaluate(() => /Late 2006/.test(document.querySelector('#gpo').textContent) && LS.get('rd_gapmode') === 'models'), 'passando a «Tutti i modelli» torna l\'elenco completo');
    await U.context().close();
  });

  await test('2.9: tira giù per sincronizzare, finestre chiuse trascinandole, scorciatoie dall\'icona, elenco animato', async () => {
    const U = await phone('V5', { hasTouch: true, isMobile: true });
    await U.evaluate(async () => { for (let i = 0; i < 6; i++) await saveDev({ id: 'f' + i, nome: 'Oggetto ' + i, anno: 1990 + i, tipologia: 'Computer', creato: Date.now() }); render(); window.syncDB = async () => { window._synced = (window._synced || 0) + 1 }; scrollTo(0, 0); });
    const c = await U.context().newCDPSession(U), T = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await T('touchStart', 200, 330); for (let i = 1; i <= 12; i++) { await T('touchMove', 200, 330 + i * 16); await U.waitForTimeout(16); } await T('touchEnd'); await U.waitForTimeout(900);
    eq(await U.evaluate(() => window._synced), 1, 'tirando giù dalla cima parte la sincronizzazione');
    await U.evaluate(() => { window._sh = 'attesa'; sheet('Prova', [{ t: 'Uno' }, { t: 'Due' }]).then(i => window._sh = i); }); await U.waitForSelector('.modal.sheet'); await U.waitForFunction(() => !document.querySelector('.modal.sheet>div').getAnimations().some(a => a.playState === 'running')); await U.waitForTimeout(100);
    const b = await U.evaluate(() => { const r = document.querySelector('.modal.sheet>div').getBoundingClientRect(); const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; return { x: r.x + r.width / 2, y: r.y + 24 }; });
    await T('touchStart', b.x, b.y); for (let i = 1; i <= 10; i++) { await T('touchMove', b.x, b.y + i * 22); await U.waitForTimeout(16); } await T('touchEnd'); await U.waitForTimeout(500);
    eq(await U.evaluate(() => [window._sh, !!document.querySelector('.modal')]), [-1, false], 'foglio chiuso trascinandolo in basso (come Annulla)');
    await U.evaluate(() => { S.sel = {}; S.q = ''; render(); S.sort = S.sort === 'anno_d' ? 'anno_a' : 'anno_d'; LS.set('rd_sort', S.sort); render(); });
    ok(await U.evaluate(() => [...document.querySelectorAll('#list [data-id]')].some(x => x.getAnimations().length)), 'cambiando l\'ordine le schede si spostano con un\'animazione');
    ok(await U.evaluate(async () => { const m = await (await fetch('manifest.webmanifest')).json(); return m.shortcuts.map(s => s.url).join() === './index.html?azione=aggiungi,./index.html?azione=guida,./index.html?azione=manutenzione,./index.html?azione=cerca'; }), 'scorciatoie nel manifest');
    await U.goto(URL0 + '?azione=aggiungi'); await U.waitForFunction(() => typeof stack !== 'undefined' && stack.length && /Aggiungi/.test(stack[stack.length - 1].querySelector('h2').textContent), null, { timeout: 5000 });
    eq(await U.evaluate(() => location.search), '', 'scorciatoia «Aggiungi» apre la pagina e pulisce l\'indirizzo');
    await U.context().close();
  });

  await test('2.9: nel giro la ✗ chiede cosa non va; batteria esaurita = solo accensione', async () => {
    const U = await phone('V6');
    await U.evaluate(async () => { await saveDev({ id: 'bt', nome: 'PowerBook G3 Pismo', tipologia: 'Portatile', luogo: 'Damiano', man_batt: 'Ricaricabile (da tenere carica)', creato: Date.now() }); render(); openMaintenance(); });
    await U.waitForSelector('[data-mid="bt"] [data-mg="ko"]');
    ok(await U.evaluate(() => !!document.querySelector('[data-mid="bt"] [data-mg="charge"]')), 'prima: nel giro di ricarica');
    await U.click('[data-mid="bt"] [data-mg="ko"]'); await U.waitForSelector('.modal.sheet');
    eq(await U.evaluate(() => [...document.querySelectorAll('.modal.sheet .shi b')].map(b => b.textContent)), ['La batteria non regge', 'Batteria morta', 'Non si accende'], 'scelte della ✗');
    await U.click('.modal.sheet [data-c="0"]'); await U.waitForTimeout(500);
    eq(await U.evaluate(() => { const d = devices.find(x => x.id === 'bt'), t = manTargets(d)[0], st = manState(t); return [d.batt_stato, d.man_on === today(), st.rech, st.dueCh, d.stato || '', d.manutenzioni.slice(-1)[0].tipo]; }), ['Tampona ma non regge', true, false, false, '', 'batt'], 'stato batteria nella scheda, accensione fatta, fuori dal giro di ricarica');
    ok(await U.evaluate(() => manTargets(devices.find(x => x.id === 'bt')).length === 1), 'resta nel giro di accensione');
    await U.context().close();
  });

  await test('2.10: modello 3D — caricamento nella scheda, sincronizzazione in modelli/, orientamento, piedistallo', async () => {
    const U = await phone('M3');
    await U.evaluate(async () => { LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }); await saveDev({ id: 'm3', nome: 'iPod classic', tipologia: 'Lettore musicale', creato: Date.now() }); render(); openDetail('m3'); });
    await U.waitForTimeout(400);
    eq(await U.evaluate(() => [m3dType('a.SPZ'), m3dType('b.sog'), m3dType('c.ply'), m3dType('d.ksplat'), m3dType('e.glb'), m3dType('f.fbx')]), ['spz', 'pcsogszip', 'ply', 'ksplat', 'glb', ''], 'formati riconosciuti');
    await U.click('.page.det [data-moreacts]'); await U.waitForSelector('.modal.sheet');
    const [fc] = await Promise.all([U.waitForEvent('filechooser'), U.evaluate(() => [...document.querySelectorAll('.modal.sheet .shi')].find(b => /modello 3D/.test(b.textContent)).click())]);
    await fc.setFiles({ name: 'ipod.spz', mimeType: 'application/octet-stream', buffer: Buffer.from('finto modello splat '.repeat(50)) });
    await U.waitForFunction(() => stack.length && stack[stack.length - 1].classList.contains('m3root'), null, { timeout: 5000 });
    eq(await U.evaluate(() => { const m = devices.find(d => d.id === 'm3').m3d; return [m.nome, m.tipo, /^local:/.test(m.data), m.rot]; }), ['ipod.spz', 'spz', true, [0, 0, 0]], 'nella scheda solo il riferimento al file (nella cache), pagina 3D aperta');
    await U.waitForSelector('.m3err', { timeout: 15000 });
    ok(await U.evaluate(() => /visualizzatore 3D/.test(document.querySelector('.m3err').textContent)), 'senza rete per la libreria: messaggio chiaro');
    await U.click('[data-m3edit]'); await U.waitForSelector('.m3ed:not([hidden])'); await U.click('[data-rot="0"]'); await U.waitForTimeout(400);
    eq(await U.evaluate(() => devices.find(d => d.id === 'm3').m3d.rot), [180, 0, 0], 'Capovolgi salva l\'orientamento');
    await U.evaluate(() => goBase(() => openDetail('m3'))); await U.waitForTimeout(500);
    eq(await U.evaluate(() => [!!document.querySelector('.page.det .hb3d'), /ipod\.spz/.test(document.querySelector('.page.det .m3sec').textContent)]), [true, true], 'pulsante 3D sulla foto e sezione Modello 3D');
    await U.evaluate(async () => { await ghSync(true); });
    const f = ghFiles(), j = JSON.parse(f.get('collezione.json').toString()), m = j.devices.find(d => d.id === 'm3').m3d;
    ok(/^modelli\/[0-9a-f]{40}\.spz$/.test(m.data) && f.has(m.data) && /finto modello/.test(f.get(m.data).toString()), 'il file del modello va su GitHub in modelli/ (una volta sola): ' + m.data);
    await U.evaluate(() => goBase(() => openPlinth([devices.find(d => d.id === 'm3')], 0, false))); await U.waitForTimeout(800);
    ok(await U.evaluate(() => !!document.querySelector('.pl [data-m3w="m3"]') && /3D/.test(document.querySelector('.pl .m3tag').textContent)), 'sul piedistallo c\'è il posto del modello 3D');
    await U.context().close();
  });

  await test('2.11: seconda modalità 3D (convertibili), nomi, sincronizzazione e pulsante sul piedistallo', async () => {
    const U = await phone('M4');
    await U.evaluate(async () => { LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }); await saveDev({ id: 'cv', nome: 'ThinkPad X41 Tablet', tipologia: 'Portatile', creato: Date.now(), m3d: { id: 'a', nome: 'aperto.spz', size: 10, tipo: 'spz', data: 'data:application/octet-stream;base64,' + btoa('modello aperto'), rot: [0, 0, 0] } }); render(); openDetail('cv'); });
    await U.waitForTimeout(400);
    eq(await U.evaluate(() => [...document.querySelectorAll('.page.det .m3sec~.row button')].map(b => b.textContent.trim())), ['🧊 Guarda in 3D', '🏛️ Sul piedistallo', '⋯ Opzioni'], 'nella scheda solo i tasti principali; il resto nelle Opzioni');
    await U.click('.page.det [data-m3more]'); await U.waitForSelector('.modal.sheet'); await U.waitForTimeout(250);
    await U.evaluate(() => [...document.querySelectorAll('.modal.sheet .shi')].find(b => /seconda modalità/.test(b.textContent)).click()); await U.waitForSelector('#ml1');
    eq(await U.evaluate(() => [document.querySelector('#ml1').value, document.querySelector('#ml2').value]), ['Portatile', 'Tablet'], 'nomi proposti');
    await U.fill('#ml2', 'Modalità tablet');
    const [fc] = await Promise.all([U.waitForEvent('filechooser'), U.click('.modal [data-y]')]);
    await fc.setFiles({ name: 'tablet.spz', mimeType: 'application/octet-stream', buffer: Buffer.from('modello tablet '.repeat(20)) });
    await U.waitForFunction(() => stack.length && stack[stack.length - 1].classList.contains('m3root'), null, { timeout: 5000 });
    eq(await U.evaluate(() => { const d = devices.find(x => x.id === 'cv'); return [d.m3d.label, d.m3d2.label, d.m3d2.nome, !!document.querySelector('.m3root .m3sw')]; }), ['Portatile', 'Modalità tablet', 'tablet.spz', true], 'seconda modalità salvata, pulsante di cambio nella vista 3D');
    await U.evaluate(() => goBase(() => openDetail('cv'))); await U.waitForTimeout(500);
    ok(await U.evaluate(() => document.querySelectorAll('.page.det .m3sec').length === 2 && /Modalità tablet/.test(document.querySelector('.page.det').textContent)), 'la scheda mostra le due modalità');
    await U.evaluate(async () => { await ghSync(true); });
    const f = ghFiles(), d = JSON.parse(f.get('collezione.json').toString()).devices.find(x => x.id === 'cv');
    ok(/^modelli\//.test(d.m3d.data) && /^modelli\//.test(d.m3d2.data) && f.has(d.m3d2.data) && d.m3d2.label === 'Modalità tablet', 'entrambi i file in modelli/');
    await U.evaluate(() => goBase(() => openPlinth([devices.find(x => x.id === 'cv')], 0, false))); await U.waitForTimeout(700);
    eq(await U.evaluate(() => { const b = document.querySelector('.pl [data-m3sw="cv"]'); return b && [b.textContent.trim(), b.classList.contains('wait')]; }), ['⇄ Modalità tablet', true], 'sul piedistallo il pulsante aspetta che la seconda modalità sia pronta');
    await U.context().close();
  });

  await test('2.11: grafico del valore — arco di tempo e data di acquisto (con il mese) per una sola quotazione', async () => {
    const U = await phone('M5');
    const r = await U.evaluate(async () => { const d = { id: 'va', nome: 'Apple IIc', acq_anno: 2019, acq_mese: 'maggio', acq_prezzo: 100, valore: 300, valori: [{ id: 'v', data: '2026-11-01', valore: 300, fonte: 'Stima iniziale' }], creato: Date.now() };
      const p = valSeries(d, false); const c = clipSeries([{ t: 1, v: 10 }, { t: 5, v: 20 }, { t: 9, v: 30 }], 6);
      return [new Date(p[0].t).toISOString().slice(0, 7), acqLabel(d), c.map(x => [x.t, x.v]), valSeries({ ...d, valori: [...d.valori, { id: 'w', data: '2026-11-10', valore: 320 }] }, false).length]; });
    eq(r, ['2019-05', 'maggio 2019', [[6, 20], [9, 30]], 2], 'una sola quotazione vale dal mese di acquisto; il taglio parte dal valore in vigore');
    await U.evaluate(async () => { await saveDev({ id: 'v1', nome: 'iMac G3', acq_anno: 2020, acq_prezzo: 80, valore: 150, creato: Date.now() }); await saveDev({ id: 'v2', nome: 'iBook', acq_anno: 2023, acq_mese: 'marzo', acq_prezzo: 60, valore: 90, creato: Date.now() }); render(); openStats(); });
    await U.waitForSelector('[data-vr]');
    eq(await U.evaluate(() => [[...document.querySelectorAll('[data-vr]')].map(b => b.textContent), document.querySelector('[data-vr].on').textContent]), [['1 anno', '2 anni', '5 anni', 'Tutto'], '2 anni'], 'scelta dell\'arco, due anni di partenza');
    await U.click('[data-vr="0"]'); eq(await U.evaluate(() => LS.get('rd_vrange')), 0, '«Tutto» ricordato');
    await U.evaluate(() => goBase(() => openForm({ nome: 'Prova' }))); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [...stack[stack.length - 1].querySelector('[name="acq_mese"]').options].map(o => o.value).slice(0, 3)), ['', 'gennaio', 'febbraio'], 'mese di acquisto nel modulo (facoltativo)');
    await U.context().close();
  });

  await test('2.11.1: invio dei modelli 3D visibile — stato nella scheda, copia locale in cache, errore chiaro se GitHub rifiuta', async () => {
    const U = await phone('M6');
    await U.evaluate(async () => { LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }); await saveDev({ id: 'up', nome: 'iPod mini', tipologia: 'Lettore musicale', creato: Date.now(), m3d: { id: 'a', nome: 'mini.spz', size: 20, tipo: 'spz', data: 'data:application/octet-stream;base64,' + btoa('modello mini '.repeat(30)), rot: [0, 0, 0] } }); render(); openDetail('up'); });
    await U.waitForTimeout(400);
    ok(await U.evaluate(() => /Non ancora su GitHub/.test(document.querySelector('.page.det .m3st').textContent)), 'prima dell\'invio: «non ancora su GitHub»');
    let rifiuta = true;
    await U.context().route('https://api.github.com/repos/test/RDDC/git/blobs', r => { const b = r.request().postData() || ''; if (rifiuta && b.length > 400) return r.fulfill({ status: 422, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ message: 'too large' }) }); return r.fallback(); });
    await U.evaluate(async () => { await ghSync(false); });
    ok(await U.evaluate(() => /modello 3D.*non riuscito.*troppo grande/.test(document.querySelector('#toast').textContent) && /^(data|local):/.test(devices.find(d => d.id === 'up').m3d.data)), 'errore mostrato anche nella sincronizzazione automatica, il modello resta sul telefono');
    rifiuta = false;
    await U.evaluate(async () => { await ghSync(false); }); await U.waitForTimeout(300);
    const r = await U.evaluate(async () => { const m = devices.find(d => d.id === 'up').m3d, c = await caches.open('rddc-modelli'), hit = await c.match(remoteURL(m.data)); return [/^modelli\/[0-9a-f]{40}\.spz$/.test(m.data), !!hit, hit ? (await hit.text()).slice(0, 12) : '', new TextDecoder().decode(await m3dBytes(m)).slice(0, 12)]; });
    eq(r, [true, true, 'modello mini', 'modello mini'], 'dopo l\'invio: percorso su GitHub nella scheda, file nella cache, il modello si apre ancora');
    await U.evaluate(() => openDetail('up', true)); await U.waitForTimeout(400);
    ok(await U.evaluate(() => /Su GitHub/.test(document.querySelector('.page.det .m3st').textContent)), 'stato «Su GitHub»');
    const n0 = gh.n; await U.evaluate(async () => { await ghSync(false); }); eq(gh.n, n0, 'la sincronizzazione successiva non crea commit inutili');
    await U.context().close();
  });

  await test('2.12: modelli da KIRI (PLY) e formati sbagliati: sempre un messaggio; isola di avanzamento', async () => {
    const U = await phone('M7');
    await U.evaluate(async () => { await saveDev({ id: 'kr', nome: 'Nokia 3310', tipologia: 'Telefono', creato: Date.now() }); render(); });
    let [fc] = await Promise.all([U.waitForEvent('filechooser'), U.evaluate(() => { m3dAdd(devices.find(d => d.id === 'kr')) })]);
    await fc.setFiles({ name: 'scansione.zip', mimeType: 'application/zip', buffer: Buffer.from('PK finto') });
    await U.waitForTimeout(300);
    ok(await U.evaluate(() => /non è un modello riconosciuto/.test(document.querySelector('#toast').textContent) && !devices.find(d => d.id === 'kr').m3d), 'formato sbagliato: lo dice');
    [fc] = await Promise.all([U.waitForEvent('filechooser'), U.evaluate(() => { m3dAdd(devices.find(d => d.id === 'kr')) })]);
    await fc.setFiles({ name: 'kiri.ply', mimeType: 'application/octet-stream', buffer: Buffer.from('ply\nformat binary_little_endian 1.0\nend_header\n' + 'x'.repeat(400)) });
    await U.waitForFunction(() => devices.find(d => d.id === 'kr').m3d, null, { timeout: 15000 });
    eq(await U.evaluate(() => { const m = devices.find(d => d.id === 'kr').m3d; return [m.nome, m.tipo, LS.get('rd_errlog', []).some(e => /conversione in SPZ/.test(e.where || e.w || JSON.stringify(e)))]; }), ['kiri.ply', 'ply', true], 'senza la libreria per comprimere, il PLY si salva così com\'è (e l\'errore resta nel registro)');
    await U.evaluate(() => { isle('t', { t: 'Invio modello 3D · 12 MB', p: .4 }); });
    eq(await U.evaluate(() => { const e = document.querySelector('#isle'); return [e.classList.contains('on'), e.querySelector('.isl-p').textContent, e.querySelector('.isl-bar b').style.width]; }), [true, '40%', '40%'], 'isola con la percentuale');
    await U.evaluate(() => isleEnd('t', 'Modello 3D su GitHub')); ok(await U.evaluate(() => document.querySelector('#isle').classList.contains('ok')), 'isola chiusa con la spunta');
    await U.context().close();
  });

  await test('2.12.1: PLY con opacità e dimensioni «espanse» (KIRI) corretti all\'importazione; PLY standard intatti', async () => {
    const U = await phone('M8');
    const r = await U.evaluate(() => { const mk = (op, sc) => { const props = ['x', 'y', 'z', 'opacity', 'scale_0', 'scale_1', 'scale_2'], h = 'ply\nformat binary_little_endian 1.0\nelement vertex 2\n' + props.map(p => 'property float ' + p + '\n').join('') + 'end_header\n';
        const hb = new TextEncoder().encode(h), u = new Uint8Array(hb.length + 2 * 28); u.set(hb); const dv = new DataView(u.buffer);
        [[0, 0, 0, op[0], sc, sc, sc], [1, 1, 1, op[1], sc, sc, sc]].forEach((v, i) => v.forEach((x, j) => dv.setFloat32(hb.length + i * 28 + j * 4, x, true))); return { u, off: hb.length }; };
      const read = (u, off, i, j) => new DataView(u.buffer, u.byteOffset).getFloat32(off + i * 28 + j * 4, true);
      const a = mk([0.97, 0.5], 0.025), fa = plyFix(a.u), b = mk([4.2, -1.3], -4.6), fb = plyFix(b.u);
      return [fa.op, fa.sc, +read(fa.bytes, a.off, 0, 3).toFixed(3), +read(fa.bytes, a.off, 1, 3).toFixed(3), +read(fa.bytes, a.off, 0, 4).toFixed(3), !!fb.op, !!fb.sc, fb.bytes === b.u]; });
    eq(r, [true, true, 3.476, 0, -3.689, false, false, true], 'opacità → logit e dimensioni → logaritmo solo quando servono');
    await U.context().close();
  });

  await test('2.12.2: i file dei modelli non stanno nelle schede (memoria): le schede vecchie vengono spostate nella cache', async () => {
    const U = await phone('M9');
    await U.evaluate(async () => { await saveDev({ id: 'mg', nome: 'Game Boy', tipologia: 'Console', creato: Date.now(), m3d: { id: 'a', nome: 'gb.spz', size: 9, tipo: 'spz', data: 'data:application/octet-stream;base64,' + btoa('modello GB'), rot: [0, 0, 0] } }); await m3Migrate(); });
    const r = await U.evaluate(async () => { const d = devices.find(x => x.id === 'mg'), rec = (await DB.all()).find(x => x.id === 'mg'); return [/^local:/.test(d.m3d.data), /^local:/.test(rec.m3d.data), new TextDecoder().decode(await m3dBytes(d.m3d)), JSON.stringify(d).length < 2000]; });
    eq(r, [true, true, 'modello GB', true], 'file nella cache, nella scheda (e nel database) solo il riferimento');
    await U.context().close();
  });

  await test('2.14: grandezza reale sul piedistallo — stima dal tipo, cursore in cm salvato nella scheda', async () => {
    const U = await phone('M10');
    eq(await U.evaluate(() => [m3Cm({ nome: 'iPod shuffle (2nd gen)', tipologia: 'Lettore musicale' }), m3Cm({ nome: 'iBook G4', tipologia: 'Portatile' }), m3Cm({ nome: 'X', tipologia: 'Portatile', m3cm: 38 }), m3Scale(4) < m3Scale(12) && m3Scale(12) < m3Scale(33), m3Scale(60), m3Scale(1) >= .2]), [4, 33, 38, true, true, true].map((x, i) => i === 4 ? 1 : x), 'stima automatica e scala (lo shuffle più piccolo del portatile, massimo 1)');
    await U.evaluate(async () => { await saveDev({ id: 'ms', nome: 'iPod shuffle', tipologia: 'Lettore musicale', creato: Date.now(), m3d: { id: 'a', nome: 's.spz', size: 9, tipo: 'spz', data: 'data:application/octet-stream;base64,' + btoa('x'), rot: [0, 0, 0] } }); openModel3D(devices.find(d => d.id === 'ms')); });
    await U.waitForSelector('[data-m3cm]'); ok(await U.evaluate(() => document.querySelector('.m3size').hidden), 'cursore nascosto finché non tocchi 📏');
    await U.click('[data-m3cm]'); eq(await U.evaluate(() => document.querySelector('.m3size b').textContent), '4 cm · auto', 'mostra la stima automatica');
    await U.evaluate(() => { const r = document.querySelector('.m3size input'); r.value = 1000; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); }); await U.waitForTimeout(200);
    eq(await U.evaluate(() => [devices.find(d => d.id === 'ms').m3cm, document.querySelector('.m3size b').textContent]), [60, '60 cm'], 'il cursore salva la grandezza nella scheda');
    await U.click('[data-m3auto]'); await U.waitForTimeout(200);
    eq(await U.evaluate(() => [devices.find(d => d.id === 'ms').m3cm, document.querySelector('.m3size b').textContent]), [null, '4 cm · auto'], 'Auto torna alla stima');
    await U.evaluate(() => history.back()); await U.waitForTimeout(120);
    ok(await U.evaluate(() => !!document.querySelector('.page.m3root.m3bye')), 'chiudendo la vista 3D parte la transizione di uscita');
    await U.waitForTimeout(600); ok(await U.evaluate(() => !document.querySelector('.page.m3root')), 'dopo la transizione la vista è chiusa');
    await U.context().close();
  });

  await test('2.14.2: chiudendo la scheda trascinandola in basso il contenuto non scorre (niente doppio movimento)', async () => {
    const U = await phone('M11', { hasTouch: true, isMobile: true });
    await U.evaluate(async () => { await saveDev({ id: 'pc', nome: 'Scheda lunga', tipologia: 'Portatile', note: 'x\n'.repeat(300), creato: Date.now() }); render(); openDetail('pc'); document.addEventListener('touchmove', e => { (window._pm = window._pm || []).push(e.defaultPrevented) }); });
    await U.waitForSelector('.page.det'); await U.waitForTimeout(500);
    const c = await U.context().newCDPSession(U), T = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await T('touchStart', 200, 150); for (let i = 1; i <= 10; i++) { await T('touchMove', 200, 150 + i * 18); await U.waitForTimeout(16); }
    ok(await U.evaluate(() => window._pm.length && window._pm.every(Boolean)), 'dalla cima ogni movimento verso il basso è della scheda: lo scorrimento nativo non parte');
    eq(await U.evaluate(() => { const b = document.querySelector('.page.det .body'); return [document.querySelector('.page.det').classList.contains('pd-drag'), getComputedStyle(b).overflowY, b.scrollTop]; }), [true, 'hidden', 0], 'durante il trascinamento il contenuto è bloccato');
    await T('touchEnd'); await U.waitForTimeout(60);
    eq(await U.evaluate(() => { const p = document.querySelector('.page.det'); return p ? [getComputedStyle(p.querySelector('.body')).overflowY, p.querySelector('.body').scrollTop] : ['chiusa', 0]; }), ['hidden', 0], 'alzando il dito la scheda si chiude con il contenuto fermo');
    await U.waitForTimeout(600); ok(await U.evaluate(() => !document.querySelector('.page.det')), 'scheda chiusa');
    await U.context().close();
  });

  await test('2.15: schermo largo (Fold) — i tocchi a sinistra sostituiscono le pagine a destra invece di impilarle', async () => {
    const U = await phone('W15', { viewport: { width: 900, height: 900 } });
    await U.evaluate(async () => { for (let i = 0; i < 4; i++) await saveDev({ id: 'w' + i, nome: 'Oggetto largo ' + i, tipologia: 'Portatile', creato: Date.now() }); render(); document.querySelectorAll('.modal').forEach(m => m.remove()); });
    for (let i = 0; i < 6; i++) { await U.click('#bMenu'); await U.waitForTimeout(150); }
    eq(await U.evaluate(() => stack.length), 1, 'sei tocchi sul menu: un solo menu aperto');
    await U.click('#list [data-id="w1"]'); await U.waitForTimeout(350);
    eq(await U.evaluate(() => [stack.length, stack[0].classList.contains('det'), history.state.p]), [1, true, 1], 'dal menu all\'oggetto: la scheda prende il posto del menu');
    await U.evaluate(() => stack[0].querySelector('[data-edit]').click()); await U.waitForTimeout(350);
    eq(await U.evaluate(() => stack.length), 2, 'Modifica dentro la scheda si apre sopra (a destra)');
    await U.click('#list [data-id="w2"]'); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [stack.length, document.querySelectorAll('.page:not(.pg-swapout)').length, /Oggetto largo 2/.test(stack[0].textContent)]), [1, 1, true], 'un altro oggetto dall\'elenco chiude modifica e scheda vecchie: niente pagine fuse');
    await U.evaluate(() => history.back()); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [stack.length, history.state.p]), [0, 0], 'Indietro torna all\'elenco in un passo');
    await U.context().close();
  });

  await test('2.15: dall\'anteprima (pressione lunga) alla scheda — la foto vola, l\'anteprima sfuma, una sola voce di cronologia', async () => {
    const U = await phone('P15');
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await U.evaluate(async png => { await saveDev({ id: 'pk1', nome: 'Mouse in anteprima', marca: 'Apple', anno: 1998, tipologia: 'Periferica', foto: [png], creato: Date.now() }); render(); document.querySelectorAll('.modal').forEach(m => m.remove()); openPeek('pk1', document.querySelector('#list [data-id="pk1"]')); }, png);
    await U.waitForSelector('.peek.on'); await U.waitForTimeout(350);
    await U.evaluate(() => document.querySelector('[data-pk="open"]').click()); await U.waitForTimeout(60);
    eq(await U.evaluate(() => [!!document.querySelector('.peek.morph'), !!document.querySelector('.hfly'), document.querySelectorAll('.pkfly').length, stack.length]), [true, true, 2, 1], 'la foto e il nome volano verso la scheda mentre l\'anteprima sfuma');
    await U.waitForTimeout(900);
    eq(await U.evaluate(() => [!!document.querySelector('.peek'), !!document.querySelector('.hfly,.pkfly'), stack[0].classList.contains('fly-in'), history.state.p, !!history.state.pk]), [false, false, false, 1, false], 'a fine volo resta solo la scheda; l\'anteprima non lascia voci nella cronologia');
    await U.evaluate(() => history.back()); await U.waitForTimeout(450);
    eq(await U.evaluate(() => [stack.length, history.state.p]), [0, 0], 'un Indietro torna all\'elenco');
    await U.context().close();
  });

  await test('2.16: aptica granulare — scatti, crescendo con tonfo, spegnibile; su iPhone l\'interruttore nascosto', async () => {
    const U = await phone('H16');
    const r = await U.evaluate(() => { const log = []; navigator.vibrate = p => { log.push(p); return true }; HAP.ios = false; LS.set('rd_buzz', true);
      hap.tick(.5); hap.ramp(380); const ramp = log[log.length - 1]; hap.cancel(); LS.set('rd_buzz', false); const n = log.length; hap.thud(); buzz('ok'); const off = log.length === n; LS.set('rd_buzz', true);
      HAP.ios = true; HAP.last = 0; let clicks = 0; const oc = HTMLLabelElement.prototype.click; HTMLLabelElement.prototype.click = function () { clicks++; return oc.call(this) }; let bubbled = 0; const cl = () => bubbled++; document.addEventListener('click', cl); hap.tick(.5); document.removeEventListener('click', cl); HTMLLabelElement.prototype.click = oc; HAP.ios = false;
      return { first: log[0], ramp, sum: ramp.reduce((a, b) => a + b, 0), last: ramp[ramp.length - 1], off, clicks, bubbled, left: document.querySelectorAll('head label').length }; });
    ok(typeof r.first === 'number' && r.first > 0 && r.first < 15, 'scatto breve');
    ok(Array.isArray(r.ramp) && r.ramp.length > 8 && r.sum >= 380 && r.sum < 460 && r.last >= 30, 'crescendo lungo quanto il volo, chiuso da un tonfo');
    ok(r.off, 'con le vibrazioni spente non vibra niente');
    eq([r.clicks, r.bubbled, r.left], [1, 0, 0], 'su iPhone: uno scatto con l\'interruttore nascosto, senza clic che arrivano all\'app e senza lasciare elementi');
    await U.context().close();
  });

  await test('2.16: RDDC Wrapped — dati dell\'anno, storie animate, carta finale da condividere', async () => {
    const U = await phone('R16');
    await U.evaluate(async () => { const mk = (id, o) => saveDev({ id, tipologia: 'Portatile', creato: Date.now(), ...o });
      await mk('a1', { nome: 'iBook G3', marca: 'Apple', anno: '1999', acq_anno: '2025', acq_prezzo: '40', valore: '120', manutenzioni: [{ data: '2025-03-01', tipo: 'on' }, { data: '2025-03-01', tipo: 'charge' }] });
      await mk('a2', { nome: 'PowerBook G4', marca: 'Apple', anno: '2003', acq_anno: '2025', acq_prezzo: '70', valore: '500' });
      await mk('a3', { nome: 'Game Boy', marca: 'Nintendo', anno: '1989', tipologia: 'Console', acq_anno: '2025', acq_prezzo: '30', valore: '25', interventi: [{ data: '2025-05-02', tipo: 'Pulizia' }] });
      await mk('a4', { nome: 'Cavo', tipologia: 'Cavo', acq_anno: '2025' }); await mk('a5', { nome: 'Vecchio', marca: 'Apple', anno: '1984', acq_anno: '2024' }); await mk('w1', { nome: 'Desiderio', wish: true, acq_anno: '2025' }); render(); });
    const D = await U.evaluate(() => { const D = wrapData(2025); return [wrapYears().join(), D.yr.length, D.acc, D.spent, D.worth, D.deal.nome, D.oldest.nome, D.brand.join(), D.on, D.ch, D.days, D.inter, wrapSlides(D).map(s => s.k).join()]; });
    eq(D, ['2025,2024', 4, 1, 140, 645, 'PowerBook G4', 'Game Boy', 'Apple,2', 1, 1, 1, 1, 'intro,mosaic,money,deal,old,dec,brand,man,lab,end'], 'numeri dell\'anno: pezzi, spesa, valore, colpo, il più anziano, marca, giro, laboratorio');
    await U.evaluate(() => openWrapped(2025, { style: 'classico' })); await U.waitForSelector('.wr-s.s-intro'); await U.waitForTimeout(2600);
    eq(await U.evaluate(() => document.querySelector('.s-intro .wn').textContent), '4', 'il numero conta fino al totale');
    await U.evaluate(() => { const r = document.querySelector('.wr-st'), o = { clientX: innerWidth * .8, clientY: 400, bubbles: true, pointerId: 1 }; r.dispatchEvent(new PointerEvent('pointerdown', o)); r.dispatchEvent(new PointerEvent('pointerup', o)); }); await U.waitForTimeout(700);
    eq(await U.evaluate(() => [!!document.querySelector('.wr-s.s-mosaic:not(.out)'), document.querySelectorAll('.wr-pb .done').length]), [true, 1], 'tocco a destra: storia successiva, barra completata');
    await U.evaluate(() => { const r = document.querySelector('.wr-st'), o = { clientX: 20, clientY: 400, bubbles: true, pointerId: 1 }; r.dispatchEvent(new PointerEvent('pointerdown', o)); r.dispatchEvent(new PointerEvent('pointerup', o)); }); await U.waitForTimeout(700);
    ok(await U.evaluate(() => !!document.querySelector('.wr-s.s-intro:not(.out)')), 'tocco a sinistra: storia precedente');
    const blob = await U.evaluate(async () => { const b = await wrShareImage(wrapData(2025)); return [b.type, b.size > 20000]; });
    eq(blob, ['image/png', true], 'carta finale 1080×1920 da condividere');
    await U.context().close();
  });

  await test('2.16: Macchina del tempo — anni in profondità, righello, epoche', async () => {
    const U = await phone('T16');
    await U.evaluate(async () => { const mk = (id, anno, o = {}) => saveDev({ id, nome: 'Pezzo ' + anno + id, marca: 'Apple', anno, tipologia: 'Portatile', creato: Date.now(), ...o });
      await mk('t1', '1984'); await mk('t2', '1999'); await mk('t3', '1999'); await mk('t4', '2010'); await mk('t5', '2010'); await mk('t6', '2010'); await mk('t7', '2003', { wish: true }); render(); document.querySelectorAll('.modal').forEach(m => m.remove()); openTimeMachine(); });
    await U.waitForSelector('.tm-l', { state: 'attached' }); await U.waitForTimeout(3600);
    eq(await U.evaluate(() => [document.querySelectorAll('.tm-l').length, document.querySelector('.tm-yr span:not(.out)').textContent, document.querySelector('.tm-era').textContent, document.querySelector('.tm-cap').textContent]), [3, '2010', 'Epoca: Alluminio', '3 pezzi · Apple'], 'entrata: volo fino all\'anno con più pezzi; la wishlist resta fuori');
    const r = await U.evaluate(() => { const b = document.querySelector('.tm-ru').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + 30 }; });
    await U.mouse.move(r.x, r.y); await U.mouse.down(); for (let i = 1; i <= 12; i++) { await U.mouse.move(r.x + i * 53, r.y); await U.waitForTimeout(16); } await U.waitForTimeout(180); await U.mouse.up(); await U.waitForTimeout(1500);
    eq(await U.evaluate(() => [document.querySelector('.tm-yr span:not(.out)').textContent, document.querySelector('.tm-era').textContent]), ['1999', 'Epoca: Acqua e caramelle'], 'trascinando il righello si torna indietro di anni e cambia epoca');
    await U.evaluate(() => document.querySelector('.tm-l.here .tm-c').click()); await U.waitForTimeout(400);
    ok(await U.evaluate(() => stack[stack.length - 1].classList.contains('det')), 'tocco su un pezzo dell\'anno: si apre la scheda');
    await U.context().close();
  });

  await test('2.17: Menu più corto e Impostazioni a sezioni; scontorno tra i dati da completare; testo non selezionabile con la pressione lunga', async () => {
    const U = await phone('S17');
    await U.evaluate(() => openMenu()); await U.waitForTimeout(300);
    eq(await U.evaluate(() => [!!document.querySelector('[data-m="set"]'), !!document.querySelector('.page [data-m="theme"]'), !!document.querySelector('.page [data-m="db"]'), !!document.querySelector('.page [data-m="tm"]')]), [true, false, false, false], 'nel Menu solo gli strumenti e la voce Impostazioni');
    await U.click('[data-m="set"]'); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [...stack[stack.length - 1].querySelectorAll('.sec-t')].map(x => x.textContent)), ['Aspetto', 'Dati importati', 'Promemoria', 'Collegamenti', 'Backup', 'Zona pericolosa'], 'impostazioni divise per sezioni');
    await U.evaluate(() => stack[stack.length - 1].querySelector('[data-m="theme"][data-v="dark"]').click()); await U.waitForTimeout(500);
    eq(await U.evaluate(() => LS.get('rd_theme')), 'dark', 'le impostazioni funzionano dalla nuova pagina');
    await U.evaluate(async () => { LS.set('rd_theme', 'auto'); applyTheme(); await saveDev({ id: 'sc1', nome: 'Mac senza scontorno', tipologia: 'Portatile', foto: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='], creato: Date.now() }); await saveDev({ id: 'sc2', nome: 'Cavo', tipologia: 'Cavo', creato: Date.now() }); render(); });
    eq(await U.evaluate(() => [missing(devices.find(d => d.id === 'sc1')).includes('scontorno'), missing(devices.find(d => d.id === 'sc2')).includes('scontorno')]), [true, false], 'scontorno mancante per gli oggetti, non per accessori e ricambi');
    await U.evaluate(() => goBase(() => openDetail('sc1'))); await U.waitForTimeout(500);
    await U.evaluate(() => document.querySelector('.page.det [data-fix="scontorno"]').click()); await U.waitForTimeout(400);
    ok(await U.evaluate(() => /scontorno/i.test(stack[stack.length - 1].textContent) && !!stack[stack.length - 1].querySelector('#cuse')), 'toccando «Scontorno per il museo» si apre lo strumento di scontorno');
    eq(await U.evaluate(() => { const c = document.querySelector('#list [data-id]'); return c ? getComputedStyle(c).webkitUserSelect || getComputedStyle(c).userSelect : 'none'; }), 'none', 'le schede dell\'elenco non selezionano il testo');
    await U.context().close();
  });

  await test('2.17: museo con due viste — scaffali e linea del tempo, ricorda l\'ultima', async () => {
    const U = await phone('U17');
    await U.evaluate(async () => { for (const [i, a] of [[1, '1999'], [2, '2005'], [3, '2010']]) await saveDev({ id: 'mu' + i, nome: 'Pezzo ' + a, marca: 'Apple', anno: a, tipologia: 'Portatile', foto: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='], creato: Date.now() }); render(); LS.set('rd_muview', ''); document.querySelectorAll('.modal').forEach(m => m.remove()); openMuseum(); });
    await U.waitForSelector('.mu-root [data-muview="tm"]'); await U.click('.mu-root [data-muview="tm"]'); await U.waitForTimeout(800);
    eq(await U.evaluate(() => [stack.length, stack[0].classList.contains('tmach'), LS.get('rd_muview')]), [1, true, 'tm'], 'il tasto ⏳ porta alla linea del tempo al posto degli scaffali');
    await U.click('.tmach [data-muview="shelf"]'); await U.waitForTimeout(800);
    eq(await U.evaluate(() => [stack.length, stack[0].classList.contains('mu-root')]), [1, true], 'il tasto 🏛️ riporta agli scaffali');
    await U.evaluate(() => { LS.set('rd_muview', 'tm'); goBase(() => openMuseum()); }); await U.waitForTimeout(900);
    ok(await U.evaluate(() => stack[0] && stack[0].classList.contains('tmach')), 'il museo si riapre nell\'ultima vista usata');
    await U.context().close();
  });

  await test('2.17: Mercatino — pulsante sopra il +, riconoscimento, verdetto, prezzo, wishlist', async () => {
    const U = await phone('K17');
    await U.evaluate(async () => { await saveDev({ id: 'ib', nome: 'iBook G3 Clamshell', marca: 'Apple', modello: 'M2453', anno: '1999', tipologia: 'Portatile', luogo: 'Damiano', creato: Date.now() }); render(); document.querySelectorAll('.modal').forEach(m => m.remove());
      LS.set('rd_gem', { key: 'finta' }); window.mkIdentify = async () => ({ o: { marca: 'Apple', nome: 'iBook G3 Clamshell', modello: 'M2453', anno: 1999, tipologia: 'Portatile', certezza: 'alta', prezzo_cartellino: 40 }, model: 'finto' });
      window.valueEstimate = async () => ({ min: 50, max: 120, tipico: 80, base: 'vendite recenti' });
      window.pickPhoto = async () => { const c = document.createElement('canvas'); c.width = 320; c.height = 240; const g = c.getContext('2d'); g.fillStyle = '#eee'; g.fillRect(0, 0, 320, 240); g.fillStyle = '#28f'; g.fillRect(80, 60, 160, 120); return await new Promise(r => c.toBlob(r, 'image/png')); }; });
    const lb = await U.evaluate(() => { const l = document.querySelector('#fabLens').getBoundingClientRect(), f = document.querySelector('#fab').getBoundingClientRect(); return [l.bottom <= f.top, Math.abs((l.left + l.width / 2) - (f.left + f.width / 2)) < 3]; });
    eq(lb, [true, true], 'il pulsante del mercatino sta impilato sopra il +');
    await U.click('#fabLens'); await U.waitForSelector('.page.market');
    await U.evaluate(() => document.querySelector('[data-mk="gal"]').click()); await U.waitForSelector('.mk-v', { timeout: 8000 }); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [document.querySelector('.mk-v').classList.contains('mk-has'), /Damiano/.test(document.querySelector('.mk-v').textContent), document.querySelector('.mk-val b').textContent, document.querySelector('.mk-deal').textContent]), [true, true, '€ 50–120', '🟢 Affare'], 'ce l\'hai già (con il luogo), forbice di prezzo, cartellino giudicato');
    await U.evaluate(() => { window.mkIdentify = async () => ({ o: { marca: 'Apple', nome: 'Power Mac G4 Cube', modello: 'M7886', anno: 2000, tipologia: 'Computer desktop', certezza: 'media' }, model: 'finto' }); document.querySelector('[data-mk="again"]').click(); });
    await U.waitForTimeout(300); await U.evaluate(() => document.querySelector('[data-mk="gal"]').click()); await U.waitForFunction(() => document.querySelector('.mk-v.mk-miss'), null, { timeout: 8000 });
    const inp = '.mk-ask input'; await U.fill(inp, '150'); await U.waitForTimeout(200);
    eq(await U.evaluate(() => document.querySelector('.mk-deal').textContent), '🔴 Caro', 'prezzo chiesto alto: caro');
    await U.click('[data-mk="wish"]'); await U.waitForTimeout(300);
    eq(await U.evaluate(() => { const w = devices.find(d => d.wish && /Cube/.test(d.nome)); return w && [w.w_budget, w.foto.length, /mercatino/.test(w.w_note)]; }), ['150', 1, true], 'in wishlist con la foto scattata e il prezzo chiesto come budget');
    await U.context().close();
  });

  await test('2.17: carta da collezione — epoca, rarità, retro con l\'etichetta, si gira', async () => {
    const U = await phone('C17');
    await U.evaluate(async () => { await saveDev({ id: 'cd1', nome: 'iBook G3', marca: 'Apple', modello: 'M2453', emc: '1859', seriale: 'UV9441234', anno: '1999', tipologia: 'Portatile', stato: 'Funzionante', valore: '200', tags: ['Raro'], cpu: 'PowerPC G3 300 MHz', ram: '64 MB', creato: Date.now() }); render(); document.querySelectorAll('.modal').forEach(m => m.remove()); openCard(devices.find(d => d.id === 'cd1')); });
    await U.waitForSelector('.cd'); await U.waitForTimeout(1900);
    eq(await U.evaluate(() => { const c = document.querySelector('.cd'); return [c.dataset.era, c.dataset.rar, document.querySelector('.cd-rar').textContent.trim(), document.querySelectorAll('.cd-stats div').length, !document.querySelector('.cd-scene').classList.contains('printing')]; }), ['2', '4', '★★★★★ Leggendaria', 3, true], 'epoca «acqua e caramelle», rarità calcolata, statistiche, stampa finita');
    eq(await U.evaluate(() => [...document.querySelectorAll('.cd-kv span')].map(x => x.textContent)), ['Model No.', 'EMC', 'Serial No.'], 'retro: l\'etichetta con i dati veri della scheda');
    const b = await U.evaluate(() => { const r = document.querySelector('.cd-scene').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await U.mouse.click(b.x, b.y); await U.waitForTimeout(300);
    ok(await U.evaluate(() => document.querySelector('.cd').classList.contains('flip')), 'tocco: la carta si gira');
    await U.evaluate(() => goBase(() => openDetail('cd1'))); await U.waitForTimeout(400);
    ok(await U.evaluate(() => !!document.querySelector('.page.det .acts-h [data-card]')), 'dalla scheda: ⋯ → Carta da collezione');
    await U.context().close();
  });

  await test('2.18: album delle carte, foto da studio, ricordi, albero di famiglia, indovina l\'anno', async () => {
    const U = await phone('A18');
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await U.evaluate(async png => { const y = new Date().getFullYear(), oggi = today(), lastY = (y - 1) + oggi.slice(4);
      AWIDX = [['iBook', 'M2453', 'PowerBook2,1', 'Mac'], ['iBook Firewire', 'M6411', 'PowerBook2,2', 'Mac'], ['iBook (Dual USB)', 'M6497', 'PowerBook4,1', 'Mac'], ['iBook (12-inch, Mid 2005)', 'A1133', 'PowerBook6,7', 'Mac'], ['MacBook (13-inch, Mid 2006)', 'A1181', 'MacBook1,1', 'Mac'], ['MacBook (13-inch, Late 2008)', 'A1278', 'MacBook5,1', 'Mac']];
      const mk = (id, o) => saveDev({ id, tipologia: 'Portatile', marca: 'Apple', foto: [png], creato: Date.now(), ...o });
      await mk('g1', { nome: 'iBook G3/300 (Original/Clamshell)', modello: 'M2453', identifier: 'PowerBook2,1', anno: '1999', scontorno: png, interventi: [{ data: lastY, tipo: 'Pulizia' }] });
      await mk('g2', { nome: 'iBook G4/1.42 14-Inch (Mid-2005)', modello: 'A1134', identifier: 'PowerBook6,7', anno: '2005', valore: '90' });
      await mk('g3', { nome: 'Nokia 3310', marca: 'Nokia', tipologia: 'Smartphone', anno: '2000', valore: '20' }); render(); document.querySelectorAll('.modal').forEach(m => m.remove()); }, png);
    const sets = await U.evaluate(async () => (await albumSets()).map(s => [s.n, s.own, s.slots.length]));
    eq(sets, [['iBook', 2, 3], ['Altri pezzi', 1, 1]], 'album: serie per scocca con le buste vuote, poi gli altri pezzi');
    await U.evaluate(() => openAlbum()); await U.waitForSelector('.alb-slot'); await U.waitForTimeout(300);
    eq(await U.evaluate(() => [document.querySelectorAll('.alb-p.on .alb-slot .cd').length, document.querySelectorAll('.alb-p.on .alb-slot.empty').length, document.querySelector('.alb-ph span').textContent]), [2, 1, '2/3'], 'prima pagina: due carte, una busta vuota, completamento');
    await U.click('[data-al="1"]'); await U.waitForTimeout(80); ok(await U.evaluate(() => !!document.querySelector('.alb-p.turn')), 'la pagina si gira'); await U.waitForTimeout(700);
    eq(await U.evaluate(() => [document.querySelectorAll('.alb-p').length, document.querySelector('.alb-ph b').textContent, document.querySelector('.alb-pg').textContent]), [1, 'Altri pezzi', '2 / 2'], 'seconda pagina');
    const st = await U.evaluate(async () => { const c = await studioCanvas(devices.find(d => d.id === 'g1'), { fmt: 'tel', bg: 'scuro' }), q = await studioCanvas(devices.find(d => d.id === 'g2'), { fmt: 'sq' }); return [c.width, c.height, q.width, q.height]; });
    eq(st, [1290, 2796, 2048, 2048], 'foto da studio: sfondo per il telefono e quadrata');
    eq(await U.evaluate(() => { const m = memToday(); return m && [m.d.id, m.t, /pulizia/i.test(m.s)]; }), ['g1', 'Un anno fa oggi', true], 'ricordo: un anno fa oggi, con l\'intervento');
    await U.evaluate(() => goBase(() => { render(); scrollTo(0, 0); })); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [!!document.querySelector('#memB'), !!document.querySelector('#wallB')]), [true, false], 'in Oggi il ricordo (lo sfondo del giorno non c\'è più)');
    const tr = await U.evaluate(async () => { const T = await linesData('gen'), t = T.find(x => x.n === 'Portatili per tutti'); return [T[0].n, t.have, t.nodes.slice(0, 3).map(n => [n.label, n.own.map(d => d.id).join()])]; });
    eq(tr, ['Portatili per tutti', 2, [['iBook G3 Clamshell (1999–2000)', 'g1'], ['iBook G3 bianco «Dual USB» (2001–2003)', ''], ['iBook G4 (2003–2005)', 'g2']]], 'albero: la linea con i tuoi pezzi in cima, stazioni accese e vuote');
    await U.evaluate(() => goBase(() => openGuess('anno'))); await U.waitForSelector('.gu-tr span', { state: 'attached' }); await U.waitForTimeout(700);
    const g = await U.evaluate(() => { document.querySelector('[data-g="ok"]').click(); return [document.querySelector('.gu-r').textContent, document.querySelector('.gu').classList.contains('rev'), +document.querySelector('.gu-s').textContent >= 0, document.querySelector('[data-g]').dataset.g]; });
    eq(g, ['1 / 3', true, true, 'next'], 'indovina: tre pezzi, rivelazione e punti');
    await U.evaluate(() => { document.querySelector('[data-g="next"]').click(); document.querySelector('[data-g="ok"]').click(); document.querySelector('[data-g="next"]').click(); document.querySelector('[data-g="ok"]').click(); document.querySelector('[data-g="next"]').click(); }); await U.waitForTimeout(300);
    ok(await U.evaluate(() => !!document.querySelector('.gu-end h1') && LS.get('rd_guess_anno', -1) >= 0), 'punteggio finale e record salvato');
    await U.context().close();
  });

  await test('2.19: linee tracciate con Gemini (sincronizzate), compleanni nel giorno esatto, mercatino che non resta appeso', async () => {
    const U = await phone('L19');
    await U.evaluate(async () => { const t = today(), d0 = new Date(), iso = (d0.getFullYear() - 20) + t.slice(4);
      await saveDev({ id: 'n1', nome: 'Nokia 3210', marca: 'Nokia', tipologia: 'Smartphone', anno: '1999', intro: iso, creato: Date.now() });
      await saveDev({ id: 'n2', nome: 'Toshiba Portégé M200', marca: 'Toshiba', tipologia: 'Portatile', anno: '2003', intro: 'febbraio 2003', creato: Date.now() }); render(); document.querySelectorAll('.modal').forEach(m => m.remove()); });
    eq(await U.evaluate(() => { const m = memToday(); return m && [m.d.id, m.t]; }), ['n1', 'Oggi compie 20 anni'], 'compleanno dalla data di presentazione, solo nel giorno esatto');
    eq(await U.evaluate(() => [introDate({ intro: 'September 5, 2007' }).iso, introDate({ intro: '5 settembre 2007' }).iso, introDate({ intro: '2009-10-20' }).iso, introDate({ intro: 'febbraio 2003' })]), ['2007-09-05', '2007-09-05', '2009-10-20', null], 'date di presentazione riconosciute; senza giorno niente compleanno');
    await U.evaluate(() => { LS.set('rd_gem', { key: 'finta' }); window.lineTrace = async q => ({ nome: 'Convertibili anni 2000', nodes: [{ n: 'Toshiba Portégé 3500', y: 2002, marca: 'Toshiba', a: [], ids: [] }, { n: 'Toshiba Portégé M200', y: 2003, marca: 'Toshiba', a: ['Portege M200'], ids: ['n2'] }, { n: 'Fujitsu LifeBook P1610', y: 2006, marca: 'Fujitsu', a: ['P1610'], ids: [] }] }); openGaps(); });
    await U.waitForSelector('[data-nl]'); await U.click('[data-nl]'); await U.waitForSelector('#nlq'); await U.fill('#nlq', 'portatili convertibili anni 2000'); await U.click('#nlgo'); await U.waitForTimeout(700);
    eq(await U.evaluate(() => { const l = linesLive()[0]; return l && [l.nome, l.q, l.nodes.length]; }), ['Convertibili anni 2000', 'portatili convertibili anni 2000', 3], 'linea salvata con la descrizione');
    await U.waitForSelector('.tr [data-lmenu]', { state: 'attached' });
    eq(await U.evaluate(() => { const s = document.querySelector('.tr'); return [s.querySelector('.tr-h b').textContent, s.querySelector('.tr-h small').textContent, s.querySelectorAll('.tr-n.own').length]; }), ['Convertibili anni 2000', '1 di 3', 1], 'la linea compare per prima tra «Le tue linee», con il pezzo che hai acceso');
    await U.evaluate(() => [...document.querySelectorAll('.tr [data-trw]')].find(b => /Fujitsu/.test(b.textContent)).click()); await U.waitForTimeout(300);
    eq(await U.evaluate(() => { const w = devices.find(d => d.wish && /Fujitsu/.test(d.nome)); return w && [w.linea, w.tipologia]; }), ['Convertibili anni 2000', 'Portatile'], 'una stazione vuota va in wishlist con la sua linea');
    await U.evaluate(async () => { LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }); await ghSync(true); });
    const rem = JSON.parse(ghFiles().get('collezione.json').toString());
    eq((rem.linee || []).map(l => l.nome), ['Convertibili anni 2000'], 'le linee viaggiano su GitHub con la collezione');
    eq(await U.evaluate(() => { LS.set('rd_linee', []); return linesMerge([{ id: 'x', nome: 'Da un altro telefono', t: 5, nodes: [] }]) && linesLive().map(l => l.nome); }), ['Da un altro telefono'], 'e arrivano da un altro telefono');
    await U.evaluate(() => { window.mkIdentify = async () => { throw new AppErr('lento', 'nessuna risposta in 40 secondi'); }; window.pickPhoto = async () => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; c.getContext('2d').fillRect(10, 10, 20, 20); return await new Promise(r => c.toBlob(r, 'image/png')); }; goBase(() => openMarket()); });
    await U.waitForSelector('[data-mk="gal"]'); await U.evaluate(() => document.querySelector('[data-mk="gal"]').click()); await U.waitForSelector('.mk-err .errc, .mk-err', { timeout: 6000 }); await U.waitForTimeout(300);
    ok(await U.evaluate(() => !document.querySelector('.mk').classList.contains('done') && /Riprova/.test(document.querySelector('.mk-res').textContent) && LS.get('rd_errlog', []).some(x => /Mercatino/.test(x.where))), 'se Gemini non risponde: messaggio con «Riprova» e voce nel registro errori');
    await U.context().close();
  });

  await test('2.20: etichette 3D — porte della scheda come scelte rapide, finestra per scrivere, tasto ⓘ', async () => {
    const U = await phone('E20');
    eq(await U.evaluate(() => tagChips({ porte: 'Video 1 (DVI) · USB 3 (2.0) · FireWire 1 (400), 1 (800) · Ethernet 1 (RJ-45) · Cuffie 1 · Microfono 1 (Internal)' }).slice(0, 7)), ['DVI', 'USB 2.0', 'FireWire 400', 'FireWire 800', 'Ethernet RJ-45', 'Cuffie', 'Microfono'], 'porte EveryMac → scelte rapide');
    eq(await U.evaluate(() => tagChips({ porte: '2 x USB 2.0, VGA, lettore di schede SD' }, ['VGA']).slice(0, 2)), ['USB 2.0', 'Lettore di schede SD'], 'elenchi con le virgole; quelle già usate spariscono');
    const t = await U.evaluate(async () => { const p = askTag(['USB 2.0', 'Audio']); await new Promise(r => setTimeout(r, 200)); document.querySelector('.tgc [data-tg="Audio"]').click(); const a = await p; const p2 = askTag([], 'Vecchio'); await new Promise(r => setTimeout(r, 200)); document.querySelector('#tgv').value = 'Lettore CD'; document.querySelector('.tgm [data-ok]').click(); return [a, await p2]; });
    eq(t, ['Audio', 'Lettore CD'], 'si sceglie una porta o si scrive il testo');
    await U.evaluate(async () => { await saveDev({ id: 'e3', nome: 'PowerBook', tipologia: 'Portatile', creato: Date.now(), m3d: { id: 'a', nome: 'p.spz', size: 9, tipo: 'spz', data: 'data:application/octet-stream;base64,' + btoa('x'), notes: [{ id: 'n1', p: [0, 0, 0], t: 'USB' }] } }); document.querySelectorAll('.modal').forEach(m => m.remove()); openModel3D(devices.find(d => d.id === 'e3')); });
    await U.waitForSelector('[data-m3info]');
    ok(await U.evaluate(() => !!document.querySelector('.m3tags') && !!document.querySelector('.m3ed')), 'nella vista 3D ci sono il tasto ⓘ e lo strato delle etichette');
    await U.context().close();
  });

  await test('2.21: mercatino — Gemini vede la collezione, nomi generici riconosciuti, «controlla bene: è questo?»', async () => {
    const U = await phone('M21');
    await U.evaluate(async () => { const mk = (id, o) => saveDev({ id, creato: Date.now(), ...o });
      await mk('h1', { nome: 'Hp Compaq 2710p', marca: 'HP', linea: 'Compaq', anno: '2007', tipologia: 'Portatile', luogo: 'Damiano' });
      await mk('i4', { nome: 'iBook G4/1.42 14-Inch (Mid-2005 - Op)', marca: 'Apple', anno: '2005', tipologia: 'Portatile' });
      await mk('i3', { nome: 'iBook G3 Clamshell', marca: 'Apple', anno: '1999', tipologia: 'Portatile' });
      await mk('ad', { nome: 'iBook G4 Power Adapter', marca: 'Apple', tipologia: 'Alimentatore' }); render(); document.querySelectorAll('.modal').forEach(m => m.remove()); });
    const r = await U.evaluate(() => { const f = o => { const M = mkMatch(o); return [mkName(o), M.has.map(d => d.id).join(), M.maybe.map(d => d.id)[0] || '']; };
      return [f({ marca: 'Apple', nome: 'iBook G4', colore: 'bianco' }), f({ marca: 'HP', nome: 'HP Compaq Tablet PC', tipologia: 'Portatile' }), f({ marca: 'Apple', nome: 'iBook G3', anno: 2001 }).slice(1, 2), f({ marca: 'HP', nome: 'Compaq', collezione_id: 'h1', match_certezza: 'alta' }).slice(1, 2)]; });
    eq(r, [['Apple iBook G4', 'i4', ''], ['HP Compaq Tablet PC', '', 'h1'], [''], ['h1']], 'nome corto ma preciso → ce l\'hai; nome generico → da controllare; G3 non è G4; l\'accessorio non conta; l\'id di Gemini vince');
    await U.evaluate(() => { LS.set('rd_gem', { key: 'finta' }); window.mkIdentify = async () => ({ o: { marca: 'HP', nome: 'HP Compaq Tablet PC', tipologia: 'Portatile', certezza: 'media' }, model: 'finto' }); window.valueEstimate = async () => ({ min: 30, max: 120, tipico: 60 });
      window.pickPhoto = async () => { const c = document.createElement('canvas'); c.width = 80; c.height = 60; c.getContext('2d').fillRect(10, 10, 30, 20); return await new Promise(r => c.toBlob(r, 'image/png')); }; openMarket(); });
    await U.waitForSelector('[data-mk="gal"]'); await U.evaluate(() => document.querySelector('[data-mk="gal"]').click()); await U.waitForSelector('.mk-v.mk-maybe', { timeout: 8000 });
    eq(await U.evaluate(() => [document.querySelector('.mk-h b').textContent, document.querySelector('.mk-cands [data-mk="pick"]').dataset.id]), ['HP Compaq Tablet PC', 'h1'], 'marca non ripetuta; «Forse ce l\'hai già» con il 2710p da confermare');
    await U.evaluate(() => document.querySelector('.mk-cands [data-mk="pick"]').click()); await U.waitForTimeout(200);
    eq(await U.evaluate(() => [document.querySelector('.mk-v').classList.contains('mk-has'), /Damiano/.test(document.querySelector('.mk-v').textContent), document.querySelector('[data-mk="open"]').dataset.id, !document.querySelector('[data-mk="wish"]')]), [true, true, 'h1', true], '«È questo» → ce l\'hai già, con la scheda da aprire');
    await U.context().close();
  });

  await test('2.22: mercatino — frasi per gli oggetti fuori tema; modelli .obj/.glb accettati', async () => {
    const U = await phone('O22');
    eq(await U.evaluate(() => [MK_OFF.length >= 30, mkOffLine({ cosa: 'una forchetta' }).length > 10, /\{cosa\}|\{Cosa\}/.test(mkOffLine({ cosa: 'un divano' }))]), [true, true, false], 'più di trenta frasi, con l\'oggetto inserito');
    await U.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); LS.set('rd_gem', { key: 'finta' }); window.mkIdentify = async () => ({ o: { in_tema: false, cosa: 'un aspirapolvere', nome: 'Aspirapolvere' }, model: 'finto' }); let n = 0; window.valueEstimate = async () => { window._ve = ++n; return { min: 1, max: 2, tipico: 1 }; };
      window.pickPhoto = async () => { const c = document.createElement('canvas'); c.width = 60; c.height = 40; c.getContext('2d').fillRect(5, 5, 20, 10); return await new Promise(r => c.toBlob(r, 'image/png')); }; openMarket(); });
    await U.waitForSelector('[data-mk="gal"]'); await U.evaluate(() => document.querySelector('[data-mk="gal"]').click()); await U.waitForSelector('.mk-off', { timeout: 8000 });
    eq(await U.evaluate(() => [document.querySelector('.mk-off b').textContent.length > 10, /aspirapolvere/i.test(document.querySelector('.mk-off small').textContent), !document.querySelector('.mk-v'), !window._ve]), [true, true, true, true], 'oggetto fuori tema: una frase al posto del verdetto, niente prezzi');
    const route = await U.evaluate(async () => { const d = { id: 'ox', nome: 'Prova', tipologia: 'Portatile', creato: Date.now() }; await saveDev(d); let got = null; window.m3dAddMesh = async (dd, slot, fs, mf) => { got = [fs.length, mf.name]; }; window.pickFile = async (acc, multi) => [new File(['v 0 0 0'], 'modello.obj'), new File(['newmtl a'], 'modello.mtl'), new File(['x'], 'tex.png')]; await m3dAdd(d); return [got, m3dType('a.glb'), m3IsMesh({ nome: 'x.glb' }), m3IsMesh({ nome: 'x.spz' })]; });
    eq(route, [[3, 'modello.obj'], 'glb', true, false], 'scegliendo .obj, .mtl e texture insieme parte la conversione del modello a triangoli');
    await U.context().close();
  });

  await test('2.23: sfida, collezione che cresce, caccia del weekend, dettatura', async () => {
    const U = await phone('S23');
    await U.evaluate(async () => { const mk = (id, o) => saveDev({ id, tipologia: 'Portatile', marca: 'Apple', creato: Date.now(), ...o });
      await mk('a', { nome: 'iBook G4', anno: '2005', cpu: 'PowerPC G4 1.42 GHz', ram: '512 MB', storage: '60 GB', display: '14.1"', valore: '80', peso: '2.7 kg', acq_anno: '2024', acq_mese: 'marzo', acq_prezzo: '30' });
      await mk('b', { nome: 'PowerBook G4 Titanium', anno: '2001', cpu: 'PowerPC G4 400 MHz', ram: '1 GB', storage: '10 GB', display: '15.2"', valore: '500', peso: '2.4 kg', acq_anno: '2025', acq_prezzo: '70' });
      render(); document.querySelectorAll('.modal').forEach(m => m.remove()); openDuel(devices.find(d => d.id === 'a'), devices.find(d => d.id === 'b')); });
    await U.waitForSelector('.du-c', { state: 'attached' }); await U.waitForTimeout(9500);
    eq(await U.evaluate(() => [document.querySelectorAll('.du-c').length, [...document.querySelectorAll('.du-sc em')].map(e => e.textContent).join('-'), document.querySelector('.du-s.win b').textContent, getComputedStyle(document.querySelector('.du-c')).backgroundColor]), [7, '2-5', 'PowerBook G4 Titanium', 'rgba(0, 0, 0, 0)'], 'sette categorie, punteggio, corona al vincitore');
    await U.evaluate(() => goBase(() => openGrowth())); await U.waitForSelector('.gr canvas'); await U.waitForTimeout(600);
    ok(await U.evaluate(() => { const c = document.querySelector('.gr canvas'); return c.width === 1080 && c.height === 1920 && !!document.querySelector('[data-gr="rec"]'); }), 'replay su canvas 9:16 con «Salva il video»');
    const ics = await U.evaluate(() => huntICS({ nome: 'Fiera, elettronica', inizio: '2026-11-29', fine: '2026-11-30', luogo: 'Lingotto', citta: 'Torino' }));
    ok(/DTSTART;VALUE=DATE:20261129/.test(ics) && /DTEND;VALUE=DATE:20261201/.test(ics) && /SUMMARY:Fiera\\, elettronica/.test(ics) && /TRIGGER:-P1D/.test(ics), 'evento nel calendario con promemoria il giorno prima');
    await U.evaluate(() => { LS.set('rd_gem', { key: 'f' }); window.huntSearch = async () => ({ ev: [{ nome: 'Fiera dell\'Elettronica', inizio: '2026-12-05', fine: '2026-12-06', citta: 'Torino', distanza_km: 4, perche: 'iBook G3 bianco' }], noSearch: false }); goBase(() => openHunt()); });
    await U.waitForSelector('#hl'); await U.fill('#hl', 'Torino'); await U.click('[data-hu="go"]'); await U.waitForSelector('.hu-c');
    eq(await U.evaluate(() => [document.querySelector('.hu-d b').textContent, /iBook G3/.test(document.querySelector('.hu-p').textContent), LS.get('rd_hunt_loc')]), ['5', true, 'Torino'], 'eventi con data, motivo legato alla wishlist; zona ricordata');
    await U.evaluate(() => { window.dictParse = async () => ({ it: [{ device_id: 'b', tipo: 'Batteria', desc: 'Batteria nuova', costo: 25, data: today() }], stt: [{ device_id: 'b', stato: 'Funzionante' }], dubbi: '' }); goBase(() => openDictate(devices.find(d => d.id === 'b'))); });
    await U.waitForSelector('#dct'); await U.fill('#dct', 'ho cambiato la batteria del powerbook, 25 euro, ora funziona'); await U.click('[data-dc="go"]'); await U.waitForSelector('.dc-r');
    await U.click('[data-dc="save"]'); await U.waitForTimeout(300);
    eq(await U.evaluate(() => { const d = devices.find(x => x.id === 'b'), i = (d.interventi || []).slice(-1)[0]; return [i && i.tipo, i && i.costo, i && i.dettato, d.stato]; }), ['Batteria', '25', true, 'Funzionante'], 'dettatura: intervento con costo e stato salvati dopo il controllo');
    await U.context().close();
  });

  await test('2.24: animazioni — mercatino dal cerchio, anteprima con trascina-e-rilascia, finestre e messaggi in uscita, sezioni animate', async () => {
    const U = await phone('N24', { hasTouch: true, isMobile: true });
    await U.evaluate(async () => { for (let i = 0; i < 3; i++) await saveDev({ id: 'k' + i, nome: 'Pezzo ' + i, tipologia: 'Portatile', creato: Date.now() }); render(); document.querySelectorAll('.modal').forEach(m => m.remove()); scrollTo(0, 0); });
    await U.waitForTimeout(300);
    await U.evaluate(() => document.querySelector('#fabLens').click()); await U.waitForTimeout(60);
    ok(await U.evaluate(() => document.querySelector('.page.market').getAnimations().some(a => a.effect && a.effect.getKeyframes().some(k => /circle/.test(k.clipPath || '')))), 'il mercatino si apre come un cerchio che cresce dal tasto');
    await U.waitForTimeout(700); await U.evaluate(() => history.back()); await U.waitForTimeout(80);
    ok(await U.evaluate(() => !!document.querySelector('.page.market') && document.querySelector('.page.market').getAnimations().length > 0), 'e si richiude nel cerchio'); await U.waitForTimeout(600);
    ok(await U.evaluate(() => !document.querySelector('.page.market')), 'poi si chiude davvero');
    const c = await U.context().newCDPSession(U), T = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const p = await U.evaluate(() => { const r = document.querySelector('#list [data-id="k1"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await T('touchStart', p.x, p.y); await U.waitForTimeout(800);
    const q = await U.evaluate(() => { const b = [...document.querySelectorAll('.peek [data-pk]')].find(b => /Modifica/.test(b.textContent)); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, i: getComputedStyle(b).getPropertyValue('--i') }; });
    ok(+q.i >= 1, 'le opzioni arrivano a cascata (ognuna col suo ritardo)');
    for (let i = 1; i <= 8; i++) { await T('touchMove', p.x + (q.x - p.x) * i / 8, p.y + (q.y - p.y) * i / 8); await U.waitForTimeout(25); }
    eq(await U.evaluate(() => (document.querySelector('.peek .hov') || {}).textContent || ''), 'Modifica✎', 'trascinando il dito l\'opzione si evidenzia');
    await T('touchEnd'); await U.waitForTimeout(700);
    ok(await U.evaluate(() => stack.length && /Modifica/.test(stack[stack.length - 1].textContent) && !document.querySelector('.peek.on')), 'rilasciando la si sceglie: una sola pressione');
    await U.evaluate(() => goBase(() => { const pr = ask('Prova?'); window._pr = pr; })); await U.waitForSelector('.modal [data-n]'); await U.evaluate(() => document.querySelector('.modal [data-n]').click()); await U.waitForTimeout(40);
    eq(await U.evaluate(() => [!!document.querySelector('.modal.out'), getComputedStyle(document.querySelector('.modal.out')).animationName]), [true, 'vt-fade-out'], 'le finestre escono con un\'animazione'); await U.waitForTimeout(300);
    ok(await U.evaluate(() => !document.querySelector('.modal')), 'e poi spariscono');
    await U.evaluate(() => toast('Ciao', 300)); await U.waitForTimeout(380); ok(await U.evaluate(() => document.querySelector('#toast').classList.contains('out')), 'il messaggio esce sfumando');
    await U.evaluate(() => { const d = document.createElement('details'); d.id = 'dx'; d.innerHTML = '<summary>Apri</summary><p style="height:200px">contenuto</p>'; document.body.append(d); });
    await U.evaluate(() => document.querySelector('#dx summary').click()); await U.waitForTimeout(40); ok(await U.evaluate(() => document.querySelector('#dx').open && document.querySelector('#dx').getAnimations().length > 0), 'le sezioni a scomparsa si aprono con un\'animazione');
    await U.waitForTimeout(400); await U.evaluate(() => document.querySelector('#dx summary').click()); await U.waitForTimeout(400); ok(await U.evaluate(() => !document.querySelector('#dx').open), 'e si richiudono');
    await U.context().close();
  });

  await test('2.25: modelli .obj compressi — lettura indicizzata, coordinate a 16 bit, .glb valido', async () => {
    const U = await phone('M25');
    const r = await U.evaluate(async () => {
      const obj = 'mtllib a.mtl\nv 0 0 0\nv 2 0 0\nv 2 2 0\nv 0 2 0\nv 0 0 2\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nusemtl rosso\nf 1/1 2/2 3/3 4/4\nusemtl blu\nf -5/4 -4/2 -1/3\n# commento\nf 1/1 2/2 9/9\n';
      const M = await objParse(obj), c = document.createElement('canvas'); c.width = 64; c.height = 32; c.getContext('2d').fillRect(0, 0, 30, 30);
      const base = { nv: M.pos.length / 3, tris: M.idx.length / 3, groups: M.groups.map(g => [g.start, g.count, g.m]), mtllib: M.mtllib, unit: [...Array(M.pos.length / 3).keys()].every(i => Math.abs(Math.hypot(M.nrm[i * 3], M.nrm[i * 3 + 1], M.nrm[i * 3 + 2]) - 1) < 1e-5),
        uv: [...Array(M.pos.length / 3).keys()].map(i => [M.pos[i * 3], M.pos[i * 3 + 1], M.pos[i * 3 + 2], M.uv[i * 2], M.uv[i * 2 + 1]].join(',')).sort() };
      M.mats = [{ name: 'rosso', color: [1, 0, 0], map: c, opacity: 1, alpha: false }, { name: 'blu', color: [0, 0, 1], map: null, opacity: 1, alpha: false }]; M.groups = M.groups.map((g, i) => ({ ...g, m: i }));
      const out = await meshPack(M, () => {}), by = out.bytes, dv = new DataView(by.buffer, by.byteOffset), jl = dv.getUint32(12, true), js = JSON.parse(new TextDecoder().decode(by.subarray(20, 20 + jl))), bin = by.slice(28 + jl);
      const pr = js.meshes[0].primitives, P = js.accessors[pr[0].attributes.POSITION], bv = js.bufferViews[P.bufferView], q = new Int16Array(bin.buffer, bv.byteOffset, bv.byteLength / 2), nd = js.nodes[0];
      const pts = [...Array(P.count).keys()].map(i => [0, 1, 2].map(k => +(q[i * 4 + k] / 32767 * nd.scale[k] + nd.translation[k]).toFixed(3)).join(',')).sort();
      return { ...base, magic: dv.getUint32(0, true) === 0x46546C67 && dv.getUint32(8, true) === by.length, bin: dv.getUint32(20 + jl, true) - js.buffers[0].byteLength >= 0 && dv.getUint32(20 + jl, true) - js.buffers[0].byteLength < 4, ext: js.extensionsUsed, req: js.extensionsRequired, packed: out.packed,
        prims: pr.map(p => [js.accessors[p.indices].count, p.material, js.accessors[p.indices].componentType]), pos: [P.componentType, P.normalized, bv.byteStride, P.type], nrm: js.accessors[pr[0].attributes.NORMAL].componentType,
        tex: [out.tex, js.images && js.images[0].mimeType, js.materials[0].pbrMetallicRoughness.baseColorTexture, js.materials[1].pbrMetallicRoughness.baseColorFactor], pts };
    });
    eq([r.nv, r.tris, r.groups, r.mtllib, r.unit], [6, 3, [[0, 6, 'rosso'], [6, 3, 'blu']], 'a.mtl', true], 'quadrilatero diviso in due, indici negativi risolti, faccia con indice sbagliato scartata, vertici ripetuti uniti, normali calcolate');
    eq(r.uv, ['0,0,0,0,0', '0,0,0,0,1', '0,0,2,1,0', '0,2,0,0,0', '2,0,0,1,1', '2,2,0,1,0'], 'coordinate texture capovolte per il .glb, la stessa posizione con due coordinate diverse resta divisa');
    eq([r.magic, r.bin, r.ext, r.req, r.packed], [true, true, ['KHR_mesh_quantization'], ['KHR_mesh_quantization'], false], '.glb valido; senza la libreria di compressione (rete bloccata) si salva comunque, quantizzato');
    eq([r.prims, r.pos, r.nrm], [[[6, 0, 5123], [3, 1, 5123]], [5122, true, 8, 'VEC3'], 5120], 'un pezzo per materiale; posizioni a 16 bit allineate a 4 byte, normali a 8 bit');
    eq(r.tex, [1, 'image/jpeg', { index: 0 }, [0, 0, 1, 1]], 'texture in JPEG nel primo materiale, colore pieno nel secondo');
    eq(r.pts, ['0,0,0', '0,0,0', '0,0,2', '0,2,0', '2,0,0', '2,2,0'], 'le posizioni tornano uguali dopo la quantizzazione');
    await U.context().close();
  });

  await test('2.26: raccolte multiple, Apple in «Apple», «＋» nella scheda, Modifica 3D, linea del tempo e scaffali', async () => {
    const U = await phone('R26');
    const r = await U.evaluate(async () => { document.querySelectorAll('.modal').forEach(m => m.remove());
      const mk = (id, o) => saveDev({ id, tipologia: 'Portatile', creato: Date.now(), ...o });
      await mk('ra', { nome: 'PowerBook G4', marca: 'Apple', anno: '2001', raccolta: ['Apple', 'Portatili'] }); await mk('rb', { nome: 'Game Boy', marca: 'Nintendo', anno: '1989', tipologia: 'Console', raccolta: 'Console' });
      await mk('rc', { nome: 'iBook G3', marca: 'Apple', anno: '1999', raccolta: 'Portatili' }); await mk('rd', { nome: 'Vaio', marca: 'Sony', anno: '2003' }); await mk('re', { nome: 'iMac G3', marca: ' apple ', anno: '1998' });
      const g = id => devices.find(d => d.id === id);
      const base = [racOf(g('ra')), racOf(g('rb')), racOf(g('rd')), vals(g('ra'), 'raccolta'), val(g('ra'), 'raccolta'), vals(g('rd'), 'raccolta')];
      S.sel = { raccolta: ['Portatili'] }; const filt = ['ra', 'rb', 'rc', 'rd'].filter(id => pass(g(id))); S.sel = {};
      S.group = 'raccolta'; render(); const grp = [[...document.querySelectorAll('#list .gh')].map(h => h.firstChild.textContent.trim()), document.querySelectorAll('#list [data-id="ra"]').length]; S.group = ''; render();
      LS.set('rd_mu_by', 'rac'); const rooms = [roomsOf(g('ra')), roomsOf(g('rd')), roomOf(g('rb'))];
      LS.set('rd_mig_apple', 0); const n1 = await migApple(), n2 = await migApple();
      return { base, filt, grp, rooms, mig: [n1, n2, racOf(g('rc')), racOf(g('re')), racOf(g('rd')), racOf(g('ra'))] };
    });
    eq(r.base, [['Apple', 'Portatili'], ['Console'], [], ['Apple', 'Portatili'], 'Apple, Portatili', ['—']], 'raccolte come elenco; le schede vecchie con il testo valgono ancora');
    eq(r.filt, ['ra', 'rc'], 'filtro: chi è anche in «Portatili»');
    eq(r.grp, [['Apple', 'Console', 'Portatili', 'Non indicato'], 2], 'raggruppando per raccolta il PowerBook compare sia in Apple sia in Portatili');
    eq(r.rooms, [['Apple', 'Portatili'], ['Altro'], 'Console'], 'nel museo un oggetto sta in tutte le sue sale');
    eq(r.mig, [2, 0, ['Portatili', 'Apple'], ['Apple'], [], ['Apple', 'Portatili']], 'gli oggetti Apple entrano in «Apple» una volta sola, senza perdere le altre raccolte');
    // modulo: raccolte a bottoncini
    await U.evaluate(() => { goBase(() => openForm(devices.find(d => d.id === 'rd'))); }); await U.waitForSelector('#racbox');
    await U.evaluate(() => { document.querySelector('#racbox [data-rac="Portatili"]').click(); document.querySelector('#newrac').value = 'Giapponesi'; document.querySelector('#addrac').click(); document.querySelector('.page [data-save]').click(); }); await U.waitForTimeout(900);
    eq(await U.evaluate(() => racOf(devices.find(d => d.id === 'rd'))), ['Portatili', 'Giapponesi'], 'nel modulo si accendono più raccolte e se ne aggiunge una nuova');
    // scheda: «＋» al posto di «Adatta / riempi»
    await U.evaluate(() => goBase(() => openDetail('ra'))); await U.waitForSelector('.page.det [data-addx]');
    ok(await U.evaluate(() => !document.querySelector('[data-fit]')), 'niente più «Adatta / riempi»');
    await U.click('.page.det [data-addx]'); await U.waitForSelector('.modal.sheet');
    eq(await U.evaluate(() => [...document.querySelectorAll('.modal.sheet .shi b')].map(b => b.textContent)), ['Scontorno per il museo', 'Modello 3D', 'Foto', 'Allegato', 'Intervento', 'Detta un intervento', 'Accessorio', 'Esemplare uguale', 'Collaudo', 'Progetto di restauro', 'Valore', 'Prestito o esposizione', 'Raccolte ed etichette'], '«＋» raccoglie tutto quello che si può aggiungere');
    await U.evaluate(() => [...document.querySelectorAll('.modal.sheet .shi')].find(b => b.querySelector('b').textContent === 'Intervento').click()); await U.waitForTimeout(500);
    ok(await U.evaluate(() => !!stack[stack.length - 1].querySelector('#i_tipo')), 'scegliendo «Intervento» si apre il modulo dell\'intervento');
    // vista 3D: un solo tasto Modifica con l'orientamento, pannello in alto
    await U.evaluate(async () => { const d = devices.find(x => x.id === 'ra'); d.m3d = { id: 'm', nome: 'p.spz', size: 9, tipo: 'spz', data: 'data:application/octet-stream;base64,' + btoa('x'), rot: [0, 0, 0] }; await saveDev(d); goBase(() => openModel3D(d)); });
    await U.waitForSelector('[data-m3edit]');
    ok(await U.evaluate(() => !document.querySelector('[data-m3set]') && document.querySelector('.m3ed').hidden), 'niente più ⟲ separato; il pannello di modifica è chiuso');
    await U.click('[data-m3edit]'); await U.waitForSelector('.m3ed:not([hidden])');
    eq(await U.evaluate(() => { const e = document.querySelector('.m3ed').getBoundingClientRect(), st = document.querySelector('.m3stage').getBoundingClientRect(); return [e.top - st.top < 30, getComputedStyle(document.querySelector('.m3ed')).zIndex > getComputedStyle(document.querySelector('.m3tags')).zIndex, document.querySelector('[data-rot="3"]').disabled]; }), [true, true, true], 'istruzioni in alto, sopra le etichette; «ripristina» spento finché non si ruota');
    await U.click('[data-rot="1"]'); await U.waitForTimeout(300);
    eq(await U.evaluate(() => [devices.find(x => x.id === 'ra').m3d.rot, document.querySelector('[data-rot="3"]').disabled]), [[90, 0, 0], false], '«Avanti 90°» dentro Modifica salva l\'orientamento');
    await U.click('[data-m3done]'); await U.waitForTimeout(200);
    ok(await U.evaluate(() => document.querySelector('.m3ed').hidden && !document.querySelector('[data-m3edit]').classList.contains('on')), '«Fine» chiude la modifica');
    // linea del tempo: in verticale gli anni seguono il dito
    await U.evaluate(async () => { for (const [i, a] of [[1, '2004'], [2, '2010'], [3, '2010']]) await saveDev({ id: 'tl' + i, nome: 'Anno ' + a + i, marca: 'Apple', anno: a, tipologia: 'Portatile', creato: Date.now() }); goBase(() => openTimeMachine()); });
    await U.waitForSelector('.tm-l', { state: 'attached' }); await U.waitForTimeout(3600);
    const y0 = await U.evaluate(() => document.querySelector('.tm-yr span:not(.out)').textContent);
    const pt = await U.evaluate(() => { const b = document.querySelector('.tm-stage').getBoundingClientRect(); return { x: b.x + 10, y: b.y + b.height * .6 }; });
    await U.mouse.move(pt.x, pt.y); await U.mouse.down(); for (let i = 1; i <= 12; i++) { await U.mouse.move(pt.x, pt.y - i * 15); await U.waitForTimeout(16); } await U.waitForTimeout(180); await U.mouse.up(); await U.waitForTimeout(1200);
    eq([y0, await U.evaluate(() => document.querySelector('.tm-yr span:not(.out)').textContent)], ['2010', '2008'], 'trascinando in su si torna indietro (in giù si va avanti)');
    // scaffali (2.27): tenendo premuto un oggetto compare il cursore della sua grandezza, solo per lui
    await U.evaluate(() => { LS.set('rd_muview', ''); LS.set('rd_room', 'Apple'); goBase(() => museumPage()); }); await U.waitForSelector('.mu-root .mu-obj'); await U.waitForTimeout(900);
    const ob = await U.evaluate(() => { const o = document.querySelector('.mu-root .mu-obj'), b = o.getBoundingClientRect(); return { id: o.dataset.mu, x: b.x + b.width / 2, y: b.y + b.height / 2, per: document.querySelector('.mu-root .mu-shelf').querySelectorAll('.mu-obj').length }; });
    await U.mouse.move(ob.x, ob.y); await U.mouse.down(); await U.waitForTimeout(650); await U.mouse.up(); await U.waitForTimeout(300);
    eq(await U.evaluate(id => [!!document.querySelector('.mu-size input'), stack[stack.length - 1].classList.contains('mu-root'), document.querySelector('.mu-size .mu-sn').textContent === devices.find(d => d.id === id).nome, document.querySelector(`.mu-root [data-mu="${id}"]`).classList.contains('mu-sel')], ob.id), [true, true, true, true], 'tenendo premuto un oggetto compare il cursore col suo nome (e non si apre il piedistallo)');
    const sz = await U.evaluate(id => { const r = document.querySelector('.mu-size input'); r.value = 50; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change'));
      const objs = [...document.querySelectorAll('.mu-root .mu-obj')]; return [objs.find(o => o.dataset.mu === id).style.getPropertyValue('--ik'), objs.filter(o => o.dataset.mu !== id).every(o => +o.style.getPropertyValue('--ik') === ikOfTest(o)), document.querySelector('.mu-size b').textContent, document.querySelector('.mu-root .mu-shelf').querySelectorAll('.mu-obj').length];
      function ikOfTest(o) { const d = devices.find(x => x.id === o.dataset.mu); return Math.max(.3, Math.min(1.25, +d.mu_k || 1)); } }, ob.id);
    eq(sz, ['0.50', true, '50%', ob.per], 'cambia solo l\'oggetto tenuto premuto; gli altri e i ripiani restano com\'erano');
    await U.waitForTimeout(300);
    eq(await U.evaluate(id => devices.find(d => d.id === id).mu_k, ob.id), 0.5, 'la grandezza resta nella scheda (si sincronizza)');
    await U.evaluate(() => { goBase(() => museumPage()); }); await U.waitForSelector('.mu-root .mu-obj'); await U.waitForTimeout(400);
    eq(await U.evaluate(id => document.querySelector(`.mu-root [data-mu="${id}"]`).style.getPropertyValue('--ik'), ob.id), '0.5', 'riaprendo il museo l\'oggetto resta della grandezza scelta');
    await U.context().close();
  });

  await test('2.27: annunci con la spedizione — letta dalla pagina e dallo screenshot, totale per budget e prezzo pagato', async () => {
    const U = await phone('S27');
    eq(await U.evaluate(() => ['Prezzo 450,00 € + 9,90 € spedizione', 'Spedizione da 2,99 €', 'Spedizione: 15,00 EUR', 'Spedizione gratuita', 'Prezzo 1.180,50 € Funzionante', 'Consegna prevista in 3-5 giorni · 120 €'].map(findShip)), ['9.9', '2.99', '15', '0', '', ''], 'spedizione riconosciuta nei testi degli annunci (gratis = 0, assente = vuota)');
    eq(await U.evaluate(() => parseListingText('MacBook Pro 2012\n350,00 €\nSpedizione da 6,50 €\nDescrizione\nFunziona benissimo').spedizione), '6.5', 'dallo screenshot');
    const r = await U.evaluate(async () => { document.querySelectorAll('.modal').forEach(m => m.remove());
      await saveDev({ id: 'w27', wish: true, nome: 'iBook G4', w_budget: '100', creato: Date.now(), annunci: [{ id: 'a1', titolo: 'iBook G4 14"', prezzo: '95', spedizione: '9.90', sito: 'Vinted' }, { id: 'a2', titolo: 'iBook G4 12"', prezzo: '99', spedizione: '0', sito: 'Subito' }] });
      const d = devices.find(x => x.id === 'w27'), m1 = annMeta(d); render(); goBase(() => openDetail('w27')); await new Promise(r => setTimeout(r, 600));
      const cards = [...document.querySelectorAll('.page.det .ann em')].map(e => e.textContent);
      return { tot: d.annunci.map(annTot), m1, cards };
    });
    eq(r.tot, [104.9, 99], 'totale = prezzo + spedizione');
    ok(/da € 99\b/.test(r.m1) && / ✓/.test(r.m1), 'nell\'elenco «da» usa il totale più basso e il budget è rispettato: ' + r.m1);
    eq(r.cards, ['€ 104,90€ 95 + € 9,90 sped.', '€ 99spedizione gratis'], 'nella scheda il totale con il dettaglio');
    await U.evaluate(() => document.querySelector('.page.det [data-annedit="a1"]').click()); await U.waitForSelector('#esp');
    await U.evaluate(() => { document.querySelector('#esp').value = '12'; document.querySelector('#eok').click(); }); await U.waitForTimeout(600);
    eq(await U.evaluate(() => devices.find(x => x.id === 'w27').annunci[0].spedizione), '12', 'la spedizione si modifica nell\'annuncio');
    await U.evaluate(async () => { const d = devices.find(x => x.id === 'w27'); d.annunci = [d.annunci[0]]; await saveDev(d); goBase(() => openDetail('w27')); }); await U.waitForTimeout(500);
    await U.evaluate(() => document.querySelector('.page.det [data-got]').click()); await U.waitForSelector('.modal [data-y]'); await U.click('.modal [data-y]'); await U.waitForTimeout(800);
    eq(await U.evaluate(() => { const d = devices.find(x => x.id === 'w27'); return [d.wish, d.acq_prezzo, /spedizione € 12/.test(d.note || '')]; }), [false, '107', true], '«Preso!»: il prezzo pagato include la spedizione');
    await U.context().close();
  });

  await test('2.30: conversione (oggetti fratelli, vecchi esemplari, quantità) e scambio di pezzi tra esemplari e con un altro oggetto', async () => {
    const U = await phone('X30');
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const r = await U.evaluate(async PNG => { document.querySelectorAll('.modal').forEach(m => m.remove());
      const mk = o => saveDev(Object.assign({ marca: 'Apple', tipologia: 'Lettore musicale', anno: 2012, cpu: 'A5' }, o));
      await mk({ id: 'a1', nome: 'iPod touch 5', serie: 'S1', creato: 1000, colore: 'Nero', stato: 'Funzionante', acq_prezzo: '11', valore: '15', foto: [PNG], collaudi: [{ id: 'c0', data: '2026-10-01', esito: 'ok' }], interventi: [{ id: 'i0', data: '2026-11-01', tipo: 'Pulizia' }] });
      await mk({ id: 'a2', nome: 'iPod touch 5', serie: 'S1', creato: 1001, colore: 'Blu', stato: 'Blocco iCloud', valore: '15', foto: [PNG + 'A'], manutenzioni: [{ data: '2026-11-28', tipo: 'on' }], interventi: [{ id: 'i2', data: '2026-11-03', tipo: 'Display' }] });
      await mk({ id: 'a3', nome: 'iPod touch 5', serie: 'S1', creato: 1002, colore: 'Giallo', stato: 'Da riparare', etichetta: 'quello giallo' });
      await mk({ id: 'v1', nome: 'iPod classic', esemplari: [{ id: 'e1', stato: 'Funzionante' }, { id: 'e2', stato: 'Non funzionante', seriale: 'X1' }], creato: 2000 });
      await mk({ id: 'q1', nome: 'iBook G3', tipologia: 'Portatile', quantita: '3', colore: 'Mirtillo', stato: 'Funzionante', acq_prezzo: '30', creato: 3000 });
      await mk({ id: 'p1', nome: 'Viti', tipologia: 'Ricambio', part_cat: 'Viti', quantita: '20', creato: 4000 });
      const n1 = await normUnits(), n2 = await normUnits(), a = devices.find(d => d.id === 'a1'), v = devices.find(d => d.id === 'v1'), q = devices.find(d => d.id === 'q1'), pp = devices.find(d => d.id === 'p1');
      return { n: [n1 > 0, n2], left: ['a2', 'a3'].map(id => devices.some(d => d.id === id)), del: ['a2', 'a3'].map(id => deletedMap().has(id)), serie: !!a.serie,
        a: [a.istanze.map(u => u.id), a.istanze.map(u => [u.colore, u.stato].join('/')), a.istanze.map(u => (u.foto || []).length), a.istanze[2].etichetta, a.acq_prezzo, a.valore, a.quantita],
        rec: [a.interventi.map(i => i.id + ':' + (i.es || '')), (a.manutenzioni || []).map(m => m.es), a.collaudi.map(c => c.es)],
        v: [!!v.esemplari, v.istanze.map(u => u.stato), v.istanze[1].seriale], q: [q.istanze.length, q.istanze.map(u => u.id === hashId('q|q1|' + q.istanze.indexOf(u))), q.istanze.map(u => u.colore), q.istanze.map(u => u.acq_prezzo || ''), q.acq_prezzo], p: [!!pp.istanze, pp.quantita] };
    }, PNG);
    eq([r.n, r.left, r.del, r.serie], [[true, 0], [false, false], [true, true], false], 'i fratelli diventano un oggetto solo (gli altri tolti con la lapide, così spariscono anche sugli altri telefoni); la conversione avviene una volta');
    eq(r.a, [['a1', 'a2', 'a3'], ['Nero/Funzionante', 'Blu/Blocco iCloud', 'Giallo/Da riparare'], [0, 1, 0], 'quello giallo', '11', '30', 3], 'esemplari con l\'id dell\'oggetto di prima, i loro dati e le loro foto; somme di pagato e valore');
    eq(r.rec, [['i0:a1', 'i2:a2'], ['a2'], ['a1']], 'interventi, manutenzione e collaudi restano legati al loro esemplare');
    eq(r.v, [false, ['Funzionante', 'Non funzionante'], 'X1'], 'i vecchi esemplari passano al campo nuovo');
    eq(r.q, [3, [true, true, true], ['Mirtillo', 'Mirtillo', 'Mirtillo'], ['30', '', ''], '30'], 'quantità 3 → tre esemplari (id ricavati dai dati); il pagato resta sul primo, il totale non cambia');
    eq(r.p, [false, '20'], 'i ricambi restano una quantità');
    // scambio di pezzi tra due esemplari dello stesso oggetto
    await U.evaluate(() => { USEL.a1 = 'a1'; goBase(() => openIntervento(devices.find(d => d.id === 'a1'))); }); await U.waitForSelector('#i_swc', { state: 'attached' });
    eq(await U.evaluate(() => [document.querySelector('#i_es').value, [...document.querySelectorAll('#i_swc option')].filter(o => o.value.startsWith('u:')).length]), ['a1', 3], 'l\'intervento è dell\'esemplare scelto; tra le scelte dello scambio gli esemplari dell\'oggetto');
    await U.evaluate(() => { const sel = document.querySelector('#i_swc'); sel.value = 'u:a2'; sel.dispatchEvent(new Event('change')); document.querySelector('#i_swr').value = 'display'; document.querySelector('#i_swg').value = 'display rotto'; document.querySelector('#i_save').click(); }); await U.waitForTimeout(700);
    const sw = await U.evaluate(() => { const a = devices.find(d => d.id === 'a1'), L = a.interventi.filter(i => i.scambio); return [L.length, L.map(i => i.es), L.map(i => i.desc), L[0].scambio.link === L[1].scambio.link]; });
    eq(sw, [2, ['a1', 'a2'], ['Ricevuto display da esemplare n. 2 (Blu) · dato display rotto', 'Ricevuto display rotto da esemplare n. 1 (Nero) · dato display'], true], 'due voci nello stesso registro, una per esemplare, ognuna vista dal suo lato');
    await U.evaluate(() => goBase(() => openDetail('a1'))); await U.waitForTimeout(500);
    ok(await U.evaluate(() => /con esemplare n\. 2 \(Blu\)/.test(stack[stack.length - 1].textContent)), 'nel registro si vede con quale esemplare');
    await U.evaluate(() => { const a = devices.find(d => d.id === 'a1'); document.querySelector(`.page.det [data-int="${a.interventi.find(i => i.scambio && i.es === 'a1').id}"]`).click(); }); await U.waitForSelector('#i_del');
    await U.click('#i_del'); await U.waitForSelector('.modal [data-y]'); await U.click('.modal [data-y]'); await U.waitForTimeout(500);
    eq(await U.evaluate(() => devices.find(d => d.id === 'a1').interventi.filter(i => i.scambio).length), 0, 'eliminando si tolgono entrambe le voci');
    // scambio con un altro oggetto
    await U.evaluate(() => goBase(() => openIntervento(devices.find(d => d.id === 'a1')))); await U.waitForSelector('#i_swc', { state: 'attached' });
    await U.evaluate(() => { const sel = document.querySelector('#i_swc'); sel.value = 'v1'; sel.dispatchEvent(new Event('change')); document.querySelector('#i_swr').value = 'batteria'; document.querySelector('#i_swg').value = ''; document.querySelector('#i_save').click(); }); await U.waitForTimeout(700);
    eq(await U.evaluate(() => { const x = devices.find(d => d.id === 'v1').interventi.find(i => i.scambio); return [x.tipo, x.desc, x.scambio.con, x.scambio.ces]; }), ['Scambio di pezzi', 'Dato batteria', 'a1', 'a1'], 'con un altro oggetto: la voce gemella va nel suo registro');
    await U.context().close();
  });

  await test('2.29: computer — cruscotto, galleria larga, tabella, scorciatoie, tasto destro, trascina e rilascia, museo', async () => {
    const U = await phone('K29', { viewport: { width: 1440, height: 900 } });
    await U.evaluate(async () => { document.querySelectorAll('.modal').forEach(m => m.remove()); LS.set('rd_mig_apple', 1);
      const L = [['k1', 'iBook G3', 1999, 'Damiano', '120'], ['k2', 'PowerBook G4', 2001, 'Alex', '300'], ['k3', 'iMac G3', 1998, 'Damiano', '80'], ['k4', 'MacBook Pro', 2008, 'Alex', '250'], ['k5', 'iBook G4', 2005, 'Damiano', '90'], ['k6', 'PowerBook G3', 1998, 'Alex', '150'], ['k7', 'MacBook', 2006, 'Damiano', '60']];
      for (const [id, nome, anno, luogo, valore] of L) await saveDev({ id, nome, marca: 'Apple', tipologia: 'Portatile', anno, luogo, valore, stato: 'Funzionante', creato: Date.now() + anno });
      S.layout = 'list'; S.sel = {}; render(); });
    await U.waitForTimeout(400);
    eq(await U.evaluate(() => [document.body.classList.contains('desk'), getComputedStyle(document.querySelector('#pane0')).display, !!document.querySelector('#dash .dash-k'), !!document.querySelector('#dash .oggi'), !!document.querySelector('#list .oggi'), document.querySelectorAll('#dash .dr').length]), [true, 'block', true, true, false, 7], 'a destra il cruscotto (con Oggi e gli ultimi arrivi), Oggi non è più nella colonna dell\'elenco');
    // galleria a tutta larghezza, scheda come pannello a destra
    await U.keyboard.press('2'); await U.waitForTimeout(500);
    eq(await U.evaluate(() => [S.layout, document.body.classList.contains('desk-full'), getComputedStyle(document.querySelector('#pane0')).display, getComputedStyle(document.querySelector('#list .grid')).gridTemplateColumns.split(' ').length >= 5]), ['grid', true, 'none', true], 'tasto 2: galleria su tutta la larghezza, con almeno 5 colonne');
    await U.click('#list .gcard[data-id="k2"]'); await U.waitForTimeout(700);
    eq(await U.evaluate(() => { const r = stack[stack.length - 1].getBoundingClientRect(); return [stack[stack.length - 1].dataset.did, Math.round(r.right) === innerWidth, r.width < 900, r.left > 400]; }), ['k2', true, true, true], 'la scheda si apre come pannello a destra, la galleria resta visibile');
    await U.keyboard.press('j'); await U.waitForTimeout(600);
    ok(await U.evaluate(() => stack[stack.length - 1].dataset.did !== 'k2'), 'J con la scheda aperta passa all\'oggetto successivo');
    await U.keyboard.press('Escape'); await U.waitForTimeout(600);
    eq(await U.evaluate(() => stack.length), 0, 'Esc chiude la scheda');
    // tabella
    await U.keyboard.press('4'); await U.waitForTimeout(500);
    ok(await U.evaluate(() => !!document.querySelector('#list .tbl') && document.body.classList.contains('desk-full')), 'tasto 4: vista tabella');
    await U.click('.tbl th[data-tsort="anno"]'); await U.waitForTimeout(200); await U.click('.tbl th[data-tsort="anno"]'); await U.waitForTimeout(200);
    eq(await U.evaluate(() => [...document.querySelectorAll('.tbl tbody tr')].map(r => r.querySelector('td[data-k="anno"]').textContent).slice(0, 3)), ['2008', '2006', '2005'], 'clic sull\'intestazione: ordinata per anno, al secondo clic al contrario');
    await U.dblclick('.tbl tr[data-id="k3"] td[data-k="luogo"]'); await U.waitForSelector('.tbl td.editing input');
    await U.fill('.tbl td.editing input', 'Studio'); await U.keyboard.press('Enter'); await U.waitForTimeout(500);
    eq(await U.evaluate(() => { const d = devices.find(x => x.id === 'k3'); return [d.luogo, (d.spostamenti || []).slice(-1)[0].a, document.querySelector('.tbl tr[data-id="k3"] td[data-k="luogo"]').textContent, !!document.querySelector('.tbl td.tf')]; }), ['Studio', 'Studio', 'Studio', true], 'doppio clic: modifica nella cella, salvata (con lo spostamento nello storico)');
    await U.keyboard.press('ArrowRight'); await U.waitForTimeout(100);
    eq(await U.evaluate(() => document.querySelector('.tbl td.tf').dataset.k), 'stato', 'frecce: la cella col fuoco si sposta');
    await U.keyboard.press('Escape');
    const ids = await U.evaluate(() => [...document.querySelectorAll('.tbl tbody tr')].map(r => r.dataset.id));
    await U.click(`.tbl tr[data-id="${ids[0]}"] [data-tchk]`); await U.click(`.tbl tr[data-id="${ids[3]}"] [data-tchk]`, { modifiers: ['Shift'] }); await U.waitForTimeout(200);
    eq(await U.evaluate(() => SELM ? SELM.size : 0), 4, 'Maiusc + clic seleziona un intervallo di righe');
    await U.evaluate(() => endSel()); await U.waitForTimeout(300);
    const csv = await U.evaluate(() => { let got = null; window.dl = (n, ty, tx) => { got = [n, tx]; }; document.querySelector('[data-tcsv]').click(); return got; });
    ok(/^RDDC-tabella-/.test(csv[0]) && csv[1].split('\n').length === 8 && /Nome;"?Marca/.test(csv[1].replace(/"/g, '')), 'CSV di quello che vedi (intestazione e 7 righe)');
    // barra dei comandi
    await U.keyboard.press('Control+k'); await U.waitForSelector('.modal.pal'); await U.keyboard.type('powerbook g4'); await U.waitForTimeout(150);
    eq(await U.evaluate(() => document.querySelector('.pali.on b').textContent), 'PowerBook G4', 'Ctrl+K: cerca tra gli oggetti');
    await U.keyboard.press('Enter'); await U.waitForTimeout(700);
    eq(await U.evaluate(() => [!document.querySelector('.modal.pal'), stack[stack.length - 1].dataset.did]), [true, 'k2'], 'Invio apre l\'oggetto');
    await U.keyboard.press('e'); await U.waitForTimeout(500);
    ok(await U.evaluate(() => !!stack[stack.length - 1].querySelector('[data-save]')), 'E apre il modulo di modifica');
    await U.evaluate(() => { const f = stack[stack.length - 1].querySelector('[name="nome"]'); f.value = 'PowerBook G4 Titanium'; }); await U.keyboard.press('Control+s'); await U.waitForTimeout(900);
    eq(await U.evaluate(() => devices.find(d => d.id === 'k2').nome), 'PowerBook G4 Titanium', 'Ctrl+S salva il modulo');
    await U.evaluate(() => goBase()); await U.waitForTimeout(400);
    await U.keyboard.press('/'); await U.waitForSelector('.modal.pal'); await U.keyboard.type('museo'); await U.waitForTimeout(100);
    eq(await U.evaluate(() => document.querySelector('.pali.on b').textContent), 'Museo', '/ apre la barra; si trovano anche i comandi');
    await U.keyboard.press('Escape'); await U.waitForTimeout(300); await U.keyboard.press('?'); await U.waitForTimeout(200);
    ok(await U.evaluate(() => !!document.querySelector('.modal.keys')), '? mostra le scorciatoie'); await U.keyboard.press('Escape'); await U.waitForTimeout(300);
    // tasto destro e trascina e rilascia (vista lista)
    await U.keyboard.press('1'); await U.waitForTimeout(500);
    await U.click('#list .card[data-id="k1"]', { button: 'right' }); await U.waitForTimeout(700);
    ok(await U.evaluate(() => !!document.querySelector('.peek')), 'tasto destro: il menu rapido della pressione lunga');
    await U.keyboard.press('Escape'); await U.waitForTimeout(600);
    await U.evaluate(() => openDetail('k1')); await U.waitForTimeout(600);
    const drop = await U.evaluate(async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 20, 20); const png = await new Promise(r => c.toBlob(r, 'image/png'));
      const dt = new DataTransfer(); dt.items.add(new File([png], 'foto.png', { type: 'image/png' })); dt.items.add(new File(['%PDF-1.4 manuale'], 'manuale.pdf', { type: 'application/pdf' }));
      stack[stack.length - 1].querySelector('.dbody').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); await new Promise(r => setTimeout(r, 1200));
      const d = devices.find(x => x.id === 'k1'); return [(d.foto || []).length, !!d.thumb, (d.allegati || []).map(a => a.nome)]; });
    eq(drop, [1, true, ['manuale.pdf']], 'file trascinati sulla scheda: la foto tra le foto, il PDF tra gli allegati');
    await U.evaluate(() => goBase()); await U.waitForTimeout(500);
    const nw = await U.evaluate(async () => { const c = document.createElement('canvas'); c.width = 30; c.height = 30; c.getContext('2d').fillRect(0, 0, 9, 9); const png = await new Promise(r => c.toBlob(r, 'image/png'));
      const dt = new DataTransfer(); dt.items.add(new File([png], 'nuovo.png', { type: 'image/png' })); document.querySelector('#list').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); await new Promise(r => setTimeout(r, 1200));
      const top = stack[stack.length - 1]; return [!!(top && top.querySelector('[data-save]')), top ? top.querySelectorAll('.pht').length : 0]; });
    eq(nw, [true, 1], 'foto trascinata sull\'elenco: nuovo oggetto con quella foto');
    await U.evaluate(() => goBase()); await U.waitForTimeout(400);
    // museo: più oggetti per ripiano, piedistallo con la tastiera
    await U.evaluate(() => { LS.set('rd_muview', ''); museumPage(); }); await U.waitForSelector('.mu-root .mu-obj'); await U.waitForTimeout(300);
    eq(await U.evaluate(() => { const per = +document.querySelector('#muw').style.getPropertyValue('--per'), n = document.querySelectorAll('.mu-root .mu-obj').length; return [per >= 5, document.querySelector('.mu-root .mu-shelf').querySelectorAll('.mu-obj').length === Math.min(per, n)]; }), [true, true], 'museo: sullo schermo grande più di 3 oggetti per ripiano');
    await U.evaluate(() => { const all = museumItems(); openPlinth(all, 0, false); }); await U.waitForSelector('#plc'); await U.waitForTimeout(500);
    await U.keyboard.press('ArrowRight'); await U.waitForTimeout(500);
    ok(await U.evaluate(() => /^2 \//.test(document.querySelector('#plc').textContent)), 'piedistallo: freccia a destra per il pezzo successivo');
    await U.keyboard.press(' '); await U.waitForTimeout(200);
    eq(await U.evaluate(() => document.querySelector('#plplay').textContent), '⏸', 'barra spaziatrice: parte la visita guidata');
    await U.keyboard.press(' ');
    await U.context().close();
  });

  await test('2.30.1: le schede degli esemplari scorrono col dito senza passare all\'oggetto vicino', async () => {
    const U = await phone('T301', { hasTouch: true, isMobile: true });
    await U.evaluate(async () => { document.querySelectorAll('.modal').forEach(m => m.remove());
      await saveDev({ id: 'ta', nome: 'iBook G3', tipologia: 'Portatile', anno: 1999, creato: Date.now(), istanze: ['Mirtillo', 'Mandarino', 'Lime', 'Fragola', 'Uva', 'Grafite', 'Neve', 'Indaco'].map((c, i) => ({ id: 'u' + i, colore: c, storage: '6 GB', stato: 'Funzionante' })) });
      await saveDev({ id: 'tb', nome: 'iBook G4', tipologia: 'Portatile', anno: 2004, creato: Date.now() }); render(); openDetail('ta'); });
    await U.waitForTimeout(700);
    await U.evaluate(() => document.querySelector('.page.det .utabs').scrollIntoView({ block: 'center' })); await U.waitForTimeout(300);
    const r = await U.evaluate(() => { const b = document.querySelector('.page.det .utabs').getBoundingClientRect(); return { x: b.x + b.width - 30, y: b.y + b.height / 2, over: document.querySelector('.page.det .utabs').scrollWidth > b.width }; });
    ok(r.over, 'otto esemplari: la fila delle schede è più larga dello schermo');
    const c = await U.context().newCDPSession(U), T = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await T('touchStart', r.x, r.y); for (let i = 1; i <= 12; i++) { await T('touchMove', r.x - i * 22, r.y); await U.waitForTimeout(16); } await T('touchEnd'); await U.waitForTimeout(700);
    eq(await U.evaluate(() => [stack.length, stack[stack.length - 1].dataset.did, document.querySelector('.page.det .utabs').scrollLeft > 0]), [1, 'ta', true], 'trascinando sulle schede scorre la fila e resta lo stesso oggetto');
    await U.evaluate(() => [...document.querySelectorAll('.page.det [data-ut]')].pop().click()); await U.waitForTimeout(600);
    eq(await U.evaluate(() => { const ut = document.querySelector('.page.det .utabs'), on = ut.querySelector('.utab.on'), a = ut.getBoundingClientRect(), b = on.getBoundingClientRect(); return [on.dataset.ut, b.left >= a.left - 1 && b.right <= a.right + 1]; }), ['u7', true], 'scelto l\'ultimo esemplare, la sua scheda resta in vista');
    await U.context().close();
  });

  await test('2.31: con più esemplari la scheda dalla manutenzione in giù è dell\'esemplare; quantità automatica e «duplica»; data d\'acquisto e foto per esemplare', async () => {
    const U = await phone('T231');
    const px = await U.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 40, 40); return c.toDataURL('image/jpeg'); });
    const m = await U.evaluate(async px => { document.querySelectorAll('.modal').forEach(m => m.remove());
      await saveDev({ id: 'z1', nome: 'iPod nano 3G', marca: 'Apple', tipologia: 'Lettore musicale', anno: 2007, luogo: 'Alex', stato: 'Funzionante', creato: Date.now(), acq_anno: 2020, acq_mese: 'marzo', acq_prezzo: '50',
        interventi: [{ id: 'i0', data: '2024-01-02', tipo: 'Pulizia', desc: 'vecchio intervento' }, { id: 'i1', data: '2024-02-03', tipo: 'Batteria', desc: 'solo del secondo', es: 'zu1' }],
        prestito: { a: 'Marco', dal: '2026-01-01' }, spostamenti: [{ data: '2025-05-05', da: 'Damiano', a: 'Alex' }], valori: [{ id: 'v0', data: '2023-01-01', valore: 80, fonte: 'Stima personale' }],
        istanze: [{ id: 'zu0', colore: 'Argento', storage: '4 GB', stato: 'Funzionante', luogo: 'Alex' }, { id: 'zu1', colore: 'Verde', storage: '8 GB', stato: 'Per ricambi', luogo: 'Alex', foto: [px], thumb: px }] });
      await normUnits(); render(); const d = devices.find(x => x.id === 'z1');
      return [d.interventi.map(i => i.es), !!d.prestito, d.istanze[0].prestito && d.istanze[0].prestito.a, (d.istanze[0].spostamenti || []).length, (d.spostamenti || []).length, d.istanze.map(u => [u.acq_anno, u.acq_mese].join(' ')), d.istanze[0].acq_prezzo, (d.valori || []).length,
        missing(d).includes('foto'), missing(d).includes('stato'), !!document.querySelector('#list [data-id="z1"] .th img'), wrapData(2020).yr.filter(x => x.id === 'z1').length]; }, px);
    eq(m, [['zu0', 'zu1'], false, 'Marco', 1, 0, ['2020 marzo', '2020 marzo'], '50', 1, false, false, true, 2],
      'conversione: interventi, prestito e spostamenti al primo esemplare, data d\'acquisto a tutti, pagato al primo; la foto di un esemplare conta come foto dell\'oggetto; Wrapped conta i pezzi');
    await U.evaluate(() => openDetail('z1')); await U.waitForTimeout(600);
    const a = await U.evaluate(() => { const pg = stack[stack.length - 1], kv = pg.querySelector('.kv:not(.ukv)'), ub = pg.querySelector('.ublock');
      return [!!ub, !!ub.querySelector('.ubar .utabs'), kv ? /Stato|Luogo|Acquist/.test(kv.textContent) : false, /vecchio intervento/.test(ub.textContent), /solo del secondo/.test(ub.textContent), /Marco/.test(ub.textContent), !!pg.querySelector('.hero img, .ph img')]; });
    eq(a, [true, true, false, true, false, true, true], 'scheda: fuori dalle schede nessun dato del pezzo; nel blocco dell\'esemplare n. 1 i suoi registri e il suo prestito; la foto grande viene dall\'esemplare che ce l\'ha');
    const top = await U.evaluate(() => { const b = stack[stack.length - 1].querySelector('.body'); b.scrollTop = 400; return b.scrollTop; });
    await U.evaluate(() => stack[stack.length - 1].querySelectorAll('[data-ut]')[1].click()); await U.waitForTimeout(500);
    eq(await U.evaluate(top => { const pg = stack[stack.length - 1], ub = pg.querySelector('.ublock'); return [Math.abs(pg.querySelector('.body').scrollTop - top) < 4, /solo del secondo/.test(ub.textContent), /vecchio intervento/.test(ub.textContent), /Marco/.test(ub.textContent)]; }, top), [true, true, false, false], 'passando al n. 2 la pagina resta dov\'era e si vedono solo i suoi dati');
    await U.evaluate(() => stack[stack.length - 1].querySelector('.ublock [data-unit-add]').click()); await U.waitForTimeout(500);
    eq(await U.evaluate(() => { const pg = stack[stack.length - 1], v = k => pg.querySelector(`[data-uf="${k}"]`).value; return [v('colore'), v('storage'), v('stato'), v('acq_anno'), v('seriale'), !!pg.querySelector('.upt img')]; }), ['Verde', '8 GB', 'Per ricambi', '2020', '', false], '«Duplica esemplare»: il nuovo ha i dati di quello scelto (senza seriale e foto)');
    await U.evaluate(() => { const pg = stack[stack.length - 1], f = pg.querySelector('[data-uf="colore"]'); f.value = 'Blu'; f.dispatchEvent(new Event('input', { bubbles: true })); pg.querySelector('#u_ok').click(); }); await U.waitForTimeout(700);
    eq(await U.evaluate(() => { const d = devices.find(x => x.id === 'z1'); return [d.istanze.length, d.quantita, d.istanze[2].colore, d.istanze[2].storage, unitSel(d) === d.istanze[2]]; }), [3, 3, 'Blu', '8 GB', true], 'salvato: tre esemplari, la quantità si aggiorna da sola');
    await U.evaluate(() => goBase(() => openForm({}))); await U.waitForTimeout(500);
    eq(await U.evaluate(() => { const pg = stack[stack.length - 1], q = pg.querySelector('[name="quantita"]'); return [q.value, q.closest('.uhid') !== null, !!pg.querySelector('.usub [data-udup]')]; }), ['1', true, true], 'oggetto nuovo: quantità 1, non da scrivere, e il tasto per un esemplare uguale');
    await U.evaluate(() => { const pg = stack[stack.length - 1], t = pg.querySelector('[name="tipologia"]'); t.value = 'Ricambio'; t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true })); }); await U.waitForTimeout(200);
    eq(await U.evaluate(() => { const pg = stack[stack.length - 1]; return [pg.querySelector('[name="quantita"]').closest('.uhid') === null, pg.querySelector('.usub').innerHTML]; }), [true, ''], 'per i ricambi (scorte) la quantità resta da scrivere');
    await U.evaluate(() => goBase(() => openCutout(devices.find(x => x.id === 'z1')))); await U.waitForTimeout(500);
    eq(await U.evaluate(() => { const pg = stack[stack.length - 1]; return [pg.querySelector('#cuse').textContent.trim(), !!pg.querySelector('.cut-src #cimp'), !!pg.querySelector('.cut-act #cuse'), /Usa questo/.test(pg.textContent)]; }), ['💾 Salva come scontorno', true, true, false], 'scontorno: tasti chiari («Salva come scontorno»), la foto dell\'esemplare si può usare');
    await U.context().close();
  });

  await test('2.32: carosello tra le schede con scatto, angoli della foto, niente riquadri di spiegazione, ✕ nella ricerca', async () => {
    const U = await phone('T232', { hasTouch: true, isMobile: true });
    await U.evaluate(async () => { document.querySelectorAll('.modal').forEach(m => m.remove());
      for (const [i, n] of ['Alfa', 'Beta', 'Gamma'].entries()) await saveDev({ id: 'c' + i, nome: 'Carosello ' + n, tipologia: 'Portatile', anno: 2000 + i, creato: Date.now(), descrizione: 'Testo '.repeat(80) });
      S.q = 'Carosello'; $('#q').value = 'Carosello'; render(); openDetail('c0'); });
    await U.waitForTimeout(800);
    const c = await U.context().newCDPSession(U), T = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const y = 700;
    await T('touchStart', 330, y); for (let i = 1; i <= 8; i++) { await T('touchMove', 330 - i * 20, y); await U.waitForTimeout(16); } await U.waitForTimeout(80);
    eq(await U.evaluate(() => { const pk = document.querySelector('.sw-peek'), cur = stack[0], a = cur.getBoundingClientRect(), b = pk && pk.getBoundingClientRect(); return [!!pk, pk && pk.dataset.peek, pk ? Math.round(b.left - a.right) : null, /Carosello Beta/.test(pk ? pk.textContent : '')]; }), [true, 'c1', 0, true], 'trascinando, la scheda successiva entra affiancata (nessun vuoto: dietro non si vede l\'elenco)');
    for (let i = 9; i <= 12; i++) { await T('touchMove', 330 - i * 20, y); await U.waitForTimeout(16); } await T('touchEnd'); await U.waitForTimeout(900);
    eq(await U.evaluate(() => [stack.length, stack[0].dataset.did, document.querySelectorAll('.page').length, document.querySelectorAll('.sw-peek').length, stack[0].style.transform, stack[0].classList.contains('pg-swap')]), [1, 'c1', 1, 0, '', false], 'rilasciato: scatta sulla successiva, che diventa la scheda vera (niente anteprime rimaste)');
    await T('touchStart', 300, y); for (let i = 1; i <= 3; i++) { await T('touchMove', 300 - i * 15, y); await U.waitForTimeout(16); } await U.waitForTimeout(300); await T('touchEnd'); await U.waitForTimeout(800);
    eq(await U.evaluate(() => [stack[0].dataset.did, document.querySelectorAll('.page').length, stack[0].style.transform, stack[0].classList.contains('sw-drag')]), ['c1', 1, '', false], 'spostamento piccolo: torna a posto con la molla');
    await T('touchStart', 300, y); for (let i = 1; i <= 12; i++) { await T('touchMove', 300 - i * 22, y); await U.waitForTimeout(16); } await T('touchEnd'); await U.waitForTimeout(900);
    await T('touchStart', 300, y); for (let i = 1; i <= 8; i++) { await T('touchMove', 300 - i * 22, y); await U.waitForTimeout(16); } await U.waitForTimeout(80);
    eq(await U.evaluate(() => [stack[0].dataset.did, document.querySelectorAll('.sw-peek').length, stack[0].style.transform, /translate/.test(stack[0].querySelector('.body').style.transform)]), ['c2', 0, '', true], 'all\'ultimo oggetto non entra nessuna scheda: si tira solo il contenuto');
    await T('touchEnd'); await U.waitForTimeout(800);
    await U.keyboard.press('ArrowLeft'); await U.waitForTimeout(900);
    eq(await U.evaluate(() => [stack[0].dataset.did, document.querySelectorAll('.page').length, document.querySelectorAll('.sw-peek').length]), ['c1', 1, 0], 'anche con le frecce scorre come un carosello');
    eq(await U.evaluate(() => /inset/.test(getComputedStyle(stack[0].querySelector('.hero')).clipPath)), true, 'la foto in alto è ritagliata con gli angoli arrotondati anche mentre si scorre');
    await U.evaluate(() => goBase(() => openMaintenance())); await U.waitForTimeout(500);
    eq(await U.evaluate(() => /Giro di accensioni e ricariche:/.test(stack[stack.length - 1].textContent)), false, 'niente riquadri che spiegano (Manutenzione)');
    await U.evaluate(() => goBase(() => openFilters())); await U.waitForTimeout(400);
    eq(await U.evaluate(() => /Tocca più valori|salvali con un nome/.test(stack[stack.length - 1].textContent)), false, 'niente riquadri che spiegano (Filtri)');
    await U.evaluate(() => goBase()); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [document.querySelector('#top .qwrap').classList.contains('has'), render.items.length]), [true, 3], 'con una ricerca compare la ✕');
    await U.click('#top .qx'); await U.waitForTimeout(300);
    eq(await U.evaluate(() => [S.q, $('#q').value, document.querySelector('#top .qwrap').classList.contains('has'), render.items.length === pool().filter(d => pass(d)).length]), ['', '', false, true], 'la ✕ svuota la ricerca');
    await U.context().close();
  });

  await test('2.33: «Conviene?» da screenshot condiviso, con la wishlist, Ctrl+V, scorciatoia e finestra volante', async () => {
    const res = { marca: 'Apple', nome: 'iPod nano 4ª generazione', modello: 'A1285', anno: 2008, titolo: 'iPod nano 8GB viola', prezzo: '25', spedizione: 5, sito: 'Vinted', luogo: 'Milano', min: 18, tipico: 28, max: 45, base: '12 venduti su eBay', giudizio: 'buono', motivo: 'Sotto il tipico, batteria da verificare.', offerta: 22,
      problemi: ['Batteria che non tiene la carica', 'Rotella che perde colpi'], controlli: ['Prova la batteria per 10 minuti', 'Prova tutti i tasti'], domande: ['La batteria tiene ancora?', 'Ha mai avuto riparazioni?'], rossi: ['Foto solo da spento'], verdi: ['Scatola originale'], sapere: ['Cavo 30 pin'] };
    const gemRoute = (ctx, calls) => ctx.route('https://generativelanguage.googleapis.com/**', r => {
      const q = r.request(), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      if (new URL(q.url()).pathname.endsWith('/models')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ models: [{ name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] }] }) });
      calls.push(JSON.parse(q.postData()));
      return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '```json\n' + JSON.stringify(res) + '\n```' }] }, groundingMetadata: { groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/x', title: 'ebay.it' } }] } }] }) });
    });
    const mkShot = (w, h) => new Promise(ok => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#000'; g.font = '50px sans-serif'; g.fillText('iPod nano 25 €', 40, 300); c.toBlob(b => ok(new File([b], 'shot.png', { type: 'image/png' })), 'image/png'); });
    const U = await phone('T233'), calls = [];
    await U.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(URL0).origin });
    await gemRoute(U.context(), calls);
    await U.evaluate(async () => { document.querySelectorAll('.modal').forEach(m => m.remove()); LS.set('rd_gem', { key: 'AIzaTEST' });
      for (const d of [{ id: 'g1', nome: 'Game Boy Advance SP', marca: 'Nintendo', modello: 'AGS-001', tipologia: 'Console portatile', valore: '90' }, { id: 'g2', nome: 'Game Boy Advance SP AC Adapter', marca: 'Nintendo', tipologia: 'Alimentatore / caricabatterie' },
        { id: 'w1', wish: true, nome: 'iPod Nano 4th Gen', marca: 'Apple', modello: 'A1285', w_budget: '20' }]) await saveDev(Object.assign(d, { creato: Date.now() }));
      render(); });
    eq(await U.evaluate(() => { const m = buyMatch({ marca: 'Nintendo', nome: 'Game Boy Advance SP' }), w = buyMatch({ marca: 'Apple', nome: 'iPod nano', modello: 'A1285' }); return [m.own.map(d => d.id), m.wish.length, w.wish.map(d => d.id)]; }), [['g1'], 0, ['w1']], 'collegamento con la collezione: il Game Boy sì, il suo alimentatore no; la wishlist per numero di modello');
    eq(await U.evaluate(() => { const r = buyNorm({ prezzo: '1.200,00 €', min: '2000', max: 1000, tipico: 1500, problemi: ['a', 3, null, ''], giudizio: 'boh' }); return [r.prezzo, r.min, r.max, r.giudizio, r.problemi]; }), [1200, 1000, 2000, 'buono', ['a', '3']], 'risposta ripulita: prezzi all\'italiana, forbice girata, giudizio calcolato se manca');
    // screenshot condiviso da un'app di annunci → «Conviene?»
    await U.evaluate(async mk => { const f = await (new Function('return ' + mk))()(1080, 2000); openShared({ files: [f], meta: { title: '', text: '', url: '' } }); }, mkShot.toString());
    await U.waitForSelector('[data-sh="buy"]'); await U.click('[data-sh="buy"]');
    await U.waitForSelector('.buyv', { timeout: 10000 });
    const b = calls[0], parts = b.contents[0].parts;
    eq([!!(parts[0].inline_data && /^image\/jpeg$/.test(parts[0].inline_data.mime_type) && parts[0].inline_data.data.length > 1000), /Ignora finestre/.test(parts[1].text), JSON.stringify(b.tools)], [true, true, '[{"google_search":{}}]'], 'a Gemini va lo screenshot con la ricerca web');
    eq(await U.evaluate(() => { const t = stack[stack.length - 1].textContent; return [stack.length, /👍 Buon prezzo/.test(t), /€ 30/.test(t), /€ 25 \+ € 5 sped\./.test(t), /Offri circa € 22/.test(t), /In wishlist: iPod Nano 4th Gen · budget € 20 superato/.test(t), /Fonti consultate \(1\)/.test(t), document.querySelectorAll('.bck input').length, !!document.querySelector('.bbar .bpin')]; }),
      [1, true, true, true, true, true, true, 2, true], 'giudizio, totale con spedizione, offerta, budget della wishlist, fonti, lista da spuntare e barra dei prezzi');
    await U.click('[data-ba="ask"]'); await U.waitForTimeout(200);
    ok(await U.evaluate(async () => /• La batteria tiene ancora\?\n• Ha mai avuto riparazioni\?/.test(await navigator.clipboard.readText())), 'domande al venditore copiate');
    eq(await U.evaluate(() => { const x = buyRecent()[0]; return [buyRecent().length, /^data:image/.test(x.th), '_blob' in x, x.r.nome]; }), [1, true, false, 'iPod nano 4ª generazione'], 'tra le analisi recenti (con la miniatura, senza lo screenshot intero)');
    await U.click('[data-ba="to"][data-id="w1"]'); await U.waitForTimeout(800);
    eq(await U.evaluate(() => { const w = devices.find(d => d.id === 'w1'), a = (w.annunci || [])[0] || {}; return [w.annunci.length, a.prezzo, a.spedizione, a.sito, /🧭 Buon prezzo · forbice € 18–€ 45 · offri € 22/.test(a.note), (w.allegati || []).length, stack[stack.length - 1].dataset.did]; }),
      [1, '25', '5', 'Vinted', true, 1, 'w1'], 'annuncio aggiunto al desiderio con il giudizio e lo screenshot');
    // dai recenti → nuovo desiderio precompilato
    await U.evaluate(() => goBase(() => openBuy())); await U.waitForSelector('[data-br]'); await U.click('[data-br]'); await U.waitForSelector('.buyv');
    await U.click('[data-ba="new"]'); await U.waitForSelector('#f [name=nome]');
    eq(await U.evaluate(() => ['nome', 'modello', 'w_budget'].map(k => (document.querySelector(`#f [name=${k}]`) || {}).value)), ['Apple iPod nano 4ª generazione', 'A1285', '22'], 'nuovo desiderio con modello e offerta come budget');
    ok(await U.evaluate(() => /Da controllare: Prova la batteria/.test((document.querySelector('#f [name=w_note]') || {}).value || '')), 'cosa controllare nelle note del desiderio');
    // Ctrl+V con uno screenshot: dalla schermata principale sì, dentro un modulo no
    const pasteShot = () => U.evaluate(async mk => { const f = await (new Function('return ' + mk))()(1600, 900), dt = new DataTransfer(); dt.items.add(f); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }, mkShot.toString());
    const n0 = calls.length; await pasteShot(); await U.waitForTimeout(400);
    eq(await U.evaluate(() => stack[stack.length - 1].classList.contains('buyp')), false, 'con un modulo aperto Ctrl+V non parte');
    await U.evaluate(() => goBase()); await U.waitForTimeout(300); await pasteShot(); await U.waitForSelector('.buyv', { timeout: 10000 });
    eq([calls.length, await U.evaluate(() => [stack.length, stack[0].classList.contains('buyp')])], [n0 + 1, [1, true]], 'Ctrl+V dalla schermata principale analizza lo screenshot');
    // senza Gemini
    await U.evaluate(() => { LS.set('rd_gem', {}); goBase(() => openBuy()); }); await U.waitForTimeout(300);
    ok(await U.evaluate(() => /Serve Gemini/.test(stack[0].textContent) && !!stack[0].querySelector('[data-bi="set"]')), 'senza Gemini lo dice e porta al collegamento');
    eq(await U.evaluate(async () => { const m = await (await fetch('manifest.webmanifest')).json(); return m.shortcuts.some(s => s.url === './index.html?azione=guida'); }), true, 'scorciatoia «Conviene?» sull\'icona');
    await U.goto(URL0 + '?azione=guida'); await U.waitForFunction(() => typeof stack !== 'undefined' && stack.length && stack[stack.length - 1].classList.contains('buyp'), null, { timeout: 5000 });
    ok(await U.evaluate(() => location.search === ''), 'la scorciatoia apre «Conviene?» e pulisce l\'indirizzo');
    await U.context().close();
    // computer: finestra volante che guarda lo schermo condiviso
    const D = await phone('T233D', { viewport: { width: 1280, height: 800 } }), dc = [];
    await gemRoute(D.context(), dc);
    await D.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); LS.set('rd_gem', { key: 'AIzaTEST' });
      if (!('documentPictureInPicture' in window)) window.documentPictureInPicture = { requestWindow: async () => window.open('', '', 'popup,width=380,height=600') };
      navigator.mediaDevices.getDisplayMedia = async () => { const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1600, 900); g.fillStyle = '#000'; g.font = '60px sans-serif'; g.fillText('iPod nano 25 €', 100, 200); const s = c.captureStream(5); window._tick = setInterval(() => g.fillRect(0, 0, 1, 1), 100); return s; };
      openBuy(); });
    const popP = D.context().waitForEvent('page'); await D.click('[data-bi="pip"]'); const P = await popP; await P.waitForSelector('[data-bm="share"]');
    await P.click('[data-bm="share"]'); await P.waitForSelector('[data-bm="go"]');
    ok(await P.evaluate(() => /schermo condiviso/.test(document.body.textContent)), 'finestrella: schermo condiviso');
    await P.click('[data-bm="go"]'); await P.waitForSelector('.buyv', { timeout: 10000 });
    eq([dc.length, !!dc[0].contents[0].parts[0].inline_data, await P.evaluate(() => [/Buon prezzo/.test(document.body.textContent), document.querySelectorAll('.buyl li').length > 0, !!document.querySelector('[data-ba="ask"]')])], [1, true, [true, true, false]], 'analisi dalla finestrella, in versione compatta');
    await P.click('[data-bm="open"]'); await D.waitForTimeout(400);
    eq(await D.evaluate(() => [stack[stack.length - 1].classList.contains('buyp'), /Domande al venditore/i.test(stack[stack.length - 1].textContent), buyRecent().length]), [true, true, 1], '«Apri tutto in RDDC» mostra l\'analisi completa nella finestra principale');
    await P.click('[data-bm="stop"]'); await P.waitForSelector('[data-bm="share"]');
    ok(true, 'smette di guardare lo schermo');
    await D.context().close();
  });

  await test('2.34: archivio interno dei telefoni — ricerca per nome e per sigla, scheda compilata, file dell\'archivio', async () => {
    const U = await phone('T234');
    const FIX = [
      { nome: 'Nokia 6630', marca: 'Nokia', tipologia: 'Smartphone', linea: 'Nseries', anno: 2004, intro: 'novembre 2004', modello: '6630', identifier: 'RM-1', cpu: 'ARM9 220 MHz', ram: '10 MB', display: '2,1 pollici, 176 x 208 pixel, 65.536 colori', os_orig: 'Symbian OS 8.0a, S60 2nd Edition', connettivita: 'GSM / UMTS / EDGE, Bluetooth 1.2', batteria: 'BL-5C, ioni di litio 900 mAh', dimensioni: '110 x 60 x 21 mm', peso: '127 g', sp: [['Forma', 'a barra (candybar)'], ['Fotocamera', '1,3 MP']], img: 'commons/thumb/x/xx/Nokia_6630.jpg/220px-Nokia_6630.jpg', src: 'Nokia 6630' },
      { nome: 'Nokia 6600', marca: 'Nokia', tipologia: 'Smartphone', anno: 2003, modello: '6600', identifier: 'NHL-10', src: 'Nokia 6600' },
      { nome: 'Samsung Galaxy S III', marca: 'Samsung', tipologia: 'Smartphone', anno: 2012, modello: 'GT-I9300', alias: 'Samsung Galaxy S3 ; GT-I9305', os_orig: 'Android 4.0.4 Ice Cream Sandwich', src: 'Samsung Galaxy S III' },
      { nome: 'Samsung SGH-D900 (Ultra Edition)', marca: 'Samsung', tipologia: 'Smartphone', modello: 'SGH-D900', sp: [['Forma', 'a scorrimento (slider)']], src: 'de:Liste der Samsung-Mobiltelefone#' }];
    await U.context().route('**/telefoni.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FIX) }));
    await U.context().route(/wikipedia\.org/, r => r.abort());
    await U.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); openAdd(); }); await U.click('[data-a="look"]'); await U.waitForSelector('#lq');
    await U.fill('#lq', 'Nokia 66'); await U.click('#lg'); await U.waitForSelector('#lo [data-tl]');
    eq(await U.evaluate(() => [$('#lb').value, [...document.querySelectorAll('#lo [data-tl] b')].map(b => b.textContent), !!document.querySelector('#lo [data-tw]')]), ['altro', ['Nokia 6600', 'Nokia 6630'], true], 'con «Nokia…» passa da solo ad «Altra marca» e cerca nell\'archivio, con Wikipedia come alternativa');
    await U.fill('#lq', 'gt-i9300'); await U.click('#lg'); await U.waitForSelector('#lo [data-tl]');
    eq(await U.evaluate(() => [...document.querySelectorAll('#lo [data-tl] b')].map(b => b.textContent)), ['Samsung Galaxy S III'], 'la sigla esatta trova il modello');
    await U.fill('#lq', 'galaxy s3'); await U.click('#lg'); await U.waitForSelector('#lo [data-tl]');
    eq(await U.evaluate(() => document.querySelector('#lo [data-tl] b').textContent), 'Samsung Galaxy S III', 'anche con il nome alternativo');
    await U.fill('#lq', 'SGH D900'); await U.click('#lg'); await U.waitForSelector('#lo [data-tl]');
    eq(await U.evaluate(() => document.querySelector('#lo [data-tl] b').textContent), 'Samsung SGH-D900 (Ultra Edition)', 'sigla scritta senza trattino');
    await U.fill('#lq', 'nokia 6630'); await U.click('#lg'); await U.waitForSelector('#lo [data-tl]'); await U.click('#lo [data-tl]'); await U.waitForSelector('#lo [data-use]');
    ok(await U.evaluate(() => { const t = $('#lo').textContent; return /Nokia 6630/.test(t) && /2004/.test(t) && /RM-1/.test(t) && /Archivio interno · Wikipedia/.test(t) && /2 specifiche/.test(t); }), 'anteprima con i dati dell\'archivio e la fonte');
    await U.click('#lo [data-use]'); await U.waitForSelector('#f [name=nome]');
    eq(await U.evaluate(() => ['nome', 'marca', 'modello', 'identifier', 'anno', 'cpu', 'dimensioni', 'peso', 'os_orig'].map(k => (document.querySelector(`#f [name=${k}]`) || {}).value)), ['Nokia 6630', 'Nokia', '6630', 'RM-1', '2004', 'ARM9 220 MHz', '110 x 60 x 21 mm', '127 g', 'Symbian OS 8.0a, S60 2nd Edition'], 'modulo compilato');
    ok(await U.evaluate(() => /Forma: a barra \(candybar\)\nFotocamera: 1,3 MP/.test(document.querySelector('#f [name=_specs]').value)), 'forma e fotocamera tra le altre specifiche');
    eq(await U.evaluate(() => telResult({ nome: 'X', src: 'de:Liste der Samsung-Mobiltelefone#' }).fonte), 'https://de.wikipedia.org/wiki/Liste_der_Samsung-Mobiltelefone', 'fonte nella Wikipedia giusta');
    await U.context().unroute('**/telefoni.json');
    // il file vero dell'archivio
    const R = await U.evaluate(async () => { const L = await (await fetch('telefoni.json', { cache: 'no-store' })).json(), by = {}; L.forEach(r => by[r.marca] = (by[r.marca] || 0) + 1);
      const n3310 = L.find(r => r.nome === 'Nokia 3310');
      return { n: L.length, ok: L.every(r => r.nome && r.marca && r.src && (!r.anno || (r.anno >= 1980 && r.anno <= 2016))), brands: ['Nokia', 'Samsung', 'Motorola', 'LG', 'BlackBerry', 'Palm'].map(b => (by[b] || 0) > 20), n3310: !!(n3310 && n3310.anno === 2000 && /mm$/.test(n3310.dimensioni || '')) }; });
    eq([R.n > 2000, R.ok, R.brands, R.n3310], [true, true, [true, true, true, true, true, true], true], 'archivio: oltre 2000 modelli fino al 2016, tutte le sei marche, Nokia 3310 con anno e misure');
    await U.context().close();
  });

  await test('2.35: tenendo premuto il tasto del Mercatino si sceglie lo screenshot di un annuncio per «Conviene?»', async () => {
    const res = { marca: 'Nokia', nome: 'Nokia 6630', modello: '6630', anno: 2004, titolo: 'Nokia 6630 funzionante', prezzo: '30', spedizione: 0, sito: 'Subito', min: 20, tipico: 35, max: 60, base: '8 venduti', giudizio: 'buono', motivo: 'Nella media bassa.', offerta: 26, problemi: [], controlli: [], domande: [], rossi: [], verdi: [], sapere: [] };
    const U = await phone('T235', { hasTouch: true, isMobile: true }), calls = [];
    await U.context().route('https://generativelanguage.googleapis.com/**', r => {
      const q = r.request(), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      if (new URL(q.url()).pathname.endsWith('/models')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ models: [{ name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] }] }) });
      calls.push(JSON.parse(q.postData()));
      return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(res) }] } }] }) });
    });
    const png = Buffer.from((await U.evaluate(() => { const c = document.createElement('canvas'); c.width = 720; c.height = 1280; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 720, 1280); g.fillStyle = '#000'; g.font = '48px sans-serif'; g.fillText('Nokia 6630 30 €', 40, 300); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
    const c = await U.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); LS.set('rd_gem', { key: 'AIzaTEST' }); const r = document.querySelector('#fabLens').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const s = await U.context().newCDPSession(U), touch = async ms => { await s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] }); await U.waitForTimeout(ms); };
    const lift = () => s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    // tocco breve: il Mercatino come prima
    await touch(70); await lift(); await U.waitForSelector('.page.market');
    await U.evaluate(() => goBase()); await U.waitForTimeout(500);
    // tenuto premuto: il tasto cambia icona, al rilascio si sceglie l'immagine e parte «Conviene?»
    const fc = U.waitForEvent('filechooser', { timeout: 5000 });
    await touch(650);
    eq(await U.evaluate(() => { const b = document.querySelector('#fabLens'); return [b.classList.contains('held'), getComputedStyle(b.querySelector('.ic-shot')).display !== 'none', getComputedStyle(b.querySelector('.ic-lens')).display]; }), [true, true, 'none'], 'tenuto premuto il tasto mostra l\'icona dello screenshot');
    await lift(); const ch = await fc;
    eq([await ch.isMultiple(), await U.evaluate(() => document.querySelector('#lensShot').accept)], [false, 'image/*'], 'al rilascio si apre la scelta di un\'immagine');
    await ch.setFiles({ name: 'annuncio.png', mimeType: 'image/png', buffer: png });
    await U.waitForSelector('.buyv', { timeout: 10000 });
    const parts = calls[0].contents[0].parts;
    eq([await U.evaluate(() => [stack.length, stack[0].classList.contains('buyp'), !document.querySelector('.page.market'), /Nokia 6630/.test(stack[0].textContent), document.querySelector('#fabLens').className]), !!(parts[0].inline_data && parts[0].inline_data.data.length > 1000)],
      [[1, true, true, true, 'lensb'], true], 'lo screenshot va a Gemini e si apre il giudizio, senza aprire il Mercatino');
    // trascinando via il dito non succede niente; col mouse: tenuto premuto o clic destro
    await U.evaluate(() => goBase()); await U.waitForTimeout(400);
    let picked = 0; const onFc = () => picked++; U.on('filechooser', onFc);
    await touch(600); await s.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x - 70, y: c.y - 70 }] }); await lift(); await U.waitForTimeout(700);
    eq([picked, await U.evaluate(() => [stack.length, document.querySelector('#fabLens').className])], [0, [0, 'lensb']], 'trascinando via il dito non si apre niente');
    await U.mouse.click(c.x, c.y, { button: 'right' }); await U.waitForTimeout(500);
    await U.mouse.move(c.x, c.y); await U.mouse.down(); await U.waitForTimeout(650); await U.mouse.up(); await U.waitForTimeout(500);
    U.off('filechooser', onFc);
    eq([picked, await U.evaluate(() => stack.length)], [2, 0], 'col mouse: clic destro o tenuto premuto aprono la scelta dello screenshot');
    await U.context().close();
  });

  await test('2.36: collaudo, progetti, interventi e ricambi aggiornano stato e batteria; giro, wishlist, inventario e accessori collegati', async () => {
    const U = await phone('T236'); await U.waitForTimeout(1000);
    const clean = () => U.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); while (stack.length) stack.pop().remove(); toastHide(true); });
    const get = id => U.evaluate(id => JSON.parse(JSON.stringify(devices.find(x => x.id === id))), id);
    await seed(U, [
      { id: 'pb', nome: 'PowerBook G4 12"', marca: 'Apple', tipologia: 'Portatile', stato: 'Da testare', man_batt: 'Ricaricabile (da tenere carica)', luogo: 'Studio' },
      { id: 'pbal', nome: 'Alimentatore PowerBook', tipologia: 'Accessorio', collegato: 'pb', luogo: 'Studio' },
      { id: 'pbx', nome: 'Borsa PowerBook', tipologia: 'Accessorio', collegato: 'pb', luogo: 'Cantina' },
      { id: 'ip', nome: 'iPhone 4', marca: 'Apple', tipologia: 'Smartphone', stato: 'Blocco iCloud' },
      { id: 'gb', nome: 'Game Boy Color', tipologia: 'Console portatile', istanze: [{ id: 'g1', stato: 'Funzionante', batt_stato: 'Buona' }, { id: 'g2', stato: 'Da testare' }] },
      { id: 'nf', nome: 'Macintosh SE', tipologia: 'Desktop', stato: 'Non funzionante' },
      { id: 'pr', nome: 'Power Mac G4', tipologia: 'Desktop', stato: 'Funzionante', prestito: { tipo: 'Esposizione', a: 'Museo', dal: '2026-12-01' } },
      { id: 'bt', nome: 'Batteria PowerBook G4 12"', tipologia: 'Ricambio', part_cat: 'Batteria', compat: ['pb'], quantita: 1 },
      { id: 'cr', nome: 'Mac da cercare', tipologia: 'Desktop', stato: 'Funzionante', luogo: 'Cantina', tags: ['Da cercare'] },
    ]);
    // il caso del portatile: «Da testare», collaudo con qualche voce non provata e la batteria morta
    const coll = async (id, marks, opts = {}) => {
      await clean();
      await U.evaluate(([id, es, prev]) => { const d = devices.find(x => x.id === id); openCollaudo(d, es ? d.istanze.find(u => u.id === es) : null, prev ? d.collaudi.find(c => c.id === prev) : undefined); }, [id, opts.es || null, opts.prev || null]);
      await U.waitForTimeout(250);
      for (const [t, e, m] of marks) await U.evaluate(([t, e, m]) => { const pg = stack[stack.length - 1], r = [...pg.querySelectorAll('.crow')].find(x => x.querySelector('span').firstChild.textContent === t); r.querySelector(`[data-ce="${e}"]`).click(); if (m) { const i = pg.querySelector(`[data-cm="${r.dataset.ci}"]`); i.value = m; i.dispatchEvent(new Event('input', { bubbles: true })); } }, [t, e, m || '']);
      if (opts.all) await U.evaluate(() => stack[stack.length - 1].querySelector('[data-call]').click());
      await U.evaluate(() => stack[stack.length - 1].querySelector('#csv').click()); await U.waitForTimeout(400);
      if (!opts.look) await U.evaluate(() => { const n = document.querySelector('.modal [data-n]'); if (n) n.click(); }), await U.waitForTimeout(300);
    };
    await coll('pb', [['Si accende', 'ok'], ['Avvia il sistema operativo', 'ok'], ['Batteria', 'ko', 'morta']], { look: true });
    ok(/1 problema: Batteria\. Apro un progetto/.test(await U.evaluate(() => document.querySelector('.modal').innerText)), 'propone il progetto per la batteria');
    await U.evaluate(() => document.querySelector('.modal [data-n]').click()); await U.waitForTimeout(300);
    let d = await get('pb');
    eq([d.stato, d.batt_stato], ['Funzionante', 'Morta'], 'stato e batteria dal collaudo');
    eq(await U.evaluate(() => manState({ d: devices.find(x => x.id === 'pb'), u: null }).rech), false, 'fuori dal giro di ricarica');
    eq(d.manutenzioni.map(m => m.tipo), ['on', 'batt'], 'accensione e batteria nello storico');
    const t1 = await U.evaluate(() => document.querySelector('#toast').innerText);
    ok(/stato «Funzionante»/.test(t1) && /batteria morta: fuori dal giro di ricarica/.test(t1) && /ANNULLA/.test(t1), 'avviso con le modifiche: ' + t1);
    await U.evaluate(() => document.querySelector('#toast button').click()); await U.waitForTimeout(300);
    d = await get('pb'); eq([d.stato, d.batt_stato || '', d.manutenzioni.map(m => m.tipo)], ['Da testare', '', ['on']], 'ANNULLA rimette stato e batteria');
    // risalvare l'ultimo collaudo (già fatto prima della 2.36) porta le modifiche
    await coll('pb', [], { prev: d.collaudi[0].id });
    d = await get('pb'); eq([d.stato, d.batt_stato], ['Funzionante', 'Morta'], 'collaudo riaperto e salvato');
    // un guasto vero: «Da riparare» anche senza aprire il progetto; capacità in % → batteria
    await coll('pb', [['Si accende', 'ok'], ['Tastiera', 'ko', 'tasti morti'], ['Batteria', 'ok', '78%']], { look: true });
    ok(/1 problema: Tastiera\. Apro un progetto/.test(await U.evaluate(() => document.querySelector('.modal').innerText)), 'domanda sul progetto');
    await U.evaluate(() => document.querySelector('.modal [data-n]').click()); await U.waitForTimeout(300);
    d = await get('pb'); eq([d.stato, d.batt_stato, (d.progetti || []).length], ['Da riparare', 'Regge', 0], 'guasto senza progetto');
    eq(await U.evaluate(() => manState({ d: devices.find(x => x.id === 'pb'), u: null }).rech), true, 'batteria che regge: torna nel giro');
    // progetto concluso con la batteria nuova → «Da testare», batteria nuova e carica; il collaudo finale lo rende funzionante
    await clean();
    await U.evaluate(async () => { const d = devices.find(x => x.id === 'pb'); d.batt_stato = 'Morta'; const p = newProject(d, { titolo: 'Batteria e tastiera', tipo: 'Riparazione', fasi: ['Sostituzione della batteria', 'Tastiera', 'Collaudo finale'] }); p.fasi[0].ok = p.fasi[1].ok = true; await saveDev(d); openProject(d, p.id); });
    await U.waitForTimeout(250); await U.evaluate(() => stack[stack.length - 1].querySelector('[data-pend]').click()); await U.waitForSelector('.modal [data-y]'); await U.evaluate(() => document.querySelector('.modal [data-y]').click());
    await U.waitForFunction(() => /collaudo finale/.test((document.querySelector('.modal') || {}).innerText || ''));
    d = await get('pb'); eq([d.stato, d.batt_stato, d.man_charge === d.manutenzioni.at(-1).data], ['Da testare', 'Nuova', true], 'progetto concluso');
    ok(/Progetto concluso 🎉 · batteria nuova: torna nel giro di ricarica · stato «Da testare»/.test(await U.evaluate(() => document.querySelector('#toast').innerText)), 'avviso del progetto');
    await U.evaluate(() => document.querySelector('.modal [data-y]').click()); await U.waitForTimeout(300);
    await U.evaluate(() => { stack[stack.length - 1].querySelector('[data-call]').click(); stack[stack.length - 1].querySelector('#csv').click(); }); await U.waitForTimeout(400);
    eq((await get('pb')).stato, 'Funzionante', 'collaudo finale');
    // intervento «Batteria» (anche dettato) e «Riparazione»
    await clean(); await U.evaluate(async () => { const d = devices.find(x => x.id === 'pb'); d.stato = 'Da riparare'; d.batt_stato = 'Assente'; await saveDev(d); openIntervento(d); });
    await U.waitForTimeout(250); await U.evaluate(() => { const pg = stack[stack.length - 1]; pg.querySelector('#i_tipo').value = 'Riparazione'; pg.querySelector('#i_save').click(); }); await U.waitForTimeout(400);
    eq((await get('pb')).stato, 'Da testare', 'riparazione registrata');
    await clean(); await U.evaluate(() => openIntervento(devices.find(x => x.id === 'pb')));
    await U.waitForTimeout(250); await U.evaluate(() => { const pg = stack[stack.length - 1]; pg.querySelector('#i_tipo').value = 'Batteria'; pg.querySelector('#i_save').click(); }); await U.waitForTimeout(400);
    eq((await get('pb')).batt_stato, 'Nuova', 'batteria cambiata con un intervento');
    // ricambio batteria montato dal magazzino
    await clean(); await U.evaluate(async () => { const d = devices.find(x => x.id === 'pb'); d.batt_stato = 'Morta'; d.stato = 'Da riparare'; await saveDev(d); openMount(devices.find(x => x.id === 'bt')); });
    await U.waitForTimeout(250); await U.evaluate(() => stack[stack.length - 1].querySelector('[data-m2="pb"]').click()); await U.waitForSelector('.modal [data-y]'); await U.evaluate(() => document.querySelector('.modal [data-y]').click()); await U.waitForTimeout(500);
    d = await get('pb'); eq([d.batt_stato, d.stato, (await get('bt')).montato_su], ['Nuova', 'Da testare', 'pb'], 'batteria montata');
    // esemplari: il collaudo tocca solo il suo
    await coll('gb', [['Si accende', 'ok'], ['Batteria', 'ko', 'dura pochi minuti']], { es: 'g2' });
    d = await get('gb'); eq(d.istanze.map(u => [u.stato, u.batt_stato]), [['Funzionante', 'Buona'], ['Funzionante', 'Tampona ma non regge']], 'esemplare n. 2');
    // blocco iCloud: resta finché la voce del blocco non è ✓
    await coll('ip', [['Blocco attivazione assente', 'na']], { all: true });
    eq((await get('ip')).stato, 'Blocco iCloud', 'blocco ancora attivo');
    await coll('ip', [['Blocco attivazione assente', 'ok']], { all: true });
    eq((await get('ip')).stato, 'Funzionante', 'sbloccato e funzionante');
    // giro di manutenzione: fuori chi non funziona o è fuori casa
    eq(await U.evaluate(() => ['nf', 'pr', 'pb'].map(id => manTargets(devices.find(x => x.id === id)).length)), [0, 0, 1], 'giro');
    await clean(); await U.evaluate(() => openDetail('pr')); await U.waitForTimeout(300);
    ok(/Fuori dal giro: in esposizione/.test(await U.evaluate(() => stack[stack.length - 1].innerText)), 'motivo nella scheda');
    // accessori «Va con»: seguono l'oggetto se stavano con lui
    await clean(); await U.evaluate(() => openForm(devices.find(x => x.id === 'pb'))); await U.waitForTimeout(300);
    await U.evaluate(() => { const f = document.querySelector('#f'); f.luogo.value = 'Vetrina'; document.querySelector('[data-save]').click(); }); await U.waitForTimeout(800);
    eq([(await get('pb')).luogo, (await get('pbal')).luogo, (await get('pbx')).luogo], ['Vetrina', 'Vetrina', 'Cantina'], 'accessori collegati');
    ok(/1 accessorio spostato con lui/.test(await U.evaluate(() => document.querySelector('#toast').innerText)), 'avviso accessori');
    // inventario: ritrovato → via #Da cercare
    eq(await U.evaluate(() => { const d = devices.find(x => x.id === 'cr'); return [foundTag(d), d.tags]; }), [true, []], 'etichetta tolta');
    // wishlist «Preso!»: le etichette dell'annuncio passano nella scheda
    await clean(); await U.evaluate(async () => { await saveDev({ id: 'w1', nome: 'iBook G3', tipologia: 'Portatile', wish: true, creato: Date.now(), annunci: [{ id: 'a1', sito: 'Subito', prezzo: '60', etichette: ['Da testare', 'Batteria da cambiare', 'Con scatola', 'Graffi'] }] }); render(); openDetail('w1'); });
    await U.waitForTimeout(300); await U.evaluate(() => document.querySelector('.page.det [data-got]').click()); await U.waitForSelector('.modal [data-y]'); await U.evaluate(() => document.querySelector('.modal [data-y]').click()); await U.waitForTimeout(800);
    d = await get('w1'); eq([d.wish, d.stato, d.batt_stato, d.scatola, d.condizione, d.acq_prezzo], [false, 'Da testare', 'Tampona ma non regge', 'Parziale', 'Graffi', '60'], 'oggetto preso');
    await U.close();
  });

  await test('2.37: Statistiche e curiosità: menu raggruppato, grafico a barre per oggetto, primati e curiosità (oltre 200 sulla collezione vera)', async () => {
    const U = await phone('T237'); await U.waitForTimeout(1000);
    const top = f => U.evaluate(f => new Function('t', 'return (' + f + ')(t)')(stack[stack.length - 1]), String(f));
    await seed(U, JSON.parse(fs.readFileSync(path.join(ROOT, 'collezione.json'))).devices);
    await U.evaluate(() => openMenu()); await U.waitForTimeout(300);
    eq(await U.evaluate(() => ['insights', 'stats', 'wrap', 'gaps', 'duel', 'grow', 'guess'].map(k => !!document.querySelector(`.page [data-m="${k}"]`))), [true, false, false, false, false, false, false], 'nel menu una sola voce al posto di statistiche, Wrapped, linee, sfida, crescita e gioco');
    await U.click('[data-m="insights"]'); await U.waitForTimeout(500);
    eq(await top(t => t.querySelector('h2').textContent), 'Statistiche e curiosità', 'si apre la pagina');
    eq(await top(t => [...t.querySelectorAll('.sec-t')].map(x => x.textContent)), ['Primati e curiosità', 'Grafici', 'Altre statistiche'], 'tre sezioni');
    const n = await U.evaluate(() => funCards().length);
    ok(n >= 200 && n <= 400, `schede di primati e curiosità sulla collezione: ${n}`);
    ok(await U.evaluate(() => FUN_FACTS.length >= 150), 'curiosità scritte a mano');
    eq(await top(t => [t.querySelectorAll('.fdeck .fcard').length, /\d+$/.exec(t.querySelector('[data-ins="all"]').textContent)[0]]), [14, String(n)], 'una manciata di schede a caso e il totale');
    ok(await U.evaluate(() => { const C = funCards(); return new Set(C.map(c => c.k)).size >= 5 && C.filter(c => c.k === 'fact').every(c => c.d && !c.d.wish) && C.every(c => c.t && c.x && !/undefined|NaN|null/.test(c.t + c.x)); }), 'tipi diversi, curiosità legate a un tuo pezzo, nessun testo rotto');
    const before = await top(t => t.querySelector('.fdeck').textContent);
    await U.click('[data-ins="shuffle"]'); await U.waitForTimeout(200);
    ok(await top(t => t.querySelector('.fdeck').textContent) !== before, 'Mescola cambia le schede');
    // grafico della RAM: barre in ordine, la più lunga al 100%, lunghezze in proporzione
    const ram = await top(t => [...t.querySelectorAll('.stb-r')].map(r => [r.dataset.go, parseFloat(r.style.getPropertyValue('--w'))]));
    const vals = await U.evaluate(ids => ids.map(id => ST_MET[0][3](devices.find(d => d.id === id))), ram.map(r => r[0]));
    ok(ram.length > 20 && ram[0][1] === 100, 'barre della RAM per ogni oggetto, la prima piena');
    ok(vals.every((v, i) => !i || v <= vals[i - 1]), 'dalla più grande alla più piccola');
    ok(ram.every(([, w], i) => Math.abs(w - Math.max(.6, vals[i] / vals[0] * 100)) < .01), 'lunghezza in proporzione alla RAM');
    eq(await top(t => [t.querySelector('.stb-r .stb-v').textContent, t.querySelectorAll('.stk > div').length]), [await U.evaluate(v => fmRam(v), vals[0]), 3], 'valore in cima alla barra e i tre riquadri');
    await U.click('[data-stm="kg"]'); await U.waitForTimeout(200);
    ok(await top(t => t.querySelector('[data-stm="kg"]').classList.contains('on') && /kg|g$/.test(t.querySelector('.stb-r .stb-v').textContent)), 'si cambia misura: il peso');
    eq(await U.evaluate(() => [stKg({ peso: '4.8 oz. (135 g)' }), Math.round(stKg({ peso: '1.74 ounces' }) * 1000), stKg({ peso: '1,27&nbsp;kg (2.8 lb)' }), Math.round(stKg({ peso: '0.98 lbs.' }) * 1000)]), [.135, 49, 1.27, 445], 'pesi in grammi, chili, once e libbre');
    eq(await U.evaluate(() => [ST_MET[4][3]({ display: 'TFT a 65.144 colori, 2,1 pollici, 176 x 208 pixel' }), ST_MET[2][3]({ cpu: 'VIA C7-M ULV (1.0, 1.2 and 1.6&nbsp;GHz)' })]), [2.1, 1600], 'virgole e spazi speciali nei dati importati');
    eq(await U.evaluate(() => LS.get('rd_stmet')), 'kg', 'la misura scelta resta');
    await U.evaluate(() => stack[stack.length - 1].querySelector('.stb-r').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await U.waitForTimeout(400);
    ok(await top(t => t.classList.contains('det')), 'tocco su una barra: si apre la scheda');
    await U.evaluate(() => history.back()); await U.waitForTimeout(400);
    await U.click('[data-ins="all"]'); await U.waitForTimeout(400);
    eq(await top(t => [t.querySelector('h2').textContent, t.querySelectorAll('#fal .fcard').length]), ['Primati e curiosità', n], 'tutte le curiosità in un elenco');
    await U.click('[data-fk="rec"]'); await U.waitForTimeout(200);
    ok(await top(t => { const c = [...t.querySelectorAll('#fal .fcard')]; return c.length > 10 && c.every(x => x.classList.contains('k-rec')); }), 'filtro per tipo: solo i primati');
    await U.evaluate(() => stack[stack.length - 1].querySelector('#fal .fdev').click()); await U.waitForTimeout(400);
    ok(await top(t => t.classList.contains('det')), 'dalla curiosità si apre il pezzo');
    await U.evaluate(() => { history.back(); }); await U.waitForTimeout(300); await U.evaluate(() => { history.back(); }); await U.waitForTimeout(400);
    await U.click('[data-ins="stats"]'); await U.waitForTimeout(400);
    ok(await top(t => /Statistiche/.test(t.querySelector('h2').textContent) && t.querySelector('h2').textContent !== 'Statistiche e curiosità'), 'da qui si aprono le altre statistiche');
    await U.context().close();
  });

  await test('2.38: «Conviene?» — checklist Sì/No che sposta la stima, stime salvate e sincronizzate, annuncio condiviso', async () => {
    const res = { marca: 'Apple', nome: 'iPhone 6', modello: 'A1586', anno: 2014, tipologia: 'Smartphone', titolo: 'iPhone 6 32GB grigio', prezzo: 25, spedizione: 0, sito: 'Vinted', min: 20, tipico: 28, max: 40, buono: 30, ricambi: 8,
      giudizio: 'buono', motivo: 'Sotto il tipico.', offerta: 22, problemi: ['Touch disease'], domande: ['Ha mai cambiato la batteria?'],
      verifiche: [{ d: 'Si accende e funziona?', g: 'generale', no: 0, ko: true }, { d: 'Senza blocco iCloud?', g: 'generale', ko: true, a: 'si' }, { d: 'Il display è integro, senza crepe?', g: 'generale', no: 33 },
        { d: 'Con la scatola originale?', g: 'generale', si: 10 }, { d: 'Il touch risponde bene in alto?', g: 'modello', no: 40 }] };
    const U = await phone('T238'), calls = [];
    await U.context().route('https://r.jina.ai/**', r => r.abort());
    await U.context().route('https://generativelanguage.googleapis.com/**', r => {
      const q = r.request(), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      if (new URL(q.url()).pathname.endsWith('/models')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ models: [{ name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] }] }) });
      calls.push(JSON.parse(q.postData()));
      return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(res) }] } }] }) });
    });
    await U.waitForTimeout(1000);
    await U.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); toastHide(true); LS.set('rd_gem', { key: 'AIzaTEST' }); });
    eq(await U.evaluate(() => buyNormChecks(['Prova i tasti', { domanda: 'Schermo ok?', g: 'specifico del modello', no: '35%', a: 'Sì' }, { d: 'Scatola?', si: 200, ko: 'no' }, { d: '' }, 7])),
      [{ d: 'Prova i tasti', g: 'generale', no: 0, si: 0, ko: false, a: '' }, { d: 'Schermo ok?', g: 'modello', no: 35, si: 0, ko: false, a: 'si' }, { d: 'Scatola?', g: 'generale', no: 0, si: 60, ko: false, a: '' }], 'verifiche ripulite');
    eq(await U.evaluate(() => [buyKind({ tipologia: 'Portatile' }), buyKind({ nome: 'iPod classic' }), buyKind({ nome: 'Game Boy Advance SP' }), buyKind({ nome: 'iPhone 4' }), buyChecks({ tipologia: 'Portatile', tipico: 100, verifiche: [] }).length, buyChecks({ tipologia: 'Portatile', tipico: 100, verifiche: [] })[0].ko, buyChecks({}).length]),
      ['pc', 'musica', 'console', 'tel', 9, true, 0], 'senza le verifiche di Gemini c\'è una checklist generale per tipo');
    // un articolo condiviso da Vinted: si sceglie «Conviene?»
    await U.evaluate(() => openShared({ files: [], meta: { title: '', text: 'Guarda questo articolo su Vinted: https://www.vinted.it/items/1-iphone', url: '' } }));
    await U.waitForSelector('[data-sa="buy"]');
    ok(await U.evaluate(() => stack[stack.length - 1].querySelector('h2').textContent === 'Ricevuto un annuncio' && /Vinted/.test(stack[stack.length - 1].textContent) && !!document.querySelector('[data-sa="wish"]')), 'scelta tra stima e wishlist');
    await U.click('[data-sa="buy"]'); await U.waitForSelector('.bq', { timeout: 15000 });
    const pr = calls[0].contents[0].parts.map(x => x.text || '').join('');
    ok(/https:\/\/www\.vinted\.it\/items\/1-iphone/.test(pr) && /"verifiche"/.test(pr) && /"buono"/.test(pr) && /"ricambi"/.test(pr), 'a Gemini vanno il link e la richiesta della checklist con i pesi');
    const view = () => U.evaluate(() => { const t = stack[stack.length - 1]; return { sum: t.querySelector('.bsum b').textContent, ver: (t.querySelector('.bsum em') || {}).textContent || '', pill: t.querySelector('.buyg em').textContent, off: (t.querySelector('.buyoff b') || {}).textContent || '', est: t.querySelector('.buyest').textContent, mot: t.querySelector('.buyv > p').textContent }; });
    const tap = (i, a) => U.evaluate(([i, a]) => stack[stack.length - 1].querySelector(`.bq[data-q="${i}"] [data-qa="${a}"]`).click(), [i, a]);
    eq(await U.evaluate(() => [stack.length, [...document.querySelectorAll('.bqg')].map(x => x.textContent), document.querySelectorAll('.bq').length, /risposta dall’annuncio/.test(document.querySelector('.bq[data-q="1"]').textContent), document.querySelector('.bq[data-q="1"] [data-qa="si"]').getAttribute('aria-pressed'), /se no −€ 10/.test(document.querySelector('.bq[data-q="2"]').textContent), /se sì \+€ 3/.test(document.querySelector('.bq[data-q="3"]').textContent), /solo per ricambi/.test(document.querySelector('.bq[data-q="0"]').textContent)]),
      [1, ['Generali', 'Di questo modello'], 5, true, 'true', true, true, true], 'checklist divisa in generali e del modello, con quanto pesa ogni No e la risposta già letta nell\'annuncio');
    let v = await view();
    eq([v.sum, v.pill, v.ver], ['€ 30', '👍 Buon prezzo', '👍 Buon prezzo'], 'all\'inizio vale come in buone condizioni');
    await tap(2, 'no'); v = await view();
    eq([v.sum, v.pill, v.off, /Vale circa € 20 € 30/.test(v.est), v.mot], ['€ 20', '💸 Caro', '€ 16', true, 'Con le risposte della checklist vale circa € 20: chiedono € 5 in più.'], 'display rotto: da 30 a 20 euro, il giudizio diventa «Caro» e l\'offerta scende');
    await tap(3, 'si'); v = await view(); eq(v.sum, '€ 23', 'con la scatola sale (+10% della base)');
    await tap(0, 'no'); v = await view(); eq([v.sum, /solo per ricambi/.test(v.est)], ['€ 8', true], 'non si accende: vale solo per i ricambi');
    await tap(0, 'no'); v = await view(); eq(v.sum, '€ 23', 'toccando di nuovo la stessa risposta si toglie');
    eq(await U.evaluate(() => buyRecent()[0].ans), { 2: 'no', 3: 'si' }, 'le risposte restano nell\'analisi');
    // salvare la stima
    await U.click('[data-ba="save"]'); await U.waitForTimeout(200);
    eq(await U.evaluate(() => [stimeLive().length, stimeLive()[0].ans, '_blob' in stimeLive()[0], !!document.querySelector('.buysv'), !document.querySelector('[data-ba="save"]')]), [1, { 2: 'no', 3: 'si' }, false, true, true], 'stima salvata con le risposte');
    await U.evaluate(() => goBase(() => openBuy())); await U.waitForSelector('[data-bs]');
    eq(await U.evaluate(() => [[...stack[0].querySelectorAll('.sec-t')].map(x => x.textContent).filter(t => /Stime|Recenti/.test(t)), /vale € 23/.test(stack[0].querySelector('[data-bs]').textContent), stack[0].querySelectorAll('[data-br]').length]), [['⭐ Stime salvate · 1'], true, 0], 'in «Conviene?» le stime salvate, senza doppioni tra le recenti');
    await U.click('[data-bs]'); await U.waitForSelector('.bq');
    eq(await U.evaluate(() => [stack[stack.length - 1].querySelector('.bq[data-q="2"] [data-qa="no"]').getAttribute('aria-pressed'), stack[stack.length - 1].querySelector('.bsum b').textContent]), ['true', '€ 23'], 'riaperta, la stima ha ancora le risposte');
    const mt0 = await U.evaluate(() => stimeLive()[0].mt);
    await U.waitForTimeout(20); await tap(2, 'si');
    eq(await U.evaluate(mt0 => [stimeLive()[0].ans[2], stimeLive()[0].mt > mt0, stack[stack.length - 1].querySelector('.bsum b').textContent], mt0), ['si', true, '€ 33'], 'cambiare una risposta aggiorna la stima salvata');
    // wishlist: la checklist finisce nelle note e l'offerta nel budget
    await tap(2, 'no'); await U.click('[data-ba="new"]'); await U.waitForSelector('#f [name=nome]');
    eq(await U.evaluate(() => [(document.querySelector('#f [name=w_budget]') || {}).value, /Checklist: ✓ Senza blocco iCloud\?; ✗ Il display è integro, senza crepe\?; ✓ Con la scatola originale\?/.test(document.querySelector('#f [name=w_note]').value), /Da controllare: Si accende e funziona\?; Il touch risponde bene in alto\?/.test(document.querySelector('#f [name=w_note]').value)]),
      ['18', true, true], 'nuovo desiderio con la stima della checklist');
    // sincronizzazione con GitHub e tra telefoni
    await U.evaluate(async () => { goBase(); LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }); await ghSync(true); });
    const rem = JSON.parse(ghFiles().get('collezione.json').toString());
    eq([(rem.stime || []).length, rem.stime[0].r.nome, rem.stime[0].ans], [1, 'iPhone 6', { 2: 'no', 3: 'si' }], 'le stime salvate viaggiano su GitHub');
    eq(await U.evaluate(() => { const id = stimeLive()[0].id, mt = stimeLive()[0].mt; const a = stimeMerge([{ id, mt: mt - 5, del: true }]), b = stimeLive().length; const c = stimeMerge([{ id, mt: mt + 5, del: true }]); return [a, b, c, stimeLive().length]; }), [false, 1, true, 0], 'da un altro telefono: vince la modifica più recente, anche l\'eliminazione');
    eq(await U.evaluate(() => { const j = JSON.parse(exportJSON()); return [Array.isArray(j.stime), j.stime.length]; }), [true, 1], 'stime anche nel backup (con l\'eliminazione)');
    // dalla scelta si può anche mettere l'annuncio in wishlist come prima
    await U.evaluate(() => openShared({ files: [], meta: { title: '', text: 'Guarda: https://www.vinted.it/items/2-ipod', url: '' } })); await U.waitForSelector('[data-sa="wish"]');
    await U.click('[data-sa="wish"]'); await U.waitForTimeout(400);
    ok(await U.evaluate(() => stack[stack.length - 1].querySelector('h2').textContent === 'Annuncio' && stack.length === 1), '«Aggiungi alla wishlist» apre la lettura dell\'annuncio al posto della scelta');
    await U.context().close();
  });

  await test('2.39: RDDC Wrapped — scelta tra tre stili (Classico, Completo, Show con battute) e musica dalla cartella musica/', async () => {
    ghSeed({ 'musica/Primo_brano@1.wav': wav(5, 440), 'musica/Secondo brano.wav': wav(5, 660), 'musica/LEGGIMI.md': Buffer.from('# musica') });
    const U = await phone('W39'); await U.waitForTimeout(1000);
    await U.evaluate(async () => { const mk = (id, o) => saveDev({ id, tipologia: 'Portatile', creato: Date.now(), ...o });
      await mk('a1', { nome: 'iBook G3', marca: 'Apple', anno: '1999', acq_anno: '2025', acq_mese: 'ottobre', acq_prezzo: '40', valore: '120', colore: 'Mandarino', colore_hex: '#ff8a00', peso: '3,0 kg', stato: 'Funzionante', scatola: 'Sì', luogo: 'Casa', manutenzioni: [{ data: '2025-03-01', tipo: 'on' }, { data: '2025-03-01', tipo: 'charge' }, { data: '2025-04-01', tipo: 'on' }, { data: '2025-05-01', tipo: 'ko' }] });
      await mk('a2', { nome: 'PowerBook G4', marca: 'Apple', anno: '2003', acq_anno: '2025', acq_mese: '10', acq_prezzo: '70', valore: '500', colore: 'Argento', colore_hex: '#c0c0c0', peso: '2400 g', stato: 'Funzionante', luogo: 'Casa' });
      await mk('a3', { nome: 'Game Boy', marca: 'Nintendo', anno: '1989', tipologia: 'Console', acq_anno: '2025', acq_mese: 'marzo', acq_prezzo: '30', valore: '25', colore: 'Grigio', colore_hex: '#9a9a9a', peso: '220 g', stato: 'Da riparare', luogo: 'Ufficio', interventi: [{ data: '2025-05-02', tipo: 'Pulizia', costo: '12' }] });
      await mk('a4', { nome: 'Nokia 3310', marca: 'Nokia', anno: '2000', tipologia: 'Cellulare', acq_anno: '2025', acq_prezzo: '0', valore: '30', luogo: 'Casa' });
      await mk('a5', { nome: 'Vecchio', marca: 'Apple', anno: '1984', acq_anno: '2024' });
      LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }); render(); });
    eq(await U.evaluate(() => [musTitle('Primo_brano@1m05.mp3'), musFrom('Primo_brano@1m05.mp3'), musFrom('Brano@45.m4a'), musTitle('Brano@45.m4a'), musFrom('Senza.mp3')]), ['Primo brano', 65, 45, 'Brano', 0], 'nome del brano e secondo di partenza dal nome del file');
    const D = await U.evaluate(() => { const D = wrapData(2025), P = wrPersona(D); return [D.prevN, D.best, D.months[9], D.months[2], D.mesi, D.types[0].join(), D.brands[0].join(), D.colors.length, D.priciest.nome, D.cheapest.nome, D.free, Math.round(D.kg * 10) / 10, D.works, D.fix, D.boxed, D.places[0].join(), D.care.d.nome, D.care.n, D.ko, D.interCost, D.topVal[0].nome, P[2]]; });
    eq(D, [1, true, 2, 1, 3, 'Portatile,2', 'Apple,2', 3, 'PowerBook G4', 'Game Boy', 1, 5.6, 2, 1, 1, 'Casa,3', 'iBook G3', 3, 1, 12, 'PowerBook G4', "Il Cacciatore d'affari"], 'numeri in più: confronto, mesi, tipi, marche, colori, prezzi, peso, stato, luoghi, il più coccolato, tipo di collezionista');
    const K = await U.evaluate(() => ['classico', 'completo', 'show'].map(st => wrapSlides(wrapData(2025), st).map(s => s.k).join()));
    eq(K[0], 'intro,mosaic,money,deal,old,dec,brand,man,lab,end', 'Classico: le storie di sempre');
    eq(K[1], 'intro,vs,mosaic,months,types,money,prices,top3,deal,old,age,dec,brand,brands,colors,weight,state,places,man,care,lab,end', 'Completo: tutte le schermate in più');
    eq(K[2], 'tq,intro,tq,vs,mosaic,tq,money,tq,deal,tq,old,tq,dec,tq,brand,tq,man,tq,lab,tq,persona,tq,end', 'Show: una battuta prima di ogni risultato e il tipo di collezionista');
    await U.evaluate(() => openWrapped(2025)); await U.waitForSelector('.wr-s.s-pick');
    eq(await U.evaluate(() => [...document.querySelectorAll('.s-pick [data-ws]')].map(b => b.dataset.ws + ':' + /\d+ storie/.test(b.textContent)).join()), 'classico:true,completo:true,show:true', 'si sceglie tra tre stili');
    await U.waitForSelector('.wr-snd:not([hidden])', { timeout: 5000 });
    eq(await U.evaluate(() => musList().map(t => t.n).join('|')), 'Primo_brano@1.wav|Secondo brano.wav', 'brani della cartella musica/ (solo file audio)');
    await U.click('.s-pick [data-ws="show"]'); await U.waitForSelector('.wr-s.s-tq');
    ok(await U.evaluate(() => WR_TQ.intro(wrapData(2025)).includes(document.querySelector('.s-tq:not(.out) .wr-tq').textContent)), 'Show: si parte con una battuta');
    await U.waitForFunction(() => MUS.track && !MUS.ch[MUS.cur].a.paused && MUS.ch[MUS.cur].a.currentTime > 0, null, { timeout: 8000 });
    const m1 = await U.evaluate(async () => { const c = MUS.ch[MUS.cur]; await new Promise(r => setTimeout(r, 600)); return [MUS.track.n, musFrom(MUS.track.n) ? c.a.currentTime >= 1 : true, document.querySelector('.wr-np').textContent, (await (await caches.open('rddc-musica')).keys()).length >= 1, LS.get('rd_mus').items.length]; });
    ok(/Primo_brano@1\.wav|Secondo brano\.wav/.test(m1[0]) && m1[1] && m1[2] === '♫ ' + (m1[0].startsWith('Primo') ? 'Primo brano' : 'Secondo brano') && m1[3] && m1[4] === 2, 'la musica parte col tocco sullo stile, dal secondo indicato, con il titolo; il brano resta in cache: ' + JSON.stringify(m1));
    const tap = x => U.evaluate(x => { const r = document.querySelector('.wr-st'), o = { clientX: innerWidth * x, clientY: 400, bubbles: true, pointerId: 1 }; r.dispatchEvent(new PointerEvent('pointerdown', o)); r.dispatchEvent(new PointerEvent('pointerup', o)); }, x);
    await tap(.8); await U.waitForTimeout(500);
    ok(await U.evaluate(() => !!document.querySelector('.wr-s.s-intro:not(.out) .wr-quip') && document.querySelector('.wr').classList.contains('show')), 'dopo la battuta il risultato, con il commento');
    await U.click('.wr-snd'); await U.waitForTimeout(1200);
    eq(await U.evaluate(() => [LS.get('rd_wr_mus'), MUS.on, MUS.ch.every(c => c.a.paused), document.querySelector('.wr-snd').textContent]), [false, false, true, '🔇'], 'si spegne la musica (e resta spenta)');
    await U.click('.wr-snd'); await U.waitForFunction(() => MUS.on && MUS.track && !MUS.ch[MUS.cur].a.paused, null, { timeout: 8000 });
    for (let k = 0; k < 30; k++) { await tap(.8); await U.waitForTimeout(60); }
    await U.waitForSelector('.wr-s.s-end:not(.out)');
    eq(await U.evaluate(() => [[...document.querySelectorAll('.s-end:not(.out) [data-ws]')].map(b => b.dataset.ws).join(), !!document.querySelector('.s-end:not(.out) .wr-pc')]), ['classico,completo', true], 'alla fine: gli altri stili e il tipo di collezionista nella carta');
    const sha0 = await U.evaluate(() => MUS.track.sha);
    await U.click('.s-end:not(.out) [data-ws="completo"]'); await U.waitForSelector('.wr-s.s-intro:not(.out)');
    eq(await U.evaluate(sha0 => [document.querySelectorAll('.wr-pb i').length, document.querySelector('.wr').classList.contains('show'), MUS.track && MUS.track.sha === sha0, LS.get('rd_wr_style')], sha0), [22, false, true, 'completo'], 'cambio di stile: storie di «Completo», la musica continua');
    await U.evaluate(() => history.back()); await U.waitForTimeout(1400);
    eq(await U.evaluate(() => [MUS.on, MUS.ch.every(c => c.a.paused)]), [false, true], 'chiudendo, la musica sfuma e si ferma');
    await U.evaluate(() => openWrapped(2025)); await U.waitForSelector('.wr-s.s-pick');
    eq(await U.evaluate(() => document.querySelector('.s-pick .wr-opt.on').dataset.ws), 'completo', 'ricorda l\'ultimo stile');
    await U.click('.s-pick [data-wy="2024"]'); await U.waitForTimeout(700);
    eq(await U.evaluate(() => document.querySelector('.s-pick:not(.out) .wr-y').textContent), '2024', 'si cambia anno dalla scelta');
    await U.evaluate(() => history.back()); await U.waitForTimeout(400);
    ghSeed({ 'musica/Primo_brano@1.wav': null, 'musica/Secondo brano.wav': null, 'musica/LEGGIMI.md': null });
    await U.context().close();
  });

  await test('2.40: musica del Wrapped — niente lettore senza brani, brani caricati, spostati e tolti dall\'app, titolo nei comandi di sistema', async () => {
    const U = await phone('M40'); await U.waitForTimeout(1000);
    await U.evaluate(async () => { await saveDev({ id: 'm1', nome: 'iBook G3', marca: 'Apple', tipologia: 'Portatile', anno: '1999', acq_anno: '2025', creato: Date.now() }); LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }); LS.set('rd_mus', {}); render(); });
    await U.evaluate(() => openWrapped(2025)); await U.waitForSelector('.wr-s.s-pick'); await U.waitForTimeout(600);
    eq(await U.evaluate(() => [document.querySelector('.wr-mbtn').textContent, document.querySelector('.wr-snd').hidden]), ['♫ Aggiungi musica', true], 'senza brani: niente 🔊, e la voce per aggiungerli');
    await U.click('.s-pick [data-ws="classico"]'); await U.waitForSelector('.wr-s.s-intro'); await U.waitForTimeout(300);
    eq(await U.evaluate(() => [MUS.ch.length, MUS.track]), [0, null], 'senza brani l\'audio non si tocca (su iPhone nessun lettore vuoto)');
    await U.evaluate(() => history.back()); await U.waitForTimeout(500);
    await U.evaluate(() => openWrMusic()); await U.waitForSelector('.wmu-add');
    eq(await U.evaluate(() => document.querySelector('.wmu-0').textContent), 'Nessun brano', 'pagina vuota');
    await U.setInputFiles('.wmu input[type=file]', [{ name: 'Mio brano.wav', mimeType: 'audio/wav', buffer: wav(6, 523) }, { name: 'appunti.txt', mimeType: 'text/plain', buffer: Buffer.from('no') }]);
    await U.waitForSelector('.wmu-r[data-n="Mio brano.wav"]', { timeout: 8000 });
    const up = await U.evaluate(async () => [musList().map(t => t.n).join(), (await (await caches.open('rddc-musica')).keys()).length]);
    eq([up, ghFiles().has('musica/Mio brano.wav'), ghFiles().get('musica/Mio brano.wav').length, [...ghFiles().keys()].some(k => /appunti/.test(k))], [['Mio brano.wav', 1], true, 44 + 6 * 8000 * 2, false], 'brano caricato nel repository (cartella musica/) e già nella cache; il file non audio è scartato');
    await U.fill('.wmu-r .wmu-at input', '0:02'); await U.dispatchEvent('.wmu-r .wmu-at input', 'change');
    await U.waitForSelector('.wmu-r[data-n="Mio brano@2.wav"]', { timeout: 8000 });
    eq([ghFiles().has('musica/Mio brano.wav'), ghFiles().has('musica/Mio brano@2.wav'), await U.evaluate(() => [musList()[0].n, musFrom(musList()[0].n), document.querySelector('.wmu-at input').value])], [false, true, ['Mio brano@2.wav', 2, '0:02']], 'punto di partenza: il file si rinomina con @2');
    await U.click('.wmu-r [data-mu="del"]'); await U.waitForSelector('.wmu-0', { timeout: 8000 });
    eq([ghFiles().has('musica/Mio brano@2.wav'), await U.evaluate(() => musList().length)], [false, 0], 'Togli: via dal repository');
    await U.evaluate(() => document.querySelector('#toast button, .toast button') && document.querySelector('#toast button, .toast button').click());
    await U.waitForSelector('.wmu-r[data-n="Mio brano@2.wav"]', { timeout: 8000 });
    ok(ghFiles().has('musica/Mio brano@2.wav'), 'ANNULLA lo rimette');
    await U.evaluate(() => history.back()); await U.waitForTimeout(500);
    await U.evaluate(() => openWrapped(2025)); await U.waitForSelector('.wr-s.s-pick'); await U.waitForFunction(() => document.querySelector('.wr-mbtn').textContent === '♫ 1 brano' && MUS.pre, null, { timeout: 5000 });
    await U.click('.s-pick [data-ws="show"]');
    await U.waitForFunction(() => MUS.track && !MUS.ch[MUS.cur].a.paused && MUS.ch[MUS.cur].a.currentTime >= 2, null, { timeout: 8000 });
    eq(await U.evaluate(() => [MUS.track.n, MUS.ch[MUS.cur].a.src.startsWith('blob:'), MUS.pre, navigator.mediaSession.metadata && navigator.mediaSession.metadata.title, navigator.mediaSession.metadata && navigator.mediaSession.metadata.artist]), ['Mio brano@2.wav', true, null, 'Mio brano', 'RDDC Wrapped'], 'il brano già pronto parte nel tocco, dal secondo 2, con il titolo nei comandi di sistema');
    await U.evaluate(() => history.back()); await U.waitForTimeout(1400);
    eq(await U.evaluate(() => [MUS.on, MUS.ch.every(c => c.a.paused && !c.a.getAttribute('src')), navigator.mediaSession.metadata]), [false, true, null], 'chiudendo: musica ferma, lettore svuotato');
    ghSeed({ 'musica/Mio brano@2.wav': null });
    await U.context().close();
  });

  await test('2.40: su iPhone la musica usa l\'audio semplice (un canale, senza Web Audio) e cambia brano', async () => {
    ghSeed({ 'musica/Uno.wav': wav(4, 440), 'musica/Due.wav': wav(4, 660) });
    const U = await phone('I40', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1' }); await U.waitForTimeout(1000);
    await U.evaluate(async () => { await saveDev({ id: 'i1', nome: 'iPod', marca: 'Apple', tipologia: 'Lettore musicale', anno: '2001', acq_anno: '2025', creato: Date.now() }); LS.set('rd_gh', { repo: 'test/RDDC', token: 'TOKEN', branch: 'main' }); render(); });
    await U.evaluate(() => openWrapped(2025)); await U.waitForSelector('.wr-s.s-pick'); await U.waitForFunction(() => document.querySelector('.wr-mbtn').textContent === '♫ 2 brani' && MUS.pre, null, { timeout: 5000 });
    await U.click('.s-pick [data-ws="classico"]');
    await U.waitForFunction(() => MUS.track && !MUS.ch[0].a.paused && MUS.ch[0].a.currentTime > 0, null, { timeout: 8000 });
    const a = await U.evaluate(() => [IOS_AUDIO, MUS.web, MUS.ctx, MUS.ch.length, MUS.ch[0].g, MUS.track.n]);
    eq(a.slice(0, 5), [true, false, null, 1, null], 'iPhone: niente Web Audio, un canale solo');
    await U.evaluate(() => musNext()); await U.waitForFunction(n => MUS.track && MUS.track.n !== n && !MUS.ch[0].a.paused, a[5], { timeout: 8000 });
    ok(await U.evaluate(() => MUS.ch.length === 1 && MUS.ch[0].a.currentTime >= 0), 'cambio brano sullo stesso lettore');
    await U.evaluate(() => history.back()); await U.waitForTimeout(500);
    eq(await U.evaluate(() => [MUS.on, MUS.ch[0].a.paused, !!MUS.ch[0].a.getAttribute('src')]), [false, true, false], 'chiudendo si ferma subito e il lettore si svuota');
    ghSeed({ 'musica/Uno.wav': null, 'musica/Due.wav': null });
    await U.context().close();
  });

  /* 2.41: Gemini simulato con le funzioni: risponde con functionCall secondo l'ultimo messaggio, poi con testo */
  const agRoute = (ctx, calls, plan) => ctx.route('https://generativelanguage.googleapis.com/**', r => {
    const q = r.request(), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    if (new URL(q.url()).pathname.endsWith('/models')) return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ models: ['gemini-3.5-flash', 'gemini-2.5-flash'].map(m => ({ name: 'models/' + m, supportedGenerationMethods: ['generateContent'] })) }) });
    const body = JSON.parse(q.postData()), model = (q.url().match(/models\/([^:]+):/) || [])[1]; calls.push({ model, body });
    const out = plan(body, model);
    if (out.status) return r.fulfill({ status: out.status, headers: H, body: JSON.stringify(out.body) });
    return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: out } }] }) });
  });
  const agLast = b => { const c = b.contents[b.contents.length - 1]; return { fr: c.parts.filter(p => p.functionResponse).map(p => p.functionResponse), txt: c.parts.filter(p => p.text).map(p => p.text).join(' ') }; };
  const agAsk = async (U, t) => { const n = await U.evaluate(() => AG.log.length); await U.fill('#agin', t); await U.press('#agin', 'Enter'); await U.waitForFunction(n => AG.log.length >= n + 2 && !AG.busy, n, { timeout: 10000 }); await U.waitForTimeout(150); };

  await test('2.41: assistente — barra in basso, Gemini usa le funzioni (wishlist, ricarica, spostamento tra luoghi, domanda) e Annulla rimette tutto', async () => {
    const U = await phone('A41'), calls = [];
    await agRoute(U.context(), calls, (b) => {
      const { fr, txt } = agLast(b);
      if (fr.some(f => f.name === 'leggi_schede')) return [{ text: 'Il tuo **iPod nano** ha 8 GB.' }];
      if (/wishlist/.test(txt)) return [{ functionCall: { name: 'crea_oggetti', args: { oggetti: [{ nome: 'iPod classic (5ª generazione)', marca: 'Apple', anno: 2005, tipologia: 'Lettore musicale', wishlist: true, priorita: 'Alta', budget: 60 }] } }, thoughtSignature: 'firma-1' }];
      if (/caricato/.test(txt)) return [{ functionCall: { name: 'manutenzione', args: { ids: ['i1', 'i2'], cosa: 'carica' } }, thoughtSignature: 'firma-2' }];
      if (/sposta/.test(txt)) return [{ text: 'Sposto gli iPod.' }, { functionCall: { name: 'sposta_oggetti', args: { ids: ['i1', 'i2', 'zz'], luogo: 'alex', solo_da: 'damiano' } }, thoughtSignature: 'firma-3' }];
      if (/memoria/.test(txt)) return [{ functionCall: { name: 'leggi_schede', args: { ids: ['i1'] } }, thoughtSignature: 'firma-4' }];
      return [{ text: 'Non ho capito.' }];
    });
    await U.evaluate(async () => { document.querySelectorAll('.modal').forEach(m => m.remove()); LS.set('rd_gem', { key: 'AIzaTEST' });
      for (const d of [{ id: 'i1', nome: 'iPod nano (2ª generazione)', marca: 'Apple', tipologia: 'Lettore musicale', anno: '2006', luogo: 'Damiano', storage: '8 GB', man_batt: 'Ricaricabile (da tenere carica)' },
        { id: 'i2', nome: 'iPod mini', marca: 'Apple', tipologia: 'Lettore musicale', anno: '2004', luogo: 'Damiano', man_batt: 'Ricaricabile (da tenere carica)', istanze: [{ id: 'u1', luogo: 'Damiano', stato: 'Funzionante' }, { id: 'u2', luogo: 'Alex', stato: 'Da testare' }], quantita: 2 },
        { id: 'a1', nome: 'Dock iPod', marca: 'Apple', tipologia: 'Accessorio', luogo: 'Damiano', collegato: 'i1' },
        { id: 'n1', nome: 'Nokia 3310', marca: 'Nokia', tipologia: 'Smartphone', luogo: 'Alex' }]) await saveDev(Object.assign(d, { creato: Date.now() }));
      render(); });
    await U.click('#fabAg'); await U.waitForSelector('.agw.on .ag-bar'); await U.waitForTimeout(350);
    eq(await U.evaluate(() => [AG.open, getComputedStyle(document.querySelector('#dock')).opacity, document.querySelectorAll('.ag-sug .chip').length > 2, history.state.ag]), [true, '0', true, 1], 'la barra si apre sopra il dock, con i suggerimenti');
    await agAsk(U, 'aggiungi l\'iPod classic 5G alla wishlist, budget 60');
    const w = await U.evaluate(() => devices.filter(d => /iPod classic/.test(d.nome)).map(d => [d.wish, d.w_priorita, d.w_budget, d.anno, d.tipologia]));
    eq([w, calls.length], [[[true, 'Alta', '60', '2005', 'Lettore musicale']], 1], 'in wishlist con priorità e budget, con una sola richiesta a Gemini');
    const b0 = calls[0].body;
    ok(/i1 \| iPod nano \(2ª generazione\) \| Apple \| 2006 \| Lettore musicale \| luogo Damiano/.test(b0.systemInstruction.parts[0].text) && /2 esemplari: n\.1 a Damiano Funzionante; n\.2 a Alex Da testare/.test(b0.systemInstruction.parts[0].text), 'il catalogo (con gli esemplari) è nelle istruzioni');
    eq(b0.tools[0].functionDeclarations.map(f => f.name).slice(0, 4), ['mostra_oggetti', 'leggi_schede', 'crea_oggetti', 'modifica_oggetti'], 'le funzioni sono dichiarate');
    ok(/\[Contesto: vista collezione\]/.test(b0.contents[0].parts[0].text), 'il contesto viaggia col messaggio');
    ok(await U.evaluate(() => /In wishlist: «iPod classic \(5ª generazione\)»/.test(document.querySelector('.ag-log').textContent) && !!document.querySelector('.ag-dv') && !!document.querySelector('.ag-undo')), 'riepilogo, scheda dell\'oggetto e Annulla');
    await agAsk(U, 'ho caricato gli iPod');
    const T = await U.evaluate(() => today());
    eq(await U.evaluate(() => { const a = devices.find(d => d.id === 'i1'), b = devices.find(d => d.id === 'i2'); return [a.man_charge, b.istanze.map(u => u.man_charge), (a.manutenzioni || []).map(m => m.tipo), (b.manutenzioni || []).length]; }), [T, [T, T], ['charge'], 2], '«ho caricato» = ricarica nel giro di manutenzione (anche per ogni esemplare)');
    const b1 = calls[1].body;
    eq(b1.contents.map(c => c.role + ':' + c.parts.map(p => Object.keys(p).sort().join('+')).join(',')), ['user:text', 'model:functionCall+thoughtSignature', 'user:functionResponse', 'model:text', 'user:text'], 'la conversazione prosegue con chiamate, firme e risposte delle funzioni');
    eq(b1.contents[1].parts[0].thoughtSignature, 'firma-1', 'la firma dei pensieri torna a Gemini com\'era');
    await agAsk(U, 'sposta gli iPod da damiano ad alex');
    eq(await U.evaluate(() => { const a = devices.find(d => d.id === 'i1'), b = devices.find(d => d.id === 'i2'), c = devices.find(d => d.id === 'a1'); return [a.luogo, a.spostamenti.map(s => s.da + '>' + s.a), b.istanze.map(u => u.luogo), b.istanze[1].spostamenti || [], b.luogo, c.luogo]; }),
      ['Alex', ['Damiano>Alex'], ['Alex', 'Alex'], [], 'Alex', 'Alex'], 'spostati da Damiano ad Alex (nome del luogo come già scritto), solo l\'esemplare che era lì, con lo storico; l\'accessorio collegato segue');
    eq(calls.length, 4, 'id sconosciuto: Gemini riceve l\'elenco dei mancanti e chiude lui il turno');
    eq(agLast(calls[3].body).fr[0].response.risultato.mancanti, ['zz'], 'mancanti segnalati');
    ok(await U.evaluate(() => /Sposto gli iPod/.test(document.querySelector('.ag-log').textContent) && /pezzi → Alex · 1 accessorio con loro/.test(document.querySelector('.ag-log').textContent)), 'testo di Gemini e riepilogo dello spostamento');
    const undos = await U.$$('.ag-undo'); await undos[undos.length - 1].click(); await U.waitForTimeout(400);
    eq(await U.evaluate(T => { const a = devices.find(d => d.id === 'i1'), b = devices.find(d => d.id === 'i2'), c = devices.find(d => d.id === 'a1'); return [a.luogo, (a.spostamenti || []).length, b.istanze.map(u => u.luogo), b.luogo, c.luogo, a.man_charge === T]; }, T),
      ['Damiano', 0, ['Damiano', 'Alex'], 'Damiano', 'Damiano', true], 'Annulla rimette lo spostamento com\'era (la ricarica del turno prima resta)');
    await (await U.$$('.ag-undo'))[0].click(); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [devices.some(d => /iPod classic/.test(d.nome)), document.querySelectorAll('.ag-undone').length, LS.get('rd_deleted', []).length > 0]), [false, 2, true], 'Annulla della wishlist: l\'oggetto creato sparisce (anche dal database sincronizzato)');
    const n = calls.length; await agAsk(U, 'quanta memoria ha l\'iPod nano?');
    eq([calls.length - n, await U.evaluate(() => document.querySelector('.ag-it:last-child p').innerHTML)], [2, 'Il tuo <b>iPod nano</b> ha 8 GB.'], 'domanda: Gemini legge la scheda e poi risponde');
    eq(agLast(calls[calls.length - 1].body).fr[0].response.risultato.schede[0].storage, '8 GB', 'leggi_schede manda i dati della scheda');
    await U.keyboard.press('Escape'); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [AG.open, document.querySelector('#agw').hidden]), [false, true], 'Esc chiude la barra');
    await U.keyboard.press('a'); await U.waitForSelector('.agw.on'); await U.waitForTimeout(300);
    eq(await U.evaluate(() => [AG.open, AG.log.length]), [true, 8], 'il tasto A la riapre con la conversazione');
    await U.goBack(); await U.waitForTimeout(400); ok(await U.evaluate(() => !AG.open), 'indietro la chiude');
    await U.context().close();
  });

  await test('2.41: assistente — «questo» è la scheda aperta o la selezione, foto allegata, eliminazione con conferma, cambio di modello a metà, senza chiave', async () => {
    const U = await phone('B41'), calls = []; let busy35 = false;
    await agRoute(U.context(), calls, (b, model) => {
      const { fr, txt } = agLast(b);
      if (busy35 && model === 'gemini-3.5-flash') return { status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 10', details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', quotaValue: '10' }] }, { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '30s' }] } } };
      if (fr.some(f => f.name === 'leggi_schede')) return [{ text: 'È un Nokia del 2000.' }];
      if (/elimina/.test(txt)) return [{ functionCall: { name: 'elimina_oggetti', args: { ids: [(txt.match(/id (\w+)\)/) || [])[1]] } } }];
      if (/foto/i.test(txt)) return [{ functionCall: { name: 'crea_oggetti', args: { oggetti: [{ nome: 'Game Boy Color', marca: 'Nintendo', tipologia: 'Console', wishlist: false, luogo: 'Uni', raccolte: ['console'], stato: 'Funzionante', foto: 1 }] } }, thoughtSignature: 'f-1' }];
      if (/raccolta/.test(txt)) return [{ functionCall: { name: 'raccolte_etichette', args: { ids: (txt.match(/selezionati \(\d+\): (.*?)\]/)[1].match(/id (\w+)/g) || []).map(x => x.slice(3)), aggiungi_raccolte: ['nokia'], aggiungi_etichette: ['#Raro'] } } }];
      if (/anno/.test(txt)) { busy35 = true; return [{ functionCall: { name: 'leggi_schede', args: { ids: ['n1'] } }, thoughtSignature: 'f-35' }]; }
      return [{ text: 'Ok.' }];
    });
    await U.evaluate(async () => { document.querySelectorAll('.modal').forEach(m => m.remove()); LS.set('rd_gem', { key: 'AIzaTEST' });
      for (const d of [{ id: 'n1', nome: 'Nokia 3310', marca: 'Nokia', tipologia: 'Smartphone', anno: '2000', luogo: 'Alex', raccolta: ['Nokia'] }, { id: 'n2', nome: 'Nokia 8210', marca: 'Nokia', tipologia: 'Smartphone', anno: '1999', luogo: 'Alex' }, { id: 'n3', nome: 'Nokia 3210', marca: 'Nokia', tipologia: 'Smartphone', anno: '1999' }]) await saveDev(Object.assign(d, { creato: Date.now() }));
      render(); });
    await U.evaluate(() => openDetail('n3')); await U.waitForSelector('.det .hbag'); await U.waitForTimeout(500);
    await U.click('.det .hbag'); await U.waitForSelector('.agw.on');
    await U.fill('#agin', 'elimina questo'); await U.press('#agin', 'Enter');
    await U.waitForSelector('.modal .btn:not(.sec)'); ok(/Eliminare «Nokia 3210»/.test(await U.textContent('.modal p')), 'eliminare chiede conferma, sopra la barra');
    ok(/scheda aperta: Nokia 3210 \(id n3\)/.test(calls[0].body.contents[0].parts[0].text), '«questo» è la scheda aperta');
    await U.click('.modal .btn:not(.sec)'); await U.waitForFunction(() => !AG.busy && !devices.some(d => d.id === 'n3'), null, { timeout: 8000 }); await U.waitForTimeout(200);
    await U.click('.ag-undo'); await U.waitForTimeout(400);
    eq(await U.evaluate(() => [devices.some(d => d.id === 'n3'), LS.get('rd_deleted', []).some(x => (x.id || x) === 'n3')]), [true, false], 'Annulla riporta l\'oggetto eliminato');
    await U.evaluate(() => agClose()); await U.waitForTimeout(300); await U.evaluate(() => goBase()); await U.waitForTimeout(500);
    await U.evaluate(() => { startSel(); SELM.add('n1'); SELM.add('n2'); render(); }); await U.waitForTimeout(200);
    await U.evaluate(() => agOpen()); await U.waitForSelector('.agw.on');
    await agAsk(U, 'metti questi nella raccolta');
    eq(await U.evaluate(() => ['n1', 'n2'].map(id => { const d = devices.find(x => x.id === id); return [racOf(d), d.tags]; })), [[['Nokia'], ['Raro']], [['Nokia'], ['Raro']]], '«questi» sono i selezionati; raccolta già esistente (stesse maiuscole), etichetta senza #');
    const png = Buffer.from(await U.evaluate(() => { const c = document.createElement('canvas'); c.width = 60; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#7a3'; g.fillRect(0, 0, 60, 90); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
    await U.setInputFiles('#agfile', { name: 'gbc.png', mimeType: 'image/png', buffer: png }); await U.waitForSelector('.ag-th img');
    ok(await U.evaluate(() => !document.querySelector('.ag-go').hidden && document.querySelector('.ag-mic').hidden), 'con una foto il tasto diventa «invia»');
    await agAsk(U, 'ho preso questo, foto');
    eq(await U.evaluate(() => { const d = devices.find(x => x.nome === 'Game Boy Color'); return d && [d.wish, d.luogo, racOf(d), d.stato, /^data:image\/jpeg/.test(d.foto[0]), !!d.thumb, d.quantita]; }), [undefined, 'Uni', ['Console'], 'Funzionante', true, true, 1], 'oggetto creato in collezione con la foto allegata');
    const ph = calls[calls.length - 1].body.contents.slice(-1)[0].parts;
    eq([ph[0].text, !!ph[1].inline_data, ph[1].inline_data.mime_type], ['Foto 1:', true, 'image/jpeg'], 'la foto va a Gemini');
    eq(await U.evaluate(() => AG.hist.flatMap(c => c.parts).filter(p => p.inline_data).length), 0, 'dopo il turno la foto esce dalla cronologia (le richieste dopo restano leggere)');
    await agAsk(U, 'di che anno è il Nokia 3310?');
    const last = calls.slice(-2);
    const sg = last[1].body.contents.filter(c => c.role === 'model').flatMap(c => c.parts).filter(p => p.functionCall).map(p => p.thoughtSignature);
    eq([last.map(c => c.model), sg.length, sg.every(x => x === 'skip_thought_signature_validator'), last[0].body.contents.slice(-1)[0].parts.length],
      [['gemini-3.5-flash', 'gemini-2.5-flash'], 4, true, 1], 'al limite al minuto passa al modello successivo e le firme dell\'altro modello non vengono più validate');
    ok(/È un Nokia del 2000/.test(await U.evaluate(() => document.querySelector('.ag-it:last-child').textContent)), 'risposta dal secondo modello');
    await U.evaluate(() => LS.set('rd_gem', {})); await agAsk(U, 'ciao');
    ok(await U.evaluate(() => !!document.querySelector('.ag-it:last-child [data-ageset]')), 'senza chiave: il tasto per impostare Gemini');
    await U.click('.ag-it:last-child [data-ageset]'); await U.waitForTimeout(600);
    eq(await U.evaluate(() => [AG.open, stack.length > 0 && /Gemini/.test(stack[stack.length - 1].querySelector('h1,h2,.title,header').textContent)]), [false, true], 'la barra si chiude e si aprono le impostazioni di Gemini');
    await U.context().close();
  });

  await test('2.42: anteprima con pressione lunga — marca, anno e nome entrano sulla foto solo quando la foto è atterrata', async () => {
    const U = await phone('P42');
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await U.evaluate(async png => { document.querySelectorAll('.modal').forEach(m => m.remove());
      await saveDev({ id: 'pf1', nome: 'iBook G3', marca: 'Apple', anno: 1999, tipologia: 'Portatile', foto: [png], creato: Date.now() });
      await saveDev({ id: 'pf2', nome: 'Senza foto', marca: 'Apple', anno: 2001, tipologia: 'Portatile', creato: Date.now() - 1 }); render();
      openPeek('pf1', document.querySelector('#list [data-id="pf1"]')); }, png);
    await U.waitForSelector('.peek.on');
    const cap = () => U.evaluate(() => { const m = document.querySelector('.peek'), c = m && m.querySelector('.pk-cap'); return [!!document.querySelector('.hfly'), m.classList.contains('landed'), +getComputedStyle(c).opacity > .5]; });
    eq(await cap(), [true, false, false], 'mentre la foto vola la didascalia non è ancora sulla foto');
    await U.waitForTimeout(950);
    eq(await cap(), [false, true, true], 'a foto atterrata marca, anno e nome sono entrati');
    ok(await U.evaluate(() => getComputedStyle(document.querySelector('.peek .pk-cap b')).animationName === 'tx-in'), 'il nome entra con l\'animazione (non di colpo)');
    await U.evaluate(() => history.back()); await U.waitForTimeout(450);
    await U.evaluate(() => openPeek('pf2', document.querySelector('#list [data-id="pf2"]'))); await U.waitForSelector('.peek.on'); await U.waitForTimeout(80);
    ok(await U.evaluate(() => document.querySelector('.peek').classList.contains('landed')), 'senza foto in volo la didascalia entra subito');
    await U.evaluate(() => history.back()); await U.waitForTimeout(450);
    await U.context().close();
  });

  await test('2.42: la scheda segue il tipo di prodotto — televisore senza processore né sistema, lettore senza RAM, tipo corretto dai dati TV (con ANNULLA)', async () => {
    const U = await phone('T42');
    const r = await U.evaluate(async () => { document.querySelectorAll('.modal').forEach(m => m.remove());
      const base = { marca: 'X', anno: 1990, luogo: 'Damiano', stato: 'Funzionante', foto: ['f'], scontorno: 's' }, M = t => missing({ id: 'm', nome: 'm', tipologia: t, ...base });
      return { tv: M('Televisore CRT'), music: M('Lettore musicale'), phone: M('Smartphone'), comp: M('Portatile'), cam: M('Fotocamera'), kinds: ['Portatile', 'Smartphone', 'Tablet', 'Lettore musicale', 'Console', 'Fotocamera', 'Rete', 'Altro', 'Televisore CRT', 'Mouse'].map(prodOf) }; });
    eq(r.tv, ['modello', 'tv_pollici'], 'televisore: modello e pollici, niente processore né sistema');
    eq(r.music, ['modello'], 'lettore musicale: niente processore e RAM obbligatori');
    eq(r.phone, ['modello', 'cpu', 'os_orig'], 'telefono: processore e sistema operativo, la RAM no');
    eq(r.comp, ['modello', 'cpu', 'ram'], 'computer: come prima');
    eq(r.cam, ['modello'], 'fotocamera: solo il modello');
    eq(r.kinds, ['comp', 'phone', 'phone', 'music', 'console', 'camera', 'net', 'other', 'tv', 'acc'], 'sottotipi');
    // il modulo mostra solo i dati che servono (quelli già compilati restano visibili)
    const f = await U.evaluate(async () => { openForm({ id: 'nf', nome: 'Prova', tipologia: 'Lettore musicale', gpu: 'PowerVR' }); await new Promise(r => setTimeout(r, 400));
      const el = stack.at(-1), fm = el.querySelector('form'), vis = () => [...el.querySelectorAll('[data-hw]')].filter(x => !x.hidden && !x.closest('[hidden]')).map(x => x.dataset.hw), set = t => { fm.tipologia.value = t; fm.tipologia.dispatchEvent(new Event('input', { bubbles: true })); return vis(); };
      const o = { music: vis(), cam: set('Fotocamera'), tv: set('Televisore CRT'), comp: set('Portatile') }; history.back(); await new Promise(r => setTimeout(r, 400)); return o; });
    eq(f.music, ['cpu', 'storage', 'gpu', 'display', 'os_orig', 'connettivita', 'porte', 'batteria'], 'lettore: niente RAM; la grafica resta perché è compilata');
    eq(f.cam, ['storage', 'gpu', 'display', 'connettivita', 'porte', 'batteria'], 'fotocamera: niente processore, RAM e sistema');
    eq(f.tv, [], 'televisore: nessun dato da computer');
    eq(f.comp.length, 10, 'computer: tutti i dati tecnici');
    // i dati trovati online di un altro tipo di prodotto correggono la tipologia (solo se ne portano i dati)
    const mf = await U.evaluate(async () => [(await mergeFetched({ nome: 'Philips Discoverer', tipologia: 'Smartphone' }, { fields: { tipologia: 'Televisore CRT', tv_pollici: '14' } }, false)).tipologia,
      (await mergeFetched({ nome: 'A', tipologia: 'Portatile' }, { fields: { tipologia: 'Computer desktop', cpu: 'G3' } }, false)).tipologia,
      (await mergeFetched({ nome: 'B', tipologia: 'Mouse' }, { fields: { tipologia: 'Computer desktop' } }, false)).tipologia]);
    eq(mf, ['Televisore CRT', 'Portatile', 'Mouse'], 'tipo corretto dai dati TV; stesso genere o senza dati: resta il tuo');
    // un televisore salvato come smartphone torna televisore; ANNULLA lo rimette e non si ripete
    const t = await U.evaluate(async () => { await saveDev({ id: 'tv9', nome: 'Philips Discoverer', marca: 'Philips', tipologia: 'Smartphone', display: 'CRT a colori', tv_pollici: '14 pollici', tv_standard: 'PAL', tv_ingressi: 'RF, SCART', ignoti: ['cpu', 'ram', 'luogo'], creato: Date.now() });
      await saveDev({ id: 'ph9', nome: 'Nokia 3310', tipologia: 'Smartphone', cpu: 'MAD2', tv_pollici: '1', tv_standard: 'x', creato: Date.now() });
      /* l'avviso si cattura alla fonte: quello della versione nuova può prendere il suo posto a schermo */
      const seen = [], o = window.toast; window.toast = function (m, ms, act) { seen.push({ m, act }); return o.apply(this, arguments); };
      const n = await tvRetype(0); await new Promise(r => setTimeout(r, 60)); const d = devices.find(x => x.id === 'tv9'), tt = seen.find(x => x.act && x.act.label === 'ANNULLA');
      const out = { n, tip: d.tipologia, ign: d.ignoti, miss: missing(d).filter(k => ['cpu', 'ram', 'os_orig'].includes(k)), nokia: devices.find(x => x.id === 'ph9').tipologia, toast: tt ? tt.m + ' · ' + tt.act.label : '' };
      openDetail('tv9'); await new Promise(r => setTimeout(r, 500)); out.det = [...stack.at(-1).querySelectorAll('.kv > div')].map(x => x.textContent).filter(x => /Processore|RAM|Sistema operativo/.test(x)); history.back(); await new Promise(r => setTimeout(r, 400));
      await tt.act.fn(); window.toast = o;
      out.undo = [devices.find(x => x.id === 'tv9').tipologia, devices.find(x => x.id === 'tv9').ignoti]; out.again = await tvRetype(0); return out; });
    eq([t.n, t.tip, t.ign, t.miss, t.nokia], [1, 'Televisore CRT', ['luogo'], [], 'Smartphone'], 'il televisore torna televisore e non chiede più processore, RAM e sistema; un telefono vero resta telefono');
    ok(/Philips Discoverer.*Televisore CRT/.test(t.toast) && /ANNULLA/.test(t.toast), 'avviso con ANNULLA');
    eq(t.det, [], 'nella scheda niente «Processore: sconosciuto»');
    eq(t.undo, ['Smartphone', ['cpu', 'ram', 'luogo']], 'ANNULLA rimette tipo e dati sconosciuti');
    eq(t.again, 0, 'dopo ANNULLA non lo ricorregge');
    await U.context().close();
  });

  await test('2.7: vetro liquido simulato su iPhone (anche con Chrome)', async () => {
    const U = await phone('U5', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1' });
    eq(await U.evaluate(() => [LG.supported(), document.documentElement.classList.contains('lg'), document.documentElement.classList.contains('lgs')]), [false, false, true], 'simulato al posto della rifrazione');
    await U.evaluate(() => lgSet('off')); eq(await U.evaluate(() => document.documentElement.classList.contains('lgs')), false, 'spento');
    await U.context().close();
  });

  await test('nessun errore JavaScript', async () => { eq(errors, [], 'errori'); });

  await browser.close(); server.close();
  console.log(results.join('\n'));
  console.log(`\n${passed} superate, ${failed} fallite`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
