import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { authService, staffService } from '../services/auth';
import { getErrorMessage } from '../services/api';

const AuthContext = createContext();


/** Server user → the shape the existing UI expects (always has an avatar URL; hasPhoto tells if it is a real upload). */
const normalize = (u) => u && ({
  ...u,
  hasPhoto: !!u.avatar,
  avatar: u.avatar || '', // empty → screens show initials; no third-party avatar service
});
const normalizeAdmin = (a) => ({ ...a, avatar: a.avatar || '' });

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false); // true once the first session check has finished
  const [isLoading, setIsLoading] = useState(false);
  const [admins, setAdmins] = useState([]);

  /* Restore the session from the HttpOnly cookie (nothing sensitive is kept in localStorage). */
  useEffect(() => {
    let alive = true;
    authService.me()
      .then((r) => alive && setUser(normalize(r.data.user)))
      .catch(() => alive && setUser(null))
      .finally(() => alive && setAuthReady(true));
    return () => { alive = false; };
  }, []);

  const loadAdmins = useCallback(async () => {
    try { setAdmins(((await staffService.list()).data.admins || []).map(normalizeAdmin)); }
    catch { /* not allowed / offline */ }
  }, []);
  useEffect(() => { if (user?.role === 'owner') loadAdmins(); else setAdmins([]); }, [user?.id, user?.role, loadAdmins]);

  /* Runs an async action with toast + never-throw semantics (returns null on failure). */
  const attempt = async (fn, successMsg) => {
    try { const res = await fn(); if (successMsg !== false) toast.success(successMsg || res?.message || 'Done.'); return res; }
    catch (e) { toast.error(getErrorMessage(e)); return null; }
  };

  /* ─────────── auth ─────────── */
  const login = async (email, password, role = 'user') => {
    setIsLoading(true);
    try {
      const res = await authService.login({ email: email.trim(), password, portal: role });
      setUser(normalize(res.data.user));
      toast.success(res.message);
      return res.data.user.role === 'user' ? 'user' : 'owner';
    } catch (e) { toast.error(getErrorMessage(e)); throw e; }
    finally { setIsLoading(false); }
  };

  const register = async (data) => {
    setIsLoading(true);
    try {
      const res = await authService.register({ firstName: data.firstName, lastName: data.lastName, email: data.email.trim(), password: data.password, phone: data.phone || '' });
      setUser(normalize(res.data.user));
      toast.success(res.message);
      return 'user';
    } catch (e) { toast.error(getErrorMessage(e)); throw e; }
    finally { setIsLoading(false); }
  };

  const registerOwner = async (data) => {
    setIsLoading(true);
    try {
      const res = await authService.registerOwner({ firstName: data.firstName, lastName: data.lastName, email: data.email.trim(), password: data.password, phone: data.phone || '', businessName: data.businessName || '', registrationCode: data.registrationCode || '' });
      setUser(normalize(res.data.user));
      toast.success(res.message);
      return 'owner';
    } catch (e) { const err = new Error(getErrorMessage(e)); toast.error(err.message); throw err; }
    finally { setIsLoading(false); }
  };

  // Real Google/Facebook sign-in needs OAuth credentials, so it is not enabled (the old version was a hard-coded demo user).
  const socialLogin = async () => {
    const err = new Error('Social sign-in is not available yet. Please use your email and password.');
    toast.error(err.message);
    throw err;
  };

  const logout = async () => {
    try { await authService.logout(); } catch { /* cookie may already be gone */ }
    setUser(null);
    setAdmins([]);
    toast.success('You have been logged out.');
  };

  /* ─────────── profile ─────────── */
  const updateUserProfile = async (updates) => {
    if (!updates || typeof updates !== 'object') return false;
    try {
      let res;
      if ('avatar' in updates) {
        res = updates.avatar instanceof File ? await authService.uploadAvatar(updates.avatar) : await authService.removeAvatar();
      } else {
        res = await authService.updateProfile(updates);
      }
      setUser(normalize(res.data.user));
      toast.success(res.message);
      return true;
    } catch (e) { toast.error(getErrorMessage(e)); return false; }
  };

  const changeUserPassword = async (currentPassword, newPassword) =>
    !!(await attempt(() => authService.changePassword(currentPassword, newPassword), 'Password changed successfully.'));

  const linkSocialAccount = () => toast.error('Linking social accounts is not available yet.');
  const unlinkSocialAccount = () => toast.error('Linking social accounts is not available yet.');

  /* ─────────── staff admins (owner only) ─────────── */
  const addAdmin = async (form) => {
    const res = await attempt(() => staffService.create({ name: form.name.trim(), email: form.email.trim(), permissions: form.permissions, password: form.password }));
    if (res) setAdmins((p) => [...p, normalizeAdmin(res.data.admin)]);
    return !!res;
  };
  const updateAdmin = async (id, updates) => {
    const res = await attempt(() => staffService.update(id, updates), 'Admin updated successfully.');
    if (res) setAdmins((p) => p.map((a) => (a.id === id ? normalizeAdmin(res.data.admin) : a)));
    return !!res;
  };
  const toggleAdminStatus = async (id) => {
    const a = admins.find((x) => x.id === id);
    if (a) await updateAdmin(id, { status: a.status === 'active' ? 'suspended' : 'active' });
  };
  const removeAdmin = async (id) => {
    const res = await attempt(() => staffService.remove(id));
    if (res) setAdmins((p) => p.filter((a) => a.id !== id));
  };
  const ownerResetAdminPassword = async (id, newPassword) =>
    !!(await attempt(() => staffService.resetPassword(id, newPassword), 'Password reset by owner.'));
  // The owner never needs an admin's current password — the server only supports owner-initiated resets.
  const changeAdminPassword = (id, _current, newPassword) => ownerResetAdminPassword(id, newPassword);

  /* ─────────── derived ─────────── */
  const isLoggedIn = !!user;
  const isOwner = !!user && user.role !== 'user';      // "owner area" access: owner or staff admin (existing routes/menus key off this)
  const isSuperOwner = user?.role === 'owner';
  const can = (permission) => isSuperOwner || (user?.role === 'admin' && user.permissions?.includes(permission));

  return (
    <AuthContext.Provider value={{
      user, isLoggedIn, isOwner, isSuperOwner, can, isLoading, authReady,
      login, register, registerOwner, socialLogin,
      updateUserProfile, changeUserPassword, linkSocialAccount, unlinkSocialAccount, logout,
      admins, addAdmin, updateAdmin, changeAdminPassword, ownerResetAdminPassword,
      removeAdmin, toggleAdminStatus,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
