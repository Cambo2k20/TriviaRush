-- Read or replace the existing private goal without settling portrait discoveries.
-- A null change is strictly read-only. Serialise writes with rush_collection.
create function trivia_private.my_tracked_award(p_change jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := trivia_private.shop_player();
  previous text;
  selected text;
begin
  if p_change is not null then
    if jsonb_typeof(p_change) <> 'object' or not (p_change ?& array['expected','title'])
       or p_change - 'expected' - 'title' <> '{}'::jsonb then
      raise exception using errcode='PT400', message='Invalid goal change';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(me::text,8462));
  end if;
  select tracked into previous from trivia_private.collection_progress where player=me;
  if p_change is null then
    return jsonb_build_object('track',previous);
  end if;
  if previous is distinct from (p_change->>'expected') then
    raise exception using errcode='PT409',message='Goal changed elsewhere';
  end if;
  selected := p_change->>'title';
  if selected is null then
    if not exists (select from trivia_private.achievement_titles where id=previous
                   union all select from trivia_private.mastery_titles where id=previous) then
      raise exception using errcode='PT400',message='Choose an award goal';
    end if;
  elsif not exists (
    select from trivia_private.achievement_titles t where t.id=selected and not exists
      (select from trivia_private.achievement_unlocks where player_id=me and title_id=t.id)
    union all
    select from trivia_private.mastery_titles t where t.id=selected and not exists
      (select from trivia_private.mastery_unlocks where player_id=me and title_id=t.id)
  ) then
    raise exception using errcode='PT400',message='Choose an unearned award';
  end if;
  insert into trivia_private.collection_progress(player,tracked) values (me,selected)
    on conflict (player) do update set tracked=excluded.tracked;
  return jsonb_build_object('track',selected);
end;
$$;

create function public.my_tracked_award(p_change jsonb)
returns jsonb language sql security invoker set search_path = ''
return trivia_private.my_tracked_award(p_change);

revoke all on function trivia_private.my_tracked_award(jsonb),public.my_tracked_award(jsonb)
  from public,anon,authenticated,service_role;
grant execute on function trivia_private.my_tracked_award(jsonb),public.my_tracked_award(jsonb)
  to authenticated;
