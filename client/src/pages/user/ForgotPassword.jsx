import { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import Logo from '../../components/Logo';
import { authService } from '../../services/auth';
import { getErrorMessage } from '../../services/api';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter a valid email address'); return; }
    setError(''); setSending(true);
    try { await authService.forgotPassword(email.trim()); setSent(true); }
    catch (err) { toast.error(getErrorMessage(err)); }
    finally { setSending(false); }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10">
      <div className="card p-8 w-full max-w-md animate-fade-in">
        <div className="mb-6"><Logo size="md" variant="dark" /></div>
        {sent ? (
          <>
            <h1 className="font-display font-bold text-2xl text-gray-900 mb-2">Check your email</h1>
            <p className="text-gray-500 text-sm mb-6">If <b>{email}</b> is registered, we've sent a link to reset your password. It expires in 30 minutes.</p>
            <Link to="/login" className="btn-primary w-full justify-center">Back to sign in</Link>
          </>
        ) : (
          <form onSubmit={submit} noValidate>
            <h1 className="font-display font-bold text-2xl text-gray-900 mb-1">Forgot your password?</h1>
            <p className="text-gray-500 text-sm mb-6">Enter your account email and we'll send you a reset link.</p>
            <div className="form-group">
              <label className="form-label" htmlFor="fp-email">Email address</label>
              <input id="fp-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
                className={`form-input ${error ? 'form-input-error' : ''}`} placeholder="you@example.com" />
              {error && <p className="form-error">{error}</p>}
            </div>
            <button type="submit" disabled={sending} className="btn-primary w-full justify-center mt-2">{sending ? 'Sending…' : 'Send reset link'}</button>
            <p className="text-center text-sm text-gray-500 mt-5"><Link to="/login" className="text-primary-600 font-semibold hover:underline">Back to sign in</Link></p>
          </form>
        )}
      </div>
    </div>
  );
}
