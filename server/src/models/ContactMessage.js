import mongoose from 'mongoose';

const contactSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true },
    subject: { type: String, required: true, trim: true, maxlength: 150 },
    message: { type: String, required: true, trim: true, maxlength: 4000 },
    status: { type: String, enum: ['unread', 'read', 'replied'], default: 'unread' },
    seedKey: { type: String, unique: true, sparse: true }, // set only by demo seed data
  },
  { timestamps: true }
);

contactSchema.methods.toPublic = function toPublic() {
  const o = this.toObject();
  return {
    id: o._id.toString(), name: o.name, email: o.email, subject: o.subject,
    message: o.message, status: o.status, submittedAt: o.createdAt,
  };
};

export const ContactMessage = mongoose.model('ContactMessage', contactSchema);
