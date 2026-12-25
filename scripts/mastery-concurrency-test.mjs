import { randomUUID } from "node:crypto";
import { race } from "./wallet-concurrency-test.mjs";

// Two real connections to the local test database, held at the row lock.
export async function testMasteryConcurrency(sql) {
  const player = randomUUID();
  await sql(`
    insert into auth.users(id) values ('${player}');
    insert into public.profiles(id,display_name) values ('${player}', 'Title test');
    insert into public.player_category_progress(player_id,category_id,xp,level)
      values ('${player}','history',90,1), ('${player}','sport',300,3);`);
  const answer = (mode, category = "history") => `select trivia_private.record_category_answer_progress(
    '${player}','${mode}','${randomUUID()}','1','${category}','easy',true);`;
  const same = answer("party_rush");
  await race(sql, same, same);
  await race(sql, answer("solo"), answer("climb"));
  // The two finishes touch the same subjects in opposite orders. Even the
  // first pair of disjoint answers should serialize on this player's lock.
  await race(sql, answer("solo", "science") + answer("solo", "gaming"),
    answer("climb", "gaming") + answer("climb", "science"));
  const wear = id => `
    select set_config('request.jwt.claim.sub','${player}',true);
    set local role authenticated;
    select public.equip_mastery_title(${id ? "'" + id + "'" : "null"});`;
  const verify = id => sql(`
    do $test$ begin
      if not exists (select from public.player_category_progress where player_id='${player}'
        and category_id='history' and xp=120 and level=2 and solo_questions=1 and party_questions=2)
        or (select count(*) from public.player_category_progress where player_id='${player}'
            and category_id in ('science','gaming') and xp=20 and solo_questions=1 and party_questions=1) <> 2
        or (select count(*) from trivia_private.mastery_unlocks where player_id='${player}') <> 3
        or (select title_id from trivia_private.mastery_equipped where player_id='${player}')
            is distinct from ${id ? "'" + id + "'" : "null"}
      then raise exception 'Incorrect concurrent XP, title ownership or selection';
      end if;
    end $test$;`);
  await race(sql, wear("history_2"), wear("sport_3"));
  await verify("sport_3");
  await race(sql, wear("sport_2"), wear(null));
  await verify(null);
  console.log("PASS simultaneous category earnings, duplicate finish, two-device equip and removal");
}
