import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { race } from "./wallet-concurrency-test.mjs";

const catalogue = {
  colour: { mint: 200, coral: 200, violet: 250, gold: 300 },
  banner: { midnight: 400, aurora: 550, galaxy: 800 },
  plate: { neon_rush: 500, arcade: 650 },
  frame: { bronze: 500, royal_gold: 750, starlight: 1000 }
};

// Seed as the test owner. Exercise player actions through the same RPCs and
// role as the Activity. Roll back each fixture, including the release switch.
async function fixture(db, run) {
  const [a, b, guest] = [randomUUID(), randomUUID(), randomUUID()];
  const scalar = async (expr, args = []) => (await db.query("select " + expr + " as value", args)).rows[0].value;
  const rpc = async (id, expr, args) => {
    await scalar("set_config('request.jwt.claim.sub',$1,true)", [id]);
    await db.exec("set local role authenticated");
    const result = await scalar("public." + expr, args);
    await db.exec("reset role");
    return result;
  };
  const reject = async (action, code, message) => {
    await db.exec("savepoint denied");
    try { await assert.rejects(action, message ? {code, message} : {code}); }
    finally { await db.exec("rollback to denied; release denied"); }
  };
  const shop = (id = a) => rpc(id, "get_my_shop()");
  const buy = (item, price, request = randomUUID(), id = a) =>
    rpc(id, "buy_shop_item($1,$2,$3)", [item,price,request]);
  const equip = (slot, item, id = a) => rpc(id, "equip_shop_item($1,$2)", [slot,item]);
  const spending = enabled => db.query("update trivia_private.shop_settings set spending=$1", [enabled]);
  await db.exec("begin");
  try {
    await db.query("insert into auth.users(id,is_anonymous) values ($1,false),($2,false),($3,true)", [a,b,guest]);
    await db.query("insert into public.profiles(id,display_name) values ($1,'Kit'),($2,'Kay'),($3,'Guest')", [a,b,guest]);
    const version = await scalar("trivia_private.set_earnings_enabled(true)");
    // Five games with five correct answers each, including two wins and one daily bonus.
    for (let game=0; game<5; game++) {
      const units = {rush_finish:1,rush_hit:5,...(game<2 && {rush_win:1,first_win:1})};
      await scalar("trivia_private.finish_rewards($1,'party_rush',gen_random_uuid(),$2,$3,'2026-12-25')", [a,version,units]);
    }
    await run({a,b,guest,scalar,rpc,reject,shop,buy,equip,spending});
  } finally {
    await db.exec("rollback");
  }
}

export async function testCoinShopUpgrade(db, migration) {
  await fixture(db, async ({a,scalar,rpc,shop,buy,spending}) => {
    await db.query(`insert into public.game_sessions(player_id,questions_answered,correct_answers,incorrect_answers,score,category)
      values ($1,1,1,0,150,'science')`, [a]);
    await db.query("insert into public.player_category_progress(player_id,category_id,level,xp) values ($1,'science',2,100)", [a]);
    await db.query("insert into public.player_global_progress(player_id,total_xp,level) values ($1,300,3)", [a]);
    await rpc(a, "equip_mastery_title('science_2')");
    const snapshot = () => scalar(`jsonb_build_object(
      'scores',(select jsonb_agg(s) from public.game_sessions s where player_id=$1),
      'xp',(select to_jsonb(g) from public.player_global_progress g where player_id=$1),
      'titles',public.get_my_mastery_titles(),
      'rates',(select jsonb_agg(r order by version) from trivia_private.wallet_rules r))`, [a]);
    const before = await snapshot();
    const wallet = await rpc(a, "get_my_wallet()");
    await db.exec(migration);
    assert.deepEqual(await rpc(a, "get_my_wallet()"), wallet);
    assert.equal((await shop()).spending, false);
    await spending(true);
    await buy("mint",200);
    assert.equal((await shop()).balance, 5);
    await db.exec("update trivia_private.shop_items set price=210 where id='mint'");
    const collection = await shop();
    await db.exec(migration);
    assert.deepEqual(await shop(),collection);
    assert.deepEqual(await snapshot(), before);
  });
  console.log("PASS R3 upgrade with active earnings, saved results, mastery, wallet and prices");
}

export async function testCoinShop(db) {
  await fixture(db, async ({a,b,guest,scalar,rpc,reject,shop,buy,equip,spending}) => {
    const first = await shop();
    assert.equal(first.balance, 205);
    assert.equal(first.spending, false);
    assert.deepEqual(first.equipped, {});
    const expected = Object.entries(catalogue).flatMap(([slot, prices]) =>
      Object.entries(prices).map(([id,price]) => ({
        id, slot, price, asset: id, available: true, owned: false,
        name: id.split("_").map(word => word[0].toUpperCase()+word.slice(1)).join(" ")
      })));
    const byId = (x,y) => x.id.localeCompare(y.id);
    assert.deepEqual(first.items.slice().sort(byId), expected.sort(byId));
    await reject(() => buy("mint",200), "PT409", /paused/i);
    await spending(true);
    for (const role of ["anon","authenticated","service_role"]) {
      await db.exec("set local role " + role);
      for (const table of ["shop_settings","shop_items","shop_purchases","shop_equipped"]) {
        await reject(() => db.exec("select * from trivia_private." + table), "42501");
      }
      await reject(() => spending(true), "42501");
      for (const fn of ["shop_styles","party_cosmetics"]) {
        await reject(() => scalar("trivia_private." + fn + "($1)",[a]), "42501");
      }
      if (role !== "authenticated") {
        await reject(() => scalar("public.get_my_shop()"), "42501");
        await reject(() => scalar("public.buy_shop_item('mint',200,gen_random_uuid())"), "42501");
        await reject(() => scalar("public.equip_shop_item('colour',null)"), "42501");
      }
      await db.exec("reset role");
    }
    const denied = async (who, code) => {
      await reject(() => shop(who), code);
      await reject(() => buy("mint",200,randomUUID(),who), code);
      await reject(() => equip("colour",null,who), code);
    };
    await denied(guest,"P0001");
    await denied("","P0001");
    await db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[a]);
    await denied(a,"PT403");
    await db.query("update auth.users set banned_until=null,deleted_at=now() where id=$1",[a]);
    await denied(a,"PT403");
    await db.query("update auth.users set deleted_at=null where id=$1",[a]);
    await reject(() => buy("invented",200), "PT409", /unavailable/i);
    await reject(() => buy("mint",0), "PT400");
    await reject(() => buy("mint",null), "PT400");
    await reject(() => buy("mint",200,null), "PT400");
    await reject(() => buy("mint",199), "PT409", /price changed/i);
    await reject(() => buy("starlight",1000), "PT409", /insufficient/i);
    await reject(() => equip("colour","mint"), "PT403");
    await reject(() => equip("invented",null), "PT400");
    assert.deepEqual(await shop(), {...first, spending:true});

    const request = randomUUID();
    const receipt = await buy("mint",200,request);
    const wallet = await rpc(a,"get_my_wallet()");
    assert.equal(wallet.balance,5);
    assert.equal(wallet.transactions.filter(t => t.amount<0).length,1);
    assert.equal(wallet.transactions[0].amount,-200);
    assert.equal(wallet.transactions[0].reason,"shop_mint");
    assert.deepEqual(receipt,{receipt_id:wallet.transactions[0].id,item_id:"mint",price:200});
    assert.deepEqual((await shop()).equipped,{});
    await reject(() => buy("mint",200), "PT409", /owned/i);
    await reject(() => buy("coral",200,request), "PT409", /request/i);
    await reject(() => buy("mint",201,request), "PT409", /request/i);
    await reject(() => equip("frame","mint"), "PT403");
    assert.deepEqual((await equip("colour","mint")).equipped,{colour:"mint"});
    assert.deepEqual(await shop(b),{...first,spending:true,balance:0});
    await reject(() => equip("colour","mint",b), "PT403");
    await reject(() => buy("mint",200,request,b), "PT409", /insufficient/i);

    // Recover a lost response after the quote, availability and switch changed.
    await db.exec("update trivia_private.shop_items set price=250,available=false where id='mint'");
    await spending(false);
    assert.deepEqual(await buy("mint",200,request),receipt);
    assert.deepEqual((await equip("colour",null)).equipped,{});
    const returning = await equip("colour","mint");
    assert.deepEqual(returning.equipped,{colour:"mint"});
    assert.equal(returning.items.find(i => i.id==="mint" && i.owned).available,false);
    assert.deepEqual(await rpc(a,"get_my_wallet()"),wallet);
    await spending(true);
    assert.ok((await shop(b)).items.every(item => item.id!=="mint"));
    await reject(() => buy("mint",250,randomUUID(),b), "PT409", /unavailable/i);
    await scalar("trivia_private.post_wallet_entry($1,'reward',gen_random_uuid(),'test_credit',3000,2)",[a]);
    const worn = {colour:"coral",banner:"aurora",plate:"neon_rush",frame:"royal_gold"};
    for (const [slot,id] of Object.entries(worn)) {
      await buy(id,catalogue[slot][id]);
      await equip(slot,id);
    }
    assert.deepEqual((await shop()).equipped,worn);
    assert.equal((await shop()).balance,1005);
    await testShopRoster(db,{a,b,rpc,worn,reject,scalar});
    assert.deepEqual((await shop()).equipped,worn, "Discord unlink leaves the collection intact");
    assert.equal(await scalar("exists(select from trivia_private.wallet_discrepancies())"),false);
    await db.query("delete from auth.users where id=$1",[a]);
    for (const table of ["shop_purchases","shop_equipped","wallet_entries","wallets"]) {
      assert.equal(await scalar(`exists(select from trivia_private.${table} where player_id=$1)`,[a]),false);
    }
  });
  console.log("PASS 12 cosmetics, private delivery, declined purchases, receipt recovery, retirement, blocks and deletion");
}

async function testShopRoster(db,{a,b,rpc,worn,reject,scalar}) {
  const guild = "921756789012345678", room = randomUUID();
  const clients = new Map([[a,randomUUID()],[b,randomUUID()]]);
  for (const [i,id] of [a,b].entries()) {
    const discord = String(940010+i);
    await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,$2,'Private handle')",[id,discord]);
    await db.query("select public.confirm_daily_server_member($1,$2,$3)",[id,discord,guild]);
  }
  const party = (id,action = "view",state,pick = null) => rpc(id,"party_rush($1,$2,$3,$4,$5,$6)",
    [guild,room,clients.get(id),"v2:"+action,state?.step ?? null,pick]);
  const host = (await party(a,"join")).me;
  const expect = (state,cosmetics) => {
    assert.deepEqual(state.players.find(p => p.seat === host).cosmetics,cosmetics);
    assert.equal(state.players.find(p => p.seat !== host).cosmetics,undefined);
    assert.doesNotMatch(JSON.stringify(state.players),/mint|owned|receipt|balance|shop_|Private handle/);
  };
  const lobby = await party(b,"join");
  expect(lobby,worn);
  await db.query("update trivia_private.daily_server_members set expires_at=now() where player_id=$1",[b]);
  await reject(() => party(b),"PT403");
  await db.query("select public.confirm_daily_server_member($1,'940011',$2)",[b,guild]);
  for (const pair of [[a,b],[b,a]]) {
    await db.query("insert into trivia_private.player_blocks(owner_id,blocked_id) values ($1,$2)",pair);
    await reject(() => party(b),"PT423");
    assert.deepEqual(await scalar("trivia_private.party_cosmetics($1)",[a]),{});
    await db.query("delete from trivia_private.player_blocks where owner_id=$1",[pair[0]]);
  }
  // Weekly standings share the title projection but must not carry the roster styles.
  await db.query(`with g as (insert into trivia_private.party_games(guild_id,room_id,started_at,mode,outcome)
      values ($1,gen_random_uuid(),now(),'rush','complete') returning id)
    insert into trivia_private.party_results(game_id,position,player_id,place,score)
      select id,1,$2,1,600 from g`,[guild,a]);
  const competition = await rpc(b,"get_party_competition($1)",[guild]);
  assert.equal(competition.weekly[0].name,"Kit");
  assert.doesNotMatch(JSON.stringify(competition),/cosmetics|neon_rush/);
  assert.doesNotMatch(JSON.stringify(await rpc(a,"get_party_history($1)",[guild])),/cosmetics|neon_rush/);

  const climb = await party(a,"mode",lobby,1);
  expect(await party(a,"start",climb,1),undefined);
  const tick = async () => {
    await db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1",[room]);
    return party(b);
  };
  expect(await tick(),undefined);
  const final = await tick();
  assert.equal(final.phase,"final");
  expect(final,undefined);
  await db.query("delete from public.discord_links where user_id=$1",[a]);
  assert.deepEqual(await scalar("trivia_private.party_cosmetics($1)",[a]),{});
}

// The shared race helper requires PostgreSQL to observe the blocked writer.
// These run on two native connections in the disposable CI database.
export async function testCoinShopConcurrency(sql) {
  const a = randomUUID();
  const credit = amount => `select trivia_private.post_wallet_entry('${a}','reward',gen_random_uuid(),'test_credit',${amount},1);`;
  const asPlayer = statement => `
    select set_config('request.jwt.claim.sub','${a}',true);
    set local role authenticated;
    ${statement}
    reset role;`;
  const buy = (id, price) => `public.buy_shop_item('${id}',${price},'${randomUUID()}')`;
  const declined = (purchase, reason) => asPlayer(`
    do $buy$ begin
      perform ${purchase};
      raise exception 'Second purchase succeeded';
    exception when sqlstate 'PT409' then
      if sqlerrm <> '${reason}' then raise; end if;
    end $buy$;`);
  const check = (balance,count) => sql(`
    do $check$ begin
      if (select balance from trivia_private.wallets where player_id='${a}') is distinct from ${balance}
        or (select count(*) from trivia_private.shop_purchases where player_id='${a}') <> ${count}
        or (select count(*) from trivia_private.wallet_entries where player_id='${a}' and kind='purchase') <> ${count}
        or exists (select from trivia_private.wallet_discrepancies())
      then raise exception 'Expected ${balance} coins and ${count} purchases'; end if;
    end $check$;`);
  await sql(`
    insert into auth.users(id) values ('${a}');
    insert into public.profiles(id,display_name) values ('${a}','Shop test');
    update trivia_private.shop_settings set spending=true;
    ${credit(205)}`);
  await race(sql, asPlayer(`select ${buy("mint",200)};`), declined(buy("mint",200),"Already owned"));
  await check(5,1);
  await race(sql, credit(195), asPlayer(`select ${buy("coral",200)};`));
  await check(0,2);
  await sql(credit(500));
  const retry = asPlayer(`select ${buy("violet",250)};`);
  await race(sql,retry,retry);
  await check(250,3);
  await race(sql,"update trivia_private.shop_items set price=250 where id='gold';",declined(buy("gold",300),"Price changed"));
  await check(250,3);
  await sql("update trivia_private.shop_items set price=300 where id='gold';" + credit(150));
  // Each purchase fits the same starting balance, but together they would overdraw it.
  await race(sql, asPlayer(`select ${buy("gold",300)};`), declined(buy("midnight",400),"Insufficient Rush Coins"));
  await check(100,4);
  await race(sql, "update trivia_private.shop_settings set spending=false;", declined(buy("midnight",400),"Spending paused"));
  await check(100,4);
  console.log("PASS two-tab Mint purchase, concurrent credit, duplicate request, overspend, price change and pause");
}
