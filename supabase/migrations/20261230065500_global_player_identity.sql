-- Read only: the account's existing wallet, appearance and global progression.
create function public.get_my_player_card()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid := trivia_private.shop_player();
begin
  return jsonb_build_object(
    'balance', coalesce((select balance from trivia_private.wallets where player_id=me),0),
    'appearance', trivia_private.private_appearance(me),
    'progression', public.get_my_global_progression()
  );
end;
$$;
revoke all on function public.get_my_player_card() from public,anon,authenticated,service_role;
grant execute on function public.get_my_player_card() to authenticated;

-- Account numbers are already discoverable through rankings/online lookup.
-- Return only worn items/title, never balances, inventory, identities or XP.
create function public.get_visible_player_looks(p_accounts bigint[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid := trivia_private.shop_player();
begin
  if coalesce(cardinality(p_accounts),0)>50 then
    raise exception using errcode='22023', message='At most 50 player cards per read';
  end if;
  return coalesce((
    select jsonb_object_agg(p.account_number::text, trivia_private.private_appearance(p.id))
    from public.profiles p join auth.users u on u.id=p.id
    where p.account_number=any(p_accounts) and p.display_name is not null
      and not u.is_anonymous and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and not trivia_private.blocked(me,p.id)
  ),'{}'::jsonb);
end;
$$;
revoke all on function public.get_visible_player_looks(bigint[]) from public,anon,authenticated,service_role;
grant execute on function public.get_visible_player_looks(bigint[]) to authenticated;
