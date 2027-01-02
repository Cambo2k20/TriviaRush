// Offline release helper. The private SQL never goes to stdout, git or dist.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, realpathSync } from 'node:fs'
import { resolve, dirname, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../../', import.meta.url))
const banks = new Map([
  ['pangaea_boss', {
    champion: 'portrait_pangaea', name: 'pangaea',
    digest: 'a5fa912e2aeeb23d1bf85b74cfcad3f70e041384f1312269ddf7e05beeab0c1b',
  }],
  ['medusa_boss', {
    champion: 'portrait_medusa_jade', name: 'medusa',
    digest: '54eff16c4262c2e03ac6991b29bdd271d5d020cb926fda31eee68793d1952502',
  }],
  ['folio_boss', {
    champion: 'portrait_folio', name: 'folio', paired: true,
    digest: '666ddef5debcd14c79a577358eda2ea888c91bd0c3a68a0492b94572e59e5f1a',
  }],
  ['ronin_boss', {
    champion: 'portrait_ronin_core', name: 'ronin', paired: true,
    digest: '76c0060828c21f7f9c3769cc34292a3e40fe872af92187272b2fc4b333c725b6',
  }],
  ['flint_boss', {
    champion: 'portrait_dr_flint', name: 'flint', paired: true,
    digest: 'beaf497178904199f5a1080210fc5779956ed04e465d0031a7ef246614a4ddc4',
  }],
  ['doctor_boss', {
    champion: 'portrait_doctor_core', name: 'doctor', paired: true,
    digest: 'a04c2b25c28b8259637c6e8695bd2378bde4f39142c96a85125b649bf5061709',
  }],
])
const input = process.argv[2]
assert(input, 'Provide the private champion draft.json path')
const folder = dirname(realpathSync(input))
const rel = relative(root, folder)
assert(rel.startsWith('..' + sep) || /^[A-Za-z]:/.test(rel), 'Keep private content outside the checkout')
const draft = JSON.parse(readFileSync(input, 'utf8'))
const bank = banks.get(draft.id)
assert(bank, 'Unrecognised champion draft')
const cards = draft.cards.map(({ id, difficulty, question, answer, distractors, fact }, i) => {
  assert.equal(id, draft.id + '-' + String(i + 1).padStart(3, '0'))
  assert.equal(distractors.length, 2)
  return { id, difficulty, prompt: question, choices: [answer, ...distractors], fact }
})
assert.equal(cards.length, 84)
const payload = JSON.stringify(cards)
assert.equal(
  createHash('sha256').update(payload).digest('hex'),
  bank.digest,
  'Bank differs from the tested version. Review it before updating the digest.',
)
const activation = bank.paired ? `activate_champion('${bank.champion}')` : `activate_${bank.name}()`
const sql = `begin;
set local standard_conforming_strings = on;
insert into trivia_private.champion_cards(champion,id,difficulty,prompt,choices,fact)
select '${bank.champion}',id,difficulty,prompt,choices,fact
from jsonb_to_recordset('${payload.replaceAll("'", "''")}'::jsonb)
  as cards(id text,difficulty text,prompt text,choices text[],fact text);
select trivia_private.${activation};
commit;
`
writeFileSync(resolve(folder, bank.name + '-private.sql'), sql, { mode: 0o600, flag: 'wx' })
console.log('84 cards verified. Wrote ' + bank.name + '-private.sql beside the private input. No database was contacted.')
