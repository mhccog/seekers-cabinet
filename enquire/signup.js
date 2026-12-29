/* Public enquiry page (was the buyer sign-up before 29 Dec 2026). Sends the form to the write-only inbox on the sync Worker. Nothing is read back. */
'use strict';
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const SYNC_URL = LOCAL ? 'http://127.0.0.1:8797' : 'https://wealth-trade-map-sync.carplay.workers.dev';
const $ = s => document.querySelector(s);

/* listen: device voices, with a picker */
(() => {
  const synth = window.speechSynthesis;
  if (!synth) { document.querySelectorAll('.listen').forEach(b => b.hidden = true); return; }
  const VK = 'lb:voice';
  let voiceURI = localStorage.getItem(VK) || '', queue = [], idx = 0, state = 'idle', rate = 1, currentKey = '';
  const voices = () => synth.getVoices().filter(v => /^en/i.test(v.lang)).sort((a, b) => (/en-GB/i.test(b.lang) - /en-GB/i.test(a.lang)) || a.name.localeCompare(b.name));
  const chosen = () => voices().find(v => v.voiceURI === voiceURI) || null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function ui() {
    $('#player').hidden = state === 'idle';
    $('#pl-title').textContent = queue[idx] ? queue[idx].title : '';
    const v = chosen(); $('#pl-voice').textContent = v ? v.name : 'Device voice';
    $('#pl-rate').textContent = rate + '×';
    $('#pl-toggle').setAttribute('aria-label', state === 'playing' ? 'Pause' : 'Play');
    $('#pl-toggle').innerHTML = state === 'playing' ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l12-7L7 5Z"/></svg>';
    document.querySelectorAll('[data-listen]').forEach(b => b.classList.toggle('on', state !== 'idle' && b.dataset.listen === currentKey));
  }
  function speak() {
    synth.cancel(); const item = queue[idx]; if (!item) { stop(); return; }
    const u = new SpeechSynthesisUtterance(item.text), v = chosen(); u.rate = rate; u.lang = (v && v.lang) || 'en-GB'; if (v) u.voice = v;
    u.onend = () => { if (state !== 'playing') return; if (idx < queue.length - 1) { idx++; speak(); ui(); } else stop(); };
    state = 'playing'; synth.speak(u); ui();
  }
  function stop() { synth.cancel(); state = 'idle'; queue = []; idx = 0; currentKey = ''; $('#voicemenu').hidden = true; ui(); }
  function renderMenu() {
    const list = voices();
    const row = (uri, name, desc) => '<button class="vm-row" role="menuitemradio" data-v="' + esc(uri) + '" aria-checked="' + ((voiceURI || '') === uri) + '"><span>' + esc(name) + '</span><small>' + esc(desc) + '</small></button>';
    $('#voicemenu').innerHTML = '<div class="vm-g">Voices on this device</div>' + row('', 'Automatic', 'Best English voice') + list.map(v => row(v.voiceURI, v.name, v.lang.replace('_', '-'))).join('');
  }
  $('#pl-toggle').onclick = () => { if (state === 'playing') { synth.pause(); state = 'paused'; } else if (state === 'paused') { synth.resume(); state = 'playing'; } ui(); };
  $('#pl-close').onclick = stop;
  $('#pl-rate').onclick = () => { rate = rate === 1 ? 1.25 : rate === 1.25 ? 1.5 : rate === 1.5 ? 0.8 : 1; if (state === 'playing') speak(); ui(); };
  $('#pl-voice').onclick = e => { e.stopPropagation(); const m = $('#voicemenu'); m.hidden = !m.hidden; if (!m.hidden) renderMenu(); };
  $('#voicemenu').onclick = e => { e.stopPropagation(); const b = e.target.closest('[data-v]'); if (!b) return; voiceURI = b.dataset.v; localStorage.setItem(VK, voiceURI); $('#voicemenu').hidden = true; if (state === 'playing') speak(); ui(); };
  document.addEventListener('click', e => { if (!e.target.closest('#voicemenu, #pl-voice')) $('#voicemenu').hidden = true; });
  synth.addEventListener?.('voiceschanged', () => { if (!$('#voicemenu').hidden) renderMenu(); });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-listen]'); if (!b) return;
    if (state !== 'idle' && currentKey === b.dataset.listen) { stop(); return; }
    const host = document.querySelector('[data-lkey="' + CSS.escape(b.dataset.listen) + '"]'); if (!host) return;
    const c = host.cloneNode(true); c.querySelectorAll('button,svg').forEach(x => x.remove());
    const text = (c.innerText || c.textContent || '').replace(/\s+/g, ' ').trim();
    queue = []; let buf = '';
    for (const s of text.split(/(?<=[.!?])\s+/)) { if ((buf + ' ' + s).length > 220 && buf) { queue.push({ title: b.dataset.ltitle, text: buf }); buf = s; } else buf = buf ? buf + ' ' + s : s; }
    if (buf) queue.push({ title: b.dataset.ltitle, text: buf });
    idx = 0; currentKey = b.dataset.listen; speak();
  });
})();

/* form */
const form = $('#suform'), err = $('#suerr');
form.addEventListener('submit', async e => {
  e.preventDefault();
  const fd = new FormData(form);
  const body = {};
  for (const k of ['kind', 'name', 'email', 'phone', 'background', 'trades', 'budget', 'locations', 'plans', 'website_confirm']) body[k] = String(fd.get(k) || '').trim();
  body.consent = form.consent.checked;
  if (!body.kind) body.kind = 'other';
  err.textContent = '';
  if (body.name.length < 2) { err.textContent = 'Please add your name.'; form.name.focus(); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) { err.textContent = 'Please check your email address.'; form.email.focus(); return; }
  if (!body.consent) { err.textContent = 'Please tick the box so we know we may keep your details.'; form.consent.focus(); return; }
  const btn = $('#susend'); btn.disabled = true; btn.textContent = 'Sending…';
  try {
    const r = await fetch(SYNC_URL + '/intake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.ok) { form.hidden = true; $('#sudone').hidden = false; window.scrollTo(0, 0); return; }
    if (r.status === 429) err.textContent = 'Too many enquiries from here today. Please try again tomorrow.';
    else if (r.status === 503) err.textContent = 'Enquiries are paused for now. Please try again later.';
    else if (r.status === 400) err.textContent = 'Please check your name, email and the consent box.';
    else err.textContent = 'Something went wrong. Please try again.';
  } catch (x) { err.textContent = 'Could not send. Please check your connection and try again.'; }
  btn.disabled = false; btn.textContent = 'Send my enquiry';
});
