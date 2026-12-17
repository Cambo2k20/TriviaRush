-- Public names are independent of Discord. Consent is tied to the current
-- handle and the time permission was given. Changing a handle invalidates consent, even if it is changed back.
alter table public.discord_links add column share_handle_since timestamptz;

create or replace view trivia_private.discord_player_names as
select user_id, jsonb_build_object('username',discord_handle) as discord_identity
from public.discord_links
where share_handle_since is not null and nullif(discord_handle,'') is not null;
revoke all on trivia_private.discord_player_names from public, anon, authenticated;

create or replace function public.get_my_discord_identity()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'username',nullif(discord_handle,''),'display_name',nullif(discord_username,'')
  )) from public.discord_links where user_id=auth.uid();
$$;

create function trivia_private.reset_handle_consent()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.discord_handle is distinct from old.discord_handle then
    new.share_handle_since := null;
  end if;
  return new;
end;
$$;
revoke all on function trivia_private.reset_handle_consent() from public, anon, authenticated;
create trigger reset_handle_consent before update of discord_handle on public.discord_links
for each row execute function trivia_private.reset_handle_consent();

-- A Discord-only account has an internal routing address, never a real mailbox.
create function trivia_private.guard_alert_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email_enabled and exists (
    select 1 from auth.users where id=new.player_id and lower(email) like '%@triviarush.internal'
  ) then
    new.email_enabled := false;
  end if;
  return new;
end;
$$;
revoke all on function trivia_private.guard_alert_email() from public, anon, authenticated;
create trigger guard_alert_email before insert or update on public.notification_preferences
for each row execute function trivia_private.guard_alert_email();
update public.notification_preferences p set email_enabled=false
from auth.users u where p.player_id=u.id and p.email_enabled and lower(u.email) like '%@triviarush.internal';

create table trivia_private.player_blocks (
  owner_id uuid references public.profiles on delete cascade,
  blocked_id uuid references public.profiles on delete cascade,
  primary key(owner_id,blocked_id), check(owner_id<>blocked_id)
);
create index player_blocks_target on trivia_private.player_blocks(blocked_id);
create table trivia_private.player_reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid references auth.users on delete set null,
  subject uuid references public.profiles on delete set null,
  kind text not null check(kind in ('name','conduct','bug')),
  details text not null check(char_length(details) between 5 and 500),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index reports_by_reporter on trivia_private.player_reports(reporter,created_at);
create index reports_by_subject on trivia_private.player_reports(subject);
create table trivia_private.account_requests (
  player_id uuid primary key references auth.users on delete cascade,
  reference uuid unique not null default gen_random_uuid(),
  action text not null check(action in ('delete','unlink')),
  requested_at timestamptz not null default now()
);
alter table trivia_private.player_blocks enable row level security;
alter table trivia_private.player_reports enable row level security;
alter table trivia_private.account_requests enable row level security;
revoke all on trivia_private.player_blocks, trivia_private.player_reports,
  trivia_private.account_requests from public, anon, authenticated;

create function trivia_private.blocked(a uuid,b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from trivia_private.player_blocks
    where (owner_id=a and blocked_id=b) or (owner_id=b and blocked_id=a));
$$;
revoke all on function trivia_private.blocked(uuid,uuid) from public, anon, authenticated;

create function trivia_private.enforce_player_blocks() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  denied boolean;
begin
  if tg_table_name='friendships' then
    denied := trivia_private.blocked(new.requester_id,new.addressee_id);
  elsif tg_table_name='notifications' then
    if trivia_private.blocked(new.actor_id,new.recipient_id) then return null; end if;
    return new;
  else
    if new.status in ('completed','cancelled') then return new; end if;
    denied := trivia_private.blocked(new.host_id,new.guest_id)
      or trivia_private.blocked(new.host_id,new.invited_player_id);
  end if;
  if denied then raise exception using errcode='PT403', message='This player is unavailable'; end if;
  return new;
end;
$$;
revoke all on function trivia_private.enforce_player_blocks() from public, anon, authenticated;
create trigger check_new_friend before insert or update on public.friendships
for each row execute function trivia_private.enforce_player_blocks();
create trigger check_new_duel before insert or update of guest_id,invited_player_id,host_id on public.duel_matches
for each row execute function trivia_private.enforce_player_blocks();
create trigger filter_notifications before insert on public.notifications
for each row execute function trivia_private.enforce_player_blocks();

-- Only narrow, invoker-rights wrappers live in the API schema. Do not
-- grant client roles USAGE on the existing trivia_private schema.
create schema player_controls;
revoke all on schema player_controls from public, anon, authenticated;
grant usage on schema player_controls to authenticated;

create function player_controls.get_player_privacy() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'linked', d.user_id is not null,
    'handle', d.discord_handle,
    'shared', d.share_handle_since is not null,
    'blocked', coalesce((select jsonb_agg(p.account_number order by p.account_number)
      from trivia_private.player_blocks b join public.profiles p on b.blocked_id=p.id
      where b.owner_id=u.id),'[]'),
    'request', r.action, 'reference', r.reference
  ) from auth.users u
  left join public.discord_links d on d.user_id=u.id
  left join trivia_private.account_requests r on r.player_id=u.id
  where u.id=auth.uid();
$$;

-- No caller-supplied owner ID. Clients never have access to the private tables.
create function player_controls.set_discord_visibility(p_handle text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.discord_links set share_handle_since=case when p_handle is not null then now() end
  where user_id=auth.uid() and (p_handle is null or (
    discord_handle=nullif(p_handle,'') and not exists (
      select 1 from trivia_private.account_requests where player_id=auth.uid()
    )
  ));
  if not found then raise exception 'Reopen Account to check your Discord name'; end if;
end;
$$;

create function player_controls.set_player_block(p_number bigint, p_block boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := trivia_private.require_permanent_player(); other uuid;
begin
  select id into other from public.profiles where account_number=p_number;
  if other is null or other=me or p_block is null then raise exception 'Choose another player'; end if;
  if not p_block then
    delete from trivia_private.player_blocks where owner_id=me and blocked_id=other;
    return;
  end if;
  perform id from public.profiles where id in (me,other) order by id for update;
  insert into trivia_private.player_blocks values (me,other) on conflict do nothing;
  delete from public.friendships where (requester_id=me and addressee_id=other)
    or (requester_id=other and addressee_id=me);
  update public.duel_matches set status='cancelled',closed_at=now(),closed_reason='declined'
    where status in ('waiting','host_turn','awaiting_response')
    and ((host_id=me and invited_player_id=other) or (host_id=other and invited_player_id=me));
  delete from public.notifications where (actor_id=me and recipient_id=other)
     or (actor_id=other and recipient_id=me);
end;
$$;

create function player_controls.report_player_issue(p_kind text,p_number bigint,p_details text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); other uuid; receipt uuid;
begin
  perform 1 from auth.users where id=me for update;
  if not found then raise exception 'Sign in to report'; end if;
  if (select count(*) from trivia_private.player_reports
      where reporter=me and created_at>now()-interval '1 hour') >= 5 then
    raise exception using errcode='PT429', message='Please use support email for additional reports';
  end if;
  if p_kind <> 'bug' then
    select id into other from public.profiles where account_number=p_number;
    if other is null or other=me then raise exception 'Choose another player'; end if;
  end if;
  insert into trivia_private.player_reports(reporter,subject,kind,details)
    values(me,other,p_kind,btrim(p_details)) returning id into receipt;
  return receipt;
end;
$$;

create function player_controls.request_account_action(p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  perform 1 from auth.users where id=me for update;
  if not found then raise exception 'Sign in first'; end if;
  if p_action='cancel' then
    delete from trivia_private.account_requests where player_id=me;
    return;
  end if;
  if p_action='unlink' and not exists(select 1 from public.discord_links where user_id=me) then
    raise exception 'No linked account';
  end if;
  insert into trivia_private.account_requests(player_id,action) values(me,p_action);
  update public.discord_links set share_handle_since=null where user_id=me;
end;
$$;

revoke all on function
  player_controls.get_player_privacy(),
  player_controls.set_discord_visibility(text),
  player_controls.set_player_block(bigint,boolean),
  player_controls.report_player_issue(text,bigint,text),
  player_controls.request_account_action(text) from public,anon,authenticated;
grant execute on function
  player_controls.get_player_privacy(),
  player_controls.set_discord_visibility(text),
  player_controls.set_player_block(bigint,boolean),
  player_controls.report_player_issue(text,bigint,text),
  player_controls.request_account_action(text) to authenticated;

create function public.get_player_privacy() returns jsonb
language sql security invoker set search_path = '' as $$
  select player_controls.get_player_privacy();
$$;
create function public.set_discord_visibility(p_handle text) returns void
language sql security invoker set search_path = '' as $$
  select player_controls.set_discord_visibility(p_handle);
$$;
create function public.set_player_block(p_number bigint, p_block boolean) returns void
language sql security invoker set search_path = '' as $$
  select player_controls.set_player_block(p_number,p_block);
$$;
create function public.report_player_issue(p_kind text, p_number bigint, p_details text) returns uuid
language sql security invoker set search_path = '' as $$
  select player_controls.report_player_issue(p_kind,p_number,p_details);
$$;
create function public.request_account_action(p_action text) returns void
language sql security invoker set search_path = '' as $$
  select player_controls.request_account_action(p_action);
$$;

revoke all on function public.get_player_privacy(),public.set_discord_visibility(text),
  public.set_player_block(bigint,boolean),public.report_player_issue(text,bigint,text),
  public.request_account_action(text) from public, anon, authenticated;
grant execute on function public.get_player_privacy(),public.set_discord_visibility(text),
  public.set_player_block(bigint,boolean),public.report_player_issue(text,bigint,text),
  public.request_account_action(text) to authenticated;

-- Keep completed results for the other participant without keeping a player key
-- or an account number in the snapshot. No API role can select this table.
create table trivia_private.departed_scores (
  match_id uuid primary key references public.duel_matches on delete cascade,
  score integer not null,
  questions_answered integer not null
);
alter table trivia_private.departed_scores enable row level security;
revoke all on trivia_private.departed_scores from public,anon,authenticated;

alter table public.duel_matches alter column host_id drop not null;
alter table public.duel_matches add constraint live_room_has_host
  check(host_id is not null or status in ('completed','cancelled'));

create function trivia_private.detach_player_results()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Serialise with active matches and concurrent removal of the other player.
  perform id from public.duel_matches where old.id in (host_id,guest_id,invited_player_id,winner_id)
    order by id for update;
  delete from public.notifications where actor_id=old.id;
  insert into trivia_private.departed_scores(match_id,score,questions_answered)
  select dp.match_id,dp.score,dp.questions_answered
  from public.duel_players dp join public.duel_matches m on m.id=dp.match_id
  where dp.player_id=old.id and m.status='completed'
    and exists(select 1 from public.duel_players other where other.match_id=m.id and other.player_id<>old.id)
  on conflict do nothing;
  delete from trivia_private.departed_scores s using public.duel_players dp
  where dp.player_id=old.id and dp.match_id=s.match_id
    and not exists(select 1 from public.duel_players other where other.match_id=dp.match_id and other.player_id<>old.id);

  update public.duel_matches set status='cancelled',closed_at=now(),closed_reason='expired'
    where old.id in (host_id,guest_id,invited_player_id) and status not in ('completed','cancelled');
  update public.duel_matches set host_id=nullif(host_id,old.id), guest_id=nullif(guest_id,old.id),
    winner_id=nullif(winner_id,old.id), invited_player_id=nullif(invited_player_id,old.id)
    where old.id in (host_id,guest_id,winner_id,invited_player_id);
  delete from public.duel_players where player_id=old.id;
  -- Remove the player's own XP ledger first because it references game_sessions.
  delete from public.global_xp_awards where player_id=old.id;
  return old;
end;
$$;
revoke all on function trivia_private.detach_player_results() from public,anon,authenticated;
create trigger detach_player_results before delete on public.profiles
for each row execute function trivia_private.detach_player_results();

create or replace function public.get_duel_match_history_v2(
  p_opponent_account_number bigint default null, p_match_format text default 'all', p_limit integer default 30
) returns table(match_id uuid,played_at timestamptz,match_format text,opponent_display_name text,
  opponent_account_number bigint,category_id text,duration_seconds integer,player_score integer,
  opponent_score integer,player_questions_answered integer,opponent_questions_answered integer,
  outcome text,result_reason text)
language sql stable security definer set search_path = '' as $$
  select m.id,m.completed_at,m.match_format,coalesce(p.display_name,'Deleted player'),p.account_number,
    m.category_id,g.duration_seconds,me.score,coalesce(other.score,s.score),me.questions_answered,
    coalesce(other.questions_answered,s.questions_answered),me.outcome,m.result_reason
  from public.duel_players me
  join public.duel_matches m on m.id=me.match_id and m.status='completed'
  join public.game_modes g on g.mode=m.game_mode
  left join public.duel_players other on other.match_id=m.id and other.player_id<>me.player_id
  left join public.profiles p on p.id=other.player_id
  left join trivia_private.departed_scores s on s.match_id=m.id
  where me.player_id=trivia_private.require_permanent_player()
    and (p_opponent_account_number is null or p.account_number=p_opponent_account_number)
    and (lower(coalesce(p_match_format,'all'))='all' or m.match_format=lower(p_match_format))
  order by m.completed_at desc limit least(greatest(coalesce(p_limit,30),1),100);
$$;
create or replace function public.get_duel_match_history(
  p_opponent_account_number bigint default null, p_limit integer default 30
) returns table(match_id uuid,played_at timestamptz,opponent_display_name text,opponent_account_number bigint,
  category_id text,duration_seconds integer,player_score integer,opponent_score integer,
  player_questions_answered integer,opponent_questions_answered integer,outcome text,result_reason text)
language sql stable security definer set search_path = '' as $$
  select match_id,played_at,opponent_display_name,opponent_account_number,category_id,duration_seconds,
    player_score,opponent_score,player_questions_answered,opponent_questions_answered,outcome,result_reason
  from public.get_duel_match_history_v2(p_opponent_account_number,'all',p_limit);
$$;

-- Used only by a trusted operator after ownership and the new login are verified.
-- Changing the email and clearing legacy user metadata must go through Auth Admin.
create function trivia_private.complete_unlink(p_reference uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare player uuid;
begin
  select player_id into player from trivia_private.account_requests
    where reference=p_reference and action='unlink' for update;
  if player is null then raise exception 'Missing or cancelled request'; end if;
  if not exists(select 1 from auth.users where id=player and email_confirmed_at is not null
    and nullif(email,'') is not null and lower(email) not like '%@triviarush.internal'
    and (raw_user_meta_data->>'discord_id') is null and (raw_user_meta_data->>'discord_username') is null)
    or exists(select 1 from auth.identities where user_id=player
      and lower(identity_data->>'email') like '%@triviarush.internal') then
    raise exception 'Verify another login and remove Discord metadata through Auth first';
  end if;
  delete from trivia_private.daily_server_attempts where player_id=player;
  delete from public.discord_links where user_id=player;
  if not found then raise exception 'Discord link is missing'; end if;
  delete from trivia_private.account_requests where player_id=player;
end;
$$;
revoke all on function trivia_private.complete_unlink(uuid) from public, anon, authenticated, service_role;

-- Do not expire any accounts that predate this rollout. New guests with a
-- profile, a recent session, a report or an outstanding request are excluded.
create table trivia_private.retention_start (
  singleton boolean primary key default true check(singleton),
  enabled_at timestamptz not null default now()
);
alter table trivia_private.retention_start enable row level security;
revoke all on trivia_private.retention_start from public,anon,authenticated;
insert into trivia_private.retention_start default values;

create function trivia_private.privacy_maintenance()
returns void language plpgsql security invoker set search_path = '' as $$
declare cutoff timestamptz := now()-interval '90 days';
begin
  delete from trivia_private.daily_server_members where expires_at<=now();
  delete from trivia_private.player_reports where reviewed_at<cutoff;
  delete from auth.users u where u.id in (
    select a.id from auth.users a
    where a.is_anonymous and a.email is null
      and a.created_at >= (select enabled_at from trivia_private.retention_start)
      and greatest(a.created_at,a.updated_at,a.last_sign_in_at)<cutoff
      and not exists (select 1 from auth.sessions s where s.user_id=a.id and greatest(s.created_at,s.updated_at)>=cutoff)
      and not exists (select 1 from public.profiles p where p.id=a.id)
      and not exists (select 1 from public.discord_links d where d.user_id=a.id)
      and not exists (select 1 from trivia_private.player_reports r where r.reporter=a.id)
      and not exists (select 1 from trivia_private.account_requests r where r.player_id=a.id)
    order by a.created_at limit 100 for update skip locked
  ) and u.is_anonymous;
end;
$$;
revoke all on function trivia_private.privacy_maintenance() from public,anon,authenticated,service_role;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('trivia-player-privacy','17 * * * *','select trivia_private.privacy_maintenance()');
  end if;
end;
$$;

-- Existing linked profiles might contain an older, previously copied Discord
-- name. Assign a new random alias without changing scores, IDs or player numbers.
create function trivia_private.neutral_alias(player uuid) returns void
language plpgsql set search_path = '' as $$
begin
  for i in 1..8 loop
    begin
      update public.profiles set display_name='Player '||left(gen_random_uuid()::text,8) where id=player;
      return;
    exception when unique_violation then null;
    end;
  end loop;
  raise exception 'Could not allocate a public alias';
end;
$$;
revoke all on function trivia_private.neutral_alias(uuid) from public,anon,authenticated,service_role;
do $$
declare player uuid;
begin
  for player in select user_id from public.discord_links loop
    perform trivia_private.neutral_alias(player);
  end loop;
end;
$$;
-- Older notification bodies may contain a copied display name.
update public.notifications n set body='Open Trivia Rush to view this update.'
where exists(select 1 from public.discord_links d where d.user_id=n.actor_id);
drop function trivia_private.neutral_alias(uuid);
