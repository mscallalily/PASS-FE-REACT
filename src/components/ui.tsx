import React, { ReactNode, useState } from 'react';
import { useDialogFocus } from './useDialogFocus';
import '../styles/operations-ui.css';
import { Link } from 'react-router-dom';
import { X, CheckCircle, AlertTriangle, Info, XCircle, Search, ArrowLeft, Eye, EyeOff } from 'lucide-react';

// Badge
type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'default' | 'purple';
export function Badge({ children, variant = 'default' }: { children: ReactNode; variant?: BadgeVariant }) {
  const cls: Record<BadgeVariant, string> = {
    success: 'bg-green-100 text-green-700 border border-green-200',
    warning: 'bg-amber-100 text-amber-700 border border-amber-200',
    danger: 'bg-red-100 text-red-700 border border-red-200',
    info: 'bg-blue-100 text-blue-700 border border-blue-200',
    default: 'bg-slate-100 text-slate-600 border border-slate-200',
    purple: 'bg-purple-100 text-purple-700 border border-purple-200',
  };
  return <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${cls[variant]}`}>{children}</span>;
}

export function statusBadge(status: string): BadgeVariant {
  const map: Record<string, BadgeVariant> = {
    active: 'success', approved: 'success', granted: 'success', 'checked-out': 'default', completed: 'success', resolved: 'success', authorized: 'success', valid: 'success',
    pending: 'warning', 'pending-review': 'warning', 'under-review': 'warning', ongoing: 'warning',
    suspended: 'danger', denied: 'danger', rejected: 'danger', expired: 'danger', open: 'danger', 'access-denied': 'danger', invalid: 'danger', dismissed: 'default',
    'checked-in': 'info', unassigned: 'default', maintenance: 'purple', reserved: 'purple', warning: 'warning', success: 'success',
  };
  return map[status] ?? 'default';
}

// Button
type BtnVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline' | 'success';
export function Button({
  children, variant = 'primary', className = '', onClick, type = 'button', disabled, size = 'md',
}: {
  children: ReactNode; variant?: BtnVariant; className?: string; onClick?: () => void;
  type?: 'button' | 'submit'; disabled?: boolean; size?: 'sm' | 'md' | 'lg';
}) {
  const base = 'min-h-11 justify-center whitespace-normal text-center inline-flex items-center gap-2 font-medium rounded-lg transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed';
  const sz = { sm: 'px-3 py-1.5 text-xs', md: 'px-4 py-2 text-sm', lg: 'px-6 py-3 text-base' };
  const vars: Record<BtnVariant, string> = {
    primary: 'bg-[#080677] hover:bg-[#0a0a99] text-white focus:ring-[#080677]',
    secondary: 'bg-[#96D1F2] hover:bg-[#7fc3ea] text-[#080677] focus:ring-[#080677]',
    danger: 'bg-red-600 hover:bg-red-700 text-white focus:ring-red-500',
    ghost: 'bg-transparent hover:bg-blue-50 text-[#080677] focus:ring-[#080677]',
    outline: 'border border-[#080677] text-[#080677] hover:bg-blue-50 focus:ring-[#080677] bg-white',
    success: 'bg-green-600 hover:bg-green-700 text-white focus:ring-green-500',
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`${base} ${sz[size]} ${vars[variant]} ${className}`}>
      {children}
    </button>
  );
}

// Card
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`min-w-0 bg-white rounded-xl shadow-sm border border-blue-100 ${className}`}>{children}</div>;
}

// Input
export function Input({ label, error, hint, className = '', ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string; hint?: string }) {
  const generatedId = React.useId(), id = props.id || generatedId;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {label && <label htmlFor={id} className="text-sm font-medium text-slate-700">{label}{props.required && <span className="ml-1 text-red-600" aria-hidden="true">*</span>}</label>}
      <input
        {...props}
        id={id}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={[props['aria-describedby'], hint ? id + '-hint' : null, error ? id + '-error' : null].filter(Boolean).join(' ') || undefined}
        className={`w-full min-w-0 min-h-11 border ${error ? 'border-red-400' : 'border-slate-200'} rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:border-transparent bg-white ${className}`}
      />
      {hint && <p id={id + '-hint'} className="text-xs text-slate-500">{hint}</p>}
      {error && <p id={id + '-error'} role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

// Philippine mobile number (09XXXXXXXXX), kept as a string so the leading zero stays.
export const MOBILE_MESSAGE = 'Mobile number must contain 11 digits.';
export const isMobileNumber = (value: string) => /^09\d{9}$/.test(value);
/** Digits only, at most 11; +63 9XX… (the same number in international form) becomes 09XX…. */
export function mobileDigits(value: string): string {
  const compact = value.replace(/[^\d+]/g, '');
  const local = /^\+639/.test(compact) ? '0' + compact.slice(3) : compact;
  return local.replace(/\D/g, '').slice(0, 11);
}
/** Typed and pasted input is reduced to at most 11 digits; a paste replaces the field so a long number is not cut mid-way. */
export function MobileInput({ value, onValueChange, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & { label?: string; error?: string; hint?: string; value: string; onValueChange: (value: string) => void }) {
  return <Input {...props} type="tel" inputMode="numeric" autoComplete={props.autoComplete ?? 'tel'} maxLength={11} pattern="09[0-9]{9}" title={MOBILE_MESSAGE}
    placeholder={props.placeholder ?? '09XXXXXXXXX'} value={mobileDigits(value)}
    onChange={event => onValueChange(mobileDigits(event.target.value))}
    onPaste={event => { event.preventDefault(); onValueChange(mobileDigits(event.clipboardData.getData('text'))); }} />;
}

// Password input: hidden by default; Eye shows it, EyeOff hides it. Each field has its own control.
export function PasswordInput({ label, error, className = '', ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string; error?: string }) {
  const [shown, setShown] = useState(false);
  const generatedId = React.useId(), id = props.id || generatedId;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-slate-700">{label}{props.required && <span className="ml-1 text-red-600" aria-hidden="true">*</span>}</label>
      <div className="relative">
        <input
          {...props}
          id={id}
          type={shown ? 'text' : 'password'}
          aria-invalid={error ? true : props['aria-invalid']}
          aria-describedby={[props['aria-describedby'], error ? id + '-error' : null].filter(Boolean).join(' ') || undefined}
          className={`w-full min-w-0 min-h-11 border ${error ? 'border-red-400' : 'border-slate-200'} rounded-lg pl-3 pr-12 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:border-transparent bg-white [&::-ms-reveal]:hidden ${className}`}
        />
        <button type="button" onClick={() => setShown(value => !value)} disabled={props.disabled}
          aria-label={`${shown ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={shown} aria-controls={id}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-slate-500 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] disabled:opacity-50">
          {shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {error && <p id={id + '-error'} role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

// Select
export function Select({ label, error, children, className = '', ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string; error?: string }) {
  const generatedId = React.useId(), id = props.id || generatedId;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {label && <label htmlFor={id} className="text-sm font-medium text-slate-700">{label}{props.required && <span className="ml-1 text-red-600" aria-hidden="true">*</span>}</label>}
      <select
        {...props}
        id={id}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={[props['aria-describedby'], error ? id + '-error' : null].filter(Boolean).join(' ') || undefined}
        className={`w-full min-w-0 min-h-11 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:border-transparent bg-white ${className}`}
      >
        {children}
      </select>
      {error && <p id={id + '-error'} role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

// Modal
export function Modal({ open, onClose, title, children, size = 'md' }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const dialogRef = useDialogFocus(open, onClose);
  if (!open) return null;
  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };
  return (
    <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fadein">
      <div className={`bg-white rounded-2xl shadow-2xl w-full ${widths[size]} max-h-[90dvh] overflow-y-auto`}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h2 className="font-semibold text-slate-800 text-lg">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-lg hover:bg-slate-100 transition-colors shrink-0"><X size={18} /></button>
        </div>
        <div className="p-4 sm:p-6 min-w-0">{children}</div>
      </div>
    </div>
  );
}

// Toast
export function Toast({ message, type = 'success', onClose }: { message: string; type?: 'success' | 'error' | 'warning' | 'info'; onClose: () => void }) {
  const cfg = {
    success: { icon: <CheckCircle size={18} />, cls: 'bg-green-600' },
    error: { icon: <XCircle size={18} />, cls: 'bg-red-600' },
    warning: { icon: <AlertTriangle size={18} />, cls: 'bg-amber-500' },
    info: { icon: <Info size={18} />, cls: 'bg-blue-600' },
  };
  const c = cfg[type];
  return (
    <div className={`fixed top-5 right-5 z-[100] flex items-center gap-3 px-4 py-3 rounded-xl text-white shadow-lg ${c.cls} animate-fadein max-w-sm`}>
      {c.icon}
      <span className="text-sm font-medium">{message}</span>
      <button onClick={onClose} className="ml-2 opacity-80 hover:opacity-100"><X size={16} /></button>
    </div>
  );
}

// Stat Card
export function StatCard({ label, value, icon, color = 'blue', sub, to, onClick }: {
  label: string; value: string | number; icon: ReactNode; color?: string; sub?: string; to?: string;
  /** Opens details in place (for example a modal) instead of navigating. */
  onClick?: () => void;
}) {
  const colors: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-600',
    green: 'bg-green-50 text-green-600',
    red: 'bg-red-50 text-red-600',
    amber: 'bg-amber-50 text-amber-600',
    purple: 'bg-purple-50 text-purple-600',
    sky: 'bg-sky-50 text-sky-600',
    navy: 'bg-[#F4F7FB] text-[#080677]',
  };
  const content = (
    <Card className="p-4 sm:p-5 h-full">
      <div className="flex flex-col-reverse sm:flex-row items-start justify-between gap-2">
        <div className="min-w-0 flex-1 break-words">
          <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">{label}</p>
          <p className="text-2xl font-bold text-slate-800 mt-1">{value}</p>
          {sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}
        </div>
        <div className={`shrink-0 p-2 sm:p-3 rounded-xl ${colors[color] ?? colors.blue}`}>{icon}</div>
      </div>
      {(to || onClick) && <span className="pass-stat-detail">View details <ArrowLeft size={12} className="rotate-180" aria-hidden="true"/></span>}
    </Card>
  );
  if (onClick) return <button type="button" onClick={onClick} aria-label={`View ${label}`} className="pass-stat-link block w-full text-left">{content}</button>;
  return to ? <Link to={to} aria-label={`View ${label}`} className="pass-stat-link">{content}</Link> : content;
}

// Table
export function Table({ columns, data, onRowClick }: {
  columns: { key: string; label: string; render?: (row: any) => ReactNode }[];
  data: any[];
  onRowClick?: (row: any) => void;
}) {
  if (data.length === 0) {
    return (
      <div className="py-16 text-center text-slate-400">
        <Info size={32} className="mx-auto mb-2 opacity-40" />
        <p className="text-sm">No records found.</p>
      </div>
    );
  }
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="pass-responsive-table w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100">
            {columns.map(c => (
              <th key={c.key} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide whitespace-nowrap">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, i) => (
            <tr
              key={i}
              onClick={() => onRowClick?.(row)}
              className={`border-b border-slate-50 hover:bg-blue-50/50 transition-colors ${onRowClick ? 'cursor-pointer' : ''}`}
            >
              {columns.map(c => (
                <td key={c.key} data-label={c.label} className="px-4 py-3 text-slate-700">
                  <div className="pass-cell-value">{c.render ? c.render(row) : row[c.key]}</div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Back to Dashboard
export function BackToDashboard() {
  return (
    <Link
      to="/app/dashboard"
      className="inline-flex items-center gap-1.5 mb-2 -ml-2 px-2 py-1 rounded-lg text-sm font-medium text-[#2563EB] hover:text-[#080677] hover:bg-blue-50 transition-colors focus:outline-none focus:ring-2 focus:ring-[#080677] focus:ring-offset-1"
    >
      <ArrowLeft size={16} className="shrink-0" />
      Back to Dashboard
    </Link>
  );
}

// Page Header
export function PageHeader({ title, subtitle, action, backToDashboard = false }: {
  title: string; subtitle?: string; action?: ReactNode; backToDashboard?: boolean;
}) {
  return (
    <div className="min-w-0 flex items-start justify-between mb-6 flex-wrap gap-3">
      <div>
        {backToDashboard && <BackToDashboard />}
        <h1 className="text-xl font-bold text-[#080677]">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {action && <div>{action}</div>}
    </div>
  );
}

// Confirm Dialog
export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', confirmVariant = 'danger' }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: string; message: string;
  confirmLabel?: string; confirmVariant?: BtnVariant;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <p className="text-sm text-slate-600 mb-6">{message}</p>
      <div className="flex flex-wrap gap-3 justify-end">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant={confirmVariant} onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}

// Tabs
export function Tabs({ tabs, active, onChange }: { tabs: string[]; active: string; onChange: (t: string) => void }) {
  // A single tab is just a duplicate of the page title, so don't render it.
  if (tabs.length < 2) return null;
  return (
    <div className="flex gap-1 border-b border-slate-200 mb-6 flex-wrap">
      {tabs.map(t => (
        <button
          key={t}
          onClick={() => onChange(t)}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${
            active === t ? 'border-[#2563EB] text-[#2563EB]' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

// Search + Filter bar
export function SearchBar({ value, onChange, placeholder = 'Search...', children }: {
  value: string; onChange: (v: string) => void; placeholder?: string; children?: ReactNode;
}) {
  return (
    <div className="flex gap-3 flex-wrap mb-5">
      <div className="relative w-full flex-[1_0_100%] sm:flex-1 min-w-0 sm:min-w-[200px]">
        <input
          type="search"
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full min-w-0 min-h-11 border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB] bg-white"
        />
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      </div>
      {children}
    </div>
  );
}

// Toggle Switch
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <label className="flex items-center gap-2 cursor-pointer">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-10 h-5 rounded-full transition-colors ${checked ? 'bg-[#080677]' : 'bg-slate-300'}`}
      >
        <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </button>
      {label && <span className="text-sm text-slate-600">{label}</span>}
    </label>
  );
}

// Empty state
export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="w-16 h-16 rounded-full bg-blue-50 flex items-center justify-center mb-4">
        <Info size={28} className="text-blue-300" />
      </div>
      <h3 className="font-semibold text-slate-600 mb-1">{title}</h3>
      {description && <p className="text-sm text-slate-400 max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// Loading spinner
export function Spinner({ size = 24 }: { size?: number }) {
  return (
    <svg className="animate-spin text-[#2563EB]" width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}

// Pagination
export function Pagination({ page, total, perPage, onChange }: { page: number; total: number; perPage: number; onChange: (p: number) => void }) {
  const pages = Math.ceil(total / perPage);
  if (pages <= 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mt-4 px-4 py-3 border-t border-slate-100">
      <p className="text-xs text-slate-500">Showing {Math.min((page - 1) * perPage + 1, total)}–{Math.min(page * perPage, total)} of {total}</p>
      <div className="flex flex-wrap gap-1">
        <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)} className="min-h-11 px-3 rounded-lg text-sm disabled:opacity-40">Previous</button>
        {Array.from({ length: pages }, (_, i) => i + 1).filter(p => p === 1 || p === pages || Math.abs(p - page) <= 1).map((p, index, visible) => <React.Fragment key={p}>{index > 0 && p - visible[index - 1] > 1 && <span className="self-center text-slate-400">…</span>}
          <button key={p} onClick={() => onChange(p)}
            aria-current={p === page ? 'page' : undefined}
            className={`min-w-11 min-h-11 rounded-lg text-xs font-medium transition-colors ${p === page ? 'bg-[#080677] text-white' : 'text-slate-500 hover:bg-blue-50'}`}>
            {p}
          </button></React.Fragment>)}
        <button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => onChange(page + 1)} className="min-h-11 px-3 rounded-lg text-sm disabled:opacity-40">Next</button>
      </div>
    </div>
  );
}
