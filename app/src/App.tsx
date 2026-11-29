import { useEffect, useState } from 'react';
import { connectAnna, type Anna } from './lib/anna';
import { NewApplication } from './screens/NewApplication';
import { KitView } from './screens/KitView';
import { Tracker } from './screens/Tracker';
import { MyCv } from './screens/MyCv';
import { Logo } from './screens/ui';

export type Route = { name: 'new' } | { name: 'kit'; id: string; tab?: string } | { name: 'tracker' } | { name: 'cv' };

function parse(hash: string): Route {
  const [, a, b, c] = hash.replace(/^#/, '').split('/');
  if (a === 'kit' && b) return { name: 'kit', id: b, tab: c };
  if (a === 'tracker') return { name: 'tracker' };
  if (a === 'cv') return { name: 'cv' };
  return { name: 'new' };
}

export const go = (path: string) => {
  location.hash = path;
};

export function App() {
  const [route, setRoute] = useState<Route>(() => parse(location.hash));
  const [anna, setAnna] = useState<Anna | null | undefined>(undefined);

  useEffect(() => {
    const on = () => setRoute(parse(location.hash));
    addEventListener('hashchange', on);
    connectAnna().then((a) => {
      setAnna(a);
      a?.window.set_title({ title: 'Shortlist' }).catch(() => {});
    });
    return () => removeEventListener('hashchange', on);
  }, []);

  const nav = [
    { to: '#/', label: 'New application', active: route.name === 'new' },
    { to: '#/tracker', label: 'Tracker', active: route.name === 'tracker' || route.name === 'kit' },
    { to: '#/cv', label: 'My CV', active: route.name === 'cv' },
  ];

  return (
    <div className="shell">
      <header className="top">
        <a className="brand" href="#/">
          <Logo size={26} />
          <span>Shortlist</span>
        </a>
        <nav>
          {nav.map((n) => (
            <a key={n.to} href={n.to} className={n.active ? 'on' : ''}>
              {n.label}
            </a>
          ))}
        </nav>
      </header>
      {anna === null && (
        <div className="notice">
          <b>Preview mode.</b> Shortlist's AI runs inside Anna. Open it from your Anna dashboard to build application kits; saved data here stays in this browser.
        </div>
      )}
      <main>
        {route.name === 'new' && <NewApplication />}
        {route.name === 'kit' && <KitView id={route.id} tab={route.tab} />}
        {route.name === 'tracker' && <Tracker />}
        {route.name === 'cv' && <MyCv />}
      </main>
    </div>
  );
}
