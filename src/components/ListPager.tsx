import React from 'react';
import { Button } from './ui';
import type { ListMeta } from '../lib/listPage';

export const PAGE_SIZES = [10, 25, 50] as const;

/** Previous/Next paging with the total; optionally a rows-per-page choice (10, 25, 50). */
export default function ListPager({ meta, busy, onChange, label = 'results', perPage, onPerPage }: { meta: ListMeta | null; busy?: boolean; onChange: (page: number) => void; label?: string; perPage?: number; onPerPage?: (size: number) => void }) {
  if (!meta) return null;
  return <nav aria-label={`${label} pages`} className="pass-list-pager flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-slate-500">
    <p role="status">{meta.total} {label} · Page {meta.current_page} of {meta.last_page}</p>
    <div className="flex flex-wrap items-center gap-2">
      {onPerPage && <label className="flex items-center gap-2">Rows<select aria-label="Rows per page" value={perPage ?? meta.per_page} disabled={busy} onChange={e => onPerPage(Number(e.target.value))} className="min-h-11 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700">{PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}</select></label>}
      <Button className="min-h-11" variant="outline" disabled={busy || meta.current_page <= 1} onClick={() => onChange(meta.current_page - 1)}>Previous</Button><Button className="min-h-11" variant="outline" disabled={busy || meta.current_page >= meta.last_page} onClick={() => onChange(meta.current_page + 1)}>Next</Button>
    </div>
  </nav>;
}
