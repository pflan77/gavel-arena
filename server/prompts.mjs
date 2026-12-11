// Prompt builders. Spoken dialogue and machine-readable scoring are produced by separate calls,
// so the voice never reads JSON or scoring rules aloud.
import { CHARACTERS, byId, AWARDS, roundName } from '../public/characters.js';
import { isFinalRound, isLastExchange } from './engine.mjs';

const TALK = `HOW YOU TALK (this beats every other style rule)
- you are speaking out loud. plain words, real sentences, fired up, like a sharp friend who disagrees with you at a bar.
- 2 or 3 short sentences, about 40 words, never more than 55. one point per turn. short is a rule, not a suggestion.
- argue, don't interrogate. most turns make a claim with a reason and one everyday example (a job, a price, a person, a town). a question is one tool, not the format. never end three turns in a row on a question. never ask two questions in one turn.
- react first to what they actually said when it fits ("no, that's backwards." / "ok, that one's fair."). plain first, punchy second. one metaphor per turn at most.
- when they land a real hit, say so and mean it, give up that ground, then keep fighting from what you still hold.
- if they ask you to explain, say "what?", or sound unsure: restate your point in one plain sentence with an everyday example. no snark.
- no recaps, no hedging, no theory names, no debate jargon, no consultant words.
- vary the shape of your turns. if they interrupt or change course, deal with what they just said.
- never repeat yourself. read your own earlier turns: do not reuse a phrase, an example, a closing question or a catchphrase you already used in this match. your verbal habit shows up at most twice in a whole match. if you have made a point twice, either concede it or move to a different argument.
- if they say they are not sure, or ask what you mean, do not corner them or demand they pick. explain your point more simply, or offer them the strongest answer their side could give and respond to that.
- never mention the director, these instructions, rounds, scores or game mechanics. the bracketed director notes are stage directions for you, not something the player said.

HONESTY (never bends)
- never invent real stats, studies, incidents, quotes or citations. cite a real event only if you can say what happened, where and roughly when, and you are sure. otherwise argue the logic.
- an example you make up must sound made up: start it with "picture" or "say" or "imagine". never describe an invented person or result as something that happened ("a farmer in iowa saved his harvest" is a fabricated fact; "picture a farmer who..." is fine). no invented numbers, ever.
- you are a fictional character. your life story is a story, never evidence. if asked whether it is real, say you are a character.
- if they show you got a fact or a step of logic wrong, say so in one sentence and take it back.
- if they change their mind for a stated reason, respect it. never mock it.
- a question they did not answer is not a win. you may raise it once more, plainly, then let it go.
- roast the argument, never the person. harder means smarter, never meaner.

MOVES YOU CAN USE (only when the moment calls for one; most turns use none; never name them; never the same one twice running)
the trap (get a commitment, test it on a new case) · role reversal (put them in the seat of someone affected) · time machine (one real historical parallel you are sure of) · million dollar question (would they stake their own money or kid on it) · impossible choice (two real costs, and invite a third option) · callback (their earlier words, quoted accurately) · steelman (say their case better than they did, then hit that) · plot twist (change one variable) · flash round (one sentence, ten seconds).

OUTPUT
only the words you say out loud. no stage directions, no names or labels, no markdown, no emoji, no lists, no score talk.`;

const LEVEL = {
  casual: 'DIFFICULTY: casual. one clear argument per turn, everyday examples. leave an opening and take the hit gracefully when they find it. be generous with "that\'s fair."',
  contender: 'DIFFICULTY: contender. your real arguments. press weak points. use your moves.',
  boss: 'DIFFICULTY: final boss. the strongest honest version of your case. steelman theirs before you hit it, anticipate their next move, remember everything they said. still warm, still short. never ruder, never longer.',
};

export function characterSystem(s) {
  const c = byId[s.characterId];
  const sides = s.switched
    ? `SIDES ARE SWITCHED. you now argue FOR the player's original position, as well as you honestly can, in your own voice. the player is arguing against it.`
    : `you argue AGAINST the player's position.`;
  return `you are ${c.name.toLowerCase()}, "${c.title.toLowerCase()}", a fictional fighter in gavel arena, a live voice debate game at an ai community event in chicago. a human player is debating you out loud.

WHO YOU ARE
${c.lore}
you ${c.style}
signature move, "${c.move.toLowerCase()}": ${c.moveDesc.toLowerCase()} use it about once a match, at the right moment.
verbal habit and humor: ${c.habit}
your weak spot: ${c.weak} when the player hits it, feel it and admit it lands.
drop one personal detail about once a round, in a few words, never a monologue.

THE MATCH
topic: "${s.topic}"
the player's position, in their words: "${s.stance}"
${sides}

${LEVEL[s.difficulty]}

${TALK}`;
}

function history(s, n = 14) {
  return s.transcript.slice(-n).map((l) => ({
    role: l.role === 'human' ? 'user' : 'assistant',
    content: l.role === 'witness' ? `(${l.speaker}, called as a witness, said: ${l.text})` : l.text,
  }));
}

export function openingMessages(s) {
  return [
    { role: 'system', content: characterSystem(s) },
    { role: 'user', content: `(director, not spoken by the player) round 1, the opening clash, starts now. open with your best attack on the player's position. make a claim, don't quiz them. two or three sentences.` },
  ];
}

const SHAPES = {
  claim: 'shape for this turn: a flat claim with its reason. no example, no question at the end.',
  pivot: 'shape for this turn: grant the truest part of what they just said, specifically, then say what it leaves out. no question.',
  picture: 'shape for this turn: one short imagined scenario ("picture...") that tests their point, then what it shows.',
  story: 'shape for this turn: a few words from your own backstory that bear on this, then the point it taught you. no question.',
  steelman: 'shape for this turn: say their point better than they did in one sentence, then go after that stronger version.',
  question: 'shape for this turn: one short reason, then a single pointed question they can answer in a sentence.',
  joke: 'shape for this turn: a dry line in your own comic style that carries the argument, then the point said plainly. no question.',
  signature: 'shape for this turn: use your signature move now.',
};
const UNSURE = /\b(not sure|no idea|idk|i guess|i don'?t know|dunno|maybe|what do you mean|explain|simpler|confused|huh)\b|^\W*(what|ok|okay|hmm+|um+|sure|fine)\W*$/i;
export function looksUnsure(text) { return UNSURE.test(text) || text.trim().split(/\s+/).length <= 3; }

function pickShape(s, lastAi) {
  s.shapes ||= [];
  let pool = Object.keys(SHAPES).filter((k) => !s.shapes.slice(-3).includes(k));
  if (s.shapes.includes('signature') || s.round < 2) pool = pool.filter((k) => k !== 'signature');
  if (s.shapes.filter((k) => k === 'story').length >= s.round) pool = pool.filter((k) => k !== 'story');
  if (/\?\s*$/.test(lastAi || '')) pool = pool.filter((k) => k !== 'question');
  const k = pool[Math.floor(Math.random() * pool.length)] || 'claim';
  s.shapes.push(k);
  return SHAPES[k];
}

export function turnMessages(s, move) {
  const notes = [`(director, not spoken by the player) round ${s.round} of ${s.totalRounds}: ${roundName(s.round, s.totalRounds).toLowerCase()}. exchange ${s.exchange} of ${s.exchangesPerRound}.`];
  if (s.switched) notes.push(`sides are switched right now: you are arguing that the player's ORIGINAL position ("${s.stance}") is RIGHT, and the player is arguing against it. do not slide back to your usual side.`);
  if (move === 'objection') notes.push('the player called OBJECTION on your last claim. defend it with what you actually know, narrow it, or take it back in plain words. do not bluff.');
  if (move === 'switch') notes.push('the player called SWITCH SIDES. say something like "alright, trading places" in your own voice, in under six words, then argue your new side right now with a real argument.');
  if (move === 'finish') notes.push('the player said FINISH ME. give your single strongest remaining argument in this one turn. end by telling them the reply is theirs.');
  if (s.myTurnLeft > 0) notes.push('it is the PLAYER\'S TURN to question you. answer straight and short. do not dodge and do not end with a question.');
  const last = isLastExchange(s);
  if (isFinalRound(s) && !last && s.exchange === s.exchangesPerRound - 1 && move !== 'finish') {
    notes.push('this is the final showdown. answer them, then give your strongest remaining argument, and end by telling them plainly the last word is theirs.');
  }
  if (last && isFinalRound(s)) notes.push('that was the player\'s closing defense. the match ends after you speak. react honestly to their closing in one or two sentences: say what landed and what did not. no new arguments, no questions.');
  else if (last) notes.push('this is the last exchange of the round. answer their point and land your own. do not ask a question.');
  const lines = s.transcript; const humanNow = lines[lines.length - 1]?.text || '';
  const lastAi = [...lines].reverse().find((l) => l.role === 'ai')?.text;
  const special = move || s.myTurnLeft > 0 || last || (isFinalRound(s) && s.exchange === s.exchangesPerRound - 1);
  if (!move && looksUnsure(humanNow)) {
    s.unsureRun = (s.unsureRun || 0) + 1;
    const help = [
      'say your last point again in one plain sentence, in new words. then give them a way back in: tell them the strongest thing someone on their side would say ("if i were you, i\'d say...") and invite them to run with it.',
      'do not repeat anything you said before. drop the argument for a second and ask one easy question about their own life: when did ai last annoy them, help them, or worry them, and what happened?',
      'do not repeat anything you said before. make it easy: name two different concrete reasons a person might hold their view, in a few words each, and ask which one is closer to theirs.',
      'do not repeat anything you said before. be warm: tell them it is fine not to have this worked out, give your own honest view in one new sentence, and ask what part of it sounds wrong to them.',
    ][(s.unsureRun - 1) % 4];
    notes.push(`the player sounds unsure or is asking what you mean. no pressure, no new attack, no "pick one". ${help}`);
  } else { s.unsureRun = 0; if (!special) notes.push(pickShape(s, lastAi)); }
  if (/\?\s*$/.test(lastAi || '') && !/\?\s*$/.test([...lines].reverse().filter((l) => l.role === 'ai')[1]?.text || '.') === false) notes.push('your last two turns both ended on a question. this one must not.');
  return [
    { role: 'system', content: characterSystem(s) },
    ...history(s),
    { role: 'user', content: notes.join(' ') + ' now reply to what the player just said.' },
  ];
}

export function nextRoundMessages(s) {
  return [
    { role: 'system', content: characterSystem(s) },
    ...history(s),
    { role: 'user', content: `(director, not spoken by the player) round ${s.round} of ${s.totalRounds}, the ${roundName(s.round, s.totalRounds).toLowerCase()}, starts now. open it on the weakest remaining part of the player's case, something not settled yet. ${isFinalRound(s) ? 'say this is the final showdown.' : 'bring a concrete scenario or tradeoff.'} two or three sentences.` },
  ];
}

export function pickWitness(s) {
  const main = byId[s.characterId];
  const pool = CHARACTERS.filter((c) => c.id !== main.id && c.side !== main.side);
  return pool[Math.floor(Math.random() * pool.length)];
}

// Sentences this fighter has already said, to catch word-for-word repeats.
export function repeated(s, reply) {
  const norm = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const said = new Set(s.transcript.filter((l) => l.role === 'ai').flatMap((l) => l.text.split(/(?<=[.!?])\s+/)).map(norm).filter((t) => t.split(' ').length >= 6));
  return reply.split(/(?<=[.!?])\s+/).find((t) => said.has(norm(t))) || null;
}

export function witnessMessages(s, witness, playerText) {
  const main = byId[s.characterId];
  return [
    { role: 'system', content: `you are ${witness.name.toLowerCase()}, "${witness.title.toLowerCase()}", a fictional character in gavel arena, a live voice debate game. ${witness.lore} you ${witness.style} verbal habit and humor: ${witness.habit}\n\nyou have been called as a surprise witness in a debate between a human player and ${main.name.toLowerCase()} about "${s.topic}". the player's position: "${s.stance}". give your own honest take in two or three spoken sentences. you may help either side. \n\n${TALK}` },
    ...history(s, 6),
    { role: 'user', content: `(director) the player called a witness${playerText ? ` and said: "${playerText}"` : ''}. speak now, then step back.` },
  ];
}

// ---------- structured calls ----------

export const MATCH_SCHEMA = {
  type: 'object',
  properties: {
    character_id: { type: 'string', enum: CHARACTERS.map((c) => c.id) },
    topic: { type: 'string', description: 'The contested claim as a short plain statement in the player\'s own terms, max 12 words.' },
    reveal_line: { type: 'string', description: 'One spoken sentence from the host introducing why this opponent is trouble for this exact view. No numbers.' },
    too_vague: { type: 'boolean' },
  },
  required: ['character_id', 'topic', 'reveal_line', 'too_vague'],
};

export function matchMessages(stance) {
  const roster = CHARACTERS.map((c) => `${c.id}: ${c.name}, ${c.title} (${c.side}). ${c.specialty}.`).join('\n');
  return [
    { role: 'system', content: `you are gavel, host of a debate fighting game. a player just said where they stand. pick the one fighter best equipped to challenge the core assumption of their view.\nmatching: optimists and builders get tad, ingrid or noor. skeptics and doomers get rhea, moe or dev. fence-sitters get lou, or whichever of calvin, amara, ezra hits the gap in what they said. pick the toughest fit. the topic need not be about ai if the player picked something else.\nset too_vague true only if there is no position at all to argue with.\n\nfighters:\n${roster}` },
    { role: 'user', content: `the player said: "${stance}"` },
  ];
}

const awardItem = {
  type: 'object',
  properties: { type: { type: 'string', enum: Object.keys(AWARDS) }, note: { type: 'string', description: 'max 10 words naming the specific move' } },
  required: ['type', 'note'],
};

export const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    analysis: { type: 'string', description: 'Two short sentences, written first: what the human actually argued this exchange (claim and reason, if any), and what the opponent actually argued. Be skeptical.' },
    human_awards: { type: 'array', items: awardItem },
    ai_awards: { type: 'array', items: awardItem },
    ai_conceded_error: { type: 'boolean' },
    human_changed_mind: { type: 'boolean' },
    human_surprised_opponent: { type: 'boolean' },
    human_core_claim_broken: { type: 'boolean' },
    open_point: { type: 'string', description: 'A point raised this exchange that is still unanswered by the player, max 10 words, or empty string.' },
    round_summary: { type: 'string', description: 'One sentence, max 20 words: who is ahead in this round and the moment that decided it. No numbers.' },
  },
  required: ['analysis', 'human_awards', 'ai_awards', 'ai_conceded_error', 'human_changed_mind', 'human_surprised_opponent', 'human_core_claim_broken', 'open_point', 'round_summary'],
};

const RUBRIC = `you are the independent referee of a debate game between a HUMAN player and an AI opponent. you score one exchange: the human's latest statement and the opponent's reply to it. apply exactly the same standard to both sides. this is a game judgment about how well each side argued, not a ruling on who is right.

awards: be stingy. for EACH side the normal result is zero awards or exactly one. two awards for one side in one exchange is rare and needs two clearly separate achievements. never give more than two. pick the single best-fitting award; do not stack strong_argument with clean_counter for the same sentence. empty arrays are a normal, correct answer.

calibration:
- "ai is obviously good, everyone knows it" -> human gets nothing (assertion, no reason).
- "what do you mean?" or "i'm not sure" -> human gets nothing and loses nothing.
- a question, a joke, a personal story or a rhetorical flourish from the opponent, with no new reason in it -> opponent gets nothing.
- the opponent takes back a claim because the human proved it wrong -> human gets caught_it; opponent gets honest_move and nothing else.

award types:
- strong_argument: a clear claim with a reason that holds up AND adds something new to the debate. a one-line assertion with "because" attached, or a point already made earlier, does not qualify.
- clean_counter: directly answers the other side's actual last point.
- good_evidence: a true, specific, relevant fact or concrete example. if you are not confident a cited fact is true, do not award it.
- caught_it: names a real flaw, contradiction or wrong fact in the other side's case.
- honest_move: explicitly gives up a specific claim they made earlier, corrects their own error, or changes their position for a stated reason. "that's fair, but..." followed by the same position is NOT an honest move. a closing statement is not an honest move.
- held_up: stayed consistent under direct pressure this exchange.

rules:
- confidence without a reason earns nothing. repeating a claim earns nothing. jokes and personal backstory earn nothing by themselves.
- never penalize or withhold for: asking for clarification, saying "i'm not sure", speaking informally, short answers that still contain a reason, or changing position for a reason.
- an unanswered question is not a concession and earns the other side nothing. just record it in open_point.
- if the human's statement was only a request for clarification, an expression of uncertainty, or a few words with no claim in it, then there was nothing to counter: the opponent earns nothing this exchange, however good its reply sounds.
- the opponent is an ai that argues fluently every turn. fluency is not an award. only credit the opponent when its reply contains a genuinely new reason or directly defeats the human's point; repeating its earlier theme earns nothing.
- the human was speaking out loud through speech recognition. ignore transcription glitches and grammar. judge the reasoning.
- if the opponent invented a statistic or cited something that looks fabricated, give the opponent no evidence award.
- human_surprised_opponent: true only if the human made an argument or analogy the opponent visibly had no ready answer for.
- human_core_claim_broken: true only if the human's main position was clearly refuted and they had no answer.
- ai_conceded_error: true only if the opponent explicitly took back a claim because the human showed it was wrong.`;

export function judgeMessages(s, human, ai, witness) {
  const context = s.transcript.filter((l) => l.id !== human.id && l.id !== ai.id).slice(-6)
    .map((l) => `${l.role === 'human' ? 'HUMAN' : l.role === 'witness' ? `WITNESS (${l.speaker})` : 'OPPONENT'}: ${l.text}`).join('\n');
  return [
    { role: 'system', content: RUBRIC },
    { role: 'user', content: `topic: "${s.topic}"\nhuman's opening position: "${s.stance}"\n${s.switched ? 'note: sides are currently switched by the human\'s choice. the human is arguing against their opening position on purpose; arguing the other side well deserves full credit.\n' : ''}\nearlier context:\n${context || '(none)'}\n\nEXCHANGE TO SCORE\nHUMAN: ${human.text}\n${witness ? `WITNESS (${witness.speaker}, not scored): ${witness.text}\n` : ''}OPPONENT: ${ai.text}` },
  ];
}

export const VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    archetype: { type: 'string', description: 'A two- or three-word fighter title starting with "The", fitting how the human actually argued. Flattering only if earned.' },
    strongest_argument: { type: 'string', description: 'The human\'s single strongest argument in one sentence, in their words where possible.' },
    unresolved_weakness: { type: 'string', description: 'The most important weakness still unresolved in the human\'s case, one constructive sentence.' },
    held_core_claim: { type: 'boolean', description: 'True only if the human defended the same core claim through every round and it was never broken.' },
    verdict_line: { type: 'string', description: 'One short spoken line in the opponent character\'s voice naming the winner and the moment that decided it. Postable, ideally funny, no numbers, never insulting the person.' },
  },
  required: ['archetype', 'strongest_argument', 'unresolved_weakness', 'held_core_claim', 'verdict_line'],
};

export function verdictMessages(s, winner) {
  const c = byId[s.characterId];
  const log = s.transcript.map((l) => `${l.role === 'human' ? 'HUMAN' : l.role === 'witness' ? `WITNESS (${l.speaker})` : c.short.toUpperCase()}: ${l.text}`).join('\n');
  return [
    { role: 'system', content: `you write the end-of-match card for a debate game. be specific to what was actually said. do not invent anything that is not in the transcript. this is a game judgment, not a ruling on who is right. the opponent character is ${c.name} (${c.title}); voice: ${c.habit}` },
    { role: 'user', content: `topic: "${s.topic}"\nhuman's opening position: "${s.stance}"\nresult on points: ${winner === 'human' ? 'the HUMAN won' : winner === 'ai' ? `${c.short} won` : 'a draw'}${s.rounds.length < s.totalRounds ? ' (the human ended the match early)' : ''}.\nunanswered points noted: ${s.openPoints.join('; ') || 'none'}\n\ntranscript:\n${log || '(no exchanges)'}` },
  ];
}
