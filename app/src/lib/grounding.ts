// Line-level fact check for first-person interview answers.
//
// Every answer line must cite verbatim CV text, and every content word in the line must be
// backed by the CV sentence(s) it cites. A line may not use, outside a negation of its own,
// a word the CV only ever uses in a negated clause ("I did not close the incident"), so
// "logged" can never quietly become "resolved", "closed" or "cleaned".

export type CheckedLine = { text: string; cv: string[] };
export type LineVerdict = { ok: boolean; reason?: string; unsupported?: string[] };

// Grammar and framing words a line may add around the CV's own facts. Deliberately excludes
// quantifiers (all, every, each), intensifiers, audiences, frequencies and outcome verbs.
const GLUE = new Set(
  `a an the i me my mine myself we us our it its they them their this that these those there here
  am is are was were be been being have has had having do does did doing done hold held
  at in on for to from with by of as into onto about after before during while when then than
  and or but so because which who whom whose where what how why if
  also just only both either neither not no never nor without
  role job position work worked working time example instance previous previously most recent recently
  currently current yet still part responsible responsibility
  one two three four five six seven eight nine ten`
    .split(/\s+/)
    .filter(Boolean),
);

const NEG_CUE = new Set(['not', 'no', 'never', 'without', 'nor', 'neither', 'none', 'cannot']);
const CLAUSE_BREAK = new Set(['but', 'however', 'although', 'though', 'yet']);

const IRREGULAR: Record<string, string> = {
  wrote: 'write', written: 'write', built: 'build', ran: 'run', made: 'make', found: 'find', kept: 'keep',
  left: 'leave', sent: 'send', took: 'take', taken: 'take', gave: 'give', given: 'give', began: 'begin',
  begun: 'begin', taught: 'teach', brought: 'bring', spent: 'spend', met: 'meet', chose: 'choose', chosen: 'choose',
  thought: 'think', bought: 'buy', sold: 'sell', told: 'tell', saw: 'see', seen: 'see', drew: 'draw', drawn: 'draw',
};

/** Accents folded (résumé → resume), lowercase, straight quotes, "didn't" → "did not", thousands separators dropped. */
function normalise(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‘’`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, '-')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\bcan't\b/g, 'cannot')
    .replace(/\bwon't\b/g, 'will not')
    .replace(/n't\b/g, ' not');
}

/** Word tokens (letters/digits, inner hyphens split), in order. */
export function words(s: string): string[] {
  return normalise(s).match(/[a-z0-9]+(?:[.%][0-9]+)?%?/g) ?? [];
}

/** Light stemmer that returns every plausible base so "logged"/"logs"/"log" and "documentation"/"documented" meet. */
export function stems(w: string): string[] {
  if (/^\d/.test(w)) return [w];
  if (IRREGULAR[w]) w = IRREGULAR[w];
  const base = (s: string) => s.replace(/([b-df-hj-np-tv-z])\1$/, '$1').replace(/e$/, '');
  const out = new Set([base(w)]);
  const rules: [RegExp, string][] = [
    [/iations?$/, ''],
    [/ations?$/, ''],
    [/ations?$/, 'at'],
    [/ments?$/, ''],
    [/ies$/, 'y'],
    [/ied$/, 'y'],
    [/ings?$/, ''],
    [/edly$/, ''],
    [/ed$/, ''],
    [/es$/, ''],
    [/s$/, ''],
    [/ly$/, ''],
  ];
  for (const [re, rep] of rules) {
    if (!re.test(w)) continue;
    const r = w.replace(re, rep);
    if (r.length >= 3) out.add(base(r));
  }
  return [...out];
}

const isContent = (w: string) => !GLUE.has(w) && (w.length > 2 || /^\d/.test(w));

/** CV split into sentences/bullets, each with its normalised token list. */
function sentences(cv: string): string[][] {
  return cv
    .split(/\n+|(?<=[.;!?])\s+(?=[A-Z0-9•\-–(])/)
    .map((s) => words(s))
    .filter((t) => t.length > 0);
}

/**
 * Splits a token list into positive and negated parts. A negation cue ("not", "no", "never"...)
 * negates the rest of its clause until a contrast word ("but", "however") restarts a positive one.
 * Words starting "un" (unresolved, unrecovered) negate their root.
 */
function polarity(tokens: string[]): { pos: string[]; neg: string[] } {
  const pos: string[] = [];
  const neg: string[] = [];
  let negated = false;
  for (const t of tokens) {
    if (CLAUSE_BREAK.has(t)) negated = false;
    else if (NEG_CUE.has(t)) negated = true;
    else if (/^un[a-z]{4,}$/.test(t) && !/^(under|until|union|unit|uni[a-z]*)/.test(t)) {
      neg.push(t.slice(2));
      (negated ? neg : pos).push(t);
    } else (negated ? neg : pos).push(t);
  }
  return { pos, neg };
}

export type CvIndex = { sentences: string[][]; joined: string; negatedOnly: Set<string>; positive: Set<string> };

export function indexCv(cv: string): CvIndex {
  const sents = sentences(cv);
  const posStems = new Set<string>();
  const negStems = new Set<string>();
  for (const s of sents) {
    // Polarity runs per sentence; a full stop ends any negation.
    const { pos, neg } = polarity(s);
    pos.filter(isContent).forEach((w) => stems(w).forEach((x) => posStems.add(x)));
    neg.filter(isContent).forEach((w) => stems(w).forEach((x) => negStems.add(x)));
  }
  const negatedOnly = new Set([...negStems].filter((x) => !posStems.has(x)));
  return { sentences: sents, joined: ` ${sents.map((s) => s.join(' ')).join(' | ')} `, negatedOnly, positive: posStems };
}

/** The CV sentences a quote comes from: verbatim (normalised) match, or ≥85% of its content words in one sentence. */
export function locateQuote(quote: string, cv: CvIndex): string[][] {
  const q = words(quote);
  if (q.filter(isContent).length < 2) return [];
  const hits = cv.sentences.filter((s) => ` ${s.join(' ')} `.includes(` ${q.join(' ')} `));
  if (hits.length) return hits;
  if (cv.joined.includes(` ${q.join(' ')} `)) {
    // Quote spans a sentence boundary: return every sentence it touches.
    return cv.sentences.filter((s) => s.some((w) => q.includes(w)) && q.some((w) => s.includes(w)) && s.filter((w) => q.includes(w)).length >= 2);
  }
  const qc = q.filter(isContent);
  let best: string[] | null = null;
  let bestScore = 0;
  for (const s of cv.sentences) {
    const set = new Set(s);
    const score = qc.filter((w) => set.has(w)).length / qc.length;
    if (score > bestScore) [best, bestScore] = [s, score];
  }
  return best && bestScore >= 0.85 ? [best] : [];
}

/** Every stem of every word in a text, for use as a support set. */
export function stemSet(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of words(text)) stems(w).forEach((x) => out.add(x));
  return out;
}

function supported(lw: string[], support: Set<string>, cv: CvIndex | null, source: string, localNeg = new Set<string>()): LineVerdict {
  const unsupported = [...new Set(lw.filter(isContent).filter((w) => !stems(w).some((x) => support.has(x))))];
  if (unsupported.length) return { ok: false, reason: `uses words ${source} does not support: ${unsupported.join(', ')}`, unsupported };
  if (!cv) return { ok: true };
  // Words the CV only uses in negated clauses may appear only inside a negation of the line's own.
  const { pos } = polarity(lw);
  const flipped = [...new Set(pos.filter(isContent).filter((w) => stems(w).some((x) => cv.negatedOnly.has(x) || localNeg.has(x))))];
  if (flipped.length) return { ok: false, reason: `the CV says this did not happen: ${flipped.join(', ')}`, unsupported: flipped };
  return { ok: true };
}

/** Checks one first-person line about the candidate against the CV text it cites. */
export function checkLine(line: CheckedLine, cv: CvIndex): LineVerdict {
  const lw = words((line.text ?? '').trim());
  if (!lw.length) return { ok: false, reason: 'empty line' };
  if (lw.length > 45) return { ok: false, reason: 'line too long to verify; split it into one fact per sentence' };
  const quotes = (Array.isArray(line.cv) ? line.cv : [line.cv]).filter((q): q is string => typeof q === 'string');
  const support = new Set<string>();
  // Words the cited sentences negate ("I did not … resolve any discrepancies") stay negated even if
  // the quote was cut to leave the negation out, and even if the CV uses the word positively elsewhere.
  const negHere = new Set<string>();
  const posHere = new Set<string>();
  for (const q of quotes)
    for (const s of locateQuote(q, cv)) {
      for (const w of s) stems(w).forEach((x) => support.add(x));
      const { pos, neg } = polarity(s);
      neg.filter(isContent).forEach((w) => stems(w).forEach((x) => negHere.add(x)));
      pos.filter(isContent).forEach((w) => stems(w).forEach((x) => posHere.add(x)));
    }
  if (!support.size) return { ok: false, reason: 'its cited text was not found in the CV' };
  const localNeg = new Set([...negHere].filter((x) => !posHere.has(x)));
  return supported(lw, support, cv, 'its cited CV text', localNeg);
}

// Words a cover letter may use around the posting's own words when it is not stating a CV fact.
const LETTER_WORDS = stemSet(
  `apply applying application interested interest excited drawn posting advert listing opening role position team company
  want would like welcome chance opportunity discuss conversation talk thank thanks consideration look looking forward hear
  join contribute bring ask asks asked need needs require requires required requirement requirements list lists listed mention mentions
  describe describes focus reason attached cv resume your you yours hiring manager read match matches closely directly fit
  preferred nice criteria other including include includes such specific specifically please someone person candidate can will`,
);
const FIRST_PERSON = new Set(['i', 'me', 'my', 'mine', 'myself']);
// The only first-person framing a letter may use without citing the CV; nothing may follow it in the first person.
const OPENERS = /^(i am|i m) applying for |^i would (welcome|like|be glad of|value) |^i look forward to |^thank you /;

/**
 * Checks a cover-letter sentence that cites no CV text: it may talk about the role and company
 * only in the posting's own words, and may not claim anything about the candidate.
 */
export function checkFraming(text: string, posting: Set<string>): LineVerdict {
  let lw = words(text.trim());
  if (!lw.length) return { ok: false, reason: 'empty line' };
  const joined = lw.join(' ');
  const opener = joined.match(OPENERS);
  if (opener) lw = words(joined.slice(opener[0].length));
  if (lw.some((w) => FIRST_PERSON.has(w))) return { ok: false, reason: 'says something about the candidate without citing the CV' };
  const support = new Set([...posting, ...LETTER_WORDS]);
  // No CV-negation check here: with no first person left, the sentence describes the role, not the candidate.
  return supported(lw, support, null, 'the job posting');
}

/**
 * True when a short field (name, job title, dates, skill, school) uses only words the CV states
 * positively, plus any `extra` words (for a headline, the posting's job title). "AWS" fails for a
 * CV that says "No AWS certification".
 */
export function fromCv(text: string, cv: CvIndex, extra?: Set<string>): boolean {
  const lw = words(text).filter(isContent);
  if (!lw.length) return false;
  return lw.every((w) => stems(w).some((x) => cv.positive.has(x) || extra?.has(x)));
}

/** True when the text negates something ("did not close", "no AWS certification"). */
export const negates = (text: string) => words(text).some((w) => NEG_CUE.has(w));

/** Content-word stems, for comparing what two lines actually say. */
export function contentStems(text: string): Set<string> {
  return new Set(words(text).filter(isContent).map((w) => stems(w)[0]));
}
