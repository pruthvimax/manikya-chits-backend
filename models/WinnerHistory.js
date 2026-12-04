import mongoose from "mongoose";

/* =========================================================
   AUCTION WINNER HISTORY (entered by the admin by hand)
   One row of the member's "Auction winner history" page.
   Common values are shown to every member of the group; `overrides`
   lets the admin show a different bid / prized amount to one member
   (matched by groupMemberId, e.g. M01).
========================================================= */
const winnerHistorySchema = new mongoose.Schema(
  {
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "Group", required: true, index: true },
    groupCode: { type: String, default: "" },

    auctionDate: { type: String, required: true }, // DD-MM-YYYY
    auctionTime: { type: String, required: true }, // HH:MM (24 hour)
    auctionNo: { type: Number, default: 0 },
    bidAmount: { type: Number, default: 0 },
    prizedAmount: { type: Number, default: 0 },
    winnerTicket: { type: String, default: "" }, // winner's Group Member ID

    overrides: {
      type: [
        {
          groupMemberId: { type: String, required: true },
          bidAmount: { type: Number, default: 0 },
          prizedAmount: { type: Number, default: 0 },
          _id: false,
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

export default mongoose.model("WinnerHistory", winnerHistorySchema);
