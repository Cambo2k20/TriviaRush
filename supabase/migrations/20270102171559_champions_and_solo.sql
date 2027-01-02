-- Existing reward IDs and attempts stay intact. These mappings alone enable no challenges.
insert into trivia_private.champion_pairs (bank,variant,category,base_name,variant_name) values
  ('portrait_dj_stage','portrait_dj_after_hours','entertainment','DJ Capybara','After Hours'),
  ('portrait_highlander_games','portrait_highlander_frostborn','sport','The Highlander','Frostborn'),
  ('portrait_mimic_vault','portrait_mimic_soul','gaming','The Mimic','Soul Vault'),
  ('portrait_chip_harbour','portrait_chip_special','food_drink','Chip Thief','Chef’s Special');

-- The catalogue is the allow-list for quiz banks, including existing attempts.
alter table trivia_private.variant_attempts
  drop constraint variant_attempts_bank_check,
  add constraint variant_attempts_bank_fkey foreign key (bank) references trivia_private.champion_pairs(bank);

create or replace function public.champion_battle(p_args jsonb) returns jsonb
language sql security invoker set search_path='' return
  case when p_args->>'champion' in (
    'portrait_medusa_marble','portrait_pangaea_caldera',
    'portrait_folio_midnight','portrait_ronin_overclock','portrait_flint_sun_vault','portrait_doctor_elixir',
    'portrait_dj_after_hours','portrait_highlander_frostborn','portrait_mimic_soul','portrait_chip_special')
    then trivia_private.champion_quiz(p_args)
    else trivia_private.champion_battle(p_args) end;

-- Only the caller's progress and only enabled portraits. No collection writes on category selection.
create function trivia_private.solo_champions() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  me uuid := trivia_private.shop_player();
begin
  return (
    select coalesce(jsonb_object_agg(r.id, jsonb_build_object(
      'xp', coalesce(p.xp,0), 'owned', coalesce(r.id=any(c.earned),false)
    )), '{}'::jsonb)
    from trivia_private.champion_pairs pair
    join trivia_private.portrait_rules r on r.rule->>'category'=pair.category and (
      (r.id=pair.bank and r.rule @> '{"kind":"battle","enabled":true}') or
      (r.id=pair.variant and r.rule @> '{"kind":"quiz","enabled":true}'))
    left join public.player_category_progress p on p.player_id=me and p.category_id=pair.category
    left join trivia_private.collection_progress c on c.player=me
  );
end $$;

create function public.solo_champions() returns jsonb
language sql stable security invoker set search_path='' return trivia_private.solo_champions();
revoke all on function public.solo_champions(), trivia_private.solo_champions() from public,anon,authenticated,service_role;
grant execute on function public.solo_champions(), trivia_private.solo_champions() to authenticated;
