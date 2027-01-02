-- Run only in the same private transaction as the reviewed 84-card import.
-- The earlier portrait_medusa belongs to the retired shop collection.
create function trivia_private.activate_medusa() returns void
language plpgsql set search_path='' as $$
begin
  if not exists (select from trivia_private.portrait_rules
    where id='portrait_pangaea' and rule->>'kind'='battle') then
    raise exception 'Activate the champion catalogue first';
  end if;
  if not (select count(*)=84 and count(*) filter(where difficulty='easy')=24
    and count(*) filter(where difficulty='medium')=36 and count(*) filter(where difficulty='hard')=24
    and count(distinct lower(choices[1]))=84
    from trivia_private.champion_cards where champion='portrait_medusa_jade') then
    raise exception 'Incomplete Mythology champion bank';
  end if;
  -- Only Jade accepts turns. Collection derives both portraits from the same
  -- persisted victory using its existing owned-ID predicate, including at equip.
  insert into trivia_private.portrait_rules(id,name,rule) values
    ('portrait_medusa_jade','Jade Viper','{"kind":"battle","category":"mythology","enabled":true}'),
    ('portrait_medusa_marble','Marble Oracle','{"kind":"variant","ids":["portrait_medusa_jade"]}');
end $$;
revoke all on function trivia_private.activate_medusa() from public,anon,authenticated,service_role;
