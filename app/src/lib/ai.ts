import { annaOrThrow } from './anna';
import type { Job } from './api';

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
export type Interview = { question: string; why: string; answer: string };
export type Letter = { coverLetter: string; interview: Interview[] };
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
    const r = await anna.llm.complete({ systemPrompt: system, messages: [{ role: 'user', content: user }], maxTokens, temperature: attempt ? 0.2 : 0.4 });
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

export function tailor(job: Job, cv: string, analysis: Analysis | null = null) {
  return ask<Tailoring>(
    `You are an expert CV writer. You re-target a candidate's whole CV at one specific job, section by section, without ever fabricating.\n${HONESTY}`,
    `${jobBlock(job)}\n\nCANDIDATE CV\n${cv.slice(0, 14000)}${brief(analysis)}\n\nRe-target the ENTIRE CV at this job:
- headline: the posting's job title (or the closest truthful variant) plus the candidate's most relevant specialism.
- summary: 2-3 sentences written for THIS role at THIS company, naming the 2-3 requirements the candidate best meets.
- highlights: 3-5 "key qualifications for this role" bullets, each mapping concrete CV evidence to a top requirement.
- experience: keep every role and its facts, but reorder each role's bullets so the most relevant to this job come first, rewrite them in the posting's vocabulary where the CV supports it, lead with outcomes and numbers already in the CV, and drop or compress bullets irrelevant to this job (keep at least 2 per role).
- skills: only skills evidenced in the CV, ordered by how much this posting asks for them.
- education and extras: keep, trimmed to what helps for this role.
Return JSON:
{"cv": {"name", "headline", "contact": [strings from the CV], "summary", "highlights": [..],
        "experience": [{"role", "org", "dates", "location", "bullets": [..]}],
        "skills": [..], "education": [{"degree", "school", "dates"}], "extras": [{"title", "items"}] },
 "changes": [ the 6-10 most important rewrites, each {"original": the exact original sentence from the CV, "rewritten": your version, "requirement": the posting requirement it now targets, "why": short reason} ]}`,
    6000,
  ).then((t) => ({
    cv: { ...t.cv, targetRole: job.title, targetCompany: job.company },
    changes: (t.changes ?? []).map((c) => ({ ...c, verified: grounded(c.original, cv) })),
  }));
}

export function letterAndInterview(job: Job, cv: string) {
  return ask<Letter>(
    `You write concise, specific cover letters in the candidate's own plain voice, and coach interview answers.\n${HONESTY}`,
    `${jobBlock(job)}\n\nCANDIDATE CV\n${cv.slice(0, 14000)}\n\nReturn JSON:
{"coverLetter": a 200-260 word letter, no clichés ("I am writing to express"), opens with why this company/role, two specific proofs from the CV, a confident close; use \\n\\n between paragraphs,
 "interview": [5 likely interview questions for this role, each {"question", "why": what the interviewer is testing, "answer": a 60-110 word STAR-style answer built only from the CV}]}`,
    3000,
  );
}

/** A rewrite counts as grounded when its "original" really appears in the CV (fuzzy token overlap). */
export function grounded(original: string, cv: string): boolean {
  const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9%$+#. ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2);
  const o = words(original);
  if (o.length < 3) return false;
  const bag = new Set(words(cv));
  return o.filter((w) => bag.has(w)).length / o.length >= 0.7;
}

export async function buildKit(job: Job, cv: string, onStep: (step: string, done: boolean) => void): Promise<Kit> {
  const track = <T,>(name: string, p: Promise<T>) => {
    onStep(name, false);
    return p.then((v) => (onStep(name, true), v));
  };
  const letterP = track('letter', letterAndInterview(job, cv));
  const analysis = await track('analysis', analyse(job, cv));
  const [tailoring, letter] = await Promise.all([track('tailoring', tailor(job, cv, analysis)), letterP]);
  analysis.score = Math.max(0, Math.min(100, Math.round(Number(analysis.score) || 0)));
  return { analysis, tailoring, letter };
}
