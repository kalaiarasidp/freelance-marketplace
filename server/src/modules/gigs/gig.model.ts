import { Schema, model, models, Model, InferSchemaType } from 'mongoose';
import { ALLOWED_CATEGORIES } from '../../constants/skills';

const gigSchema = new Schema({
  freelancerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  seller: { type: String, required: true },
  title: { type: String, required: true },
  description: { type: String, required: true },
  category: { type: String, enum: ALLOWED_CATEGORIES, required: true },
  pricePaise: { type: Number, required: true, min: 100 },
  deliveryDays: { type: Number, required: true, min: 1 },
  active: { type: Boolean, default: true },
  revision: { type: Number, default: 1 },
  orderCount: { type: Number, default: 0 },
}, { timestamps: true });

gigSchema.index({ active: 1, createdAt: -1, _id: -1 });
gigSchema.index({ title: 'text', description: 'text', seller: 'text' });

type GigRecord = InferSchemaType<typeof gigSchema>;
export const Gig = (models['Gig'] as Model<GigRecord> | undefined) ?? model('Gig', gigSchema);
