/* SAFE TEST for the Edit group feature. Uses a SEPARATE scratch database
   ("manikya_edit_test") on the same server, creates fake groups, tests, then deletes that
   scratch database. Your real data is never read or written.
   Run from the backend folder:  node scripts/test-group-edit.mjs */
import "dotenv/config";
import dns from "dns";
import mongoose from "mongoose";
import Group from "../models/Group.js";
import Bid from "../models/Bid.js";
import Advance from "../models/Advance.js";
import SpinSession from "../models/SpinSession.js";
import CallFollowUp from "../models/CallFollowUp.js";
import PaymentNotice from "../models/PaymentNotice.js";
import Vacancy from "../models/Vacancy.js";
import VacancyRequest from "../models/VacancyRequest.js";
import SpinAnnouncement from "../models/SpinAnnouncement.js";
import WinnerHistory from "../models/WinnerHistory.js";
import ReminderSent from "../models/ReminderSent.js";
import AnnouncementLog from "../models/AnnouncementLog.js";
import { getGroupEditInfo, editGroup } from "../controllers/groupEditController.js";

dns.setServers(["8.8.8.8", "8.8.4.4"]); // same as config/db.js (your network refuses the Atlas SRV lookup otherwise)
const SCRATCH = "manikya_edit_test";
const uri = process.env.MONGO_URI || process.env.MONGODB_URI || process.env.LOCAL_MONGO_URI || "mongodb://127.0.0.1:27017/manikya";
await mongoose.connect(uri, { dbName: SCRATCH, serverSelectionTimeoutMS: 30000 });
if (mongoose.connection.name !== SCRATCH) { console.error("Not on the scratch database, stopping."); process.exit(1); }
await mongoose.connection.dropDatabase();

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + extra}`); };
const call = async (fn, params, body = {}) => {
  const out = { code: 200, body: undefined };
  const res = { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
  const log = console.log; console.log = () => {}; const err = console.error; console.error = () => {};
  try { await fn({ params, body, query: {} }, res); } finally { console.log = log; console.error = err; }
  return out;
};
const raw = (Model, doc) => Model.collection.insertOne(doc);

const mk = (n) => ({ index: n, amount: null, payments: [] });
const g1 = await Group.create({
  groupId: "T-100", chitId: "TC1", totalCollections: 3,
  members: [
    { memberId: "u1", groupMemberId: "M1", collections: [{ index: 1, payments: [{ amount: 100 }] }, mk(2), mk(3)] },
    { memberId: "u2", groupMemberId: "M2", collections: [mk(1), mk(2), mk(3)] },
  ],
  collectionPlans: [{ monthIndex: 1, dividend: 0 }],
});
await Group.create({ groupId: "T-200", chitId: "TC1", totalCollections: 2, members: [] });
for (const [M, d] of [
  [Bid, { groupId: "T-100", chitId: "TC1", memberId: "u1", groupMemberId: "M1" }],
  [Advance, { userid: "u1", groupId: "T-100", groupMemberId: "M1", amount: 1, remaining: 1, afterMonth: 1, applied: [{ monthIndex: 1, amount: 1 }] }],
  [SpinSession, { groupId: "T-100", auctionNumber: 1 }],
  [CallFollowUp, { groupId: "T-100", groupMemberId: "M1" }],
  [PaymentNotice, { groupId: "T-100" }],
  [Vacancy, { chitId: "TC1", groupId: "T-100" }],
  [VacancyRequest, { chitId: "TC1", groupId: "T-100" }],
  [SpinAnnouncement, { groupCode: "T-100" }],
  [WinnerHistory, { groupId: g1._id, groupCode: "T-100", auctionNo: 1 }],
  [ReminderSent, { memberId: "u1", items: [{ groupId: "T-100" }, { groupId: "OTHER" }] }],
  [AnnouncementLog, { groups: ["T-100", "OTHER"] }],
  [Bid, { groupId: "T-200", chitId: "TC1", memberId: "u9", groupMemberId: "M9" }], // another group: must stay untouched
]) await raw(M, d);

// 1 info
let r = await call(getGroupEditInfo, { groupId: "T-100" });
check("info: minMonths is 1", r.body?.minMonths === 1, JSON.stringify(r.body));
check("info: counts linked records (>= 11)", r.body?.usageTotal >= 11, JSON.stringify(r.body));

// 2 months up
r = await call(editGroup, { groupId: "T-100" }, { totalCollections: 5 });
let g = await Group.findOne({ groupId: "T-100" });
check("months 3 -> 5 ok", r.code === 200 && g.totalCollections === 5, JSON.stringify(r.body));
check("every member now has 5 months", g.members.every((m) => m.collections.length === 5));
check("new months are empty with defaults", g.members[0].collections[4].payments.length === 0 && g.members[0].collections[4].penaltyWaived === false);
check("old payment still there", g.members[0].collections[0].payments[0].amount === 100);

// 3 months down below use
await Group.updateOne({ groupId: "T-100" }, { $push: { "members.0.collections.1.payments": { amount: 50 } } });
r = await call(getGroupEditInfo, { groupId: "T-100" });
check("info: minMonths is 2 after a month-2 payment", r.body?.minMonths === 2, JSON.stringify(r.body));
r = await call(editGroup, { groupId: "T-100" }, { totalCollections: 1 });
check("months below used -> refused (400)", r.code === 400, JSON.stringify(r));
g = await Group.findOne({ groupId: "T-100" });
check("nothing changed after refusal", g.totalCollections === 5 && g.members[0].collections.length === 5);
r = await call(editGroup, { groupId: "T-100" }, { totalCollections: 2 });
g = await Group.findOne({ groupId: "T-100" });
check("months 5 -> 2 ok, payments kept", r.code === 200 && g.members[0].collections.length === 2 && g.members[0].collections[1].payments[0].amount === 50, JSON.stringify(r.body));

// 4 bad input
for (const bad of ["", "a/b", "x".repeat(41)]) {
  r = await call(editGroup, { groupId: "T-100" }, { newGroupId: bad });
  check(`bad Group ID refused (${JSON.stringify(bad).slice(0, 12)})`, r.code === 400, JSON.stringify(r));
}
r = await call(editGroup, { groupId: "T-100" }, { totalCollections: 2.5 });
check("months 2.5 refused", r.code === 400);
r = await call(editGroup, { groupId: "T-100" }, {});
check("nothing to change -> 400", r.code === 400);
r = await call(editGroup, { groupId: "NOPE" }, { totalCollections: 4 });
check("unknown group -> 404", r.code === 404);

// 5 rename clashes
r = await call(editGroup, { groupId: "T-100" }, { newGroupId: "T-200" });
check("rename to existing group -> 409", r.code === 409, JSON.stringify(r));
await raw(Bid, { groupId: "LEFT", chitId: "TC1", memberId: "u8", groupMemberId: "M8" });
r = await call(editGroup, { groupId: "T-100" }, { newGroupId: "LEFT" });
check("rename to an ID still in old records -> 409", r.code === 409, JSON.stringify(r));

// 6 rename (and months at the same time)
r = await call(editGroup, { groupId: "T-100" }, { newGroupId: "T-100B", totalCollections: 4 });
check("rename + months ok", r.code === 200, JSON.stringify(r));
g = await Group.findOne({ groupId: "T-100B" });
check("group has new ID and 4 months", !!g && g.totalCollections === 4 && g.members[0].collections.length === 4);
check("old ID gone from groups", !(await Group.exists({ groupId: "T-100" })));
for (const [label, M, f] of [["Bid", Bid, "groupId"], ["Advance", Advance, "groupId"], ["SpinSession", SpinSession, "groupId"], ["CallFollowUp", CallFollowUp, "groupId"], ["PaymentNotice", PaymentNotice, "groupId"], ["Vacancy", Vacancy, "groupId"], ["VacancyRequest", VacancyRequest, "groupId"], ["SpinAnnouncement", SpinAnnouncement, "groupCode"], ["WinnerHistory", WinnerHistory, "groupCode"]]) {
  check(`${label}: moved to new ID`, (await M.countDocuments({ [f]: "T-100B" })) >= 1 && (await M.countDocuments({ [f]: "T-100" })) === 0);
}
const rem = await ReminderSent.findOne({});
check("ReminderSent: only the matching line renamed", rem.items[0].groupId === "T-100B" && rem.items[1].groupId === "OTHER");
const ann = await AnnouncementLog.findOne({});
check("AnnouncementLog: only the matching name renamed", ann.groups[0] === "T-100B" && ann.groups[1] === "OTHER");
check("other group's bid untouched", (await Bid.countDocuments({ groupId: "T-200" })) === 1);
check("winner still points to the same group", !!(await WinnerHistory.findOne({ groupId: g1._id })));

await mongoose.connection.dropDatabase();
await mongoose.disconnect();
console.log(`\n${fail === 0 ? "ALL TESTS PASSED" : fail + " TEST(S) FAILED. Do NOT deploy. Send me the FAIL lines."}  (${pass} passed, ${fail} failed)`);
process.exit(fail === 0 ? 0 : 2);
