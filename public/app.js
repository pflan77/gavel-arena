import { CHARACTERS, byId, MOVES, ACHIEVEMENTS } from './characters.js';
import { sfx, setSfxEnabled, setDucked } from './sfx.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const G = { cfg: {}, state: null, stance: '', preselect: null, busy: false, muted: false, lastLatency: null, turnT0: 0, rosterReturn: 'welcome' };

// ---------- helpers ----------
async function api(path, body, raw) {
  const res = await fetch(path, raw ? { method: 'POST', ...raw } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  if (!res.ok) { const j = await res.json().catch(() => ({})); throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: res.status }); }
  return res;
}
const apiJson = async (p, b) => (await api(p, b)).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let noticeTimer;
function notice(msg, ms = 4500) { const n = $('notice'); n.textContent = msg; n.hidden = false; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => (n.hidden = true), ms); }
function trace(ev) { try { fetch('/api/trace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ev }), keepalive: true }).catch(() => {}); } catch {} }
addEventListener('error', (e) => trace(`ERROR ${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`));
addEventListener('unhandledrejection', (e) => trace(`REJECTION ${e.reason?.message || e.reason}`));
addEventListener('pointerdown', (e) => { const b = e.target.closest?.('button'); trace(`pointerdown ${b ? '#' + (b.id || b.dataset.go || b.textContent.trim().slice(0, 20)) : '<' + e.target.tagName + '.' + String(e.target.className).slice(0, 30) + '>'} screen=${app.dataset.screen} busy=${!!G.busy} rec=${rec.active} view=${innerWidth}x${innerHeight}`); }, true);
function go(screen) { trace(`screen ${app.dataset.screen} -> ${screen}`); app.dataset.screen = screen; if (screen !== 'arena') setSpeak(''); if (screen === 'home') renderHome(); if (screen === 'prompts') renderPrompts(); }
function setSpeak(who, label) {
  app.dataset.speak = who;
  const c = G.state?.character;
  $('speaking').textContent = label || ({ ai: `${c?.short || 'Opponent'} is speaking`, human: 'Listening to you', think: 'Thinking…', '': 'Your move' }[who]);
  for (const t of [$('talkArena'), $('talkStance')]) {
    t.classList.toggle('busy', who === 'think');
    t.querySelector('.talk-label').textContent = G.muted ? 'MIC MUTED' : rec.active ? (rec.latched ? 'LISTENING · TAP TO SEND' : 'RELEASE TO SEND') : who === 'ai' ? 'TAP TO INTERRUPT' : who === 'think' ? 'ONE SECOND…' : 'TAP TO TALK';
  }
}
function portraitEl(c, cls = '') {
  const d = document.createElement('div');
  d.className = `portrait ${cls}`; d.style.setProperty('--accent', c.accent);
  d.dataset.initials = c.name.split(/[\s-]/).map((w) => w[0]).slice(0, 2).join('');
  const img = new Image(); img.alt = ''; img.src = `portraits/${c.id}.jpg`; img.onerror = () => img.remove(); d.append(img);
  return d;
}
function fillPortrait(el, c) { const p = portraitEl(c); el.replaceChildren(...p.childNodes); el.dataset.initials = p.dataset.initials; el.style.setProperty('--accent', c.accent); }

// ---------- audio out: TTS with waveform, barge-in, browser-voice fallback ----------
let actx, analyser, micAnalyser, vadAnalyser, currentAudio = null, speakToken = 0;
function audio() {
  if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); analyser = actx.createAnalyser(); analyser.fftSize = 256; analyser.connect(actx.destination); }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function stopSpeaking() {
  speakToken++;
  if (currentAudio) { currentAudio.pause(); currentAudio = null; }
  try { speechSynthesis.cancel(); } catch {}
  setDucked(false);
}
function chunks(text) { // first sentence alone so speech starts sooner
  const m = text.match(/^(.{20,}?[.!?])\s+(.+)$/s);
  return m ? [m[1], m[2]] : [text];
}
async function fetchTts(text, speaker) {
  const res = await api('/api/tts', { text, speaker });
  return URL.createObjectURL(await res.blob());
}
function playUrl(url, token) {
  return new Promise((resolve) => {
    if (token !== speakToken) return resolve();
    const a = new Audio(url); currentAudio = a;
    try { const src = audio().createMediaElementSource(a); src.connect(analyser); } catch {}
    a.onended = a.onerror = a.onpause = () => { URL.revokeObjectURL(url); resolve(); };
    a.play().catch(resolve);
  });
}
function browserSpeak(text, token) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window) || token !== speakToken) return resolve();
    const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; u.onend = u.onerror = resolve; speechSynthesis.speak(u);
    setTimeout(resolve, 30000);
  });
}
// Speak one line. Resolves when finished or interrupted. onStart fires when sound actually begins.
async function speak(text, speaker, onStart) {
  stopSpeaking(); const token = speakToken; setDucked(true);
  try {
    const parts = chunks(text);
    const urls = parts.map((p) => fetchTts(p, speaker));
    urls.forEach((p) => p.catch(() => {}));
    let started = false;
    for (let i = 0; i < parts.length; i++) {
      let url; try { url = await urls[i]; } catch { url = null; }
      if (token !== speakToken) return;
      if (!started) { started = true; onStart?.(); }
      if (url) await playUrl(url, token); else await browserSpeak(parts[i], token);
    }
  } finally { if (token === speakToken) setDucked(false); }
}

// ---------- audio in: push-to-talk recorder, with browser speech recognition as a fallback ----------
const rec = { active: false, latched: false, hands: false, btn: null, cb: null, stream: null, mr: null, parts: [], sr: null, srText: '', t0: 0 };
const vad = { floor: 0, n: 0, loud: 0, spoke: false, quietSince: 0 };
let micPending = null;
function micStream() { return rec.stream ? Promise.resolve(rec.stream) : (micPending ||= openMic().finally(() => { micPending = null; })); }
async function openMic() {
  const t0 = performance.now();
  rec.stream = await Promise.race([
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }),
    new Promise((_, no) => setTimeout(() => no(new Error('mic timeout')), 8000)),
  ]).catch((e) => { trace(`mic FAILED ${e.name}: ${e.message}`); throw e; });
  // Chrome keeps its own mic choice, so prefer the wireless receiver when it is plugged in and actually carrying signal.
  try {
    const cur = rec.stream.getAudioTracks()[0]?.label || '';
    const WANT = /wireless mic|dji/i;
    if (!WANT.test(cur)) {
      const dev = (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === 'audioinput' && WANT.test(d.label) && d.deviceId !== 'default');
      if (dev) {
        const alt = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: dev.deviceId }, echoCancellation: true, noiseSuppression: true } });
        const an = audio().createAnalyser(); an.fftSize = 2048;
        const s = audio().createMediaStreamSource(alt); s.connect(an);
        const buf = new Float32Array(an.fftSize); let peak = 0;
        for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 100)); an.getFloatTimeDomainData(buf); for (const v of buf) peak = Math.max(peak, Math.abs(v)); }
        s.disconnect();
        if (peak > 1e-5) { rec.stream.getTracks().forEach((t) => t.stop()); rec.stream = alt; trace(`mic switched to "${dev.label}"`); }
        else { alt.getTracks().forEach((t) => t.stop()); trace(`mic "${dev.label}" is silent, staying on "${cur}"`); }
      }
    }
  } catch (e) { trace(`mic prefer failed ${e.name}`); }
  trace(`mic ok "${rec.stream.getAudioTracks()[0]?.label}" in ${Math.round(performance.now() - t0)}ms`);
  rec.stream.getAudioTracks()[0]?.addEventListener('ended', () => { trace('mic track ended'); rec.stream = null; });
  micAnalyser = audio().createAnalyser(); micAnalyser.fftSize = 256;
  const src = audio().createMediaStreamSource(rec.stream); src.connect(micAnalyser);
  vadAnalyser = audio().createAnalyser(); vadAnalyser.fftSize = 2048; src.connect(vadAnalyser);
  return rec.stream;
}
const useBrowserSR = () => G.cfg.mock && (window.SpeechRecognition || window.webkitSpeechRecognition);
async function startTalk(btn, cb, opts = {}) {
  if (rec.starting) return;
  if (rec.active || G.muted || (G.busy && app.dataset.speak !== 'ai')) return;
  stopSpeaking(); // barge-in: talking over the opponent cuts them off
  if (G.roundLock) return; // between rounds an interruption only skips the voice // barge-in: talking over the opponent cuts them off
  rec.starting = true;
  try {
    audio();
    if (useBrowserSR()) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      rec.sr = new SR(); rec.sr.interimResults = true; rec.sr.continuous = true; rec.srText = '';
      rec.sr.onresult = (e) => { rec.srText = [...e.results].map((r) => r[0].transcript).join(' '); };
      rec.sr.start();
    } else {
      const stream = await micStream();
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
      rec.mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined); rec.parts = [];
      rec.mr.ondataavailable = (e) => e.data.size && rec.parts.push(e.data);
      rec.mr.start();
    }
    rec.active = true; rec.t0 = performance.now(); btn.classList.add('rec');
    rec.btn = btn; rec.cb = cb; rec.latched = !!opts.latched; rec.hands = !!opts.hands; rec.onIdle = opts.onIdle || null;
    if (rec.hands) { $('listenChip').textContent = HINT[app.dataset.screen] || 'Listening'; $('listenChip').hidden = false; }
    Object.assign(vad, { floor: null, peak: 0, loud: 0, spoke: false, quietSince: 0 });
    if (app.dataset.screen === 'arena') setSpeak('human'); else setSpeak(app.dataset.speak);
  } catch (e) {
    notice('No microphone access. Allow the mic in your browser, or type your reply instead.', 7000);
  } finally { rec.starting = false; }
}
async function stopTalk(btn, onText, discard) {
  if (!rec.active) return;
  btn = rec.btn || btn; onText = rec.cb || onText;
  const retry = rec.hands ? rec.onIdle : null;
  rec.active = false; rec.latched = false; rec.hands = false; btn.classList.remove('rec'); $('listenChip').hidden = true;
  const held = performance.now() - rec.t0; G.turnT0 = performance.now();
  let text = '';
  try {
    if (rec.sr) { const sr = rec.sr; rec.sr = null; await new Promise((r) => { sr.onend = r; sr.stop(); setTimeout(r, 1200); }); text = rec.srText; if (discard) { setSpeak(''); return; } }
    else {
      const mr = rec.mr; await new Promise((r) => { mr.onstop = r; mr.stop(); });
      if (discard || held < 350) { G.turnT0 = 0; setSpeak(''); return; }
      setSpeak('think', 'Hearing you…');
      const blob = new Blob(rec.parts, { type: mr.mimeType || 'audio/webm' });
      const res = await api('/api/stt', null, { headers: { 'Content-Type': blob.type }, body: blob });
      text = (await res.json()).text;
    }
  } catch (e) { setSpeak(''); notice(`${e.message || 'Could not hear that.'} You can type instead.`, 6000); return retry?.(); }
  if (!text || !text.trim()) { setSpeak(''); notice("Didn't catch that. Try again, a little closer to the mic.", 2500); return retry?.(); }
  onText(text.trim());
}
// Tap once to start and again to send, or hold and release. Space bar works the same way.
// While latched open, the turn also sends itself after about 1.5 s of silence.
const TAP_MS = 400;
function press(btn, cb) {
  if (rec.active) { if (rec.latched) stopTalk(btn, cb); return; }
  startTalk(btn, cb);
}
function release(btn, cb) {
  if (!rec.active || rec.latched) return;
  if (performance.now() - rec.t0 < TAP_MS) { rec.latched = true; setSpeak(app.dataset.speak); } // a tap: stay open
  else stopTalk(btn, cb); // a hold: send on release
}
function bindTalk(btn, onText) {
  let downAt = 0;
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); const was = rec.active; press(btn, onText); downAt = was ? 0 : performance.now(); });
  const up = (e) => { e.preventDefault(); if (downAt) { downAt = 0; release(btn, onText); } };
  btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}
let spaceDown = false;
const talkTarget = () => (app.dataset.screen === 'arena' ? [$('talkArena'), playerTurn] : app.dataset.screen === 'stance' ? [$('talkStance'), submitStance] : null);
addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || document.activeElement?.tagName === 'INPUT') return;
  if (app.dataset.screen === 'howto') { e.preventDefault(); return leaveHowto(); }
  const t = talkTarget(); if (!t) return;
  e.preventDefault(); document.activeElement?.blur();
  const was = rec.active; press(...t); spaceDown = !was;
});
addEventListener('keyup', (e) => {
  if (e.code !== 'Space' || !spaceDown) return;
  spaceDown = false; e.preventDefault(); const t = talkTarget(); if (t) release(...t);
});
const vadBuf = new Float32Array(2048);
function vadTick() {
  if (!rec.active || !rec.latched || rec.sr || !vadAnalyser) return;
  vadAnalyser.getFloatTimeDomainData(vadBuf);
  let sum = 0; for (const v of vadBuf) sum += v * v; const rms = Math.sqrt(sum / vadBuf.length);
  const now = performance.now(), age = now - rec.t0;
  // The noise floor follows the quietest recent level (gaps between words pull it down fast,
  // it creeps up slowly), so it works whether or not the player is already talking when the mic opens.
  vad.floor = vad.floor === null ? rms : rms < vad.floor ? vad.floor * 0.8 + rms * 0.2 : vad.floor * 1.001;
  vad.peak = Math.max(vad.peak * 0.9995, rms);
  const thr = Math.max(0.004, vad.peak * 0.12, Math.min(vad.floor * 3, vad.peak * 0.5));
  if (rms > thr) { vad.quietSince = 0; if (++vad.loud > 6) vad.spoke = true; }
  else if (vad.spoke) { vad.quietSince ||= now; if (now - vad.quietSince > 1300) { console.info('[vad] auto-send', { floor: +vad.floor.toFixed(4), peak: +vad.peak.toFixed(4) }); stopTalk(); } }
  if (!vad.spoke && rec.hands && age > 9000) { const idle = rec.onIdle; stopTalk(null, null, true).then(() => idle?.()); }
  else if (age > 75000) stopTalk();
}
// Hands-free (crowd mode): the mic opens by itself whenever it is the player's turn to speak,
// on every screen, and sends when they stop talking. Nobody has to touch the laptop.
const HINT = {
  howto: 'LISTENING · say "ready"',
  stance: 'LISTENING · say where you stand',
  reveal: 'LISTENING · say "fight", "someone else" or "random"',
  arena: 'LISTENING · your turn',
  results: 'LISTENING · say "rematch", "new opponent" or "done"',
};
let idleCount = 0;
function handsListen() {
  const scr = app.dataset.screen;
  if (!G.handsFree || G.muted || G.busy || rec.active || !HINT[scr]) return;
  if (scr === 'arena' && G.state?.status !== 'live') return;
  const cb = { howto: () => leaveHowto(), stance: submitStance, reveal: revealHeard, arena: playerTurn, results: resultsHeard }[scr];
  const btn = scr === 'stance' ? $('talkStance') : scr === 'arena' ? $('talkArena') : $('listenChip');
  startTalk(btn, (t) => { idleCount = 0; cb(t); }, { latched: true, hands: true, onIdle: () => handsIdle(scr) });
}
function handsIdle(scr) { // nobody spoke, or nothing was understood
  if (app.dataset.screen !== scr || !G.handsFree) return;
  idleCount++;
  if (scr === 'reveal') return startFight();
  if (scr === 'howto') return leaveHowto();
  if (scr === 'results') return;
  if (idleCount >= 6) { idleCount = 0; return notice('Mic closed after a minute of silence. Tap the talk button or press space to reopen it.', 8000); }
  setTimeout(handsListen, 250);
}
const autoListen = handsListen;
function revealHeard(t) {
  if (/someone else|somebody else|different|another|random|spin|switch|change/i.test(t)) $('btnRandom').click();
  else startFight();
}
function resultsHeard(t) {
  if (/rematch|again|one more/i.test(t)) $('btnRematch').click();
  else if (/new|different|someone|another/i.test(t)) $('btnNewOpp').click();
  else if (/home|take/i.test(t)) { G.homeReturn = 'results'; go('home'); }
  else if (/done|stop|finish|no\b|that'?s it/i.test(t)) reset();
  else handsListen();
}
function setHands(on) {
  G.handsFree = on; try { localStorage.setItem('gavelHands', on ? '1' : '0'); } catch {}
  for (const b of [$('btnHands'), $('btnHandsWelcome')]) { b.setAttribute('aria-pressed', on); b.textContent = on ? 'Hands-free: on' : 'Hands-free: off'; }
  if (on) handsListen(); else if (rec.active && rec.hands) stopTalk(null, null, true);
}
function showHowto() {
  audio(); go('howto'); micStream().catch(() => {});
  if (G.handsFree) speak('Here is how it works. Argue out loud, and give a reason. The moves on the right work by voice. Say ready when you are.', 'host').then(() => app.dataset.screen === 'howto' && handsListen());
}
function leaveHowto() { if (app.dataset.screen !== 'howto') return; if (rec.active) stopTalk(null, null, true); stopSpeaking(); enterStance('Say it out loud'); }
function enterStance(eyebrow) {
  audio(); $('stanceEyebrow').textContent = eyebrow; go('stance'); micStream().catch(() => {});
  if (G.handsFree) speak('Where do you actually stand on A.I.? Give me your take in a sentence or two.', 'host').then(() => app.dataset.screen === 'stance' && handsListen());
}

// ---------- waveform ----------
function drawWave() {
  vadTick();
  const s = app.dataset.screen; const cv = s === 'stance' ? $('waveStance') : s === 'arena' ? $('waveArena') : null;
  if (cv) {
    const g = cv.getContext('2d'), w = cv.width, h = cv.height; g.clearRect(0, 0, w, h);
    const src = rec.active ? micAnalyser : app.dataset.speak === 'ai' ? analyser : null;
    const data = new Uint8Array(64); if (src) src.getByteFrequencyData(data);
    const color = rec.active ? '#e5383b' : app.dataset.speak === 'ai' ? (G.state?.character.accent || '#2fa8ff') : '#2c3038';
    g.fillStyle = color; const n = 48, bw = w / n;
    for (let i = 0; i < n; i++) {
      let v = src ? data[Math.floor(i * 0.9)] / 255 : 0;
      if (rec.active && rec.sr) v = 0.25 + 0.25 * Math.sin(performance.now() / 120 + i);
      if (app.dataset.speak === 'ai' && !currentAudio) v = 0.2 + 0.2 * Math.sin(performance.now() / 150 + i * 0.7);
      const bh = Math.max(3, v * h); g.fillRect(i * bw + 2, (h - bh) / 2, bw - 4, bh);
    }
  }
  requestAnimationFrame(drawWave);
}

// ---------- screens ----------
function renderWall() { $('wall').replaceChildren(...CHARACTERS.map((c) => portraitEl(c))); }
function renderRoster() {
  $('roster').replaceChildren(...CHARACTERS.map((c) => {
    const b = document.createElement('button'); b.style.setProperty('--accent', c.accent);
    b.append(portraitEl(c));
    const m = document.createElement('div'); m.className = 'meta';
    m.innerHTML = `<b></b><span></span><i></i>`; m.children[0].textContent = c.name; m.children[1].textContent = c.title; m.children[2].textContent = c.specialty;
    b.append(m); b.onclick = () => pickFromRoster(c.id); return b;
  }));
}
function renderPrompts() {
  for (const [box, key, which] of [['qrBoxP1', 'prompt1Url', 'p1'], ['qrBoxP2', 'prompt2Url', 'p2']]) {
    if (!G.cfg[key]) continue; const img = new Image(); img.alt = 'QR code to download the prompt file'; img.src = `/api/qr.svg?which=${which}`; $(box).replaceChildren(img);
  }
}
async function renderHome() {
  $('homeStrip').replaceChildren(...CHARACTERS.map((c) => portraitEl(c)));
  try { G.cfg = { ...G.cfg, ...(await (await fetch('/api/config')).json()) }; } catch {} // the Mac's network address can change between venues
  const put = (box, label, url, src, alt) => { if (!url) return; const img = new Image(); img.alt = alt; img.src = src; $(box).replaceChildren(img); $(label).textContent = url.replace(/^https?:\/\//, ''); };
  put('qrBox', 'qrUrl', G.cfg.templateUrl, '/api/qr.svg', 'QR code to the Gavel Grok Bot template');
  put('qrBoxPhone', 'qrUrlPhone', G.cfg.phoneUrl, `/api/qr.svg?which=phone&t=${Date.now()}`, 'QR code to the copy-and-paste page for any AI assistant');
  put('qrBoxFile', 'qrUrlFile', G.cfg.takeHomeUrl, `/api/qr.svg?which=file&t=${Date.now()}`, 'QR code to the Gavel instructions file');
}
const pick = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

async function submitStance(text) {
  if (G.busy) return; G.busy = true;
  G.stance = text; $('stanceHeard').textContent = `“${text}”`; setSpeak('think', 'Finding your opponent…');
  try {
    const r = await apiJson('/api/match', { stance: text, difficulty: pick('difficulty'), mode: pick('mode'), characterId: G.preselect || undefined });
    if (r.tooVague && !G.preselect && !G.vagueAsked) { G.vagueAsked = true; await apiJson('/api/end', { sessionId: r.state.sessionId }); notice('Give me something to argue with. Is AI good, bad, overhyped? Pick a side.', 7000); $('stanceHeard').textContent = ''; return; }
    G.vagueAsked = false; G.preselect = null; G.state = r.state; showReveal(r.revealLine);
  } catch (e) { notice(e.message); } finally { G.busy = false; setSpeak(''); if (app.dataset.screen === 'stance') setTimeout(handsListen, 700); }
}
function showReveal(line) {
  const c = G.state.character; app.style.setProperty('--accent', c.accent);
  fillPortrait($('revealPortrait'), c);
  $('revealName').textContent = c.name; $('revealTitle').textContent = c.title; $('revealSpec').textContent = c.specialty;
  $('revealMove').textContent = c.move; $('revealMoveDesc').textContent = c.moveDesc; $('revealTopic').textContent = `“${G.state.topic}”`;
  $('revealLine').textContent = line || '';
  go('reveal'); sfx('reveal');
  const p = $('revealPortrait'); p.style.animation = 'none'; void p.offsetWidth; p.style.animation = '';
  const token = (G.revealSeq = (G.revealSeq || 0) + 1);
  setTimeout(() => app.dataset.screen === 'reveal' && speak(`Your opponent: ${c.name}, ${c.title}. Signature move: ${c.move}. ${line || ''}${G.handsFree ? ' Say fight when you are ready.' : ''}`, 'host').then(() => token === G.revealSeq && app.dataset.screen === 'reveal' && handsListen()), 900);
}
async function pickFromRoster(id) {
  if (G.rosterReturn === 'reveal' && G.state?.status === 'reveal') {
    try { G.state = (await apiJson('/api/rechoose', { sessionId: G.state.sessionId, characterId: id })).state; showReveal(''); } catch (e) { notice(e.message); }
  } else { G.preselect = id; enterStance(`You picked ${byId[id].name}`); }
}

// ---------- arena ----------
function renderHud(animateHit) {
  const s = G.state; if (!s) return;
  $('ptsHuman').textContent = s.scores.human; $('ptsAi').textContent = s.scores.ai;
  $('barHuman').style.width = s.integrity.human + '%'; $('barAi').style.width = s.integrity.ai + '%';
  if (animateHit) { const b = (animateHit === 'human' ? $('barHuman') : $('barAi')).parentElement; b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
  $('roundNo').textContent = `ROUND ${s.round}${s.totalRounds > 1 ? ' / ' + s.totalRounds : ''}`; $('roundName').textContent = s.roundName;
  $('pips').replaceChildren(...Array.from({ length: s.exchangesPerRound }, (_, i) => { const p = document.createElement('i'); if (i < s.exchange) p.className = 'on'; return p; }));
  $('switchedTag').hidden = !s.switched;
  $('moves').replaceChildren(...Object.entries(MOVES).map(([k, m]) => {
    const b = document.createElement('button'); b.textContent = m.label; b.title = m.hint; b.disabled = !s.moves[k] || s.status !== 'live';
    const sup = document.createElement('sup'); sup.textContent = s.moves[k]; b.append(sup); b.onclick = () => playerTurn('', k); return b;
  }));
}
function caption(by, text) { const c = $('caption'); c.replaceChildren(); const b = document.createElement('span'); b.className = 'by'; b.textContent = by; c.append(b, document.createTextNode(text)); c.scrollTop = 0; }
function toast(text, cls) { const t = document.createElement('div'); t.className = `toast ${cls}`; t.textContent = text; $('toasts').append(t); setTimeout(() => t.remove(), 4300); }
function pulse(cls) { const p = $('arenaPortrait'); p.classList.remove('hit', 'win'); void p.offsetWidth; p.classList.add(cls); }
async function overlay(small, big, sub, ms = 2100) {
  $('ovSmall').textContent = small; $('ovBig').textContent = big; $('ovSub').textContent = sub || '';
  $('overlay').hidden = false; await sleep(ms); $('overlay').hidden = true;
}

async function startFight() {
  if (G.busy) return; G.busy = true; G.revealSeq = (G.revealSeq || 0) + 1; if (rec.active) stopTalk(null, null, true); stopSpeaking(); audio();
  const c = G.state.character;
  fillPortrait($('arenaPortrait'), c); $('arenaName').textContent = c.name; $('arenaTitle').textContent = c.title; $('aiWho').textContent = c.short;
  $('arenaTopic').textContent = G.state.topic; $('youSaid').textContent = ''; caption(c.short, '…'); $('toasts').replaceChildren();
  go('arena'); renderHud(); setSpeak('think', 'Round 1');
  try {
    const startP = apiJson('/api/start', { sessionId: G.state.sessionId });
    sfx('round'); await overlay(`${c.name} · ${G.state.difficulty === 'boss' ? 'Final Boss' : G.state.difficulty}`, 'ROUND 1', G.state.roundName, 1700);
    const r = await startP; G.state = r.state; renderHud();
    await sayLine(r.line.text, c.id, c.short);
  } catch (e) { notice(e.message); } finally { G.busy = false; if (app.dataset.screen === 'arena') setSpeak(''); autoListen(); }
}
async function sayLine(text, speakerId, by) {
  caption(by, text); setSpeak('think');
  await speak(text, speakerId, () => {
    if (G.turnT0) { G.lastLatency = Math.round(performance.now() - G.turnT0); G.turnT0 = 0; console.info(`[latency] end of your speech to start of reply audio: ${G.lastLatency} ms`); $('btnSkip').title = `Last reply started ${(G.lastLatency / 1000).toFixed(1)}s after you finished`; }
    setSpeak('ai', speakerId !== G.state.character.id ? `${by} is speaking` : undefined);
  });
}
// Voice commands. A short utterance (up to 8 words) can contain the phrase anywhere ("uh, I'd like to
// call a witness"); a longer one only counts if it starts or ends with it, so a normal sentence that
// happens to mention a witness is still treated as an argument.
const CMD = {
  objection: "objection|i object|that'?s not true|what'?s your source|source",
  myturn: "(it'?s )?my turn|let me ask you( a question| something)?|i have a question for you",
  switch: "(let'?s )?(switch|swap|trade|flip) sides",
  witness: "(i )?(call|calling|bring in|get) (a|the|my|in a|another) witness|(i )?call (ingrid|dev|rhea|moe|tad|noor|calvin|amara|ezra|lou)",
  finish: "finish me|give me your best( shot)?|hit me with your best( shot)?",
};
const STOP_CMD = "stop( the)?( match| debate| fight)?|i'?m done|we'?re done|time'?s up|end (the )?(match|debate|fight)|that'?s enough";
function heard(said, pat) {
  const t = said.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const short = t.split(' ').length <= 8;
  return new RegExp(short ? `(^| )(${pat})( |$)` : `^(${pat}) | (${pat})$`).test(t);
}
const COMMANDS = Object.entries(CMD);

async function playerTurn(text, move) {
  if (!G.state || G.state.status !== 'live') return;
  if (G.busy) { if (app.dataset.speak !== 'ai') return; } // allowed to cut in while the opponent is talking
  stopSpeaking();
  if (G.roundLock) return;
  const said = (text || '').trim();
  if (said.split(/\s+/).length <= 6 && heard(said, STOP_CMD)) return stopMatch();
  if (!move) for (const [m, pat] of COMMANDS) if (heard(said, pat)) {
    if (G.state.moves[m] > 0) move = m; else notice(`${MOVES[m].label} is used up for this match.`, 3000);
    break;
  }
  if (!G.turnT0) G.turnT0 = performance.now();
  G.busy = true; const turnId = (G.turnSeq = (G.turnSeq || 0) + 1);
  $('youSaid').textContent = said ? `You: ${said}` : `You: ${MOVES[move]?.label || ''}`;
  setSpeak('think'); if (move) { sfx('move'); toast(MOVES[move].label.toUpperCase(), 'crit'); }
  try {
    const t = await apiJson('/api/turn', { sessionId: G.state.sessionId, text: said, move });
    G.state = t.state; renderHud(); G.roundLock = !!t.last;
    const judged = apiJson('/api/judge', { sessionId: G.state.sessionId, exchangeId: t.exchangeId }).catch(() => null); // never blocks the reply
    judged.then((j) => j && !j.roundEnd && applyScore(j));
    if (t.witness) await sayLine(t.witness.text, t.witness.characterId, `${t.witness.speaker} (witness)`);
    if (turnId === G.turnSeq) await sayLine(t.reply.text, G.state.character.id, G.state.character.short);
    if (t.last) {
      setSpeak('think', 'Judging the round…');
      const j = await judged;
      if (j) { applyScore(j); await roundEnd(j); } else notice('The referee is not responding. Press Stop match to see your result.', 8000);
    }
  } catch (e) {
    if (e.status === 409 && G.state.status !== 'live') return; notice(e.message);
  } finally { if (turnId === G.turnSeq) { G.busy = false; G.roundLock = false; if (app.dataset.screen === 'arena' && app.dataset.speak !== 'human') setSpeak(''); autoListen(); } }
}
const applied = new Set();
function applyScore(j) {
  if (applied.has(j.exchangeId)) return; applied.add(j.exchangeId);
  const before = G.state.scores; G.state = { ...j.state };
  const hitSide = j.state.scores.ai > before.ai ? 'human' : j.state.scores.human > before.human ? 'ai' : null;
  renderHud(hitSide);
  for (const a of j.awards) toast(`+${a.points} ${a.side === 'human' ? 'YOU' : G.state.character.short.toUpperCase()} · ${a.label}${a.note ? ': ' + a.note : ''}`, a.side);
  if (j.critical === 'human') { toast('CRITICAL COUNTER', 'crit'); pulse('hit'); sfx('critical'); }
  else if (j.critical === 'ai') { pulse('win'); }
}
async function roundEnd(j) {
  const r = j.roundEnd; const c = G.state.character;
  const who = r.winner === 'human' ? 'YOU TAKE IT' : r.winner === 'ai' ? `${c.short.toUpperCase()} TAKES IT` : 'EVEN';
  sfx('round'); await overlay(`Round ${r.round} · ${r.points.human} to ${r.points.ai}`, who, r.summary, 3400);
  if (j.final) return showResults(j.final);
  G.state = j.state; renderHud();
  const last = G.state.round >= G.state.totalRounds;
  sfx(last ? 'showdown' : 'round'); await overlay(last ? 'Last round' : 'Next', `ROUND ${G.state.round}`, G.state.roundName, 1600);
  if (j.nextOpening) await sayLine(j.nextOpening.text, c.id, c.short);
}
async function stopMatch() {
  if (!G.state) return; stopSpeaking(); if (rec.active) stopTalk(null, null, true); G.turnSeq = (G.turnSeq || 0) + 1; G.busy = true; setSpeak('think', 'Final verdict…');
  try { const r = await apiJson('/api/finish', { sessionId: G.state.sessionId }); G.state = r.state; showResults(r.final); }
  catch (e) { notice(e.message); } finally { G.busy = false; }
}
function showResults(v) {
  const s = G.state, c = s.character;
  $('resEyebrow').textContent = `Final${v.early ? ' · stopped early' : ''} · vs ${c.name} · ${s.difficulty === 'boss' ? 'Final Boss' : s.difficulty}`;
  $('resHeadline').textContent = v.winner === 'human' ? 'You win.' : v.winner === 'ai' ? `${c.short} wins.` : 'A draw.';
  fillPortrait($('resPortrait'), c); $('resHuman').textContent = s.scores.human; $('resAi').textContent = s.scores.ai;
  $('resVs').textContent = `You vs ${c.short} · “${s.topic}”`;
  $('resRounds').replaceChildren(...s.rounds.map((r) => { const li = document.createElement('li'); const b = document.createElement('b'); b.textContent = `R${r.round} ${r.name} → ${r.winner === 'human' ? 'you' : r.winner === 'ai' ? c.short : 'even'} `; li.append(b, document.createTextNode(r.summary || '')); return li; }));
  $('resArchetype').textContent = v.archetype; $('resStrongest').textContent = v.strongest || 'Not enough said to pick one.'; $('resWeakness').textContent = v.weakness || 'Nothing left open.';
  const ach = s.achievements.map((k) => { const li = document.createElement('li'); const b = document.createElement('b'); b.textContent = ACHIEVEMENTS[k].label; const sp = document.createElement('span'); sp.textContent = ACHIEVEMENTS[k].desc; li.append(b, sp); return li; });
  if (!ach.length) { const li = document.createElement('li'); li.className = 'none'; li.textContent = 'None this time. They have to be earned.'; ach.push(li); }
  $('resAch').replaceChildren(...ach); $('resLine').textContent = v.line || '';
  go('results'); sfx(v.winner === 'human' ? 'victory' : 'defeat'); applied.clear();
  setTimeout(() => app.dataset.screen === 'results' && (v.line ? speak(v.line, c.id) : Promise.resolve()).then(() => app.dataset.screen === 'results' && handsListen()), 1200);
  apiJson('/api/end', { sessionId: s.sessionId }).catch(() => {});
}
function reset() { stopSpeaking(); if (rec.active) stopTalk(null, null, true); G.roundLock = false; G.turnSeq = (G.turnSeq || 0) + 1; if (G.state) apiJson('/api/end', { sessionId: G.state.sessionId }).catch(() => {}); G.state = null; G.busy = false; G.preselect = null; applied.clear(); $('stanceHeard').textContent = ''; $('stanceText').value = ''; $('stanceEyebrow').textContent = 'Say it out loud'; go('welcome'); }

// ---------- wiring ----------
$('btnEnter').onclick = () => { G.preselect = null; showHowto(); };
$('btnReady').onclick = leaveHowto;
$('btnRosterWelcome').onclick = () => { G.rosterReturn = 'welcome'; go('roster'); };
$('btnRosterBack').onclick = () => go(G.rosterReturn === 'reveal' ? 'reveal' : G.rosterReturn);
$('btnSomeone').onclick = () => { stopSpeaking(); G.rosterReturn = 'reveal'; go('roster'); };
$('btnRandom').onclick = async () => { stopSpeaking(); try { G.state = (await apiJson('/api/rechoose', { sessionId: G.state.sessionId, characterId: 'random' })).state; showReveal(''); } catch (e) { notice(e.message); } };
$('btnFight').onclick = startFight;
$('stanceForm').onsubmit = (e) => { e.preventDefault(); const v = $('stanceText').value.trim(); if (v) submitStance(v); };
$('arenaForm').onsubmit = (e) => { e.preventDefault(); const v = $('arenaText').value.trim(); if (v) { $('arenaText').value = ''; $('arenaText').blur(); playerTurn(v); } };
bindTalk($('talkStance'), submitStance); bindTalk($('talkArena'), playerTurn);
$('btnMute').onclick = (e) => { G.muted = !G.muted; e.target.setAttribute('aria-pressed', G.muted); e.target.textContent = G.muted ? 'Unmute mic' : 'Mute mic'; $('talkArena').classList.toggle('muted', G.muted); setSpeak(app.dataset.speak); };
$('btnSkip').onclick = stopSpeaking;
$('btnHands').onclick = $('btnHandsWelcome').onclick = () => setHands(!G.handsFree);
$('btnStop').onclick = stopMatch; $('btnReset').onclick = reset; $('btnDone').onclick = reset;
document.querySelector('.brand-mark').onclick = reset; document.querySelector('.brand-mark').title = 'Back to the start';
$('btnRematch').onclick = () => { const id = G.state.character.id; G.preselect = id; submitStance(G.stance); };
$('btnNewOpp').onclick = () => { G.rosterReturn = 'results'; go('roster'); };
$('btnHomeBack').onclick = () => go(G.homeReturn || 'welcome');
document.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => { stopSpeaking(); if (b.dataset.go === 'home' && app.dataset.screen !== 'prompts') G.homeReturn = app.dataset.screen; go(b.dataset.go); }));
$('btnSound').onclick = (e) => { const on = e.target.getAttribute('aria-pressed') !== 'true'; e.target.setAttribute('aria-pressed', on); e.target.textContent = on ? 'SFX ON' : 'SFX OFF'; setSfxEnabled(on); };
$('btnFull').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); };
document.addEventListener('fullscreenchange', () => app.classList.toggle('projector', !!document.fullscreenElement));

window.gavelDebug = { G, rec, vad, get audio() { return { state: actx?.state, current: !!currentAudio, token: speakToken }; } };
(async function init() {
  renderWall(); renderRoster(); drawWave(); setSpeak('');
  let saved = '1'; try { saved = localStorage.getItem('gavelHands') ?? '1'; } catch {}
  setHands(saved !== '0'); // crowd mode is the default
  for (const c of CHARACTERS) { const i = new Image(); i.src = `portraits/${c.id}.jpg`; } // preload
  try { G.cfg = await (await fetch('/api/config')).json(); } catch { notice('Cannot reach the Gavel Arena server.', 10000); }
  if (G.cfg.mock) { $('mockTag').hidden = false; app.classList.add('mock'); }
  if (location.hash === '#home') go('home');
  if (location.hash === '#prompts') go('prompts');
})();
addEventListener('hashchange', () => { if (location.hash === '#prompts') return go('prompts'); if (location.hash === '#home') { G.homeReturn = app.dataset.screen === 'home' ? 'welcome' : app.dataset.screen; go('home'); } });
