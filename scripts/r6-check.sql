do $check$
declare p uuid:=gen_random_uuid(); peer uuid:=gen_random_uuid(); room text:=gen_random_uuid()::text; client uuid:=gen_random_uuid(); r jsonb; g text:='971560000000'; n int; who uuid;
begin
begin
foreach who in array array[p,peer] loop
n:=case when who=p then 1 else 2 end;
insert into auth.users(id,is_anonymous,created_at,updated_at) values (who,false,now(),now());
insert into public.profiles(id,display_name) values (who,'Test'||n);
insert into public.discord_links(user_id,discord_user_id,discord_username) values(who,'911200000'||n,'Test'||n);
perform public.confirm_daily_server_member(who,'911200000'||n,g);

end loop;
perform set_config('request.jwt.claim.sub',p::text,true);
set local role authenticated;
r:=public.rush_collection('{}');
if r->>'balance' is distinct from '0' then raise exception 'Unexpected starting balance'; end if;
if r->>'spending' is distinct from 'false' or r#>>'{offers,mint}' is distinct from '200' then raise exception 'Expected paused shop and current price'; end if;
if r->'offers' ? 'answer_effect_tartan_stamp' then raise exception 'Locked item offered'; end if;
r:=public.rush_collection('{"action":"track","item":"portrait_sir_waddles"}');
r:=public.rush_collection('{"action":"results"}');
if r#>>'{tracked,name}' is distinct from 'Sir Waddles' then raise exception 'Missing goal'; end if;
begin
 perform public.rush_collection('{"action":"equip","changes":{"portrait":"portrait_sir_waddles"}}');
 raise exception 'Unearned portrait';
exception when sqlstate 'PT403' then null; end;
reset role;
perform trivia_private.post_wallet_entry(p,'reward',gen_random_uuid(),'test_credit',3000,trivia_private.current_wallet_version());
update trivia_private.shop_settings set spending=true;
set local role authenticated;
begin
 perform public.buy_shop_item('answer_effect_tartan_stamp',25,gen_random_uuid());
 raise exception 'Direct purchase bypass';
exception when sqlstate 'PT403' then null; end;
reset role;
update trivia_private.collection_progress set earned=array['portrait_tartan_terror'] where player=p;
set local role authenticated;
begin
 perform public.rush_collection('{"action":"buy","items":["banner_highland_sunset","answer_effect_tartan_stamp"],"total":99}');
 raise exception 'Stale price';
exception when sqlstate 'PT409' then null; end;
begin
 perform public.rush_collection('{"action":"buy","items":["banner_highland_sunset","answer_effect_tartan_stamp"],"prices":{"banner_highland_sunset":50,"answer_effect_tartan_stamp":50},"total":100}');
 raise exception 'Unexpected item price accepted at the same total';
exception when sqlstate 'PT409' then null; end;
r:=public.rush_collection('{"action":"buy","items":["banner_highland_sunset","answer_effect_tartan_stamp"],"total":100}');
if r->>'balance' is distinct from '2900' then raise exception 'Wrong set price'; end if;
begin
 perform public.rush_collection('{"action":"buy","items":["banner_highland_sunset","answer_effect_tartan_stamp"],"total":100}');
 raise exception 'Duplicate charge';
exception when sqlstate 'PT409' then null; end;
r:=public.rush_collection('{"action":"equip","changes":{"portrait":"portrait_tartan_terror","answer_effect":"answer_effect_tartan_stamp","banner":"banner_highland_sunset"}}');
if r#>>'{worn,answer_effect}' is distinct from 'answer_effect_tartan_stamp' or r->>'balance' is distinct from '2900' then raise exception 'Style or balance'; end if;

perform public.estimate_history(g,null);

r:=public.party_rush(g,room,client,'v2:join',null,-701);
if jsonb_array_length(r->'votes') is distinct from 3 then raise exception 'No third mode';end if;
r:=public.party_rush(g,room,client,'v2:mode',(r->>'step')::uuid,2);
r:=public.party_rush(g,room,client,'v2:solo',(r->>'step')::uuid,2);
if r->>'phase' is distinct from 'estimate_question' or (r->'estimation')?'answer' then raise exception 'Bad solo start';end if;
r:=public.party_rush(g,room,client,'v2:estimate',(r->>'step')::uuid,0);
if r->>'phase' is distinct from 'estimate_guesses' then raise exception 'Solo lock';end if;
perform set_config('request.jwt.claim.sub',peer::text,true);
r:=public.party_rush(g,room,gen_random_uuid(),'v2:join',null,-701);
if jsonb_array_length(r->'players') is distinct from 2 then raise exception 'Late spectator failed';end if;
raise exception using errcode='ZX099',message='roll back test';
exception when sqlstate 'ZX099' then null;
end;
if exists(select 1 from auth.users where id in (p,peer)) then raise exception 'Undo failed';end if;
end $check$;
do $test$
declare size int; i int; mode int; room text; players uuid[]; clients uuid[]; r jsonb; g text:='971560000000'; who uuid; d text;
begin
foreach size in array array[2,4] loop
foreach mode in array array[0,1,2] loop
begin
room:=gen_random_uuid()::text;players:='{}';clients:='{}';
for i in 1..size loop
who:=gen_random_uuid();players:=array_append(players,who);clients:=array_append(clients,gen_random_uuid());d:='8999900000'||i;
insert into auth.users(id,is_anonymous,created_at,updated_at) values(who,false,now(),now());
insert into public.profiles(id,display_name) values(who,'Test'||i);
insert into public.discord_links(user_id,discord_user_id,discord_username) values(who,d,'Test'||i);
perform public.confirm_daily_server_member(who,d,g);
end loop;
set local role authenticated;
for i in 1..size loop
perform set_config('request.jwt.claim.sub',players[i]::text,true);
r:=public.party_rush(g,room,clients[i],'v2:join',null,-701);
r:=public.party_rush(g,room,clients[i],'v2:mode',(r->>'step')::uuid,mode);
end loop;
perform set_config('request.jwt.claim.sub',players[1]::text,true);
r:=public.party_rush(g,room,clients[1],'v2:view',null,-701);
if jsonb_array_length(r->'players') is distinct from size then raise exception 'roster';end if;
r:=public.party_rush(g,room,clients[1],'v2:start',(r->>'step')::uuid,mode);
if r->>'phase' is null or r->>'phase'='lobby' or (mode=2 and (r->>'phase'<>'estimate_question' or (r->'estimation')?'answer')) then raise exception 'mode %, group %',mode,size;end if;
if mode=2 then
for i in 1..size loop
perform set_config('request.jwt.claim.sub',players[i]::text,true);
r:=public.party_rush(g,room,clients[i],'v2:estimate',(r->>'step')::uuid,i);
end loop;
if r->>'phase' is distinct from 'estimate_guesses' then raise exception 'lock';end if;
end if;
raise exception using errcode='ZX099',message='roll back test';
exception when sqlstate 'ZX099' then null;
end;
end loop;
end loop;
end $test$;
