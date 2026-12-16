import express from "express";
import Member from "../models/Member.js";

const router = express.Router();

/* GET /api/member-session/check?userid=..&token=..
   valid = true  when the member has no session recorded yet (old logins) or the token is the newest one.
   valid = false when the member logged in again on another phone since. */
router.get("/check", async (req, res) => {
  try {
    const userid = String(req.query.userid || "").trim();
    const token = String(req.query.token || "");
    if (!userid) return res.status(400).json({ message: "userid required" });

    const member = await Member.findOne({ userid }).select("sessionToken lastLogin").lean();
    if (!member) return res.json({ valid: true }); // never log out because of a lookup problem
    const server = member.sessionToken || "";
    const valid = !server || server === token;
    return res.json({ valid, at: valid ? null : member.lastLogin || null });
  } catch (err) {
    console.error("SESSION CHECK ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

export default router;
