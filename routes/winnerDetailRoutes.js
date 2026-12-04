import express from "express";
import {
  createEntry,
  deleteEntry,
  listEntries,
  listSeats,
  resetMemberAmount,
  setMemberAmount,
  updateEntry,
} from "../controllers/winnerDetailController.js";

const router = express.Router();

router.get("/", listEntries);
router.get("/seats", listSeats);
router.post("/", createEntry);
router.put("/:id", updateEntry);
router.delete("/:id", deleteEntry);
router.put("/:id/member", setMemberAmount);
router.delete("/:id/member/:groupMemberId", resetMemberAmount);

export default router;
