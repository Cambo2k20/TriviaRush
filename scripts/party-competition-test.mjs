import assert from "node:assert/strict";

export async function testCompetitionUpgrade(db,sql) {
  const seed="insert into trivia_private.party_games(guild_id,room_id,started_at,mode,outcome) "+
    "values ('123000',gen_random_uuid(),now(),'rush','complete')";
  await db.exec(seed);
  await db.exec(sql);
  await db.exec(seed);
  const {rows}=await db.query("delete from trivia_private.party_games where guild_id='123000' returning id,counts_for_server");
  assert.deepEqual(rows.sort((a,b)=>a.id-b.id).map(r=>r.counts_for_server),[false,true]);
  console.log("PASS Existing results remain private when the competition starts");
}

export async function testCompetition({db,query,one,as,people,grant,guild}) {
  const [a,b,c,d]=people;
  const read=(p,server=guild,preview=false)=>as(p,
    "select public.get_party_competition($1,$2) result",[server,preview]);
  const totals=()=>one(`select (select count(*) from public.game_sessions) sessions,
    (select count(*) from public.global_xp_awards) xp, (select count(*) from public.category_xp_awards) category`);
  const before=await totals();
  const stats=await read(a);
  assert.equal(stats.me.games,1);
  assert.equal(stats.me.wins,1);
  assert.equal(stats.me.weekly_wins,1);
  assert.equal(stats.me.climbs,6);
  assert.equal(stats.me.summits,1);
  assert.equal(stats.me.banked,1);
  assert.deepEqual(stats.climb,{points:100000,outcome:"summit",cleared:12});
  assert.deepEqual(stats.me.climb,stats.climb);
  assert.equal(stats.weekly.length,2);
  assert.equal(stats.weekly[0].you,true);
  assert.equal(stats.weekly[0].rank,1);
  assert.deepEqual(stats.weekly.map(row=>row.diff),[2,-2]);
  assert.equal(stats.weekly[0].average,Number((stats.me.best/6).toFixed(2)));
  assert.deepEqual(stats.records.round.names,[stats.weekly[0].name]);
  assert.ok(stats.records.round.value>600 && stats.records.round.value<=725);
  assert.equal(stats.records.streak.value,6);
  assert.equal(stats.me.questions,6);
  assert.equal(stats.records.score.value,stats.me.best);
  assert.ok(stats.records.fastest.value>=0);
  assert.deepEqual(await read(b,guild,true),{last_win:stats.last_win});
  assert.deepEqual(stats.last_win.names,[stats.weekly[0].name]);
  assert.equal((await read(b)).me.wins,0);
  // Watching grants no result, and the server view exposes no match details.
  const watching=await read(c);
  assert.equal(watching.me.games+watching.me.climbs,0);
  assert.equal(watching.me.weekly_rank,null);
  assert.equal(watching.weekly.length,2);
  assert.deepEqual((await as(c,"select public.get_party_history($1) result",[guild])).games,[]);
  for(const key of [a.id,b.id,guild,a.discord,"private.handle",'"awards"','"players"','"room_id"','"game_id"','"finished_at"']) {
    assert.ok(!JSON.stringify(watching).includes(key),"Unexpected field "+key);
  }
  await query("select public.confirm_daily_server_member($1,$2,'999')",[a.id,a.discord]);
  const empty=await read(a,"999");
  assert.deepEqual(empty.weekly,[]);
  assert.deepEqual(empty.records,{});
  assert.equal(empty.me.games+empty.me.climbs,0);
  assert.equal(empty.last_win,null);
  assert.equal(empty.climb,null);
  await assert.rejects(read(b,"999"),{code:"PT403"});
  await assert.rejects(read(b,"999",true),{code:"PT403"});
  await query("update trivia_private.daily_server_members set expires_at=now() where player_id=$1",[b.id]);
  await assert.rejects(read(b),{code:"PT403"});
  await grant(b);
  await db.exec("set role anon");
  try {await assert.rejects(query("select public.get_party_competition($1)",[guild]),{code:"42501"});}
  finally {await db.exec("reset role");}

  await db.exec("begin");
  try {
    await db.exec("set local timezone='Pacific/Auckland'");
    const week=new Date(stats.week_start);
    assert.equal(week.getUTCDay(),1);
    assert.equal(week.toISOString().slice(11),"00:00:00.000Z");
    assert.equal(Date.parse(stats.week_end)-week.getTime(),7*86400000);
    await query("update trivia_private.party_games set counts_for_server=false where guild_id=$1",[guild]);
    const prior=await read(a);
    assert.deepEqual(prior.records,{});
    assert.equal(prior.last_win,null);
    assert.equal(prior.climb,null);
    assert.equal(prior.me.wins,1);
    assert.equal(prior.me.weekly_wins,0);
    assert.deepEqual(prior.weekly,[]);
    // A sweep outranks a longer win, even if its raw score is lower. Once
    // differences match, compare points earned per question across the week.
    await db.exec("savepoint balanced");
    const played=async (player,questions,won,lost,score,best)=>{
      const {id}=await one(`insert into trivia_private.party_games
        (guild_id,room_id,started_at,finished_at,mode,outcome,questions)
        values ($1,gen_random_uuid(),now(),$2,'rush','complete',$3) returning id`,
        [guild,week.toISOString(),questions]);
      await query(`insert into trivia_private.party_results(game_id,position,player_id,place,score,rounds_won,best_round)
        values ($1,1,$2,1,$3,$4,$5),($1,2,null,2,250,$6,250)`,[id,player.id,score,won,best,lost]);
    };
    await played(a,6,2,0,900,500);
    await played(b,9,2,1,1440,550);
    const first=await read(a);
    assert.deepEqual(first.weekly.map(p=>[p.rank,p.diff,p.average,p.you]),[[1,2,150,true],[2,1,160,false]]);
    assert.equal(first.records.round.value,550);
    await played(a,9,2,1,1440,550);
    await played(b,6,2,0,960,600);
    const second=await read(a);
    assert.deepEqual(second.weekly.map(p=>[p.rank,p.diff,p.average,p.you]),[[1,3,160,false],[2,3,156,true]]);
    assert.equal(second.records.round.value,600);
    await db.exec("rollback to balanced; release savepoint balanced");
    // Back-to-back games straddle the Monday UTC boundary. Use a zero draw
    // and a positive tie to test games played, wins, shared ranks and records.
    const rush=async(offset,x,y)=>{
      const {id}=await one(`insert into trivia_private.party_games
        (guild_id,room_id,started_at,finished_at,mode,outcome)
        values ($1,gen_random_uuid(),now(),$2,'rush','complete') returning id`,
        [guild,new Date(week.getTime()+offset).toISOString()]);
      await query(`insert into trivia_private.party_results(game_id,position,player_id,place,score,hits,best_streak)
        values ($1,1,$2,$3,$4,1,1),($1,2,$5,$6,$7,1,1)`,[id,a.id,x>=y?1:2,x,b.id,y>=x?1:2,y]);
    };
    await rush(-1,200,900);
    await rush(0,500,500);
    await rush(1,0,0);
    const tied=await read(d);
    assert.deepEqual(tied.weekly.map(p=>[p.rank,p.games,p.wins,p.best]),[[1,2,1,500],[1,2,1,500]]);
    assert.equal(tied.last_win.names.length,2);
    assert.equal(tied.last_win.score,500);
    assert.equal(tied.records.score.value,900);
    assert.equal(tied.records.round,undefined,"No invented best round for old finished games");
    assert.equal(tied.records.streak.count,2);
    assert.equal((await read(b)).me.weekly_wins,1);
    await rush(2,400,200);
    await rush(3,300,600);
    assert.equal((await read(b)).me.weekly_rank,1);
    assert.equal((await read(a)).me.weekly_rank,2);
    await rush(7*86400000,999,0);
    assert.equal((await read(a)).me.weekly_wins,2);
    await query(`update trivia_private.party_games set counts_for_server=true, points=2000,cleared=8
      where guild_id=$1 and outcome='bank'`,[guild]);
    assert.deepEqual((await read(c)).climb,{outcome:"bank",points:2000,cleared:8});
    await query(`update trivia_private.party_games set counts_for_server=true,cleared=10
      where guild_id=$1 and outcome='miss' and points=2000`,[guild]);
    assert.deepEqual((await read(c)).climb,{outcome:"miss",points:2000,cleared:10});
    await query("update public.profiles set display_name='ChangedAlias' where id=$1",[a.id]);
    assert.ok(JSON.stringify(await read(c)).includes("ChangedAlias"));
    await query("insert into trivia_private.player_blocks(owner_id,blocked_id) values ($1,$2)",[a.id,c.id]);
    const blocked=JSON.stringify(await read(c));
    assert.ok(blocked.includes("Hidden player")&&!blocked.includes("ChangedAlias"));
    assert.ok(!JSON.stringify(await read(c,guild,true)).includes("ChangedAlias"));

    // Two different rooms can put more than 25 players on one server's board.
    const leaders=(await query(`with u as (
      insert into auth.users(id) select gen_random_uuid() from generate_series(1,26) returning id
    ), profiles as (
      insert into public.profiles(id,display_name) select id,'Racer'||row_number() over() from u returning id
    ) insert into public.discord_links(user_id,discord_user_id,discord_username)
      select id,(890000+row_number() over())::text,'Hidden Discord' from profiles returning user_id`)).rows;
    for(const group of [leaders.slice(0,13),leaders.slice(13)]) {
      const game=await one(`insert into trivia_private.party_games(guild_id,room_id,started_at,mode,outcome)
        values ('999',gen_random_uuid(),now(),'rush','complete') returning id`);
      await query(`insert into trivia_private.party_results(game_id,position,player_id,place,score)
        select $1,n,id,1,500 from unnest($2::uuid[]) with ordinality as t(id,n)`,
        [game.id,group.map(p=>p.user_id)]);
      await query(`insert into trivia_private.party_results(game_id,position,player_id,place,score)
        values ($1,14,$2,14,0)`,[game.id,a.id]);
    }
    const tail=await read(a,"999");
    assert.equal(tail.weekly.length,26);
    assert.equal(tail.weekly.at(-1).you,true);
    assert.equal(tail.me.weekly_rank,27);
    assert.equal(tail.records.score.count,26);
    assert.equal(tail.records.score.names.length,3);
    assert.equal((await read(a,"999")).me.games,2);
    await query("delete from public.discord_links where user_id=$1",[a.id]);
    const detached=await read(d);
    assert.equal(detached.weekly.length,1);
    assert.ok(!JSON.stringify(detached).includes("ChangedAlias"));
    assert.deepEqual(await totals(),before);
  } finally {await db.exec("rollback");}
  console.log("PASS Server competition, private stats, week boundaries, ties, records, spectator, block and unlink");
}
