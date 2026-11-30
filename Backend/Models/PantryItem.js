import mongoose from "mongoose";

const pantryItemSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    name: {
      type: String,
      required: [true, "Item name is required"],
      trim: true,
      maxlength: [100, "Item name cannot exceed 100 characters"],
    },

    brand: {
      type: String,
      trim: true,
      maxlength: [100, "Brand cannot exceed 100 characters"],
      default: "",
    },

    barcode: {
      type: String,
      trim: true,
      maxlength: [32, "Barcode too long"],
      default: "",
    },

    source: {
      type: String,
      enum: ["manual", "scan"],
      default: "manual",
    },
  },
  { timestamps: true }
);

export default mongoose.model("PantryItem", pantryItemSchema);
