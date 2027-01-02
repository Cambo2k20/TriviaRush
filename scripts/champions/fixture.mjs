import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'

export const boss = 'portrait_pangaea'
export const medusa = 'portrait_medusa_jade'
export const caldera = 'portrait_pangaea_caldera'
export const marble = 'portrait_medusa_marble'
export const expansion = [
  { category: 'art_literature', bank: 'portrait_folio', skin: 'portrait_folio_midnight', name: 'Folio', variant: 'Midnight Edition', art: 'folio' },
  { category: 'technology', bank: 'portrait_ronin_core', skin: 'portrait_ronin_overclock', name: 'Cyber Ronin', variant: 'Overclock', art: 'ronin' },
  { category: 'history', bank: 'portrait_dr_flint', skin: 'portrait_flint_sun_vault', name: 'Dr Flint', variant: 'Sun Vault', art: 'flint' },
  { category: 'science', bank: 'portrait_doctor_core', skin: 'portrait_doctor_elixir', name: 'Plague Doctor', variant: 'Elixir', art: 'doctor' },
  { category: 'entertainment', bank: 'portrait_dj_stage', skin: 'portrait_dj_after_hours', name: 'DJ Capybara', variant: 'After Hours', art: 'dj' },
  { category: 'sport', bank: 'portrait_highlander_games', skin: 'portrait_highlander_frostborn', name: 'The Highlander', variant: 'Frostborn', art: 'highlander' },
  { category: 'gaming', bank: 'portrait_mimic_vault', skin: 'portrait_mimic_soul', name: 'The Mimic', variant: 'Soul Vault', art: 'mimic' },
  { category: 'food_drink', bank: 'portrait_chip_harbour', skin: 'portrait_chip_special', name: 'Chip Thief', variant: 'Chef’s Special', art: 'chip' },
]

export async function activatePair(db, bank) {
  await db.query(
    `insert into trivia_private.champion_cards
       select $1, 'sample-'||n, case when n<=24 then 'easy' when n<=60 then 'medium' else 'hard' end,
       $1||' sample '||n, array['A'||n,'B'||n,'C'||n], 'Explanation '||n from generate_series(1,84) n`,
    [bank],
  )
  await db.query('select trivia_private.activate_champion($1)', [bank])
}

export const setProgress = (db, id, category, xp) => db.query(
  `insert into public.player_category_progress(player_id,category_id,xp,level)
   values($1,$2,$3,trivia_private.category_level_for_xp($3))
   on conflict(player_id,category_id) do update set xp=excluded.xp,level=excluded.level`,
  [id, category, xp],
)

export async function fixture() {
  const db = await PGlite.create()
  const apply = (path) => db.exec(readFileSync(path, 'utf8'))
  await apply('scripts/test-supabase-bootstrap.sql')
  for (const file of readdirSync('supabase/migrations').sort()) {
    if (file.endsWith('.sql') && !file.includes('finalise_overdue')) await apply('supabase/migrations/' + file)
  }
  await apply('supabase/seed.sql')
  const query = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  async function account(name, xp = 100, guest = false) {
    const id = randomUUID()
    await query('insert into auth.users(id,is_anonymous) values ($1,$2)', [id, guest])
    await query('insert into public.profiles(id,display_name) values ($1,$2)', [id, name])
    await query(
      "insert into public.player_category_progress(player_id,category_id,xp,level) values($1,'geography',$2,$3)",
      [id, xp, xp >= 100 ? 2 : 1],
    )
    return id
  }
  const call = (id, fn, args) =>
    db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id])
      await tx.exec('set local role authenticated')
      if (fn === 'solo_champions') return (await tx.query('select public.solo_champions() data')).rows[0].data
      const sql =
        fn === 'champion_battle'
          ? 'select public.champion_battle($1) data'
          : 'select public.rush_collection($1) data'
      return (await tx.query(sql, [JSON.stringify(args)])).rows[0].data
    })
  const activate = () =>
    db.exec(`
    insert into trivia_private.champion_cards
      select 'portrait_pangaea','fixture-'||n,case when n<=24 then 'easy' when n<=60 then 'medium' else 'hard' end,
      'Test question '||n, array['A'||n,'B'||n,'C'||n], 'Explanation '||n from generate_series(1,84) n;
    select trivia_private.activate_pangaea();`)
  const mythology = (id, xp) => query(
    "insert into public.player_category_progress(player_id,category_id,xp,level) values($1,'mythology',$2,trivia_private.category_level_for_xp($2)) " +
    "on conflict(player_id,category_id) do update set xp=excluded.xp,level=excluded.level",
    [id, xp],
  )
  const activateMedusa = () =>
    db.exec(`
    insert into trivia_private.champion_cards
      select 'portrait_medusa_jade','test-'||n,case when n<=24 then 'easy' when n<=60 then 'medium' else 'hard' end,
      'Myth test '||n, array['A'||n,'B'||n,'C'||n], 'Myth explanation '||n from generate_series(1,84) n;
    select trivia_private.activate_medusa();`)
  return { db, query, account, call, activate, activateMedusa, mythology, apply }
}
