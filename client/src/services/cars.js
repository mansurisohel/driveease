import { api, unwrap } from './api';

const FIELDS = ['brand', 'model', 'year', 'category', 'seatingCapacity', 'fuelType', 'transmission', 'pricePerDay', 'pricePerHour', 'location', 'description', 'features', 'isPremium', 'availability'];
function toFormData(data, file) {
  const f = new FormData();
  FIELDS.forEach((k) => {
    const v = data[k];
    if (v === undefined || v === null || v === '') return;
    f.append(k, k === 'features' ? JSON.stringify(v) : String(v));
  });
  if (file) f.append('image', file);
  return f;
}
export const carService = {
  list: (params = {}) => unwrap(api.get('/cars', { params: { limit: 200, ...params } })),
  get: (id) => unwrap(api.get(`/cars/${id}`)),
  create: (data, file) => unwrap(api.post('/admin/cars', toFormData(data, file))),
  update: (id, data, file) => unwrap(api.patch(`/admin/cars/${id}`, toFormData(data, file))),
  toggleAvailability: (id) => unwrap(api.patch(`/admin/cars/${id}/availability`)),
  remove: (id) => unwrap(api.delete(`/admin/cars/${id}`)),
};
