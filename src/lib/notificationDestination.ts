export type NotificationReference = { notification_type: string; related_type?: string | null };
/** Resolve only known, role-appropriate routes; notification payload URLs are never followed. */
export function notificationDestination(note: NotificationReference, role: string | null | undefined): { to: string; label: string } | null {
  const kind = `${note.notification_type} ${note.related_type ?? ''}`.toLowerCase();
  const staff = role === 'admin' || role === 'parking_staff';
  const member = ['student', 'faculty', 'employee'].includes(role ?? '');
  if (/violation|wrong_slot|wrong_area/.test(kind)) return role === 'parking_staff' ? { to: '/app/violations', label: 'View violations' } : null;
  if (/access_event|access_denied|gate/.test(kind)) return staff ? { to: '/app/rfid/monitor?method=all', label: 'View access records' } : null;
  if (/vehicle_release/.test(kind) && (staff || member)) return { to: '/app/vehicle-releases', label: 'View vehicle releases' };
  // Document expiration and update notices (document_license_*, document_vehicle_*; legacy renewal_* too).
  if (/document_vehicle_|renewal_vehicle_/.test(kind) && member) return {to:'/app/vehicles',label:'Upload updated OR/CR'};
  if (/document_license_|renewal_license_/.test(kind) && member) return {to:'/app/drivers',label:'Upload updated driver’s license'};
  if (/registration_application|registrationapplication|renewal_/.test(kind)) return role === 'admin' ? {to:'/app/users',label:'Review registration'} : member ? {to:'/app/drivers',label:'My registration and documents'} : null;
  if (/license|driverlicense/.test(kind)) return staff ? { to: '/app/vehicles/licenses', label: 'Review licenses' } : member ? { to: '/app/drivers', label: 'View my license' } : null;
  if (/visitor|qr_pass/.test(kind)) return staff ? { to: '/app/visitors', label: 'View visitor requests' } : role === 'guest' ? { to: '/guest-dashboard', label: 'View my visit' } : null;
  if (/rfid/.test(kind)) return staff ? { to: '/app/rfid', label: 'View RFID credentials' } : member ? { to: '/app/vehicles/rfid-requests', label: 'View my RFID assignment' } : null;
  if (/vehicle_auth|vehicle_approv|registration/.test(kind)) return staff ? { to: '/app/vehicles/authorization', label: 'View authorizations' } : member ? { to: '/app/vehicles/status', label: 'View vehicle status' } : null;
  if (/parking|slot|area|space/.test(kind)) return role === 'parking_staff' || member ? { to: '/app/parking/availability', label: 'View parking availability' } : null;
  return null;
}
