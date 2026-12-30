-- Extend only this player's released, graded estimates on the final screen.
-- The rematch vote and deadline continue to be handled by estimate_turn.
CREATE OR REPLACE FUNCTION trivia_private.estimate_final_fields(r trivia_private.party_rooms, run uuid, me bigint, t timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  winners jsonb;
  awards jsonb;
  review jsonb;
  session_stats jsonb;
begin
  select jsonb_agg(s.seat order by s.seat) into winners
    from trivia_private.estimate_results z join trivia_private.party_seats s on s.player_id=z.player_id
    where z.run_id=run and z.won and s.room_id=r.id and s.playing;
  with scores as (
    select s.seat,a.id,a.amount,max(a.amount) over(partition by a.id) as highest
    from trivia_private.estimate_results z join trivia_private.party_seats s on s.player_id=z.player_id
    cross join lateral (values ('closest_calls',z.closest_count),('bullseyes',z.bullseye_count)) a(id,amount)
    where z.run_id=run and s.room_id=r.id and s.playing
  ), best as (
    select id,amount,jsonb_agg(seat order by seat) as seats from scores
    where amount=highest and highest>0 group by id,amount
  )
  select jsonb_agg(jsonb_build_object('id',id,'seats',seats,'count',amount) order by id)
    into awards from best;

  select jsonb_agg(jsonb_build_object('number',q.number,'prompt',q.card->'prompt',
    'unit',q.card->'unit','answer',q.card->'answer','estimate',e.grade->'estimate',
    'points',e.grade->'points','delta',e.grade->'delta','precision',q.card->'precision',
    'explanation',q.card->'explanation','source',trivia_private.estimate_source(q.card))
    || case when q.card ? 'count_label' then jsonb_build_object('count_label',q.card->'count_label')
            else '{}'::jsonb end order by q.number)
    into review
    from trivia_private.estimate_rounds q join trivia_private.estimate_entries e using(room_id,number)
    join trivia_private.party_seats owner on owner.room_id=e.room_id and owner.seat=e.seat
    where r.phase='estimate_final' and q.room_id=r.id and q.run_id=run
      and q.released_at is not null and e.grade is not null and e.seat=me
      and owner.player_id=auth.uid() and owner.playing;

  -- Grace lets a player finish. A fresh membership is required for session history.
  if exists (select from trivia_private.party_access where guild_id=r.guild_id
        and player_id=auth.uid() and expires_at>t) then
    select jsonb_agg(to_jsonb(summary) order by summary.seat) into session_stats from (
      select s.seat,count(*) as games,count(*) filter(where z.won) as wins,
        round(avg(z.total_points),2) as average_score
      from trivia_private.estimate_games g join trivia_private.estimate_results z using(run_id)
      join trivia_private.party_seats s on s.player_id=z.player_id and s.room_id=g.room_id
      join trivia_private.party_access m on m.guild_id=g.guild_id and m.player_id=s.player_id
      where g.player_count>1 and g.room_id=r.id and g.guild_id=r.guild_id and m.expires_at>t
        and (s.playing or s.seen>t-interval '16 seconds')
      group by s.seat
    ) summary;
  end if;
  return jsonb_build_object('winners',coalesce(winners,'[]'),'awards',coalesce(awards,'[]'),
    'review',coalesce(review,'[]'),'session',coalesce(session_stats,'[]'));
end;
$function$;
