import { api, unwrap } from './api';
export const authService = {
  me: () => unwrap(api.get('/auth/me')),
  login: (body) => unwrap(api.post('/auth/login', body)),
  register: (body) => unwrap(api.post('/auth/register', body)),
  registerOwner: (body) => unwrap(api.post('/auth/owner/register', body)),
  logout: () => unwrap(api.post('/auth/logout')),
  forgotPassword: (email) => unwrap(api.post('/auth/forgot-password', { email })),
  resetPassword: (token, password) => unwrap(api.post('/auth/reset-password', { token, password })),
  updateProfile: (body) => unwrap(api.patch('/users/me', body)),
  uploadAvatar: (file) => { const f = new FormData(); f.append('image', file); return unwrap(api.post('/users/me/avatar', f)); },
  removeAvatar: () => unwrap(api.delete('/users/me/avatar')),
  changePassword: (currentPassword, newPassword) => unwrap(api.post('/users/me/password', { currentPassword, newPassword })),
};
export const staffService = {
  list: () => unwrap(api.get('/admin/staff')),
  create: (body) => unwrap(api.post('/admin/staff', body)),
  update: (id, body) => unwrap(api.patch(`/admin/staff/${id}`, body)),
  resetPassword: (id, newPassword) => unwrap(api.post(`/admin/staff/${id}/reset-password`, { newPassword })),
  remove: (id) => unwrap(api.delete(`/admin/staff/${id}`)),
};
