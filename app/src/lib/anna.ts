// Thin wrapper around the Anna App runtime (served by the host at an absolute path).
// Outside Anna (plain browser preview) `anna` stays null and the UI explains why.

export type Anna = {
  llm: { complete(args: { messages: { role: 'user' | 'assistant' | 'system'; content: string }[]; systemPrompt?: string; maxTokens?: number; temperature?: number }): Promise<{ content: { type: 'text'; text: string } | { type: 'text'; text: string }[]; model?: string }> };
  storage: {
    get(args: { key: string }): Promise<{ value: any; exists: boolean }>;
    set(args: { key: string; value: any }): Promise<unknown>;
    delete(args: { key: string }): Promise<unknown>;
    list(args?: { prefix?: string; limit?: number; cursor?: string }): Promise<{ items: { key: string; updated_at?: string }[]; cursor?: string | null }>;
  };
  files: {
    upload_init(args: { path: string; content_type: string; size: number }): Promise<{ upload_id: string; put_url: string; headers: Record<string, string> }>;
    upload_finalize(args: { path: string; size?: number }): Promise<unknown>;
    download(args: { path: string; filename?: string }): Promise<unknown>;
  };
  window: { set_title(args: { title: string }): Promise<unknown> };
};

const SDK_URL = '/static/anna-apps/_sdk/latest/index.js';
let runtime: Anna | null = null;
let connecting: Promise<Anna | null> | null = null;

export function connectAnna(): Promise<Anna | null> {
  if (runtime) return Promise.resolve(runtime);
  connecting ??= (async () => {
    try {
      const mod = await import(/* @vite-ignore */ SDK_URL);
      runtime = (await Promise.race([mod.AnnaAppRuntime.connect(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))])) as Anna;
      return runtime;
    } catch {
      return null;
    }
  })();
  return connecting;
}

export function annaOrThrow(): Anna {
  if (!runtime) throw new Error('Shortlist runs inside Anna. Open it from your Anna dashboard to use the AI features.');
  return runtime;
}

/** Plain-language message for host errors (quota, model, network). */
export function friendlyError(e: any): string {
  const code = e?.code ?? e?.data?.code;
  const msg = String(e?.message ?? e ?? '');
  if (code === -32029 || /QUOTA/i.test(msg)) return 'Your Anna credits ran out for this run. Top up credits in Anna, then try again.';
  if (/PROVIDER|no eligible model/i.test(msg)) return 'No AI model is available on your Anna account right now. Check your model settings in Anna.';
  if (/timeout/i.test(msg)) return 'The AI took too long to answer. Try again; long CVs take a little longer.';
  return msg || 'Something went wrong.';
}
