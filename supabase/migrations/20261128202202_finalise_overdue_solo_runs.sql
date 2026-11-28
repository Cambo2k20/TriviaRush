create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule('finalise-overdue-solo-runs', '* * * * *', $job$
  select trivia_private.finalise_solo_game(due.id, due.ends_at)
  from (
    select id, ends_at
    from public.game_runs
    where status = 'active' and ends_at <= statement_timestamp()
    order by ends_at, id
    limit 100
    for update skip locked
  ) as due;
$job$);
