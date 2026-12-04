import { Car } from '../models/Car.js';
import { User } from '../models/User.js';

/**
 * Cars with no owner would be invisible to the owner's booking and dashboard views.
 * This assigns them to the earliest owner account. It only fills in missing owners; cars that already have an owner are never changed.
 * Safe to run on every start: after the first run it changes nothing.
 */
export async function assignOrphanCars() {
  const primary = await User.findOne({ role: 'owner' }).sort('createdAt').select('_id');
  if (!primary) return 0;
  const res = await Car.updateMany({ owner: { $exists: false } }, { $set: { owner: primary._id } });
  const nulls = await Car.updateMany({ owner: null }, { $set: { owner: primary._id } });
  return (res.modifiedCount || 0) + (nulls.modifiedCount || 0);
}
