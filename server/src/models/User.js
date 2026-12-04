import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

export const ROLES = ['user', 'owner', 'admin'];
export const PERMISSIONS = ['manage_bookings', 'manage_cars', 'manage_users', 'view_reports', 'manage_contacts'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    phone: { type: String, trim: true, default: '' },
    avatar: { url: { type: String, default: '' }, publicId: { type: String, default: '' } },
    role: { type: String, enum: ROLES, default: 'user', index: true },
    permissions: { type: [String], enum: PERMISSIONS, default: [] }, // staff admins only
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    businessName: { type: String, trim: true, default: '' }, // owners only
    passwordChangedAt: Date,
    resetTokenHash: { type: String, select: false },
    resetTokenExpires: { type: Date, select: false },
  },
  { timestamps: true }
);

userSchema.pre('save', async function hash(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  if (!this.isNew) this.passwordChangedAt = new Date(Date.now() - 1000);
  next();
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

/** Public shape sent to the frontend (keeps the field names the existing UI expects). */
userSchema.methods.toPublic = function toPublic() {
  return {
    id: this._id.toString(),
    name: this.name,
    email: this.email,
    phone: this.phone,
    avatar: this.avatar?.url || '',
    role: this.role,
    permissions: this.permissions,
    status: this.status,
    businessName: this.businessName,
    joinedDate: this.createdAt?.toISOString().slice(0, 10),
    addedAt: this.createdAt?.toISOString().slice(0, 10),
  };
};

export const User = mongoose.model('User', userSchema);
