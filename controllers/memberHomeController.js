/* ================= MEMBER HOME TOTALS (one call) =================
   NEW, read-only. Gives the same four Home numbers the app builds today by calling
   account-copy once per chit:
     numberOfChits  = seats of this member (same as /groups/my-chits)
     totalInvested  = every payment of those seats except DIVIDEND rows (penalty included)
     dividendEarned = the member's dividend of every month (same rule as account-copy)
     totalSavings   = totalInvested + dividendEarned
   Nothing is changed or saved. The app falls back to its old way if this call fails. */
import { loadMyGroups } from "./groupController.js";
import { memberDividend } from "../utils/memberDividend.js";

const r2 = (n) => Math.round(n * 100) / 100;

export const getMemberHomeSummary = async (req, res) => {
  try {
    const userid = String(req.params.userid);
    const groups = await loadMyGroups(userid);

    let numberOfChits = 0;
    let totalInvested = 0;
    let dividendEarned = 0;

    for (const group of groups || []) {
      const seats = (group.members || []).filter((m) => m.memberId === userid);
      for (const seat of seats) {
        if (!seat || !seat.collections) continue;
        numberOfChits++;
        for (const c of seat.collections) {
          const plan = (group.collectionPlans || []).find((p) => p.monthIndex === c.index);
          dividendEarned += memberDividend(c, plan);
          for (const p of c.payments || []) {
            if (p.paymentType !== "DIVIDEND") totalInvested += p.amount || 0;
          }
        }
      }
    }

    totalInvested = r2(totalInvested);
    dividendEarned = r2(dividendEarned);
    res.json({
      success: true,
      numberOfChits,
      totalInvested,
      dividendEarned,
      totalSavings: r2(totalInvested + dividendEarned),
    });
  } catch (err) {
    console.error("❌ member home summary:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};
