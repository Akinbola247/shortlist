import { useEffect, useState } from 'react';
import { store, type Status, type Summary } from '../lib/store';
import { Icon } from './ui';

const COLS: { s: Status; label: string }[] = [
  { s: 'draft', label: 'Ready to send' },
  { s: 'applied', label: 'Applied' },
  { s: 'interview', label: 'Interviewing' },
  { s: 'offer', label: 'Offer' },
];

export function Tracker() {
  const [items, setItems] = useState<Summary[] | null>(null);
  useEffect(() => {
    store.list().then(setItems);
  }, []);

  if (!items) return <div className="empty">Loading…</div>;
  if (!items.length)
    return (
      <div className="empty big">
        <h2>No applications yet</h2>
        <p>Every kit you build lands here, so you can follow each one from draft to offer.</p>
        <a className="btn primary" href="#/">
          Build your first kit {Icon.arrow}
        </a>
      </div>
    );

  const avg = Math.round(items.reduce((a, b) => a + b.score, 0) / items.length);
  const move = async (id: string, s: Status) => {
    await store.setStatus(id, s);
    setItems((x) => x!.map((i) => (i.id === id ? { ...i, status: s } : i)));
  };
  const remove = async (id: string) => {
    await store.remove(id);
    setItems((x) => x!.filter((i) => i.id !== id));
  };

  return (
    <div className="tracker">
      <div className="tracker-head">
        <h1>Tracker</h1>
        <div className="stats">
          <div>
            <b>{items.length}</b>applications
          </div>
          <div>
            <b>{items.filter((i) => i.status === 'interview' || i.status === 'offer').length}</b>interviews
          </div>
          <div>
            <b>{avg}</b>average match
          </div>
        </div>
      </div>
      <div className="board">
        {COLS.map((c) => (
          <div key={c.s} className="col">
            <div className="col-h">
              {c.label} <span>{items.filter((i) => i.status === c.s).length}</span>
            </div>
            {items
              .filter((i) => i.status === c.s)
              .map((i) => (
                <div key={i.id} className="tcard">
                  <a href={`#/kit/${i.id}`} className="tcard-main">
                    <span className={`score s${i.score >= 75 ? 'g' : i.score >= 50 ? 'w' : 'b'}`}>{i.score}</span>
                    <span>
                      <b>{i.title}</b>
                      <small>{i.company || 'Company'} · {new Date(i.createdAt).toLocaleDateString()}</small>
                    </span>
                  </a>
                  <div className="tcard-act">
                    <select value={i.status} onChange={(e) => move(i.id, e.target.value as Status)} aria-label="Move to">
                      {COLS.map((x) => (
                        <option key={x.s} value={x.s}>
                          {x.label}
                        </option>
                      ))}
                      <option value="closed">Closed</option>
                    </select>
                    <button className="icon-btn" title="Delete" onClick={() => remove(i.id)}>
                      {Icon.trash}
                    </button>
                  </div>
                </div>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
