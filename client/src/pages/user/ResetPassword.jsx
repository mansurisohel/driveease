import { useState } from 'react';
import { Link, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import Logo from '../../components/Logo';
import { authService } from '../../services/auth';
import { getErrorMessage } from '../../services/api';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const loginPath = pathname.startsWith('/owner') ? '/owner-login' : '/login';
  const [pwd, setPwd] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (pwd.length < 8 || !/[A-Za-z]/.test(pwd) || !/\d/.test(pwd)) { setError('Use at least 8 characters with letters and numbers.'); return; }
    if (pwd !== confirm) { setError('Passwords do not match.'); return; }
    setError(''); setSaving(true);
    try {
      const res = await authService.resetPassword(token, pwd);
      toast.success(res.message);
      navigate(loginPath, { replace: true });
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setSaving(false); }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10">
      <div className="card p-8 w-full max-w-md animate-fade-in">
        <div className="mb-6"><Logo size="md" variant="dark" /></div>
        {!token ? (
          <>
            <h1 className="font-display font-bold text-2xl text-gray-900 mb-2">Invalid reset link</h1>
            <p className="text-gray-500 text-sm mb-6">This link is missing its token. Request a new one.</p>
            <Link to="/forgot-password" className="btn-primary w-full justify-center">Request a new link</Link>
          </>
        ) : (
          <form onSubmit={submit} noValidate>
            <h1 className="font-display font-bold text-2xl text-gray-900 mb-1">Choose a new password</h1>
            <p className="text-gray-500 text-sm mb-6">Use at least 8 characters with letters and numbers.</p>
            <div className="form-group">
              <label className="form-label" htmlFor="rp-pwd">New password</label>
              <input id="rp-pwd" type="password" autoComplete="new-password" value={pwd} onChange={(e) => setPwd(e.target.value)} className="form-input" />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="rp-con">Confirm password</label>
              <input id="rp-con" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={`form-input ${error ? 'form-input-error' : ''}`} />
              {error && <p className="form-error">{error}</p>}
            </div>
            <button type="submit" disabled={saving} className="btn-primary w-full justify-center mt-2">{saving ? 'Saving…' : 'Update password'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
