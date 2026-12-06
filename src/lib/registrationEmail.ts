/** Institutional email domain appended to the username typed in registration Step 1. */
export const INSTITUTION_DOMAIN = 'dyci.edu.ph';

const USERNAME = /^[a-z0-9](?:[a-z0-9_-]|\.(?!\.))*[a-z0-9]$|^[a-z0-9]$/;
const EMAIL = /^[^@\s]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

/**
 * The complete email sent to PASS and the school directory, or an error message.
 * Institutional mode takes the username only and appends the domain; a pasted full
 * DYCI address is accepted without duplicating the domain. Personal mode takes a
 * complete address (employees' HR-registered email); the school directory decides eligibility.
 */
export function registrationEmail(raw: string, personal: boolean): { email: string; error: string } {
  const value = raw.replace(/\s+/g, '').toLowerCase();
  if (!value) return { email: '', error: '' };
  if (personal) {
    return EMAIL.test(value) && value.length <= 255 ? { email: value, error: '' } : { email: '', error: 'Enter a complete email address.' };
  }
  let username = value;
  if (value.includes('@')) {
    const [local, domain, ...rest] = value.split('@');
    if (rest.length || domain !== INSTITUTION_DOMAIN) return { email: '', error: `Enter your DYCI username only, or choose “Use registered personal email”.` };
    username = local;
  }
  if (username.length > 64 || !USERNAME.test(username)) return { email: '', error: 'Enter a valid DYCI username (letters, numbers, dots).' };
  return { email: `${username}@${INSTITUTION_DOMAIN}`, error: '' };
}

/** Splits a saved email back into the Step 1 fields. */
export function registrationEmailFields(email: string): { value: string; personal: boolean } {
  const suffix = `@${INSTITUTION_DOMAIN}`;
  return email.endsWith(suffix) ? { value: email.slice(0, -suffix.length), personal: false } : { value: email, personal: true };
}
