// Shortlist's public API on Vercel (declared in manifest ui.bundle.external_origins).
export const API = 'https://shortlist-anna.vercel.app';

export type Job = { title: string; company: string; location: string; description: string; source: string; url?: string };

export async function fetchJob(url: string): Promise<Job> {
  let r: Response;
  try {
    r = await fetch(`${API}/api/job?url=${encodeURIComponent(url.trim())}`);
  } catch {
    throw new Error('Could not reach the job reader. Check your connection, or paste the job text.');
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `Job reader error ${r.status}.`);
  return body as Job;
}

export function jobFromText(text: string): Job {
  const lines = text.trim().split('\n').map((l) => l.trim()).filter(Boolean);
  // A pasted posting often runs on from its title; keep the title to the first sentence.
  const first = lines[0] ?? 'Role';
  const title = first.length > 80 ? first.split(/(?<=[a-z0-9)]{3})\.\s/i)[0] : first;
  return { title: title.slice(0, 120), company: '', location: '', description: text.trim(), source: 'pasted' };
}

export async function exportDocx(cv: object): Promise<{ filename: string; contentType: string; bytes: Uint8Array }> {
  const r = await fetch(`${API}/api/export`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cv) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `Export error ${r.status}.`);
  const bin = atob(body.base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { filename: body.filename, contentType: body.contentType, bytes };
}
