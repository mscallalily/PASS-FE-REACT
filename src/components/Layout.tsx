import { useEffect, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';

/** Same header, navigation and flash message as the original Blade layout. */
export default function Layout({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const here = location.pathname.replace(/^\/+/, '');
  const flash = (location.state as { flash?: string } | null)?.flash;
  const on = (active: boolean) => (active ? 'on' : '');

  return (
    <>
      <header className="top">
        <div className="brand">DYCI Institutional Directory<small>Simulated School Information System — not the official DYCI system</small></div>
        <div className="row"><span className="badge-sim">SIMULATED · DEMO DATA</span>
          {user && <>
            <span className="muted" style={{ color: '#c7d2fe' }}>{user.name}</span>
            <button className="btn sm out" onClick={async () => { await signOut(); navigate('/login'); }}>Sign out</button>
          </>}
        </div>
      </header>
      {user && (
        <nav className="main">
          <Link to="/" className={on(here === '')}>Dashboard</Link>
          <Link to="/records/college" className={on(here.startsWith('records/college'))}>College Students</Link>
          <Link to="/records/shs" className={on(here.startsWith('records/shs'))}>Senior High School</Link>
          <Link to="/records/employees" className={on(here.startsWith('records/employees'))}>Employees</Link>
          <Link to="/integration" className={on(here.startsWith('integration'))}>Integration Logs</Link>
        </nav>
      )}
      <main>
        {flash && <div className="flash" role="status">{flash}</div>}
        {children}
      </main>
    </>
  );
}

/** Sets the tab title the way the Blade layout did. */
export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} · DYCI Institutional Directory (Simulated)`; }, [title]);
}
