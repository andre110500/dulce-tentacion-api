const mongoose = require("mongoose");

const Schema = mongoose.Schema;

const DiscountSchema = new Schema({
  name: { type: String, required: true },
  value: { type: Number, required: true },
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: false },
  quantity: { type: Number, required: true },
  type: {
    type: String,
    enum: ["frozen-treat", "ice-cream", "add-on", "drink", "cigarette"],
    required: true,
  },
  imgUrl: { type: String, required: false },
  active: { type: Boolean, default: true },
});

module.exports = mongoose.model("Discount", DiscountSchema);
