/* Runs every safety check, one after another, and prints one clear answer.
   Run from the backend folder:  node scripts/run-all-checks.mjs
   - compare-my-chits / compare-home-summary only READ your real data
   - test-group-edit / test-advance-retry use scratch databases and delete them */
import { spawnSync } from "node:child_process";

const checks = [
  ["My Chits + Account Copy: old vs new", "scripts/compare-my-chits.mjs"],
  ["Home totals: old vs new", "scripts/compare-home-summary.mjs"],
  ["Edit group (rename + months)", "scripts/test-group-edit.mjs"],
  ["Advance / extra amount fix", "scripts/test-advance-retry.mjs"],
];

const results = [];
for (const [name, file] of checks) {
  console.log(`\n==================== ${name} ====================`);
  const r = spawnSync(process.execPath, [file], { stdio: "inherit" });
  results.push([name, r.status === 0]);
}

console.log("\n==================== SUMMARY ====================");
results.forEach(([n, ok]) => console.log(`${ok ? "OK    " : "FAILED"}  ${n}`));
const bad = results.filter(([, ok]) => !ok).length;
console.log(bad === 0 ? "\nALL CHECKS PASSED. Safe to deploy the backend." : `\n${bad} CHECK(S) FAILED. Do NOT deploy. Send me the FAILED / DIFF / FAIL lines.`);
process.exit(bad === 0 ? 0 : 2);
