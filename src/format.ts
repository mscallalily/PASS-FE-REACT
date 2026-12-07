const TZ = (import.meta.env.VITE_TIMEZONE as string | undefined) || 'Asia/Manila';

/** Mirrors the Blade formats: "M j, Y g:i A", "M j, g:i A" and "M j, g:i:s A". */
export function fmt(iso: string | null | undefined, opts: { year?: boolean; seconds?: boolean } = {}): string {
  if (!iso) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true,
  }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  const time = `${parts.hour}:${parts.minute}${opts.seconds ? `:${parts.second}` : ''} ${parts.dayPeriod}`;
  return opts.year ? `${parts.month} ${parts.day}, ${parts.year} ${time}` : `${parts.month} ${parts.day}, ${time}`;
}

export const ucfirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
