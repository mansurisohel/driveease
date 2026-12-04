import axios from 'axios';

// Dev: http://localhost:5000/api/v1.  Production on Vercel: "/api/v1" (proxied to Render by vercel.json → first-party cookies).
const baseURL = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '/api/v1' : 'http://localhost:5000/api/v1');

export const api = axios.create({
  baseURL,
  withCredentials: true,                       // HttpOnly auth cookie
  headers: { 'X-Requested-With': 'DriveEase' }, // required by the server's CSRF check
  timeout: 20000,
});

// The owner area and the customer site keep separate sessions, exactly like the original app.
api.interceptors.request.use((config) => {
  config.headers['X-Portal'] = window.location.pathname.startsWith('/owner') ? 'owner' : 'user';
  return config;
});

export function getErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (err?.response) {
    const d = err.response.data;
    return d?.errors?.[0]?.message || d?.message || fallback;
  }
  if (err?.code === 'ECONNABORTED') return 'The server took too long to respond. Please try again.';
  if (err?.request) return 'Cannot reach the server. Check your connection and try again.';
  return err?.message || fallback;
}

export const unwrap = (promise) => promise.then((r) => r.data);
