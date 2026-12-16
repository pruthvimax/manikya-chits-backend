/* READ-ONLY check: the new one-call Home totals must match what the app calculates today
   (one account-copy call per chit). It never writes to the database.
   Usage (backend folder):  node scripts/compare-home-summary.mjs [userid ...] [--limit 30] [--all] */
import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import Group from "../models/Group.js";
import { getMyChits, getMyAccountCopy } from "../controllers/groupController.js";
import { getMemberHomeSummary } from "../controllers/memberHomeController.js";

const args = process.argv.slice(2);
const li = args.indexOf("--limit");
const limit = li >= 0 ? Number(args[li + 1]) : 30;
const all = args.includes("--all");
const given = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--limit");

const realLog = console.log;
const call = async (fn, req) => {
  const out = { code: 200, body: undefined };
  const res = { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
  console.log = () => {};
  const t0 = Date.now();
  try { await fn(req, res); } finally { console.log = realLog; }
  out.ms = Date.now() - t0;
  return out;
};

// the app's own formula (components/memberHome.tsx), step by step
const paid = (payments) => (!Array.isArray(payments) ? 0 : payments.filter((p) => p.paymentType !== "DIVIDEND").reduce((s, p) => s + (p.amount || 0), 0));

if (!(await connectDB())) { console.error("Cannot connect to MongoDB"); process.exit(1); }
let users = given;
if (users.length === 0) {
  const ids = await Group.distinct("members.memberId");
  users = ["7259591582", ...ids.filter((x) => x !== "7259591582")];
  if (!all) users = users.slice(0, limit);
}

let diffs = 0, oldMs = 0, newMs = 0;
const rows = [];
for (const userid of users) {
  process.env.FAST_MY_CHITS = "off"; // the old way, exactly as the app does it today
  const t0 = Date.now();
  const mc = await call(getMyChits, { params: { userid } });
  const chits = Array.isArray(mc.body) ? mc.body : [];
  let invested = 0, dividend = 0;
  for (const c of chits) {
    const ac = await call(getMyAccountCopy, { params: { userid, groupId: c.groupId }, query: { groupMemberId: c.groupMemberId || "" } });
    const ledger = Array.isArray(ac.body?.ledger) ? ac.body.ledger : [];
    invested += ledger.reduce((s, r) => s + paid(r.payments || []), 0);
    dividend += ledger.reduce((s, r) => s + (typeof r.dividend === "number" && isFinite(r.dividend) ? r.dividend : 0), 0);
  }
  const oldTime = Date.now() - t0;

  process.env.FAST_MY_CHITS = "on";
  const nw = await call(getMemberHomeSummary, { params: { userid } });
  const b = nw.body || {};
  const same =
    b.success === true &&
    b.numberOfChits === chits.length &&
    Math.abs(b.totalInvested - invested) < 0.01 &&
    Math.abs(b.dividendEarned - dividend) < 0.01 &&
    Math.abs(b.totalSavings - (invested + dividend)) < 0.01;
  oldMs += oldTime; newMs += nw.ms;
  rows.push([userid, chits.length, oldTime, nw.ms]);
  if (!same) {
    diffs++;
    console.log(`DIFF ${userid}: old chits=${chits.length} invested=${invested} dividend=${dividend}  new=${JSON.stringify(b)}`);
  }
}
rows.sort((a, b) => b[2] - a[2]);
console.log("\nSlowest 8 (chits, old ms -> new ms):");
rows.slice(0, 8).forEach(([u, n, a, b]) => console.log(`  ${u}  ${n} chits  ${a} -> ${b}`));
console.log(`\nMembers checked: ${users.length}   total time old ${oldMs}ms -> new ${newMs}ms`);
console.log(diffs === 0 ? "RESULT: NO DIFFERENCES. Home totals are the same." : `RESULT: ${diffs} DIFFERENCES. Do NOT deploy. Send me the DIFF lines.`);
await mongoose.disconnect();
process.exit(diffs === 0 ? 0 : 2);
