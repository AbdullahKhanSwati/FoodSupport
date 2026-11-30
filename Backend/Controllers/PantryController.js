import PantryItem from "../Models/PantryItem.js";

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ================= GET PANTRY =================
export const getPantryItems = async (req, res) => {
  try {
    const items = await PantryItem.find({ userId: req.user.id }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      message: "Pantry fetched successfully",
      data: items,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Error fetching pantry",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

// ================= ADD PANTRY ITEM =================
export const addPantryItem = async (req, res) => {
  try {
    const userId = req.user.id;
    const name = (req.body.name || "").trim();
    const brand = (req.body.brand || "").trim();
    const barcode = (req.body.barcode || "").trim();
    const source = req.body.source === "scan" ? "scan" : "manual";

    if (!name) {
      return res.status(400).json({
        success: false,
        message: "Item name is required",
      });
    }

    const existing = await PantryItem.findOne({
      userId,
      name: { $regex: `^${escapeRegex(name)}$`, $options: "i" },
    });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: `${existing.name} is already in your pantry`,
      });
    }

    const item = await PantryItem.create({ userId, name, brand, barcode, source });

    return res.status(201).json({
      success: true,
      message: "Added to pantry",
      data: item,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.name === "ValidationError" ? error.message : "Error adding pantry item",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

// ================= DELETE PANTRY ITEM =================
export const deletePantryItem = async (req, res) => {
  try {
    const item = await PantryItem.findOne({ _id: req.params.id, userId: req.user.id });

    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Pantry item not found",
      });
    }

    await item.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Removed from pantry",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Error removing pantry item",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

// ================= CLEAR PANTRY =================
export const clearPantry = async (req, res) => {
  try {
    await PantryItem.deleteMany({ userId: req.user.id });

    return res.status(200).json({
      success: true,
      message: "Pantry cleared",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Error clearing pantry",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};
