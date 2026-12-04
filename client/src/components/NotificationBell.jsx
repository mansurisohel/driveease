import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faBell, faCalendarCheck, faCircleCheck, faCreditCard, faCarSide, faEnvelope,
  faRotateLeft, faFlagCheckered, faKey, faCircleExclamation, faUserPlus,
} from '@fortawesome/free-solid-svg-icons';
import { notificationService } from '../services/notifications';
import { useAuth } from '../context/AuthContext';
import { getErrorMessage } from '../services/api';

const POLL_MS = 30000;

const ICONS = {
  booking_requested: { icon: faCalendarCheck, tone: 'text-blue-600 bg-blue-50' },
  booking_confirmed: { icon: faCircleCheck, tone: 'text-emerald-600 bg-emerald-50' },
  booking_active: { icon: faCarSide, tone: 'text-violet-600 bg-violet-50' },
  booking_completed: { icon: faFlagCheckered, tone: 'text-emerald-600 bg-emerald-50' },
  booking_cancelled: { icon: faCircleExclamation, tone: 'text-red-600 bg-red-50' },
  payment_received: { icon: faCreditCard, tone: 'text-amber-600 bg-amber-50' },
  payment_success: { icon: faCreditCard, tone: 'text-emerald-600 bg-emerald-50' },
  payment_failed: { icon: faCircleExclamation, tone: 'text-red-600 bg-red-50' },
  return_requested: { icon: faRotateLeft, tone: 'text-orange-600 bg-orange-50' },
  contact_message: { icon: faEnvelope, tone: 'text-sky-600 bg-sky-50' },
  car_added: { icon: faCarSide, tone: 'text-indigo-600 bg-indigo-50' },
  car_updated: { icon: faCarSide, tone: 'text-indigo-600 bg-indigo-50' },
  admin_changed: { icon: faKey, tone: 'text-gray-600 bg-gray-100' },
  booking_rejected: { icon: faCircleExclamation, tone: 'text-red-600 bg-red-50' },
  customer_registered: { icon: faUserPlus, tone: 'text-teal-600 bg-teal-50' },
  owner_registered: { icon: faUserPlus, tone: 'text-indigo-600 bg-indigo-50' },
};
const fallbackIcon = { icon: faBell, tone: 'text-gray-600 bg-gray-100' };

export function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/**
 * Bell with a live unread count and a dropdown list. Clicking a notification marks it read
 * and opens the booking, car or section it refers to. Refreshes every 30 s and when the tab regains focus.
 * tone: 'dark' (over the transparent customer navbar) | 'light' (owner top bar).
 */
export default function NotificationBell({ tone = 'light', edge = false }) {
  const { user, isLoggedIn } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const { data } = await notificationService.list(); // unwrap() returns the response body; the payload is under .data
      setItems(data.notifications);
      setUnread(data.unreadCount);
      setError('');
    } catch (e) {
      setError(getErrorMessage(e, 'Could not load notifications.'));
    }
  }, []);

  useEffect(() => {
    if (!isLoggedIn) return undefined;
    load();
    const timer = setInterval(load, POLL_MS);
    const onFocus = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onFocus); };
  }, [isLoggedIn, user?.id, load]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!isLoggedIn) return null;

  const markOne = async (n) => {
    if (n.read) return;
    setItems((list) => list.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    setUnread((c) => Math.max(0, c - 1));
    try { await notificationService.markRead([n.id]); } catch { load(); }
  };

  const open_ = async (n) => {
    setOpen(false);
    await markOne(n);
    if (n.link) navigate(n.link);
  };

  const markAll = async () => {
    setBusy(true);
    try {
      await notificationService.markRead();
      setItems((list) => list.map((x) => ({ ...x, read: true })));
      setUnread(0);
    } catch (e) {
      setError(getErrorMessage(e, 'Could not update notifications.'));
    } finally { setBusy(false); }
  };

  const btn = tone === 'dark'
    ? 'text-white/80 hover:text-white hover:bg-white/10'
    : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100';

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); if (!open) load(); }}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${btn}`}
      >
        <FontAwesomeIcon icon={faBell} className="text-base" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-red-500 rounded-full text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div role="dialog" aria-label="Notifications"
          className={`absolute mt-2.5 w-[min(360px,calc(100vw-2rem))] bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden animate-fade-in ${edge ? 'right-[-64px] sm:right-0' : 'right-0'}`}>
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
            <div>
              <p className="font-semibold text-gray-900 text-sm">Notifications</p>
              <p className="text-xs text-gray-400">{error ? 'Could not refresh' : unread > 0 ? `${unread} unread` : 'You are all caught up'}</p>
            </div>
            {unread > 0 && (
              <button type="button" onClick={markAll} disabled={busy}
                className="text-xs font-semibold text-primary-600 hover:text-primary-700 disabled:opacity-50">
                Mark all read
              </button>
            )}
          </div>

          <ul className="max-h-[360px] overflow-y-auto divide-y divide-gray-50">
            {error && <li className="px-4 py-3 text-xs text-red-600">{error}</li>}
            {!error && items.length === 0 && (
              <li className="px-4 py-10 text-center">
                <FontAwesomeIcon icon={faBell} className="text-gray-300 text-2xl" />
                <p className="text-sm text-gray-500 mt-2">No notifications yet.</p>
              </li>
            )}
            {items.map((n) => {
              const meta = ICONS[n.type] || fallbackIcon;
              return (
                <li key={n.id}>
                  <button type="button" onClick={() => open_(n)}
                    className={`w-full text-left flex gap-3 px-4 py-3 transition-colors hover:bg-gray-50 ${n.read ? '' : 'bg-primary-50/40'}`}>
                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${meta.tone}`}>
                      <FontAwesomeIcon icon={meta.icon} className="text-sm" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={`text-sm truncate ${n.read ? 'text-gray-700' : 'font-semibold text-gray-900'}`}>{n.title}</span>
                        {!n.read && <span className="w-2 h-2 rounded-full bg-primary-500 flex-shrink-0" aria-label="unread" />}
                      </span>
                      {n.body && <span className="block text-xs text-gray-500 mt-0.5 line-clamp-2">{n.body}</span>}
                      <span className="block text-[11px] text-gray-400 mt-1">{timeAgo(n.createdAt)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
