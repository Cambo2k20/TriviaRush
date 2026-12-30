-- Disposable database only. No live guilds, cards or identities.
create schema r7_test;
create table r7_test.players (
  n int primary key, player uuid default gen_random_uuid(), client uuid default gen_random_uuid()
);
insert into r7_test.players(n) select generate_series(1,17);
insert into auth.users(id,is_anonymous,created_at,updated_at)
  select player,false,now(),now() from r7_test.players;
insert into public.profiles(id,display_name) select player,'Player '||n from r7_test.players;
insert into public.discord_links(user_id,discord_user_id,discord_username)
  select player,'99127000'||n,'Player '||n from r7_test.players;
select public.confirm_daily_server_member(player,'99127000'||n,'99127000000') from r7_test.players;
insert into trivia_private.estimate_cards(card)
  select jsonb_build_object('id','num-'||i,'revision',1,'fact_key','example-'||i,
    'category_id','science','difficulty','easy','prompt','Example count '||i,'unit','count',
    'precision',0,'scale','linear','min','0','max','100','step','1','answer','50',
    'definition','Fixture only','verified_on','2026-01-01','status','active','score_version',1,
    'source',jsonb_build_object('title','Example','url','https://example.test/number'),
    'explanation','Example explanation') from generate_series(640001,640160) i;

create function r7_test.act(inst text, who int, command text, pick int default null,
    ready boolean default true, device uuid default null, token uuid default null)
returns jsonb language plpgsql as $$
declare
  u r7_test.players%rowtype;
  current_step uuid;
  result jsonb;
begin
  select * into strict u from r7_test.players where n=who;
  select step into current_step from trivia_private.party_rooms where instance_id=inst and guild_id='99127000000';
  perform set_config('request.jwt.claim.sub',u.player::text,true);
  set local role authenticated;
  result:=public.party_rush('99127000000',inst,coalesce(device,u.client),
    case when command='legacy_view' then 'view' else 'v2:'||command end,
    coalesce(token,current_step),case when ready and command in ('join','view') then -701 else pick end);
  reset role;
  return result;
end
$$;

-- Reach real questions via the authenticated RPC. Only wind back deadlines
-- between phases. Never write a grade, result or lock directly.
create function r7_test.play(inst text, seats int, locks int, target int default 5, tick int default 50)
returns uuid language plpgsql as $$
declare
  r jsonb;
  room uuid;
  run uuid;
begin
  for i in 1..seats loop
    perform r7_test.act(inst,i,'join');
    perform r7_test.act(inst,i,'mode',2);
  end loop;
  r:=r7_test.act(inst,1,case when seats=1 then 'solo' else 'start' end,2);
  select id into strict room from trivia_private.party_rooms where instance_id=inst;
  select run_id into strict run from trivia_private.estimate_rounds where room_id=room and number=1;
  for question in 1..target loop
    if r->>'phase'<>'estimate_question' or (r->>'number')::int<>question then
      raise exception 'Unexpected question % %', question,r->>'phase';
    end if;
    for i in 1..(case when question=target then locks else seats end) loop
      r:=r7_test.act(inst,i,'estimate',tick);
    end loop;
    if question<target then
      for phase in 1..2 loop
        update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where id=room;
        r:=r7_test.act(inst,1,'view');
      end loop;
    end if;
  end loop;
  return run;
end
$$;

create function r7_test.check_run(run uuid, seats int, locks int, exact boolean default true)
returns void language plpgsql as $$
begin
  if not exists (select from trivia_private.estimate_games g where run_id=run and player_count=seats
    and winner_count=case when seats>1 and exact then locks else 0 end)
    or (select count(*) from trivia_private.estimate_results where run_id=run)<>seats
    or exists (select from trivia_private.estimate_results e
        left join r7_test.players p on p.player=e.player_id where run_id=run and (
          p.n is null or p.n>seats or submitted_count<>case when p.n<=locks then 5 else 4 end
          or total_points<>case when not exact then 0 when p.n<=locks then 5000 else 4000 end
          or rank<>case when p.n<=locks or not exact then 1 else locks+1 end
          or won is distinct from (seats>1 and p.n<=locks and exact)
          or jsonb_array_length(grades)<>5 or exists(
            select from jsonb_array_elements(grades) a where (a->>'points') is null or a?'answer'))) then
    raise exception 'Missing, duplicated or incorrect final for % players',seats;
  end if;
end
$$;
