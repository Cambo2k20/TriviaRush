-- Older links captured Discord's display name. Only a verified Discord
-- /users/@me response supplies the account handle.
alter table public.discord_links add column discord_handle text;

create view trivia_private.discord_player_names as
select user_id, jsonb_strip_nulls(jsonb_build_object(
  'username', nullif(discord_handle, ''),
  'display_name', nullif(discord_username, '')
)) as discord_identity
from public.discord_links;

revoke all on trivia_private.discord_player_names from public, anon, authenticated;

create function public.get_my_discord_identity()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select discord_identity from trivia_private.discord_player_names where user_id = auth.uid();
$$;
revoke all on function public.get_my_discord_identity() from public, anon, authenticated;
grant execute on function public.get_my_discord_identity() to authenticated, service_role;

drop function public.get_leaderboard_v2(text, text, integer);
create function public.get_leaderboard_v2(p_period text DEFAULT 'all'::text, p_category text DEFAULT 'overall'::text, p_limit integer DEFAULT 20)
 RETURNS TABLE(leaderboard_rank bigint, display_name text, account_number bigint, high_score bigint, accuracy_percent numeric, best_streak integer, games_played bigint, is_current_player boolean, discord_identity jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    r.leaderboard_rank,
    r.display_name,
    r.account_number,
    r.high_score,
    r.accuracy_percent,
    r.best_streak,
    r.games_played,
    (
      r.player_id =
      auth.uid()
    ) as is_current_player, names.discord_identity

  from trivia_private.leaderboard_rankings_v2(
    p_period,
    p_category
  ) r
  left join trivia_private.discord_player_names names on names.user_id = r.player_id

  order by
    r.leaderboard_rank,
    r.account_number

  limit least(
    greatest(
      coalesce(p_limit, 20),
      1
    ),
    100
  );
$function$;
revoke all on function public.get_leaderboard_v2(text, text, integer) from public, anon, authenticated;
grant execute on function public.get_leaderboard_v2(text, text, integer) to anon, authenticated, service_role;

drop function public.get_my_leaderboard_rank_v2(text, text);
create function public.get_my_leaderboard_rank_v2(p_period text DEFAULT 'all'::text, p_category text DEFAULT 'overall'::text)
 RETURNS TABLE(leaderboard_rank bigint, display_name text, account_number bigint, high_score bigint, accuracy_percent numeric, best_streak integer, games_played bigint, is_current_player boolean, discord_identity jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    r.leaderboard_rank,
    r.display_name,
    r.account_number,
    r.high_score,
    r.accuracy_percent,
    r.best_streak,
    r.games_played,
    true as is_current_player, names.discord_identity

  from trivia_private.leaderboard_rankings_v2(
    p_period,
    p_category
  ) r
  left join trivia_private.discord_player_names names on names.user_id = r.player_id

  where r.player_id = auth.uid()

  limit 1;
$function$;
revoke all on function public.get_my_leaderboard_rank_v2(text, text) from public, anon, authenticated;
grant execute on function public.get_my_leaderboard_rank_v2(text, text) to authenticated, service_role;

drop function public.get_duel_leaderboard_v2(text, integer);
create function public.get_duel_leaderboard_v2(p_match_format text DEFAULT 'all'::text, p_limit integer DEFAULT 20)
 RETURNS TABLE(leaderboard_rank bigint, display_name text, account_number bigint, wins bigint, draws bigint, losses bigint, matches_played bigint, win_rate numeric, total_duel_score bigint, is_provisional boolean, is_current_player boolean, discord_identity jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if lower(coalesce(p_match_format, 'all')) not in ('all', 'live', 'turn_based') then
    raise exception 'Unknown multiplayer leaderboard format';
  end if;

  return query
  select
    r.leaderboard_rank,
    r.display_name,
    r.account_number,
    r.wins,
    r.draws,
    r.losses,
    r.matches_played,
    r.win_rate,
    r.total_duel_score,
    r.is_provisional,
    r.player_id = auth.uid(), names.discord_identity
  from trivia_private.duel_rankings_v2(lower(p_match_format)) r
  left join trivia_private.discord_player_names names on names.user_id = r.player_id
  order by r.leaderboard_rank, r.account_number
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
end;
$function$;
revoke all on function public.get_duel_leaderboard_v2(text, integer) from public, anon, authenticated;
grant execute on function public.get_duel_leaderboard_v2(text, integer) to anon, authenticated, service_role;
