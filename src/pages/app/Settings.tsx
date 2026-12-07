import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader, navigateTabs } from '../../components/ui';
import BackupRecovery from '../../components/BackupRecovery';
import Profile from './Profile';
import SystemSettings from './SystemSettings';

/** Admin Settings (Phase 2): one entry for Profile, Account Security, System Settings and Data Backup and Recovery. */
export const SETTINGS_SECTIONS = [
  ['profile', 'Profile'], ['security', 'Account Security'], ['system', 'System Settings'], ['backup', 'Data Backup and Recovery'],
] as const;
type Section = typeof SETTINGS_SECTIONS[number][0];

export default function Settings() {
  const [params, setParams] = useSearchParams();
  const id = React.useId();
  const section: Section = SETTINGS_SECTIONS.some(([key]) => key === params.get('section')) ? params.get('section') as Section : 'profile';
  return <div className="space-y-5 animate-fadein">
    <PageHeader title="Settings" subtitle="Your profile, account security, system information and database backups" />
    <div role="tablist" aria-label="Settings sections" onKeyDown={navigateTabs} className="pass-tabs flex flex-wrap gap-1 border-b border-slate-200">
      {SETTINGS_SECTIONS.map(([key, label]) => <button key={key} id={`${id}-${key}`} aria-controls={`${id}-panel`} tabIndex={section === key ? 0 : -1} type="button" role="tab" aria-selected={section === key} onClick={() => setParams({ section: key })}
        className={'-mb-px min-h-11 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap ' + (section === key ? 'border-[#132A4A] text-[#132A4A]' : 'border-transparent text-slate-500 hover:text-slate-700')}>{label}</button>)}
    </div>
    <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${section}`} aria-label={SETTINGS_SECTIONS.find(([key]) => key === section)![1]}>
      {section === 'profile' && <Profile part="profile" embedded />}
      {section === 'security' && <Profile part="security" embedded />}
      {section === 'system' && <SystemSettings embedded />}
      {section === 'backup' && <BackupRecovery />}
    </div>
  </div>;
}
