// Original synthesized sound effects (Web Audio, no samples, nothing to license).
// They are short, quiet, and suppressed entirely while anyone is speaking.
let ctx, enabled = true, ducked = false;
export function setSfxEnabled(v) { enabled = v; }
export function setDucked(v) { ducked = v; }

function tone({ type = 'square', from, to = from, t = 0, dur = 0.15, gain = 0.06 }) {
  const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime + t;
  o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + dur + 0.02);
}
function noise({ t = 0, dur = 0.2, gain = 0.05, freq = 1200 }) {
  const n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; g.gain.value = gain;
  s.connect(f).connect(g).connect(ctx.destination); s.start(ctx.currentTime + t);
}
const SOUNDS = {
  reveal: () => { tone({ type: 'sawtooth', from: 70, to: 220, dur: 0.6, gain: 0.07 }); noise({ t: 0.55, dur: 0.35, gain: 0.09, freq: 500 }); tone({ from: 110, to: 55, t: 0.55, dur: 0.5, gain: 0.09, type: 'triangle' }); },
  round: () => { tone({ from: 660, dur: 0.09 }); tone({ from: 880, t: 0.11, dur: 0.16 }); },
  showdown: () => { [220, 277, 330, 440].forEach((f, i) => tone({ type: 'sawtooth', from: f, t: i * 0.11, dur: 0.2, gain: 0.05 })); noise({ t: 0.45, dur: 0.3, freq: 300, gain: 0.07 }); },
  critical: () => { tone({ type: 'sawtooth', from: 1400, to: 180, dur: 0.22, gain: 0.07 }); noise({ dur: 0.12, freq: 2500, gain: 0.05 }); },
  move: () => { tone({ from: 520, to: 1040, dur: 0.12, gain: 0.05 }); },
  victory: () => { [523, 659, 784, 1047].forEach((f, i) => tone({ from: f, t: i * 0.13, dur: 0.24, gain: 0.06, type: 'triangle' })); },
  defeat: () => { [392, 330, 262].forEach((f, i) => tone({ from: f, t: i * 0.18, dur: 0.3, gain: 0.05, type: 'triangle' })); },
};
export function sfx(name) {
  if (!enabled || ducked || !SOUNDS[name]) return;
  try { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); SOUNDS[name](); } catch {}
}
