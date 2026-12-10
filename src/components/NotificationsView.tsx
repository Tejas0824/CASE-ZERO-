import { Bell, Check } from 'lucide-react';
import { markNotificationAsRead } from '../lib/api.ts';
import type { NotificationDTO } from '../types/caseZero.ts';

interface NotificationsViewProps {
  notifications: NotificationDTO[];
  isAuthenticated: boolean;
  onSignIn: () => void;
  onSelectCaseCode: (code: string) => void;
  onRefresh: () => void;
}

export function NotificationsView({
  notifications,
  isAuthenticated,
  onSignIn,
  onSelectCaseCode,
  onRefresh,
}: NotificationsViewProps) {
  const handleMarkRead = async (id: number) => {
    try {
      await markNotificationAsRead(id);
      onRefresh();
    } catch {
      // ignore transient error
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="pb-5 border-b border-white/8">
        <p className="text-xs font-mono text-[#35D6F2] tracking-wider">DIVISION 04 · PULSE DISPATCH</p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
          Investigation Notifications
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Real-time match alerts, verification escalations, achievement unlocks, and recovery confirmations.
        </p>
      </div>

      {!isAuthenticated ? (
        <div className="cz-surface p-8 rounded-md space-y-4">
          <p className="text-sm text-slate-300">
            Sign in with Google to receive private PULSE match alerts and verification updates for your cases.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-4 py-2 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      ) : notifications.length === 0 ? (
        <div className="cz-surface p-10 rounded-md text-center space-y-2.5">
          <Bell className="w-7 h-7 text-slate-500 mx-auto" />
          <p className="font-display text-base font-semibold text-[#F4F5F7]">
            No dispatch alerts yet
          </p>
          <p className="text-xs text-slate-400">
            When NEXUS discovers a match or PULSE confirms a recovery on your dossiers, notifications will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`cz-surface p-4 rounded-md flex items-start justify-between gap-4 ${
                n.isRead ? 'opacity-70' : 'border-[#35D6F2]/40'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
                  <span className="text-[#35D6F2]">{n.type}</span>
                  <span aria-hidden="true">·</span>
                  <span>{n.createdAt.slice(0, 16).replace('T', ' ')}</span>
                </div>
                <p className="text-sm font-semibold text-[#F4F5F7]">{n.title}</p>
                <p className="text-xs text-slate-300 leading-relaxed">{n.message}</p>
                {n.relatedCaseCode && (
                  <button
                    type="button"
                    onClick={() => onSelectCaseCode(n.relatedCaseCode!)}
                    className="text-xs text-[#35D6F2] hover:underline font-mono pt-1 cursor-pointer"
                  >
                    Open {n.relatedCaseCode}
                  </button>
                )}
              </div>

              {!n.isRead && (
                <button
                  type="button"
                  onClick={() => void handleMarkRead(n.id)}
                  aria-label={`Mark notification ${n.title} as read`}
                  className="p-2 border border-white/12 rounded text-slate-300 hover:text-[#35D6F2] hover:border-[#35D6F2]/40 shrink-0 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
