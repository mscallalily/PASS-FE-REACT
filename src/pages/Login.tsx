import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { useTitle } from '../components/Layout';

export default function Login() {
  useTitle('Sign in');
  const { user, ready, signIn } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (ready && user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signIn(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? (err.errors.email?.[0] ?? err.errors.password?.[0] ?? err.message) : 'Sign-in failed.');
      setBusy(false);
    }
  };

  return (
    <div className="login card">
      <h1>School system sign-in</h1>
      <p className="sub">For directory administrators of this simulated system only.</p>
      <form onSubmit={submit}>
        <label>Email<input type="email" name="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus autoComplete="username" /></label>
        {error && <div className="err">{error}</div>}
        <label style={{ marginTop: 10 }}>Password<input type="password" name="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></label>
        <button className="btn" style={{ marginTop: 14, width: '100%' }} disabled={busy}>Sign in</button>
      </form>
    </div>
  );
}
