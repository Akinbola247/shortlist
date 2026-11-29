import type { ReactNode } from 'react';

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="var(--ink)" />
      <rect x="14" y="16" width="36" height="7" rx="2" fill="var(--paper)" opacity=".35" />
      <rect x="14" y="28.5" width="36" height="7" rx="2" fill="var(--hi)" />
      <rect x="14" y="41" width="22" height="7" rx="2" fill="var(--paper)" opacity=".35" />
      <path d="M41 44.5l4 4 8-9" fill="none" stroke="var(--hi)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ScoreDial({ score, size = 150 }: { score: number; size?: number }) {
  const r = 58;
  const c = 2 * Math.PI * r;
  const tone = score >= 75 ? 'var(--good)' : score >= 50 ? 'var(--warn)' : 'var(--bad)';
  return (
    <svg width={size} height={size} viewBox="0 0 140 140" className="dial" role="img" aria-label={`Match score ${score} out of 100`}>
      <circle cx="70" cy="70" r={r} fill="none" stroke="var(--rule)" strokeWidth="10" />
      <circle cx="70" cy="70" r={r} fill="none" stroke={tone} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(c * score) / 100} ${c}`} transform="rotate(-90 70 70)" className="dial-arc" />
      {Array.from({ length: 20 }, (_, i) => (
        <line key={i} x1="70" y1="4" x2="70" y2={i % 5 === 0 ? 11 : 8} stroke="var(--muted)" strokeWidth="1" transform={`rotate(${i * 18} 70 70)`} />
      ))}
      <text x="70" y="78" textAnchor="middle" className="dial-num">
        {score}
      </text>
      <text x="70" y="98" textAnchor="middle" className="dial-cap">
        MATCH
      </text>
    </svg>
  );
}

export const Status = ({ s }: { s: 'met' | 'partial' | 'missing' }) => <span className={`st st-${s}`}>{s === 'met' ? 'Covered' : s === 'partial' ? 'Partly' : 'Gap'}</span>;

export function Card({ title, kicker, children, right }: { title?: string; kicker?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card">
      {(title || kicker) && (
        <div className="card-h">
          <div>
            {kicker && <div className="kicker">{kicker}</div>}
            {title && <h2>{title}</h2>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export const Icon = {
  link: <svg viewBox="0 0 24 24" className="ic"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></svg>,
  doc: <svg viewBox="0 0 24 24" className="ic"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" /></svg>,
  down: <svg viewBox="0 0 24 24" className="ic"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>,
  copy: <svg viewBox="0 0 24 24" className="ic"><path d="M9 9h10v11H9zM5 15V4h10" /></svg>,
  arrow: <svg viewBox="0 0 24 24" className="ic"><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  check: <svg viewBox="0 0 24 24" className="ic"><path d="M5 12l5 5 9-10" /></svg>,
  warn: <svg viewBox="0 0 24 24" className="ic"><path d="M12 3l10 18H2zM12 10v5M12 18v.5" /></svg>,
  trash: <svg viewBox="0 0 24 24" className="ic"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>,
};
