import express from "express";
import { getMemberHomeSummary } from "../controllers/memberHomeController.js";

const router = express.Router();
router.get("/:userid/summary", getMemberHomeSummary);
export default router;
