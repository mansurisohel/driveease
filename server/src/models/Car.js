import mongoose from 'mongoose';

const carSchema = new mongoose.Schema(
  {
    brand: { type: String, required: true, trim: true },
    model: { type: String, required: true, trim: true },
    year: { type: Number, required: true, min: 1990, max: 2100 },
    category: { type: String, required: true, trim: true, index: true },
    seatingCapacity: { type: Number, required: true, min: 1, max: 20 },
    fuelType: { type: String, required: true, trim: true },
    transmission: { type: String, required: true, trim: true },
    pricePerDay: { type: Number, required: true, min: 1 },
    pricePerHour: { type: Number, min: 1 },
    location: { type: String, required: true, trim: true, index: true },
    availability: { type: Boolean, default: true },
    rating: { type: Number, default: 4.5, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
    description: { type: String, trim: true, default: '' },
    features: { type: [String], default: [] },
    isPremium: { type: Boolean, default: false },
    image: {
      url: { type: String, default: '' }, // Cloudinary URL, or a /cars/*.png path for seeded cars
      publicId: { type: String, default: '' }, // empty for seeded (non-Cloudinary) images
    },
    sortOrder: { type: Number, default: 0 },
    legacyId: { type: String, index: true, sparse: true }, // id used by the old localStorage data
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reservationSeq: { type: Number, default: 0 }, // bumped inside every booking transaction; see booking.service reserveAndCreate
  },
  { timestamps: true }
);

carSchema.index({ brand: 'text', model: 'text', category: 'text', location: 'text' });

carSchema.methods.toPublic = function toPublic() {
  const o = this.toObject();
  return {
    id: this._id.toString(),
    brand: o.brand, model: o.model, year: o.year, category: o.category,
    seatingCapacity: o.seatingCapacity, fuelType: o.fuelType, transmission: o.transmission,
    pricePerDay: o.pricePerDay, pricePerHour: o.pricePerHour, location: o.location,
    availability: o.availability, rating: o.rating, reviewCount: o.reviewCount,
    description: o.description, features: o.features, isPremium: o.isPremium,
    image: o.image?.url || '',
    createdAt: o.createdAt,
  };
};

export const Car = mongoose.model('Car', carSchema);
