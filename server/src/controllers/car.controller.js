import { Car } from '../models/Car.js';
import { Booking } from '../models/Booking.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { deleteImage, uploadBuffer } from '../services/image.service.js';
import { notifyStaff } from '../services/notify.service.js';

const ok = (res, data, message, status = 200, extra = {}) => res.status(status).json({ success: true, message, data, ...extra });
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const listCars = asyncHandler(async (req, res) => {
  const q = req.query;
  const filter = {};
  if (q.search) {
    const re = new RegExp(escRe(q.search), 'i');
    filter.$or = ['brand', 'model', 'category', 'location', 'fuelType', 'transmission'].map((f) => ({ [f]: re }));
  }
  if (q.location) filter.location = new RegExp(escRe(q.location), 'i');
  if (q.category) filter.category = new RegExp(`^${escRe(q.category)}$`, 'i');
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    filter.pricePerDay = {};
    if (q.minPrice !== undefined) filter.pricePerDay.$gte = q.minPrice;
    if (q.maxPrice !== undefined) filter.pricePerDay.$lte = q.maxPrice;
  }
  const sort = { 'price-asc': { pricePerDay: 1 }, 'price-desc': { pricePerDay: -1 }, rating: { rating: -1 }, default: { availability: -1, sortOrder: 1 } }[q.sortBy];
  const [cars, total] = await Promise.all([
    Car.find(filter).sort(sort).skip((q.page - 1) * q.limit).limit(q.limit),
    Car.countDocuments(filter),
  ]);
  ok(res, { cars: cars.map((c) => c.toPublic()) }, undefined, 200, { meta: { total, page: q.page, limit: q.limit } });
});

export const carMeta = asyncHandler(async (req, res) => {
  const [categories, locations] = await Promise.all([Car.distinct('category'), Car.distinct('location')]);
  ok(res, { categories: categories.sort(), locations: locations.sort() });
});

export const getCar = asyncHandler(async (req, res) => {
  const car = await Car.findById(req.params.id);
  if (!car) throw new AppError('Car not found.', 404);
  ok(res, { car: car.toPublic() });
});

export const createCar = asyncHandler(async (req, res) => {
  if (!req.file) throw new AppError('A car image is required.', 400);
  const image = await uploadBuffer(req.file.buffer, 'driveease/cars', req.file.mimetype);
  try {
    const car = await Car.create({ ...req.body, image, owner: req.user._id, sortOrder: -Date.now(), rating: 4.5, reviewCount: 0, availability: req.body.availability ?? true });
    await notifyStaff('manage_cars', { type: 'car_added', title: `Car added: ${car.brand} ${car.model}`, body: `${car.location} · ₹${car.pricePerDay}/day`, link: `/owner/manage-cars?car=${car._id}` });
    ok(res, { car: car.toPublic() }, 'Car added successfully.', 201);
  } catch (e) { await deleteImage(image.publicId); throw e; }
});

/** Owners can only manage cars they own. Staff admins act for the business and are governed by their permissions. */
const canManageCar = (user, car) => user.role !== 'owner' || String(car.owner) === String(user._id);

export const updateCar = asyncHandler(async (req, res) => {
  const car = await Car.findById(req.params.id);
  if (!car) throw new AppError('Car not found.', 404);
  if (!canManageCar(req.user, car)) throw new AppError('You can only manage cars in your own fleet.', 403);
  let newImage;
  if (req.file) newImage = await uploadBuffer(req.file.buffer, 'driveease/cars', req.file.mimetype);
  Object.assign(car, req.body);
  const oldPublicId = car.image?.publicId;
  if (newImage) car.image = newImage;
  try { await car.save(); } catch (e) { if (newImage) await deleteImage(newImage.publicId); throw e; }
  if (newImage) await deleteImage(oldPublicId);
  await notifyStaff('manage_cars', { type: 'car_updated', title: `Car updated: ${car.brand} ${car.model}`, body: 'Details or photo changed.', link: `/owner/manage-cars?car=${car._id}` });
  ok(res, { car: car.toPublic() }, 'Car updated.');
});

export const toggleAvailability = asyncHandler(async (req, res) => {
  const car = await Car.findById(req.params.id);
  if (car && !canManageCar(req.user, car)) throw new AppError('You can only manage cars in your own fleet.', 403);
  if (!car) throw new AppError('Car not found.', 404);
  car.availability = !car.availability;
  await car.save();
  ok(res, { car: car.toPublic() }, `Car marked ${car.availability ? 'available' : 'unavailable'}.`);
});

export const deleteCar = asyncHandler(async (req, res) => {
  const car = await Car.findById(req.params.id);
  if (car && !canManageCar(req.user, car)) throw new AppError('You can only manage cars in your own fleet.', 403);
  if (!car) throw new AppError('Car not found.', 404);
  const open = await Booking.countDocuments({ car: car._id, status: { $in: ['pending', 'confirmed', 'active'] } });
  if (open) throw new AppError(`This car has ${open} open booking(s). Complete or cancel them before deleting it.`, 409);
  await deleteImage(car.image?.publicId);
  await car.deleteOne();
  ok(res, null, 'Car deleted.');
});
