import { formatCampusDateTime } from '../../lib/datetime';
import { PrivilegedAccountInviteModal, PrivilegedInvitationStatus } from '../../components/PrivilegedAccountInvitations';
import { jsonFetch } from '../../lib/http';
import { PAGE_SECTIONS, selectedSection } from '../../lib/pageSections';

import RegistrationWorkspace from '../../components/RegistrationWorkspace';
import UserAccountDetails from '../../components/UserAccountDetails';
import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import {
  PageHeader,
  Card,
  Badge,
  statusBadge,
  Button,
  Table,
  SearchBar,
  Select,
  Modal,
  Toast,
} from '../../components/ui';
import { UserPlus, Check, X, RefreshCw } from 'lucide-react';
import { apiBlob, apiRequest as apiJson } from '../../lib/apiClient';
import ListPager, { PAGE_SIZES } from '../../components/ListPager';

/** One status filter: "All" includes archived accounts so an archived row stays visible with its Restore button. */
const STATUS_VIEWS = [['all', 'All'], ['active', 'Active'], ['archived', 'Archived'], ['pending', 'Pending'], ['suspended', 'Suspended'], ['deactivated', 'Deactivated']] as const;
type StatusView = typeof STATUS_VIEWS[number][0];
const CATEGORY_LABELS: Record<string, string> = { college: 'College students', shs: 'Senior high students', student_unclassified: 'Students (level not recorded)', employee: 'Employees', visitor: 'Visitors', staff: 'Admin & Parking Staff' };
type SchoolIdCheck = { status: string; reasons: string[]; note: string; checks: Record<string, { result: string; detail: string }> };
const ID_CHECK_LABELS: Record<string, string> = { matched: 'Details matched', manual_review: 'Staff review needed', pending_review: 'Staff review needed', staff_verified: 'Verified by staff', unavailable: 'Automatic reader unavailable', needs_correction: 'Needs correction' };

type UserStatus =
  | 'pending'
  | 'active'
  | 'suspended'
  | 'deactivated';

interface UserRow {
  id: string;
  name: string;
  email: string;
  idNum: string;
  role: string;
  userType: string;
  dept: string;
  contact: string;
  status: UserStatus;
  registered: string;
  registrationCategory?: string | null;
  yearLevel?: string | null;
  section?: string | null;
  schoolIdCheck?: SchoolIdCheck | null;
  schoolIdSubmitted?: boolean;
  archivedAt?: string | null;
}

interface ApiUser {
  id: string;
  name?: string;
  email?: string;
  idNum?: string | null;
  role?: string | null;
  userType?: string | null;
  dept?: string | null;
  contact?: string | null;
  status: UserStatus;
  registered?: string | null;
  registrationCategory?: string | null;
  yearLevel?: string | null;
  section?: string | null;
  schoolIdCheck?: SchoolIdCheck | null;
  schoolIdSubmitted?: boolean;
  archivedAt?: string | null;
}

interface ApiListResponse {
  users?: {
    data?: ApiUser[];
    current_page?: number;
    last_page?: number;
    total?: number;
  };
  message?: string;
}

function getToken(): string | null {
  return (
    localStorage.getItem('pass_auth_token') ||
    sessionStorage.getItem('pass_auth_token')
  );
}

function displayRole(role?: string | null, userType?: string | null) {
  const value = (role || userType || 'user').toLowerCase();

  if (['parking_staff', 'security', 'parking'].includes(value)) {
    return 'parking_staff';
  }

  if (['administrator', 'parking_admin'].includes(value)) {
    return 'admin';
  }

  return value;
}

function mapUser(user: ApiUser): UserRow {
  return {
    id: String(user.id),
    name: user.name?.trim() || 'Unnamed User',
    email: user.email || '',
    idNum: user.idNum || '—',
    role: displayRole(user.role, user.userType),
    userType: user.userType || 'other',
    dept: user.dept || '—',
    contact: user.contact || '—',
    status: user.status,
    registered: user.registered || '',
    registrationCategory: user.registrationCategory, yearLevel: user.yearLevel, section: user.section, schoolIdCheck: user.schoolIdCheck, schoolIdSubmitted: user.schoolIdSubmitted,
    archivedAt: user.archivedAt ?? null,
  };
}

function formatDate(value: string) {
  return formatCampusDateTime(value);
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();

  if (!token) {
    throw new Error('Your session has expired. Please log in again.');
  }

  const response = await jsonFetch(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers as Record<string, string> | undefined),
    },
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data.message || `Request failed with status ${response.status}.`
    );
  }

  return data as T;
}

export default function UserManagement() {
  const { pathname } = useLocation();
  const tab = selectedSection(PAGE_SECTIONS.users, pathname);
  const [params, setParams] = useSearchParams();
  const category = CATEGORY_LABELS[params.get('category') ?? ''] ? params.get('category')! : '';
  const initialView = STATUS_VIEWS.find(([value]) => value === params.get('status'))?.[0] ?? 'all';

  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState('');
  const [page, setPage] = useState(1), [lastPage, setLastPage] = useState(1), [total, setTotal] = useState(0);
  const [perPage, setPerPage] = useState<number>(PAGE_SIZES[0]);

  const [view, setView] = useState<StatusView>(initialView);
  const [applicationsWaiting, setApplicationsWaiting] = useState(false);
  useEffect(() => {
    // The consolidated review queue appears only while complete applications are waiting for a decision.
    let cancelled = false;
    apiJson<{ data?: unknown[] }>('/api/registration/applications?status=under_review&page=1')
      .then(result => { if (!cancelled) setApplicationsWaiting(Array.isArray(result.data) && result.data.length > 0); })
      .catch(() => { if (!cancelled) setApplicationsWaiting(false); });
    return () => { cancelled = true; };
  }, []);
  const [archiveTarget, setArchiveTarget] = useState<UserRow | null>(null);
  const [archiveReason, setArchiveReason] = useState('');
  const [archiveError, setArchiveError] = useState('');

  const [users, setUsers] = useState<UserRow[]>([]);
  const [selected, setSelected] = useState<UserRow | null>(null);

  const [idPreview, setIdPreview] = useState<{ url: string; pdf: boolean } | null>(null);
  const [idError, setIdError] = useState('');
  const [idLoading, setIdLoading] = useState(false);
  const previewSequence = useRef(0);
  useEffect(() => { previewSequence.current++; setIdPreview(null); setIdError(''); setIdLoading(false); }, [selected?.id]);
  useEffect(() => () => { if (idPreview) URL.revokeObjectURL(idPreview.url); }, [idPreview]);
  const viewSchoolId = async () => {
    if (!selected || idLoading) return;
    const seq = ++previewSequence.current;
    setIdLoading(true); setIdError('');
    try { const blob = await apiBlob(`/api/admin/users/${selected.id}/school-id`); if (seq !== previewSequence.current) return; setIdPreview({ url: URL.createObjectURL(blob), pdf: blob.type === 'application/pdf' }); }
    catch (error) { if (seq === previewSequence.current) setIdError(error instanceof Error ? error.message : 'Unable to load the ID.'); }
    finally { if (seq === previewSequence.current) setIdLoading(false); }
  };

  const [detailsKey, setDetailsKey] = useState(0);
  const [showAdd, setShowAdd] = useState(false);
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3500);
  };



  useEffect(() => {
    if (tab === 'Roles & Permissions') return;
    setLoading(true);
    setError('');

    let cancelled = false;

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');

      try {
        const query = new URLSearchParams({ page: String(page), per_page: String(perPage) });
        if (filterRole) query.set('role', filterRole);
        if (category) query.set('category', category);
        if (view === 'all' || view === 'archived') query.set('archive', view);
        else query.set('status', view);
        if (search.trim()) query.set('search', search.trim());
        const endpoint = `/api/admin/users?${query}`;

        const result = await apiRequest<ApiListResponse>(endpoint);
        const rows = (result.users?.data || []).map(mapUser);

        if (!cancelled) {
          setUsers(rows); setLastPage(result.users?.last_page ?? 1); setTotal(result.users?.total ?? 0);
        }
      } catch (err) {
        if (!cancelled) {
          setUsers([]);
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load users.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tab, search, view, filterRole, category, page, perPage, refreshKey]);
  useEffect(() => { setPage(1); }, [tab, search, view, filterRole, category, perPage]);

  const filtered = users.filter((user) => {
    const matchRole = !filterRole || user.role === filterRole;
    return matchRole;
  });


  async function handleDecision(
    user: UserRow,
    decision: 'approve' | 'reject'
  ) {
    const needsSchoolReview = decision === 'approve' && user.schoolIdCheck?.status === 'pending_review';
    if (needsSchoolReview && (selected?.id !== user.id || !idPreview)) {
      setSelected(user);
      showToast('Open the submitted institutional ID and check the printed details before approving.');
      return;
    }
    const action = decision === 'approve' ? 'approve' : 'reject';
    const confirmation =
      decision === 'approve'
        ? (needsSchoolReview ? `Confirm that the ID photo matches ${user.name} and the institutional ID number shown on the account?` : `Approve the account of ${user.name}?`)
        : `Reject and deactivate the account of ${user.name}?`;

    if (!window.confirm(confirmation)) return;

    setActionId(user.id);
    setError('');

    try {
      await apiRequest<{ message?: string }>(
        `/api/admin/users/${encodeURIComponent(user.id)}/${action}`,
        { method: 'PATCH', ...(needsSchoolReview ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmed_school_id: true }) } : {}) }
      );

      showToast(
        decision === 'approve'
          ? `${user.name}'s account was approved.`
          : `${user.name}'s account was rejected.`
      );

      if (selected?.id === user.id) {
        setSelected(null);
      }

      setRefreshKey((value) => value + 1);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'The action failed.';

      setError(message);
      showToast(message);
    } finally {
      setActionId(null);
    }
  }

  // One contextual control; the request names the explicit operation (never a blind toggle).
  async function handleArchiveChange() {
    if (!archiveTarget || actionId !== null) return;
    const operation = archiveTarget.archivedAt ? 'restore' : 'archive';
    if (archiveReason.trim().length < 5) { setArchiveError('Enter a reason with at least five characters.'); return; }
    setActionId(archiveTarget.id);
    setArchiveError('');
    try {
      const result = await apiRequest<{ message?: string }>(
        `/api/admin/record-archives/users/${encodeURIComponent(archiveTarget.id)}/${operation}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: archiveReason.trim() }) }
      );
      showToast(result.message || (operation === 'archive' ? 'Account archived.' : 'Account restored.'));
      setDetailsKey((value) => value + 1);
      setArchiveTarget(null);
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : 'The action failed.');
    } finally {
      setActionId(null);
      // Refresh after success and after conflicts (e.g. archived in another tab) so the label matches the server.
      setRefreshKey((value) => value + 1);
    }
  }

  return (
    <div className="animate-fadein">
      {tab === 'All Users' && applicationsWaiting && <RegistrationWorkspace/>}
      {toast && (
        <Toast
          message={toast}
          type="success"
          onClose={() => setToast('')}
        />
      )}

      <PageHeader
        title={tab === 'All Users' ? 'User Management' : tab}
      />



      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setRefreshKey((value) => value + 1)}
            >
              <RefreshCw size={14} />
              Retry
            </Button>
          </div>
        </div>
      )}

      {tab === 'All Users' && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
            <div>
              <h2 className="font-semibold text-slate-800">Users</h2>
              {category && <p className="mt-1 text-sm text-slate-500">{CATEGORY_LABELS[category]} · <button type="button" className="underline" onClick={() => { const next = new URLSearchParams(params); next.delete('category'); setParams(next, { replace: true }); }}>Show all categories</button></p>}
            </div>
            <Button onClick={() => setShowAdd(true)}>
              <UserPlus size={16} />
              Invite Admin / Staff
            </Button>
          </div>
          <div className="p-5 border-b border-slate-50">
            <SearchBar
              value={search}
              onChange={setSearch}
              placeholder="Search by name, email, or ID..."
            >
              <Select
                value={filterRole}
                onChange={(event) => setFilterRole(event.target.value)}
              >
                <option value="">All Roles</option>
                {[
                  ['admin', 'Administrator'],
                  ['parking_staff', 'Parking Staff'],
                  ['student', 'Student'],
                  ['faculty', 'Faculty'],
                  ['employee', 'Employee'],
                ].map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>

              <Select
                aria-label="Status"
                value={view}
                onChange={(event) => setView(event.target.value as StatusView)}
              >
                {STATUS_VIEWS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </SearchBar>
          </div>

          <div className="p-5">
            {loading ? (
              <p className="py-8 text-center text-sm text-slate-500">
                Loading users from the database...
              </p>
            ) : error ? null : (
              <Table
                columns={[
                  {
                    key: 'name',
                    label: 'Name',
                    render: (user: UserRow) => (
                      <div>
                        <button type="button" className="text-left font-medium text-[#080677] hover:underline" onClick={() => setSelected(user)}>
                          {user.name}
                        </button>
                        <p className="text-xs text-slate-400">
                          {user.idNum}
                        </p>
                      </div>
                    ),
                  },
                  { key: 'email', label: 'Email' },
                  {
                    key: 'role',
                    label: 'Role',
                    render: (user: UserRow) => (
                      <span className="capitalize">
                        {user.role === 'parking_staff'
                          ? 'Parking Staff'
                          : user.role === 'admin'
                            ? 'Administrator'
                            : user.role}
                      </span>
                    ),
                  },
                  { key: 'dept', label: 'Department' },
                  {
                    key: 'status',
                    label: 'Status',
                    render: (user: UserRow) => (
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={statusBadge(user.status)}>
                          {user.status}
                        </Badge>
                        {user.archivedAt && <Badge variant="default">archived</Badge>}
                      </div>
                    ),
                  },
                  {
                    key: 'actions',
                    label: 'Actions',
                    render: (user: UserRow) => (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelected(user)}
                        >
                          Details
                        </Button>
                        <Button
                          size="sm"
                          variant={user.archivedAt ? 'outline' : 'danger'}
                          disabled={actionId !== null}
                          onClick={() => { setArchiveTarget(user); setArchiveReason(''); setArchiveError(''); }}
                        >
                          {actionId === user.id ? 'Processing...' : user.archivedAt ? 'Restore' : 'Archive'}
                        </Button>
                      </div>
                    ),
                  },
                ]}
                data={filtered}
              />
            )}
            <ListPager meta={loading && !users.length ? null : { current_page: page, last_page: lastPage, total, per_page: perPage }} busy={loading} onChange={setPage} label="users" perPage={perPage} onPerPage={setPerPage} />
          </div>
        </Card>
      )}

      {tab === 'Roles & Permissions' && (
        <Card className="p-6">
          <p className="text-sm text-slate-500 mb-6">
            Role access reference. PASS enforces these permissions on the server.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100">
                  <th className="text-left py-3 px-4 text-xs font-semibold text-slate-400 uppercase">
                    Permission
                  </th>
                  {[
                    'Admin',
                    'Parking Staff',
                    'Employee',
                    'Faculty',
                    'Student',
                  ].map((role) => (
                    <th
                      key={role}
                      className="text-center py-3 px-3 text-xs font-semibold text-slate-400 uppercase whitespace-nowrap"
                    >
                      {role}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {[
                  { perm: 'Manage Users', vals: [true, false, false, false, false] },
                  { perm: 'Manage Own Vehicles', vals: [false, false, true, true, true] },
                  { perm: 'Review Vehicle Authorizations / Licenses', vals: [true, true, false, false, false] },
                  { perm: 'Record Gate Entry / Exit', vals: [false, true, false, false, false] },
                  { perm: 'Manage RFID Assignments', vals: [true, false, false, false, false] },
                  { perm: 'View Visitor Requests / Passes', vals: [true, true, false, false, false] },
                  { perm: 'Approve / Reject Visitor Requests', vals: [true, false, false, false, false] },
                  { perm: 'View Administrative Reports', vals: [true, false, false, false, false] },
                  { perm: 'System Settings', vals: [true, false, false, false, false] },
                  { perm: 'View Parking Info', vals: [true, true, true, true, true] },
                ].map((row) => (
                  <tr
                    key={row.perm}
                    className="border-b border-slate-50 hover:bg-blue-50/30"
                  >
                    <td className="py-3 px-4 font-medium text-slate-600">
                      {row.perm}
                    </td>
                    {row.vals.map((allowed, index) => (
                      <td key={index} className="py-3 px-3 text-center">
                        {allowed ? (
                          <Check
                            size={16}
                            className="text-green-500 mx-auto"
                          />
                        ) : (
                          <span className="text-slate-300">
                            Not allowed
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title="User Details"
        size="lg"
      >
        {selected && (
          <UserAccountDetails
            userId={selected.id}
            refreshKey={detailsKey}
            onChanged={(message) => { showToast(message); setRefreshKey((value) => value + 1); }}
            footer={<>
              {['admin', 'parking_staff'].includes(selected.role) && <PrivilegedInvitationStatus userId={selected.id} />}
              {selected.schoolIdCheck && <section className="rounded-xl border border-blue-100 bg-blue-50 p-3 space-y-2 text-sm">
                <h3 className="font-semibold text-[#080677]">ID document check · {ID_CHECK_LABELS[selected.schoolIdCheck.status] || selected.schoolIdCheck.status}</h3>
                {Object.entries(selected.schoolIdCheck.checks ?? {}).map(([key, result]) => <p key={key}><strong className="capitalize">{result.result}:</strong> {result.detail}</p>)}
                {selected.schoolIdCheck.reasons?.map(reason => <p key={reason} className="text-amber-800">{reason}</p>)}
              </section>}
              {selected.schoolIdSubmitted && <Button variant="outline" disabled={idLoading} onClick={viewSchoolId}>{idLoading ? 'Loading ID…' : 'View institutional ID'}</Button>}
              {idError && <p role="alert" className="text-sm text-red-700">{idError}</p>}
              {idPreview && (idPreview.pdf ? <iframe src={idPreview.url} title="Institutional ID" className="w-full h-96 rounded-xl" /> : <img src={idPreview.url} alt="Uploaded institutional ID" className="max-h-[32rem] max-w-full mx-auto rounded-xl" />)}
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
                {selected.status === 'pending' && !selected.archivedAt && <>
                  <Button variant="danger" disabled={actionId !== null} onClick={() => void handleDecision(selected, 'reject')}><X size={14} />Reject</Button>
                  <Button variant="success" disabled={actionId !== null || (selected.schoolIdCheck?.status === 'pending_review' && !idPreview)} onClick={() => void handleDecision(selected, 'approve')}><Check size={14} />{actionId === selected.id ? 'Processing...' : selected.schoolIdCheck?.status === 'pending_review' ? 'Confirm ID and approve' : 'Approve account'}</Button>
                </>}
                <Button variant="outline" onClick={() => setSelected(null)}>Close</Button>
              </div>
            </>}
          />
        )}
      </Modal>

      <Modal
        open={!!archiveTarget}
        onClose={() => { if (actionId === null) setArchiveTarget(null); }}
        title={`${archiveTarget?.archivedAt ? 'Restore' : 'Archive'} ${archiveTarget?.name || 'account'}`}
        size="sm"
      >
        {archiveTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {archiveTarget.archivedAt
                ? 'Restore this same account record. A suspended, rejected or pending account keeps that status; a previously active campus account returns as pending and needs approval. Revoked RFID and QR credentials stay revoked.'
                : 'Archive this account. The user can no longer sign in, active RFID and QR credentials are revoked, and pending visitor requests are cancelled. Vehicles, documents and parking history are kept.'}
            </p>
            <label className="block text-sm font-medium text-slate-700" htmlFor="archive-reason">Reason<span className="ml-1 text-red-600" aria-hidden="true">*</span></label>
            <textarea
              id="archive-reason"
              className="w-full rounded-xl border border-slate-200 p-3 text-sm"
              rows={3}
              maxLength={500}
              value={archiveReason}
              disabled={actionId !== null}
              onChange={(event) => setArchiveReason(event.target.value)}
            />
            {archiveError && <p role="alert" className="text-sm text-red-700">{archiveError}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={actionId !== null} onClick={() => setArchiveTarget(null)}>Cancel</Button>
              <Button
                variant={archiveTarget.archivedAt ? 'primary' : 'danger'}
                disabled={actionId !== null || archiveReason.trim().length < 5}
                onClick={() => void handleArchiveChange()}
              >
                {actionId !== null ? 'Processing...' : archiveTarget.archivedAt ? 'Restore account' : 'Archive account'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <PrivilegedAccountInviteModal open={showAdd} onClose={() => setShowAdd(false)} onCreated={message => { showToast(message); setRefreshKey(value => value + 1); }} />
    </div>
  );
}
