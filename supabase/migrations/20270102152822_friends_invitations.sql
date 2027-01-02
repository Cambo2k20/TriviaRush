-- Friend discovery is opt-in. A link identifies a public player card, never a session.
create table trivia_private.friend_settings (
  player_id uuid primary key references public.profiles on delete cascade,
  searchable boolean,
  link uuid unique not null default gen_random_uuid(),
  since timestamptz not null default now(),
  attempts integer not null default 0
);
create index friend_search_enabled on trivia_private.friend_settings(player_id) where searchable;
create table trivia_private.friend_party_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references trivia_private.private_rooms on delete cascade,
  friendship_id uuid not null references public.friendships on delete cascade,
  sender uuid not null references public.profiles on delete cascade,
  recipient uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp()+interval '10 minutes',
  unique(room_id,recipient),
  check (sender<>recipient)
);
create index friend_party_received on trivia_private.friend_party_invites(recipient,expires_at);
create index friend_party_sent on trivia_private.friend_party_invites(sender,created_at);
create index friend_invite_frequency on public.notifications(actor_id,created_at) where notification_type='party_invite';
create index friend_party_relationship on trivia_private.friend_party_invites(friendship_id);
alter table trivia_private.friend_settings enable row level security;
alter table trivia_private.friend_party_invites enable row level security;
revoke all on trivia_private.friend_settings,trivia_private.friend_party_invites from public,anon,authenticated,service_role;

-- Only an in-app event. No room identifier or code in the notification payload.
alter table public.notifications drop constraint notifications_type_valid,
  add constraint notifications_type_valid check (notification_type in ('friend_request','live_duel_invite',
    'turn_challenge_ready','turn_challenge_reminder','turn_challenge_result','turn_challenge_expired','party_invite'));

create or replace trigger queue_notification_deliveries_trigger after insert on public.notifications
  for each row when (new.notification_type<>'party_invite')
  execute function trivia_private.queue_notification_deliveries();

create function trivia_private.expire_friend_party() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='party_rooms' then
    delete from trivia_private.friend_party_invites where room_id=new.id;
  elsif tg_table_name='party_seats' then
    delete from trivia_private.friend_party_invites where room_id=new.room_id and sender=new.player_id;
  elsif tg_table_name='friendships' then
    update public.notifications set read_at=now() where friendship_id=new.id and read_at is null
      and notification_type='friend_request' and recipient_id=old.addressee_id;
  else
    update public.notifications set read_at=coalesce(read_at,now()), expires_at=now(),
      body='This party invitation has ended.'
      where dedupe_key='party:'||old.id;
  end if;
  return null;
end $$;
revoke all on function trivia_private.expire_friend_party() from public,anon,authenticated,service_role;
create trigger close_friend_invites after update of phase on trivia_private.party_rooms
  for each row when (old.phase='lobby' and new.phase<>'lobby') execute function trivia_private.expire_friend_party();
create trigger withdraw_on_lobby_exit after update of seen on trivia_private.party_seats
  for each row when (new.seen='-infinity'::timestamptz and old.seen<>new.seen)
  execute function trivia_private.expire_friend_party();
create trigger retire_answered_request after update of status on public.friendships
  for each row when (old.status='pending' and new.status<>'pending')
  execute function trivia_private.expire_friend_party();
create trigger retire_friend_notice after delete on trivia_private.friend_party_invites
  for each row execute function trivia_private.expire_friend_party();

create function trivia_private.friend_card(target uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('account_number',p.account_number,'display_name',p.display_name,
    'level',coalesce(g.level,1)) || trivia_private.private_appearance(p.id)
  from public.profiles p join auth.users u on u.id=p.id
  left join public.player_global_progress g on g.player_id=p.id
  where p.id=target and nullif(trim(p.display_name),'') is not null and not u.is_anonymous
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
    and not trivia_private.blocked(auth.uid(),target)
$$;

-- Only participants in settled games. Do not copy game history, Discord IDs or presence.
create function trivia_private.friend_recent(me uuid) returns jsonb
language sql stable set search_path='' as $$
  with games as (
    select b.player_id as other, g.finished_at as played, g.mode as mode
    from trivia_private.party_results a join trivia_private.party_results b using(game_id)
    join trivia_private.party_games g on g.id=a.game_id where a.player_id=me
    union all
    select b.player_id,g.completed_at,'give_or_take' from trivia_private.estimate_results a
    join trivia_private.estimate_results b using(run_id)
    join trivia_private.estimate_games g using(run_id) where a.player_id=me
    union all
    select b.player_id,d.completed_at,'duels' from public.duel_players a join public.duel_players b using(match_id)
    join public.duel_matches d on d.id=a.match_id where a.player_id=me and d.status='completed'
  ), latest as (
    select distinct on (other) other,played,mode from games
    where other<>me and played>statement_timestamp()-interval '30 days'
    order by other,played desc
  ), cards as materialized (
    select trivia_private.friend_card(other) as card,played,mode from latest
    where not trivia_private.blocked(me,other) order by played desc limit 24
  )
  select coalesce(jsonb_agg(card||jsonb_build_object('played',played,'mode',mode) order by played desc),'[]')
    from cards where card is not null
$$;

-- Invitation reads and acceptance both use current lobby eligibility.
create function trivia_private.friend_inbox(me uuid) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'sender',trivia_private.friend_card(i.sender),
    'expires',i.expires_at,'players',cardinality(v.eligible),'mode',
    case v.selected when 2 then 'give_or_take' when 1 then 'climb' else 'rush' end)
    order by i.created_at desc),'[]')
  from trivia_private.friend_party_invites i
  join public.friendships f on f.id=i.friendship_id and f.status='accepted'
  join trivia_private.party_rooms r on r.id=i.room_id and r.phase='lobby'
  cross join lateral trivia_private.estimate_ballot(r.id,r.guild_id,statement_timestamp()) v
  where i.recipient=me and i.expires_at>statement_timestamp()
    and trivia_private.friend_card(i.sender) is not null
    and (i.created_at>statement_timestamp()-interval '25 seconds' or exists (
      select from trivia_private.party_seats host where host.room_id=i.room_id
        and host.player_id=i.sender and host.seat=any(v.eligible)))
    and not exists(select from trivia_private.party_seats s where s.room_id=i.room_id
      and s.seat=any(v.eligible) and (s.player_id=me or trivia_private.blocked(me,s.player_id)))
$$;
revoke all on function trivia_private.friend_card(uuid),trivia_private.friend_recent(uuid),
  trivia_private.friend_inbox(uuid) from public,anon,authenticated,service_role;

create function trivia_private.friend_lobby(me uuid, args jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  admission jsonb;
  room uuid;
  t timestamptz:=clock_timestamp();
  scope_id text:=args->>'scope';
  selected bigint[];
  target record;
  invitation uuid;
  sent int:=0;
  active_ids bigint[];
  eligible bigint[];
  total int;
begin
  if jsonb_typeof(args->'accounts') is distinct from 'array' or jsonb_array_length(args->'accounts') not between 1 and 15 then
    raise exception using errcode='22023',message='Choose 1 to 15 friends';
  end if;
  select array_agg(distinct value::bigint) into selected from jsonb_array_elements_text(args->'accounts');
  -- Serialise a sender's batches before admission and lock the target room before inviting.
  perform 1 from trivia_private.friend_settings where player_id=me for update;
  if (select count(*) from public.notifications where actor_id=me and notification_type='party_invite'
      and created_at>t-interval '1 minute')+cardinality(selected)>30 then
    return '{"status":"slow"}'::jsonb;
  end if;
  if scope_id is null then
    admission:=trivia_private.admit_private_party((args->>'request')::uuid,null);
    if not admission?'scope' then return admission; end if;
    scope_id:=admission->>'scope';
  end if;
  select r.id into room from trivia_private.party_rooms r
    join trivia_private.private_players a on a.room_id=r.id and a.player_id=me
    where r.guild_id=scope_id and r.phase='lobby' and r.touched>t-interval '1 hour' for update of r;
  if room is null then raise exception 'Party unavailable'; end if;
  select b.eligible into eligible from trivia_private.estimate_ballot(room,scope_id,t) b;
  if admission is null and not exists (select from trivia_private.party_seats s
    where s.room_id=room and s.player_id=me and s.seat=any(eligible)) then raise exception 'Party unavailable'; end if;
  delete from trivia_private.friend_party_invites i where i.room_id=room and i.expires_at<=t;
  select array_agg(p.account_number) into active_ids from trivia_private.party_seats s
    join public.profiles p on p.id=s.player_id where s.room_id=room and s.seat=any(eligible);
  select count(*) into total from trivia_private.friend_party_invites i join public.profiles p on p.id=i.recipient
    where i.room_id=room and not (p.account_number=any(coalesce(active_ids,'{}')));
  total:=total+greatest(1,cardinality(eligible));
  for target in
    select f.id as fid,p.id as pid,p.account_number as num from public.profiles p
    join public.friendships f on (f.requester_id=me and f.addressee_id=p.id)
      or (f.addressee_id=me and f.requester_id=p.id)
    where f.status='accepted' and p.account_number=any(selected)
      and trivia_private.friend_card(p.id) is not null
      and not exists(select from trivia_private.party_seats s where s.room_id=room and s.seat=any(eligible)
        and (s.player_id=p.id or trivia_private.blocked(p.id,s.player_id)))
    order by f.id for share of f
  loop
    if exists(select from trivia_private.friend_party_invites i where i.room_id=room and i.recipient=target.pid) then
      sent:=sent+1;
      continue;
    end if;
    if total>=16 then raise exception 'Party is full'; end if;
    insert into trivia_private.friend_party_invites(room_id,friendship_id,sender,recipient)
      values(room,target.fid,me,target.pid) returning id into invitation;
    insert into public.notifications(recipient_id,actor_id,notification_type,title,body,data,dedupe_key,expires_at)
      values(target.pid,me,'party_invite','Party invitation','A friend invited you to a party.',
        jsonb_build_object('invitation',invitation),'party:'||invitation,t+interval '10 minutes');
    sent:=sent+1;
    total:=total+1;
  end loop;
  if sent<>cardinality(selected) then raise exception 'Friend unavailable'; end if;
  return jsonb_build_object('room',admission,'sent',sent);
end $$;
revoke all on function trivia_private.friend_lobby(uuid,jsonb) from public,anon,authenticated,service_role;

create function trivia_private.friends_hub(action text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  me uuid:=trivia_private.require_permanent_player();
  t timestamptz:=clock_timestamp();
  settings trivia_private.friend_settings;
  dashboard jsonb;
  section text;
  cards jsonb;
  needle text;
  room uuid;
  code text;
  invite_id uuid;
  admission jsonb;
  who uuid;
  attempts_used int;
begin
  if trivia_private.friend_card(me) is null then raise exception using errcode='PT403',message='Choose a display name first'; end if;
  if action='inbox' then return trivia_private.friend_inbox(me); end if;
  insert into trivia_private.friend_settings(player_id) values(me) on conflict do nothing;
  if action='settings' then
    -- First display claims the one-time question. An unanswered prompt remains private.
    if args->>'choice' in ('yes','no') then
      update trivia_private.friend_settings set searchable=(args->>'choice'='yes') where player_id=me returning * into settings;
    elsif args->>'choice'='first' then
      update trivia_private.friend_settings set searchable=false where player_id=me and searchable is null;
      if found then return '{"ask":true,"searchable":false}'::jsonb; end if;
      select * into settings from trivia_private.friend_settings where player_id=me;
    else raise exception 'Invalid choice'; end if;
    return jsonb_build_object('searchable',settings.searchable is true);
  elsif action='dashboard' then
    select * into settings from trivia_private.friend_settings where player_id=me;
    dashboard:=public.get_social_dashboard();
    foreach section in array array['friends','incoming','outgoing'] loop
      select coalesce(jsonb_agg(g.item||c.card order by g.ord),'[]') into cards
        from jsonb_array_elements(dashboard->section) with ordinality as g(item,ord)
        cross join lateral (select trivia_private.friend_card((g.item->>'player_id')::uuid) card) c
        where c.card is not null;
      dashboard:=jsonb_set(dashboard,array[section],cards);
    end loop;
    return dashboard||jsonb_build_object('me',trivia_private.friend_card(me),'link',settings.link,
      'searchable',settings.searchable is true,'invites',trivia_private.friend_inbox(me));
  elsif action='recent' then
    return trivia_private.friend_recent(me);
  elsif action='search' then
    needle:=trim(args->>'query');
    if length(coalesce(needle,'')) not between 1 and 64 then return '[]'::jsonb; end if;
    update trivia_private.friend_settings set
      attempts=case when since<t-interval '1 minute' then 1 else least(attempts+1,61) end,
      since=case when since<t-interval '1 minute' then t else since end
      where player_id=me returning attempts into attempts_used;
    if attempts_used>60 then return '{"status":"slow"}'::jsonb; end if;
    if args->>'kind'='link' then
      select player_id into who from trivia_private.friend_settings where link=needle::uuid;
    elsif needle ~ '^#?[0-9]{1,18}$' then
      select id into who from public.profiles where account_number=trim(leading '#' from needle)::bigint;
    elsif length(needle)>=3 then
      with hits as materialized (
        select trivia_private.friend_card(p.id) as card from trivia_private.friend_settings opt
        join public.profiles p on p.id=opt.player_id
        where opt.searchable and p.id<>me and strpos(lower(p.display_name),lower(needle))>0
          and not trivia_private.blocked(me,p.id)
        order by lower(p.display_name)=lower(needle) desc, lower(p.display_name),p.account_number limit 12
      )
      select coalesce(jsonb_agg(card),'[]') into cards from hits where card is not null;
      return cards;
    end if;
    if who is null or who=me then return '[]'::jsonb; end if;
    cards:=trivia_private.friend_card(who);
    return case when cards is null then '[]'::jsonb else jsonb_build_array(cards) end;
  elsif action='withdraw' then
    delete from public.friendships where requester_id=me and id=(args->>'id')::uuid and status='pending';
    return jsonb_build_object('ok',found);
  elsif action='decline_duel' then
    update public.duel_matches set status='cancelled',updated_at=t
      where invited_player_id=me and id=(args->>'id')::uuid and match_format='live' and status='waiting';
    if not found then return '{"ok":false}'::jsonb; end if;
    update public.notifications set read_at=t where recipient_id=me and duel_match_id=(args->>'id')::uuid and read_at is null;
    return '{"ok":true}'::jsonb;
  elsif action='invite' then
    return trivia_private.friend_lobby(me,args);
  elsif action='lobby' then
    select r.id into room from trivia_private.party_rooms r join trivia_private.private_players a on a.room_id=r.id
      join trivia_private.party_seats mine on mine.room_id=r.id and mine.player_id=me
      where r.guild_id=args->>'scope' and r.phase='lobby' and a.player_id=me and mine.seen>t-interval '16 seconds';
    if room is null then return '[]'::jsonb; end if;
    select coalesce(jsonb_agg(jsonb_build_object('account_number',p.account_number,'joined',exists(
      select from trivia_private.party_seats s where s.room_id=room and s.player_id=p.id and s.seen>t-interval '16 seconds'))),'[]') into cards
      from public.profiles p join public.friendships f on (f.requester_id=me and f.addressee_id=p.id)
        or (f.addressee_id=me and f.requester_id=p.id)
      where f.status='accepted' and not trivia_private.blocked(me,p.id) and (
        exists(select from trivia_private.friend_party_invites i where i.room_id=room and i.recipient=p.id and i.expires_at>t)
        or exists(select from trivia_private.party_seats s where s.room_id=room and s.player_id=p.id and s.seen>t-interval '16 seconds'));
    return cards;
  elsif action in ('decline','join') then
    invite_id:=(args->>'id')::uuid;
    if action='decline' then
      delete from trivia_private.friend_party_invites where id=invite_id and recipient=me;
      return jsonb_build_object('ok',found);
    end if;
    select r.id,pr.code into room,code from trivia_private.friend_party_invites i
      join trivia_private.private_rooms pr on pr.room_id=i.room_id
      join trivia_private.party_rooms r on r.id=i.room_id
      where i.id=invite_id and i.recipient=me and i.expires_at>t and r.phase='lobby' for update of r;
    if room is null or not exists(select from jsonb_array_elements(trivia_private.friend_inbox(me)) a
      where a->>'id'=invite_id::text and (a->>'players')::int<16) then return '{"status":"unavailable"}'::jsonb; end if;
    perform 1 from trivia_private.friend_party_invites where id=invite_id and recipient=me and expires_at>clock_timestamp() for update;
    if not found then return '{"status":"unavailable"}'::jsonb; end if;
    admission:=trivia_private.admit_private_party(invite_id,code);
    if admission?'scope' then delete from trivia_private.friend_party_invites where id=invite_id; end if;
    return admission;
  end if;
  raise exception using errcode='22023', message='Unknown Friends action';
end $$;

create function public.friends_hub(p_action text,p_args jsonb default '{}') returns jsonb
language sql security invoker set search_path=''
return trivia_private.friends_hub(p_action,p_args);
revoke all on function public.friends_hub(text,jsonb),trivia_private.friends_hub(text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.friends_hub(text,jsonb),trivia_private.friends_hub(text,jsonb) to authenticated;
