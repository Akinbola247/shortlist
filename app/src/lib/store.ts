// Per-user persistence through Anna storage (APS). Falls back to localStorage in a plain browser preview.
import { connectAnna } from './anna';
import type { Job } from './api';
import type { Kit } from './ai';

export type Status = 'draft' | 'applied' | 'interview' | 'offer' | 'closed';
export type Application = { id: string; createdAt: string; job: Job; kit: Kit; status: Status; notes?: string };
export type Summary = Pick<Application, 'id' | 'createdAt' | 'status'> & { title: string; company: string; score: number };

const INDEX = 'shortlist:index';
const CV = 'shortlist:cv';
const appKey = (id: string) => `shortlist:app:${id}`;

async function get<T>(key: string): Promise<T | null> {
  const anna = await connectAnna();
  if (anna) {
    const r = await anna.storage.get({ key });
    // Some backends omit `exists`; trust the value itself.
    return r && r.exists !== false && r.value != null ? (r.value as T) : null;
  }
  const v = localStorage.getItem(key);
  return v ? (JSON.parse(v) as T) : null;
}

async function set(key: string, value: unknown) {
  const anna = await connectAnna();
  if (anna) await anna.storage.set({ key, value });
  else localStorage.setItem(key, JSON.stringify(value));
}

async function del(key: string) {
  const anna = await connectAnna();
  if (anna) await anna.storage.delete({ key }).catch(() => {});
  else localStorage.removeItem(key);
}

export const store = {
  getCv: () => get<{ text: string; fileName?: string; updatedAt: string }>(CV),
  setCv: (text: string, fileName?: string) => set(CV, { text, fileName, updatedAt: new Date().toISOString() }),
  list: async () => (await get<Summary[]>(INDEX)) ?? [],
  get: (id: string) => get<Application>(appKey(id)),
  async save(a: Application) {
    await set(appKey(a.id), a);
    const idx = (await store.list()).filter((s) => s.id !== a.id);
    idx.unshift({ id: a.id, createdAt: a.createdAt, status: a.status, title: a.job.title, company: a.job.company, score: a.kit.analysis.score });
    await set(INDEX, idx.slice(0, 200));
  },
  async setStatus(id: string, status: Status) {
    const a = await store.get(id);
    if (!a) return;
    a.status = status;
    await store.save(a);
  },
  async remove(id: string) {
    await del(appKey(id));
    await set(INDEX, (await store.list()).filter((s) => s.id !== id));
  },
};

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
