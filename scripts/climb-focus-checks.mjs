import assert from "node:assert/strict";

// Reuse the party browser fixture. Only the test teammate changes their pick.
export async function checkClimbFocus({page,begin,poll,actions,size}) {
  const control=kind=>page.locator('#partyStage [data-party="'+kind+'"]');
  const focused=()=>page.evaluate(()=>document.activeElement.dataset.party || document.activeElement.id);
  const enter=()=>page.keyboard.press("Enter");
  async function suggest(index) {
    await page.evaluate(i=>{window.state.climb.suggestions[2]=i;},index);
    await poll();
    assert.equal(await control("suggest").nth(index).locator(".cl-tally").textContent(),"1 pick");
  }

  async function keepDecision(kind) {
    await begin({mode:"climb"});
    await control(kind).focus();
    await suggest(0);
    assert.equal(await focused(),kind);
    await enter();
    assert.equal(await focused(),"confirm");
    await suggest(1);
    assert.equal(await focused(),"confirm",kind+" confirmation");
    await page.keyboard.press("Tab");
    assert.equal(await focused(),"cancel");
    await suggest(0);
    assert.equal(await focused(),"cancel",kind+" cancellation");
    await enter();
    assert.equal(await focused(),kind);
    assert.deepEqual(await actions(),[]);
  }
  for (const viewport of [[320,640],[390,844],[704,320,100,0,0],[1024,576,100,0,0],[1280,800,100,0,0]]) {
    await size(...viewport);
    for (const kind of ["bank","swap","fifty","chance"]) await keepDecision(kind);
  }

  // Expiry with no new tally takes the clock path, without a stage rebuild.
  await begin({mode:"climb"});
  await control("swap").focus();
  await enter();
  await page.evaluate(()=>{window.state.deadline=window.state.server_now;});
  await poll();
  assert.equal(await focused(),"partyStage");
  assert.ok(await control("confirm").isDisabled());
  await enter();
  assert.deepEqual(await actions(),[]);

  // Observe focus events too. The next question can have an identical button
  // and a later stage.focus() would mask a transient restore to that button.
  for (const [name,kind,change,decision] of [
    ["handover","confirm",()=>{window.state.picker=2;}],
    ["deadline","cancel",()=>{window.state.deadline=window.state.server_now;}],
    ["changed bank","confirm",()=>{window.state.climb.points=0;}],
    ["spent swap","confirm",()=>{window.state.climb.used=["swap"];},"swap"],
    ["new question","bank",()=>{window.state.step="next"; window.state.number++;}],
    ["swapped card","swap",()=>{window.state.step="replacement";}],
    ["watching","chance",()=>{window.state.players[0].playing=false;}],
    ["spent lifeline","fifty",()=>{window.state.climb.used=["fifty"];}]
  ]) {
    await begin({mode:"climb"});
    if (["confirm","cancel"].includes(kind)) {
      await control(decision || "bank").focus();
      await enter();
    }
    await control(kind).focus();
    await page.evaluate(()=>{
      window.restored=[];
      window.trackFocus=e=>window.restored.push(e.target.dataset.party);
      document.querySelector("#partyStage").addEventListener("focusin",window.trackFocus);
    });
    await page.evaluate(change);
    await suggest(0);
    const restored=await page.evaluate(()=>{
      document.querySelector("#partyStage").removeEventListener("focusin",window.trackFocus);
      return window.restored.filter(Boolean);
    });
    assert.deepEqual(restored,[],name);
    assert.equal(await focused(),"partyStage",name);
    await enter();
    assert.deepEqual(await actions(),[],name);
  }

  // Lock and answer buttons already use pick-specific focus. A different
  // captain selection must never inherit the old Lock button's focus.
  await begin({mode:"climb"});
  await control("suggest").nth(2).focus();
  await suggest(0);
  assert.ok(await control("suggest").nth(2).evaluate(b=>b===document.activeElement));
  await enter();
  await control("lock").focus();
  await suggest(1);
  assert.equal(await focused(),"lock");
  await page.evaluate(()=>{window.state.mine=1; window.state.climb.suggestions[1]=1;});
  await suggest(0);
  assert.equal(await focused(),"partyStage");
  assert.deepEqual(await actions(),[["v2:suggest",2]]);

  await begin({mode:"climb",n:2});
  await page.locator("#partyLeave").focus();
  await suggest(0);
  assert.equal(await focused(),"partyLeave");
  await control("swap").focus();
  await enter();
  await suggest(1);
  assert.equal(await focused(),"confirm");
  assert.deepEqual(await actions(),[]);
  await enter();
  assert.deepEqual(await actions(),[["v2:swap",null]]);
  console.log("PASS Climb captain keyboard focus, cancellation, stale controls and explicit confirmation");
}
