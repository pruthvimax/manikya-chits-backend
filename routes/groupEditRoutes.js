import express from "express";
import { getGroupEditInfo, editGroup } from "../controllers/groupEditController.js";

const router = express.Router();
router.get("/:groupId/info", getGroupEditInfo);
router.put("/:groupId", editGroup);
export default router;
