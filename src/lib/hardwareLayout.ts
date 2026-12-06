export const HARDWARE_PATH = '/app/hardware';

export function hasHardwareAccess(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'parking_staff';
}

export function showGateNotice(role: string | null | undefined, pathname: string): boolean {
  return hasHardwareAccess(role) && pathname !== HARDWARE_PATH;
}
