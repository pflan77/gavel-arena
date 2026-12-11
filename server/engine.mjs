// Application-controlled match state. The models only propose; this file decides.
// Nothing here is written to disk: sessions live in memory and are dropped when a match ends or goes stale.
import { randomUUID } from 'node:crypto';
import { CHARACTERS, byId, MODES, MOVES, AWARDS, ACHIEVEMENTS, roundName } from '../public/characters.js';

const sessions = new Map();
const STALE_MS = 30 * 60 * 1000;
export const ROUND_CAP = 8; // max points per side per round
const EXCHANGE_AWARD_CAP = 2; // max awards per side per exchange
const INTEGRITY_PER_POINT = 4;

setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions) if (now - s.touched > STALE_MS) sessions.delete(id);
}, 60 * 1000).unref();

export function createSession({ stance, topic, difficulty, mode, characterId }) {
  const m = MODES[mode] ? mode : 'standard';
  const s = {
    id: randomUUID(),
    touched: Date.now(),
    status: 'reveal', // reveal -> live -> done
    difficulty: ['casual', 'contender', 'boss'].includes(difficulty) ? difficulty : 'contender',
    mode: m,
    characterId: byId[characterId] ? characterId : 'lou',
    topic: clip(topic, 140),
    stance: clip(stance, 600),
    round: 1,
    totalRounds: MODES[m].rounds,
    exchangesPerRound: MODES[m].exchanges,
    exchange: 0,
    scores: { human: 0, ai: 0 },
    roundPoints: { human: 0, ai: 0 },
    rounds: [], // completed round summaries
    roundLog: [], // award lines for the current round
    moves: Object.fromEntries(Object.entries(MOVES).map(([k, v]) => [k, v.uses])),
    movesUsed: [],
    switched: false,
    myTurnLeft: 0,
    finishArmed: false,
    flags: { checkmate: false, open_mind: false, wildcard: false, coreBroken: false, switchedWell: false },
    openPoints: [],
    transcript: [], // {id, role:'human'|'ai'|'witness'|'host', speaker, text, round}
    scored: new Set(),
    achievements: [],
    verdict: null,
  };
  sessions.set(s.id, s);
  return s;
}

export function getSession(id) {
  const s = sessions.get(id);
  if (s) s.touched = Date.now();
  return s;
}
export function dropSession(id) { sessions.delete(id); }

export function clip(v, n) { return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n); }

export function setCharacter(s, id) {
  if (s.status !== 'reveal') throw new Error('match already started');
  if (id === 'random') {
    const pool = CHARACTERS.filter((c) => c.id !== s.characterId);
    id = pool[Math.floor(Math.random() * pool.length)].id;
  }
  if (!byId[id]) throw new Error('unknown character');
  s.characterId = id;
}

export function addLine(s, role, speaker, text) {
  const line = { id: randomUUID(), role, speaker, text: clip(text, 1200), round: s.round };
  s.transcript.push(line);
  return line;
}

export function integrity(s) {
  const f = (opp) => Math.max(4, 100 - opp * INTEGRITY_PER_POINT);
  return { human: f(s.scores.ai), ai: f(s.scores.human) };
}

export function isLastExchange(s) { return s.exchange >= s.exchangesPerRound || s.finishArmed === 'closing'; }
export function isFinalRound(s) { return s.round >= s.totalRounds; }

// Called when the human takes a turn. Returns the validated move (or null) and advances counters.
export function beginExchange(s, move) {
  if (s.status !== 'live') throw new Error('match is not live');
  let used = null;
  if (move && MOVES[move]) {
    if (s.moves[move] > 0) {
      s.moves[move] -= 1;
      s.movesUsed.push({ move, round: s.round });
      used = move;
      if (move === 'myturn') s.myTurnLeft = 2;
      if (move === 'switch') s.switched = !s.switched;
      if (move === 'finish') s.finishArmed = 'armed';
    }
  }
  s.exchange += 1;
  if (s.finishArmed === 'armed' && used !== 'finish') s.finishArmed = 'closing';
  return used;
}

export function endExchangeBookkeeping(s) {
  if (s.myTurnLeft > 0) s.myTurnLeft -= 1;
}

// Validate a judge proposal for one exchange and apply it exactly once.
export function applyJudgement(s, exchangeId, proposal) {
  if (s.scored.has(exchangeId)) return { duplicate: true, awards: [] };
  s.scored.add(exchangeId);
  const applied = [];
  for (const side of ['human', 'ai']) {
    const seen = new Set();
    const list = Array.isArray(proposal?.[`${side}_awards`]) ? proposal[`${side}_awards`] : [];
    for (const a of list) {
      if (seen.size >= EXCHANGE_AWARD_CAP) break;
      const def = AWARDS[a?.type];
      if (!def || seen.has(a.type)) continue;
      // A second award in one exchange only counts when it is a different kind of achievement:
      // catching a flaw or an honest concession alongside an argument. No stacking argument + counter.
      const special = (t) => t === 'caught_it' || t === 'honest_move';
      if (seen.size === 1 && special(a.type) === special([...seen][0])) continue;
      const room = ROUND_CAP - s.roundPoints[side];
      if (room <= 0) break;
      const points = Math.min(def.points, room);
      seen.add(a.type);
      s.roundPoints[side] += points;
      s.scores[side] += points;
      const entry = { side, type: a.type, label: def.label, points, note: clip(a.note, 90) };
      applied.push(entry);
      s.roundLog.push(entry);
    }
  }
  const got = (side, type) => applied.some((a) => a.side === side && a.type === type);
  if (proposal?.ai_conceded_error === true && got('human', 'caught_it')) s.flags.checkmate = true;
  if (proposal?.human_changed_mind === true && got('human', 'honest_move')) s.flags.open_mind = true;
  if (proposal?.human_surprised_opponent === true && applied.some((a) => a.side === 'human' && a.points >= 2)) s.flags.wildcard = true;
  if (proposal?.human_core_claim_broken === true) s.flags.coreBroken = true;
  if (s.switched && got('human', 'strong_argument')) s.flags.switchedWell = true;
  const open = clip(proposal?.open_point, 100);
  if (open && !s.openPoints.includes(open)) s.openPoints.push(open);
  const human = applied.filter((a) => a.side === 'human').reduce((n, a) => n + a.points, 0);
  const ai = applied.filter((a) => a.side === 'ai').reduce((n, a) => n + a.points, 0);
  let critical = null;
  if (human >= 4 && human > ai) critical = 'human';
  else if (ai >= 4 && ai > human) critical = 'ai';
  return { duplicate: false, awards: applied, critical };
}

export function closeRound(s, summary) {
  const rp = s.roundPoints;
  const winner = rp.human > rp.ai ? 'human' : rp.ai > rp.human ? 'ai' : 'draw';
  // The round line is built from validated awards, so it can never contradict the numbers.
  const best = s.roundLog.filter((a) => winner === 'draw' || a.side === winner).sort((x, y) => y.points - x.points)[0];
  summary = best ? `${winner === 'draw' ? 'Dead even. Best moment' : 'Decided by'}: ${best.label.toLowerCase()}${best.note ? ` (${best.note})` : ''}.` : 'Nobody landed a scoring blow.';
  const done = {
    round: s.round, name: roundName(s.round, s.totalRounds), points: { ...rp }, winner,
    summary: clip(summary, 200), awards: s.roundLog,
  };
  s.rounds.push(done);
  if (isFinalRound(s)) { s.status = 'done'; }
  else { s.round += 1; s.exchange = 0; s.roundPoints = { human: 0, ai: 0 }; s.roundLog = []; s.finishArmed = false; s.myTurnLeft = 0; }
  return done;
}

// Final result. Achievements are decided here from validated state, never taken on the model's word alone.
export function finalize(s, verdict) {
  s.status = 'done';
  const { human, ai } = s.scores;
  const winner = human > ai ? 'human' : ai > human ? 'ai' : 'draw';
  const earned = [];
  if (winner === 'human') earned.push('machine_breaker');
  if (winner === 'human' && s.difficulty === 'boss') earned.push('giant_slayer');
  if (s.flags.checkmate) earned.push('checkmate');
  const fullMatch = s.rounds.length >= s.totalRounds;
  if (fullMatch && !s.flags.coreBroken && !s.flags.open_mind && human >= 5 && verdict?.held_core_claim === true) earned.push('unshakable');
  if (s.flags.open_mind) earned.push('open_mind');
  if (s.movesUsed.some((m) => m.move === 'switch') && s.flags.switchedWell) earned.push('devils_advocate');
  if (s.flags.wildcard) earned.push('wildcard');
  s.achievements = earned.filter((k) => ACHIEVEMENTS[k]);
  s.verdict = {
    winner,
    archetype: clip(verdict?.archetype, 40) || 'The Challenger',
    strongest: clip(verdict?.strongest_argument, 220),
    weakness: clip(verdict?.unresolved_weakness, 220) || s.openPoints[0] || '',
    line: clip(verdict?.verdict_line, 240),
    early: !fullMatch,
  };
  return s.verdict;
}

// What the browser is allowed to see.
export function publicState(s) {
  const c = byId[s.characterId];
  return {
    sessionId: s.id, status: s.status, difficulty: s.difficulty, mode: s.mode,
    character: { id: c.id, name: c.name, short: c.short, title: c.title, specialty: c.specialty, move: c.move, moveDesc: c.moveDesc, accent: c.accent },
    topic: s.topic, stance: s.stance,
    round: s.round, totalRounds: s.totalRounds, roundName: roundName(s.round, s.totalRounds),
    exchange: s.exchange, exchangesPerRound: s.exchangesPerRound,
    scores: { ...s.scores }, integrity: integrity(s), roundPoints: { ...s.roundPoints },
    moves: { ...s.moves }, switched: s.switched, myTurnLeft: s.myTurnLeft,
    rounds: s.rounds, achievements: s.achievements, verdict: s.verdict,
  };
}
