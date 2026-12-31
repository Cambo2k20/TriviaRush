// A local re-run produces one portable, aggregate report. Never embed game
// responses, logs, paths, guilds or player identifiers in the export.
import {execFileSync,spawnSync} from "node:child_process";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const git=(...args)=>execFileSync("git",args,{windowsHide:true,encoding:"utf8"}).trim();
const revision=git("rev-parse","HEAD");
// Chromium on Windows may create an untracked debug.log on startup.
// Still reject tracked edits (including edits to a tracked log) and new sources.
const dirty=()=>git("status","--porcelain","--untracked-files=normal")
  .split(/\r?\n/).some(line=>line&&line!=="?? debug.log");
assert.ok(!dirty(),"Use a clean checkout for comparable measurements");
const tests=[
  ["build","build-cloudflare.mjs"],
  ["settlement","supabase-baseline-smoke-test.mjs"],
  ["startup","r7f/activity-test.mjs"],
  ["recovery","r7a/browser-test.mjs"],
  ["audio","r7b-audio-test.mjs"],
  ["wallet","r7b-wallet-test.mjs"],
  ["mobile","mobile-play-test.mjs"],
  ["duels","r7c-duel-test.mjs"],
  ["estimates","r7c-estimate-test.mjs"],
  ["keyboard","r7c-ui-test.mjs"],
  ["rotation","r7d-test.mjs","--browser"],
  ["progression","achievement-ui-test.mjs","--browser"],
  ["performance","r7f/measure.mjs"]
];
const started=new Date().toISOString(),checks=[];
mkdirSync("artifacts",{recursive:true});
for(const [id,file,...args] of tests){
  const start=Date.now();
  const result=spawnSync(process.execPath,["scripts/"+file,...args],
    {stdio:"inherit",windowsHide:true,timeout:600000});
  checks.push({id,passed:result.status===0,durationMs:Date.now()-start});
  if(result.error)console.error(id,result.error.message);
  if(result.status!==0)process.exitCode=1;
}
const performance=checks.at(-1).passed?JSON.parse(readFileSync("artifacts/r7f-party.json","utf8")):null;
if(performance)assert.equal(performance.revision,revision);
assert.equal(git("rev-parse","HEAD"),revision);
assert.ok(!dirty(),"Files changed while measuring");
const report={format:"trivia.reliability.v1",revision,started,finished:new Date().toISOString(),
  simulated:true,checks,performance};
const path="artifacts/reliability-"+revision.slice(0,8)+"-"+Date.now()+".json";
writeFileSync(path,JSON.stringify(report,null,2)+"\n",{flag:"wx"});
console.log("Saved",path,checks.filter(c=>c.passed).length,"of",checks.length,"passed");
