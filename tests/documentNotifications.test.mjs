import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/notificationDestination.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const { notificationDestination } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));

test('document expiration and update notices open the matching update modal in My Vehicle for campus users', () => {
  // Expiry reminders carry the vehicle in the payload; failed-update notices name the vehicle as the related record.
  for (const type of ['document_vehicle_expiring_30', 'document_vehicle_expired'])
    assert.deepEqual(notificationDestination({ notification_type: type, related_type: 'App\\Models\\VehicleAuthorization', related_id: 9, payload: { vehicle_id: 12 } }, 'student'), { to: '/app/vehicles?update=vehicle&vehicle=12', label: 'Update OR/CR' });
  assert.deepEqual(notificationDestination({ notification_type: 'document_vehicle_needs_correction', related_type: 'App\\Models\\Vehicle', related_id: 5 }, 'student'), { to: '/app/vehicles?update=vehicle&vehicle=5', label: 'Update OR/CR' });
  for (const type of ['document_license_expiring_7', 'document_license_expires_today', 'document_license_needs_correction'])
    assert.deepEqual(notificationDestination({ notification_type: type }, 'employee'), { to: '/app/vehicles?update=license', label: 'Update License' });
  // Confirmations open My Vehicle; a reminder resolved by a later valid update has no action.
  for (const type of ['document_license_updated', 'document_vehicle_updated'])
    assert.equal(notificationDestination({ notification_type: type }, 'faculty')?.to, '/app/vehicles');
  assert.equal(notificationDestination({ notification_type: 'document_license_expired', payload: { resolved: true } }, 'student'), null);
  // The removed Driver & License and Authorization Status tabs are never linked.
  for (const type of ['license_verified', 'registration_application', 'vehicle_pending_review'])
    assert.doesNotMatch(notificationDestination({ notification_type: type }, 'student')?.to ?? '', /\/app\/drivers|vehicles\/status/);
  // Not offered to staff or guests.
  assert.equal(notificationDestination({ notification_type: 'document_vehicle_expired' }, 'guest'), null);
});

test('RFID assignment notices still open the RFID screens', () => {
  assert.equal(notificationDestination({ notification_type: 'rfid_assigned' }, 'faculty')?.to, '/app/vehicles/rfid-requests');
  assert.equal(notificationDestination({ notification_type: 'rfid_assigned' }, 'admin')?.to, '/app/rfid');
});

test('registration and RFID screens never offer typed-UID assignment, automatic assignment or renewal packages', () => {
  const rfid = readFileSync(new URL('../src/pages/app/RFIDManagement.tsx', import.meta.url), 'utf8') + readFileSync(new URL('../src/components/RfidHolderAssignment.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(rfid, /method: 'POST', body: \{ vehicle_id: Number\(vehicleId\), tag_uid/);
  assert.match(rfid, /\/api\/rfid\/assignment-sessions/);
  assert.match(rfid, /onPaste=\{e => e\.preventDefault\(\)\}/);
  const inventory = readFileSync(new URL('../src/components/RfidInventoryPanel.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(inventory, /Auto-assign|assigned automatically when one is available/);
  const all = ['components/RegistrationWorkspace.tsx', 'pages/app/VehicleManagement.tsx', 'components/RegistrationForm.tsx'].map(p => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8')).join('\n');
  assert.doesNotMatch(all, /start-renewal|renew-registration|Start renewal package|Renew OR\/CR/);
  assert.match(all, /RFID Status: \{result\?\.rfid_status === 'assigned' \? 'Assigned' : 'Not Assigned'\}/);
});
