import React, { useState, useEffect } from 'react';
import {
  Camera,
  FileText,
  TrendingUp,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Award,
  ChevronRight,
  Users,
  Bell,
  ShieldCheck
} from 'lucide-react';
import { Profile } from '../types/index.js';
import { Language, translations } from '../i18n/translations.js';
import { api } from '../services/api.js';
import { useRealtimeRefresh } from '../services/realtime.js';

interface DashboardHomeProps {
  user: Profile | null;
  dashboardData: any;
  onOpenReport: () => void;
  onNavigateTab: (tab: string) => void;
  lang: Language;
}

export  const DashboardHome: React.FC<DashboardHomeProps> = ({
  user,
  dashboardData,
  onOpenReport,
  onNavigateTab,
  lang
}) => {
  const t = translations[lang];
  const stats = dashboardData?.stats || { total_submitted: 0, pending: 0, in_progress: 0, resolved: 0 };
  const [recentNotifications, setRecentNotifications] = useState<any[]>(
    Array.isArray(dashboardData?.notifications) ? dashboardData.notifications : []
  );

  const loadRecentNotifications = async () => {
    try {
      const res = await api.getNotifications();
      if (Array.isArray(res?.data)) {
        setRecentNotifications(res.data.slice(0, 5));
      }
    } catch {
      // Keep existing notifications fallback
    }
  };

  useEffect(() => {
    if (Array.isArray(dashboardData?.notifications) && dashboardData.notifications.length > 0) {
      setRecentNotifications(dashboardData.notifications.slice(0, 5));
    }
    loadRecentNotifications();
  }, [dashboardData?.notifications]);

  useRealtimeRefresh(['notifications', 'complaints', 'assignments', 'drives'], () => {
    loadRecentNotifications();
  });

  const currentDateFormatted = new Date().toLocaleDateString(
    lang === 'gu' ? 'gu-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN',
    { weekday: 'short', day: 'numeric', month: 'short' }
  );

  // Time-of-day greeting (multilingual)
  const currentHour = new Date().getHours();
  const greeting = currentHour < 12 
    ? t.greeting_morning 
    : currentHour < 17 
    ? t.greeting_afternoon 
    : t.greeting_evening;

  return (
    <div className="space-y-4 sm:space-y-6 animate-fadeIn">
      {/* ======================================================== */}
      {/* 1. CIVIC HERO & WELCOME BANNER                           */}
      {/* ======================================================== */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#095c54] via-[#0d6e65] to-[#10b981] p-5 sm:p-7 text-white shadow-lg shadow-[#095c54]/15">
        {/* Decorative background glow circles */}
        <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-white/10 blur-2xl pointer-events-none" />
        <div className="absolute -bottom-12 -left-12 w-48 h-48 rounded-full bg-[#10b981]/20 blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-white/20 backdrop-blur-md text-white border border-white/25 flex items-center gap-1.5 shadow-xs">
                <span className="w-2 h-2 rounded-full bg-[#10b981] ring-2 ring-white animate-pulse" />
                {t.ward_badge}
              </span>
              <span className="text-white/80 text-[11px] font-semibold">
                {t.civic_monitoring} · {currentDateFormatted}
              </span>
            </div>

            <h1 className="text-xl sm:text-3xl font-black text-white tracking-tight leading-tight">
              {greeting}, {user?.full_name ? user.full_name.split(' ')[0] : t.citizen}!
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0 pt-2 sm:pt-0">
            <button
              onClick={onOpenReport}
              className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-white text-[#095c54] hover:bg-[#e6f4f1] font-black text-xs sm:text-sm shadow-lg shadow-black/10 transition-all flex items-center justify-center gap-2 touch-press"
            >
              <Camera className="w-4 h-4 text-[#095c54]" />
              <span>{t.action_report}</span>
            </button>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 2. STATS OVERVIEW: CLEAN MINIMALIST CARDS                */}
      {/* ======================================================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {/* Total Submitted */}
        <div
          onClick={() => onNavigateTab('complaints')}
          className="p-3.5 sm:p-4 rounded-2xl sm:rounded-3xl bg-white border border-[#e2e8f0] shadow-xs hover:border-[#b8e0d7] hover:shadow-md transition cursor-pointer group touch-press"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-extrabold text-[#64748b] truncate">{t.stats_total}</span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-[#e6f4f1] text-[#095c54] group-hover:scale-110 transition-transform shrink-0">
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-3xl font-black text-[#0f2925] mt-1.5 sm:mt-2">
            {stats.total_submitted}
          </div>
          <span className="text-[10px] font-bold text-[#095c54] mt-0.5 block truncate">
            {t.stats_total_sub}
          </span>
        </div>

        {/* Pending Review */}
        <div
          onClick={() => onNavigateTab('complaints')}
          className="p-3.5 sm:p-4 rounded-2xl sm:rounded-3xl bg-white border border-[#e2e8f0] shadow-xs hover:border-[#fde68a] hover:shadow-md transition cursor-pointer group touch-press"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-extrabold text-[#64748b] truncate">{t.stats_pending}</span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-[#fef3c7] text-[#d97706] group-hover:scale-110 transition-transform shrink-0">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-3xl font-black text-[#d97706] mt-1.5 sm:mt-2">
            {stats.pending}
          </div>
          <span className="text-[10px] font-bold text-[#b45309] mt-0.5 block truncate">
            {t.stats_pending_sub}
          </span>
        </div>

        {/* In Progress */}
        <div
          onClick={() => onNavigateTab('complaints')}
          className="p-3.5 sm:p-4 rounded-2xl sm:rounded-3xl bg-white border border-[#e2e8f0] shadow-xs hover:border-[#bae6fd] hover:shadow-md transition cursor-pointer group touch-press"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-extrabold text-[#64748b] truncate">{t.stats_in_progress}</span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-[#f0f9ff] text-[#0284c7] group-hover:scale-110 transition-transform shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-3xl font-black text-[#0284c7] mt-1.5 sm:mt-2">
            {stats.in_progress}
          </div>
          <span className="text-[10px] font-bold text-[#0369a1] mt-0.5 block truncate">
            {t.stats_in_progress_sub}
          </span>
        </div>

        {/* Resolved */}
        <div
          onClick={() => onNavigateTab('complaints')}
          className="p-3.5 sm:p-4 rounded-2xl sm:rounded-3xl bg-white border border-[#e2e8f0] shadow-xs hover:border-[#a7f3d0] hover:shadow-md transition cursor-pointer group touch-press"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-extrabold text-[#64748b] truncate">{t.stats_resolved}</span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-[#ecfdf5] text-[#10b981] group-hover:scale-110 transition-transform shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-3xl font-black text-[#10b981] mt-1.5 sm:mt-2">
            {stats.resolved}
          </div>
          <span className="text-[10px] font-bold text-[#047857] mt-0.5 block truncate">
            {t.stats_resolved_sub}
          </span>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 3. QUICK CIVIC ACCESS CHIPS (RESPONSIVE 2-COLUMN)        */}
      {/* ======================================================== */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        {/* Cleanliness Drives */}
        <button
          onClick={() => onNavigateTab('drives')}
          className="p-3 sm:p-4 rounded-2xl sm:rounded-3xl bg-white border border-[#e2e8f0] shadow-xs hover:border-[#095c54] transition text-left flex flex-col sm:flex-row items-center sm:items-center justify-between gap-2 group touch-press"
        >
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3 text-center sm:text-left min-w-0">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-[#ecfdf5] text-[#10b981] flex items-center justify-center font-bold shrink-0">
              <Users className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] sm:text-xs font-black text-[#0f2925] truncate">{t.action_drives_title}</div>
              <div className="text-[9px] sm:text-[10px] text-[#64748b] truncate hidden sm:block">{t.action_drives_sub}</div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#94a3b8] group-hover:text-[#095c54] group-hover:translate-x-0.5 transition hidden sm:block shrink-0" />
        </button>

        {/* Rewards & Spotlights */}
        <button
          onClick={() => onNavigateTab('rewards')}
          className="p-3 sm:p-4 rounded-2xl sm:rounded-3xl bg-white border border-[#e2e8f0] shadow-xs hover:border-[#095c54] transition text-left flex flex-col sm:flex-row items-center sm:items-center justify-between gap-2 group touch-press"
        >
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3 text-center sm:text-left min-w-0">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-[#fef3c7] text-[#d97706] flex items-center justify-center font-bold shrink-0">
              <Award className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] sm:text-xs font-black text-[#0f2925] truncate">{t.nav_rewards}</div>
              <div className="text-[9px] sm:text-[10px] text-[#64748b] truncate hidden sm:block">{t.action_challenges_sub}</div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#94a3b8] group-hover:text-[#095c54] group-hover:translate-x-0.5 transition hidden sm:block shrink-0" />
        </button>
      </div>

      {/* ======================================================== */}
      {/* 4. RECENT NOTIFICATIONS                                  */}
      {/* ======================================================== */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-[#e2e8f0] shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-[#e6f4f1] text-[#095c54] flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm text-[#095c54] truncate">
                {lang === 'gu'
                  ? 'તાજેતરની સૂચનાઓ'
                  : lang === 'hi'
                  ? 'हाल की सूचनाएं'
                  : 'Recent Notifications'}
              </h3>
              <p className="text-[11px] text-[#64748b] truncate">
                {lang === 'gu'
                  ? 'તમારી ફરિયાદો અને નગરપાલિકા અપડેટ્સ'
                  : lang === 'hi'
                  ? 'आपकी शिकायतों और नगर निगम के लाइव अपडेट'
                  : 'Live updates on your complaints & NMC civic alerts'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('notifications')}
            className="text-xs font-extrabold text-[#095c54] hover:underline shrink-0"
          >
            {t.nav_notifications} →
          </button>
        </div>

        {recentNotifications.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#f8faf9] border border-[#e2e8f0] text-center space-y-1.5">
            <Bell className="w-6 h-6 text-slate-300 mx-auto" />
            <p className="text-xs font-bold text-slate-500">
              {lang === 'gu'
                ? 'હાલમાં કોઈ નવી સૂચના નથી.'
                : lang === 'hi'
                ? 'अभी कोई नई सूचना नहीं है।'
                : 'No recent notifications yet.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {recentNotifications.slice(0, 5).map((notif: any) => {
              const type = String(notif.notification_type || '').toLowerCase();
              const Icon =
                type === 'civic_alert'
                  ? AlertTriangle
                  : type === 'reward_earned'
                  ? Award
                  : type === 'complaint_status'
                  ? ShieldCheck
                  : Bell;
              const iconTone =
                type === 'civic_alert'
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : type === 'reward_earned'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-[#e6f4f1] text-[#095c54] border-[#b8e0d7]';

              return (
                <button
                  key={notif.id}
                  type="button"
                  onClick={() => onNavigateTab('notifications')}
                  className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start justify-between gap-3 ${
                    notif.is_read
                      ? 'bg-[#f8faf9] border-[#e2e8f0] hover:border-[#b8e0d7]'
                      : 'bg-emerald-50/40 border-emerald-200 hover:border-[#095c54]'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${iconTone}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        {!notif.is_read && <span className="w-2 h-2 rounded-full bg-[#095c54] shrink-0" />}
                        <span className="text-xs font-extrabold text-[#0f2925] truncate">
                          {notif.title}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748b] line-clamp-2 leading-snug">
                        {notif.message}
                      </p>
                    </div>
                  </div>

                  <span className="text-[10px] font-mono text-slate-400 shrink-0 mt-0.5">
                    {notif.created_at
                      ? new Date(notif.created_at).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short'
                        })
                      : ''}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
