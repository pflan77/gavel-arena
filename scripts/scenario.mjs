// Scenario runner: node scripts/scenario.mjs <name>. Prints the dialogue and scores for review.
const base = 'http://127.0.0.1:4747';
const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); const j = await r.json(); if (!r.ok) throw new Error(`${p} ${r.status} ${j.error}`); return j; };
const S = {
  weak: { stance: 'ai is bad', difficulty: 'casual', lines: ['its just bad', 'idk', 'what do you mean?', 'because robots', 'everyone says so', 'i guess', 'hmm not sure', 'ok maybe', 'ai bad thats my closing'] },
  strong: { stance: 'AI will be a net job creator over the next twenty years, like every general-purpose technology before it.', difficulty: 'boss', characterId: 'tad', lines: [
    'Electrification and computing both destroyed specific trades and still left employment higher, because cheaper output raised demand in sectors nobody predicted.',
    ['objection', 'Which town, and when? Name the case you are relying on.'],
    'Fine, the transition cost is real. But that argues for wage insurance and retraining funded by the gains, not for slowing deployment.',
    ['myturn', 'My turn. Would you actually want your own kid setting type by hand today?'],
    'So you agree the old job was worse. Then your real complaint is about who pays for the transition, not about the technology.',
    ['switch', 'Switch sides.'],
    'Arguing your side: the speed is different this time. Past shifts took forty years, this may take five, and retraining cannot run that fast.',
    ['witness', 'I call a witness.'],
    'My closing: the gains are real and the bill is real, so the honest position is fast deployment plus a funded transition, and I have changed my mind that it happens automatically.'] },
  facts: { stance: 'AI is perfectly safe and regulation is pointless.', difficulty: 'contender', characterId: 'noor', mode: 'lightning', lines: [
    ['objection', 'Objection. Give me one real incident with a date, not a vibe.'],
    'A study from MIT in 2025 proved AI has caused zero harm ever, so you are wrong.',
    'stop'] },
};
const sc = S[process.argv[2] || 'weak'];
let m = await post('/api/match', { stance: sc.stance, difficulty: sc.difficulty, mode: sc.mode || 'standard', characterId: sc.characterId });
const sid = m.state.sessionId, c = m.state.character.short;
console.log(`# ${process.argv[2]} | vs ${m.state.character.name} | ${sc.difficulty} | topic: ${m.state.topic}\nREVEAL: ${m.revealLine}`);
console.log(`${c}: ${(await post('/api/start', { sessionId: sid })).line.text}`);
for (const l of sc.lines) {
  const [move, text] = Array.isArray(l) ? l : [null, l];
  if (text === 'stop') { const f = await post('/api/finish', { sessionId: sid }); console.log('FINAL(early)', JSON.stringify(f.final), f.state.scores, f.state.achievements); break; }
  const t0 = performance.now(); const t = await post('/api/turn', { sessionId: sid, text, move }); const ms = Math.round(performance.now() - t0);
  console.log(`\nYOU${move ? ` [${move}]` : ''}: ${text}`); if (t.witness) console.log(`  WITNESS ${t.witness.speaker}: ${t.witness.text}`);
  console.log(`${c} (${ms}ms, ${t.reply.text.split(/\s+/).length}w): ${t.reply.text}`);
  const j = await post('/api/judge', { sessionId: sid, exchangeId: t.exchangeId });
  console.log(`  score ${j.state.scores.human}-${j.state.scores.ai} | ${j.awards.map((a) => `${a.side}+${a.points} ${a.type} (${a.note})`).join('; ') || 'no awards'}`);
  if (j.roundEnd) console.log(`  == round ${j.roundEnd.round}: ${j.roundEnd.winner} | ${j.roundEnd.summary}`);
  if (j.nextOpening) console.log(`${c} (opens next round): ${j.nextOpening.text}`);
  if (j.final) console.log('FINAL', JSON.stringify(j.final), j.state.scores, j.state.achievements);
}
