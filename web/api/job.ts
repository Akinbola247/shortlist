import type { VercelRequest, VercelResponse } from '@vercel/node';

/**
 * GET /api/job?url=<job posting URL>
 *
 * Returns a clean, structured job posting. Greenhouse, Lever and Ashby are read
 * from their public JSON APIs; any other page is read from its schema.org
 * JobPosting JSON-LD, falling back to the page's main text.
 */

export type Job = {
  title: string;
  company: string;
  location: string;
  description: string;
  source: 'greenhouse' | 'lever' | 'ashby' | 'json-ld' | 'page-text';
  url: string;
};

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
const MAX_TEXT = 16000;

function cors(res: VercelResponse) {
  // Anna App windows are sandboxed iframes (opaque "null" origin).
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|nav|footer|header|form)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*\/?>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n• ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n\s*/g, '\n\n')
    .trim();
}

function decodeEntities(s: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', bull: '•' };
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return named[e.toLowerCase()] ?? m;
  });
}

function assertPublicUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError(400, 'That does not look like a link. Paste the full job URL, starting with https://');
  }
  if (!/^https?:$/.test(u.protocol)) throw new HttpError(400, 'Only http(s) job links are supported.');
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^(127|10|0)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^169\.254\./.test(h) || h === '[::1]') {
    throw new HttpError(400, 'Private network addresses are not allowed.');
  }
  return u;
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function getJson(url: string): Promise<any> {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new HttpError(r.status === 404 ? 404 : 502, r.status === 404 ? 'That job posting was not found. It may have closed.' : `The job board answered ${r.status}.`);
  return r.json();
}

async function greenhouse(u: URL): Promise<Job | null> {
  if (!/greenhouse\.io$/.test(u.hostname)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  const jobId = u.searchParams.get('gh_jid') ?? parts[parts.indexOf('jobs') + 1];
  const board = parts[0] === 'embed' ? u.searchParams.get('for') : parts[0];
  if (!board || !jobId || !/^\d+$/.test(jobId)) return null;
  const j = await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs/${jobId}`);
  return {
    title: j.title ?? '',
    company: j.company_name ?? board,
    location: j.location?.name ?? '',
    description: htmlToText(decodeEntities(j.content ?? '')),
    source: 'greenhouse',
    url: u.toString(),
  };
}

async function lever(u: URL): Promise<Job | null> {
  if (u.hostname !== 'jobs.lever.co' && u.hostname !== 'jobs.eu.lever.co') return null;
  const [company, id] = u.pathname.split('/').filter(Boolean);
  if (!company || !id) return null;
  const api = u.hostname === 'jobs.eu.lever.co' ? 'api.eu.lever.co' : 'api.lever.co';
  const j = await getJson(`https://${api}/v0/postings/${encodeURIComponent(company)}/${encodeURIComponent(id)}`);
  const lists = (j.lists ?? []).map((l: any) => `${l.text}\n${htmlToText(l.content ?? '')}`).join('\n\n');
  return {
    title: j.text ?? '',
    company,
    location: j.categories?.location ?? '',
    description: [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join('\n\n'),
    source: 'lever',
    url: u.toString(),
  };
}

async function ashby(u: URL): Promise<Job | null> {
  if (u.hostname !== 'jobs.ashbyhq.com') return null;
  const [company, id] = u.pathname.split('/').filter(Boolean);
  if (!company || !id) return null;
  const board = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(company)}?includeCompensation=true`);
  const j = (board.jobs ?? []).find((x: any) => x.id === id);
  if (!j) throw new HttpError(404, 'That job posting was not found on the Ashby board. It may have closed.');
  return {
    title: j.title ?? '',
    company,
    location: j.location ?? '',
    description: j.descriptionPlain ?? htmlToText(j.descriptionHtml ?? ''),
    source: 'ashby',
    url: u.toString(),
  };
}

function findJobPosting(node: any): any {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const f = findJobPosting(n);
      if (f) return f;
    }
    return null;
  }
  const t = node['@type'];
  if (t === 'JobPosting' || (Array.isArray(t) && t.includes('JobPosting'))) return node;
  return findJobPosting(node['@graph']);
}

function locationOf(jp: any): string {
  const locs = Array.isArray(jp.jobLocation) ? jp.jobLocation : jp.jobLocation ? [jp.jobLocation] : [];
  const out = locs
    .map((l: any) => {
      const a = l?.address ?? {};
      return [a.addressLocality, a.addressRegion, a.addressCountry?.name ?? a.addressCountry].filter(Boolean).join(', ');
    })
    .filter(Boolean);
  if (jp.jobLocationType === 'TELECOMMUTE') out.push('Remote');
  return out.join(' · ');
}

async function genericPage(u: URL): Promise<Job> {
  const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new HttpError(502, `The job page answered ${r.status}. Some sites block automated readers; paste the job description text instead.`);
  const html = (await r.text()).slice(0, 2_000_000);
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const jp = findJobPosting(JSON.parse(m[1].trim()));
      if (jp) {
        return {
          title: decodeEntities(String(jp.title ?? '')),
          company: decodeEntities(String(jp.hiringOrganization?.name ?? u.hostname.replace(/^www\./, ''))),
          location: locationOf(jp),
          description: htmlToText(decodeEntities(String(jp.description ?? ''))),
          source: 'json-ld',
          url: u.toString(),
        };
      }
    } catch {
      /* malformed JSON-LD block: try the next one */
    }
  }
  const meta = (prop: string) => decodeEntities(html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)`, 'i'))?.[1]?.trim() ?? '');
  const rawTitle = meta('og:title') || decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? '');
  const { title, company } = splitTitle(rawTitle, meta('og:site_name'), u.hostname);
  const main = html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html.match(/<body[\s\S]*<\/body>/i)?.[0] ?? html;
  const text = htmlToText(main);
  if (text.length < 300) throw new HttpError(422, 'This page renders its content with JavaScript, so it could not be read. Paste the job description text instead.');
  return { title, company, location: '', description: text, source: 'page-text', url: u.toString() };
}

/** "Account Executive - Careers at Airbnb" → { title: "Account Executive", company: "Airbnb" }. */
export function splitTitle(raw: string, siteName: string, host: string): { title: string; company: string } {
  const parts = raw.split(/\s+[|–—-]\s+/).map((s) => s.trim()).filter(Boolean);
  const title = parts[0] ?? raw;
  const rest = parts.slice(1).join(' ');
  const fromRest = rest.match(/(?:careers|jobs)\s+(?:at|@)\s+(.+)/i)?.[1] ?? rest.replace(/\b(careers?|jobs?|hiring)\b/gi, '').trim();
  const fromHost = host.replace(/^(www|careers|jobs|apply)\./, '').split('.')[0];
  const cleanSite = siteName.replace(/^(careers|jobs)\s+(at|@)\s+/i, '').trim();
  const company = (cleanSite || fromRest || fromHost).replace(/\s*(careers?|jobs?)$/i, '').trim();
  return { title, company: company ? company[0].toUpperCase() + company.slice(1) : fromHost };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Use GET /api/job?url=…' });
  try {
    const u = assertPublicUrl(String(req.query.url ?? ''));
    const job = (await greenhouse(u)) ?? (await lever(u)) ?? (await ashby(u)) ?? (await genericPage(u));
    job.description = job.description.slice(0, MAX_TEXT);
    if (!job.description.trim()) throw new HttpError(422, 'The posting has no description text. Paste it instead.');
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=3600');
    return res.status(200).json(job);
  } catch (e: any) {
    const status = e instanceof HttpError ? e.status : e?.name === 'TimeoutError' ? 504 : 502;
    const msg = e instanceof HttpError ? e.message : e?.name === 'TimeoutError' ? 'The job page took too long to answer. Paste the job description text instead.' : 'Could not read that job link. Paste the job description text instead.';
    return res.status(status).json({ error: msg });
  }
}
