/** Sidebar destinations and the page section shown at each URL. */
export type PageSection = { label: string; to: string; simulatorOnly?: boolean; adminOnly?: boolean; staffOnly?: boolean };
export const PAGE_SECTIONS = {
  users: [
    { label: 'All Users', to: '/app/users' },
    { label: 'Roles & Permissions', to: '/app/roles' },
  ],
  // Admin has no vehicle pages: licenses, documents and vehicle authorization are in each user's details
  // under All Users; emergency release history is in Reports and Analytics.
  vehicleUser: [
    { label: 'My Vehicles', to: '/app/vehicles' },
    { label: 'RFID Assignment', to: '/app/vehicles/rfid-requests' },
    { label: 'Emergency Vehicle Release', to: '/app/vehicle-releases' },
  ],
  rfid: [
    { label: 'Access Records', to: '/app/rfid/monitor', staffOnly: true },
    { label: 'RFID Credentials', to: '/app/rfid' },
    { label: 'RFID Inventory', to: '/app/rfid/inventory', adminOnly: true },
    { label: 'Gate Simulator', to: '/app/rfid/simulator', simulatorOnly: true },
  ],
  settings: [{ label: 'General', to: '/app/settings' }],
} satisfies Record<string, PageSection[]>;

export function selectedSection(sections: PageSection[], pathname: string, fallback = sections[0].label): string {
  return sections.find(section => section.to === pathname)?.label ?? fallback;
}
export function sectionPath(sections: PageSection[], label: string): string {
  return sections.find(section => section.label === label)?.to ?? sections[0].to;
}
