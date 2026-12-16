/* READ-ONLY check: runs the OLD and NEW loading for real members and compares the answers.
   Usage (from the backend folder):  node scripts/compare-my-chits.mjs [userid ...] [--limit 30] [--all]
   It never writes to the database. Nothing here is used by the app. */
import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import Group from "../models/Group.js";
import { getMyChits, getMyAccountCopy } from "../controllers/groupController.js";

const args = process.argv.slice(2);
const limIdx = args.indexOf("--limit");
const limit = limIdx >= 0 ? Number(args[limIdx + 1]) : 30;
const all = args.includes("--all");
const given = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--limit");

const realLog = console.log;
const quiet = () => { console.log = () => {}; };
const loud = () => { console.log = realLog; };

const call = async (fn, req) => {
  const out = { code: 200, body: undefined };
  const res = { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
  quiet();
  const t0 = Date.now();
  try { await fn(req, res); } finally { loud(); }
  out.ms = Date.now() - t0;
  return out;
};

// dates made "right now" by the server (new Date()) differ by a few ms between two runs
const norm = (v) => JSON.stringify(v, (k, x) => {
  if (typeof x === "string" && /^\d{4}-\d\d-\d\dT/.test(x) && Math.abs(Date.parse(x) - Date.now()) < 10000) return "<now>";
  return x;
});

const run = async (mode, fn, req) => {
  process.env.FAST_MY_CHITS = mode;
  return call(fn, req);
};

const ok = await connectDB();
if (!ok) { console.error("Cannot connect to MongoDB"); process.exit(1); }

let users = given;
if (users.length === 0) {
  const ids = await Group.distinct("members.memberId");
  users = ["7259591582", ...ids.filter((x) => x !== "7259591582")];
  if (!all) users = users.slice(0, limit);
}

let checks = 0, diffs = 0, oldMs = 0, newMs = 0;
const slow = [];
for (const userid of users) {
  const reqC = { params: { userid } };
  const o = await run("off", getMyChits, reqC);
  const n = await run("on", getMyChits, reqC);
  checks++; oldMs += o.ms; newMs += n.ms;
  if (norm({ code: o.code, body: o.body }) !== norm({ code: n.code, body: n.body })) {
    diffs++; console.log(`DIFF my-chits ${userid}`);
  }
  slow.push([userid, "my-chits", o.ms, n.ms]);

  const seats = Array.isArray(o.body) ? o.body : [];
  for (const s of seats) {
    for (const withGm of [true, false]) {
      const req = { params: { userid, groupId: s.groupId }, query: withGm ? { groupMemberId: s.groupMemberId } : {} };
      const oa = await run("off", getMyAccountCopy, req);
      const na = await run("on", getMyAccountCopy, req);
      checks++; oldMs += oa.ms; newMs += na.ms;
      if (norm({ code: oa.code, body: oa.body }) !== norm({ code: na.code, body: na.body })) {
        diffs++; console.log(`DIFF account-copy ${userid} ${s.groupId} ${s.groupMemberId} withGroupMemberId=${withGm}`);
      }
      slow.push([userid, `account-copy ${s.groupId}${withGm ? "" : " (no gm)"}`, oa.ms, na.ms]);
    }
  }
}
// a member that does not exist / a group that does not exist must answer the same too
for (const [fn, req] of [[getMyChits, { params: { userid: "no-such-user" } }], [getMyAccountCopy, { params: { userid: "x", groupId: "no-such-group" }, query: {} }]]) {
  const o = await run("off", fn, req), n = await run("on", fn, req);
  checks++;
  if (norm({ code: o.code, body: o.body }) !== norm({ code: n.code, body: n.body })) { diffs++; console.log("DIFF on missing data"); }
}

slow.sort((a, b) => b[2] - a[2]);
console.log("\nSlowest 8 (old ms -> new ms):");
slow.slice(0, 8).forEach(([u, w, a, b]) => console.log(`  ${u}  ${w}  ${a} -> ${b}`));
console.log(`\nMembers checked: ${users.length}   comparisons: ${checks}   total time old ${oldMs}ms -> new ${newMs}ms`);
console.log(diffs === 0 ? "RESULT: NO DIFFERENCES. Old and new give the same answers." : `RESULT: ${diffs} DIFFERENCES. Do NOT deploy. Send me the DIFF lines.`);
await mongoose.disconnect();
process.exit(diffs === 0 ? 0 : 2);
