/* The Seekers' Cabinet: the other side of The Curiosity Atlas. Quests (what someone is hunting for or wants to experience),
   seekers, patrons and commissioners, gatherings with their guest mix, unlikely pairings, commissions with the fee noted,
   and enquiries from the public enquiry page.
   Private data lives in the "cabinet" document on the sync Worker, shared with the atlas field notes. Every read and write needs the passphrase.
   The older buyer document is never written by this app; if it holds anything, it is shown read-only under More. */
'use strict';
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const SYNC_URL = LOCAL ? 'http://127.0.0.1:8797' : 'https://wealth-trade-map-sync.carplay.workers.dev';
const PREVIEW = new URLSearchParams(location.search).has('preview') || /\.pages\.dev$/.test(location.hostname);
const ATLAS_URL = 'https://mhccog.github.io/wealth-trade-map/';
// Finds come from the atlas field notes, which are hidden on the atlas since 2 Jan 2027. Set to true to bring Finds back; stored data is untouched.
const SHOW_FINDS = false;
const ENQUIRY_URL = new URL('enquire/', location.href.split('#')[0].split('?')[0]).href;
const LS = { key: 'wtm:key', cab: 'ca:cabinet', tried: 'sc:tried', old: 'lb:buyers' };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const nowIso = () => new Date().toISOString();
const KEY = () => { try { return localStorage.getItem(LS.key) || ''; } catch (e) { return ''; } };
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function fmtDay(s) { if (!s) return ''; const d = new Date(s + 'T12:00:00'); return isNaN(d) ? s : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: s.slice(0, 4) === todayStr().slice(0, 4) ? undefined : 'numeric' }); }

const QUEST_STAGES = [{ id: 'new', name: 'New' }, { id: 'hunting', name: 'On the hunt' }, { id: 'found', name: 'Found something' }, { id: 'introduced', name: 'Introduced' }, { id: 'done', name: 'Settled' }];
const COMM_STAGES = [{ id: 'enquiry', name: 'Enquiry' }, { id: 'agreed', name: 'Agreed' }, { id: 'making', name: 'Being made' }, { id: 'delivered', name: 'Delivered' }, { id: 'paid', name: 'Paid' }];
const SEEKER_KINDS = [['client', 'Client'], ['patron', 'Patron'], ['commissioner', 'Commissioner'], ['organisation', 'Organisation'], ['host', 'Host or place'], ['maker', 'Maker'], ['guest', 'Guest']];
const GATH_STATUS = [['idea', 'Idea'], ['planning', 'Planning'], ['invited', 'Invitations out'], ['held', 'Held']];
const PAIR_STATUS = [['idea', 'Idea'], ['suggested', 'Suggested to both'], ['met', 'They have met'], ['making', 'Making something'], ['shown', 'Shown or sold']];
const DISC_STATUS = { noted: 'Noted', 'to-visit': 'Want to visit', visited: 'Visited', connected: 'Led to an introduction' };
const ENQUIRY_WORDS = { quest: 'Looking for something or an experience', maker: 'Maker or workshop', host: 'Place that could host visits', patron: 'Patron or commissioner', gathering: 'Wants to join a gathering', other: 'Something else' };
const nameOf = (list, id, dflt) => (list.find(x => x[0] === id) || [id, dflt || id || ''])[1];

function emptyCab() { return { discoveries: [], quests: [], seekers: [], gatherings: [], pairings: [], commissions: [], questStages: null, commissionStages: null, enquiryKinds: {} }; }
function normCab(d) { const e = emptyCab(); d = d && typeof d === 'object' ? d : {}; for (const k of Object.keys(d)) e[k] = d[k]; for (const k of ['discoveries', 'quests', 'seekers', 'gatherings', 'pairings', 'commissions']) if (!Array.isArray(e[k])) e[k] = []; if (!e.enquiryKinds || typeof e.enquiryKinds !== 'object') e.enquiryKinds = {}; return e; }
const qStages = () => (ST.data && Array.isArray(ST.data.questStages) && ST.data.questStages.length) ? ST.data.questStages : QUEST_STAGES;
const cStages = () => (ST.data && Array.isArray(ST.data.commissionStages) && ST.data.commissionStages.length) ? ST.data.commissionStages : COMM_STAGES;
const stageName = (list, id) => (list.find(s => s.id === id) || { name: id || list[0].name }).name;
const lastStage = list => list[list.length - 1].id;

const ST = { data: null, rev: 0, dirty: false, loaded: false, conflict: null, state: '', view: 'today', open: null, kind: '', q: '', filter: 'open', inbox: null, inboxErr: '', comm: null, play: null, pb: null, old: null };
let PLAYBOOK = { lines: [] };
const seekerBy = id => ST.data && ST.data.seekers.find(s => s.id === id);
const questBy = id => ST.data && ST.data.quests.find(s => s.id === id);

/* ---------------- storage ---------------- */
function saveLocal() { try { if (ST.data) localStorage.setItem(LS.cab, JSON.stringify({ data: ST.data, rev: ST.rev, dirty: ST.dirty })); } catch (e) { } }
function loadLocal() { try { const j = JSON.parse(localStorage.getItem(LS.cab) || 'null'); if (j && j.data) { ST.data = normCab(j.data); ST.rev = j.rev || 0; ST.dirty = !!j.dirty; } } catch (e) { } }
let timer = null, pushing = false;
function commit() { ST.dirty = true; saveLocal(); render(); clearTimeout(timer); timer = setTimeout(push, 900); }
async function push() {
  if (PREVIEW || !KEY() || !ST.dirty || ST.conflict) return;
  if (pushing) { clearTimeout(timer); timer = setTimeout(push, 800); return; }
  pushing = true; const snap = JSON.stringify(ST.data); ST.state = 'Saving…'; paintState();
  try {
    const r = await fetch(SYNC_URL + '/cabinet', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-App-Key': KEY() }, body: JSON.stringify({ baseRev: ST.rev, data: ST.data, device: 'seekers-cabinet' }) });
    if (r.status === 401) { ST.state = 'Locked'; paintState(); return; }
    if (r.status === 409) { const j = await r.json(); ST.conflict = { data: normCab(j.data), rev: j.rev }; render(); return; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(); ST.rev = j.rev; if (JSON.stringify(ST.data) === snap) ST.dirty = false; saveLocal();
    ST.state = ST.dirty ? 'Saving…' : 'Saved'; if (ST.dirty) { clearTimeout(timer); timer = setTimeout(push, 600); }
  } catch (e) { ST.state = 'Saved on this device'; clearTimeout(timer); timer = setTimeout(push, 20000); }
  finally { pushing = false; paintState(); }
}
async function pull(force) {
  if (PREVIEW || !KEY()) return;
  if (ST.dirty && !force) { push(); return; }
  try {
    const r = await fetch(SYNC_URL + '/cabinet', { headers: { 'X-App-Key': KEY() }, cache: 'no-store' });
    if (r.status === 401) { ST.state = 'Locked'; render(); return; }
    if (!r.ok) throw new Error();
    const j = await r.json();
    if (ST.dirty) return;
    ST.data = normCab(j.data); ST.rev = j.rev || 0; ST.loaded = true; ST.state = 'Saved'; saveLocal();
  } catch (e) { ST.state = ST.data ? 'Saved on this device' : 'Offline'; if (!ST.data) ST.data = emptyCab(); }
  render();
}
async function loadInbox() {
  if (PREVIEW || !KEY()) return;
  try { const r = await fetch(SYNC_URL + '/intake', { headers: { 'X-App-Key': KEY() }, cache: 'no-store' }); if (!r.ok) throw new Error(); const j = await r.json(); ST.inbox = j.items || []; ST.inboxErr = ''; }
  catch (e) { ST.inboxErr = 'Could not check for enquiries.'; }
  render();
}
async function loadOld() {
  if (PREVIEW || !KEY()) return;
  try { const r = await fetch(SYNC_URL + '/buyers', { headers: { 'X-App-Key': KEY() }, cache: 'no-store' }); if (r.ok) { const j = await r.json(); ST.old = j.data || null; } } catch (e) { }
}
function paintState() { const el = $('#savestate'); if (el) el.textContent = PREVIEW ? 'Preview' : (KEY() ? ST.state : ''); }

/* ---------------- dialogs ---------------- */
function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2400); }
function dialog(html, onOk) {
  const d = $('#dlg'), f = $('#dlgform'); f.innerHTML = html;
  f.onsubmit = ev => { const v = ev.submitter && ev.submitter.value; if (v === 'ok' && onOk) { const keep = onOk(f); if (keep === false) { ev.preventDefault(); return; } } };
  d.onclose = null;
  if (!d.open) d.showModal();
  const first = f.querySelector('input:not([type=hidden]),select,textarea'); if (first && !matchMedia('(pointer:coarse)').matches) first.focus();
}
function askConfirm(title, detail, okLabel = 'Remove', danger = true) {
  return new Promise(res => {
    const d = $('#dlg'), f = $('#dlgform');
    f.innerHTML = '<h2>' + esc(title) + '</h2>' + (detail ? '<p>' + esc(detail) + '</p>' : '') + '<div class="btns"><button value="cancel" class="btn">Keep it</button><button value="ok" class="btn ' + (danger ? 'danger' : 'primary') + '">' + esc(okLabel) + '</button></div>';
    let done = false; const finish = v => { if (done) return; done = true; res(v); };
    f.onsubmit = ev => finish(ev.submitter && ev.submitter.value === 'ok');
    d.onclose = () => finish(false);
    if (!d.open) d.showModal();
  });
}
const field = (label, name, value, attrs = '') => '<label class="field"><span>' + label + '</span><input name="' + name + '" value="' + esc(value || '') + '" ' + attrs + '></label>';
const area = (label, name, value, rows = 3, ph = '') => '<label class="field"><span>' + label + '</span><textarea name="' + name + '" rows="' + rows + '" placeholder="' + esc(ph) + '">' + esc(value || '') + '</textarea></label>';
const select = (label, name, opts, value) => '<label class="field"><span>' + label + '</span><select name="' + name + '">' + opts.map(o => '<option value="' + esc(o[0]) + '"' + (o[0] === value ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></label>';
const formBtns = (del, okLabel = 'Save') => '<div class="btns">' + (del ? '<button type="button" class="btn quiet-danger" data-del="' + del + '">Remove</button>' : '') + '<span class="grow"></span><button value="cancel" class="btn">Cancel</button><button value="ok" class="btn primary">' + okLabel + '</button></div>';
const val = (f, n) => (f.elements[n] ? String(f.elements[n].value || '').trim() : '');

/* ---------------- listen (device voices, with a voice choice) ---------------- */
const Listen = (() => {
  const synth = window.speechSynthesis;
  const VK = 'lb:voice';
  let voiceURI = localStorage.getItem(VK) || '';
  let queue = [], idx = 0, state = 'idle', rate = 1, currentKey = '';
  const voices = () => (synth ? synth.getVoices() : []).filter(v => /^en/i.test(v.lang)).sort((a, b) => (/en-GB/i.test(b.lang) - /en-GB/i.test(a.lang)) || a.name.localeCompare(b.name));
  const chosen = () => voices().find(v => v.voiceURI === voiceURI) || null;
  const label = () => { const v = chosen(); return v ? v.name : 'Device voice'; };
  function ui() {
    const p = $('#player'); p.hidden = state === 'idle';
    $('#pl-title').textContent = queue[idx] ? queue[idx].title : '';
    $('#pl-voice').textContent = label();
    $('#pl-rate').textContent = rate + '×';
    $('#pl-toggle').setAttribute('aria-label', state === 'playing' ? 'Pause' : 'Play');
    $('#pl-toggle').innerHTML = state === 'playing' ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l12-7L7 5Z"/></svg>';
    document.querySelectorAll('[data-listen]').forEach(b => b.classList.toggle('on', state !== 'idle' && b.dataset.listen === currentKey));
  }
  function speak() {
    if (!synth) { toast('This browser cannot read aloud.'); stop(); return; }
    synth.cancel();
    const item = queue[idx]; if (!item) { stop(); return; }
    const u = new SpeechSynthesisUtterance(item.text); const v = chosen(); u.rate = rate; u.lang = (v && v.lang) || 'en-GB'; if (v) u.voice = v;
    u.onend = () => { if (state !== 'playing') return; if (idx < queue.length - 1) { idx++; speak(); ui(); } else stop(); };
    state = 'playing'; synth.speak(u); ui();
  }
  function stop() { if (synth) synth.cancel(); state = 'idle'; queue = []; idx = 0; currentKey = ''; $('#voicemenu').hidden = true; ui(); }
  function start(key, title, text) {
    if (state !== 'idle' && currentKey === key) { stop(); return; }
    const parts = String(text || '').split(/(?<=[.!?])\s+/).filter(Boolean);
    queue = []; let buf = '';
    for (const s of parts) { if ((buf + ' ' + s).length > 220 && buf) { queue.push({ title, text: buf }); buf = s; } else buf = buf ? buf + ' ' + s : s; }
    if (buf) queue.push({ title, text: buf });
    if (!queue.length) return;
    idx = 0; currentKey = key; speak();
  }
  function textOf(el) {
    const c = el.cloneNode(true);
    c.querySelectorAll('details').forEach(d => { d.open = true; });
    c.querySelectorAll('button,svg,.no-listen,[hidden],dialog,.sources,input,select').forEach(x => x.remove());
    return (c.innerText || c.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function renderMenu() {
    const m = $('#voicemenu'), list = voices();
    const row = (uri, name, desc) => '<button class="vm-row" role="menuitemradio" data-v="' + esc(uri) + '" aria-checked="' + ((voiceURI || '') === uri) + '"><span>' + esc(name) + '</span><small>' + esc(desc) + '</small></button>';
    m.innerHTML = '<div class="vm-g">Voices on this device</div>' + row('', 'Automatic', 'Best English voice') + list.map(v => row(v.voiceURI, v.name, v.lang.replace('_', '-') + (/enhanced|premium|natural/i.test(v.name) ? ' · higher quality' : ''))).join('');
  }
  $('#pl-toggle').onclick = () => { if (!synth) return; if (state === 'playing') { synth.pause(); state = 'paused'; } else if (state === 'paused') { synth.resume(); state = 'playing'; setTimeout(() => { if (state === 'paused') { state = 'playing'; speak(); } }, 300); } ui(); };
  $('#pl-close').onclick = stop;
  $('#pl-rate').onclick = () => { rate = rate === 1 ? 1.25 : rate === 1.25 ? 1.5 : rate === 1.5 ? 0.8 : 1; if (state === 'playing') speak(); ui(); };
  $('#pl-voice').onclick = e => { e.stopPropagation(); const m = $('#voicemenu'); if (m.hidden) { renderMenu(); m.hidden = false; $('#pl-voice').setAttribute('aria-expanded', 'true'); } else { m.hidden = true; $('#pl-voice').setAttribute('aria-expanded', 'false'); } };
  $('#voicemenu').onclick = e => { e.stopPropagation(); const b = e.target.closest('[data-v]'); if (!b) return; voiceURI = b.dataset.v; localStorage.setItem(VK, voiceURI); $('#voicemenu').hidden = true; if (state === 'playing') speak(); ui(); };
  document.addEventListener('click', e => { if (!e.target.closest('#voicemenu, #pl-voice')) $('#voicemenu').hidden = true; });
  if (synth) synth.addEventListener?.('voiceschanged', () => { if (!$('#voicemenu').hidden) renderMenu(); });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-listen]'); if (!b) return;
    const host = document.querySelector('[data-lkey="' + CSS.escape(b.dataset.listen) + '"]'); if (!host) return;
    start(b.dataset.listen, b.dataset.ltitle || "The Seekers' Cabinet", textOf(host));
  });
  return { stop, refresh: ui, supported: !!synth };
})();
const listenBtn = (key, title) => Listen.supported ? '<button type="button" class="listen" data-listen="' + esc(key) + '" data-ltitle="' + esc(title) + '" aria-label="Listen: ' + esc(title) + '" title="Listen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg></button>' : '';


/* ===================== visuals (29 Dec 2026) =====================
   Pictures and diagrams are derived from existing fields only; nothing new is stored.
   Paintings are public-domain works from Wikimedia Commons. Real photographs are openly licensed and credited (see picture credits). */
const PAINTING_ALTS = {
  "today-cabinet": "Painting: an open cabinet of curiosities filled with shells, coral, books and other specimens, by Domenico Remps",
  "quest-object": "Painting: an ornate nautilus shell cup standing among fruit, by Georg Hainz",
  "quest-maker": "Painting: a potter shaping a clay vessel on a potter's wheel, surrounded by finished pots, by Arthur William Devis",
  "quest-place": "Painting: an open brick archway leading out of a Delft courtyard, with people beside it, by Pieter de Hooch",
  "quest-experience": "Painting: a woman concentrating on making lace by hand, by Johannes Vermeer",
  "gathering-table": "Painting: friends gathered around a table laid with glasses, bottles and dishes, by Pierre-Auguste Renoir",
  "enquiry-letter": "Painting: a woman in a yellow jacket writing a letter and looking up, by Johannes Vermeer",
  "people-cards": "Painting: a group of women and a man in conversation in a park, by Louis-Léopold Boilly",
  "pairing": "Painting: two sisters playing chess against each other while a third watches, by Sofonisba Anguissola",
  "commission": "Painting: a painter holding brushes and working on a portrait beside his daughter, by Charles Willson Peale",
  "playbook": "Painting: an astronomer reaching toward a celestial globe, with an open book and chart before him, by Johannes Vermeer",
  "finds": "Painting: seashells, plums and a butterfly on a stone ledge, by Balthasar van der Ast",
  "lock-cabinet": "Painting: a closed, dark cabinet with rows of shut drawers, attributed to Carlo Manieri",
  "empty-drawer": "Painting: an empty yellow wooden chair, by Vincent van Gogh"
};
const vh = (name, alt, cls = '') => '<img class="vh ' + cls + (PAINTING_ALTS[name] && name !== 'today-cabinet' && name !== 'gathering-table' ? ' painting43' : '') + '" src="img/' + name + '.webp?v=5" alt="' + esc(alt) + '" decoding="async">';
const fold = (label, inner, open = false) => inner ? '<details class="fold"' + (open ? ' open' : '') + '><summary>' + label + '</summary>' + inner + '</details>' : '';
const picture = (name, alt, caption = '', cls = '', tag = '') => '<figure class="pic ' + cls + '">' + vh(name, alt) + (tag ? '<span class="pic-tag">' + esc(tag) + '</span>' : '') + (caption ? '<figcaption>' + caption + '</figcaption>' : '') + '</figure>';

/* what kind of quest: from the chosen playbook line, otherwise from words in the brief */
const LINE_KIND = { 'rare-object-hunter': 'object', 'house-dresser': 'object', 'restorer-matchmaker': 'object', 'instrument-scout': 'object', 'manuscript-hunter': 'object', 'fair-circuit-scout': 'object', 'provenance-storyteller': 'object',
  'keeper-of-makers': 'maker', 'luxury-scout': 'maker', 'patron-matchmaker': 'maker', 'unlikely-collaborations': 'maker', 'cultural-go-between': 'maker',
  'hidden-places-guide': 'place', 'location-finder': 'place', 'garden-opener': 'place', 'after-hours-keeper': 'place', 'residency-host': 'place',
  'immersion-arranger': 'experience', 'dinner-host': 'gathering' };
const QKIND = {
  object: ['quest-object', 'An object to find', 'Painting: an ornate nautilus shell cup standing among fruit, by Georg Hainz'],
  maker: ['quest-maker', 'A maker to meet', 'Painting: a potter shaping a clay vessel on a potter\'s wheel, surrounded by finished pots, by Arthur William Devis'],
  place: ['quest-place', 'A place to get into', 'Painting: an open brick archway leading out of a Delft courtyard, with people beside it, by Pieter de Hooch'],
  experience: ['quest-experience', 'An experience', 'Painting: a woman concentrating on making lace by hand, by Johannes Vermeer'],
  gathering: ['gathering-table', 'A gathering', 'Painting: friends gathered around a table laid with glasses, bottles and dishes, by Pierre-Auguste Renoir'],
};
function questKind(q) {
  if (q.line && LINE_KIND[q.line]) return LINE_KIND[q.line];
  const t = [q.title, q.brief].join(' ').toLowerCase();
  if (/dinner|salon|gathering|supper|guest/.test(t)) return 'gathering';
  if (/experience|apprentic|lesson|workshop day|hands-on|masterclass|course/.test(t)) return 'experience';
  if (/visit|private room|hidden|garden|glasshouse|library|house|castle|access|behind the scenes|location/.test(t)) return 'place';
  if (/maker|craftsman|craftswoman|artisan|workshop|binder|potter|weaver|smith|restorer/.test(t)) return 'maker';
  return 'object';
}
const questPic = q => QKIND[questKind(q)];

function stageIndex(stages, id) { const i = stages.findIndex(s => s.id === (id || stages[0].id)); return i < 0 ? 0 : i; }
function track(stages, id, big = false) {
  const i = stageIndex(stages, id);
  let h = '<span class="track' + (big ? ' big' : '') + '" aria-hidden="true">';
  stages.forEach((s, n) => { if (n) h += '<b class="' + (n <= i ? 'on' : '') + '"></b>'; h += '<i class="' + (n < i ? 'past' : n === i ? 'now' : '') + '"></i>'; });
  return h + '</span>';
}
const trackLabel = (stages, id) => '<span class="tracklab">Stage ' + (stageIndex(stages, id) + 1) + ' of ' + stages.length + ': <b>' + esc(stageName(stages, id)) + '</b></span>';

function questCard(q, compact = false) {
  const [img, kind, alt] = questPic(q), stages = qStages();
  const due = duePill(q.followUp);
  return '<button class="qcard' + (compact ? ' compact' : '') + '" data-act="quest" data-id="' + esc(q.id) + '" aria-label="' + esc(q.title + ', ' + stageName(stages, q.stage)) + '">' +
    '<span class="qpic">' + vh(img, alt) + '<span class="qkind">' + kind + '</span>' + (due ? '<span class="qdue">' + due + '</span>' : '') + '</span>' +
    '<span class="qbody"><span class="item-t">' + esc(q.title) + '</span>' +
    '<span class="item-s">' + esc([seekerName(q) ? 'For ' + seekerName(q) : '', q.where].filter(Boolean).join(' · ') || lineName(q.line)) + '</span>' +
    track(stages, q.stage) + trackLabel(stages, q.stage) + '</span></button>';
}

/* gathering table: one seat per guest, coloured by their world, filled once confirmed */
const WORLD_COLOURS = ['#6b2a3a', '#1f4a42', '#a8823f', '#3b4a6b', '#7a4a2a', '#5a3a5e', '#4f5d3a', '#8e2f2a'];
const worldColour = (w, ws) => { const i = ws.indexOf(w); return i < 0 ? '#9a8b72' : WORLD_COLOURS[i % WORLD_COLOURS.length]; };
function tableView(g, compact = false) {
  const guests = g.guests || [], ws = worlds(g);
  const W = 320, H = 170, cx = 160, cy = 85;
  let h = '<svg class="tableview" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(guestMix(g) + (guests.length ? ', ' + guests.filter(x => x.confirmed).length + ' confirmed' : '')) + '">';
  h += '<rect x="62" y="58" width="196" height="54" rx="27" fill="#f6eedd" stroke="#a8823f" stroke-width="2"/>';
  h += '<rect x="74" y="66" width="172" height="38" rx="19" fill="none" stroke="#e3d2a8" stroke-width="1.2"/>';
  if (!guests.length) {
    for (let k = 0; k < 8; k++) { const a = Math.PI * 2 * k / 8; const x = cx + Math.cos(a) * 128 * (Math.abs(Math.cos(a)) > .9 ? 1 : .96), y = cy + Math.sin(a) * 62; h += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="10" fill="#fbf7ee" stroke="#c9b48a" stroke-width="1.5" stroke-dasharray="3 3"/>'; }
    if (!compact) h += '<text x="160" y="90" text-anchor="middle" font-size="13" fill="#6b5f4d" font-family="Karla, sans-serif">No guests yet</text>';
    return h + '</svg>';
  }
  const n = guests.length, top = Math.ceil(n / 2), bottom = n - top;
  const r = n > 16 ? 8 : n > 10 ? 10 : 12;
  const place = (arr, y, offset) => arr.map((x, i) => {
    const span = 236, step = arr.length > 1 ? span / (arr.length - 1) : 0;
    const sx = arr.length > 1 ? 42 + i * step : 160;
    const w = (x.world || '').trim(), col = worldColour(w, ws);
    const init = compact ? '' : esc((x.name || '?').trim().charAt(0).toUpperCase());
    return '<circle cx="' + sx.toFixed(1) + '" cy="' + y + '" r="' + r + '" fill="' + (x.confirmed ? col : '#fbf7ee') + '" stroke="' + col + '" stroke-width="2"' + (x.confirmed ? '' : ' stroke-dasharray="3 2.5"') + '/>' +
      (init ? '<text x="' + sx.toFixed(1) + '" y="' + (y + 4) + '" text-anchor="middle" font-size="' + (r < 11 ? 9 : 11) + '" font-weight="700" fill="' + (x.confirmed ? '#fbf5e8' : col) + '" font-family="Karla, sans-serif">' + init + '</text>' : '');
  }).join('');
  h += place(guests.slice(0, top), 30);
  h += place(guests.slice(top), 140);
  return h + '</svg>';
}
function worldLegend(g) {
  const guests = g.guests || [], ws = worlds(g);
  if (!guests.length) return '';
  const none = guests.filter(x => !(x.world || '').trim()).length;
  return '<div class="legend">' + ws.map(w => '<span><i style="background:' + worldColour(w, ws) + '"></i>' + esc(w) + ' <b>' + guests.filter(y => (y.world || '').trim() === w).length + '</b></span>').join('') +
    (none ? '<span><i style="background:#9a8b72"></i>World not noted <b>' + none + '</b></span>' : '') +
    '<span><i class="hollow" style="border-color:#6b5f4d"></i>Not yet confirmed</span></div>';
}
function mixBar(g) {
  const guests = g.guests || [], ws = worlds(g); if (!guests.length) return '';
  const none = guests.filter(x => !(x.world || '').trim()).length;
  return '<div class="mixbar" aria-hidden="true">' + ws.map(w => '<i style="flex:' + guests.filter(y => (y.world || '').trim() === w).length + ';background:' + worldColour(w, ws) + '"></i>').join('') + (none ? '<i style="flex:' + none + ';background:#cbbd9f"></i>' : '') + '</div>';
}
function gathCard(g) {
  return '<button class="gcard" data-act="gathering" data-id="' + esc(g.id) + '"><span>' + tableView(g, true) + '</span><span class="gcard-main"><span class="item-t">' + esc(g.title) + '</span>' +
    '<span class="item-s">' + esc([g.date ? fmtDay(g.date) : 'No date yet', g.place, guestMix(g)].filter(Boolean).join(' · ')) + '</span><span>' + pill(nameOf(GATH_STATUS, g.status || 'idea')) + '</span></span></button>';
}
function gathStatusTrack(g) {
  const i = Math.max(0, GATH_STATUS.findIndex(s => s[0] === (g.status || 'idea')));
  return '<div class="gstatus" aria-label="Status: ' + esc(nameOf(GATH_STATUS, g.status || 'idea')) + '">' + GATH_STATUS.map((s, n) => '<span class="' + (n < i ? 'past' : n === i ? 'now' : '') + '">' + s[1] + '</span>').join('') + '</div>';
}

/* people */
const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('') || '?';
const avatar = (s, big = false) => '<span class="avatar ' + (big ? 'big ' : '') + 'k-' + esc(s.kind || 'client') + '" aria-hidden="true">' + esc(initials(s.name)) + '</span>';
function personCard(s) {
  return '<button class="pcard" data-act="person" data-id="' + esc(s.id) + '">' + avatar(s) + '<span class="pn">' + esc(s.name) + '</span><span class="pk">' + esc([nameOf(SEEKER_KINDS, s.kind, ''), s.org].filter(Boolean).join(' · ')) + '</span>' + (duePill(s.followUp) || '') + '</button>';
}

/* pairings: two sides joined by a line, with the status marked along it */
function pairView(p, compact = false) {
  const idx = Math.max(0, PAIR_STATUS.findIndex(s => s[0] === (p.status || 'idea')));
  const x0 = 92, x1 = 268, y = 62;
  let h = '<svg class="pairview" viewBox="0 0 360 ' + (compact ? 124 : 132) + '" role="img" aria-label="' + esc((p.a || '') + ' and ' + (p.b || '') + ', ' + nameOf(PAIR_STATUS, p.status || 'idea')) + '">';
  h += '<line x1="' + (x0 - 26) + '" y1="' + y + '" x2="' + (x1 + 26) + '" y2="' + y + '" stroke="#e0d3b8" stroke-width="3"/>';
  h += '<line x1="' + (x0 - 26) + '" y1="' + y + '" x2="' + (x0 - 26 + (x1 - x0 + 52) * idx / (PAIR_STATUS.length - 1)).toFixed(1) + '" y2="' + y + '" stroke="#6b2a3a" stroke-width="3"/>';
  PAIR_STATUS.forEach((s, n) => { const x = x0 + (x1 - x0) * n / (PAIR_STATUS.length - 1); h += '<circle cx="' + x.toFixed(1) + '" cy="' + y + '" r="' + (n === idx ? 7 : 4.5) + '" fill="' + (n <= idx ? '#6b2a3a' : '#fbf7ee') + '" stroke="' + (n <= idx ? '#6b2a3a' : '#a8823f') + '" stroke-width="1.6"/>'; });
  const node = (x, name, fill) => '<circle cx="' + x + '" cy="' + y + '" r="30" fill="' + fill + '" stroke="#c9a45c" stroke-width="2"/>' +
    '<text x="' + x + '" y="' + (y + 7) + '" text-anchor="middle" font-size="19" fill="#fbf5e8" font-family="Fraunces, Georgia, serif">' + esc(initials(name)) + '</text>' +
    '<text x="' + x + '" y="' + (y + 50) + '" text-anchor="middle" font-size="12.5" fill="#2b2419" font-family="Karla, sans-serif">' + esc(shortName(name)) + '</text>';
  h += node(46, p.a, '#6b2a3a') + node(314, p.b, '#1f4a42');
  return h + '</svg>';
}
const shortName = s => { s = String(s || '?'); return s.length > 18 ? s.slice(0, 17) + '…' : s; };

/* rings for progress */
function ring(done, total, label) {
  const pct = total ? done / total : 0, R = 24, C = 2 * Math.PI * R;
  return '<div class="ring"><svg viewBox="0 0 60 60" role="img" aria-label="' + esc(label) + '"><circle cx="30" cy="30" r="' + R + '" fill="none" stroke="#e6dcc6" stroke-width="7"/><circle cx="30" cy="30" r="' + R + '" fill="none" stroke="#6b2a3a" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + (C * pct).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 30 30)"/><text x="30" y="35" text-anchor="middle" font-size="14" font-family="Fraunces, Georgia, serif" fill="#2b2419">' + Math.round(pct * 100) + '%</text></svg><span class="rl">' + label + '</span></div>';
}

/* commissioners: a picture for each group */
const COMM_GROUP_PIC = { concierge: ['enquiry-letter', 'Painting: a woman in a yellow jacket writing a letter and looking up, by Johannes Vermeer'], interiors: ['quest-object', 'Painting: an ornate nautilus shell cup standing among fruit, by Georg Hainz'], locations: ['quest-place', 'Painting: an open brick archway leading out of a Delft courtyard, with people beside it, by Pieter de Hooch'], patrons: ['quest-maker', 'Painting: a potter shaping a clay vessel on a potter\'s wheel, surrounded by finished pots, by Arthur William Devis'], dealers: ['real-portobello-cameras', 'Antique cameras on a stall at Portobello Road Market, London'] };
const groupPic = id => COMM_GROUP_PIC[id] || ['today-cabinet', 'Painting: an open cabinet of curiosities filled with shells, coral, books and other specimens, by Domenico Remps'];

/* enquiries: a picture for each kind */
const ENQ_PIC = { quest: 'quest-object', maker: 'quest-maker', host: 'quest-place', patron: 'commission', gathering: 'gathering-table', other: 'enquiry-letter' };

/* playbook groups */
const PB_GROUP_PIC = { 'Finding hidden things': ['real-portobello-cameras', 'Antique cameras on a stall at Portobello Road Market, London', 'Real photo'], 'Getting into closed rooms': ['quest-place', 'Painting: an open brick archway leading out of a Delft courtyard, with people beside it, by Pieter de Hooch', 'Painting'], 'Bringing interesting people together': ['real-coughton-dining', 'The dining room at Coughton Court, Warwickshire, laid for a meal', 'Real photo'] };
const PB_REAL = { 'real-book-bindery': ['A book bindery at the National Archives of Norway in the 1970s', 'A book bindery, National Archives of Norway · real photo'], 'real-lanhydrock-table': ['A table laid for dinner at Lanhydrock, Cornwall', 'A table laid at Lanhydrock · real photo'] };
const PB_LINE_PIC = { 'rare-object-hunter': 'quest-object', 'keeper-of-makers': 'real-book-bindery', 'house-dresser': 'quest-object', 'luxury-scout': 'quest-maker', 'hidden-places-guide': 'quest-place', 'immersion-arranger': 'quest-experience', 'location-finder': 'quest-place', 'restorer-matchmaker': 'commission', 'instrument-scout': 'quest-object', 'manuscript-hunter': 'finds', 'fair-circuit-scout': 'finds', 'garden-opener': 'quest-place', 'after-hours-keeper': 'quest-place', 'dinner-host': 'real-lanhydrock-table', 'cultural-go-between': 'pairing', 'patron-matchmaker': 'people-cards', 'unlikely-collaborations': 'pairing', 'residency-host': 'quest-place', 'provenance-storyteller': 'finds' };

const CREDITS = [
  ['Blick in die Kunst- und Naturalienkammer der Franckeschen Stiftungen', 'Thomas Meinicke', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0', 'https://commons.wikimedia.org/wiki/File:Blick_in_die_Kunst-_und_Naturalienkammer_der_Franckeschen_Stiftungen.jpg'],
  ['Bokbinderiet (the book bindery, 1970s)', 'Solly Sannerud, Riksarkivet (National Archives of Norway)', 'No known copyright restrictions', 'https://www.flickr.com/commons/usage/', 'https://commons.wikimedia.org/wiki/File:Bokbinderiet_(6260527012).jpg'],
  ['Gareelmakerij Bachten de Kupe (collar maker\'s workshop)', 'Brigand1987', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'https://commons.wikimedia.org/wiki/File:Gareelmakerij_Bachten_de_Kupe.jpg'],
  ['Coughton Court dining room', 'Tristan Surtel', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'https://commons.wikimedia.org/wiki/File:Coughton_Court_dining_room.jpg'],
  ['Antique Cameras On Portobello Market', 'Frederic De Villamil', 'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0', 'https://commons.wikimedia.org/wiki/File:Antique_Cameras_On_Portobello_Market_(37685550).jpeg'],
  ['Beautifully laid and decorated dining table at Lanhydrock', 'Derek Voller', 'CC BY-SA 2.0', 'https://creativecommons.org/licenses/by-sa/2.0', 'https://commons.wikimedia.org/wiki/File:Beautifully_laid_and_decorated_dining_table_at_Lanhydrock_-_geograph.org.uk_-_4967035.jpg'],
];
const PAINTING_CREDITS = [
  [
    "Today",
    "Cabinet of Curiosities (1690s)",
    "Domenico Remps",
    "https://commons.wikimedia.org/wiki/File:Cabinet_of_Curiosities_1690s_Domenico_Remps.jpg"
  ],
  [
    "Object quests",
    "Still life with a nautilus cup (late 1600s)",
    "Georg Hainz",
    "https://commons.wikimedia.org/wiki/File:Hinz_Still_life_with_a_nautilus_cup.jpg"
  ],
  [
    "Maker quests",
    "Potter Engaged in Throwing a Pot on a Wheel (1792)",
    "Arthur William Devis",
    "https://commons.wikimedia.org/wiki/File:Arthur_William_Devis_(1762-1822)_-_Potter_Engaged_in_Throwing_a_Pot_on_a_Wheel_-_F980_-_British_Library.jpg"
  ],
  [
    "Place quests",
    "The Courtyard of a House in Delft (1658)",
    "Pieter de Hooch",
    "https://commons.wikimedia.org/wiki/File:Pieter_de_Hooch_-_The_Courtyard_of_a_House_in_Delft_-_WGA11687.jpg"
  ],
  [
    "Experience quests",
    "The Lacemaker (c. 1669–1671)",
    "Johannes Vermeer",
    "https://commons.wikimedia.org/wiki/File:Johannes_Vermeer_-_The_lacemaker_(c.1669-1671).jpg"
  ],
  [
    "Gatherings",
    "Luncheon of the Boating Party (1880–1881)",
    "Pierre-Auguste Renoir",
    "https://commons.wikimedia.org/wiki/File:Pierre-Auguste_Renoir_-_Luncheon_of_the_Boating_Party_-_Google_Art_Project.jpg"
  ],
  [
    "Enquiries",
    "A Lady Writing (c. 1665–1666)",
    "Johannes Vermeer",
    "https://commons.wikimedia.org/wiki/File:A_Lady_Writing_by_Johannes_Vermeer,_1665-6.png"
  ],
  [
    "People",
    "Conversation in a Park (1805)",
    "Louis-Léopold Boilly",
    "https://commons.wikimedia.org/wiki/File:Louis-L%C3%A9opold_Boilly_-_Conversation_dans_un_parc.jpg"
  ],
  [
    "Pairings",
    "The Chess Game (1555)",
    "Sofonisba Anguissola",
    "https://commons.wikimedia.org/wiki/File:The_Chess_Game_(Sofonisba_Anguissola)_1555_(4096x3236px).jpg"
  ],
  [
    "Commissions",
    "Self-Portrait with Angelica and Portrait of Rachel (c. 1782–1785)",
    "Charles Willson Peale",
    "https://commons.wikimedia.org/wiki/File:Charles_Wilson_Peale_-_Self-Portrait_with_Angelica_and_Portrait_of_Rachel_-_Google_Art_Project.jpg"
  ],
  [
    "Playbook",
    "The Astronomer (1668)",
    "Johannes Vermeer",
    "https://commons.wikimedia.org/wiki/File:Johannes_Vermeer_-_The_Astronomer_-_1668.jpg"
  ],
  [
    "Finds",
    "Still Life with Plums, Cherries, and Shells (c. 1628)",
    "Balthasar van der Ast",
    "https://commons.wikimedia.org/wiki/File:Balthasar_van_der_Ast_-_Still-Life_with_Plums,_Cherries,_and_Shells_-_WGA01046.jpg"
  ],
  [
    "Lock screen",
    "Still Life of a Chest, Fruit and Other Objects on a Brocade Draped Table (late 1600s)",
    "Attributed to Carlo Manieri",
    "https://commons.wikimedia.org/wiki/File:Carlo_Manieri_(Attr.)_-_Still_Life_of_a_Chest,_Fruit_and_Other_Objects_on_a_Brocade_Draped_Table.jpg"
  ],
  [
    "Empty states",
    "Van Gogh's Chair",
    "Vincent van Gogh",
    "https://commons.wikimedia.org/wiki/File:Van_Gogh%27s_Chair.jpg"
  ]
];
const creditsBlock = () => "<details class=\"credits\"><summary>Picture credits</summary><p>Paintings marked public domain on Wikimedia Commons. Cropped, lightly adjusted and resized.</p><ul>" +
  PAINTING_CREDITS.map(c => '<li>' + esc(c[0]) + ': <a href="' + c[3] + '" target="_blank" rel="noopener">' + esc(c[1]) + '</a>, ' + esc(c[2]) + ', public domain.</li>').join('') + '</ul><p>Real photographs, from Wikimedia Commons:</p><ul>' +
  CREDITS.map(c => '<li><a href="' + c[4] + '" target="_blank" rel="noopener">' + esc(c[0]) + '</a>, ' + esc(c[1]) + ', <a href="' + c[3] + '" target="_blank" rel="noopener">' + esc(c[2]) + '</a>. Cropped and resized.</li>').join('') + '</ul></details>';

/* ---------------- navigation ---------------- */
const VIEWS = ['today', 'quests', 'gatherings', 'people', 'more', 'pairings', 'commissions', 'commissioners', 'enquiries', 'playbook', 'finds', 'quest', 'gathering', 'person', 'pairing', 'commission', 'commissioner', 'pb'];
const PARENT = { quest: 'quests', gathering: 'gatherings', person: 'people', pairing: 'pairings', commission: 'commissions', commissioner: 'commissioners', pb: 'playbook', pairings: 'more', commissions: 'more', commissioners: 'more', enquiries: 'more', playbook: 'more', finds: 'more' };
function go(view, opts = {}) { ST.view = view; ST.open = opts.open ?? null; if (opts.play !== undefined) ST.play = opts.play; const h = '#' + view + (ST.open ? '=' + encodeURIComponent(ST.open) : ''); if (location.hash !== h) history.pushState({}, '', h); render(); window.scrollTo(0, 0); }
function readHash() { const h = location.hash.slice(1); const [v, id] = h.split('='); if (VIEWS.includes(v)) { ST.view = v; ST.open = id ? decodeURIComponent(id) : null; } }

/* ---------------- small pieces ---------------- */
const pill = (text, cls = '') => text ? '<span class="pill ' + cls + '">' + esc(text) + '</span>' : '';
function duePill(d) { if (!d) return ''; const t = todayStr(); if (d < t) return pill('Overdue · ' + fmtDay(d), 'due'); if (d === t) return pill('Today', 'today'); return pill(fmtDay(d)); }
const item = (act, id, title, sub, right = '') => '<button class="item" data-act="' + act + '" data-id="' + esc(id) + '"><span class="item-main"><span class="item-t">' + esc(title) + '</span>' + (sub ? '<span class="item-s">' + esc(sub) + '</span>' : '') + '</span>' + right + '<span class="chev" aria-hidden="true">›</span></button>';
const head = (eyebrow, title, sub, key, actions = '') => '<div class="vhead" data-lkey="' + key + '"><div class="vhead-h"><div><span class="eyebrow">' + eyebrow + '</span><h2>' + title + '</h2></div>' + listenBtn(key, title) + '</div>' + (sub ? fold('About this section', '<p class="lede">' + sub + '</p>') : '') + actions + '</div>';
const emptyBox = (title, text, btn = '', img = 'empty-drawer') => '<div class="empty">' + vh(img, '', 'epic') + '<h3>' + title + '</h3><p>' + text + '</p>' + btn + '</div>';
const backBtn = (to, label) => '<button class="back" data-act="go" data-view="' + to + '">‹ ' + label + '</button>';
const seekerName = q => { const s = q.seekerId && seekerBy(q.seekerId); return s ? s.name : (q.seeker || ''); };
const lineName = id => { const l = PLAYBOOK.lines.find(x => x.id === id); return l ? l.name : ''; };
const openQuests = () => ST.data.quests.filter(q => q.stage !== lastStage(qStages()));

/* ---------------- today ---------------- */
function nextAction() {
  const d = ST.data, t = todayStr();
  const waiting = (ST.inbox || []).length;
  if (waiting) return { title: waiting === 1 ? 'One enquiry is waiting' : waiting + ' enquiries are waiting', text: waiting === 1 ? 'Read it and decide whether to take it on as a quest.' : 'Read them and decide which to take on as quests.', btn: 'Open enquiries', act: 'go', view: 'enquiries' };
  const due = [...d.quests.filter(q => q.followUp && q.followUp <= t && q.stage !== lastStage(qStages())).map(q => ({ kind: 'quest', x: q })), ...d.seekers.filter(s => s.followUp && s.followUp <= t).map(s => ({ kind: 'person', x: s }))];
  if (due.length) { const f = due[0]; return f.kind === 'quest' ? { title: 'Follow up: ' + f.x.title, text: f.x.next || 'This quest is due a follow-up.', btn: 'Open the quest', act: 'quest', id: f.x.id } : { title: 'Follow up with ' + f.x.name, text: f.x.followNote || 'You planned to be in touch.', btn: 'Open', act: 'person', id: f.x.id }; }
  const noNext = openQuests().find(q => !q.next);
  if (noNext) return { title: 'Decide the next step for “' + noNext.title + '”', text: 'A quest moves when its next step is written down.', btn: 'Open the quest', act: 'quest', id: noNext.id };
  const withNext = openQuests().find(q => q.next);
  if (withNext) return { title: withNext.next, text: 'Next step on “' + withNext.title + '”.', btn: 'Open the quest', act: 'quest', id: withNext.id };
  if (!d.quests.length) return { title: 'Write down your first quest', text: 'A quest is something someone is hunting for, or an experience they want. Start with one you would enjoy chasing.', btn: 'Add a quest', act: 'addquest' };
  const g = d.gatherings.find(x => x.status !== 'held');
  if (g) return { title: 'Plan the guest mix for “' + g.title + '”', text: 'A good table mixes people from different worlds.', btn: 'Open the gathering', act: 'gathering', id: g.id };
  return { title: 'Pick a line of work to try this week', text: 'The playbook sets out what a day looks like and what to say.', btn: 'Open the playbook', act: 'go', view: 'playbook' };
}
function nextPicture(n) {
  if (n.view === 'enquiries') return 'enquiry-letter';
  if (n.act === 'quest') { const q = questBy(n.id); return q ? questPic(q)[0] : 'quest-object'; }
  if (n.act === 'person') return 'people-cards';
  if (n.act === 'gathering') return 'gathering-table';
  if (n.view === 'playbook') return 'playbook';
  return 'quest-object';
}
function viewToday() {
  const d = ST.data, n = nextAction(), t = todayStr();
  const settled = d.quests.filter(q => q.stage === lastStage(qStages())).length;
  const upcoming = d.gatherings.filter(g => g.status !== 'held' && (!g.date || g.date >= t)).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const finds = d.discoveries.slice().sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')).slice(0, 3);
  const waiting = (ST.inbox || []).length;
  const dateLine = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  let h = '<figure class="hero" data-lkey="sc:today">' + vh('today-cabinet', 'Painting: an open cabinet of curiosities filled with shells, coral, books and other specimens, by Domenico Remps') +
    '<figcaption class="hero-cap"><span class="eyebrow">' + esc(dateLine) + '</span><h2>What needs you now</h2></figcaption></figure>';
  h += '<div class="vhead-h today-listen" style="justify-content:flex-end;margin:-8px 0 6px">' + listenBtn('sc:today', 'Today') + '</div>';
  h += '<section class="next visual">' + vh(nextPicture(n), '', 'nx-pic') + '<div><span class="eyebrow">Next</span><h3>' + esc(n.title) + '</h3><p>' + esc(n.text) + '</p></div><button class="btn primary" data-act="' + n.act + '"' + (n.view ? ' data-view="' + n.view + '"' : '') + (n.id ? ' data-id="' + esc(n.id) + '"' : '') + '>' + esc(n.btn) + '</button></section>';
  const tiles = [
    ['quests', 'quest-object', 'Quests', openQuests().length, openQuests().length + ' open'],
    ['gatherings', 'gathering-table', 'Gatherings', upcoming.length, upcoming.length + ' ahead'],
    ['people', 'people-cards', 'People', d.seekers.length, d.seekers.length + ' known'],
    ['pairings', 'pairing', 'Pairings', d.pairings.length, d.pairings.length + ' ideas'],
    ['enquiries', 'enquiry-letter', 'Enquiries', waiting, waiting ? waiting + ' waiting' : 'none waiting'],
    SHOW_FINDS ? ['finds', 'finds', 'Finds', d.discoveries.length, d.discoveries.length + ' logged'] : ['commissions', 'commission', 'Commissions', d.commissions.length, d.commissions.length + ' in hand'],
  ];
  h += '<nav class="cabmap" aria-label="The cabinet at a glance">' + tiles.map(x => '<button class="cabtile" data-act="go" data-view="' + x[0] + '">' + vh(x[1], '') + '<span class="tn' + (x[0] === 'enquiries' && waiting ? ' alert' : '') + '">' + x[3] + '</span><span class="tl"><b>' + x[2] + '</b><small>' + esc(x[4]) + '</small></span></button>').join('') + '</nav>';
  if (d.quests.length) h += ring(settled, d.quests.length, '<b>' + settled + '</b> of <b>' + d.quests.length + '</b> quests settled · ' + openQuests().length + ' still open');
  const empty = !d.quests.length && !d.gatherings.length && !d.seekers.length && !d.discoveries.length;
  if (empty) h += '<section class="block"><div class="block-h"><h3>Start your cabinet</h3></div><div class="cabmap">' +
    [['addquest', '', 'quest-object', 'Add a quest', 'Something someone is hunting for'], ['addgath', '', 'gathering-table', 'Plan a gathering', 'A table of people who should meet'], ['go', 'playbook', 'playbook', 'Browse the playbook', 'Ways to make a living by connecting']].map(x => '<button class="cabtile" data-act="' + x[0] + '"' + (x[1] ? ' data-view="' + x[1] + '"' : '') + '>' + vh(x[2], '') + '<span class="tl"><b>' + x[3] + '</b><small>' + x[4] + '</small></span></button>').join('') + '</div></section>';
  const oq = openQuests().slice(0, 4);
  if (oq.length) h += '<section class="block"><div class="block-h"><h3>Open quests</h3><button class="linkbtn" data-act="go" data-view="quests">See all</button></div><div class="qgrid">' + oq.map(q => questCard(q, true)).join('') + '</div></section>';
  if (upcoming.length) h += '<section class="block"><div class="block-h"><h3>Gatherings ahead</h3><button class="linkbtn" data-act="go" data-view="gatherings">See all</button></div><div class="list">' + upcoming.slice(0, 3).map(gathCard).join('') + '</div></section>';
  if (SHOW_FINDS && finds.length) h += '<section class="block"><div class="block-h"><h3>Latest finds from the atlas</h3><button class="linkbtn" data-act="go" data-view="finds">See all</button></div><div class="findgrid">' + finds.map(findCard).join('') + '</div></section>';
  h += enquiryLinkCard();
  return h;
}
const enquiryLinkCard = () => '<section class="linkcard visual" data-lkey="sc:enqcard">' + vh('enquiry-letter', 'Painting: a woman in a yellow jacket writing a letter and looking up, by Johannes Vermeer') + '<div class="lc-main"><div class="block-h"><h3>Your enquiry page</h3>' + listenBtn('sc:enqcard', 'enquiry page') + '</div><p class="muted small">Send this link to someone who is hunting for something, wants an experience, makes things, or would like to join a gathering. Their note waits in Enquiries until you accept it.</p><div class="copylink"><code>' + esc(ENQUIRY_URL.replace(/^https?:\/\//, '')) + '</code><button class="btn small" data-act="copylink">Copy link</button></div></div></section>';

/* ---------------- quests ---------------- */
function viewQuests() {
  const all = ST.data.quests, stages = qStages(), last = lastStage(stages);
  let list = all.filter(q => ST.filter === 'all' ? true : ST.filter === 'settled' ? q.stage === last : ST.filter === 'open' ? q.stage !== last : (q.stage || stages[0].id) === ST.filter);
  if (ST.q) { const s = ST.q.toLowerCase(); list = list.filter(q => [q.title, q.brief, q.seeker, seekerName(q), q.where].join(' ').toLowerCase().includes(s)); }
  let h = head('Quests', 'What people are hunting for', 'Each quest is a brief: an object to find, a maker to meet, a place to get into, or an experience to arrange.', 'sc:quests', '<div class="row"><button class="btn primary" data-act="addquest">+ Add a quest</button></div>');
  if (all.length) {
    const cnt = id => all.filter(q => (q.stage || stages[0].id) === id).length;
    h += '<div class="strip" role="group" aria-label="Filter by stage"><button class="stbtn" data-act="filter" data-f="open" aria-pressed="' + (ST.filter === 'open') + '"><b>' + openQuests().length + '</b><span>Open</span><i></i></button>' +
      stages.map((s, n) => '<button class="stbtn' + (cnt(s.id) ? '' : ' zero') + '" data-act="filter" data-f="' + esc(s.id) + '" aria-pressed="' + (ST.filter === s.id) + '"><b>' + cnt(s.id) + '</b><span>' + esc(s.name) + '</span><i class="' + (n <= stageIndex(stages, ST.filter) && stages.some(x => x.id === ST.filter) ? 'on' : '') + '"></i></button>').join('') +
      '<button class="stbtn" data-act="filter" data-f="all" aria-pressed="' + (ST.filter === 'all') + '"><b>' + all.length + '</b><span>All</span><i></i></button></div>';
    h += '<div class="toolbar"><input type="search" id="q" placeholder="Search quests…" value="' + esc(ST.q) + '" aria-label="Search quests"></div>';
  }
  h += list.length ? '<div class="qgrid">' + list.map(q => questCard(q)).join('') + '</div>'
    : emptyBox(all.length ? 'Nothing here' : 'No quests yet', all.length ? 'Try another stage or search.' : 'Write down the first thing someone wants found, made or arranged.', all.length ? '' : '<button class="btn primary" data-act="addquest">+ Add a quest</button>', all.length ? 'empty-drawer' : 'quest-object');
  return h;
}
function viewQuest() {
  const q = questBy(ST.open); if (!q) return backBtn('quests', 'Quests') + emptyBox('Quest not found', 'It may have been removed.');
  const stages = qStages(), finds = ST.data.discoveries.filter(f => f.questId === q.id), comms = ST.data.commissions.filter(c => c.questId === q.id);
  const [img, kind, alt] = questPic(q);
  let h = backBtn('quests', 'Quests');
  h += picture(img, alt, 'Painting · ' + kind, '', kind);
  h += '<article class="detail" data-lkey="quest:' + esc(q.id) + '"><div class="vhead-h"><div><span class="eyebrow">Quest</span><h2>' + esc(q.title) + '</h2></div>' + listenBtn('quest:' + q.id, q.title) + '</div>';
  h += '<p class="meta">' + [seekerName(q) ? 'For ' + esc(seekerName(q)) : '', esc(lineName(q.line)), q.where ? esc(q.where) : ''].filter(Boolean).join(' · ') + '</p>';
  h += '<div class="trackwrap">' + track(stages, q.stage, true) + trackLabel(stages, q.stage) + '</div>';
  h += '<div class="stages" role="group" aria-label="Stage">' + stages.map(s => '<button class="stage" data-act="qstage" data-id="' + esc(q.id) + '" data-stage="' + esc(s.id) + '" aria-pressed="' + ((q.stage || stages[0].id) === s.id) + '">' + esc(s.name) + '</button>').join('') + '</div>';
  if (q.next) h += '<div class="next small-next"><span class="eyebrow">Next step</span><p>' + esc(q.next) + '</p>' + (q.followUp ? duePill(q.followUp) : '') + '</div>';
  else h += '<div class="next small-next"><span class="eyebrow">Next step</span><p>Not written down yet.</p><button class="btn small" data-act="editquest" data-id="' + esc(q.id) + '">Write the next step</button></div>';
  const facts = [['Budget, in their words', q.budget], ['Needed by', fmtDay(q.by)], ['Fee noted', q.fee], ['Came from', q.source]].filter(x => x[1]);
  const detail = (q.brief ? '<h3>The brief</h3><p class="pre">' + esc(q.brief) + '</p>' : '') +
    (facts.length ? '<dl class="facts">' + facts.map(x => '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>').join('') + '</dl>' : '') +
    (q.notes ? '<h3>Notes</h3><p class="pre">' + esc(q.notes) + '</p>' : '');
  h += fold('The brief, budget and notes', detail, false);
  h += '</article>';
  h += '<div class="row"><button class="btn" data-act="editquest" data-id="' + esc(q.id) + '">Edit quest</button><button class="btn" data-act="addcomm" data-quest="' + esc(q.id) + '">+ Commission</button></div>';
  if (finds.length) h += '<section class="block"><h3>Finds for this quest</h3><div class="findgrid">' + finds.map(findCard).join('') + '</div></section>';
  if (comms.length) h += '<section class="block"><h3>Commissions</h3><div class="list">' + comms.map(commCard).join('') + '</div></section>';
  if (q.log && q.log.length) h += '<section class="block">' + fold('History (' + q.log.length + ')', '<ul class="log">' + q.log.slice().reverse().map(l => '<li><span>' + esc(String(l.at || '').slice(0, 10)) + '</span> ' + esc(l.text) + '</li>').join('') + '</ul>') + '</section>';
  return h;
}

function questForm(q) {
  const isNew = !q; q = q || { stage: qStages()[0].id };
  const people = [['', 'Nobody yet']].concat(ST.data.seekers.map(s => [s.id, s.name + (s.org ? ' · ' + s.org : '')]));
  const lines = [['', 'Not chosen']].concat(PLAYBOOK.lines.map(l => [l.id, l.name]));
  dialog('<h2>' + (isNew ? 'Add a quest' : 'Edit quest') + '</h2>' +
    field('What are they looking for?', 'title', q.title, 'maxlength="200" required placeholder="e.g. A 1920s travelling desk"') +
    '<div class="fgrid">' + select('Who is it for?', 'seekerId', people, q.seekerId || '') + field('Or a name', 'seeker', q.seekerId ? '' : q.seeker, 'maxlength="160"') + '</div>' +
    area('The brief', 'brief', q.brief, 4, 'What they want, why, and anything that matters to them') +
    '<div class="fgrid">' + select('Line of work', 'line', lines, q.line || '') + field('Where', 'where', q.where, 'maxlength="200"') + '</div>' +
    '<div class="fgrid">' + field('Budget, in their words', 'budget', q.budget, 'maxlength="120"') + field('Needed by', 'by', q.by, 'type="date"') + '</div>' +
    field('Next step', 'next', q.next, 'maxlength="400" placeholder="e.g. Ask three dealers on the atlas"') +
    '<div class="fgrid">' + field('Follow up on', 'followUp', q.followUp, 'type="date"') + field('Fee noted', 'fee', q.fee, 'maxlength="120" placeholder="What was agreed"') + '</div>' +
    select('Stage', 'stage', qStages().map(s => [s.id, s.name]), q.stage || qStages()[0].id) +
    area('Notes', 'notes', q.notes, 3) +
    formBtns(isNew ? '' : 'quest:' + q.id), f => {
      const title = val(f, 'title'); if (!title) { toast('Give the quest a short title.'); return false; }
      const o = { title, seekerId: val(f, 'seekerId'), seeker: val(f, 'seeker'), brief: val(f, 'brief'), line: val(f, 'line'), where: val(f, 'where'), budget: val(f, 'budget'), by: val(f, 'by'), next: val(f, 'next'), followUp: val(f, 'followUp'), fee: val(f, 'fee'), stage: val(f, 'stage'), notes: val(f, 'notes'), updatedAt: nowIso() };
      if (isNew) { const nq = { id: uid('q'), ...o, source: '', log: [], createdAt: nowIso() }; ST.data.quests.push(nq); commit(); go('quest', { open: nq.id }); }
      else { if (o.stage !== q.stage) (q.log = q.log || []).push({ at: nowIso(), text: 'Moved to ' + stageName(qStages(), o.stage) }); Object.assign(q, o); commit(); }
    });
}

/* ---------------- gatherings ---------------- */
function worlds(g) { return [...new Set((g.guests || []).map(x => (x.world || '').trim()).filter(Boolean))]; }
function guestMix(g) { const n = (g.guests || []).length; if (!n) return 'No guests yet'; const w = worlds(g).length; return n + (n === 1 ? ' guest' : ' guests') + (w ? ' from ' + w + (w === 1 ? ' world' : ' worlds') : ''); }
function viewGatherings() {
  const list = ST.data.gatherings.slice().sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  let h = head('Gatherings', 'Tables worth sitting at', 'Plan a dinner or salon, and check the mix: people from different worlds who would not otherwise meet.', 'sc:gath', '<div class="row"><button class="btn primary" data-act="addgath">+ Plan a gathering</button></div>');
  h += picture('real-coughton-dining', 'The dining room at Coughton Court, Warwickshire, with a long table laid for a meal', 'The dining room at Coughton Court · real photo');
  h += list.length ? '<div class="list">' + list.map(gathCard).join('') + '</div>'
    : emptyBox('No gatherings yet', 'Start with an idea: a theme, a surprising room, and twelve people who should know each other.', '<button class="btn primary" data-act="addgath">+ Plan a gathering</button>', 'gathering-table');
  return h;
}
function viewGathering() {
  const g = ST.data.gatherings.find(x => x.id === ST.open); if (!g) return backBtn('gatherings', 'Gatherings') + emptyBox('Gathering not found', 'It may have been removed.');
  const guests = g.guests || [], w = worlds(g), confirmed = guests.filter(x => x.confirmed).length;
  let h = backBtn('gatherings', 'Gatherings');
  h += '<article class="detail" data-lkey="gath:' + esc(g.id) + '"><div class="vhead-h"><div><span class="eyebrow">Gathering · ' + esc(nameOf(GATH_STATUS, g.status || 'idea')) + '</span><h2>' + esc(g.title) + '</h2></div>' + listenBtn('gath:' + g.id, g.title) + '</div>';
  h += '<p class="meta">' + [g.date ? esc(fmtDay(g.date)) : 'No date yet', esc(g.place)].filter(Boolean).join(' · ') + '</p>';
  h += gathStatusTrack(g);
  h += '<div class="pairdetail">' + tableView(g) + '</div>' + mixBar(g) + worldLegend(g);
  h += '<div class="mix"><div><b>' + guests.length + '</b><span>' + (guests.length === 1 ? 'guest' : 'guests') + '</span></div><div><b>' + w.length + '</b><span>' + (w.length === 1 ? 'world' : 'worlds') + '</span></div><div><b>' + confirmed + '</b><span>confirmed</span></div></div>';
  if (guests.length && w.length < 3) h += '<p class="hint">The mix is narrow so far. A table comes alive when at least three different worlds are represented.</p>';
  const detail = (g.theme ? '<h3>Theme or idea</h3><p class="pre">' + esc(g.theme) + '</p>' : '') + (g.fee ? '<p class="meta">Fee noted: ' + esc(g.fee) + '</p>' : '') + (g.notes ? '<h3>Notes</h3><p class="pre">' + esc(g.notes) + '</p>' : '');
  h += fold('Theme, fee and notes', detail);
  h += '</article>';
  h += '<section class="block"><div class="block-h"><h3>Guest list</h3><button class="btn small" data-act="addguest" data-id="' + esc(g.id) + '">+ Add a guest</button></div>';
  h += guests.length ? '<ul class="guests">' + guests.map(x => '<li><label class="switchrow"><input type="checkbox" class="switch" data-guest-ok="' + esc(x.id) + '" data-id="' + esc(g.id) + '"' + (x.confirmed ? ' checked' : '') + ' aria-label="Confirmed"><span class="g-main"><b>' + esc(x.name) + '</b>' + (x.world ? '<small><i class="wdot" style="background:' + worldColour((x.world || '').trim(), w) + '"></i>' + esc(x.world) + '</small>' : '') + (x.note ? '<small class="muted">' + esc(x.note) + '</small>' : '') + '</span></label><button class="mini" data-act="editguest" data-id="' + esc(g.id) + '" data-guest="' + esc(x.id) + '">Edit</button></li>').join('') + '</ul>' : '<p class="muted small">No guests yet. Add people and note the world each comes from, such as bookbinding, architecture or wine.</p>';
  h += '</section><div class="row"><button class="btn" data-act="editgath" data-id="' + esc(g.id) + '">Edit gathering</button></div>';
  return h;
}

function gathForm(g) {
  const isNew = !g; g = g || { status: 'idea' };
  dialog('<h2>' + (isNew ? 'Plan a gathering' : 'Edit gathering') + '</h2>' + field('Name of the gathering', 'title', g.title, 'maxlength="200" required placeholder="e.g. Twelve strangers, one long table"') +
    '<div class="fgrid">' + field('Date', 'date', g.date, 'type="date"') + field('Place', 'place', g.place, 'maxlength="200"') + '</div>' +
    area('Theme or idea', 'theme', g.theme, 3, 'Why these people, and what makes the room surprising') +
    '<div class="fgrid">' + select('Status', 'status', GATH_STATUS, g.status || 'idea') + field('Fee noted', 'fee', g.fee, 'maxlength="120"') + '</div>' +
    area('Notes', 'notes', g.notes, 3) + formBtns(isNew ? '' : 'gath:' + g.id), f => {
      const title = val(f, 'title'); if (!title) { toast('Give the gathering a name.'); return false; }
      const o = { title, date: val(f, 'date'), place: val(f, 'place'), theme: val(f, 'theme'), status: val(f, 'status'), fee: val(f, 'fee'), notes: val(f, 'notes'), updatedAt: nowIso() };
      if (isNew) { const ng = { id: uid('g'), ...o, guests: [], createdAt: nowIso() }; ST.data.gatherings.push(ng); commit(); go('gathering', { open: ng.id }); }
      else { Object.assign(g, o); commit(); }
    });
}
function guestForm(g, x) {
  const isNew = !x; x = x || {};
  const people = [['', 'Not linked']].concat(ST.data.seekers.map(s => [s.id, s.name]));
  dialog('<h2>' + (isNew ? 'Add a guest' : 'Edit guest') + '</h2>' + field('Name', 'name', x.name, 'maxlength="120" required') +
    field('Their world', 'world', x.world, 'maxlength="120" placeholder="e.g. rare books, architecture, wine" list="worlds"') + '<datalist id="worlds">' + [...new Set(ST.data.gatherings.flatMap(worlds))].map(w => '<option value="' + esc(w) + '">').join('') + '</datalist>' +
    select('Link to someone in People', 'seekerId', people, x.seekerId || '') + area('Note', 'note', x.note, 2, 'Why invite them, or who they should sit beside') +
    '<label class="switchrow"><input type="checkbox" class="switch" name="confirmed"' + (x.confirmed ? ' checked' : '') + '><span>Confirmed</span></label>' +
    formBtns(isNew ? '' : 'guest:' + g.id + ':' + x.id, isNew ? 'Add' : 'Save'), f => {
      const name = val(f, 'name'); if (!name) { toast('Add the guest\'s name.'); return false; }
      const o = { name, world: val(f, 'world'), seekerId: val(f, 'seekerId'), note: val(f, 'note'), confirmed: !!f.elements.confirmed.checked };
      g.guests = g.guests || [];
      if (isNew) g.guests.push({ id: uid('u'), ...o }); else Object.assign(x, o);
      g.updatedAt = nowIso(); commit();
    });
}

/* ---------------- people ---------------- */
function viewPeople() {
  let list = ST.data.seekers.slice().sort((a, b) => a.name.localeCompare(b.name));
  if (ST.kind) list = list.filter(s => s.kind === ST.kind);
  if (ST.q) { const s = ST.q.toLowerCase(); list = list.filter(x => [x.name, x.org, x.interests, x.notes].join(' ').toLowerCase().includes(s)); }
  let h = head('People', 'Seekers, patrons and hosts', 'The people who want something found, who fund or commission work, and who open their doors.', 'sc:people', '<div class="row"><button class="btn primary" data-act="addperson">+ Add a person</button></div>');
  if (ST.data.seekers.length) {
    h += '<div class="kindtiles" role="group" aria-label="Filter by kind"><button class="ktile" data-act="kind" data-kind="" aria-pressed="' + (!ST.kind) + '"><span class="avatar" style="background:var(--deep)">∗</span>All <small>' + ST.data.seekers.length + '</small></button>' +
      SEEKER_KINDS.filter(k => ST.data.seekers.some(s => s.kind === k[0])).map(k => '<button class="ktile" data-act="kind" data-kind="' + k[0] + '" aria-pressed="' + (ST.kind === k[0]) + '"><span class="avatar k-' + k[0] + '">' + esc(k[1].charAt(0)) + '</span>' + k[1] + ' <small>' + ST.data.seekers.filter(s => s.kind === k[0]).length + '</small></button>').join('') + '</div>';
    h += '<div class="toolbar"><input type="search" id="q" placeholder="Search people…" value="' + esc(ST.q) + '" aria-label="Search people"></div>';
  }
  h += list.length ? '<div class="pgrid">' + list.map(personCard).join('') + '</div>'
    : emptyBox(ST.data.seekers.length ? 'Nobody matches' : 'No people yet', ST.data.seekers.length ? 'Try another filter.' : 'Add the first client, patron, host or maker you meet.', ST.data.seekers.length ? '' : '<button class="btn primary" data-act="addperson">+ Add a person</button>', 'people-cards');
  h += '<p class="muted small" style="margin-top:14px">Looking for organisations that commission this kind of work? See <button class="linkbtn" data-act="go" data-view="commissioners">Commissioners</button>.</p>';
  return h;
}

function viewPerson() {
  const s = seekerBy(ST.open); if (!s) return backBtn('people', 'People') + emptyBox('Not found', 'This person may have been removed.');
  const qs = ST.data.quests.filter(q => q.seekerId === s.id), cs = ST.data.commissions.filter(c => c.seekerId === s.id);
  let h = backBtn('people', 'People');
  const gs = ST.data.gatherings.filter(g => (g.guests || []).some(x => x.seekerId === s.id));
  h += '<article class="detail" data-lkey="person:' + esc(s.id) + '"><div class="phead">' + avatar(s, true) + '<div class="vhead-h" style="flex:1"><div><span class="eyebrow">' + esc(nameOf(SEEKER_KINDS, s.kind, 'Person')) + '</span><h2>' + esc(s.name) + '</h2></div>' + listenBtn('person:' + s.id, s.name) + '</div></div>';
  if (qs.length || cs.length || gs.length) h += '<div class="links">' + (qs.length ? pill(qs.length + (qs.length === 1 ? ' quest' : ' quests')) : '') + (cs.length ? pill(cs.length + (cs.length === 1 ? ' commission' : ' commissions')) : '') + (gs.length ? pill(gs.length + (gs.length === 1 ? ' gathering' : ' gatherings')) : '') + '</div>';
  if (s.org) h += '<p class="meta">' + esc(s.org) + '</p>';
  if (s.interests) h += '<h3>Interests</h3><p class="pre">' + esc(s.interests) + '</p>';
  const c = [];
  if (s.email) c.push('<a href="mailto:' + esc(s.email) + '">' + esc(s.email) + '</a>');
  if (s.phone) c.push('<a href="tel:' + esc(s.phone.replace(/[^\d+]/g, '')) + '">' + esc(s.phone) + '</a>');
  if (s.website) c.push('<a href="' + esc(s.website) + '" target="_blank" rel="noopener">Website</a>');
  if (s.contact) c.push(esc(s.contact));

  if (s.followUp) h += '<p>Follow up: ' + duePill(s.followUp) + (s.followNote ? ' ' + esc(s.followNote) : '') + '</p>';
  const priv = (c.length ? '<h3>Contact</h3><p>' + c.join(' · ') + '</p>' : '') + (s.notes ? '<h3>Notes</h3><p class="pre">' + esc(s.notes) + '</p>' : '');
  h += fold('Contact and notes', priv);
  h += '</article><div class="row"><button class="btn" data-act="editperson" data-id="' + esc(s.id) + '">Edit</button><button class="btn" data-act="addquest" data-seeker="' + esc(s.id) + '">+ Quest for them</button></div>';
  if (qs.length) h += '<section class="block"><h3>Their quests</h3><div class="qgrid">' + qs.map(q => questCard(q, true)).join('') + '</div></section>';
  if (cs.length) h += '<section class="block"><h3>Commissions</h3><div class="list">' + cs.map(commCard).join('') + '</div></section>';
  if (gs.length) h += '<section class="block"><h3>Gatherings they are invited to</h3><div class="list">' + gs.map(gathCard).join('') + '</div></section>';
  return h;
}
function personForm(s, preset) {
  const isNew = !s; s = s || preset || { kind: 'client' };
  dialog('<h2>' + (isNew ? 'Add a person' : 'Edit') + '</h2>' + field('Name', 'name', s.name, 'maxlength="160" required') +
    '<div class="fgrid">' + select('Kind', 'kind', SEEKER_KINDS, s.kind || 'client') + field('Organisation', 'org', s.org, 'maxlength="160"') + '</div>' +
    area('What they care about', 'interests', s.interests, 2, 'Crafts, places, objects or experiences they love') +
    '<div class="fgrid">' + field('Email', 'email', s.email, 'type="email" maxlength="200"') + field('Phone', 'phone', s.phone, 'type="tel" maxlength="60"') + '</div>' +
    '<div class="fgrid">' + field('Website', 'website', s.website, 'type="url" maxlength="300" placeholder="https://"') + field('Other contact route', 'contact', s.contact, 'maxlength="600"') + '</div>' +
    '<div class="fgrid">' + field('Follow up on', 'followUp', s.followUp, 'type="date"') + field('Follow-up note', 'followNote', s.followNote, 'maxlength="600"') + '</div>' +
    area('Notes', 'notes', s.notes, 3) + formBtns(isNew ? '' : 'person:' + s.id), f => {
      const name = val(f, 'name'); if (!name) { toast('Add a name.'); return false; }
      let website = val(f, 'website'); if (website && !/^https?:\/\//.test(website)) website = 'https://' + website;
      const o = { name, kind: val(f, 'kind'), org: val(f, 'org'), interests: val(f, 'interests'), email: val(f, 'email'), phone: val(f, 'phone'), website, contact: val(f, 'contact'), followUp: val(f, 'followUp'), followNote: val(f, 'followNote'), notes: val(f, 'notes'), updatedAt: nowIso() };
      if (isNew) { const ns = { id: uid('s'), ...o, prospectId: s.prospectId || '', log: [], createdAt: nowIso() }; ST.data.seekers.push(ns); commit(); go('person', { open: ns.id }); }
      else { Object.assign(s, o); commit(); }
    });
}

/* ---------------- pairings ---------------- */
function pairCard(p) {
  return '<button class="paircard" data-act="pairing" data-id="' + esc(p.id) + '">' + pairView(p, true) + '<span class="tracklab" style="text-align:center">' + esc(nameOf(PAIR_STATUS, p.status || 'idea')) + '</span>' + (p.idea ? '<span class="pairidea">' + esc(p.idea) + '</span>' : '') + '</button>';
}
function viewPairings() {
  const list = ST.data.pairings;
  let h = backBtn('more', 'More') + head('Pairings', 'Unlikely collaborations', 'Two makers, places or trades that would never normally meet, and the idea that could bring them together.', 'sc:pair', '<div class="row"><button class="btn primary" data-act="addpair">+ Add a pairing</button></div>');
  h += picture('pairing', 'Painting: two sisters playing chess against each other while a third watches, by Sofonisba Anguissola', 'Painting · two crafts, one table');
  h += list.length ? '<div class="pairgrid">' + list.map(pairCard).join('') + '</div>'
    : emptyBox('No pairings yet', 'Think of a saddler and a speaker maker, or a bookbinder and a perfumer. Write down what they might make together.', '<button class="btn primary" data-act="addpair">+ Add a pairing</button>', 'pairing');
  return h;
}
function viewPairing() {
  const p = ST.data.pairings.find(x => x.id === ST.open); if (!p) return backBtn('pairings', 'Pairings') + emptyBox('Not found', 'This pairing may have been removed.');
  let h = backBtn('pairings', 'Pairings');
  h += '<article class="detail" data-lkey="pair:' + esc(p.id) + '"><div class="vhead-h"><div><span class="eyebrow">Pairing</span><h2>' + esc(p.a) + ' <span class="times">×</span> ' + esc(p.b) + '</h2></div>' + listenBtn('pair:' + p.id, p.a + ' and ' + p.b) + '</div>';
  h += '<div class="pairdetail">' + pairView(p) + '<p class="tracklab" style="text-align:center;margin:0 0 6px">' + esc(nameOf(PAIR_STATUS, p.status || 'idea')) + '</p></div>';
  h += '<div class="stages" role="group" aria-label="Status">' + PAIR_STATUS.map(s => '<button class="stage" data-act="pstatus" data-id="' + esc(p.id) + '" data-stage="' + s[0] + '" aria-pressed="' + ((p.status || 'idea') === s[0]) + '">' + s[1] + '</button>').join('') + '</div>';
  if (p.idea) h += '<h3>The idea</h3><p class="pre">' + esc(p.idea) + '</p>';
  h += fold('Notes', p.notes ? '<p class="pre">' + esc(p.notes) + '</p>' : '');
  h += '</article><div class="row"><button class="btn" data-act="editpair" data-id="' + esc(p.id) + '">Edit pairing</button></div>';
  return h;
}


function pairForm(p) {
  const isNew = !p; p = p || { status: 'idea' };
  dialog('<h2>' + (isNew ? 'Add a pairing' : 'Edit pairing') + '</h2><div class="fgrid">' + field('First maker or place', 'a', p.a, 'maxlength="160" required') + field('Second maker or place', 'b', p.b, 'maxlength="160" required') + '</div>' +
    area('What could they make or do together?', 'idea', p.idea, 3) + select('Status', 'status', PAIR_STATUS, p.status || 'idea') + area('Notes', 'notes', p.notes, 3) + formBtns(isNew ? '' : 'pair:' + p.id), f => {
      const a = val(f, 'a'), b = val(f, 'b'); if (!a || !b) { toast('Name both sides of the pairing.'); return false; }
      const o = { a, b, idea: val(f, 'idea'), status: val(f, 'status'), notes: val(f, 'notes'), updatedAt: nowIso() };
      if (isNew) { const np = { id: uid('p'), ...o, createdAt: nowIso() }; ST.data.pairings.push(np); commit(); go('pairing', { open: np.id }); } else { Object.assign(p, o); commit(); }
    });
}

/* ---------------- commissions ---------------- */
function commCard(c) {
  const s = c.seekerId && seekerBy(c.seekerId), stages = cStages();
  return '<button class="ccard" data-act="commission" data-id="' + esc(c.id) + '">' + vh('commission', 'Painting: a painter holding brushes and working on a portrait beside his daughter, by Charles Willson Peale') +
    '<span class="ccard-main"><span class="item-t">' + esc(c.title) + '</span><span class="item-s">' + esc([c.maker ? 'Made by ' + c.maker : '', s ? 'For ' + s.name : '', c.fee ? 'Fee: ' + c.fee : ''].filter(Boolean).join(' · ')) + '</span>' +
    track(stages, c.stage) + '<span class="tracklab">' + esc(stageName(stages, c.stage)) + (c.due ? ' · due ' + esc(fmtDay(c.due)) : '') + '</span>' + (c.due && c.due <= todayStr() && c.stage !== lastStage(stages) ? duePill(c.due) : '') + '</span></button>';
}
function viewCommissions() {
  const list = ST.data.commissions;
  let h = backBtn('more', 'More') + head('Commissions', 'Work in hand', 'Pieces and experiences being made or arranged, with the fee noted as agreed.', 'sc:comm', '<div class="row"><button class="btn primary" data-act="addcomm">+ Add a commission</button></div>');
  h += picture('real-collar-workshop', 'The collar maker\'s workshop at the open-air museum Bachten de Kupe, Alveringem, with sewing machines and harnesses', 'A collar maker\'s workshop, Bachten de Kupe · real photo');
  h += list.length ? '<div class="list">' + list.map(commCard).join('') + '</div>'
    : emptyBox('No commissions yet', 'When a quest turns into something being made or arranged, track it here.', '<button class="btn primary" data-act="addcomm">+ Add a commission</button>', 'commission');
  return h;
}
function viewCommission() {
  const c = ST.data.commissions.find(x => x.id === ST.open); if (!c) return backBtn('commissions', 'Commissions') + emptyBox('Not found', 'This commission may have been removed.');
  const s = c.seekerId && seekerBy(c.seekerId), q = c.questId && questBy(c.questId), stages = cStages();
  let h = backBtn('commissions', 'Commissions');
  h += picture('commission', 'Painting: a painter holding brushes and working on a portrait beside his daughter, by Charles Willson Peale', 'Painting');
  h += '<article class="detail" data-lkey="comm:' + esc(c.id) + '"><div class="vhead-h"><div><span class="eyebrow">Commission</span><h2>' + esc(c.title) + '</h2></div>' + listenBtn('comm:' + c.id, c.title) + '</div>';
  h += '<div class="trackwrap">' + track(stages, c.stage, true) + trackLabel(stages, c.stage) + '</div>';
  h += '<div class="stages" role="group" aria-label="Stage">' + stages.map(x => '<button class="stage" data-act="cstage" data-id="' + esc(c.id) + '" data-stage="' + esc(x.id) + '" aria-pressed="' + ((c.stage || stages[0].id) === x.id) + '">' + esc(x.name) + '</button>').join('') + '</div>';
  h += '<div class="flow"><span class="fn"><small>Made by</small><b>' + esc(c.maker || 'Not noted') + '</b></span><span class="fa" aria-hidden="true">→</span>' +
    (s ? '<button class="fn" data-act="person" data-id="' + esc(s.id) + '"><small>For</small><b>' + esc(s.name) + '</b></button>' : '<span class="fn"><small>For</small><b>Not noted</b></span>') + '</div>';
  const facts = [['Fee noted', c.fee], ['Due', fmtDay(c.due)]].filter(x => x[1]);
  if (facts.length) h += '<dl class="facts">' + facts.map(x => '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>').join('') + '</dl>';
  if (c.due) h += '<p>' + duePill(c.due) + '</p>';
  if (q) h += '<p>From the quest <button class="linkbtn" data-act="quest" data-id="' + esc(q.id) + '">' + esc(q.title) + '</button></p>';
  h += fold('Notes', c.notes ? '<p class="pre">' + esc(c.notes) + '</p>' : '');
  h += '</article><div class="row"><button class="btn" data-act="editcomm" data-id="' + esc(c.id) + '">Edit commission</button></div>';
  return h;
}


function commForm(c, questId) {
  const isNew = !c; c = c || { stage: cStages()[0].id, questId: questId || '' };
  if (isNew && questId) { const q = questBy(questId); if (q) c = { ...c, title: q.title, seekerId: q.seekerId, fee: q.fee }; }
  const people = [['', 'Nobody yet']].concat(ST.data.seekers.map(s => [s.id, s.name]));
  const quests = [['', 'None']].concat(ST.data.quests.map(q => [q.id, q.title]));
  dialog('<h2>' + (isNew ? 'Add a commission' : 'Edit commission') + '</h2>' + field('What is being made or arranged?', 'title', c.title, 'maxlength="200" required') +
    '<div class="fgrid">' + field('Maker or host', 'maker', c.maker, 'maxlength="160"') + select('For', 'seekerId', people, c.seekerId || '') + '</div>' +
    '<div class="fgrid">' + field('Fee noted', 'fee', c.fee, 'maxlength="120" placeholder="As agreed, in writing"') + field('Due', 'due', c.due, 'type="date"') + '</div>' +
    '<div class="fgrid">' + select('Stage', 'stage', cStages().map(s => [s.id, s.name]), c.stage || cStages()[0].id) + select('From quest', 'questId', quests, c.questId || '') + '</div>' +
    area('Notes', 'notes', c.notes, 3) + formBtns(isNew ? '' : 'comm:' + c.id), f => {
      const title = val(f, 'title'); if (!title) { toast('Say what is being made or arranged.'); return false; }
      const o = { title, maker: val(f, 'maker'), seekerId: val(f, 'seekerId'), fee: val(f, 'fee'), due: val(f, 'due'), stage: val(f, 'stage'), questId: val(f, 'questId'), notes: val(f, 'notes'), updatedAt: nowIso() };
      if (isNew) { const nc = { id: uid('c'), ...o, log: [], createdAt: nowIso() }; ST.data.commissions.push(nc); commit(); go('commission', { open: nc.id }); }
      else { if (o.stage !== c.stage) (c.log = c.log || []).push({ at: nowIso(), text: 'Moved to ' + stageName(cStages(), o.stage) }); Object.assign(c, o); commit(); }
    });
}

/* ---------------- commissioners (researched organisations) ---------------- */
async function loadComm() { if (ST.comm) return; try { ST.comm = await (await fetch('commissioners.json', { cache: 'no-cache' })).json(); } catch (e) { ST.comm = { groups: [], items: [] }; } render(); }
function viewCommissioners() {
  loadComm();
  const c = ST.comm || { groups: [], items: [] };
  let h = backBtn('more', 'More') + head('Commissioners', 'Who commissions this kind of work', 'Real organisations that arrange, fund or commission rare finds, craft, private places, locations and gatherings. Public contact routes only.', 'sc:commrs');
  if (!ST.comm) return h + '<p class="muted">Loading…</p>';
  let items = c.items; if (ST.kind) items = items.filter(x => x.group === ST.kind);
  h += '<div class="gtiles" role="group" aria-label="Filter by kind of organisation"><button class="gtile all" data-act="kind" data-kind="" aria-pressed="' + (!ST.kind) + '">All ' + c.items.length + '</button>' +
    c.groups.map(g => { const [img, alt] = groupPic(g.id); return '<button class="gtile" data-act="kind" data-kind="' + g.id + '" aria-pressed="' + (ST.kind === g.id) + '">' + vh(img, alt) + '<span class="tn">' + c.items.filter(x => x.group === g.id).length + '</span><span class="tl">' + esc(g.name) + '</span></button>'; }).join('') + '</div>';
  for (const g of c.groups) {
    const gi = items.filter(x => x.group === g.id); if (!gi.length) continue;
    const [img, alt] = groupPic(g.id);
    h += '<section class="block"><h3 class="group-h">' + esc(g.name) + '</h3><p class="muted small">' + esc(g.note) + '</p><div class="list">' + gi.map(x => '<button class="cmr" data-act="commissioner" data-id="' + esc(x.id) + '">' + vh(img, '', 'gicon') + '<span class="item-main"><span class="item-t">' + esc(x.name) + '</span><span class="item-s">' + esc(x.kind) + '</span></span>' + (ST.data.seekers.some(s => s.prospectId === x.id) ? pill('In People', 'ok') : '') + '<span class="chev" aria-hidden="true">›</span></button>').join('') + '</div></section>';
  }
  h += '<p class="fine">Checked against each organisation\'s own website, ' + esc(c.checked || '') + '. Group pictures are public-domain paintings, except the dealer group, which shows antique cameras at Portobello Road Market.</p>';
  return h;
}

function viewCommissioner() {
  loadComm();
  const x = ST.comm && ST.comm.items.find(i => i.id === ST.open); if (!x) return backBtn('commissioners', 'Commissioners') + '<p class="muted">Loading…</p>';
  const added = ST.data.seekers.find(s => s.prospectId === x.id);
  const g = (ST.comm.groups.find(g => g.id === x.group) || {});
  const [img, alt] = groupPic(x.group);
  let h = backBtn('commissioners', 'Commissioners');
  h += picture(img, alt, (img.startsWith('real-') ? 'Real photo · ' : 'Painting · ') + esc(g.name || ''));
  h += '<article class="detail" data-lkey="commr:' + esc(x.id) + '"><div class="vhead-h"><div><span class="eyebrow">' + esc(g.name || '') + '</span><h2>' + esc(x.name) + '</h2></div>' + listenBtn('commr:' + x.id, x.name) + '</div>';
  h += '<p class="meta">' + esc(x.kind) + '</p><h3>What they do</h3><p>' + esc(x.does) + '</p><h3>Why they might matter to you</h3><p>' + esc(x.why) + '</p>';
  h += '<div class="row"><a class="btn" href="' + esc(x.website) + '" target="_blank" rel="noopener">Website</a>' + (x.contact && x.contact !== x.website ? '<a class="btn" href="' + esc(x.contact) + '" target="_blank" rel="noopener">' + esc(x.contactLabel || 'Contact') + '</a>' : '') + '</div>';
  h += '<p class="sources fine">Sources: ' + (x.sources || []).map(s => '<a href="' + esc(s) + '" target="_blank" rel="noopener">' + esc(s.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]) + '</a>').join(', ') + ' · checked ' + esc(ST.comm.checked) + '</p></article>';
  h += added ? '<p><button class="btn" data-act="person" data-id="' + esc(added.id) + '">Open in People</button></p>' : '<button class="btn primary" data-act="addcommr" data-id="' + esc(x.id) + '">Add to People</button>';
  return h;
}


/* ---------------- enquiries ---------------- */
function viewEnquiries() {
  let h = backBtn('more', 'More') + head('Enquiries', 'Notes from your enquiry page', 'Nothing joins your quests until you accept it.', 'sc:enq');
  if (ST.inboxErr) h += '<p class="muted">' + esc(ST.inboxErr) + '</p>';
  const items = ST.inbox || [];
  if (!items.length) h += emptyBox('No enquiries waiting', 'When someone fills in your enquiry page, their note appears here.', '', 'enquiry-letter');
  for (const s of items) {
    h += '<article class="enq">' + vh(ENQ_PIC[s.kind] || 'enquiry-letter', '') + '<div class="enq-main"><div class="block-h"><h3>' + esc(s.name || 'Someone') + '</h3><span class="fine">' + esc(String(s.receivedAt || '').slice(0, 10)) + '</span></div>';
    h += '<p class="meta">' + esc(s.kind ? (ENQUIRY_WORDS[s.kind] || s.kind) : 'Earlier sign-up (before the enquiry page)') + '</p>';
    if (s.trades) h += '<p class="pre">' + esc(s.trades) + '</p>';
    const rows = [['About them', s.background], ['Where', s.locations], ['Budget', s.budget], ['More', s.plans], ['Email', s.email], ['Phone', s.phone]].filter(x => x[1]);
    h += fold('Details and contact', rows.length ? '<dl class="facts">' + rows.map(x => '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>').join('') + '</dl>' : '');
    h += '</div><div class="row"><button class="btn primary" data-act="approve" data-id="' + esc(s.id) + '">' + (s.kind ? 'Accept as a quest' : 'Move to earlier list') + '</button><button class="btn" data-act="decline" data-id="' + esc(s.id) + '">Decline</button></div></article>';
  }
  h += enquiryLinkCard();
  return h;
}


async function decideEnquiry(id, approve) {
  const s = (ST.inbox || []).find(x => x.id === id); if (!s) return;
  const ok = approve ? true : await askConfirm('Decline this enquiry?', 'It will be deleted from the enquiries inbox.', 'Decline');
  if (!ok) return;
  if (ST.dirty) await push();
  try {
    const r = await fetch(SYNC_URL + '/intake/' + (approve ? 'approve' : 'decline'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Key': KEY() }, body: JSON.stringify({ id }) });
    if (!r.ok) throw new Error();
    ST.inbox = ST.inbox.filter(x => x.id !== id);
    if (approve) { await pull(true); toast(s.kind ? 'Added to your quests' : 'Moved to the earlier list');
      if (s.kind && ['maker', 'host', 'patron'].includes(s.kind)) toast('Added as a quest. You can also add them to People.'); }
    else toast('Enquiry declined');
  } catch (e) { toast('That did not work. Try again.'); }
  render();
}

/* ---------------- finds (from the atlas field notes) ---------------- */
function findCard(f) {
  const q = f.questId && questBy(f.questId);
  return '<div class="findcard"><span class="item-t">' + esc(f.title) + '</span><span class="item-s">' + esc([f.town, f.country].filter(Boolean).join(', ')) + '</span>' +
    (q ? '<button class="linkbtn fq" data-act="quest" data-id="' + esc(q.id) + '">For: ' + esc(q.title) + '</button>' : '') + pill(DISC_STATUS[f.status] || 'Noted') + '</div>';
}
function viewFinds() {
  const list = ST.data.discoveries.slice().sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
  let h = backBtn('more', 'More') + head('Finds', 'What you have discovered', 'Field notes logged on The Curiosity Atlas appear here, so you can match them to quests.', 'sc:finds');
  h += picture('real-francke-cabinet', 'The Cabinet of Artefacts and Natural Curiosities at the Francke Foundations, with a large armillary sphere and glass cabinets', 'The Francke Foundations\' cabinet of curiosities · real photo');
  h += list.length ? '<div class="findgrid">' + list.map(findCard).join('') + '</div>'
    : emptyBox('No finds yet', 'Log finds in Field notes on the atlas, or tap “Log a find here” on a place.', '', 'finds');
  h += '<p style="margin-top:14px"><a class="btn" href="' + ATLAS_URL + '">Open The Curiosity Atlas</a></p>';
  return h;
}


/* ---------------- playbook ---------------- */
async function loadPlaybook() { try { PLAYBOOK = await (await fetch('playbook.json', { cache: 'no-cache' })).json(); } catch (e) { PLAYBOOK = { lines: [] }; } render(); }
const tried = () => { try { return JSON.parse(localStorage.getItem(LS.tried) || '{}'); } catch (e) { return {}; } };
function viewPlaybook() {
  if (ST.view === 'pb' && ST.open) return viewPbLine();
  const t = tried(), lines = PLAYBOOK.lines;
  let h = backBtn('more', 'More') + head('Playbook', 'Ways to make a living by connecting', lines.length + ' lines of work built on discovery, from hunting rare objects and opening hidden places to bringing people together.', 'sc:pb');
  h += picture('playbook', 'Painting: an astronomer reaching toward a celestial globe, with an open book and chart before him, by Johannes Vermeer', 'Painting');
  const nt = lines.filter(l => t[l.id]).length;
  h += '<div class="triedring">' + ring(nt, lines.length, '<b>' + nt + '</b> of ' + lines.length + ' tried').replace('class="ring"', 'class="ring" style="margin:0"') + '</div>';
  const order = lines.filter(l => l.site === 'seekers').concat(lines.filter(l => l.site !== 'seekers'));
  const groups = [...new Set(order.map(l => l.group))];
  for (const g of groups) {
    const gl = order.filter(l => l.group === g); if (!gl.length) continue;
    const [img, alt, kind] = PB_GROUP_PIC[g] || ['playbook', 'Painting: an astronomer reaching toward a celestial globe, with an open book and chart before him, by Johannes Vermeer', 'Painting'];
    h += '<section class="block"><div class="pbgroup">' + vh(img, alt) + '<div><h3 class="group-h" style="margin:0">' + esc(g) + '</h3><p class="fine">' + kind + ' · ' + gl.filter(l => t[l.id]).length + ' of ' + gl.length + ' tried</p></div></div><div class="list">' +
      gl.map(l => '<button class="pbline" data-act="pb" data-id="' + esc(l.id) + '">' + vh(PB_LINE_PIC[l.id] || 'playbook', '', 'gicon') + '<span class="item-main"><span class="item-t">' + esc(l.name) + '</span><span class="item-s">' + esc(l.short) + '</span></span>' + (t[l.id] ? pill('Tried', 'ok') : '') + (l.site !== 'seekers' ? '<span class="fine">Atlas</span>' : '') + '<span class="chev" aria-hidden="true">›</span></button>').join('') + '</div></section>';
  }
  return h;
}
function viewPbLine() {
  const l = PLAYBOOK.lines.find(x => x.id === ST.open); if (!l) return backBtn('playbook', 'Playbook');
  const t = tried();
  let h = backBtn('playbook', 'Playbook') + picture(PB_LINE_PIC[l.id] || 'playbook', PB_REAL[PB_LINE_PIC[l.id]] ? PB_REAL[PB_LINE_PIC[l.id]][0] : (PAINTING_ALTS[PB_LINE_PIC[l.id] || 'playbook']), PB_REAL[PB_LINE_PIC[l.id]] ? PB_REAL[PB_LINE_PIC[l.id]][1] : 'Painting') +
    '<article class="detail pb"><span class="eyebrow">' + esc(l.group) + '</span><div class="vhead-h"><h2>' + esc(l.name) + '</h2>' + listenBtn('pb:' + l.id, l.name) + '</div><div data-lkey="pb:' + l.id + '"><p class="lede">' + esc(l.short) + '</p>';
  for (const [k, label] of [['say', 'What to say'], ['start', 'How to start this week'], ['day', 'What a day looks like'], ['paid', 'How you get paid'], ['licence', 'Rules to check']]) {
    if (!l[k]) continue;
    const body = '<p' + (k === 'say' ? ' class="say"' : '') + '>' + esc(l[k]) + '</p>';
    h += (k === 'say' || k === 'start') ? '<h3>' + label + '</h3>' + body : fold(label, body);
  }
  h += '</div><label class="switchrow"><input type="checkbox" class="switch" data-tried="' + esc(l.id) + '"' + (t[l.id] ? ' checked' : '') + '><span>I have tried this</span></label>';
  if (l.site !== 'seekers') h += '<p class="fine">The places to visit for this line are on <a href="' + ATLAS_URL + '">The Curiosity Atlas</a> map.</p>';
  return h + '</article>';
}


/* ---------------- more ---------------- */
function viewMore() {
  const d = ST.data, waiting = (ST.inbox || []).length;
  let h = head('More', 'The rest of the cabinet', 'Kept out of the way until you need it.', 'sc:more');
  const tiles = [
    ['pairings', 'pairing', 'Pairings', 'Unlikely collaborations', d.pairings.length],
    ['commissions', 'commission', 'Commissions', 'Work in hand', d.commissions.length],
    ['commissioners', 'real-portobello-cameras', 'Commissioners', 'Who commissions this work', ST.comm ? ST.comm.items.length : ''],
    ['enquiries', 'enquiry-letter', 'Enquiries', 'From your enquiry page', waiting || ''],
    ['finds', 'finds', 'Finds', 'Field notes from the atlas', d.discoveries.length],
    ['playbook', 'playbook', 'Playbook', 'Lines of work', PLAYBOOK.lines.length],
  ].filter(x => SHOW_FINDS || x[0] !== 'finds');
  h += '<div class="moregrid">' + tiles.map(x => '<button class="moretile" data-act="go" data-view="' + x[0] + '">' + vh(x[1], '') + (x[4] !== '' ? '<span class="tn' + (x[0] === 'enquiries' && waiting ? ' alert' : '') + '">' + x[4] + '</span>' : '') + '<span class="tl"><b>' + x[2] + '</b><small>' + x[3] + '</small></span></button>').join('') + '</div>';
  h += '<section class="block"><div class="block-h"><h3>Stage names</h3></div><p class="muted small">Rename the stages quests and commissions move through.</p><div class="row"><button class="btn small" data-act="stages" data-which="quest">Quest stages</button><button class="btn small" data-act="stages" data-which="commission">Commission stages</button></div></section>';
  const old = ST.old;
  if (old && ((old.buyers || []).length || (old.deals || []).length)) {
    h += '<details class="block archive"><summary>Earlier buyer list (' + (old.buyers || []).length + ')</summary><p class="muted small">Kept from before the makeover, read only. Nothing here has been deleted.</p><ul class="log">' + (old.buyers || []).map(b => '<li>' + esc(b.name || 'Unnamed') + '</li>').join('') + '</ul></details>';
  }
  h += '<p class="fine">Shares private storage and the passphrase with <a href="' + ATLAS_URL + '">The Curiosity Atlas</a>.</p>';
  return h;
}

function stagesForm(which) {
  const list = which === 'quest' ? qStages() : cStages();
  dialog('<h2>' + (which === 'quest' ? 'Quest stages' : 'Commission stages') + '</h2><p class="muted small">One name per line, in order.</p>' + area('Stages', 'names', list.map(s => s.name).join('\n'), 6) + formBtns(''), f => {
    const names = val(f, 'names').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 20); if (!names.length) return false;
    const next = names.map((n, i) => { const old = list.find(s => s.name === n) || list[i]; return { id: old && !names.slice(0, i).includes(old.name) ? old.id : uid('st'), name: n }; });
    if (which === 'quest') ST.data.questStages = next; else ST.data.commissionStages = next;
    commit();
  });
}

/* ---------------- render ---------------- */
function lockScreen() {
  return '<section class="lock" data-lkey="sc:lock">' + picture('lock-cabinet', 'Painting: a closed, dark cabinet with rows of shut drawers, attributed to Carlo Manieri', '', 'lockpic') + '<span class="empty-mark" aria-hidden="true" hidden><svg viewBox="0 0 48 48"><rect x="11" y="21" width="26" height="19" rx="3"/><path d="M17 21v-6a7 7 0 0 1 14 0v6"/><circle cx="24" cy="30" r="2.5"/></svg></span><div class="vhead-h" style="justify-content:center"><h2>The cabinet is private</h2>' + listenBtn('sc:lock', 'private cabinet') + '</div><p class="lede">Quests, people, gatherings and commissions are kept behind your passphrase, the same one as The Curiosity Atlas.</p><form id="unlock" class="unlock"><label class="field"><span>Passphrase</span><input type="password" id="pass" autocomplete="current-password" required></label><p class="err" id="unlockerr" role="alert"></p><button class="btn primary" type="submit">Unlock</button></form></section>';
}
function render() {
  const app = $('#app'), tabs = $('#tabs');
  const unlocked = PREVIEW ? !!ST.data : !!KEY();
  $('#btn-lock').hidden = !KEY() || PREVIEW;
  if (!unlocked) { app.innerHTML = lockScreen(); tabs.hidden = true; paintState(); return; }
  if (!ST.data) { app.innerHTML = '<p class="muted">Opening the cabinet…</p>'; return; }
  tabs.hidden = false;
  let h = '';
  if (ST.conflict) h += '<div class="conflict"><b>Changed on another device.</b> Choose which version to keep.<div class="row"><button class="btn small" data-act="useother">Use the other version</button><button class="btn small" data-act="keepmine">Keep this one</button></div></div>';
  if (!SHOW_FINDS && ST.view === 'finds') ST.view = 'more';
  const v = ST.view;
  h += v === 'today' ? viewToday() : v === 'quests' ? viewQuests() : v === 'quest' ? viewQuest() : v === 'gatherings' ? viewGatherings() : v === 'gathering' ? viewGathering() : v === 'people' ? viewPeople() : v === 'person' ? viewPerson() : v === 'pairings' ? viewPairings() : v === 'pairing' ? viewPairing() : v === 'commissions' ? viewCommissions() : v === 'commission' ? viewCommission() : v === 'commissioners' ? viewCommissioners() : v === 'commissioner' ? viewCommissioner() : v === 'enquiries' ? viewEnquiries() : (v === 'playbook' || v === 'pb') ? viewPlaybook() : v === 'finds' ? viewFinds() : viewMore();
  h += '<footer class="foot"><span>The Seekers\' Cabinet</span><a href="' + ATLAS_URL + '">The Curiosity Atlas ›</a></footer>' + creditsBlock();
  app.innerHTML = h;
  const top = PARENT[v] || v;
  tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-current', b.dataset.view === top ? 'page' : 'false'));
  const n = (ST.inbox || []).length, badge = $('#inbox-n'); if (badge) { badge.hidden = !n; badge.textContent = n; }
  paintState(); Listen.refresh();
}

/* ---------------- events ---------------- */
const find = (arr, id) => arr.find(x => x.id === id);
document.addEventListener('click', async e => {
  const del = e.target.closest('[data-del]');
  if (del) {
    e.preventDefault();
    const [kind, id, sub] = del.dataset.del.split(':');
    const labels = { quest: 'this quest', gath: 'this gathering', guest: 'this guest', person: 'this person', pair: 'this pairing', comm: 'this commission' };
    if (!await askConfirm('Remove ' + labels[kind] + '?', 'This cannot be undone.', 'Remove')) return;
    $('#dlg').close();
    const d = ST.data;
    if (kind === 'quest') { d.quests = d.quests.filter(x => x.id !== id); commit(); go('quests'); }
    if (kind === 'gath') { d.gatherings = d.gatherings.filter(x => x.id !== id); commit(); go('gatherings'); }
    if (kind === 'guest') { const g = find(d.gatherings, id); if (g) g.guests = (g.guests || []).filter(x => x.id !== sub); commit(); }
    if (kind === 'person') { d.seekers = d.seekers.filter(x => x.id !== id); commit(); go('people'); }
    if (kind === 'pair') { d.pairings = d.pairings.filter(x => x.id !== id); commit(); go('pairings'); }
    if (kind === 'comm') { d.commissions = d.commissions.filter(x => x.id !== id); commit(); go('commissions'); }
    return;
  }
  const t = e.target.closest('[data-act]'); if (!t || t.closest('dialog') && t.dataset.act !== 'x') { if (!t) return; }
  const a = t.dataset.act, id = t.dataset.id, d = ST.data;
  if (a === 'go') { ST.q = ''; ST.kind = ''; go(t.dataset.view); return; }
  if (a === 'quest') return go('quest', { open: id });
  if (a === 'gathering') return go('gathering', { open: id });
  if (a === 'person') return go('person', { open: id });
  if (a === 'pairing') return go('pairing', { open: id });
  if (a === 'commission') return go('commission', { open: id });
  if (a === 'commissioner') return go('commissioner', { open: id });
  if (a === 'pb') return go('pb', { open: id });
  if (a === 'filter') { ST.filter = t.dataset.f; render(); return; }
  if (a === 'kind') { ST.kind = t.dataset.kind; render(); return; }
  if (a === 'addquest') { questForm(null); if (t.dataset.seeker) { const s = $('#dlgform').elements.seekerId; if (s) s.value = t.dataset.seeker; } return; }
  if (a === 'editquest') return questForm(questBy(id));
  if (a === 'qstage') { const q = questBy(id); if (q && q.stage !== t.dataset.stage) { (q.log = q.log || []).push({ at: nowIso(), text: 'Moved to ' + stageName(qStages(), t.dataset.stage) }); q.stage = t.dataset.stage; q.updatedAt = nowIso(); commit(); } return; }
  if (a === 'addgath') return gathForm(null);
  if (a === 'editgath') return gathForm(find(d.gatherings, id));
  if (a === 'addguest') return guestForm(find(d.gatherings, id), null);
  if (a === 'editguest') { const g = find(d.gatherings, id); return guestForm(g, find(g.guests || [], t.dataset.guest)); }
  if (a === 'addperson') return personForm(null);
  if (a === 'editperson') return personForm(seekerBy(id));
  if (a === 'addpair') return pairForm(null);
  if (a === 'editpair') return pairForm(find(d.pairings, id));
  if (a === 'pstatus') { const p = find(d.pairings, id); if (p) { p.status = t.dataset.stage; p.updatedAt = nowIso(); commit(); } return; }
  if (a === 'addcomm') return commForm(null, t.dataset.quest);
  if (a === 'editcomm') return commForm(find(d.commissions, id));
  if (a === 'cstage') { const c = find(d.commissions, id); if (c && c.stage !== t.dataset.stage) { (c.log = c.log || []).push({ at: nowIso(), text: 'Moved to ' + stageName(cStages(), t.dataset.stage) }); c.stage = t.dataset.stage; c.updatedAt = nowIso(); commit(); } return; }
  if (a === 'addcommr') {
    const x = ST.comm && ST.comm.items.find(i => i.id === id); if (!x) return;
    return personForm(null, { name: x.name, kind: 'organisation', org: x.kind, interests: x.why, website: x.website, contact: x.contact && x.contact !== x.website ? x.contact : '', prospectId: x.id });
  }
  if (a === 'approve') return decideEnquiry(id, true);
  if (a === 'decline') return decideEnquiry(id, false);
  if (a === 'stages') return stagesForm(t.dataset.which);
  if (a === 'copylink') { try { await navigator.clipboard.writeText(ENQUIRY_URL); toast('Link copied'); } catch (x) { toast(ENQUIRY_URL); } return; }
  if (a === 'useother') { ST.data = ST.conflict.data; ST.rev = ST.conflict.rev; ST.dirty = false; ST.conflict = null; saveLocal(); render(); return; }
  if (a === 'keepmine') { ST.rev = ST.conflict.rev; ST.conflict = null; commit(); return; }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.matches('[data-guest-ok]')) { const g = find(ST.data.gatherings, t.dataset.id); const x = g && find(g.guests || [], t.dataset.guestOk); if (x) { x.confirmed = t.checked; commit(); } }
  if (t.matches('[data-tried]')) { const s = tried(); if (t.checked) s[t.dataset.tried] = 1; else delete s[t.dataset.tried]; try { localStorage.setItem(LS.tried, JSON.stringify(s)); } catch (x) { } }
});
document.addEventListener('input', e => { if (e.target.id === 'q') { ST.q = e.target.value; const pos = e.target.selectionStart; render(); const q = $('#q'); if (q) { q.focus(); q.setSelectionRange(pos, pos); } } });
document.addEventListener('submit', async e => {
  if (e.target.id !== 'unlock') return;
  e.preventDefault(); const k = $('#pass').value.trim(); if (!k) return;
  const err = $('#unlockerr'); err.textContent = 'Checking…';
  try {
    const r = await fetch(SYNC_URL + '/check', { headers: { 'X-App-Key': k } });
    if (r.status === 401) { err.textContent = 'That passphrase did not work.'; return; }
    if (!r.ok) throw new Error();
    localStorage.setItem(LS.key, k); loadLocal(); await pull(true); loadInbox(); loadOld();
  } catch (x) { err.textContent = 'Could not check the passphrase. Are you online?'; }
});
$('#btn-lock').onclick = async () => { if (!await askConfirm('Lock the cabinet?', 'Everything stays saved privately. You will need the passphrase to open it again on this device.', 'Lock', false)) return; try { localStorage.removeItem(LS.key); localStorage.removeItem(LS.cab); } catch (e) { } ST.data = null; Listen.stop(); render(); };
$('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) { ST.q = ''; ST.kind = ''; go(b.dataset.view); } });
window.addEventListener('popstate', () => { readHash(); render(); });
addEventListener('online', () => { if (ST.dirty) push(); else pull(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && KEY() && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) { pull(); loadInbox(); } });
addEventListener('storage', e => { if (e.key === LS.key && !e.newValue) { ST.data = null; render(); } });

(function start() {
  readHash();
  loadPlaybook();
  if (PREVIEW) { ST.data = normCab(null); render(); return; }
  if (KEY()) { loadLocal(); render(); pull(); loadInbox(); loadOld(); } else render();
})();
