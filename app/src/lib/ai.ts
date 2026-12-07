import { annaOrThrow } from './anna';
import type { Job } from './api';
import { checkFraming, checkLine, contentStems, fromCv, indexCv, locateQuote, negates, stemSet, words, type CheckedLine, type LineVerdict } from './grounding';

const contentKey = (s: string) => [...contentStems(s)].sort().join(' ');

export type Requirement = { requirement: string; weight: 'must' | 'nice'; status: 'met' | 'partial' | 'missing'; evidence: string; advice: string };
export type Analysis = { score: number; verdict: string; requirements: Requirement[]; keywords: { present: string[]; missing: string[] }; strengths: string[] };
export type Change = { original: string; rewritten: string; why: string; requirement?: string; verified?: boolean };
export type TailoredCv = {
  name: string;
  headline?: string;
  contact?: string[];
  summary?: string;
  highlights?: string[];
  targetRole?: string;
  targetCompany?: string;
  experience: { role: string; org: string; dates?: string; location?: string; bullets: string[] }[];
  skills: string[];
  education: { degree: string; school: string; dates?: string }[];
  extras?: { title: string; items: string[] }[];
};
export type Tailoring = { cv: TailoredCv; changes: Change[] };
/**
 * One interview answer. `lines` are first-person sentences, each verified against the CV text it
 * cites; `answer` is those lines joined. `fill` holds what the CV does not say (usually the result),
 * phrased as questions for the applicant; `tip` is coaching shown apart from the answer.
 * Kits made before 1.0.3 have only `answer` (unverified) and are offered a rebuild.
 */
export type Interview = { question: string; why: string; answer: string; lines?: CheckedLine[]; fill?: string[]; tip?: string; dropped?: number };
export type Letter = { coverLetter: string; interview: Interview[]; letterFill?: string[] };
export type Kit = { analysis: Analysis; tailoring: Tailoring; letter: Letter };

const HONESTY = `Hard rules:
- Never invent employers, job titles, dates, degrees, certifications, tools, metrics or achievements that are not in the CV.
- You may rephrase, reorder, merge or emphasise what the CV already says, and surface relevant skills the CV demonstrates.
- Never inflate scope, seniority or level: do not turn "responsible for" into "owned the full funnel", "helped" into "led", or a B2 language into "bilingual/fluent". Keep the CV's own level of claim.
- If the CV lacks something the job wants, say so plainly instead of hiding it.
- Reply with a single JSON object and nothing else. No markdown fences.`;

function jobBlock(job: Job) {
  return `JOB POSTING\nTitle: ${job.title}\nCompany: ${job.company}\nLocation: ${job.location || 'n/a'}\n\n${job.description.slice(0, 12000)}`;
}

/** Extracts the first complete JSON object from a model reply (tolerates fences and prose). */
export function parseJson<T>(text: string): T {
  const t = text.replace(/```(?:json)?/gi, '');
  const start = t.indexOf('{');
  if (start < 0) throw new Error('The AI reply had no JSON.');
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(t.slice(start, i + 1)) as T;
  }
  throw new Error('The AI reply was cut off. Try again.');
}

async function ask<T>(system: string, user: string, maxTokens: number): Promise<T> {
  const anna = annaOrThrow();
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    // A retry gets more room: the usual parse failure is a reply cut off at the token limit.
    const r = await anna.llm.complete({ systemPrompt: system, messages: [{ role: 'user', content: user }], maxTokens: attempt ? Math.round(maxTokens * 1.6) : maxTokens, temperature: attempt ? 0.2 : 0.4 });
    const text = Array.isArray(r.content) ? r.content.map((c) => c.text).join('') : r.content?.text ?? '';
    try {
      return parseJson<T>(text);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export function analyse(job: Job, cv: string) {
  return ask<Analysis>(
    `You are a senior technical recruiter who screens CVs against job postings with precision.\n${HONESTY}`,
    `${jobBlock(job)}\n\nCANDIDATE CV\n${cv.slice(0, 14000)}\n\nReturn JSON:
{"score": integer 0-100 (honest fit for this role),
 "verdict": one sentence a recruiter would say,
 "requirements": [ up to 10 most important requirements from the posting, each {"requirement": short phrase, "weight": "must"|"nice", "status": "met"|"partial"|"missing", "evidence": exact short quote from the CV that supports it or "", "advice": one concrete sentence on how to address it} ],
 "keywords": {"present": [up to 12 posting keywords found in the CV], "missing": [up to 10 important posting keywords absent from the CV]},
 "strengths": [3 short phrases: the candidate's strongest selling points for THIS role]}`,
    2500,
  );
}

function brief(a: Analysis | null): string {
  if (!a) return '';
  const reqs = a.requirements.map((r) => `- [${r.weight}] ${r.requirement}: ${r.status}${r.evidence ? ` (evidence: "${r.evidence}")` : ''}`).join('\n');
  return `\n\nSCREENING NOTES (use these to decide what to emphasise)\nRequirements:\n${reqs}\nKeywords already in the CV: ${a.keywords.present.join(', ')}\nKeywords missing (use ONLY if the CV genuinely supports them): ${a.keywords.missing.join(', ')}\nStrongest selling points: ${a.strengths.join('; ')}`;
}

/**
 * Re-targets the CV at the job by choosing, ordering and rephrasing what the CV already says.
 * Every summary sentence, highlight and bullet cites CV text and passes the same check as interview
 * answers; failing lines get one rewrite round, then bullets fall back to the CV's own words and
 * other lines are removed. Names, titles, dates, skills and schools must be words the CV states.
 * The before/after list is built from the checked bullets, so it can never disagree with the CV shown.
 */
export async function tailor(job: Job, cv: string, analysis: Analysis | null = null): Promise<Tailoring> {
  type Line = CheckedLine & { targets?: string };
  const t = await ask<any>(
    `You are an expert CV writer. You re-target a candidate's CV at one specific job by choosing, ordering and rephrasing what the CV already says, never by adding to it.\n${HONESTY}`,
    `${jobBlock(job)}\n\nCANDIDATE CV (the only source of facts about the candidate)\n${cv.slice(0, 14000)}${brief(analysis)}\n\nRe-target the CV at this job:
- headline: the candidate's own job title exactly as the CV states it, or "" when the CV states none; never the posting's title, a seniority or a specialism the CV does not state.
- summary: 1-3 lines naming what the CV shows that this role asks for, CV style with no "I".
- highlights: 2-5 "key qualifications for this role" lines, each one CV fact that meets a posting requirement.
- experience: keep every role with its title, employer, dates and location exactly as the CV states them ("" when the CV does not state one). Order each role's bullets so the most relevant to this job come first; drop bullets irrelevant to this job (keep at least 2 per role when the CV has them).
- skills: only skills the CV states, ordered by how much this posting asks for them. Never a skill the CV says the candidate lacks.
- education and extras: only what the CV states.
- A CV lists what the candidate did, so never write a line about what they did not do or do not have.
Summary, highlight and bullet lines are written CV-style (no "I"), each as {"text", "cv": [quotes], "targets": the posting requirement it serves or ""}.
${FACT_RULES.replace('One sentence per line, first person ("I ..."), past tense for past work.', 'One sentence or bullet per line, CV style with no "I", past tense for past work.')}
- Do not swap in the posting's vocabulary for the CV's: "entered records in the intake log" never becomes "maintained the inventory log".

Return JSON:
{"cv": {"name", "headline", "contact": [strings copied from the CV],
        "summary": [ {"text", "cv": [..], "targets"} ], "highlights": [ {"text", "cv": [..], "targets"} ],
        "experience": [ {"role", "org", "dates", "location", "bullets": [ {"text", "cv": [..], "targets"} ]} ],
        "skills": [..], "education": [ {"degree", "school", "dates"} ], "extras": [ {"title", "items": [..]} ] }}`,
    6000,
  );
  const c = t?.cv ?? {};
  const index = indexCv(cv);
  const lines = (v: unknown): Line[] => {
    const raw = Array.isArray(v) ? v : [];
    return asLines(raw).map((l, i) => ({ ...l, targets: str((raw[i] as any)?.targets) }));
  };
  const field = (v: unknown) => {
    const s = str(v);
    return s && fromCv(s, index) ? s : '';
  };
  // A title is a job title, never the document's own label ("Résumé", "CV").
  const title = (v: unknown) => {
    const s = field(v);
    return /\b(resume|cv|curriculum vitae)\b/.test(words(s).join(' ')) ? '' : s;
  };
  const summary = lines(typeof c.summary === 'string' ? [c.summary] : c.summary);
  const highlights = lines(c.highlights);
  const roles: { role: string; org: string; dates: string; location: string; bullets: Line[] }[] = (Array.isArray(c.experience) ? (c.experience as any[]) : []).map((e) => ({ role: title(e?.role), org: field(e?.org), dates: field(e?.dates), location: field(e?.location), bullets: lines(e?.bullets) }));
  // A CV lists what the candidate did; what they did not do belongs in interview prep, not here.
  const check: Check = (l) =>
    negates(l.text)
      ? { ok: false, reason: 'states what the candidate did not do; a CV line states only what they did' }
      : /\bI\b/.test(l.text)
        ? { ok: false, reason: 'CV lines are written without "I"' }
        : checkLine(l, index);
  await repairLines([...summary, ...highlights, ...roles.flatMap((r) => r.bullets)], check, cv, 'CV lines', '\n\nLines are CV style (no "I") and never state what the candidate did not do.');

  // A bullet that still fails falls back to the CV's own words; it is never shown as written. The quote
  // goes through the same check, so a fragment cut out of a negation ("…or resolve any discrepancies") never stands alone.
  const ownWords = (l: Line): Line | null => {
    const q = l.cv
      .map((x) => x.replace(/^[\s•\-–]+/, ''))
      .filter((x) => !negates(x) && checkLine({ text: x, cv: [x] }, index).ok)
      .sort((a, b) => b.length - a.length)[0];
    return q ? { text: q.replace(/^I\s+(\w)/, (_, c: string) => c.toUpperCase()), cv: [q], targets: l.targets } : null;
  };
  const keep = (ls: Line[]) => dedupe(ls.filter((l) => check(l).ok));
  const experience = roles
    .map((r) => ({ ...r, role: contentKey(r.role) === contentKey(r.org) ? '' : r.role, bullets: dedupe(r.bullets.map((l) => (check(l).ok ? l : ownWords(l))).filter((l): l is Line => !!l)) }))
    .filter((r) => r.role || r.org);
  const tailored: TailoredCv = {
    name: field(c.name) || str(cv.split('\n').find((l) => l.trim())).split(/[—–|,]/)[0].trim(),
    headline: title(c.headline),
    contact: strs(c.contact).filter((x) => cv.includes(x)),
    summary: keep(summary).map((l) => l.text).join(' '),
    highlights: keep(highlights).map((l) => l.text),
    // With no job title in the CV, the employer takes the title line rather than leaving it blank.
    experience: experience.map((r) => ({ role: r.role || r.org, org: r.role ? r.org : '', dates: r.dates, location: r.location, bullets: r.bullets.map((b) => b.text) })),
    skills: strs(c.skills).filter((x) => fromCv(x, index)),
    education: (Array.isArray(c.education) ? c.education : []).map((e: any) => ({ degree: field(e?.degree), school: field(e?.school), dates: field(e?.dates) })).filter((e: any) => e.degree || e.school),
    extras: (Array.isArray(c.extras) ? c.extras : []).map((x: any) => ({ title: str(x?.title), items: strs(x?.items).filter((i) => fromCv(i, index)) })).filter((x: any) => x.title && x.items.length),
    targetRole: job.title,
    targetCompany: job.company,
  };
  // A change worth showing says the CV's facts in different words, not just without "I" or in another order.
  const trivial = (l: Line) =>
    l.cv.some((q) => {
      const a = contentStems(l.text);
      const b = contentStems(q);
      return [...a].every((x) => b.has(x)) && a.size >= b.size * 0.8;
    });
  const changes: Change[] = [...experience.flatMap((r) => r.bullets), ...keep(highlights)]
    .filter((l, i, all) => !trivial(l) && all.findIndex((o) => contentKey(o.text) === contentKey(l.text)) === i)
    .sort((a, b) => Number(!!b.targets) - Number(!!a.targets))
    .slice(0, 10)
    .map((l) => ({ original: l.cv.join(' … '), rewritten: l.text, requirement: l.targets || undefined, why: l.targets ? 'Leads with what this posting asks for, in your CV’s own facts.' : 'Tightened wording, same facts.', verified: true }));
  return { cv: tailored, changes };
}

const FACT_RULES = `How every sentence about the candidate works:
- One sentence per line, first person ("I ..."), past tense for past work.
- "cv" lists 1-3 quotes copied word for word from the CV (3-25 words each) that state everything the line says. If the line names an employer or job title, quote the CV line that names it too.
- The line may use ONLY words and facts from its quotes, plus grammar words. You may change tense and pronouns ("Logged every mismatch" -> "I logged every mismatch") and join two quoted facts.
- Never add anything the quotes do not state: no outcomes, results, impact, fixes, resolutions, clean-ups, recoveries or improvements; no purpose or effect clauses ("so that", "ensuring", "which helped", "to make sure"); no audiences or teammates (team, stakeholders, engineers, manager) unless quoted; no tools, methods, protocols, processes, frequencies (daily, regularly, routinely), formality or adjectives (formal, thorough, meticulous, systematic, successfully, immediately, proactively); no feelings, motives, plans, studies or lessons learned.
- Keep the CV's own verbs: "logged", "flagged", "documented" or "escalated" never become "tracked", "managed", "resolved", "fixed", "closed", "maintained" or "cleaned". Keep the CV's own scope: never turn "every mismatch" into "all errors" or one incident into several.
- If the CV says something did not happen, stayed unresolved or is missing, never imply otherwise. You may state that limit plainly ("I did not close the incident.").`;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const strs = (v: unknown) => (Array.isArray(v) ? v : [v]).map(str).filter(Boolean);
/** Reads answer lines, tolerating the field names models drift to; a bare string becomes a line with no citation. */
const asLines = (v: unknown): CheckedLine[] =>
  (Array.isArray(v) ? v : [])
    .map((l: any) => (typeof l === 'string' ? { text: l.trim(), cv: [] } : { text: str(l?.text ?? l?.sentence ?? l?.line), cv: strs(l?.cv ?? l?.quotes ?? l?.quote ?? l?.source ?? l?.sources ?? l?.evidence) }))
    .filter((l) => l.text);
/** Drops a line whose content is already said by another line (a longer one, or an earlier identical one). */
const dedupe = <T extends CheckedLine>(lines: T[]): T[] => {
  const keys = lines.map((l) => contentStems(l.text));
  const covers = (o: Set<string>, l: Set<string>) => [...l].every((x) => o.has(x));
  return lines.filter((_, i) => !keys.some((o, j) => j !== i && covers(o, keys[i]) && (o.size > keys[i].size || j < i)));
};

// Coaching may not slip in process or outcome words the CV never uses ("follow the escalation protocol").
const RISKY = stemSet('protocol procedure policy formal daily weekly regularly routinely systematic meticulous thorough resolved fixed cleaned recovered tracked maintained ensured successfully improved reduced increased led managed owned established stakeholders engineering leadership audit');

type Check = (l: CheckedLine) => LineVerdict;

/**
 * Five interview questions with first-person STAR answers in which every sentence is checked
 * against the CV text it cites. Lines that fail get one rewrite round; lines that still fail are
 * removed, never shown. What the CV leaves out (usually the result) goes to `fill` for the applicant.
 */
export async function interviewPrep(job: Job, cv: string): Promise<Interview[]> {
  const index = indexCv(cv);
  const cvStems = stemSet(cv);
  type Item = { question: string; why: string; lines: CheckedLine[]; fill: string[]; tip: string };
  let items: Item[] = [];
  for (let attempt = 0; attempt < 2 && !items.some((r) => r.lines.length); attempt++) {
    const raw = await ask<{ interview: { question?: unknown; why?: unknown; lines?: unknown; fill?: unknown; tip?: unknown }[] }>(
      `You are an interview coach. You draft answers a candidate can say truthfully, built ONLY from facts their CV states. You never add an outcome, detail or claim the CV does not state; when the CV leaves out a result, you ask the candidate for it instead of writing it.\n${HONESTY}`,
      `${jobBlock(job)}\n\nCANDIDATE CV (the only source of facts about the candidate)\n${cv.slice(0, 14000)}\n\nWrite the 5 interview questions this candidate is most likely to face for this role. Base them only on what the posting asks for; if the posting requires something the CV lacks, include a question about it. For each, draft a short first-person STAR answer (2-6 lines) the candidate can say truthfully.

${FACT_RULES}
- If the CV states no result for the story, end the answer without one and ask for the real result in "fill" (for example "What happened to the mismatches after you logged them? Add it only if you know."). Do the same for any detail the question needs that the CV lacks. Ask neutrally: never assume something happened.
- If the CV has little for a question, write only the lines it supports (even one) and use "fill" for the rest. Never pad.

Return JSON:
{"interview": [ {"question": the question,
  "why": what the interviewer is testing (short phrase, naming only requirements the posting states),
  "lines": [ {"text": one first-person sentence, "cv": ["exact quote from the CV", ...]} ],
  "fill": [0-3 short questions asking the candidate for facts the CV lacks],
  "tip": one coaching sentence addressed to the candidate as "you", about delivering this answer; it must not suggest claiming anything the CV lacks; or ""} ]}
Write "fill" and "tip" for the candidate to read: never mention JSON, fields, quotes or these instructions.`,
      5000,
    );
    items = (Array.isArray(raw?.interview) ? raw.interview : [])
      .map((r) => ({ question: str(r.question), why: str(r.why).replace(/^(testing|tests|checking|assessing|evaluating)\s+(the\s+|whether\s+|if\s+)?/i, '').replace(/^(requirement|ability)\s+to\s+/i, '').replace(/\.$/, ''), lines: asLines(r.lines), fill: strs(r.fill).slice(0, 3), tip: str(r.tip) }))
      .filter((r) => r.question)
      .slice(0, 5);
  }
  if (!items.length) throw new Error('The AI reply had no interview questions. Try again.');
  const check: Check = (l) => checkLine(l, index);
  await repairLines(items.flatMap((r) => r.lines), check, cv, 'interview answer lines');
  return items.map((r) => {
    const kept = dedupe(r.lines.filter((l) => check(l).ok));
    // Coaching stays coaching: a first-person tip, or one using process or outcome words the CV never uses, is dropped.
    const risky = [...stemSet(r.tip)].some((x) => RISKY.has(x) && !cvStems.has(x));
    const tip = /\b(i|i'm|i've|i'd|my|me)\b/i.test(r.tip) || risky ? '' : r.tip;
    const fill = r.fill.length || kept.length ? r.fill : ['Your CV does not cover this yet. What would you truthfully say here?'];
    return { question: r.question, why: r.why, lines: kept, answer: kept.map((l) => l.text).join(' '), fill, tip, dropped: r.lines.length - kept.length };
  });
}

/**
 * Cover letter in which every sentence about the candidate cites the CV and passes the same check
 * as interview answers, and every other sentence talks about the role only in the posting's words.
 * Failing sentences get one rewrite round, then are removed. `fill` asks for what only the applicant can add.
 */
export async function coverLetter(job: Job, cv: string): Promise<{ text: string; fill: string[] }> {
  const index = indexCv(cv);
  const posting = stemSet(`${job.title} ${job.company} ${job.location} ${job.description}`);
  const raw = await ask<{ paragraphs?: unknown; fill?: unknown }>(
    `You write short, specific cover letters in the candidate's plain voice, built ONLY from facts their CV states.\n${HONESTY}`,
    `${jobBlock(job)}\n\nCANDIDATE CV (the only source of facts about the candidate)\n${cv.slice(0, 14000)}\n\nWrite a cover letter of at most 260 words (shorter is right when the CV is short) in 3-4 paragraphs: the role and what the posting asks for, the candidate's most relevant facts from the CV, a short close. No greeting, no sign-off, no clichés.

Every sentence is one item with "text" and "cv".
${FACT_RULES}
- A sentence about the role or company cites nothing ("cv": []) and uses only the posting's own words for what the role asks. Never describe or praise the company in words the posting does not use.
- A sentence without CV quotes may not say anything about the candidate. Its only allowed first-person wording is "I am applying for ...", "I would welcome ...", "I look forward to ..." or "Thank you ...".
- If the CV lacks a requirement, leave it out of the letter. Never mention plans, study or progress toward it.

Return JSON:
{"paragraphs": [ [ {"text": one sentence, "cv": ["exact quote from the CV", ...] or []} ] ],
 "fill": [1-2 short prompts for what only the candidate can add, such as their own reason for wanting this role; never mention JSON, fields or these instructions]}`,
    3000,
  );
  const paras = (Array.isArray(raw?.paragraphs) ? raw.paragraphs : []).map(asLines).filter((p) => p.length);
  if (!paras.length) throw new Error('The AI reply had no cover letter. Try again.');
  const check: Check = (l) => (l.cv.length ? checkLine(l, index) : checkFraming(l.text, posting));
  await repairLines(paras.flat(), check, cv, 'cover letter sentences', `\n\n${jobBlock(job)}\n\nA sentence with "cv": [] may talk only about the role, using the posting's own words, and may not say anything about the candidate.`);
  const kept = new Set(dedupe(paras.flat().filter((l) => check(l).ok)));
  const text = paras
    .map((p) => p.filter((l) => kept.has(l)).map((l) => l.text).join(' '))
    .filter(Boolean)
    .join('\n\n');
  return { text, fill: strs(raw.fill).slice(0, 2) };
}

/** Sends every failing line back once with the reason it failed; the model rewrites it or drops it. Lines are edited in place. */
async function repairLines(lines: CheckedLine[], check: Check, cv: string, what: string, extra = '') {
  const bad = lines.map((l, i) => ({ id: String(i), l, v: check(l) })).filter((b) => !b.v.ok);
  if (!bad.length) return;
  let fixes: { id?: unknown; text?: unknown; cv?: unknown }[] = [];
  try {
    const r = await ask<{ fixes: typeof fixes }>(
      `You correct ${what} so that each says only what the candidate's CV states.\n${HONESTY}`,
      `CANDIDATE CV\n${cv.slice(0, 14000)}${extra}\n\n${FACT_RULES}\n\nThese ${what} failed a fact check. Rewrite each so it says only what its CV quotes state, or return "" as text to drop it when the CV cannot support it.\n${JSON.stringify(bad.map((b) => ({ id: b.id, text: b.l.text, cv: b.l.cv, problem: b.v.reason })))}\n\nReturn JSON: {"fixes": [ {"id": same id, "text": corrected sentence or "", "cv": ["exact quote from the CV", ...]} ]}`,
      2500,
    );
    fixes = Array.isArray(r?.fixes) ? r.fixes : [];
  } catch {
    return; // Lines that still fail are removed by the caller.
  }
  for (const f of fixes) {
    const id = typeof f.id === 'number' ? f.id : /^\d+$/.test(str(f.id)) ? Number(str(f.id)) : -1;
    const target = lines[id];
    if (!target || !bad.some((b) => b.l === target)) continue;
    target.text = str(f.text);
    target.cv = strs(f.cv);
  }
}

export async function buildKit(job: Job, cv: string, onStep: (step: string, done: boolean) => void): Promise<Kit> {
  const track = <T,>(name: string, p: Promise<T>) => {
    onStep(name, false);
    return p.then((v) => (onStep(name, true), v));
  };
  // The kit is still worth saving without a letter; the letter tab offers to draft it again.
  const letterP = track('letter', coverLetter(job, cv).catch(() => ({ text: '', fill: [] as string[] })));
  const interviewP = track('interview', interviewPrep(job, cv));
  const analysis = await track('analysis', analyse(job, cv));
  const [tailoring, letter, interview] = await Promise.all([track('tailoring', tailor(job, cv, analysis)), letterP, interviewP]);
  analysis.score = Math.max(0, Math.min(100, Math.round(Number(analysis.score) || 0)));
  return { analysis, tailoring, letter: { coverLetter: letter.text, letterFill: letter.fill, interview } };
}
