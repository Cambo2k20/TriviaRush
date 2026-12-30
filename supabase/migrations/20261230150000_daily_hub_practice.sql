-- Past Dailies use a bounded, personal practice record. The ranked engine,
-- standings and streak queries never read this table. No reward hooks.
create table trivia_private.daily_hub_practice_runs (
  player_id uuid not null references public.profiles(id) on delete cascade,
  pack_day date not null,
  mode text not null,
  run_no integer not null default 1 check (run_no > 0),
  opened_at timestamptz,
  answers jsonb not null default '[]' check (jsonb_typeof(answers)='array' and jsonb_array_length(answers)<=5),
  points integer not null default 0 check (points between 0 and 5000),
  correct_count smallint not null default 0 check (correct_count between 0 and 5),
  primary key (player_id,pack_day,mode),
  foreign key (mode,pack_day) references trivia_private.daily_hub_packs(mode,pack_day),
  check (jsonb_array_length(answers)<5 or opened_at is null)
);
alter table trivia_private.daily_hub_practice_runs enable row level security;
revoke all on trivia_private.daily_hub_practice_runs from public,anon,authenticated,service_role;

create function trivia_private.daily_hub_practice_player()
returns uuid language plpgsql stable set search_path='' as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or not exists (
    select 1 from auth.users u join public.profiles p on p.id=u.id
    where u.id=viewer and not u.is_anonymous and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
  ) then
    raise exception using errcode='PT403',message='Sign in to access past challenges';
  end if;
  return viewer;
end;
$$;
revoke all on function trivia_private.daily_hub_practice_player() from public,anon,authenticated,service_role;

-- Include the leading and trailing week of the requested month, but never
-- return tomorrow's availability, cards, answers or anyone else's results.
create function trivia_private.read_daily_hub_calendar(p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  viewer uuid := trivia_private.daily_hub_practice_player();
  today date := (statement_timestamp() at time zone 'UTC')::date;
  first_day date;
  month_start date;
  from_day date;
  to_day date;
  entries jsonb;
begin
  select min(pack_day) into first_day from trivia_private.daily_hub_packs where pack_day<=today;
  if p_month is not null and (not isfinite(p_month) or p_month>today) then
    raise exception using errcode='22023',message='Invalid calendar month';
  end if;
  month_start:=date_trunc('month',greatest(coalesce(p_month,today),coalesce(first_day,today))::timestamp)::date;
  from_day:=date_trunc('week',month_start::timestamp)::date;
  to_day:=least(today,date_trunc('week',month_start+interval '1 month - 1 day')::date+6);
  select coalesce(jsonb_agg(jsonb_build_object(
    'day',p.pack_day,'mode',p.mode,'ranked',a.finished_at is not null,
    'practised',coalesce(r.run_no>1 or jsonb_array_length(r.answers)=5,false),
    'in_progress',coalesce(jsonb_array_length(r.answers)<5,false),
    'run_no',r.run_no,'score',case when jsonb_array_length(r.answers)=5 then r.points end
  ) order by p.pack_day,p.mode),'[]'::jsonb) into entries
  from trivia_private.daily_hub_packs p
  left join trivia_private.daily_hub_attempts a
    on a.player_id=viewer and a.mode=p.mode and a.pack_day=p.pack_day
  left join trivia_private.daily_hub_practice_runs r
    on r.player_id=viewer and r.mode=p.mode and r.pack_day=p.pack_day
  where p.pack_day between from_day and to_day;
  return jsonb_build_object('today',today,'first_day',first_day,'month',month_start,'entries',entries);
end;
$$;

-- Allowlist only the current card. The same sanitized fields are used in
-- the answer review. Source, answer and explanation appear only after lock.
create function trivia_private.daily_hub_practice_question(p_mode text,c jsonb,start_tick integer)
returns jsonb language sql immutable set search_path='' as $$
  select case when p_mode='trivia' then jsonb_build_object(
    'prompt',c->'prompt','category_id',c->'category_id','options',c->'options')
  else jsonb_strip_nulls(jsonb_build_object(
    'prompt',c->'prompt','category_id',c->'category_id','unit',c->'unit','count_label',c->'count_label',
    'scale',c->'scale','precision',c->'precision','min',c->'min','max',c->'max',
    'step',c->'step','start_tick',start_tick)) end;
$$;
revoke all on function trivia_private.daily_hub_practice_question(text,jsonb,integer)
  from public,anon,authenticated,service_role;

create function trivia_private.play_daily_hub_practice(
  p_mode text,p_day date,p_action text,p_run integer,p_position integer,p_pick integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  player uuid := trivia_private.daily_hub_practice_player();
  now_at timestamptz := statement_timestamp();
  today date := (now_at at time zone 'UTC')::date;
  pack trivia_private.daily_hub_packs%rowtype;
  r trivia_private.daily_hub_practice_runs%rowtype;
  base jsonb;
  c jsonb;
  review jsonb;
  n integer;
  seconds integer := case when p_mode='trivia' then 15 else 20 end;
  pick integer;
  hit boolean;
  earned integer;
  duration_ms integer;
  grade record;
begin
  if p_day is null or not isfinite(p_day) or p_day>=today or p_mode is null
     or p_mode not in ('trivia','estimate') or p_action is null
     or p_action not in ('view','start','answer','next','replay') then
    raise exception using errcode='22023',message='Practice is only available for past daily challenges';
  end if;
  if p_action in ('answer','next') and (p_position is null or p_position not between 1 and 5) then
    raise exception using errcode='22023',message='Invalid practice position';
  end if;
  if p_action='answer' and (p_pick is null or p_pick<0 or (p_mode='trivia' and p_pick>2)) then
    raise exception using errcode='22023',message='Invalid practice answer';
  end if;
  select * into pack from trivia_private.daily_hub_packs where mode=p_mode and pack_day=p_day;
  if not found then
    raise exception using errcode='22023',message='No practice challenge for this date';
  end if;
  if p_action='start' then
    insert into trivia_private.daily_hub_practice_runs(player_id,pack_day,mode,opened_at)
      values(player,p_day,p_mode,now_at) on conflict do nothing;
  end if;
  select * into r from trivia_private.daily_hub_practice_runs
    where player_id=player and pack_day=p_day and mode=p_mode for update;
  if not found or (p_action<>'start' and p_run is distinct from r.run_no) then
    raise exception using errcode='PT409',message='Refresh your practice calendar';
  end if;
  n:=jsonb_array_length(r.answers);
  if p_action='replay' then
    if n<>5 then
      raise exception using errcode='PT409',message='Finish this practice run first';
    end if;
    now_at:=clock_timestamp();
    update trivia_private.daily_hub_practice_runs set
      run_no=run_no+1,opened_at=now_at,answers='[]',points=0,correct_count=0
      where player_id=player and pack_day=p_day and mode=p_mode returning * into r;
  elsif r.opened_at is null then
    if p_action='next' and p_position=n and n<5 then
      now_at:=clock_timestamp();
      update trivia_private.daily_hub_practice_runs set opened_at=now_at
        where player_id=player and pack_day=p_day and mode=p_mode returning * into r;
    elsif p_action='answer' and p_position>n then
      raise exception using errcode='PT409',message='Open the next practice question first';
    end if;
  elsif now_at>=r.opened_at+make_interval(secs=>seconds)
     or (p_action='answer' and p_position=n+1) then
    c:=pack.cards->n;
    if now_at<r.opened_at+make_interval(secs=>seconds) then pick:=p_pick; end if;
    review:=jsonb_build_object('position',n+1,'prompt',c->'prompt','question',
      trivia_private.daily_hub_practice_question(p_mode,c,pack.start_ticks[n+1]));
    if p_mode='trivia' then
      duration_ms:=least(seconds*1000,greatest(0,floor(extract(epoch from (now_at-r.opened_at))*1000)))::int;
      hit:=coalesce(pick=(c->>'correct_index')::int,false);
      earned:=case when hit then 100+greatest(0,20-ceil(greatest(0,duration_ms-500)/725.0)::int) else 0 end;
      review:=review||jsonb_build_object('choice',c->'options'->pick,
        'correct_answer',c->'options'->((c->>'correct_index')::int),'is_correct',hit);
    else
      select * into grade from trivia_private.estimate_grade(c,pick);
      hit:=grade.exact;
      earned:=grade.points;
      review:=review||jsonb_build_object('estimate',grade.estimate,'delta',grade.delta,'answer',c->'answer',
        'exact',grade.exact,'bullseye',grade.bullseye,'source',trivia_private.estimate_source(c));
    end if;
    review:=review||jsonb_build_object('points',earned,'explanation',c->'explanation');
    update trivia_private.daily_hub_practice_runs set answers=answers||jsonb_build_array(review),
      points=points+earned,correct_count=correct_count+hit::int,opened_at=null
      where player_id=player and pack_day=p_day and mode=p_mode returning * into r;
  elsif p_action='answer' and p_position>n+1 then
    raise exception using errcode='PT409',message='Refresh your practice run';
  end if;

  n:=jsonb_array_length(r.answers);
  base:=jsonb_build_object('practice',true,'run_no',r.run_no,'mode',p_mode,'day',p_day,
    'server_now',now_at,'question_count',5,'review',r.answers,'points',r.points,'correct_count',r.correct_count);
  if n=5 then return base||jsonb_build_object('status','complete'); end if;
  if r.opened_at is null then return base||jsonb_build_object('status','reveal','position',n); end if;
  return base||jsonb_build_object('status','playing','position',n+1,
    'deadline',r.opened_at+make_interval(secs=>seconds),
    'question',trivia_private.daily_hub_practice_question(p_mode,pack.cards->n,pack.start_ticks[n+1]));
end;
$$;

create function public.daily_hub_calendar(p_month date default null)
returns jsonb language sql stable security invoker set search_path=''
return trivia_private.read_daily_hub_calendar(p_month);

create function public.daily_hub_practice(
  p_mode text,p_day date,p_action text default 'start',p_run integer default null,
  p_position integer default null,p_pick integer default null
) returns jsonb language sql security invoker set search_path=''
return trivia_private.play_daily_hub_practice(p_mode,p_day,p_action,p_run,p_position,p_pick);

revoke all on function public.daily_hub_calendar(date),trivia_private.read_daily_hub_calendar(date),
  public.daily_hub_practice(text,date,text,integer,integer,integer),
  trivia_private.play_daily_hub_practice(text,date,text,integer,integer,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.daily_hub_calendar(date),trivia_private.read_daily_hub_calendar(date),
  public.daily_hub_practice(text,date,text,integer,integer,integer),
  trivia_private.play_daily_hub_practice(text,date,text,integer,integer,integer) to authenticated;
