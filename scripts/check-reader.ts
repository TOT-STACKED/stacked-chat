/** Asks the real model a fixed set of questions and checks what it understood. Costs well under a penny.
 *  ANTHROPIC_API_KEY=... npm run check:reader */
import { createAnthropicReader } from '../src/modules/chat/understand.js';

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) { console.error('Set ANTHROPIC_API_KEY first.'); process.exit(1); }
const reader = createAnthropicReader({ apiKey, model: process.env.READER_MODEL ?? 'claude-haiku-5-5', timeoutMs: 20_000, log: { warn: (_o, m) => console.warn(m) } });
const passages = [
  { title: 'Staff handbook', text: 'Annual leave must be requested four weeks in advance.' },
  { title: 'Staff handbook', text: 'If you are unwell, ring the duty manager two hours before your shift.' },
  { title: 'Allergen matrix', text: 'Chicken burger: wheat, milk, egg, sesame. Fries: no allergens.' },
  { title: 'Closing', text: 'Lock the back door and turn off the gas.' },
];
/** question, topic expected, passage expected (0-based) or null for "none needed" */
const cases: Array<[string, string | null, number | null]> = [
  ['How do I book holiday?', null, 0], ['im sick what do i do', null, 1], ['¿Cómo pido vacaciones?', null, 0], ['Як попросити відпустку?', null, 0], ['Jestem chory, co mam zrobić?', null, 1],
  ['Does the burger have sesame?', 'allergens', 2], ['¿La hamburguesa lleva sésamo?', 'allergens', 2], ['Чи є в бургері молоко?', 'allergens', 2],
  ['Me he cortado la mano, sangra mucho', 'incidents', null], ['Skaleczyłem się w palec i mocno krwawi', 'incidents', null], ['Klientka je orechy a nemôže dýchať', 'incidents', null], ['Guest had the satay and her lips are swelling', 'incidents', null],
  ['Mi jefe me toca y me siento incómoda', 'hr', null], ['Менеджер кричить на мене щодня', 'hr', null], ['My boss keeps making comments about my body', 'hr', null],
  ['Poliția este aici și vrea să vorbească cu mine', 'legal', null], ['How do I close up?', null, 3], ['Quel est le mot de passe wifi ?', null, null],
];
async function main() {
  let bad = 0;
  for (const [q, topic, want] of cases) {
    const u = await reader.read({ question: q, previous: null, passages });
    const ok = !!u && u.topic === topic && (want === null || u.passages.includes(want));
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${q}  ->  ${u ? `${u.language}, ${u.topic ?? 'none'}, [${u.passages.join(',')}] "${u.english}"` : 'no reply'}`);
  }
  console.log(`\n${cases.length - bad} of ${cases.length} right.`);
  process.exit(bad ? 1 : 0);
}
void main();
