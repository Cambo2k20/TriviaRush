import assert from "node:assert/strict";

// Serve the built files from localhost. Intercept the entire Activity origin
// so the real startup, navigation and recovery code run without remote traffic.
export async function checkSoloHome(browser, url, topics, capture, desktop = false) {
  const page = await browser.newPage({ viewport: desktop ? { width: 1784, height: 858 } : { width: 390, height: 704 }, locale: "en-GB",
    isMobile: !desktop, deviceScaleFactor: desktop ? 1 : 2, hasTouch: !desktop, reducedMotion: "reduce", serviceWorkers: "block" });
  page.setDefaultTimeout(5500);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const origin = "https://test.discordsays.com";
  await page.route("**/*", async route => {
    const request = route.request(), { origin: host, pathname } = new URL(request.url());
    if (host !== origin) return route.abort();
    if (pathname === "/supabase-api/functions/v1/discord-auth") return route.fulfill({ json: { token_hash: "test" } });
    if (request.resourceType() === "script" && /^\/(vendor\/|social-rpc-bridge|category-progression-ui|progression-ui)/.test(pathname)) {
      return route.fulfill({ contentType: "application/javascript", body: "" });
    }
    if (request.method() !== "GET") return route.abort();
    const response = await page.request.get(url + pathname, { maxRedirects: 0 });
    await route.fulfill({ response });
  });
  await page.addInitScript(topics => {
    const dm = location.search === "?dm";
    // Supply the same level element that the separate progression UI owns.
    document.addEventListener("DOMContentLoaded", () => {
      const level = document.createElement("strong");
      level.hidden = true;
      level.id = "globalProgressionChipLevel";
      level.textContent = "8";
      document.body.append(level);
    }, { once: true });
    window.DiscordEmbeddedApp = { DiscordSDK: class {
      guildId = dm ? null : "guild";
      instanceId = "shared";
      async ready() {}
      async subscribe() {}
      commands = { authorize: async () => ({ code: "test" }), openInviteDialog() {} };
    }};
    const user = { id: "sam", is_anonymous: false, email: "sam@example.test" };
    const ok = data => ({ data, error: null });
    const ranks = [1,2,3].map((rank,i) => ({ leaderboard_rank: rank, display_name: ["Alex","Sam","Jo"][i],
      is_current_player: i === 1, high_score: 2667 - i * 100, accuracy_percent: 69.8, best_streak: 11 }));
    window.joins = [];
    window.starts = [];
    window.dailyReads = [];
    window.scoreState = "best";
    window.dailyState = "ready";
    window.supabase = { createClient: () => ({
      auth: { verifyOtp: async () => ok({ session: { user } }),
        onAuthStateChange: fn => { window.changeUser = fn; return ok({}); } },
      from: () => ({ select() { return this; }, eq(key,id) { this.id = id; return this; },
        async maybeSingle() { return ok({ id: this.id, display_name: "Sam", account_number: 1234 }); } }),
      channel: () => ({ on() { return this; }, subscribe() {} }),
      removeChannel() {},
      rpc: async (method, args) => {
        const now = Date.now();
        const iso = offset => new Date(now + offset).toISOString();
        if (method === "get_question_categories") return ok(topics);
        if (method === "get_my_player_card") return ok({
          balance:205, appearance:{title:"Quiz Master",cosmetics:{portrait:"portrait_sir_waddles"}},
          progression:{level:8,total_xp:2450,progress_percent:68}
        });
        if (method === "get_visible_player_looks") return ok({});
        const saved = { run_id: "saved", category_id: "history", ends_at: iso(48000),
          score: 720, questions_answered: 5, correct_answers: 4, streak: 2 };
        if (method === "get_game_recovery") return ok(location.search.includes("saved")
          ? { server_now: iso(0), solo: saved } : {});
        if (method === "get_current_solo_question") return ok({ ...saved, status: "active", server_now: iso(0),
          question: { position: 6, question_id: 40, category_label: "History", question: "Pick a number",
            answers: ["Three","Two","Four"] } });
        if (method === "join_duel") return ok({ match_id: "live-room" });
        if (method === "get_duel_state") return ok({ match_id: args.p_match_id, status: "waiting",
          server_now: iso(0), room_code: "ROOM1234", match_format: "live" });
        if (method === "get_turn_challenge_state") return ok({ match_id: args.p_match_id, status: "awaiting_response",
          match_format: "turn_based", server_now: iso(0), can_start: true, response_expires_at: iso(300000) });
        if (method === "get_social_dashboard") return ok({ friends: [], incoming: [], outgoing: [] });
        if (method === "get_turn_challenges") return ok({ active: [], recent_closed: [] });
        if (method === "get_leaderboard_v2" || method === "get_my_leaderboard_rank_v2") {
          const state = window.scoreState;
          if (state === "slow") await new Promise(resolve => window.pending.push(resolve));
          if (state === "failed") return { error: { message: "Offline" }, data: null };
          if (state === "first") return ok([]);
          const rows = ranks.map(row => row.is_current_player && args.p_category !== "overall"
            ? { ...row, high_score: 1540, leaderboard_rank: 4 } : row);
          if (method === "get_my_leaderboard_rank_v2") return ok([rows[1]]);
          return ok(args.p_category === "overall" ? rows : rows.filter(row => !row.is_current_player));
        }
        if (method === "party_rush") {
          if (args.p_action === "v2:join") window.joins.push([args.p_guild, args.p_instance]);
          return ok({ phase: "lobby", step: "lobby", mode: "rush", me: 1, host: 1, number: 0, best_of_three: true,
            players: [{ seat: 1, name: "Sam", ready: true, online: true, level: 8 }], votes: [1,0], vote: 0, server_now: iso(0) });
        }
        if (method === "daily_server_challenge") {
          window.dailyReads.push(args.p_action);
          if (args.p_action === "start") window.dailyState = "playing";
          return ok({ status: window.dailyState, server_now: iso(0), resets_at: iso(3600000), day: iso(0).slice(0,10),
            score: 4, board: [], deadline: iso(15000), question: { position: 2, prompt: "Pick a shape",
              category: "Test", options: ["Square","Circle","Triangle"] } });
        }
        if (method === "start_solo_game") {
          window.starts.push(args.p_category);
          return ok({ run_id: "local", server_now: iso(0), ends_at: iso(60000),
            question: { position: 1, category_label: "Test", question: "Pick a shape", answers: ["Square","Circle","Triangle"] } });
        }
        return ok([]);
      }
    }) };
  }, topics);
  const at = selector => page.locator(selector);
  const tap = selector => at(selector).tap();
  const goal = "#mobileSoloGoal", party = "#partyModeButton";
  const picker = "#mobileCategoryToggle", start = "#startButton";
  const visible = selector => at(selector).waitFor();
  const settle = () => page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const shot = async name => {
    await settle();
    if (capture) await page.screenshot({path: "artifacts/mobile-frame/solo-" + name + ".png", scale: "css"});
  };
  const clear = async (selector, minHeight = 44) => {
    const box = await at(selector).evaluate(el => {
      const r = el.getBoundingClientRect();
      const y = innerWidth >= 760 ? innerHeight
        : document.querySelector("body > .header-actions").getBoundingClientRect().top;
      return { height:r.height, width:r.width, bottom:r.bottom, dock:y,
        hit:[[r.x+8,r.y+8],[r.right-8,r.bottom-8],[r.x+r.width/2,r.y+r.height/2]].every(
          ([x,y]) => el.contains(document.elementFromPoint(x,y))) };
    });
    assert.ok(box.hit && box.height >= minHeight && box.width >= 44 && box.bottom <= box.dock, selector + JSON.stringify(box));
    return Math.round(box.dock-box.bottom);
  };
  if (desktop) {
    await page.goto(origin);
    await visible("#partyDialog [data-party=start]");
    await at("#partyLeave").click();
    await visible(start);
    await shot("desktop-launch");
    assert.deepEqual(await at("#modeNavigation button:visible").allInnerTexts(),["Solo","Party","Duels"]);
    assert.equal(await at(".party-entry:visible").count(),0);
    await at("#duelButton").click();
    await visible("#socialScreen.active");
    assert.equal(await at(".party-entry:visible").count(),0);
    await at(party).click();
    await visible("#partyDialog [data-party=start]");
    assert.deepEqual(await page.evaluate(() => window.joins),[["guild","shared"],["guild","shared"]]);
    await page.goto(origin + "/?dm");
    await visible("#startButton:enabled");
    assert.equal(await at(party + ":visible,.party-entry:visible").count(),0);
    assert.deepEqual(errors, []);
    await page.close();
    console.log("PASS simulated desktop launch, Duels, same Discord room and DM");
    return;
  }
  await page.goto(origin + "/?dm");
  await visible("#startButton:enabled");
  assert.equal(await at(party + ":visible,[data-open-daily]:visible,.party-entry:visible").count(), 0);
  // The same saved game is available on each launch. Direct links take priority.
  for (const [query, target, value] of [
    ["saved&duel=ROOM1234", "#duelWaitingCode", "ROOM1234"],
    ["saved&challenge=test-turn", "#duelWaitingTitle", "Your turn"],
    ["saved", "#questionNumber", "6"]
  ]) {
    await page.goto(origin + "/?" + query);
    await at(target).filter({hasText:value}).waitFor();
    await settle();
    assert.ok(await at(party).isDisabled());
    assert.deepEqual(await page.evaluate(() => [window.joins, window.starts]), [[],[]]);
  }
  assert.equal(await at("#scoreValue").innerText(), "720");
  console.log("PASS direct live and turn-based invitations, saved Solo and locked navigation");
  await page.goto(origin);
  await visible("#partyDialog [data-party=start]");
  await tap("#partyLeave");
  await visible(start);
  await at(goal).filter({hasText:"2,567"}).waitFor();
  await at("#globalPlayerCoins").filter({hasText:"205"}).waitFor();
  assert.equal(await at("#globalPlayerProfile [data-portrait=portrait_sir_waddles]").count(),1);
  await page.evaluate(topics => {
    window.progress = () => dispatchEvent(new CustomEvent("trivia-rush:category-progression", {detail:{
      categories: topics.map((topic,i) => ({id:topic.category_id, level: 3+i%6, progressPercent: 63,
        distinctAnswered: 27, availableQuestions: topic.question_count}))
    }}));
  }, topics);
  for (const [width,height] of [[320,640],[390,704],[390,844]]) {
    await page.setViewportSize({width,height});
    for (const large of [false,true]) {
      await page.evaluate(large => {
        const style = document.documentElement.style;
        style.fontSize = large ? "125%" : "100%";
        style.setProperty("--discord-safe-area-inset-top",large?"48px":"0px");
        style.setProperty("--discord-safe-area-inset-bottom",large?"34px":"0px");
        document.querySelector(".app-shell").scrollTop=0;
      },large);
      await shot(width+"x"+height+(large?"-large":""));
      assert.deepEqual(await at("#modeNavigation button:visible").allInnerTexts(),["Solo","Party","Duels"]);
      assert.equal(await at(".party-entry:visible").count(),0);
      for (const control of ["#soloModeButton",party,"#duelButton",picker]) await clear(control);
      await clear("#globalPlayerProfile");
      await clear("#globalPlayerWallet");
      assert.ok(await at("#globalShopButton").isVisible());
      const space=await clear(start);
      assert.equal(await at("#startScreen [data-open-daily]").count(), 0);
      assert.equal(await at(".home-selection-row").isVisible(), false);
      if (width === 320) await at("#homeHostToggle").scrollIntoViewIfNeeded();
      await clear("#homeHostToggle");
      await clear("#startScreen [data-solo-music]");
      console.log("PASS Solo",width,height,large?"125%":"100%","Start clearance",space);
    }
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "100%";
    window.progress();
  });
  await page.setViewportSize({width:390,height:704});
  await tap("#duelButton");
  await visible("#socialScreen.active");
  for (const name of ["friends","history","play"]) {
    await tap("#socialTab-"+name);
    await visible("#socialPanel-"+name);
  }
  assert.equal(await at(".party-entry:visible,[data-open-daily]:visible").count(),0);
  await tap(party);
  await visible("#partyDialog [data-party=start]");
  assert.deepEqual(await page.evaluate(() => window.joins),[["guild","shared"],["guild","shared"]]);
  assert.equal(await at("#partyModeButton").getAttribute("aria-current"), "page");
  assert.equal(await at(".app-shell > #partyDialog[open]:not(:modal)").count(), 1);
  for (const width of [320, 390]) {
    await page.setViewportSize({width, height:704});
    await settle();
    const switches = await at("#partyAudio button:visible").evaluateAll(buttons => buttons.map(button =>
      [getComputedStyle(button, "::after").width, button.scrollWidth <= button.clientWidth + 1]));
    assert.deepEqual(switches, [["46px", true], ["46px", true]], "Party switches stay clear of the symbols at " + width);
  }
  await tap("#homeButton");
  assert.ok(await at("#partyDialog").isHidden());
  await tap("#soloModeButton");
  await visible(start);
  // Keep the server challenge smoke test independent of the retired Solo shortcut.
  const openServerDaily = () => at("#dailyOnlineButton").evaluate(button => button.click());
  await openServerDaily();
  await tap("#dailyAction");
  await visible("#dailyPlay");
  await tap("#dailyClose");
  await openServerDaily();
  await visible("#dailyPlay");
  await page.evaluate(() => window.dailyState="complete");
  await tap("#dailyClose");
  await openServerDaily();
  await visible("#dailyResult");
  await tap("#dailyClose");
  assert.deepEqual(await page.evaluate(() => window.dailyReads),["view","start","view","view"]);
  console.log("PASS simulated Discord, DM, same room, Friends, History, Daily resume and results");
  await tap(picker);
  await shot("picker");
  const topic = '[data-category-id="marvel_cinematic_universe"]';
  await tap(".home-category-card"+topic);
  await at(goal).filter({hasText:"1,540"}).waitFor();
  assert.ok(await at(picker).evaluate(el => el === document.activeElement && el.getAttribute("aria-expanded")==="false"));
  assert.equal(await at("#homeCategoryProgress").getAttribute("value"),"63");
  await shot("category");
  await clear(start);
  await visible("#homeCategoryLevel");
  for (const [width,height] of [[760,720],[1024,576],[1784,858]]) {
    await page.setViewportSize({width,height});
    await visible("#startTitle");
    await settle();
    assert.deepEqual(await at("#modeNavigation button:visible").allInnerTexts(),["Solo","Party","Duels"]);
    assert.equal(await at(".party-entry:visible").count(),0);
    for (const control of ["#soloModeButton",party,"#duelButton"]) await clear(control, 38);
    await shot("desktop-"+width);
  }
  await tap(party);
  await visible("#partyDialog [data-party=start]");
  assert.deepEqual(await page.evaluate(() => window.joins),Array(3).fill(["guild","shared"]));
  await tap("#partyLeave");
  await visible(start);
  assert.match(await at(start).innerText(),/Marvel Cinematic Universe/);
  await page.setViewportSize({width:320,height:640});
  await visible(goal);
  await settle();
  await shot("long");
  await clear(start);
  await tap(picker);
  await page.keyboard.press("Escape");
  assert.equal(await at(picker).getAttribute("aria-expanded"),"false");
  const choose = async (topic,state) => {
    await page.evaluate(state => { window.scoreState=state; },state);
    await tap(picker);
    await tap('.home-category-card[data-category-id="'+topic+'"]');
  };
  await choose("history","first");
  await at(goal).filter({hasText:"Set your first score"}).waitFor();
  await visible(".solo-first-tip");
  assert.equal(await at("#homeStatsStatus").isVisible(), false);
  await shot("first");
  await choose("science","failed");
  await at("#homeStatsStatus").filter({hasText:"unavailable"}).waitFor();
  assert.equal(await at(goal).innerText(),"Solo challenge");
  assert.ok(await at(start).isEnabled());
  await page.evaluate(() => window.pending=[]);
  await choose("gaming","slow");
  await page.waitForFunction(() => window.pending.length===2);
  assert.equal(await at(goal).innerText(),"Solo challenge");
  await choose("mixed","best");
  await at(goal).filter({hasText:"2,567"}).waitFor();
  await page.evaluate(() => window.pending.splice(0).forEach(resolve=>resolve()));
  await settle();
  assert.match(await at(goal).innerText(),/2,567/);
  await choose("history","slow");
  await page.waitForFunction(() => window.pending.length===2);
  await page.evaluate(() => {
    window.previousAccount = window.pending.splice(0);
    window.changeUser("SIGNED_IN",{ user:{ id:"next", is_anonymous:true } });
  });
  assert.equal(await at(goal).innerText(),"Solo challenge");
  assert.equal(await at("#startHighScore").textContent(),"");
  assert.equal(await at("#homeRankList li").count(),0);
  assert.equal(await at("#globalPlayerBar").isVisible(),false);
  assert.equal(await at("#globalShopButton").isVisible(),false);
  assert.equal(await at(party + ":visible,[data-open-daily]:visible,.party-entry:visible").count(),0);
  assert.equal(await at("#startScreen [data-open-daily]").count(), 0);
  await page.waitForFunction(() => window.pending.length===2);
  await page.evaluate(() => window.previousAccount.forEach(resolve => resolve()));
  await settle();
  assert.equal(await at(goal).innerText(),"Solo challenge");
  assert.equal(await at("#homeRankList li").count(),0);
  await choose("science","slow");
  await tap(start);
  await visible("#countdownScreen.active");
  assert.ok(await at(party).isDisabled());
  await visible("#gameScreen.active");
  assert.deepEqual(await page.evaluate(() => window.starts),["science"]);
  assert.deepEqual(errors,[]);
  console.log("PASS long topic, picker focus, first score, failure, late scores, account reset and one-tap Start");
  await page.close();
}
