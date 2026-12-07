import { useEffect, useRef, useState } from 'react';
import { buildKit } from '../lib/ai';
import { connectAnna, friendlyError } from '../lib/anna';
import { fetchJob, jobFromText, type Job } from '../lib/api';
import { readCv } from '../lib/ingest';
import { newId, store } from '../lib/store';
import { go } from '../App';
import { Card, Icon } from './ui';

type Step = { key: string; label: string; state: 'wait' | 'run' | 'done' };
const STEPS: Step[] = [
  { key: 'job', label: 'Reading the job posting', state: 'wait' },
  { key: 'analysis', label: 'Scoring your fit, requirement by requirement', state: 'wait' },
  { key: 'tailoring', label: 'Re-targeting your whole CV at this job (facts only)', state: 'wait' },
  { key: 'letter', label: 'Drafting the cover letter', state: 'wait' },
  { key: 'interview', label: 'Drafting interview answers, every sentence checked against your CV', state: 'wait' },
  { key: 'save', label: 'Saving to your tracker', state: 'wait' },
];

export function NewApplication() {
  const [mode, setMode] = useState<'link' | 'text'>('link');
  const [url, setUrl] = useState('');
  const [jobText, setJobText] = useState('');
  const [cv, setCv] = useState('');
  const [cvName, setCvName] = useState<string | undefined>();
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    store.getCv().then((c) => {
      if (c) {
        setCv(c.text);
        setCvName(c.fileName ?? 'Saved CV');
      }
    });
  }, []);

  const mark = (key: string, state: Step['state']) => setSteps((s) => s && s.map((x) => (x.key === key ? { ...x, state } : x)));

  async function onFile(f?: File) {
    if (!f) return;
    setError('');
    try {
      const text = await readCv(f);
      setCv(text);
      setCvName(f.name);
      await store.setCv(text, f.name);
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function run() {
    setError('');
    if (mode === 'link' && !/^https?:\/\//i.test(url.trim())) return setError('Paste the full job link (https://…), or switch to "Paste the description".');
    if (mode === 'text' && jobText.trim().length < 200) return setError('Paste the full job description (at least a few paragraphs).');
    if (cv.trim().length < 200) return setError('Add your CV first: upload a PDF or Word file, or paste the text.');
    const anna = await connectAnna();
    if (!anna) return setError('Open Shortlist inside Anna to run the AI. This browser preview cannot reach Anna’s models.');
    setSteps(STEPS.map((s) => ({ ...s })));
    try {
      mark('job', 'run');
      const job: Job = mode === 'link' ? await fetchJob(url) : jobFromText(jobText);
      mark('job', 'done');
      await store.setCv(cv, cvName);
      const kit = await buildKit(job, cv, (k, done) => mark(k, done ? 'done' : 'run'));
      mark('save', 'run');
      const id = newId();
      await store.save({ id, createdAt: new Date().toISOString(), job, kit, status: 'draft' });
      mark('save', 'done');
      go(`/kit/${id}`);
    } catch (e) {
      setSteps(null);
      setError(friendlyError(e));
    }
  }

  if (steps)
    return (
      <div className="working">
        <h1>Building your application kit</h1>
        <p className="lede">Your CV is screened first, then rewritten against what the screen found. This usually takes 20 to 40 seconds.</p>
        <ol className="steps">
          {steps.map((s) => (
            <li key={s.key} className={`step ${s.state}`}>
              <span className="dot">{s.state === 'done' ? Icon.check : null}</span>
              {s.label}
            </li>
          ))}
        </ol>
      </div>
    );

  return (
    <div className="new">
      <div className="hero">
        <h1>
          Get <mark>shortlisted</mark>, not filtered out.
        </h1>
        <p className="lede">Paste a job link and add your CV. Shortlist scores your fit against every requirement, rewrites your CV for the role without inventing anything, and drafts the cover letter and interview answers.</p>
      </div>

      <div className="grid2">
        <Card kicker="Step 1" title="The job">
          <div className="seg">
            <button className={mode === 'link' ? 'on' : ''} onClick={() => setMode('link')}>
              {Icon.link} Job link
            </button>
            <button className={mode === 'text' ? 'on' : ''} onClick={() => setMode('text')}>
              {Icon.doc} Paste the description
            </button>
          </div>
          {mode === 'link' ? (
            <>
              <input className="field" placeholder="https://jobs.lever.co/company/…" value={url} onChange={(e) => setUrl(e.target.value)} />
              <p className="hint">Greenhouse, Lever and Ashby links are read from their official feeds. Most other career pages work too.</p>
            </>
          ) : (
            <textarea className="field tall" placeholder="Paste the full job description here…" value={jobText} onChange={(e) => setJobText(e.target.value)} />
          )}
        </Card>

        <Card kicker="Step 2" title="Your CV" right={cvName ? <span className="saved">{Icon.check} {cvName}</span> : undefined}>
          <div
            className="drop"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              onFile(e.dataTransfer.files[0]);
            }}
          >
            {Icon.doc}
            <div>
              <b>Drop your CV</b> or click to choose
              <div className="hint">PDF, Word (.docx) or text. Read on your device, never uploaded.</div>
            </div>
            <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.md" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          </div>
          <textarea className="field" placeholder="…or paste your CV text" value={cv} onChange={(e) => setCv(e.target.value)} rows={6} />
        </Card>
      </div>

      {error && <div className="error">{Icon.warn} {error}</div>}
      <div className="cta-row">
        <button className="btn primary big" onClick={run}>
          Build my application kit {Icon.arrow}
        </button>
        <span className="hint">One run uses a few Anna credits. Your CV is remembered for next time.</span>
      </div>
    </div>
  );
}
