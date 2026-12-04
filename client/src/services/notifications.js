import { api, unwrap } from './api';

export const notificationService = {
  list: () => unwrap(api.get('/notifications')),
  markRead: (ids) => unwrap(api.post('/notifications/read', ids?.length ? { ids } : {})),
};
