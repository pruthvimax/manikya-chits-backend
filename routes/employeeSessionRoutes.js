import express from "express";
import Employee from "../models/Employee.js";

const router = express.Router();

/* GET /api/employee-session/check?emp_id=..&token=..
   valid = true  when no session is recorded yet (old logins) or the token is the newest one.
   valid = false when the employee logged in again on another phone since. */
router.get("/check", async (req, res) => {
  try {
    const empId = String(req.query.emp_id || "").trim();
    const token = String(req.query.token || "");
    if (!empId) return res.status(400).json({ message: "emp_id required" });

    const emp = await Employee.findOne({ emp_id: empId }).select("sessionToken sessionAt").lean();
    if (!emp) return res.json({ valid: true }); // never log out because of a lookup problem
    const server = emp.sessionToken || "";
    const valid = !server || server === token;
    return res.json({ valid, at: valid ? null : emp.sessionAt || null });
  } catch (err) {
    console.error("EMPLOYEE SESSION CHECK ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

export default router;
