export type NotificationReference = {
  notification_type: string;
  related_type?: string | null;
  related_id?: number | null;
  payload?: { vehicle_id?: number | null; resolved?: boolean } | null;
};

/** Vehicle of a document notice: expiry reminders carry it in the payload, update notices as the related record. */
function noticeVehicleId(note: NotificationReference): number | null {
  if (note.payload?.vehicle_id) return Number(note.payload.vehicle_id);
  return /(^|\\)Vehicle$/.test(note.related_type ?? '') && note.related_id ? Number(note.related_id) : null;
}

/** Resolve only known, role-appropriate routes; notification payload URLs are never followed. */
export function notificationDestination(note: NotificationReference, role: string | null | undefined): { to: string; label: string } | null {
  const kind = `${note.notification_type} ${note.related_type ?? ''}`.toLowerCase();
  const staff = role === 'admin' || role === 'parking_staff';
  const member = ['student', 'faculty', 'employee'].includes(role ?? '');
  if (/violation|wrong_slot|wrong_area/.test(kind)) return role === 'parking_staff' ? { to: '/app/violations', label: 'View violations' } : null;
  if (/access_event|access_denied|gate/.test(kind)) return staff ? { to: '/app/rfid/monitor?method=all', label: 'View access records' } : null;
  if (/vehicle_release/.test(kind) && (staff || member)) return { to: role === 'parking_staff' ? '/app/rfid/monitor?view=releases' : '/app/vehicle-releases', label: 'View vehicle releases' };
  // Document expiration and update notices open the matching update modal in My Vehicle.
  // A notice resolved by a later valid update has no action.
  const documentNotice = /^(document|renewal)_(license|vehicle)_/.exec(note.notification_type);
  if (documentNotice && member) {
    if (note.payload?.resolved) return null;
    if (/_updated$/.test(note.notification_type)) return { to: '/app/vehicles', label: 'View My Vehicle' };
    if (documentNotice[2] === 'vehicle') {
      const vehicle = noticeVehicleId(note);
      return { to: `/app/vehicles?update=vehicle${vehicle ? `&vehicle=${vehicle}` : ''}`, label: 'Update OR/CR' };
    }
    return { to: '/app/vehicles?update=license', label: 'Update License' };
  }
  if (/registration_application|registrationapplication|renewal_/.test(kind)) return role === 'admin' ? {to:'/app/users',label:'Review registration'} : member ? {to:'/app/vehicles',label:'View My Vehicle'} : null;
  if (/license|driverlicense/.test(kind)) return role === 'admin' ? { to: '/app/users', label: 'View user accounts' } : staff ? { to: '/app/rfid/monitor', label: 'View registered vehicles' } : member ? { to: '/app/vehicles', label: 'View My Vehicle' } : null;
  if (/visitor|qr_pass/.test(kind)) return staff ? { to: '/app/visitors', label: 'View visitor requests' } : role === 'guest' ? { to: '/guest-dashboard', label: 'View my visit' } : null;
  if (/rfid/.test(kind)) return role === 'admin' ? { to: '/app/rfid', label: 'View RFID credentials' } : staff ? { to: '/app/rfid/monitor', label: 'View access records' } : member ? { to: '/app/vehicles/rfid-requests', label: 'View my RFID assignment' } : null;
  if (/vehicle_auth|vehicle_approv|registration/.test(kind)) return role === 'admin' ? { to: '/app/users', label: 'View user accounts' } : staff ? { to: '/app/rfid/monitor', label: 'View registered vehicles' } : member ? { to: '/app/vehicles', label: 'View My Vehicle' } : null;
  if (/parking|slot|area|space/.test(kind)) return role === 'parking_staff' ? { to: '/app/dashboard', label: 'View parking availability' } : member ? { to: '/app/parking/availability', label: 'View parking availability' } : null;
  return null;
}
