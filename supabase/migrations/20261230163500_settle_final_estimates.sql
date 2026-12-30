-- Once a fifth estimate is accepted the result belongs to this run, even if
-- every client disappears during the guesses screen. Keep the existing
-- grading, eligibility, archive and presentation clocks in estimate_turn.
create function trivia_private.estimate_pending(r trivia_private.party_rooms)
returns boolean language sql stable set search_path='' as $$
  select r.qno=5 and r.phase in ('estimate_question','estimate_guesses') and
    exists (select from trivia_private.estimate_rounds q
            where q.room_id=r.id and q.number=5 and q.opened_at is not null
              and q.released_at is null and
              (r.phase='estimate_guesses' or exists (
                select from trivia_private.estimate_entries e
                where e.room_id=q.room_id and e.number=5 and e.accepted_at is not null)))
$$;

-- The caller holds this room FOR UPDATE. An expired partial fifth first
-- enters guesses. Never compress those two seconds or advance earlier cards.
create function trivia_private.advance_final_estimate(r trivia_private.party_rooms)
returns trivia_private.party_rooms language plpgsql set search_path='' as $$
declare
  t timestamptz := clock_timestamp();
begin
  if r.expires_at<=t and trivia_private.estimate_pending(r) then
    return trivia_private.estimate_turn(r,null,null,'view',null,t);
  end if;
  return r;
end
$$;

-- Keep the current Discord and private-room admission checks intact. The
-- ordinary request path already owns the row lock. Protect BOTH reset paths
-- before they can cascade through party_seats and estimate_entries.
do $patch$
declare
  src text := pg_get_functiondef('trivia_private.party_request(text,text,uuid,text,uuid,int)'::regprocedure);
  solo text := 'if r.phase<>''lobby'' and cardinality(r.pick_order)=1 and not exists (';
  stale text := 'if r.touched<t-interval ''2 minutes'' and r.phase<>''lobby'' then';
begin
  if strpos(src,solo)=0 or strpos(src,stale)=0 or strpos(src,'Invalid private room')=0 then
    raise exception 'Review party_request reset paths before upgrading';
  end if;
  src := replace(src,solo,$body$if r.qno=5 and r.phase in ('estimate_question','estimate_guesses') then
    r:=trivia_private.advance_final_estimate(r);
  end if;
  if r.phase<>'lobby' and cardinality(r.pick_order)=1
     and not trivia_private.estimate_pending(r) and not exists ($body$);
  src := replace(src,stale,$body$if r.touched<t-interval '2 minutes' and r.phase<>'lobby'
     and not trivia_private.estimate_pending(r) then$body$);
  execute src;
  -- A deliberate exit still marks left_early. A dropped connection does not.
  src := pg_get_functiondef('trivia_private.estimate_leave(text,text,uuid)'::regprocedure);
  if strpos(src,'if cardinality(r.pick_order)=1 then')=0 then raise exception 'Review estimate_leave'; end if;
  execute replace(src,'if cardinality(r.pick_order)=1 then',
    'if cardinality(r.pick_order)=1 and not trivia_private.estimate_pending(r) then');
end
$patch$;

create index party_due_estimate on trivia_private.party_rooms(expires_at,id)
  where qno=5 and phase in ('estimate_question','estimate_guesses');

create function trivia_private.settle_final_estimates()
returns integer language plpgsql set search_path='' as $$
declare
  r trivia_private.party_rooms%rowtype;
  processed integer := 0;
begin
  -- Re-read the authoritative phase and deadline under the same lock as
  -- party_request. SKIP LOCKED leaves busy rooms for the next invocation.
  for r in select p.* from trivia_private.party_rooms p
    where p.qno=5 and p.phase in ('estimate_question','estimate_guesses')
      and p.expires_at<=statement_timestamp() and trivia_private.estimate_pending(p)
    order by p.expires_at,p.id limit 64 for update of p skip locked
  loop
    begin
      perform trivia_private.advance_final_estimate(r);
      processed := processed+1;
    exception when others then
      -- Roll back just this room. Its unreleased round remains eligible.
      raise warning 'Final estimate deferred (SQLSTATE %)', SQLSTATE;
    end;
  end loop;
  return processed;
end
$$;

create function trivia_private.clear_idle_parties()
returns void language sql set search_path='' as $$
  delete from trivia_private.party_rooms r using (
    select p.id from trivia_private.party_rooms p
    where p.touched<statement_timestamp()-interval '1 hour'
      and not trivia_private.estimate_pending(p)
    for update of p skip locked
  ) idle where r.id=idle.id
$$;

revoke all on function trivia_private.estimate_pending(trivia_private.party_rooms),
  trivia_private.advance_final_estimate(trivia_private.party_rooms),
  trivia_private.settle_final_estimates(), trivia_private.clear_idle_parties()
  from public, anon, authenticated;

do $schedule$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('settle-final-estimates','5 seconds',
      'select trivia_private.settle_final_estimates()');
    perform cron.schedule('clear-idle-activity-parties','17 * * * *',
      'select trivia_private.clear_idle_parties()');
  end if;
end
$schedule$;
