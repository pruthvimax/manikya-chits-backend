import Group from "../models/Group.js";
import WinnerHistory from "../models/WinnerHistory.js";
import { prettySpinDate, prettySpinTime } from "../realtime/spinAnnounce.js";
import { memberGroupLabel } from "../utils/memberGroupLabel.js";

/*
  Member "Auction winner history".
  GET /api/winner-history/:userid
  Shows ONLY what the admin typed in "Auction Winner Detail" (nothing is
  filled automatically). Every member of the group sees the common amounts;
  if the admin set a different amount for this member's Group Member ID,
  that one is shown instead. No names and no Group ID (the label follows
  the admin Group ID switch).
*/
const toMs = (d, t) => {
  const [dd, mm, yy] = String(d || "").split("-").map(Number);
  const [h, m] = String(t || "").split(":").map(Number);
  return new Date(yy || 0, (mm || 1) - 1, dd || 1, h || 0, m || 0).getTime();
};

export const getWinnerHistory = async (req, res) => {
  try {
    const userid = String(req.params.userid || "").trim();
    if (!userid) return res.status(400).json({ success: false, message: "userid required" });

    const groups = await Group.find({ "members.memberId": userid }).lean();
    const items = [];

    for (const g of groups) {
      const label = groups.length > 1 ? await memberGroupLabel(g.groupId, g.chitId) : "";
      const mySeats = new Set(
        (g.members || []).filter((m) => String(m.memberId) === userid).map((m) => String(m.groupMemberId))
      );

      const rows = await WinnerHistory.find({ groupId: g._id }).lean();
      for (const r of rows) {
        const mine = (r.overrides || []).find((o) => mySeats.has(String(o.groupMemberId)));
        items.push({
          id: String(r._id),
          ms: toMs(r.auctionDate, r.auctionTime),
          dateText: `${prettySpinDate(r.auctionDate)}, ${prettySpinTime(r.auctionTime)}`,
          auctionNo: r.auctionNo || 0,
          bidAmount: mine ? mine.bidAmount : r.bidAmount,
          prizedAmount: mine ? mine.prizedAmount : r.prizedAmount,
          winnerTicket: r.winnerTicket || "",
          groupLabel: label,
        });
      }
    }

    items.sort((a, b) => b.ms - a.ms);
    return res.json({ success: true, items });
  } catch (err) {
    console.error("WINNER HISTORY ERROR:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
