// Offline release helper. The private SQL never goes to stdout, git or dist.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, realpathSync } from 'node:fs'
import { resolve, dirname, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../../', import.meta.url))
const input = process.argv[2]
assert(input, 'Provide the private pangaea_boss draft.json path')
const folder = dirname(realpathSync(input))
const rel = relative(root, folder)
assert(rel.startsWith('..' + sep) || /^[A-Za-z]:/.test(rel), 'Keep private content outside the checkout')
const draft = JSON.parse(readFileSync(input, 'utf8'))
assert.equal(draft.id, 'pangaea_boss')
const cards = draft.cards.map(({ id, difficulty, question, answer, distractors, fact }, i) => {
  assert.equal(id, 'pangaea_boss-' + String(i + 1).padStart(3, '0'))
  assert.equal(distractors.length, 2)
  return { id, difficulty, prompt: question, choices: [answer, ...distractors], fact }
})
assert.equal(cards.length, 84)
const payload = JSON.stringify(cards)
assert.equal(
  createHash('sha256').update(payload).digest('hex'),
  'a5fa912e2aeeb23d1bf85b74cfcad3f70e041384f1312269ddf7e05beeab0c1b',
  'Bank differs from the tested version. Review it before updating the digest.',
)
const sql = `begin;
set local standard_conforming_strings = on;
insert into trivia_private.champion_cards(champion,id,difficulty,prompt,choices,fact)
select 'portrait_pangaea',id,difficulty,prompt,choices,fact
from jsonb_to_recordset('${payload.replaceAll("'", "''")}'::jsonb)
  as cards(id text,difficulty text,prompt text,choices text[],fact text);
select trivia_private.activate_pangaea();
commit;
`
writeFileSync(resolve(folder, 'pangaea-private.sql'), sql, { mode: 0o600, flag: 'wx' })
console.log('84 cards verified. Wrote pangaea-private.sql beside the private input. No database was contacted.')
