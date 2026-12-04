import express from "express";
import { getWinnerHistory } from "../controllers/winnerHistoryController.js";

const router = express.Router();
router.get("/:userid", getWinnerHistory);
export default router;
