/* SAFE TEST for the advance (extra amount) fix. Uses a SEPARATE scratch database
   ("manikya_adv_test"), then deletes it. Your real data is never read or written.
   Run from the backend folder:  node scripts/test-advance-retry.mjs */
import "dotenv/config";
import dns from "dns";
import mongoose from "mongoose";
import Group from "../models/Group.js";
import Advance from "../models/Advance.js";
import { createAdvance, checkAdvanceRef } from "../controllers/advanceController.js";

dns.setServers(["8.8.8.8", "8.8.4.4"]); // same as config/db.js (your network refuses the Atlas SRV lookup otherwise)
const SCRATCH = "manikya_adv_test";
const uri = process.env.MONGO_URI || process.env.MONGODB_URI || process.env.LOCAL_MONGO_URI || "mongodb://127.0.0.1:27017/manikya";
await mongoose.connect(uri, { dbName: SCRATCH, serverSelectionTimeoutMS: 30000 });
if (mongoose.connection.name !== SCRATCH) { console.error("Not on the scratch database, stopping."); process.exit(1); }
await mongoose.connection.dropDatabase();

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + extra}`); };
const call = async (fn, body = {}, query = {}) => {
  const out = { code: 200, body: undefined };
  const res = { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
  const log = console.log, err = console.error; console.log = () => {}; console.error = () => {};
  try { await fn({ body, query, params: {} }, res); } finally { console.log = log; console.error = err; }
  return out;
};

await Group.create({
  groupId: "T-ADV", chitId: "TC1", totalCollections: 3,
  members: [{ memberId: "u1", groupMemberId: "M1", collections: [1, 2, 3].map((i) => ({ index: i, installmentAmount: 1000, payments: [] })) }],
  collectionPlans: [1, 2, 3].map((i) => ({ monthIndex: i, installmentAmount: 1000, dividend: 0 })),
});
const base = { groupId: "T-ADV", groupMemberId: "M1", monthIndex: 1, amount: 500, paymentMode: "Cash", employeeId: "E1", employeeName: "Emp" };

let r = await call(createAdvance, { ...base, clientRef: "R1" });
check("advance saved (201)", r.code === 201 && r.body?.success === true, JSON.stringify(r));
check("one advance in the database", (await Advance.countDocuments({})) === 1);

r = await call(createAdvance, { ...base, clientRef: "R1" });
check("same request sent again -> 201 duplicate, NOT added twice", r.code === 201 && r.body?.duplicate === true && (await Advance.countDocuments({})) === 1, JSON.stringify(r));

r = await call(checkAdvanceRef, {}, { clientRef: "R1" });
check("check: saved request -> exists true", r.body?.exists === true, JSON.stringify(r));
r = await call(checkAdvanceRef, {}, { clientRef: "NOPE" });
check("check: unknown request -> exists false", r.body?.exists === false, JSON.stringify(r));
r = await call(checkAdvanceRef, {}, {});
check("check: missing reference -> 400", r.code === 400);

r = await call(createAdvance, { ...base, amount: 300 });
check("old app (no clientRef) still works", r.code === 201 && (await Advance.countDocuments({})) === 2, JSON.stringify(r));

// a failure AFTER the advance is saved must not be reported as "not saved"
const realUpdate = Group.updateOne;
Group.updateOne = async () => { throw new Error("simulated database problem"); };
r = await call(createAdvance, { ...base, amount: 200, clientRef: "R2" });
Group.updateOne = realUpdate;
check("problem while adding to a month -> still 201 (money is saved)", r.code === 201 && r.body?.success === true, JSON.stringify(r));
const saved = await Advance.findOne({ clientRef: "R2" }).lean();
check("that advance exists and is still waiting", !!saved && saved.remaining === 200, JSON.stringify(saved));

r = await call(createAdvance, { ...base, groupMemberId: "NOPE" });
check("wrong seat -> 404 and nothing saved", r.code === 404 && (await Advance.countDocuments({})) === 3, JSON.stringify(r));

await mongoose.connection.dropDatabase();
await mongoose.disconnect();
console.log(`\n${fail === 0 ? "ALL TESTS PASSED" : fail + " TEST(S) FAILED. Do NOT deploy. Send me the FAIL lines."}  (${pass} passed, ${fail} failed)`);
process.exit(fail === 0 ? 0 : 2);
