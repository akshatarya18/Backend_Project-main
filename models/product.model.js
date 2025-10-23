const mongoose = require("mongoose");

const productSchema = new mongoose.Schema(
  {
    productName: { type: String, required: true, trim: true },
    price: { type: Number, required: true, min: 0 },
    stock: { type: Number, required: true, default: 0, min: 0 },
    barcode: { type: String, unique: true, sparse: true, trim: true },
    category: { type: String, trim: true },
    description: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

productSchema.index({ barcode: 1 });
productSchema.index({ productName: 1 });

module.exports = mongoose.model("Product", productSchema);
