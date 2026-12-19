import React, { useSyncExternalStore } from 'react';
import { Cloud, CloudOff, RefreshCw } from 'lucide-react';
import { flush, getSyncInfo, signInWithGoogle, subscribeSync, syncNow } from '../../services/cloudSync';

const ago = (t: number) => {
  if (!t) return 'not yet';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 10) return 'just now';
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
};

/** Menu card: shows when everything was last saved to the database. No keys are entered here. */
export const CloudSyncCard: React.FC = () => {
  const info = useSyncExternalStore(subscribeSync, getSyncInfo);
  const off = info.state === 'off';
  const color = info.state === 'error' ? '#F23645' : info.state === 'signin' ? '#F5A524' : off ? undefined : '#089981';
  const title =
    off ? 'Database not connected'
    : info.state === 'syncing' ? 'Saving…'
    : info.state === 'signin' ? 'Sign in to save'
    : info.state === 'error' ? 'Could not save'
    : info.state === 'connecting' ? 'Connecting…'
    : 'Saved to database';
  return (
    <section>
      <h2 className="ui-section">Database</h2>
      <div className="ui-card px-3.5 py-3">
        <div className="flex items-center gap-3">
          <span className="ui-tile" style={{ '--tile': color ?? '#8E8E93' } as React.CSSProperties}>
            {off ? <CloudOff className="h-[17px] w-[17px]" /> : <Cloud className="h-[17px] w-[17px]" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-ink">{title}</div>
            <div className="text-[12px] text-ink-3">
              {off ? (info.message || 'Everything is kept on this device only.') : <>Last saved to database: {ago(info.lastSaved)}{info.pending ? ` · ${info.pending} waiting` : ''}</>}
            </div>
          </div>
          {!off && info.state !== 'signin' && (
            <button type="button" aria-label="Save now" onClick={() => void (info.pending ? flush() : syncNow())} className="rounded-full p-2 text-accent active:bg-fill">
              <RefreshCw className={`h-4 w-4 ${info.state === 'syncing' ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
        {info.message && !off && <p className="mt-2 text-[12px] leading-4 text-ink-2">{info.message}</p>}
        {info.state === 'signin' && info.canSignIn && (
          <button type="button" onClick={() => void signInWithGoogle()} className="mt-2.5 w-full rounded-xl bg-accent py-2.5 text-[14px] font-semibold text-white active:opacity-80">Sign in with Google</button>
        )}
        {info.open && !off && (
          <p className="mt-2 text-[11.5px] leading-4 text-[#F5A524]">Not locked yet: anyone with this app's address could read the saved data. Add OWNER_EMAIL in AI Studio Secrets to lock it to your Google account.</p>
        )}
      </div>
    </section>
  );
};
