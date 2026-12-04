import { api, unwrap } from './api';
const enc = encodeURIComponent;
export const bookingService = {
  quote: (b) => unwrap(api.post('/bookings/quote', b)),
  create: (b) => unwrap(api.post('/bookings', b)),
  mine: () => unwrap(api.get('/bookings/me')),
  cancel: (id, reason) => unwrap(api.patch(`/bookings/me/${enc(id)}/cancel`, { reason })),
  pickup: (id) => unwrap(api.patch(`/bookings/me/${enc(id)}/pickup`)),
  requestReturn: (id, body) => unwrap(api.patch(`/bookings/me/${enc(id)}/return-request`, body)),
  hide: (id) => unwrap(api.delete(`/bookings/me/${enc(id)}`)),
  clearMine: () => unwrap(api.delete('/bookings/me/history')),
  // staff
  all: () => unwrap(api.get('/admin/bookings')),
  approve: (id) => unwrap(api.patch(`/admin/bookings/${enc(id)}/approve`)),
  reject: (id, reason) => unwrap(api.patch(`/admin/bookings/${enc(id)}/reject`, { reason })),
  handover: (id) => unwrap(api.patch(`/admin/bookings/${enc(id)}/handover`)),
  complete: (id, notes) => unwrap(api.patch(`/admin/bookings/${enc(id)}/complete`, { notes })),
  ownerCancel: (id, reason) => unwrap(api.patch(`/admin/bookings/${enc(id)}/cancel`, { reason })),
  setStatus: (id, status) => unwrap(api.patch(`/admin/bookings/${enc(id)}/status`, { status })),
  bulkStatus: (ids, status) => unwrap(api.patch('/admin/bookings/bulk-status', { ids, status })),
  staffRemove: (id) => unwrap(api.delete(`/admin/bookings/${enc(id)}`)),
  staffClear: () => unwrap(api.delete('/admin/bookings/history')),
};
export const paymentService = {
  pay: (body, idempotencyKey) => unwrap(api.post('/payments', body, { headers: { 'Idempotency-Key': idempotencyKey } })),
  mine: () => unwrap(api.get('/payments/me')),
  all: () => unwrap(api.get('/admin/payments')),
};
