import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String, // ✅ FIXED
      required: true,
      unique: true,
      lowercase: true,
    },
    password: {
      type: String, // ✅ FIXED
      required: true,
    },
    role: {
      type: String,
      enum: ["admin", "user"],
      default: "user",
    },
    // Food allergies the AI must avoid when suggesting food
    allergies: {
      type: [String],
      default: [],
    },

  },
  { timestamps: true }
);

export default mongoose.model("User", userSchema);