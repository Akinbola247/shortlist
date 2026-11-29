import { useEffect, useState } from 'react';
import { exportDocx } from '../lib/api';
import { copyText, saveFile } from '../lib/download';
import { friendlyError } from '../lib/anna';
import { store, type Application, type Status as AppStatus } from '../lib/store';
import { Card, Icon, ScoreDial, Status } from './ui';

const TABS = [
  { id: 'match', label: 'Match' },
  { id: 'cv', label: 'Tailored CV' },
  { id: 'letter', label: 'Cover letter' },
  { id: 'interview', label: 'Interview prep' },
];
const STATUSES: AppStatus[] = ['draft', 'applied', 'interview', 'offer', 'closed'];

export function KitView({ id, tab = 'match' }: { id: string; tab?: string }) {
  const [app, setApp] = useState<Application | null | undefined>(undefined);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    store.get(id).then(setApp);
  }, [id]);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 3200);
  };

  if (app === undefined) return <div className="empty">Loading…</div>;
  if (app === null) return <div className="empty">This application was not found. <a href="#/tracker">Back to the tracker</a></div>;

  const { job, kit } = app;
  const a = kit.analysis;
  const met = a.requirements.filter((r) => r.status === 'met').length;

  async function download() {
    setBusy(true);
    try {
      const f = await exportDocx({ ...kit.tailoring.cv, targetCompany: job.company, targetRole: job.title });
      await saveFile(f.filename, f.contentType, f.bytes);
      flash(`Saved ${f.filename}`);
    } catch (e) {
      flash(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(s: AppStatus) {
    await store.setStatus(id, s);
    setApp({ ...app!, status: s });
  }

  return (
    <div className="kit">
      <div className="kit-head">
        <div>
          <div className="kicker">{job.company || 'Application'} {job.location && `· ${job.location}`}</div>
          <h1>{job.title}</h1>
          <p className="verdict">“{a.verdict}”</p>
        </div>
        <div className="kit-side">
          <ScoreDial score={a.score} />
          <label className="status-pick">
            Status
            <select value={app.status} onChange={(e) => setStatus(e.target.value as AppStatus)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s[0].toUpperCase() + s.slice(1)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <nav className="tabs">
        {TABS.map((t) => (
          <a key={t.id} href={`#/kit/${id}/${t.id}`} className={tab === t.id ? 'on' : ''}>
            {t.label}
          </a>
        ))}
      </nav>

      {tab === 'match' && (
        <div className="grid-match">
          <Card kicker={`${met} of ${a.requirements.length} covered`} title="Requirements">
            <ul className="reqs">
              {a.requirements.map((r, i) => (
                <li key={i} className={`req req-${r.status}`}>
                  <div className="req-top">
                    <Status s={r.status} />
                    <b>{r.requirement}</b>
                    {r.weight === 'must' && <span className="must">must-have</span>}
                  </div>
                  {r.evidence && <q className="evidence">{r.evidence}</q>}
                  {r.status !== 'met' && <p className="advice">{r.advice}</p>}
                </li>
              ))}
            </ul>
          </Card>
          <div className="stack">
            <Card kicker="Your edge" title="Lead with these">
              <ol className="strengths">
                {a.strengths.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </Card>
            <Card kicker="Keywords" title="What screeners look for">
              <div className="chips">
                {a.keywords.present.map((k) => (
                  <span key={k} className="chip hit">
                    {k}
                  </span>
                ))}
                {a.keywords.missing.map((k) => (
                  <span key={k} className="chip miss">
                    {k}
                  </span>
                ))}
              </div>
              <p className="hint">
                <span className="chip hit sm">found</span> in your CV · <span className="chip miss sm">missing</span>: add only if you genuinely have it.
              </p>
            </Card>
          </div>
        </div>
      )}

      {tab === 'cv' && (
        <>
          <Card
            kicker={`${kit.tailoring.changes.length} rewrites, every one traced to your original`}
            title="Before and after"
            right={
              <div className="btn-row">
                <button className="btn" onClick={async () => flash((await copyText(cvAsText(kit.tailoring.cv))) ? 'Tailored CV copied as text' : 'Copy failed: select the preview text instead')}>
                  {Icon.copy} Copy text
                </button>
                <button className="btn primary" onClick={download} disabled={busy}>
                  {Icon.down} {busy ? 'Preparing…' : 'Download .docx'}
                </button>
              </div>
            }
          >
            <div className="diffs">
              {kit.tailoring.changes.map((c, i) => (
                <div key={i} className="diff">
                  <div className="was">
                    <span className="tag">Before</span>
                    {c.original}
                  </div>
                  <div className="now">
                    <span className="tag">After</span>
                    <mark>{c.rewritten}</mark>
                    <div className="why">
                      {c.requirement && <span className="targets">Targets: {c.requirement}</span>}
                      {c.why}
                      {c.verified === false && <span className="unverified"> · Check this one: the original line wasn’t found word-for-word in your CV.</span>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <Card kicker="Preview" title="Your tailored CV">
            <CvPreview cv={kit.tailoring.cv} />
          </Card>
        </>
      )}

      {tab === 'letter' && (
        <Card
          kicker="In your voice, from your CV"
          title="Cover letter"
          right={
            <button className="btn" onClick={async () => flash((await copyText(kit.letter.coverLetter)) ? 'Cover letter copied' : 'Copy failed: select the text instead')}>
              {Icon.copy} Copy
            </button>
          }
        >
          <div className="letter">
            {kit.letter.coverLetter.split(/\n\n+/).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </Card>
      )}

      {tab === 'interview' && (
        <div className="qs">
          {kit.letter.interview.map((q, i) => (
            <Card key={i} kicker={`Question ${i + 1} · they’re testing: ${q.why}`}>
              <h3 className="q">{q.question}</h3>
              <p className="ans">{q.answer}</p>
            </Card>
          ))}
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function cvAsText(cv: Application['kit']['tailoring']['cv']): string {
  const out = [cv.name, cv.headline, (cv.contact ?? []).join(' | '), '', cv.summary ? `SUMMARY\n${cv.summary}\n` : ''];
  if (cv.highlights?.length) out.push('KEY QUALIFICATIONS', ...cv.highlights.map((h) => `- ${h}`), '');
  if (cv.experience?.length) out.push('EXPERIENCE', ...cv.experience.flatMap((e) => [`${e.role}, ${e.org}${e.dates ? ` (${e.dates})` : ''}`, ...e.bullets.map((b) => `- ${b}`), '']));
  if (cv.skills?.length) out.push('SKILLS', cv.skills.join(', '), '');
  if (cv.education?.length) out.push('EDUCATION', ...cv.education.map((e) => [e.degree, e.school, e.dates].filter(Boolean).join(', ')));
  return out.filter((l) => l !== undefined).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function CvPreview({ cv }: { cv: Application['kit']['tailoring']['cv'] }) {
  return (
    <article className="cvp">
      <h2>{cv.name}</h2>
      {cv.headline && <div className="cvp-head">{cv.headline}</div>}
      {cv.contact?.length ? <div className="cvp-contact">{cv.contact.join('  ·  ')}</div> : null}
      {cv.targetRole && <div className="cvp-target">Tailored for {cv.targetRole}{cv.targetCompany ? ` at ${cv.targetCompany}` : ''}</div>}
      {cv.summary && (
        <>
          <h4>Summary</h4>
          <p>{cv.summary}</p>
        </>
      )}
      {cv.highlights?.length ? (
        <>
          <h4>Key qualifications for this role</h4>
          <ul>
            {cv.highlights.map((h, i) => (
              <li key={i}>{h}</li>
            ))}
          </ul>
        </>
      ) : null}
      {cv.experience?.length ? <h4>Experience</h4> : null}
      {cv.experience?.map((e, i) => (
        <div key={i} className="cvp-job">
          <div className="cvp-row">
            <b>{e.role}</b>
            <span>{e.dates}</span>
          </div>
          <div className="cvp-org">{[e.org, e.location].filter(Boolean).join(' · ')}</div>
          <ul>
            {e.bullets.map((b, j) => (
              <li key={j}>{b}</li>
            ))}
          </ul>
        </div>
      ))}
      {cv.skills?.length ? (
        <>
          <h4>Skills</h4>
          <p>{cv.skills.join(' · ')}</p>
        </>
      ) : null}
      {cv.education?.length ? (
        <>
          <h4>Education</h4>
          {cv.education.map((e, i) => (
            <div key={i} className="cvp-row">
              <span>{[e.degree, e.school].filter(Boolean).join(', ')}</span>
              <span>{e.dates}</span>
            </div>
          ))}
        </>
      ) : null}
    </article>
  );
}
