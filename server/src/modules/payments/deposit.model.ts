import { InferSchemaType, Model, Schema, model, models } from 'mongoose';

const depositSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  requestId: { type: String, required: true },
  amountPaise: { type: Number, required: true, min: 100, max: 100000000 },
}, { timestamps: { createdAt: true, updatedAt: false } });

depositSchema.index({ userId: 1, requestId: 1 }, { unique: true });
type Deposit = InferSchemaType<typeof depositSchema>;
export const DemoDeposit = (models['DemoDeposit'] as Model<Deposit> | undefined)
  ?? model('DemoDeposit', depositSchema);
