// Canned stand-ins used only when there is no XAI_API_KEY, so the full loop and UI can be exercised offline.
// Clearly labelled MOCK in the UI. No real debate quality here.
import { CHARACTERS } from '../public/characters.js';

const LINES = [
  "No, that's backwards. A tool that's right nine times out of ten still needs somebody checking the tenth. Who's doing that in your version?",
  "Ok, that one's fair. I'll give you the part about speed. But fast and unchecked is how a grocery chain ends up with every card frozen on a Friday.",
  "Here's my problem with that. You're describing the demo. I'm asking about a regular Tuesday with a tired person and a deadline.",
  "I've seen this movie. The new thing works, the bill goes to somebody who wasn't in the room, and everyone acts surprised.",
  "That's a real hit, and I'm dropping the point about cost. What I'm keeping is this: nobody asked the people it lands on.",
];
let i = 0;

export function line() { return LINES[i++ % LINES.length]; }

export function match(stance) {
  const pro = /good|great|love|excite|optimis|help|better|amazing|build/i.test(stance);
  const con = /bad|scar|danger|risk|job|worr|afraid|hype|overrat/i.test(stance);
  const pool = pro && !con ? ['tad', 'ingrid', 'noor'] : con && !pro ? ['rhea', 'moe', 'dev'] : ['lou', 'calvin', 'amara', 'ezra'];
  const id = pool[Math.floor(Math.random() * pool.length)];
  const c = CHARACTERS.find((x) => x.id === id);
  return { character_id: id, topic: stance.split(/[.!?]/)[0].slice(0, 90), reveal_line: `${c.short} has heard this one before, and ${c.short} did not enjoy it.`, too_vague: false };
}

export function judge(human) {
  const words = human.text.split(/\s+/).length;
  const reason = /because|since|so that|for example|which means/i.test(human.text);
  const human_awards = [];
  if (reason && words > 12) human_awards.push({ type: 'strong_argument', note: 'gave a reason that holds' });
  else if (reason) human_awards.push({ type: 'clean_counter', note: 'answered the point' });
  const ai_awards = Math.random() < 0.6 ? [{ type: 'clean_counter', note: 'answered the actual point' }] : [];
  return { human_awards, ai_awards, ai_conceded_error: false, human_changed_mind: false, human_surprised_opponent: false, human_core_claim_broken: false, open_point: '', round_summary: 'A close round decided by who gave reasons instead of volume.' };
}

export function verdict(s, winner) {
  return {
    archetype: 'The Test Pilot', strongest_argument: 'Mock mode: no real transcript analysis was run.',
    unresolved_weakness: 'Mock mode: add an xAI key for a real verdict.', held_core_claim: false,
    verdict_line: winner === 'human' ? 'You got me. Mostly because I am five canned sentences in a trench coat.' : 'I win, and I am five canned sentences in a trench coat.',
  };
}
