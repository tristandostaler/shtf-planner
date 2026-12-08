// Radio cheat sheets: phonetic alphabet, Morse code, prowords, and check-in schedule helpers.

export const PHONETIC: [string, string][] = [
  ['A', 'Alfa'], ['B', 'Bravo'], ['C', 'Charlie'], ['D', 'Delta'], ['E', 'Echo'], ['F', 'Foxtrot'], ['G', 'Golf'], ['H', 'Hotel'], ['I', 'India'],
  ['J', 'Juliett'], ['K', 'Kilo'], ['L', 'Lima'], ['M', 'Mike'], ['N', 'November'], ['O', 'Oscar'], ['P', 'Papa'], ['Q', 'Quebec'], ['R', 'Romeo'],
  ['S', 'Sierra'], ['T', 'Tango'], ['U', 'Uniform'], ['V', 'Victor'], ['W', 'Whiskey'], ['X', 'X-ray'], ['Y', 'Yankee'], ['Z', 'Zulu'],
  ['0', 'Zero'], ['1', 'One'], ['2', 'Two'], ['3', 'Tree'], ['4', 'Fower'], ['5', 'Fife'], ['6', 'Six'], ['7', 'Seven'], ['8', 'Eight'], ['9', 'Niner'],
];

export const MORSE: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', '/': '-..-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '@': '.--.-.',
};

export const toMorse = (text: string) => text.toUpperCase().split(/\s+/).filter(Boolean)
  .map((w) => (w === 'SOS' ? '...---...' : w.split('').map((c) => MORSE[c] || '').filter(Boolean).join(' '))).join(' / ');

export const PROWORDS: [string, string][] = [
  ['MAYDAY ×3', 'Life-threatening emergency. Everyone else stops transmitting.'],
  ['PAN-PAN ×3', 'Urgent, but no immediate danger to life.'],
  ['OVER', 'I have finished; I expect a reply.'],
  ['OUT', 'I have finished; no reply expected. (Never "over and out".)'],
  ['ROGER', 'I received your last message.'],
  ['WILCO', 'I will comply.'],
  ['SAY AGAIN', 'Repeat your last message (or the part named).'],
  ['I SPELL', 'Spelling the next word with the phonetic alphabet.'],
  ['BREAK', 'A pause between parts of a message, or a request to interrupt.'],
  ['WAIT / WAIT OUT', 'Pause a few seconds / longer; I will call back.'],
  ['CORRECTION', 'I made an error; the correct version follows.'],
  ['AFFIRMATIVE / NEGATIVE', 'Yes / No.'],
  ['RADIO CHECK', 'How do you hear me? Reply e.g. "loud and clear", "weak but readable".'],
];

export const CALL_SCRIPT = [
  'Listen first: make sure the channel is free.',
  'Call: "[Their name/call sign], this is [your name/call sign], over."',
  'Message: short and clear. Who, where, what happened, what you need. Spell names and grid references.',
  'Read back numbers and grid references to confirm them.',
  'End: "[Your call sign], out."',
  'Licensed services: give your call sign at least every 15 minutes and at the end.',
];

export type Checkin = { every: 'hour' | 'day'; minute: number; hour?: number; duration_min?: number; channel?: string; notes?: string };

/** Next start time (and whether a window is open now) for a check-in schedule. */
export function nextCheckin(list: Checkin[], now = new Date()) {
  let best: { at: Date; c: Checkin; open: boolean } | null = null;
  for (const c of list || []) {
    const dur = Math.max(1, c.duration_min || 5);
    const cands: Date[] = [];
    if (c.every === 'day') {
      for (const d of [-1, 0, 1]) { const t = new Date(now); t.setDate(t.getDate() + d); t.setHours(c.hour ?? 12, c.minute || 0, 0, 0); cands.push(t); }
    } else {
      for (const h of [-1, 0, 1]) { const t = new Date(now); t.setHours(t.getHours() + h, c.minute || 0, 0, 0); cands.push(t); }
    }
    for (const t of cands) {
      const end = t.getTime() + dur * 60000;
      if (end <= now.getTime()) continue;
      const open = t.getTime() <= now.getTime();
      if (!best || (open && !best.open) || (open === best.open && t < best.at)) best = { at: t, c, open };
      break;
    }
  }
  return best;
}

export const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
