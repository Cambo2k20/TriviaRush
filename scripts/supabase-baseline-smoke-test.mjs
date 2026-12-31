import { testR5e } from "./r5e-reliability-test.mjs";
import { restoreBadminton, testBadminton } from "./sport-064-test.mjs";
import { questionSnapshot, restorePriorQuestions, testReviewedCorrections } from "./r5e-question-upgrade-test.mjs";
import { testAchievementUpgrade, testAchievementTitles } from "./achievement-titles-test.mjs";
import { testDailyGoals } from "./daily-goals-test.mjs";
import { testAchievementEvents } from "./achievement-events-test.mjs";
import { testShopUI } from "./shop-ui-test.mjs";
import { testCoinShopUpgrade, testCoinShop } from "./coin-shop-test.mjs";
import { testPartyMastery, testPartyMasteryUpgrade } from "./party-mastery-test.mjs";
import { testMasteryDisplay } from "./mastery-display-test.mjs";
import { testMasteryUpgrade } from "./mastery-titles-test.mjs";
import { testRewardUpgrade } from "./wallet-rewards-test.mjs";
import { testWalletPartyRewards } from "./wallet-party-rewards-test.mjs";
import { testWalletIndividualRewards } from "./wallet-individual-rewards-test.mjs";
import { testWalletSettlement } from "./wallet-settlement-test.mjs";
import { testWalletGameEvents } from "./wallet-game-events-test.mjs";
import { testWalletStorage } from "./wallet-storage-test.mjs";
import { prepareHardQuestions, testHardQuestions } from "./hard-questions-test.mjs";
import { prepareStarWars, testStarWars } from "./star-wars-category-test.mjs";
import { categoryUpgrade } from "./category-upgrade-test.mjs";
import { testMythologyBatch, testMythologyDraw } from "./mythology-batch-test.mjs";
import { prepareQuestionRefresh, testQuestionRefresh } from "./geography-expansion-test.mjs";
import { bankTarget, categoryTargets } from "./question-bank-targets.mjs";
import { testGameplay, testChoiceMigration, testReviewUpgrade } from "./gameplay-test.mjs";
import { testPartyRush } from "./party-rush-test.mjs";
import { testPartyUpgrade } from "./party-upgrade-test.mjs";
import { testSeriesUpgrade } from "./party-series-social-test.mjs";
import { testCompetitionUpgrade } from "./party-competition-test.mjs";
import { testLifelineMigration } from "./climb-test.mjs";
import { testGameRecovery } from "./game-recovery-test.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { testSoloQuestionOrder } from "./solo-question-order-test.mjs";
import { testGuestOnboardingAndSoloRecovery } from "./solo-recovery-test.mjs";

import { testDailyServer } from "./daily-server-test.mjs";
import { exercisePrivacyMigration } from "./player-privacy-test.mjs";
import { testDuelAdmission } from "./duel-admission-test.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const MIGRATION = resolve(
  ROOT,
  "supabase",
  "migrations",
  "20260718172854_remote_schema_baseline.sql"
);
const SEED = resolve(ROOT, "supabase", "seed.sql");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function createTestDatabase() {
  const db = new PGlite();
  await db.exec(readFileSync(resolve(ROOT, "scripts", "test-supabase-bootstrap.sql"), "utf8"));
  return db;
}

const db = await createTestDatabase();

await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(SEED, "utf8"));
const expectedQuestions = await questionSnapshot(db);

// Exercise card upgrades before other fixtures deal cards to players.
const directory = resolve(ROOT, "supabase", "migrations");
const batch = readdirSync(directory).find(name => name.endsWith("_add_mythology_batch_01.sql"));
await testMythologyBatch(db, readFileSync(resolve(directory, batch), "utf8"));

const counts = await db.query(`
  select
    (select count(*)::integer from public.question_categories where is_active) as categories,
    (select count(*)::integer from public.trivia_questions where is_active) as questions,
    (select count(*)::integer from public.game_modes where is_active) as game_modes,
    (select count(*)::integer from public.global_level_thresholds) as global_levels,
    (select count(*)::integer from public.category_level_thresholds) as category_levels,
    (select count(*)::integer from auth.users) as users,
    (select count(*)::integer from public.game_sessions) as sessions,
    (select count(*)::integer from public.player_global_progress) as global_progress,
    (select count(*)::integer from public.player_category_progress) as category_progress
`);
const row = counts.rows[0];

assert(row.categories === categoryTargets.size, "Local baseline must seed all active categories.");
assert(row.questions === bankTarget, `Local baseline must seed ${bankTarget} active questions.`);
assert(row.game_modes === 4, "Local baseline must seed four active game modes.");
assert(row.global_levels === 50, "Local baseline must seed 50 global levels.");
assert(row.category_levels === 50, "Local baseline must seed 50 category levels.");
assert(row.users === 0, "Local seed must not contain production users.");
assert(row.sessions === 0, "Local seed must not contain production sessions.");
assert(row.global_progress === 0, "Local seed must not contain global progression.");
assert(row.category_progress === 0, "Local seed must not contain category progression.");

const legacyKeys = await db.query(`
  select count(*)::integer as count
  from public.trivia_questions
  where question_key ~ '^(got|myth|hp|mcu)_[0-9]{3}$'
`);
assert(legacyKeys.rows[0].count === 400, "Local seed must preserve all 400 legacy keys.");

const categoryRpc = await db.query("select * from public.get_question_categories()");
assert(categoryRpc.rows.length === categoryTargets.size, "Category RPC must return all active categories after reset.");
assert(
  categoryRpc.rows.every((category) => category.icon_key && category.color),
  "Category RPC metadata must include icon and color values."
);

for (const categoryId of [
  "game_of_thrones",
  "mythology",
  "harry_potter",
  "marvel_cinematic_universe",
  "star_wars",
  "family_guy"
]) {
  await db.query(
    "select * from public.get_leaderboard_v2('all'::text, $1::text, 5)",
    [categoryId]
  );
}

// Seed historical answers before upgrading, including one shared across Solo and Online.
const [host, guest] = (await db.query(
  "insert into auth.users(id) values (gen_random_uuid()), (gen_random_uuid()) returning id"
)).rows.map(({ id }) => id);
await db.query("insert into public.profiles(id, display_name) values ($1, 'Host'), ($2, 'Guest')", [host, guest]);
const { rows: [run] } = await db.query(`
  insert into public.game_runs(player_id, game_mode, category_id, started_at, ends_at)
  values ($1, 'rush_60', 'mixed', now(), now() + interval '1 minute') returning id
`, [host]);
const { rows: [duel] } = await db.query(`
  insert into public.duel_matches(room_code, host_id, guest_id, game_mode, category_id)
  values ('COVERAGE', $1, $2, 'rush_60', 'mythology') returning id
`, [host, guest]);
await db.query("insert into public.duel_players(match_id, player_id, player_role) values ($1, $2, 'host'), ($1, $3, 'guest')", [duel.id, host, guest]);
await db.query(`
  insert into public.game_run_answers(run_id, position, question_id, request_id, selected_index, is_correct, response_ms, points_awarded)
  select $1, a.pos, q.id, gen_random_uuid(), case when a.answered then q.correct_index end,
    a.answered, 400, case when a.answered then 100 else 0 end
  from (values (1, 'myth_001', true), (2, 'myth_004', true), (3, 'myth_005', false)) a(pos, key, answered)
  join public.trivia_questions q on q.question_key = a.key
`, [run.id]);
await db.query(`
  insert into public.duel_answers(match_id, player_id, position, question_id, request_id, selected_index, is_correct, response_ms, points_awarded)
  select $1, a.player, a.pos, q.id, gen_random_uuid(),
    case a.choice when 'right' then q.correct_index when 'wrong' then (q.correct_index + 1) % 3 end,
    a.choice = 'right', 400, case when a.choice = 'right' then 100 else 0 end
  from (values ($2::uuid, 1, 'myth_001', 'right'), ($2, 2, 'myth_002', 'wrong'),
               ($2, 3, 'myth_003', 'pass'), ($3::uuid, 3, 'myth_003', 'right')) a(player, pos, key, choice)
  join public.trivia_questions q on q.question_key = a.key
`, [duel.id, host, guest]);

await db.exec(readFileSync(resolve(ROOT, "supabase/migrations/20261128185141_player_question_coverage.sql"), "utf8"));
async function assertCoverage(player, answered, available) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [player]);
  await db.exec("set role authenticated");
  const { rows: [{ progress }] } = await db.query("select public.get_my_category_progression() as progress");
  await db.exec("reset role");
  const mythology = progress.categories.find((category) => category.category_id === "mythology");
  assert(mythology.distinct_questions_answered === answered, `Expected ${answered} unique Mythology answers, got ${mythology.distinct_questions_answered}.`);
  assert(mythology.available_questions === available, "Coverage must use the current active bank.");
  assert(progress.categories.filter((category) => category !== mythology).every((category) => category.distinct_questions_answered === 0), "Other categories should start at zero.");
}
const mythologyTarget = categoryTargets.get("mythology");
await assertCoverage(host, 3, mythologyTarget);
await assertCoverage(guest, 1, mythologyTarget);
await db.exec("update public.trivia_questions set is_active = false where question_key = 'myth_001'");
await assertCoverage(host, 2, mythologyTarget - 1);
await assertCoverage(guest, 1, mythologyTarget - 1);

await db.close();

// Force mixed draws to use the new cards in this test database only.
async function checkFamilyDecks(db) {
  await db.exec("begin");
  try {
    await db.exec("update public.question_categories set is_active=false where id <> 'family_guy'");
    const { rows: [packs] } = await db.query(`
      select trivia_private.daily_question_pack('923456789012345679', current_date) as daily,
             trivia_private.climb_deck(gen_random_uuid()) as climb`);
    for (const [mode, size] of [["daily", 5], ["climb", 15]]) {
      const pack = packs[mode];
      assert(pack.length === size && new Set(pack.map(c => c.prompt)).size === size,
        mode + " must deal unique cards, including any spares");
      assert(pack.every(c => c.category === "Family Guy" && c.options.length === 3 &&
        c.options.includes(c.answer ?? c.correct_answer)), mode + " must preserve each answer");
    }
  } finally {
    await db.exec("rollback");
  }
}

const fresh = await createTestDatabase();
try {
  const family = categoryUpgrade({ id: "family_guy", label: "Family Guy", sort: 160,
    icon: "retro_tv", colour: "#54E1BD", tiers: [35, 45, 40] });
  let reviewed, starWars, hardQuestions, familyGuy, beforeBadminton, beforeDepth;
  // Exercise older migrations against their historical category sizes. Replay
  // the new additions only at their actual migration, then compare every field.
  const manifest = JSON.parse(readFileSync(resolve(ROOT,"data/questions.json"),"utf8"));
  const depthIds = manifest.categories.flatMap(({id}) =>
    JSON.parse(readFileSync(resolve(ROOT,"data/categories",id+".json"),"utf8"))
      .filter(row => manifest.sources[row[6]].added_on === "2026-12-30" &&
        row[0].replace("-","_") === row[6]).map(row => row[0]));
  assert(depthIds.length === 100,"Expected 100 additions for the core expansion");
  const migrations = readdirSync(directory).filter(name => name.endsWith(".sql")).sort();
  for (const filename of migrations) {
    // PGlite has no background workers. test:solo-cron applies this migration on native PostgreSQL.
    if (filename === "20261128202202_finalise_overdue_solo_runs.sql") continue;
    const sql = readFileSync(resolve(directory, filename), "utf8");
    if (filename.endsWith("_achievement_titles.sql")) await testAchievementUpgrade(fresh, sql);
    if (filename.endsWith("_coin_shop.sql")) await testCoinShopUpgrade(fresh, sql);
    if (filename.endsWith("_mastery_titles.sql")) await testMasteryUpgrade(fresh, sql);
    if (filename.endsWith("_party_mastery.sql")) await testPartyMasteryUpgrade(fresh, sql);
    if (filename.endsWith("_wallet_rewards.sql")) {
      const start = migrations.indexOf(filename);
      const end = migrations.findIndex(name => name.endsWith("_wallet_results.sql"));
      assert(end >= start, "Missing R2 result migration");
      await testRewardUpgrade(fresh, migrations.slice(start, end + 1)
        .map(name => readFileSync(resolve(directory, name), "utf8")));
    }
    if (filename.endsWith("_rebalance_question_choices.sql")) {
      await testChoiceMigration(fresh, sql);
    } else if (filename.endsWith("_three_climb_lifelines.sql")) {
      await testLifelineMigration(fresh,sql);
    } else if (filename.endsWith("_party_reliability.sql")) {
      await testPartyUpgrade(fresh,sql);
    } else if (filename.endsWith("_party_competition.sql")) {
      await testCompetitionUpgrade(fresh,sql);
    } else if (filename.endsWith("_party_series_and_social.sql")) {
      await testSeriesUpgrade(fresh,sql);
    } else if (filename.endsWith("_refresh_questions_and_expand_geography.sql")) {
      await testQuestionRefresh(fresh, sql, reviewed);
    } else if (filename.endsWith("_add_star_wars_category.sql")) {
      await testStarWars(fresh, sql, starWars);
    } else if (filename.endsWith("_add_family_guy_category.sql")) {
      await family.test(fresh, sql, familyGuy);
      await checkFamilyDecks(fresh);
    } else if (filename.endsWith("_expand_hard_questions.sql")) {
      await testHardQuestions(fresh, sql, hardQuestions);
    } else if (filename.endsWith("_reviewed_question_corrections.sql")) {
      await testReviewedCorrections(fresh, sql, beforeBadminton);
    } else if (filename.endsWith("_date_badminton_scoring.sql")) {
      await testBadminton(fresh, sql, beforeDepth);
    } else if (filename.endsWith("_core_depth_questions.sql")) {
      await fresh.exec(sql);
      await fresh.exec(sql);
      const installed = await questionSnapshot(fresh);
      assert(installed.size === expectedQuestions.size && [...expectedQuestions].every(
        ([key,value]) => JSON.stringify(installed.get(key)) === JSON.stringify(value)
      ),"Expanded bank differs from the full seed");
    } else if (filename.endsWith("_phase_7a_review_integrity.sql")) {
      await testReviewUpgrade(fresh, sql);
    } else if (filename.endsWith("_player_privacy.sql")) {
      await exercisePrivacyMigration(fresh,sql);
    } else {
      await fresh.exec(sql);
      if (filename.endsWith("_remote_schema_baseline.sql")) {
        await fresh.exec(readFileSync(SEED, "utf8"));
        await fresh.query("delete from public.trivia_questions where question_key=any($1)",[depthIds]);
        beforeDepth = await questionSnapshot(fresh);
        beforeBadminton = await restoreBadminton(fresh, beforeDepth);
        await restorePriorQuestions(fresh, beforeBadminton);
        familyGuy = await family.prepare(fresh);
        hardQuestions = await prepareHardQuestions(fresh);
        starWars = await prepareStarWars(fresh);
        reviewed = await prepareQuestionRefresh(fresh);
      }
    }
  }
  await testAchievementTitles(fresh);
  await testDailyGoals(fresh);
  await testAchievementEvents(fresh);
  await testR5e(fresh);
  await testWalletStorage(fresh);
  await testWalletSettlement(fresh);
  await testWalletGameEvents(fresh);
  await testWalletIndividualRewards(fresh);
  await testWalletPartyRewards(fresh);
  await testPartyMastery(fresh);
  await testMasteryDisplay(fresh);
  await testCoinShop(fresh);
  await testShopUI(fresh);
  await testMythologyDraw(fresh);
  await testGuestOnboardingAndSoloRecovery(fresh);
  await testSoloQuestionOrder(fresh);
  await testDuelAdmission(fresh);
  await testDailyServer(fresh);
  await testGameRecovery(fresh);
  await testGameplay(fresh);
  await testPartyRush(fresh);
} finally {
  await fresh.close();
}

console.log(JSON.stringify({ status: "passed", ...row, legacy_keys: 400, player_question_coverage: "passed" }, null, 2));
