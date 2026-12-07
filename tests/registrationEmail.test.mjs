import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/registrationEmail.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const { registrationEmail, registrationEmailFields } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));

test('the username gets the institutional domain, trimmed and lower-cased', () => {
  assert.deepEqual(registrationEmail('reyes.andrea.college', false), { email: 'reyes.andrea.college@dyci.edu.ph', error: '' });
  assert.equal(registrationEmail('  Reyes.Andrea.COLLEGE \t', false).email, 'reyes.andrea.college@dyci.edu.ph');
  assert.equal(registrationEmail('santos.marco.123456789012', false).email, 'santos.marco.123456789012@dyci.edu.ph');
  assert.equal(registrationEmail('daniel.ramos', false).email, 'daniel.ramos@dyci.edu.ph');
  assert.equal(registrationEmail('', false).email, '');
});

test('a pasted full DYCI address is not given the domain twice', () => {
  assert.equal(registrationEmail('reyes.andrea.college@dyci.edu.ph', false).email, 'reyes.andrea.college@dyci.edu.ph');
  assert.equal(registrationEmail('Reyes.Andrea.College@DYCI.EDU.PH ', false).email, 'reyes.andrea.college@dyci.edu.ph');
});

test('malformed usernames and other domains are refused in institutional mode', () => {
  for (const bad of ['reyes..andrea', '.reyes', 'reyes.', 'reyes andrea!', 'a@b@dyci.edu.ph', 'name@gmail.com', 'name@dyci.edu.ph.evil.com'])
    assert.equal(registrationEmail(bad, false).email, '', bad);
  assert.match(registrationEmail('name@gmail.com', false).error, /personal email/);
});

test('personal mode keeps a complete address for the school directory to classify', () => {
  assert.equal(registrationEmail(' Daniel.Ramos@Outlook.com ', true).email, 'daniel.ramos@outlook.com');
  assert.equal(registrationEmail('daniel.ramos', true).email, '');
  assert.equal(registrationEmail('daniel@outlook', true).email, '');
});

test('a restored draft splits back into the username or the personal address', () => {
  assert.deepEqual(registrationEmailFields('reyes.andrea.college@dyci.edu.ph'), { value: 'reyes.andrea.college', personal: false });
  assert.deepEqual(registrationEmailFields('daniel.ramos@outlook.com'), { value: 'daniel.ramos@outlook.com', personal: true });
});

test('Step 1 shows the fixed domain and the personal email option, and adds no user type choice', () => {
  const form = readFileSync(new URL('../src/components/RegistrationForm.tsx', import.meta.url), 'utf8');
  assert.match(form, /@\{INSTITUTION_DOMAIN\}/);
  assert.match(form, /Use registered personal email/);
  assert.match(form, /body: JSON\.stringify\(\{ email: normalized \}\)/);
  assert.doesNotMatch(form, /<select[^>]*user_?type/i);
});
