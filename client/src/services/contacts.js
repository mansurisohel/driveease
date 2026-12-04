import { api, unwrap } from './api';
export const contactService = {
  submit: (body) => unwrap(api.post('/contacts', body)),
  list: () => unwrap(api.get('/admin/contacts')),
  setStatus: (id, status) => unwrap(api.patch(`/admin/contacts/${id}`, { status })),
  remove: (id) => unwrap(api.delete(`/admin/contacts/${id}`)),
};
