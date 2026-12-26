import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { openClient } from "./party-client.mjs";

const root = new URL("../../", import.meta.url);

// Same bootstrap as the baseline. Native scheduled Solo expiry is covered
// separately by test:solo-cron. Never read a connection string or a live seed.
export async function initialise(db) {
  const load = file => db.exec(readFileSync(new URL(file, root), "utf8"));
  await load("scripts/test-supabase-bootstrap.sql");
  const directory = "supabase/migrations/";
  for (const name of readdirSync(new URL(directory, root)).sort()) {
    if (name.endsWith(".sql") && name !== "20261128202202_finalise_overdue_solo_runs.sql") {
      await load(directory + name);
    }
  }
  await load("supabase/seed.sql");
  assert.equal((await db.query("select count(*)::int n from auth.users")).rows[0].n, 0);
  assert.equal((await db.query("select start_day from trivia_private.goal_settings")).rows[0].start_day, null);
  await db.exec("select trivia_private.set_earnings_enabled(true)");
}

export async function roomFixture(t, db, size, mode) {
  const guildId = String(78253000 + size) + mode;
  const instanceId = randomUUID();
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const people = Array.from({ length: size + 1 }, () => ({ id: randomUUID() }));
  for (const [i, { id }] of people.entries()) {
    const discord = guildId + String(i).padStart(2, "0");
    await db.query("insert into auth.users(id) values ($1)", [id]);
    await db.query("insert into public.profiles(id,display_name) values ($1,$2)", [id, (mode ? "Climb" : "Rush") + size + "Seat" + i]);
    await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,$2,'Test')", [id, discord]);
    await db.query("select public.confirm_daily_server_member($1,$2,$3)", [id, discord, guildId]);
  }
  const connect = index => {
    const user = people[index];
    const sdk = { guildId, instanceId, commands: {} };
    // One committed transaction per request, including reads. The identity
    // and role are transaction-local even if two clients send together.
    const rpc = params => db.transaction(async tx => {
      assert.equal(params.p_guild, guildId);
      assert.equal(params.p_instance, instanceId);
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [user.id]);
      await tx.exec("set local role authenticated");
      const { rows: [{ result }] } = await tx.query("select public.party_rush($1,$2,$3,$4,$5,$6) result",
        [params.p_guild, params.p_instance, params.p_client, params.p_action, params.p_step, params.p_pick]);
      // Fail without dumping a dealt question or private receipt to CI logs.
      assert.ok(!/"(wallet_run_id|mastery_grades|answer_key|source_id)":/.test(JSON.stringify(result)),
        "Private grading data in the client response");
      assert.ok(!/"(reward|category_xp|achievements|balance)":/.test(JSON.stringify([result.players, result.session])),
        "Private progress in the shared roster or session");
      return result;
    });
    return openClient(t, { user, sdk, rpc });
  };
  const team = [];
  for (let i = 0; i < size; i++) team.push(await connect(i));
  assert.equal(new Set(team.map(c => c.connection)).size, size);
  assert.equal(new Set(team.map(c => c.seat)).size, size);
  const room = "trivia_private.party_rooms where instance_id=$1";
  const [host] = team;
  await host.poll();
  await host.press("mode", mode);
  await host.press("start");
  await Promise.all(team.slice(1).map(c => c.poll()));
  assert.ok(team.every(c => c.state.step === host.state.step && c.state.me === c.seat));
  // The fixture can advance time and choose a deterministic hit or miss.
  // Only public RPC responses reach the clients. Never set scores or results.
  const expire = () => db.query(`update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second'
    where instance_id=$1`, [instanceId]);
  const disconnect = c => db.query(`update trivia_private.party_seats set seen=clock_timestamp()-interval '18 seconds'
    where room_id=(select id from ${room}) and player_id=$2`, [instanceId, c.id]);
  const choices = async () => {
    const { hit } = await one(`with current_card as (
      select cards->(case when phase='question' then (qno-1)%3 else qno-1 end) card from ${room}
    ) select i as hit from current_card,generate_series(0,2) i where card->'options'->>i=card->>'answer'`, [instanceId]);
    assert.ok(Number.isInteger(hit));
    return { hit, miss: (hit + 1) % 3 };
  };
  const runId = async () => (await one("select wallet_run_id run from " + room, [instanceId])).run;
  return { team, connect, expire, disconnect, choices, runId, one, guildId, instanceId };
}
