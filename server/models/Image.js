import mongoose from 'mongoose';

const imageSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
    fileId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      unique: true,
      index: true,
    },
  },
  { timestamps: true }
);

imageSchema.index({ createdAt: -1 });

export const Image = mongoose.model('Image', imageSchema);
