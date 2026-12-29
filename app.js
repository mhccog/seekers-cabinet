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

/* ---------------- navigation ---------------- */
const VIEWS = ['today', 'quests', 'gatherings', 'people', 'more', 'pairings', 'commissions', 'commissioners', 'enquiries', 'playbook', 'finds', 'quest', 'gathering', 'person', 'pairing', 'commission', 'commissioner', 'pb'];
const PARENT = { quest: 'quests', gathering: 'gatherings', person: 'people', pairing: 'pairings', commission: 'commissions', commissioner: 'commissioners', pb: 'playbook', pairings: 'more', commissions: 'more', commissioners: 'more', enquiries: 'more', playbook: 'more', finds: 'more' };
function go(view, opts = {}) { ST.view = view; ST.open = opts.open ?? null; if (opts.play !== undefined) ST.play = opts.play; const h = '#' + view + (ST.open ? '=' + encodeURIComponent(ST.open) : ''); if (location.hash !== h) history.pushState({}, '', h); render(); window.scrollTo(0, 0); }
function readHash() { const h = location.hash.slice(1); const [v, id] = h.split('='); if (VIEWS.includes(v)) { ST.view = v; ST.open = id ? decodeURIComponent(id) : null; } }

/* ---------------- small pieces ---------------- */
const pill = (text, cls = '') => text ? '<span class="pill ' + cls + '">' + esc(text) + '</span>' : '';
function duePill(d) { if (!d) return ''; const t = todayStr(); if (d < t) return pill('Overdue · ' + fmtDay(d), 'due'); if (d === t) return pill('Today', 'today'); return pill(fmtDay(d)); }
const item = (act, id, title, sub, right = '') => '<button class="item" data-act="' + act + '" data-id="' + esc(id) + '"><span class="item-main"><span class="item-t">' + esc(title) + '</span>' + (sub ? '<span class="item-s">' + esc(sub) + '</span>' : '') + '</span>' + right + '<span class="chev" aria-hidden="true">›</span></button>';
const head = (eyebrow, title, sub, key, actions = '') => '<div class="vhead" data-lkey="' + key + '"><div class="vhead-h"><div><span class="eyebrow">' + eyebrow + '</span><h2>' + title + '</h2></div>' + listenBtn(key, title) + '</div>' + (sub ? '<p class="lede">' + sub + '</p>' : '') + actions + '</div>';
const emptyBox = (title, text, btn = '') => '<div class="empty"><span class="empty-mark" aria-hidden="true"><svg viewBox="0 0 48 48"><rect x="7" y="12" width="34" height="26" rx="3"/><path d="M7 22h34M21 22v5h6v-5"/><path d="M16 12V9h16v3"/></svg></span><h3>' + title + '</h3><p>' + text + '</p>' + btn + '</div>';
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
function viewToday() {
  const d = ST.data, n = nextAction(), t = todayStr();
  const settled = d.quests.filter(q => q.stage === lastStage(qStages())).length;
  const upcoming = d.gatherings.filter(g => g.status !== 'held' && (!g.date || g.date >= t)).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const finds = d.discoveries.slice().sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')).slice(0, 3);
  let h = head('Today', 'What needs you now', 'One thing at a time. Quests, gatherings and the people behind them live here; places and finds live in the atlas.', 'sc:today');
  h += '<section class="next"><span class="eyebrow">Next</span><h3>' + esc(n.title) + '</h3><p>' + esc(n.text) + '</p><button class="btn primary" data-act="' + n.act + '"' + (n.view ? ' data-view="' + n.view + '"' : '') + (n.id ? ' data-id="' + esc(n.id) + '"' : '') + '>' + esc(n.btn) + '</button></section>';
  h += '<div class="stats"><span><b>' + openQuests().length + '</b> open quests</span><span><b>' + settled + '</b> settled</span><span><b>' + d.gatherings.filter(g => g.status !== 'held').length + '</b> gatherings planned</span><span><b>' + d.discoveries.length + '</b> finds logged</span></div>';
  if (d.quests.length) h += '<div class="progress" aria-hidden="true"><i style="width:' + Math.round(settled / d.quests.length * 100) + '%"></i></div>';
  const oq = openQuests().slice(0, 4);
  if (oq.length) h += '<section class="block"><div class="block-h"><h3>Open quests</h3><button class="linkbtn" data-act="go" data-view="quests">See all</button></div><div class="list">' + oq.map(q => item('quest', q.id, q.title, [seekerName(q), q.next].filter(Boolean).join(' · '), duePill(q.followUp) || pill(stageName(qStages(), q.stage)))).join('') + '</div></section>';
  if (upcoming.length) h += '<section class="block"><div class="block-h"><h3>Gatherings ahead</h3><button class="linkbtn" data-act="go" data-view="gatherings">See all</button></div><div class="list">' + upcoming.slice(0, 3).map(g => item('gathering', g.id, g.title, [g.date ? fmtDay(g.date) : 'No date yet', g.place, guestMix(g)].filter(Boolean).join(' · '))).join('') + '</div></section>';
  if (finds.length) h += '<section class="block"><div class="block-h"><h3>Latest finds from the atlas</h3><button class="linkbtn" data-act="go" data-view="finds">See all</button></div><div class="list">' + finds.map(f => '<div class="item static"><span class="item-main"><span class="item-t">' + esc(f.title) + '</span><span class="item-s">' + esc([f.town, f.country].filter(Boolean).join(', ')) + '</span></span>' + pill(DISC_STATUS[f.status] || 'Noted') + '</div>').join('') + '</div></section>';
  h += enquiryLinkCard();
  return h;
}
const enquiryLinkCard = () => '<section class="linkcard" data-lkey="sc:enqcard"><div class="block-h"><h3>Your enquiry page</h3>' + listenBtn('sc:enqcard', 'enquiry page') + '</div><p class="muted small">Send this link to someone who is hunting for something, wants an experience, makes things, or would like to join a gathering. Their note waits in Enquiries until you accept it.</p><div class="copylink"><code>' + esc(ENQUIRY_URL.replace(/^https?:\/\//, '')) + '</code><button class="btn small" data-act="copylink">Copy link</button></div></section>';

/* ---------------- quests ---------------- */
function viewQuests() {
  const all = ST.data.quests, last = lastStage(qStages());
  let list = all.filter(q => ST.filter === 'all' ? true : ST.filter === 'settled' ? q.stage === last : q.stage !== last);
  if (ST.q) { const s = ST.q.toLowerCase(); list = list.filter(q => [q.title, q.brief, q.seeker, seekerName(q), q.where].join(' ').toLowerCase().includes(s)); }
  let h = head('Quests', 'What people are hunting for', 'Each quest is a brief: an object to find, a maker to meet, a place to get into, or an experience to arrange.', 'sc:quests', '<div class="row"><button class="btn primary" data-act="addquest">+ Add a quest</button></div>');
  if (all.length) h += '<div class="toolbar"><input type="search" id="q" placeholder="Search quests…" value="' + esc(ST.q) + '" aria-label="Search quests"><div class="seg" role="group" aria-label="Show">' + [['open', 'Open'], ['settled', 'Settled'], ['all', 'All']].map(f => '<button class="segbtn" data-act="filter" data-f="' + f[0] + '" aria-pressed="' + (ST.filter === f[0]) + '">' + f[1] + '</button>').join('') + '</div></div>';
  h += list.length ? '<div class="list">' + list.map(q => item('quest', q.id, q.title, [seekerName(q), lineName(q.line), q.where].filter(Boolean).join(' · '), duePill(q.followUp) || pill(stageName(qStages(), q.stage)))).join('') + '</div>'
    : emptyBox(all.length ? 'Nothing here' : 'No quests yet', all.length ? 'Try another filter or search.' : 'Write down the first thing someone wants found, made or arranged.', all.length ? '' : '<button class="btn primary" data-act="addquest">+ Add a quest</button>');
  return h;
}
function viewQuest() {
  const q = questBy(ST.open); if (!q) return backBtn('quests', 'Quests') + emptyBox('Quest not found', 'It may have been removed.');
  const stages = qStages(), finds = ST.data.discoveries.filter(f => f.questId === q.id), comms = ST.data.commissions.filter(c => c.questId === q.id);
  let h = backBtn('quests', 'Quests');
  h += '<article class="detail" data-lkey="quest:' + esc(q.id) + '"><div class="vhead-h"><div><span class="eyebrow">Quest</span><h2>' + esc(q.title) + '</h2></div>' + listenBtn('quest:' + q.id, q.title) + '</div>';
  h += '<p class="meta">' + [seekerName(q) ? 'For ' + esc(seekerName(q)) : '', esc(lineName(q.line)), q.where ? esc(q.where) : ''].filter(Boolean).join(' · ') + '</p>';
  h += '<div class="stages" role="group" aria-label="Stage">' + stages.map(s => '<button class="stage" data-act="qstage" data-id="' + esc(q.id) + '" data-stage="' + esc(s.id) + '" aria-pressed="' + ((q.stage || stages[0].id) === s.id) + '">' + esc(s.name) + '</button>').join('') + '</div>';
  if (q.next) h += '<div class="next small-next"><span class="eyebrow">Next step</span><p>' + esc(q.next) + '</p>' + (q.followUp ? duePill(q.followUp) : '') + '</div>';
  if (q.brief) h += '<h3>The brief</h3><p class="pre">' + esc(q.brief) + '</p>';
  const facts = [['Budget, in their words', q.budget], ['Needed by', fmtDay(q.by)], ['Fee noted', q.fee], ['Came from', q.source]].filter(x => x[1]);
  if (facts.length) h += '<dl class="facts">' + facts.map(x => '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>').join('') + '</dl>';
  if (q.notes) h += '<h3>Notes</h3><p class="pre">' + esc(q.notes) + '</p>';
  h += '</article>';
  h += '<div class="row"><button class="btn" data-act="editquest" data-id="' + esc(q.id) + '">Edit quest</button><button class="btn" data-act="addcomm" data-quest="' + esc(q.id) + '">+ Commission</button></div>';
  if (finds.length) h += '<section class="block"><h3>Finds for this quest</h3><div class="list">' + finds.map(f => '<div class="item static"><span class="item-main"><span class="item-t">' + esc(f.title) + '</span><span class="item-s">' + esc([f.town, f.note].filter(Boolean).join(' · ')) + '</span></span>' + pill(DISC_STATUS[f.status] || '') + '</div>').join('') + '</div></section>';
  if (comms.length) h += '<section class="block"><h3>Commissions</h3><div class="list">' + comms.map(c => item('commission', c.id, c.title, [c.maker, c.fee].filter(Boolean).join(' · '), pill(stageName(cStages(), c.stage)))).join('') + '</div></section>';
  if (q.log && q.log.length) h += '<section class="block"><h3>History</h3><ul class="log">' + q.log.slice().reverse().map(l => '<li><span>' + esc(String(l.at || '').slice(0, 10)) + '</span> ' + esc(l.text) + '</li>').join('') + '</ul></section>';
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
  h += list.length ? '<div class="list">' + list.map(g => item('gathering', g.id, g.title, [g.date ? fmtDay(g.date) : 'No date yet', g.place, guestMix(g)].filter(Boolean).join(' · '), pill(nameOf(GATH_STATUS, g.status || 'idea')))).join('') + '</div>'
    : emptyBox('No gatherings yet', 'Start with an idea: a theme, a surprising room, and twelve people who should know each other.', '<button class="btn primary" data-act="addgath">+ Plan a gathering</button>');
  return h;
}
function viewGathering() {
  const g = ST.data.gatherings.find(x => x.id === ST.open); if (!g) return backBtn('gatherings', 'Gatherings') + emptyBox('Gathering not found', 'It may have been removed.');
  const guests = g.guests || [], w = worlds(g), confirmed = guests.filter(x => x.confirmed).length;
  let h = backBtn('gatherings', 'Gatherings');
  h += '<article class="detail" data-lkey="gath:' + esc(g.id) + '"><div class="vhead-h"><div><span class="eyebrow">Gathering · ' + esc(nameOf(GATH_STATUS, g.status || 'idea')) + '</span><h2>' + esc(g.title) + '</h2></div>' + listenBtn('gath:' + g.id, g.title) + '</div>';
  h += '<p class="meta">' + [g.date ? esc(fmtDay(g.date)) : 'No date yet', esc(g.place)].filter(Boolean).join(' · ') + '</p>';
  if (g.theme) h += '<p class="pre">' + esc(g.theme) + '</p>';
  h += '<div class="mix"><div><b>' + guests.length + '</b><span>' + (guests.length === 1 ? 'guest' : 'guests') + '</span></div><div><b>' + w.length + '</b><span>' + (w.length === 1 ? 'world' : 'worlds') + '</span></div><div><b>' + confirmed + '</b><span>confirmed</span></div></div>';
  if (w.length) h += '<div class="chips">' + w.map(x => '<span class="chip static">' + esc(x) + ' <small>' + guests.filter(y => (y.world || '').trim() === x).length + '</small></span>').join('') + '</div>';
  if (guests.length && w.length < 3) h += '<p class="hint">The mix is narrow so far. A table comes alive when at least three different worlds are represented.</p>';
  if (g.fee) h += '<p class="meta">Fee noted: ' + esc(g.fee) + '</p>';
  if (g.notes) h += '<h3>Notes</h3><p class="pre">' + esc(g.notes) + '</p>';
  h += '</article>';
  h += '<section class="block"><div class="block-h"><h3>Guest list</h3><button class="btn small" data-act="addguest" data-id="' + esc(g.id) + '">+ Add a guest</button></div>';
  h += guests.length ? '<ul class="guests">' + guests.map(x => '<li><label class="switchrow"><input type="checkbox" class="switch" data-guest-ok="' + esc(x.id) + '" data-id="' + esc(g.id) + '"' + (x.confirmed ? ' checked' : '') + ' aria-label="Confirmed"><span class="g-main"><b>' + esc(x.name) + '</b>' + (x.world ? '<small>' + esc(x.world) + '</small>' : '') + (x.note ? '<small class="muted">' + esc(x.note) + '</small>' : '') + '</span></label><button class="mini" data-act="editguest" data-id="' + esc(g.id) + '" data-guest="' + esc(x.id) + '">Edit</button></li>').join('') + '</ul>' : '<p class="muted small">No guests yet. Add people and note the world each comes from, such as bookbinding, architecture or wine.</p>';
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
    h += '<div class="toolbar"><input type="search" id="q" placeholder="Search people…" value="' + esc(ST.q) + '" aria-label="Search people"></div>';
    h += '<div class="chips"><button class="chip" data-act="kind" data-kind="" aria-pressed="' + (!ST.kind) + '">All</button>' + SEEKER_KINDS.filter(k => ST.data.seekers.some(s => s.kind === k[0])).map(k => '<button class="chip" data-act="kind" data-kind="' + k[0] + '" aria-pressed="' + (ST.kind === k[0]) + '">' + k[1] + '</button>').join('') + '</div>';
  }
  h += list.length ? '<div class="list">' + list.map(s => item('person', s.id, s.name, [nameOf(SEEKER_KINDS, s.kind, ''), s.org, s.interests].filter(Boolean).join(' · '), duePill(s.followUp))).join('') + '</div>'
    : emptyBox(ST.data.seekers.length ? 'Nobody matches' : 'No people yet', ST.data.seekers.length ? 'Try another filter.' : 'Add the first client, patron, host or maker you meet.', ST.data.seekers.length ? '' : '<button class="btn primary" data-act="addperson">+ Add a person</button>');
  h += '<p class="muted small" style="margin-top:14px">Looking for organisations that commission this kind of work? See <button class="linkbtn" data-act="go" data-view="commissioners">Commissioners</button>.</p>';
  return h;
}
function viewPerson() {
  const s = seekerBy(ST.open); if (!s) return backBtn('people', 'People') + emptyBox('Not found', 'This person may have been removed.');
  const qs = ST.data.quests.filter(q => q.seekerId === s.id), cs = ST.data.commissions.filter(c => c.seekerId === s.id);
  let h = backBtn('people', 'People');
  h += '<article class="detail" data-lkey="person:' + esc(s.id) + '"><div class="vhead-h"><div><span class="eyebrow">' + esc(nameOf(SEEKER_KINDS, s.kind, 'Person')) + '</span><h2>' + esc(s.name) + '</h2></div>' + listenBtn('person:' + s.id, s.name) + '</div>';
  if (s.org) h += '<p class="meta">' + esc(s.org) + '</p>';
  if (s.interests) h += '<h3>Interests</h3><p class="pre">' + esc(s.interests) + '</p>';
  const c = [];
  if (s.email) c.push('<a href="mailto:' + esc(s.email) + '">' + esc(s.email) + '</a>');
  if (s.phone) c.push('<a href="tel:' + esc(s.phone.replace(/[^\d+]/g, '')) + '">' + esc(s.phone) + '</a>');
  if (s.website) c.push('<a href="' + esc(s.website) + '" target="_blank" rel="noopener">Website</a>');
  if (s.contact) c.push(esc(s.contact));
  if (c.length) h += '<h3>Contact</h3><p>' + c.join(' · ') + '</p>';
  if (s.followUp) h += '<p>Follow up: ' + duePill(s.followUp) + (s.followNote ? ' ' + esc(s.followNote) : '') + '</p>';
  if (s.notes) h += '<h3>Notes</h3><p class="pre">' + esc(s.notes) + '</p>';
  h += '</article><div class="row"><button class="btn" data-act="editperson" data-id="' + esc(s.id) + '">Edit</button><button class="btn" data-act="addquest" data-seeker="' + esc(s.id) + '">+ Quest for them</button></div>';
  if (qs.length) h += '<section class="block"><h3>Their quests</h3><div class="list">' + qs.map(q => item('quest', q.id, q.title, q.next, pill(stageName(qStages(), q.stage)))).join('') + '</div></section>';
  if (cs.length) h += '<section class="block"><h3>Commissions</h3><div class="list">' + cs.map(x => item('commission', x.id, x.title, x.fee, pill(stageName(cStages(), x.stage)))).join('') + '</div></section>';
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
function viewPairings() {
  const list = ST.data.pairings;
  let h = backBtn('more', 'More') + head('Pairings', 'Unlikely collaborations', 'Two makers, places or trades that would never normally meet, and the idea that could bring them together.', 'sc:pair', '<div class="row"><button class="btn primary" data-act="addpair">+ Add a pairing</button></div>');
  h += list.length ? '<div class="list">' + list.map(p => item('pairing', p.id, (p.a || '?') + ' × ' + (p.b || '?'), p.idea, pill(nameOf(PAIR_STATUS, p.status || 'idea')))).join('') + '</div>'
    : emptyBox('No pairings yet', 'Think of a saddler and a speaker maker, or a bookbinder and a perfumer. Write down what they might make together.', '<button class="btn primary" data-act="addpair">+ Add a pairing</button>');
  return h;
}
function viewPairing() {
  const p = ST.data.pairings.find(x => x.id === ST.open); if (!p) return backBtn('pairings', 'Pairings') + emptyBox('Not found', 'This pairing may have been removed.');
  let h = backBtn('pairings', 'Pairings');
  h += '<article class="detail" data-lkey="pair:' + esc(p.id) + '"><div class="vhead-h"><div><span class="eyebrow">Pairing</span><h2>' + esc(p.a) + ' <span class="times">×</span> ' + esc(p.b) + '</h2></div>' + listenBtn('pair:' + p.id, p.a + ' and ' + p.b) + '</div>';
  h += '<div class="stages" role="group" aria-label="Status">' + PAIR_STATUS.map(s => '<button class="stage" data-act="pstatus" data-id="' + esc(p.id) + '" data-stage="' + s[0] + '" aria-pressed="' + ((p.status || 'idea') === s[0]) + '">' + s[1] + '</button>').join('') + '</div>';
  if (p.idea) h += '<h3>The idea</h3><p class="pre">' + esc(p.idea) + '</p>';
  if (p.notes) h += '<h3>Notes</h3><p class="pre">' + esc(p.notes) + '</p>';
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
function viewCommissions() {
  const list = ST.data.commissions;
  let h = backBtn('more', 'More') + head('Commissions', 'Work in hand', 'Pieces and experiences being made or arranged, with the fee noted as agreed.', 'sc:comm', '<div class="row"><button class="btn primary" data-act="addcomm">+ Add a commission</button></div>');
  h += list.length ? '<div class="list">' + list.map(c => { const s = c.seekerId && seekerBy(c.seekerId); return item('commission', c.id, c.title, [c.maker ? 'Made by ' + c.maker : '', s ? 'For ' + s.name : '', c.fee ? 'Fee: ' + c.fee : ''].filter(Boolean).join(' · '), duePill(c.due) || pill(stageName(cStages(), c.stage))); }).join('') + '</div>'
    : emptyBox('No commissions yet', 'When a quest turns into something being made or arranged, track it here.', '<button class="btn primary" data-act="addcomm">+ Add a commission</button>');
  return h;
}
function viewCommission() {
  const c = ST.data.commissions.find(x => x.id === ST.open); if (!c) return backBtn('commissions', 'Commissions') + emptyBox('Not found', 'This commission may have been removed.');
  const s = c.seekerId && seekerBy(c.seekerId), q = c.questId && questBy(c.questId);
  let h = backBtn('commissions', 'Commissions');
  h += '<article class="detail" data-lkey="comm:' + esc(c.id) + '"><div class="vhead-h"><div><span class="eyebrow">Commission</span><h2>' + esc(c.title) + '</h2></div>' + listenBtn('comm:' + c.id, c.title) + '</div>';
  h += '<div class="stages" role="group" aria-label="Stage">' + cStages().map(x => '<button class="stage" data-act="cstage" data-id="' + esc(c.id) + '" data-stage="' + esc(x.id) + '" aria-pressed="' + ((c.stage || cStages()[0].id) === x.id) + '">' + esc(x.name) + '</button>').join('') + '</div>';
  const facts = [['Maker or host', c.maker], ['For', s ? s.name : ''], ['Fee noted', c.fee], ['Due', fmtDay(c.due)]].filter(x => x[1]);
  if (facts.length) h += '<dl class="facts">' + facts.map(x => '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>').join('') + '</dl>';
  if (q) h += '<p>From the quest <button class="linkbtn" data-act="quest" data-id="' + esc(q.id) + '">' + esc(q.title) + '</button></p>';
  if (c.notes) h += '<h3>Notes</h3><p class="pre">' + esc(c.notes) + '</p>';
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
  h += '<div class="chips"><button class="chip" data-act="kind" data-kind="" aria-pressed="' + (!ST.kind) + '">All <small>' + c.items.length + '</small></button>' + c.groups.map(g => '<button class="chip" data-act="kind" data-kind="' + g.id + '" aria-pressed="' + (ST.kind === g.id) + '">' + esc(g.name) + '</button>').join('') + '</div>';
  for (const g of c.groups) {
    const gi = items.filter(x => x.group === g.id); if (!gi.length) continue;
    h += '<section class="block"><h3 class="group-h">' + esc(g.name) + '</h3><p class="muted small">' + esc(g.note) + '</p><div class="list">' + gi.map(x => item('commissioner', x.id, x.name, x.kind, ST.data.seekers.some(s => s.prospectId === x.id) ? pill('In People', 'ok') : '')).join('') + '</div></section>';
  }
  h += '<p class="fine">Checked against each organisation\'s own website, ' + esc(c.checked || '') + '.</p>';
  return h;
}
function viewCommissioner() {
  loadComm();
  const x = ST.comm && ST.comm.items.find(i => i.id === ST.open); if (!x) return backBtn('commissioners', 'Commissioners') + '<p class="muted">Loading…</p>';
  const added = ST.data.seekers.find(s => s.prospectId === x.id);
  let h = backBtn('commissioners', 'Commissioners');
  h += '<article class="detail" data-lkey="commr:' + esc(x.id) + '"><div class="vhead-h"><div><span class="eyebrow">' + esc((ST.comm.groups.find(g => g.id === x.group) || {}).name || '') + '</span><h2>' + esc(x.name) + '</h2></div>' + listenBtn('commr:' + x.id, x.name) + '</div>';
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
  if (!items.length) h += emptyBox('No enquiries waiting', 'When someone fills in your enquiry page, their note appears here.');
  for (const s of items) {
    h += '<article class="enq"><div class="block-h"><h3>' + esc(s.name || 'Someone') + '</h3><span class="fine">' + esc(String(s.receivedAt || '').slice(0, 10)) + '</span></div>';
    h += '<p class="meta">' + esc(s.kind ? (ENQUIRY_WORDS[s.kind] || s.kind) : 'Earlier sign-up (before the enquiry page)') + '</p>';
    const rows = [['Looking for or offering', s.trades], ['About them', s.background], ['Where', s.locations], ['Budget', s.budget], ['More', s.plans], ['Email', s.email], ['Phone', s.phone]].filter(x => x[1]);
    h += '<dl class="facts">' + rows.map(x => '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>').join('') + '</dl>';
    h += '<div class="row"><button class="btn primary" data-act="approve" data-id="' + esc(s.id) + '">' + (s.kind ? 'Accept as a quest' : 'Move to earlier list') + '</button><button class="btn" data-act="decline" data-id="' + esc(s.id) + '">Decline</button></div></article>';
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
function viewFinds() {
  const list = ST.data.discoveries.slice().sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
  let h = backBtn('more', 'More') + head('Finds', 'What you have discovered', 'Field notes logged on The Curiosity Atlas appear here, so you can match them to quests.', 'sc:finds');
  h += list.length ? '<div class="list">' + list.map(f => { const q = f.questId && questBy(f.questId); return '<div class="item static"><span class="item-main"><span class="item-t">' + esc(f.title) + '</span><span class="item-s">' + esc([f.town, f.country, q ? 'For: ' + q.title : ''].filter(Boolean).join(' · ')) + '</span></span>' + pill(DISC_STATUS[f.status] || 'Noted') + '</div>'; }).join('') + '</div>'
    : emptyBox('No finds yet', 'Log finds in Field notes on the atlas, or tap “Log a find here” on a place.');
  h += '<p style="margin-top:14px"><a class="btn" href="' + ATLAS_URL + '">Open The Curiosity Atlas</a></p>';
  return h;
}

/* ---------------- playbook ---------------- */
async function loadPlaybook() { try { PLAYBOOK = await (await fetch('playbook.json', { cache: 'no-cache' })).json(); } catch (e) { PLAYBOOK = { lines: [] }; } render(); }
const tried = () => { try { return JSON.parse(localStorage.getItem(LS.tried) || '{}'); } catch (e) { return {}; } };
function viewPlaybook() {
  if (ST.view === 'pb' && ST.open) return viewPbLine();
  const t = tried(), lines = PLAYBOOK.lines;
  let h = backBtn('more', 'More') + head('Playbook', 'Ways to make a living by connecting', lines.length + ' lines of work built on discovery. The ones about bringing people together live here; the atlas holds the ones about finding and visiting.', 'sc:pb');
  h += '<div class="progress-line"><b>' + lines.filter(l => t[l.id]).length + '</b> of ' + lines.length + ' tried</div>';
  const order = lines.filter(l => l.site === 'seekers').concat(lines.filter(l => l.site !== 'seekers'));
  const groups = [...new Set(order.map(l => l.group))];
  for (const g of groups) {
    const gl = order.filter(l => l.group === g); if (!gl.length) continue;
    h += '<section class="block"><h3 class="group-h">' + esc(g) + '</h3><div class="list">' + gl.map(l => '<button class="item" data-act="pb" data-id="' + esc(l.id) + '"><span class="item-main"><span class="item-t">' + esc(l.name) + '</span><span class="item-s">' + esc(l.short) + '</span></span>' + (t[l.id] ? pill('Tried', 'ok') : '') + (l.site !== 'seekers' ? '<span class="fine">Atlas</span>' : '') + '<span class="chev" aria-hidden="true">›</span></button>').join('') + '</div></section>';
  }
  return h;
}
function viewPbLine() {
  const l = PLAYBOOK.lines.find(x => x.id === ST.open); if (!l) return backBtn('playbook', 'Playbook');
  const t = tried();
  let h = backBtn('playbook', 'Playbook') + '<article class="detail pb"><span class="eyebrow">' + esc(l.group) + '</span><div class="vhead-h"><h2>' + esc(l.name) + '</h2>' + listenBtn('pb:' + l.id, l.name) + '</div><div data-lkey="pb:' + l.id + '"><p class="lede">' + esc(l.short) + '</p>';
  for (const [k, label] of [['day', 'What a day looks like'], ['paid', 'How you get paid'], ['start', 'How to start this week'], ['say', 'What to say'], ['licence', 'Rules to check']]) if (l[k]) h += '<h3>' + label + '</h3><p' + (k === 'say' ? ' class="say"' : '') + '>' + esc(l[k]) + '</p>';
  h += '</div><label class="switchrow"><input type="checkbox" class="switch" data-tried="' + esc(l.id) + '"' + (t[l.id] ? ' checked' : '') + '><span>I have tried this</span></label>';
  if (l.site !== 'seekers') h += '<p class="fine">This line lives mainly in <a href="' + ATLAS_URL + '">The Curiosity Atlas</a>, beside the places to visit.</p>';
  return h + '</article>';
}

/* ---------------- more ---------------- */
function viewMore() {
  const d = ST.data, waiting = (ST.inbox || []).length;
  let h = head('More', 'The rest of the cabinet', 'Kept out of the way until you need it.', 'sc:more');
  const rows = [
    ['pairings', 'Pairings', 'Unlikely collaborations between two makers', d.pairings.length],
    ['commissions', 'Commissions', 'Work in hand, with the fee noted', d.commissions.length],
    ['commissioners', 'Commissioners', 'Organisations that commission this kind of work', ST.comm ? ST.comm.items.length : ''],
    ['enquiries', 'Enquiries', 'Notes sent through your enquiry page', waiting || ''],
    ['finds', 'Finds', 'Field notes logged on the atlas', d.discoveries.length],
    ['playbook', 'Playbook', 'Lines of work, and how to start', PLAYBOOK.lines.length],
  ];
  h += '<div class="list">' + rows.map(r => item('go', '', r[1], r[2], r[3] !== '' ? pill(String(r[3])) : '').replace('data-id=""', 'data-view="' + r[0] + '"')).join('') + '</div>';
  h += '<section class="block"><div class="block-h"><h3>Stage names</h3></div><p class="muted small">Rename the stages quests and commissions move through.</p><div class="row"><button class="btn small" data-act="stages" data-which="quest">Quest stages</button><button class="btn small" data-act="stages" data-which="commission">Commission stages</button></div></section>';
  const old = ST.old;
  if (old && ((old.buyers || []).length || (old.deals || []).length)) {
    h += '<details class="block archive"><summary>Earlier buyer list (' + (old.buyers || []).length + ')</summary><p class="muted small">Kept from before the makeover, read only. Nothing here has been deleted.</p><ul class="log">' + (old.buyers || []).map(b => '<li>' + esc(b.name || 'Unnamed') + '</li>').join('') + '</ul></details>';
  }
  h += '<p class="fine">Shares its private cabinet with the field notes on <a href="' + ATLAS_URL + '">The Curiosity Atlas</a>. Same passphrase.</p>';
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
  return '<section class="lock" data-lkey="sc:lock"><span class="empty-mark" aria-hidden="true"><svg viewBox="0 0 48 48"><rect x="11" y="21" width="26" height="19" rx="3"/><path d="M17 21v-6a7 7 0 0 1 14 0v6"/><circle cx="24" cy="30" r="2.5"/></svg></span><div class="vhead-h" style="justify-content:center"><h2>The cabinet is private</h2>' + listenBtn('sc:lock', 'private cabinet') + '</div><p class="lede">Quests, people, gatherings and commissions are kept behind your passphrase, the same one as The Curiosity Atlas.</p><form id="unlock" class="unlock"><label class="field"><span>Passphrase</span><input type="password" id="pass" autocomplete="current-password" required></label><p class="err" id="unlockerr" role="alert"></p><button class="btn primary" type="submit">Unlock</button></form></section>';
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
  const v = ST.view;
  h += v === 'today' ? viewToday() : v === 'quests' ? viewQuests() : v === 'quest' ? viewQuest() : v === 'gatherings' ? viewGatherings() : v === 'gathering' ? viewGathering() : v === 'people' ? viewPeople() : v === 'person' ? viewPerson() : v === 'pairings' ? viewPairings() : v === 'pairing' ? viewPairing() : v === 'commissions' ? viewCommissions() : v === 'commission' ? viewCommission() : v === 'commissioners' ? viewCommissioners() : v === 'commissioner' ? viewCommissioner() : v === 'enquiries' ? viewEnquiries() : (v === 'playbook' || v === 'pb') ? viewPlaybook() : v === 'finds' ? viewFinds() : viewMore();
  h += '<footer class="foot"><span>The Seekers\' Cabinet</span><a href="' + ATLAS_URL + '">The Curiosity Atlas ›</a></footer>';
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
