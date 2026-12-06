import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Card, Button } from '../../components/ui';
import { apiRequest } from '../../lib/apiClient';
import { useLiveSync, useTopicVersion } from '../../lib/liveSync';
import { useAuth } from '../../context/AuthContext';
import { notificationDestination } from '../../lib/notificationDestination';
import { CheckCircle, AlertTriangle, Info, XCircle, MailCheck, Bell, ArrowRight, RefreshCw } from 'lucide-react';
import { formatCampusDateTime, parseApiDateTime } from '../../lib/datetime';

interface NotificationRow {
  notification_id: number; notification_type: string; related_type?: string | null; related_id?: number | null;
  payload?: { vehicle_id?: number | null; resolved?: boolean } | null;
  title: string; body: string; is_read: boolean; created_at: string | null;
}
const TYPE_CFG = {
  success: { icon: <CheckCircle size={19}/>, cls: 'bg-green-100 text-green-700' },
  info: { icon: <Info size={19}/>, cls: 'bg-blue-100 text-blue-700' },
  warning: { icon: <AlertTriangle size={19}/>, cls: 'bg-amber-100 text-amber-700' },
  danger: { icon: <XCircle size={19}/>, cls: 'bg-red-100 text-red-700' },
};
function toneOf(type: string): keyof typeof TYPE_CFG {
  if (/denied|reject|needs_correction|wrong_area/.test(type)) return 'danger';
  if (/wrong_slot|nearly_full|area_full/.test(type)) return 'warning';
  if (/verified|approved|issued|completed/.test(type)) return 'success';
  return 'info';
}
function timeAgo(iso: string | null) {
  const date = parseApiDateTime(iso); if (!date) return 'Date unavailable';
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' min ago';
  if (seconds < 86400) return Math.floor(seconds / 3600) + ' hr ago';
  return formatCampusDateTime(iso);
}
export default function Notifications() {
  const { user } = useAuth();
  const { refreshNow } = useLiveSync();
  const [notifs, setNotifs] = useState<NotificationRow[] | null>(null), [unread, setUnread] = useState(0);
  const [error, setError] = useState(''), [loading, setLoading] = useState(true), [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [updating, setUpdating] = useState(false);
  const mutating = useRef(false), request = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    setLoading(true);
    try {
      const result = await apiRequest<{data: NotificationRow[]; unread_count: number}>('/api/notifications', {signal:controller.signal});
      if (!controller.signal.aborted) { setNotifs(result.data); setUnread(result.unread_count); setError(''); }
    } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Unable to load notifications.'); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }, []);
  const version = useTopicVersion(['notifications']);
  useEffect(() => { void load(); return () => request.current?.abort(); }, [load, version]);
  const markRead = async (note: NotificationRow) => {
    if (note.is_read || mutating.current) return;
    mutating.current=true; setUpdating(true);
    try {
      await apiRequest('/api/notifications/' + note.notification_id + '/read', {method:'PATCH'});
      setNotifs(rows => rows?.map(row => row.notification_id === note.notification_id ? {...row,is_read:true} : row) ?? null);
      setUnread(value => Math.max(0,value-1)); setError(''); refreshNow();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to mark this notification as read.'); }
    finally { mutating.current=false; setUpdating(false); }
  };
  const markAllRead = async () => {
    if (mutating.current) return;
    mutating.current=true; setUpdating(true);
    try { await apiRequest('/api/notifications/read-all', {method:'POST'}); await load(); refreshNow(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to update notifications.'); }
    finally { mutating.current=false; setUpdating(false); }
  };
  const rows = (notifs ?? []).filter(note => filter === 'all' || (filter === 'read' ? note.is_read : !note.is_read));
  return <div className="pass-notifications animate-fadein">
    <PageHeader title="Notifications" subtitle={notifs === null ? loading ? 'Loading your updates…' : 'Updates unavailable' : unread + ' unread · Account and parking updates'}
      action={<Button variant="outline" onClick={() => void markAllRead()} disabled={!unread || updating || loading}><MailCheck size={16}/>{updating ? 'Updating…' : 'Mark all as read'}</Button>}/>
    {error && <div role="alert" className="pass-inline-error"><p>{error}</p><Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw size={14}/>Retry</Button></div>}
    <Card className="overflow-hidden">
      <div className="pass-notification-toolbar"><div role="group" aria-label="Filter notifications">{(['all','unread','read'] as const).map(value => <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)} className={filter === value ? 'is-active' : ''}>{value === 'all' ? 'All updates' : value === 'unread' ? 'Unread' : 'Read'}</button>)}</div><span>{loading ? 'Refreshing…' : 'Latest notifications'}</span></div>
      {notifs === null ? <p role="status" className="p-10 text-center text-sm text-slate-500">{loading ? 'Loading notifications…' : 'Use Retry to load your updates.'}</p> : !rows.length ? <div className="pass-notification-empty"><Bell size={30}/><h2>{filter === 'unread' ? 'You’re all caught up' : 'No updates here yet'}</h2><p>{filter === 'unread' ? 'No unread notifications in the loaded updates.' : 'Account and parking updates will appear here.'}</p></div> : <div className="divide-y divide-slate-100">{rows.map(note => {
        const cfg=TYPE_CFG[toneOf(note.notification_type)], destination=notificationDestination(note,user?.role);
        return <article key={note.notification_id} className={'pass-notification-row ' + (!note.is_read ? 'is-unread' : '')}>
          <span className={'pass-notification-icon ' + cfg.cls}>{cfg.icon}</span>
          <div className="min-w-0 flex-1"><div className="pass-notification-title"><h2>{note.title}</h2>{!note.is_read && <span className="pass-unread-label">Unread</span>}{note.payload?.resolved && <span className="pass-unread-label">Resolved</span>}</div><p className="pass-notification-body">{note.body}</p><time dateTime={note.created_at ?? undefined} title={formatCampusDateTime(note.created_at)}>{timeAgo(note.created_at)}</time>
            <div className="pass-notification-actions">{destination && <Link to={destination.to} onClick={() => {void markRead(note);}}>{destination.label}<ArrowRight size={14}/></Link>}{!note.is_read && <button type="button" disabled={updating} onClick={() => void markRead(note)}><MailCheck size={14}/>Mark as read</button>}</div>
          </div>
        </article>;
      })}</div>}
    </Card>
  </div>;
}
