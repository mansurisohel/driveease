import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faChevronDown, faGauge, faCarSide, faCalendarCheck, faChartLine, faUserShield,
  faRightFromBracket, faBuilding, faPhone, faEnvelope,
} from '@fortawesome/free-solid-svg-icons';
import { useAuth } from '../context/AuthContext';

const PERM_LABEL = {
  manage_bookings: 'Bookings', manage_cars: 'Cars', manage_users: 'Users',
  view_reports: 'Reports', manage_contacts: 'Messages',
};

/** Owner identity + quick links. Used in the sidebar card (variant "sidebar") and the top bar (variant "topbar"). */
export default function OwnerProfileMenu({ variant = 'topbar' }) {
  const { user, isSuperOwner, can, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const initial = user?.name?.[0] || '?';
  const roleLabel = isSuperOwner ? 'Fleet Owner' : 'Staff Admin';
  const permissions = isSuperOwner
    ? Object.values(PERM_LABEL)
    : (user?.permissions || []).map((p) => PERM_LABEL[p]).filter(Boolean);

  const links = [
    { to: '/owner', label: 'Dashboard', icon: faGauge, show: true },
    { to: '/owner/manage-bookings', label: 'Manage Bookings', icon: faCalendarCheck, show: can('manage_bookings') },
    { to: '/owner/manage-cars', label: 'Manage Fleet', icon: faCarSide, show: can('manage_cars') },
    { to: '/owner/analytics', label: 'Analytics', icon: faChartLine, show: can('view_reports') },
    { to: '/owner/manage-admins', label: 'Manage Admins', icon: faUserShield, show: isSuperOwner },
  ].filter((l) => l.show);

  const handleLogout = () => {
    setOpen(false);
    logout();
    navigate('/owner-login');
  };

  const Avatar = ({ size }) => user?.avatar
    ? <img src={user.avatar} alt="" className={`${size} rounded-xl object-cover flex-shrink-0`} />
    : <div className={`${size} rounded-xl bg-primary-600 flex items-center justify-center flex-shrink-0`}>
        <span className="text-white font-bold text-sm">{initial}</span>
      </div>;

  const trigger = variant === 'sidebar'
    ? (
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu"
        className="owner-profile-card w-full text-left">
        <div className="relative flex-shrink-0">
          {user?.avatar
            ? <img src={user.avatar} alt="" className="w-10 h-10 rounded-xl object-cover" />
            : <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center"><span className="text-white font-bold text-sm">{initial}</span></div>}
          <span className="owner-online-dot" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white truncate leading-tight">{user?.name}</p>
          <span className="owner-role-badge mt-1"><span className="owner-role-pip" />{roleLabel}</span>
        </div>
        <FontAwesomeIcon icon={faChevronDown} className={`text-white/50 text-xs transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
    )
    : (
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu"
        className="hidden sm:flex items-center gap-2.5 owner-user-chip rounded-xl px-2 py-1.5 hover:bg-gray-100 transition-colors">
        <Avatar size="w-8 h-8" />
        <div className="hidden md:block text-left">
          <p className="text-sm font-semibold text-gray-900 leading-tight">{user?.name}</p>
          <p className="text-xs text-gray-400">{roleLabel}</p>
        </div>
        <FontAwesomeIcon icon={faChevronDown} className={`text-gray-400 text-xs transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
    );

  return (
    <div className={`relative ${variant === 'sidebar' ? 'w-full' : ''}`} ref={ref}>
      {trigger}

      {open && (
        <div role="menu"
          className={`absolute z-[60] mt-2 w-72 bg-white rounded-2xl shadow-2xl border border-gray-100 overflow-hidden animate-fade-in ${variant === 'sidebar' ? 'left-0 right-0' : 'right-0'}`}>
          <div className="px-4 py-4 bg-gradient-to-br from-slate-50 to-primary-50/50 border-b border-gray-100">
            <div className="flex items-center gap-3">
              <Avatar size="w-11 h-11" />
              <div className="min-w-0">
                <p className="font-semibold text-gray-900 text-sm truncate">{user?.name}</p>
                <p className="text-xs text-gray-500 truncate">{user?.email}</p>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-1 gap-1.5 text-xs">
              <div className="flex items-center gap-2 text-gray-600"><FontAwesomeIcon icon={faBuilding} className="w-3.5 text-gray-400" /><span className="truncate">{user?.businessName || 'DriveEase'}</span></div>
              <div className="flex items-center gap-2 text-gray-600"><FontAwesomeIcon icon={faPhone} className="w-3.5 text-gray-400" /><span>{user?.phone || 'No phone added'}</span></div>
              <div className="flex items-center gap-2 text-gray-600"><FontAwesomeIcon icon={faEnvelope} className="w-3.5 text-gray-400" /><span className="truncate">{user?.email}</span></div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {permissions.map((p) => (
                <span key={p} className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-600">{p}</span>
              ))}
            </div>
          </div>

          <div className="py-1.5">
            {links.map((l) => (
              <Link key={l.to} to={l.to} role="menuitem" onClick={() => setOpen(false)}
                className="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 hover:bg-primary-50 hover:text-primary-700 transition-colors mx-1 rounded-xl">
                <FontAwesomeIcon icon={l.icon} className="w-4 text-gray-400" />{l.label}
              </Link>
            ))}
          </div>

          <div className="border-t border-gray-100 py-1.5">
            <button type="button" role="menuitem" onClick={handleLogout}
              className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 transition-colors mx-1 rounded-xl">
              <FontAwesomeIcon icon={faRightFromBracket} className="w-4" />Logout
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
