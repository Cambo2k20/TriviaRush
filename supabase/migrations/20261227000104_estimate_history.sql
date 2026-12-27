create function trivia_private.estimate_personal(guild text,run uuid) returns jsonb language sql stable set search_path='' as $$
  select to_jsonb(stats) from (
    select count(*)::int games,max(z.total_points) best,
      max(z.total_points) filter(where g.run_id is distinct from run::uuid) previous,
      round(avg(z.total_points))::int average,sum(z.exact_count)::int exact,
      sum(z.bullseye_count)::int bullseyes,sum(z.submitted_count)::int submitted
    from trivia_private.estimate_results z join trivia_private.estimate_games g using(run_id)
    join trivia_private.daily_server_members m on m.guild_id=g.guild_id and m.player_id=z.player_id
    where g.guild_id=guild and z.player_id=auth.uid() and m.expires_at>statement_timestamp()
      and g.player_count=1 and not z.left_early having count(*)>0
  ) stats
$$;
revoke all on function trivia_private.estimate_personal(text,uuid) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION trivia_private.party_with_mastery(guild text, instance text, client uuid, action text, expected uuid, pick integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result jsonb := trivia_private.party_with_rewards(guild,instance,client,action,expected,pick);
  roster jsonb;
begin
  if result->>'phase' = 'final' then
    result := result || trivia_private.party_category_fields(guild,instance,result);
  end if;
  if result->>'phase' in ('lobby','standings','final')
      and (result->>'membership_expires_at')::timestamptz > clock_timestamp() then
    select jsonb_agg(item || trivia_private.party_title(s.player_id)
      || case when result->>'phase' = 'lobby' then trivia_private.party_cosmetics(s.player_id)
              else '{}'::jsonb end order by ord)
      into roster
      from jsonb_array_elements(result->'players') with ordinality members(item,ord)
      join trivia_private.party_rooms r on r.guild_id=guild and r.instance_id=instance
        and r.step=(result->>'step')::uuid
      left join trivia_private.party_seats s on s.room_id=r.id and s.seat=(item->>'seat')::bigint;
    if roster is not null then
      result := jsonb_set(result,'{players}',roster);
    end if;
  end if;
  if result->>'phase'='lobby' and result?'solo_stats' and jsonb_array_length(result->'votes')=3 then
    result:=result||jsonb_build_object('solo_stats',coalesce(nullif(result->'solo_stats','null'),'{}')||jsonb_build_object('give_or_take',trivia_private.estimate_personal(guild,null)));
    if result->>'mode'='give_or_take' then result:=result-'next_picker'; end if;
  elsif result->>'phase'<>'lobby' and result?'players' then
    if result->>'phase'='estimate_final' and result->>'solo'='true' and exists(select from jsonb_array_elements(result->'players') p where p->'seat'=result->'me' and p->>'playing'='true') then
      result:=jsonb_set(result,'{estimation,personal}',coalesce(trivia_private.estimate_personal(guild,(result#>>'{estimation,run_id}')::uuid),'null'));
    end if;
    select jsonb_agg(case when item->>'name' is not null and s.player_id is not null then
      item||jsonb_strip_nulls(jsonb_build_object('matchLook',trivia_private.party_cosmetics(s.player_id)->'cosmetics')) else item end order by ord)
     into roster from jsonb_array_elements(result->'players') with ordinality members(item,ord)
     join trivia_private.party_rooms r on r.guild_id=guild and r.instance_id=instance and r.step=(result->>'step')::uuid
     left join trivia_private.party_seats s on s.room_id=r.id and s.seat=(item->>'seat')::bigint;
    if roster is not null then result:=jsonb_set(result,'{players}',roster); end if;
  end if;
  return result;

end;
$function$
;


create function trivia_private.read_estimates(p_guild text,p_before uuid) returns jsonb language sql stable security definer set search_path='' return trivia_private.estimate_history(p_guild,p_before);
create function public.estimate_history(p_guild text,p_before uuid default null) returns jsonb language sql stable security invoker set search_path='' return trivia_private.read_estimates(p_guild,p_before);
revoke all on function public.estimate_history(text,uuid),trivia_private.read_estimates(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.estimate_history(text,uuid),trivia_private.read_estimates(text,uuid) to authenticated;
