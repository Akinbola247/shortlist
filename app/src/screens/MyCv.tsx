import { useEffect, useRef, useState } from 'react';
import { readCv } from '../lib/ingest';
import { store } from '../lib/store';
import { Card, Icon } from './ui';

export function MyCv() {
  const [text, setText] = useState('');
  const [name, setName] = useState<string | undefined>();
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    store.getCv().then((c) => {
      if (c) {
        setText(c.text);
        setName(c.fileName);
      }
    });
  }, []);

  async function save(t = text, n = name) {
    await store.setCv(t, n);
    setMsg('Saved. New applications will use this CV.');
    setTimeout(() => setMsg(''), 2500);
  }

  return (
    <div className="mycv">
      <h1>My CV</h1>
      <p className="lede">Your base CV is stored privately in your Anna account and reused for every application. Shortlist never changes it: each kit gets its own tailored copy.</p>
      <Card
        kicker={name ?? 'No file yet'}
        title="Base CV"
        right={
          <button className="btn" onClick={() => fileRef.current?.click()}>
            {Icon.doc} Replace from file
          </button>
        }
      >
        <input
          ref={fileRef}
          type="file"
          accept=".pdf,.docx,.txt,.md"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const t = await readCv(f);
              setText(t);
              setName(f.name);
              await save(t, f.name);
            } catch (err: any) {
              setMsg(err.message);
            }
          }}
        />
        <textarea className="field cvtext" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste your CV text here" />
        <div className="cta-row">
          <button className="btn primary" onClick={() => save()}>
            Save CV
          </button>
          <span className="hint">{msg || `${text.split(/\s+/).filter(Boolean).length} words`}</span>
        </div>
      </Card>
    </div>
  );
}
