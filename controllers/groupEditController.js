/* ================= ADMIN: EDIT A GROUP (Group ID + Total months) =================
   NEW file. Nothing existing was changed except one app.use line in index.js.
   - Group ID rename: the new ID must be free everywhere, then EVERY place that stores the
     old group code is updated together (one transaction; if the database cannot do
     transactions it updates one by one and puts everything back if any step fails).
   - Total months: cannot go below the months already used (plans, payments, auctions,
     winners, advances). Going up adds empty months for every member (same as adding a
     member does). Going down only removes months nobody has used.
   Nothing is deleted except the unused months removed on a decrease. */
import mongoose from "mongoose";
import Group from "../models/Group.js";
import Advance from "../models/Advance.js";
import Bid from "../models/Bid.js";
import CallFollowUp from "../models/CallFollowUp.js";
import PaymentNotice from "../models/PaymentNotice.js";
import SpinSession from "../models/SpinSession.js";
import Vacancy from "../models/Vacancy.js";
import VacancyRequest from "../models/VacancyRequest.js";
import SpinAnnouncement from "../models/SpinAnnouncement.js";
import WinnerHistory from "../models/WinnerHistory.js";
import ReminderSent from "../models/ReminderSent.js";
import AnnouncementLog from "../models/AnnouncementLog.js";

/* [label, Model, field that holds the group code as text]
   (Notification and WinnerHistory.groupId point to the group by its internal id, so a
    rename does not touch them.) */
const CODE_FIELDS = [
  ["advances", Advance, "groupId"],
  ["bids", Bid, "groupId"],
  ["callFollowUps", CallFollowUp, "groupId"],
  ["paymentNotices", PaymentNotice, "groupId"],
  ["spinSessions", SpinSession, "groupId"],
  ["vacancies", Vacancy, "groupId"],
  ["vacancyRequests", VacancyRequest, "groupId"],
  ["spinAnnouncements", SpinAnnouncement, "groupCode"],
  ["winnerHistory", WinnerHistory, "groupCode"],
];

const countUsage = async (code) => {
  const usage = {};
  for (const [label, Model, field] of CODE_FIELDS) {
    usage[label] = await Model.countDocuments({ [field]: code });
  }
  usage.reminders = await ReminderSent.countDocuments({ "items.groupId": code });
  usage.announcements = await AnnouncementLog.countDocuments({ groups: code });
  return usage;
};

const total = (usage) => Object.values(usage).reduce((s, n) => s + n, 0);

/* the highest month number that already has something in it */
const monthsInUse = async (group) => {
  const used = [0];
  for (const p of group.collectionPlans || []) used.push(Number(p.monthIndex) || 0);
  for (const m of group.members || []) {
    for (const c of m.collections || []) {
      if (c.payments && c.payments.length > 0) used.push(Number(c.index) || 0);
    }
  }
  const [spins, wins, advances] = await Promise.all([
    SpinSession.find({ groupId: group.groupId }).select("auctionNumber").lean(),
    WinnerHistory.find({ groupId: group._id }).select("auctionNo").lean(),
    Advance.find({ groupId: group.groupId }).select("afterMonth applied").lean(),
  ]);
  spins.forEach((s) => used.push(Number(s.auctionNumber) || 0));
  wins.forEach((w) => used.push(Number(w.auctionNo) || 0));
  advances.forEach((a) => {
    used.push(Number(a.afterMonth) || 0);
    (a.applied || []).forEach((x) => used.push(Number(x.monthIndex) || 0));
  });
  return Math.max(1, ...used);
};

export const getGroupEditInfo = async (req, res) => {
  try {
    const group = await Group.findOne({ groupId: req.params.groupId });
    if (!group) return res.status(404).json({ message: "Group not found" });
    const usage = await countUsage(group.groupId);
    res.json({
      groupId: group.groupId,
      chitId: group.chitId,
      totalCollections: group.totalCollections,
      minMonths: await monthsInUse(group),
      members: (group.members || []).length,
      usage,
      usageTotal: total(usage),
    });
  } catch (err) {
    console.error("❌ group edit info:", err);
    res.status(500).json({ message: "Server error" });
  }
};

const noTransactions = (e) =>
  /replica set|Transaction numbers|not supported/i.test(String(e?.message || "")) || e?.code === 20;

export const editGroup = async (req, res) => {
  try {
    const oldCode = req.params.groupId;
    const group = await Group.findOne({ groupId: oldCode });
    if (!group) return res.status(404).json({ message: "Group not found" });

    const wantCode =
      req.body.newGroupId === undefined ? oldCode : String(req.body.newGroupId).trim();
    const wantMonths =
      req.body.totalCollections === undefined
        ? group.totalCollections
        : Number(req.body.totalCollections);

    const renaming = wantCode !== oldCode;
    const resizing = wantMonths !== group.totalCollections;
    if (!renaming && !resizing) return res.status(400).json({ message: "Nothing to change" });

    /* ---- checks (nothing is written until all pass) ---- */
    if (!wantCode || wantCode.length > 40 || /[\/\\?#%]/.test(wantCode))
      return res.status(400).json({ message: "Group ID is not valid (1-40 characters, no / \\ ? # %)" });

    if (!Number.isInteger(wantMonths) || wantMonths < 1 || wantMonths > 200)
      return res.status(400).json({ message: "Total months must be a whole number from 1 to 200" });

    if (resizing) {
      const min = await monthsInUse(group);
      if (wantMonths < min)
        return res
          .status(400)
          .json({ message: `Total months cannot be less than ${min} (months already in use)` });
    }

    if (renaming) {
      if (await Group.exists({ groupId: wantCode }))
        return res.status(409).json({ message: `Group ID "${wantCode}" already exists` });
      const leftovers = await countUsage(wantCode);
      if (total(leftovers) > 0)
        return res.status(409).json({
          message: `Group ID "${wantCode}" is still used in old records, choose another ID`,
        });
    }

    /* ---- change the group itself in memory ---- */
    if (resizing) {
      const old = group.totalCollections;
      for (const m of group.members) {
        if (wantMonths > old) {
          for (let i = old + 1; i <= wantMonths; i++) {
            m.collections.push({ index: i, amount: null, payments: [] });
          }
        } else {
          m.collections = m.collections.filter((c) => c.index <= wantMonths);
        }
      }
      group.totalCollections = wantMonths;
    }
    if (renaming) group.groupId = wantCode;

    /* ---- write it ---- */
    const renameAll = async (from, to, opts) => {
      const done = [];
      try {
        for (const [label, Model, field] of CODE_FIELDS) {
          await Model.updateMany({ [field]: from }, { $set: { [field]: to } }, { ...opts, timestamps: false });
          done.push(["plain", Model, field]);
        }
        await ReminderSent.updateMany(
          { "items.groupId": from },
          { $set: { "items.$[i].groupId": to } },
          { ...opts, arrayFilters: [{ "i.groupId": from }] }
        );
        done.push(["reminder"]);
        await AnnouncementLog.updateMany(
          { groups: from },
          { $set: { "groups.$[g]": to } },
          { ...opts, arrayFilters: [{ g: from }], timestamps: false }
        );
        done.push(["announce"]);
      } catch (e) {
        e.done = done;
        throw e;
      }
    };

    const revertAll = async (from, to, done) => {
      for (const step of done.reverse()) {
        try {
          if (step[0] === "plain")
            await step[1].updateMany({ [step[2]]: to }, { $set: { [step[2]]: from } }, { timestamps: false });
          else if (step[0] === "reminder")
            await ReminderSent.updateMany(
              { "items.groupId": to },
              { $set: { "items.$[i].groupId": from } },
              { arrayFilters: [{ "i.groupId": to }] }
            );
          else
            await AnnouncementLog.updateMany(
              { groups: to },
              { $set: { "groups.$[g]": from } },
              { arrayFilters: [{ g: to }], timestamps: false }
            );
        } catch (e) {
          console.error("⚠️ group edit revert step failed:", e.message);
        }
      }
    };

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        if (renaming) await renameAll(oldCode, wantCode, { session });
        await group.save({ session });
      });
    } catch (e) {
      if (!noTransactions(e)) throw e;
      // database without transactions: one by one, everything put back if a step fails
      let done = [];
      try {
        if (renaming) await renameAll(oldCode, wantCode, {});
      } catch (e2) {
        await revertAll(oldCode, wantCode, e2.done || []);
        throw e2;
      }
      done = renaming ? ["renamed"] : [];
      try {
        await group.save();
      } catch (e3) {
        if (done.length) {
          // the group did not save, so put the renamed records back
          await renameAll(wantCode, oldCode, {}).catch((x) => console.error("⚠️ revert failed:", x.message));
        }
        throw e3;
      }
    } finally {
      session.endSession();
    }

    console.log(`✏️ group edited: ${oldCode} -> ${wantCode}, months ${wantMonths}`);
    res.json({
      message: "Group updated",
      groupId: group.groupId,
      chitId: group.chitId,
      totalCollections: group.totalCollections,
    });
  } catch (err) {
    console.error("❌ group edit:", err);
    const busy = err?.name === "VersionError";
    res.status(busy ? 409 : 500).json({
      message: busy ? "The group changed while saving, please try again" : "Server error, nothing was changed",
    });
  }
};
