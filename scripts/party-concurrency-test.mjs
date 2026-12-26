import { randomUUID } from "node:crypto";
import { race } from "./wallet-concurrency-test.mjs";

// Only the disposable native test database can run the two writers. The
// existing race helper checks pg_blocking_pids before releasing the room.
export async function testPartyConcurrency(sql) {
  const guild = "962880155";
  const room = randomUUID();
  const players = [0,1].map(i => ({ id: randomUUID(), client: randomUUID(), discord: String(91032000 + i) }));
  const [host, friend] = players;
  const where = `guild_id='${guild}' and instance_id='${room}'`;
  const rooms = `trivia_private.party_rooms where ${where}`;
  const seats = `trivia_private.party_seats where room_id=(select id from ${rooms})`;

  // Read the same committed step on both connections before competing for
  // the row lock. The test owner computes an index, never logs any card.
  const act = (p, name, choice = "null") => `
    do $action$
    declare
      r trivia_private.party_rooms%rowtype;
      correct integer;
      pick integer;
    begin
      select * into r from ${rooms};
      if '${name}'='answer' then
        select i into strict correct from generate_series(0,2) i
          where r.cards->((r.qno-1)%3)->'options'->>i = r.cards->((r.qno-1)%3)->>'answer';
      end if;
      pick := ${choice};
      perform set_config('request.jwt.claim.sub','${p.id}',true);
      set local role authenticated;
      perform public.party_rush('${guild}','${room}','${p.client}','v2:${name}',r.step,pick);
      reset role;
    end $action$;`;
  const advance = `
    update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where ${where};
    ${act(host, "view")}`;
  const check = (condition, message) => `
    do $check$ begin
      if (${condition}) is not true then raise exception '${message}'; end if;
    end $check$;`;
  const answer = act(host, "answer", "correct");
  const miss = p => act(p, "answer", "(correct+1)%3");

  await sql(`
    select trivia_private.set_earnings_enabled(true);
    ${players.map((p, i) => `
      insert into auth.users(id) values ('${p.id}');
      insert into public.profiles(id,display_name) values ('${p.id}','Race ${i}');
      insert into public.discord_links(user_id,discord_user_id,discord_username)
        values ('${p.id}','${p.discord}','Test');
      select public.confirm_daily_server_member('${p.id}','${p.discord}','${guild}');
      ${act(p, "join")}`).join("")}
    ${act(host, "start", "0")}
    ${advance} ${advance}`);
  try {
    await race(sql, answer, miss(host));
    await sql(check(`(select phase='question' from ${rooms})
      and (select count(choice)=1 and sum(wallet_inputs)=1 from ${seats})`,
      "A conflicting second tap must leave exactly one answer and keep the question open"));
    await sql(miss(friend));
    for (let n = 2; n <= 6; n++) {
      // After question three, advance the standings, pick and countdown too.
      await sql(advance.repeat(n === 4 ? 4 : 1));
      await race(sql, answer, miss(friend));
      await sql(check(`(select phase='reveal' and qno=${n} from ${rooms})
        and (select hits=${n} and wallet_inputs=${n} from ${seats} and player_id='${host.id}')
        and (select hits=0 and wallet_inputs=${n} from ${seats} and player_id='${friend.id}')`,
        "Both competitors must be scored once, with the original first answer"));
    }
    await sql(advance);
    await race(sql, act(host, "again"), act(friend, "again"));
    await sql(check(`(select phase='pick' and qno=1 from ${rooms})
      and (select count(*)=1 from trivia_private.party_games where guild_id='${guild}')
      and (select count(*)=2 and bool_and(rematch_step is null and score=0) from ${seats})
      and (select count(*)=2 and count(settled_at)=2 from trivia_private.wallet_completions
           where player_id in ('${host.id}','${friend.id}'))
      and (select balance=72 from trivia_private.wallets where player_id='${host.id}')
      and (select balance=20 from trivia_private.wallets where player_id='${friend.id}')`,
      "Concurrent rematch votes must start one fresh game with exactly one settlement per player"));
  } finally {
    await sql("select trivia_private.set_earnings_enabled(false);");
  }
  console.log("PASS native party lock: conflicting taps, overlapping answers, settlement and rematch votes");
}
