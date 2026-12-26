import assert from "node:assert/strict";
import { roomFixture } from "./database.mjs";

const poll = clients => Promise.all(clients.map(c => c.poll()));
const seat = (view, client) => view.players.find(p => p.seat === client.seat);

async function advance(room, phase, clients = room.team) {
  await room.expire();
  const views = await poll(clients);
  for (const [i, view] of views.entries()) {
    assert.equal(view.phase, phase);
    assert.equal(view.me, clients[i].seat);
    assert.equal(view.step, views[0].step);
  }
}

function watching(watcher) {
  const view = watcher.state;
  assert.equal(seat(view, watcher).playing, false);
  for (const key of ["reward", "category_xp", "achievements", "coin_preview"]) {
    assert.equal(view[key], undefined, key);
  }
  assert.equal(watcher.find(".wallet-result, [data-party=again], [data-party=lock]"), null);
  if (view.phase === "question") {
    assert.equal(view.question.answer, null);
    assert.equal(view.mine, null);
    assert.ok(watcher.find(".pr-option:disabled"));
    assert.equal(watcher.find(".pr-option:enabled"), null);
  }
}

// Read back every participant, not just the request which finished the
// match. The independently calculated expectations must agree with the
// private receipt, each posted reason, the balance and both progress ledgers.
async function settled(room, watcher, run, expected, games = 1) {
  const { team, one, guildId } = room;
  await poll([...team, watcher]);
  watching(watcher);
  const summary = await one(`select
    (select count(*)::int from trivia_private.party_games where guild_id=$1) games,
    (select count(*)::int from trivia_private.wallet_completions where run_id=$2) finishes,
    (select count(*)::int from trivia_private.achievement_events where run_id=$2) events,
    (select count(*)::int from public.category_xp_awards where source_id=$2) answers,
    exists(select from trivia_private.goal_claims where coins<>0 or receipt_id is not null) paid,
    exists(select from trivia_private.wallet_discrepancies()) discrepancy,
    exists(select from trivia_private.wallet_entries where player_id=$3) watcher_paid`,
    [guildId, run, watcher.id]);
  assert.deepEqual(summary, {
    games, finishes: team.length, events: team.length,
    answers: expected.reduce((total, row) => total + row.answers, 0),
    paid: false, discrepancy: false, watcher_paid: false
  });
  for (const [i, c] of team.entries()) {
    const { reasons, xp, answers, previous = 0 } = expected[i];
    const coins = Object.values(reasons).reduce((sum, v) => sum + v, 0);
    const view = c.state;
    assert.equal(view.phase, "final");
    assert.equal(view.me, c.seat);
    assert.equal(view.reward.pending, false);
    assert.equal(view.reward.total, coins);
    assert.equal(view.reward.items.length, Object.keys(reasons).length);
    assert.deepEqual(Object.fromEntries(view.reward.items.map(r => [r.reason, r.amount])), reasons);
    assert.equal(c.find(".wallet-result strong").textContent, "+" + coins + " Rush Coins");
    assert.equal(view.category_xp.total_xp_awarded, xp);
    assert.equal(view.achievements.goals.payouts, false);
    const row = await one(`select w.balance::int, c.settled_at is not null settled,
        a.processed_at is not null processed,
        (select jsonb_object_agg(reason,amount) from trivia_private.wallet_entries
          where player_id=$1 and source_id=$2) reasons,
        (select count(*)::int from public.category_xp_awards
          where player_id=$1 and source_id=$2) answers,
        (select sum(xp_awarded)::int from public.category_xp_awards
          where player_id=$1 and source_id=$2) xp
      from trivia_private.wallet_completions c
      join trivia_private.wallets w using (player_id)
      join trivia_private.achievement_events a using (player_id, run_id)
      where c.player_id=$1 and c.run_id=$2`, [c.id, run]);
    assert.deepEqual(row, { balance: previous + coins, settled: true, processed: true, reasons, answers, xp });
  }
}

async function rematch(room, watcher, oldRun) {
  const { team } = room;
  const [first] = team;
  const oldStep = first.state.step;
  const count = team.length;
  await first.press("again", null, { double: true, lose: true });
  const vote = first.packet;
  assert.equal((await first.poll()).rematch.mine, true);
  assert.equal((await first.replay(vote)).rematch.ready, 1);
  assert.equal((await first.press("withdraw")).rematch.ready, 0);
  await Promise.all(team.slice(1).map(c => c.press("again")));
  assert.deepEqual((await first.poll()).rematch, { mine: false, ready: count - 1, total: count });
  assert.equal(await room.runId(), oldRun);
  await assert.rejects(watcher.replay({ ...watcher.packet, p_action: "v2:again", p_step: oldStep }), { code: "PT409" });
  // Unanimity starts exactly one game even if the final voter loses the
  // start response and the transport redelivers the packet.
  await first.press("again", null, { lose: true });
  const lastVote = first.packet;
  const newRun = await room.runId();
  assert.ok(newRun && newRun !== oldRun);
  const started = await first.replay(lastVote);
  assert.notEqual(started.step, oldStep);
  await poll([...team, watcher]);
  for (const c of team) {
    assert.equal(c.state.step, started.step);
    assert.equal(c.state.players.filter(p => p.playing).length, count);
    assert.ok(c.state.players.every(p => !p.score && !p.hits));
    assert.equal(c.state.reward, undefined);
  }
  assert.equal(await room.runId(), newRun);
  watching(watcher);
  return newRun;
}

async function lostAnswer(room, hit, miss) {
  const [a, b] = room.team;
  const before = a.state;
  await a.press("answer", hit, { double: true, lose: true });
  const packet = a.packet;
  assert.equal(a.state, before);
  assert.ok(a.find("#partyNotice [data-party=retry]"));
  assert.equal(a.find(".pr-option:enabled"), null);
  const watcher = await room.connect(room.team.length);
  watching(watcher);
  for (const view of [watcher.state, await b.poll()]) {
    assert.equal(view.step, before.step);
    assert.equal(view.mine, null);
    assert.equal(view.question.answer, null);
    const rival = seat(view, a);
    assert.equal(rival.locked, true);
    for (const key of ["choice", "points", "ms"]) assert.equal(rival[key], undefined, key);
  }
  await assert.rejects(watcher.replay({ ...watcher.packet, p_step: before.step, p_action: "v2:answer", p_pick: miss }), { code: "PT409" });
  assert.equal((await a.press("retry")).mine, hit);
  assert.match(a.find("#partyStage [role=status]").textContent, /Locked in/);
  assert.equal(a.find(".pr-option:enabled"), null);
  assert.equal((await a.replay(packet)).mine, hit);
  assert.equal((await a.replay({ ...packet, p_pick: miss })).mine, hit);
  await Promise.all(room.team.slice(1).map(c => c.press("answer", miss)));
  const { inputs } = await room.one(`select wallet_inputs inputs from trivia_private.party_seats
    where player_id=$1 and room_id=(select id from trivia_private.party_rooms where instance_id=$2)`,
    [a.id, room.instanceId]);
  assert.equal(inputs, 1);
  return { watcher, packet };
}

export async function playRush(t, db, size) {
  const room = await roomFixture(t, db, size, 0);
  const { team } = room;
  const [a] = team;
  let run = await room.runId();
  let watcher, packet, firstDay;
  const games = size <= 4 ? 2 : 1;
  for (let game = 1; game <= games; game++) {
    for (let n = 1; n <= 6; n++) {
      if (n === 4) {
        await advance(room, "standings", [a]);
        await advance(room, "pick");
      }
      if (n === 1 || n === 4) {
        const picker = team.find(c => c.seat === a.state.picker);
        assert.equal(a.state.phase, "pick");
        const turn = 2 * (game - 1) + (n === 4 ? 1 : 0);
        assert.equal(picker?.seat, team[turn % size].seat, "Category pick order must survive the rematch");
        assert.equal((await picker.press("pick", 0)).phase, "ready");
      }
      await advance(room, "question");
      const { hit, miss } = await room.choices();
      assert.ok(team.every(c => c.state.number === n && c.state.mine === null));
      if (!watcher) {
        ({ watcher, packet } = await lostAnswer(room, hit, miss));
      } else {
        await watcher.poll();
        watching(watcher);
        assert.equal(watcher.state.step, a.state.step);
        if (n === 2) {
          const stale = await a.replay(packet);
          assert.equal(stale.step, a.state.step);
          assert.equal(stale.mine, null, "Old tap must not lock a new question");
        }
        await Promise.all(team.map(c => c.press("answer", c === a ? hit : miss)));
      }
      const reveal = team.filter(c => c.state.phase === "reveal");
      assert.equal(reveal.length, 1, "Exactly the last competitor triggered reveal");
      assert.equal(seat(reveal[0].state, a).hits, n);
    }
    await advance(room, "final");
    const day = a.state.achievements.goals.day;
    const reasons = { rush_finish: 20, rush_hit: 12, rush_win: 15 };
    if (day !== firstDay) reasons.first_win = 25;
    firstDay = day;
    const expected = team.map((c, i) => ({
      reasons: i ? { rush_finish: 20 } : reasons,
      answers: 6, xp: i ? 0 : 100, previous: game === 1 ? 0 : i ? 20 : 72
    }));
    await settled(room, watcher, run, expected, game);
    for (const c of team) {
      assert.deepEqual(c.state.session[0], { seat: a.seat, wins: game, games: game, accuracy: 100, best: 6 });
      assert.equal(c.state.session.length, size);
      assert.ok(c.state.session.slice(1).every(row => row.games === game && !row.accuracy && !row.wins));
    }
    if (game < games) run = await rematch(room, watcher, run);
  }
}

export async function playClimb(t, db) {
  const room = await roomFixture(t, db, 4, 1);
  const { team } = room;
  const [old, b, c, d] = team;
  const run = await room.runId();
  const { hit } = await room.choices();
  const turn = await old.press("suggest", hit);
  assert.equal(turn.picker, old.seat);
  const watcher = await room.connect(4);
  watching(watcher);

  // Miss heartbeats without sending Leave. A different device rejoins the
  // same account before the replacement captain decides the first step.
  await room.disconnect(old);
  await poll([b, c, d, watcher]);
  for (const client of [b, c, d, watcher]) {
    assert.equal(seat(client.state, old).online, false);
    assert.equal(client.state.host, b.seat);
    assert.equal(client.state.picker, b.seat);
    assert.equal(client.state.deadline, turn.deadline);
  }
  const returned = await room.connect(0);
  team[0] = returned;
  assert.notEqual(returned.connection, old.connection);
  assert.equal(returned.seat, old.seat);
  assert.equal(returned.state.mine, hit);
  assert.equal(returned.state.picker, b.seat);
  assert.equal(returned.state.deadline, turn.deadline);
  assert.equal(returned.control("lock"), null);
  await old.press("lock", null, { error: "PT410" });
  assert.match(old.find("#partyNotice").textContent, /another device/);
  assert.equal((await b.poll()).step, turn.step);

  for (const [i, captain] of [b, c, d, returned].entries()) {
    assert.equal(captain.state.number, i + 1);
    assert.ok(team.every(p => p.state.picker === captain.seat));
    if (captain === c) {
      await c.confirm("chance");
      await poll(team);
    }
    if (captain === d) {
      const deadline = d.state.deadline;
      await d.confirm("fifty");
      await poll(team);
      assert.equal(d.state.deadline, deadline);
      assert.equal(d.state.climb.removed.length, 1);
      for (const p of team) assert.ok(p.control("suggest", d.state.climb.removed[0]).disabled);
    }
    if (captain === returned) {
      await d.press("suggest", 0);
      const swapped = await returned.confirm("swap");
      await poll(team);
      assert.equal(swapped.climb.swapped, true);
      assert.ok(team.every(p => p.state.mine === null));
    }
    const card = await room.choices();
    await Promise.all(team.map(p => p.press("suggest", p === c && captain === c ? card.miss : card.hit)));
    if (captain === c) {
      const retry = await c.press("lock");
      assert.equal(retry.phase, "question");
      assert.equal(retry.question.answer, null);
      assert.deepEqual(retry.climb.removed, [card.miss]);
      assert.equal((await c.replay(c.packet)).step, retry.step);
      await c.press("suggest", card.hit);
    }
    assert.equal((await captain.press("lock")).climb.result, "hit");
    await advance(room, "question", [...team, watcher]);
    watching(watcher);
  }

  assert.equal(b.state.picker, b.seat);
  assert.equal(b.state.climb.safe, 100);
  assert.deepEqual(b.state.climb.used, ["chance", "fifty", "swap"]);
  assert.equal((await room.one("select count(*)::int n from trivia_private.wallet_completions where run_id=$1", [run])).n, 0);
  await b.confirm("bank", { lose: true });
  const bank = b.packet;
  const final = await b.poll();
  assert.equal(final.climb.result, "bank");
  assert.equal(final.climb.points, 100);
  assert.deepEqual((await b.replay(bank)).reward, final.reward);
  // The protected miss is the captain's first grade. A retry or swapped
  // suggestion must not earn a fifth credit.
  const expected = team.map(p => ({ reasons: { climb_4: 10 }, answers: 4, xp: p === c ? 30 : 40 }));
  await settled(room, watcher, run, expected);
  await rematch(room, watcher, run);
  assert.ok(team.every(p => p.state.number === 1 && p.state.mode === "climb"));
  assert.deepEqual(b.state.climb.used, []);
  assert.equal((await b.replay(bank)).step, b.state.step, "Old bank must not end the rematch");
  const totals = await room.one(`select count(*)::int finishes, sum(e.amount)::int coins
    from trivia_private.wallet_completions c join trivia_private.wallet_entries e
      on e.source_id=c.run_id and e.player_id=c.player_id
    where c.player_id=any($1::uuid[])`, [team.map(p => p.id)]);
  assert.deepEqual(totals, { finishes: 4, coins: 40 });
}
