import express from "express";
import {
  getPantryItems,
  addPantryItem,
  deletePantryItem,
  clearPantry,
} from "../Controllers/PantryController.js";
import { requireSignin } from "../Middlewares/AuthMiddlewares.js";

const router = express.Router();

router.get("/", requireSignin, getPantryItems);
router.post("/", requireSignin, addPantryItem);
router.delete("/", requireSignin, clearPantry);
router.delete("/:id", requireSignin, deletePantryItem);

export default router;
