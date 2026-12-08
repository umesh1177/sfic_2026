import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Users,
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Clock,
  RotateCcw,
  Calendar,
  MapPin,
  Crown,
  RefreshCw,
  BarChart3,
  UserCheck,
  Search
} from 'lucide-react';
import { api } from '../../services/api.js';
import { useRealtimeRefresh } from '../../services/realtime.js';

interface TeamPerformancePageProps {
  teamId: string;
  wardNumber?: number;
  initialTeam?: any;
  onBack: () => void;
}

function formatDateTimeShort(val?: string | null): string {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function getDutyBadgeClasses(dutyStatus?: string): string {
  switch (dutyStatus) {
    case 'currently_working':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'off_duty_checked_out':
      return 'bg-orange-50 text-orange-800 border-orange-200';
    case 'assigned_pending':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function getMemberAttendanceBadge(status?: string): string {
  switch (status) {
    case 'Working (Checked In)':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'Checked Out':
      return 'bg-orange-50 text-orange-800 border-orange-200';
    case 'Not Checked In':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export const TeamPerformancePage: React.FC<TeamPerformancePageProps> = ({
  teamId,
  wardNumber,
  initialTeam,
  onBack
}) => {
  const [teamData, setTeamData] = useState<any>(initialTeam || null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'overview' | 'attendance'>('overview');

  // Work history filters
  const [workFilter, setWorkFilter] = useState<'all' | 'resolved' | 'active' | 'breached' | 'reopened'>('all');
  const [workSearch, setWorkSearch] = useState<string>('');

  // Person-wise attendance filter
  const [selectedPersonId, setSelectedPersonId] = useState<string>('all');

  const fetchPerformance = async () => {
    setLoading(true);
    try {
      const res = await api.getWardTeamPerformance(teamId, wardNumber);
      if (res.data) {
        setTeamData(res.data);
      }
    } catch (err) {
      console.error('Failed to load team performance detail:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPerformance();
  }, [teamId, wardNumber]);

  useRealtimeRefresh(['teams', 'assignments', 'complaints', 'workers', 'attendance', 'evidence', 'feedback'], () => {
    fetchPerformance();
  });

  const kpis = teamData?.kpis || {
    total_members: teamData?.members?.length || 0,
    sla_breach_count: teamData?.sla_breach_count || 0,
    works_assigned: teamData?.works_assigned_count || 0,
    works_resolved: teamData?.works_resolved_count || 0,
    active_works: teamData?.active_tasks_count || 0,
    mtpi_score: teamData?.performance?.mtpi_score || 0,
    grade: teamData?.performance?.grade || 'No Data Yet'
  };

  const params = teamData?.parameters || {
    attendance_rate_pct: 0,
    attendance_raw: '0 / 0 verified logs',
    avg_completion_hours: 0,
    completion_raw: '0 completed works',
    sla_breach_rate_pct: 0,
    sla_raw: '0 / 0 SLA breaches',
    reopen_rate_pct: 0,
    reopen_raw: '0 / 0 reopened'
  };

  const workHistory: any[] = teamData?.work_history || [];
  const filteredWorkHistory = useMemo(() => {
    const q = workSearch.trim().toLowerCase();
    return workHistory.filter(w => {
      if (workFilter === 'resolved' && !w.is_resolved) return false;
      if (workFilter === 'active' && !w.is_active) return false;
      if (workFilter === 'breached' && !w.is_sla_breached) return false;
      if (workFilter === 'reopened' && !(Number(w.reopen_count || 0) > 0 || w.status === 'reopened')) return false;
      if (q) {
        const hay = `${w.task_code} ${w.title} ${w.category} ${w.location_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [workHistory, workFilter, workSearch]);

  const outcomeBreakdown: Array<{ label: string; value: number; color: string }> =
    teamData?.charts?.outcome_breakdown || [];
  const totalOutcomeCount = Math.max(
    1,
    outcomeBreakdown.reduce((s, o) => s + Number(o.value || 0), 0)
  );
  const hasAnyOutcomes = outcomeBreakdown.some(o => Number(o.value || 0) > 0);

  const workloadTimeline: Array<{ period: string; assigned: number; resolved: number; breached: number }> =
    teamData?.charts?.workload_timeline || [];
  const maxTimelineVal = Math.max(
    1,
    ...workloadTimeline.map(d => Math.max(d.assigned, d.resolved, d.breached))
  );

  const attendanceByPerson: any[] = teamData?.attendance_history_by_person || [];
  const visiblePersons =
    selectedPersonId === 'all'
      ? attendanceByPerson
      : attendanceByPerson.filter(p => String(p.worker_id) === String(selectedPersonId));

  const todayLogs: any[] = teamData?.attendance?.logs || [];
  const currentAssignedWorks: any[] = teamData?.current_assigned_works || [];

  if (!teamData && loading) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center">
        <RefreshCw className="w-7 h-7 text-[#095c54] animate-spin mx-auto mb-3" />
        <p className="text-sm font-bold text-slate-600">Loading real-time team performance &amp; history...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Page Header with Back Navigation */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/90 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black flex items-center gap-1.5 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Teams</span>
            </button>

            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-black border ${getDutyBadgeClasses(teamData?.duty_status)}`}
            >
              {teamData?.duty_label || 'Off Duty'}
            </span>

            <span className="px-2.5 py-1 rounded-full bg-teal-50 text-[#095c54] border border-teal-200 text-[11px] font-black">
              Ward {teamData?.ward_number}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span
              className="w-4 h-4 rounded-full shrink-0 border-2 border-white shadow-sm"
              style={{ backgroundColor: teamData?.pin_color || '#095c54' }}
            />
            <h2 className="text-xl sm:text-2xl font-black text-[#0f2925] tracking-tight">
              {teamData?.team_name || 'Squad Performance'}
            </h2>
          </div>

          <p className="text-xs text-slate-500 font-medium">
            {teamData?.work_type || 'General Sanitation'} · Temp Leader:{' '}
            <strong className="text-slate-800">{teamData?.temporary_leader_name || 'Unassigned'}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start lg:self-auto">
          <div className="px-4 py-2 rounded-2xl bg-emerald-50 border border-emerald-200 text-right">
            <span className="text-[10px] font-black uppercase text-emerald-700 block">
              Efficiency Score
            </span>
            <span className="text-xl font-black text-[#095c54]">
              {kpis.mtpi_score}/100
            </span>
            <span className="text-[10px] font-bold text-slate-600 ml-1.5">
              ({kpis.grade})
            </span>
          </div>

          <button
            type="button"
            onClick={fetchPerformance}
            className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
            title="Refresh live team performance"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#095c54]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Sub-Navigation Tabs Inside Team Performance Page */}
      <div className="flex flex-wrap gap-2 p-1.5 bg-slate-100 rounded-2xl border border-slate-200/80 w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition flex items-center gap-2 ${
            activeTab === 'overview'
              ? 'bg-[#095c54] text-white shadow-sm'
              : 'text-slate-600 hover:bg-white hover:text-slate-900'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>Performance, Work &amp; Today&apos;s Attendance</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('attendance')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition flex items-center gap-2 ${
            activeTab === 'attendance'
              ? 'bg-[#095c54] text-white shadow-sm'
              : 'text-slate-600 hover:bg-white hover:text-slate-900'
          }`}
        >
          <UserCheck className="w-4 h-4" />
          <span>Attendance History (Person-Wise)</span>
        </button>
      </div>

      {/* =====================================================================
          TAB 1: PERFORMANCE KPIs, CHARTS, PARAMETERS, TODAY ATTENDANCE & WORK HISTORY
         ===================================================================== */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* 1. 4 Key Performance Indicators (Total Members, SLA Breach Count, Works Assigned, Resolved) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-4 sm:p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                  Total Members
                </span>
                <div className="text-2xl sm:text-3xl font-black text-[#0f2925] mt-1">
                  {kpis.total_members}
                </div>
                <span className="text-[11px] font-semibold text-slate-400">
                  Assigned Ward Personnel
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 text-[#095c54]">
                <Users className="w-5 h-5" />
              </div>
            </div>

            <div className={`p-4 sm:p-5 rounded-3xl border shadow-xs flex items-center justify-between ${
              kpis.sla_breach_count > 0 ? 'bg-rose-50/60 border-rose-200' : 'bg-white border-slate-200/90'
            }`}>
              <div>
                <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider block">
                  SLA Breach Count
                </span>
                <div className="text-2xl sm:text-3xl font-black text-rose-900 mt-1">
                  {kpis.sla_breach_count}
                </div>
                <span className="text-[11px] font-semibold text-rose-600">
                  Past Target Deadline
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-rose-100/80 border border-rose-200 text-rose-700">
                <AlertTriangle className="w-5 h-5" />
              </div>
            </div>

            <div className="p-4 sm:p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                  Works Assigned
                </span>
                <div className="text-2xl sm:text-3xl font-black text-[#0f2925] mt-1">
                  {kpis.works_assigned}
                </div>
                <span className="text-[11px] font-semibold text-blue-600">
                  {kpis.active_works} currently active
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600">
                <Briefcase className="w-5 h-5" />
              </div>
            </div>

            <div className="p-4 sm:p-5 rounded-3xl bg-emerald-50/50 border border-emerald-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider block">
                  Works Resolved
                </span>
                <div className="text-2xl sm:text-3xl font-black text-emerald-950 mt-1">
                  {kpis.works_resolved}
                </div>
                <span className="text-[11px] font-semibold text-emerald-700">
                  Verified Completed
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-100 border border-emerald-200 text-emerald-700">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* 2. Key Operational Parameters (Attendance Rate, Avg Completion Time, SLA Breach Rate, Reopen Rate) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>Attendance Rate</span>
                <UserCheck className="w-4 h-4 text-[#095c54]" />
              </div>
              <div className="text-2xl font-black text-[#095c54]">{params.attendance_rate_pct}%</div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full bg-[#095c54] rounded-full" style={{ width: `${params.attendance_rate_pct}%` }} />
              </div>
              <span className="text-[11px] text-slate-500 font-medium block">{params.attendance_raw}</span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>Avg Completion Time</span>
                <Clock className="w-4 h-4 text-blue-600" />
              </div>
              <div className="text-2xl font-black text-slate-900">
                {params.avg_completion_hours > 0 ? `${params.avg_completion_hours} hrs` : 'N/A'}
              </div>
              <div className="text-[11px] text-slate-500 font-medium pt-2 block">{params.completion_raw}</div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>SLA Breach Rate</span>
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              <div className={`text-2xl font-black ${params.sla_breach_rate_pct > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                {params.sla_breach_rate_pct}%
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-rose-500 rounded-full"
                  style={{ width: `${Math.min(100, params.sla_breach_rate_pct)}%` }}
                />
              </div>
              <span className="text-[11px] text-slate-500 font-medium block">{params.sla_raw}</span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>Work Reopen Rate</span>
                <RotateCcw className="w-4 h-4 text-rose-600" />
              </div>
              <div className={`text-2xl font-black ${params.reopen_rate_pct > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                {params.reopen_rate_pct}%
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-rose-600 rounded-full"
                  style={{ width: `${Math.min(100, params.reopen_rate_pct)}%` }}
                />
              </div>
              <span className="text-[11px] text-slate-500 font-medium block">{params.reopen_raw}</span>
            </div>
          </div>

          {/* 3. Easy-to-Interpret Visual Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Chart A: Work Outcomes Summary (Plain Language Stacked Bar + Summary Cards) */}
            <div className="bg-white rounded-3xl border border-slate-200/90 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-[#0f2925]">How Works Were Handled (Outcome Summary)</h3>
                  <p className="text-[11px] text-slate-500">Simple breakdown of on-time completion, late SLA, active, and reopened work</p>
                </div>
              </div>

              {hasAnyOutcomes ? (
                <>
                  <div className="w-full h-6 rounded-full bg-slate-100 overflow-hidden flex">
                    {outcomeBreakdown.map(seg => {
                      const pct = (seg.value / totalOutcomeCount) * 100;
                      if (seg.value <= 0) return null;
                      return (
                        <div
                          key={seg.label}
                          style={{ width: `${pct}%`, backgroundColor: seg.color }}
                          className="h-full transition-all flex items-center justify-center text-[10px] font-black text-white"
                          title={`${seg.label}: ${seg.value}`}
                        >
                          {pct >= 12 ? seg.value : ''}
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {outcomeBreakdown.map(seg => (
                      <div key={seg.label} className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                          <span className="text-xs font-bold text-slate-700 truncate">{seg.label}</span>
                        </div>
                        <span className="text-sm font-black text-slate-900">{seg.value}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="py-10 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  No assigned work records yet for this team.
                </div>
              )}
            </div>

            {/* Chart B: Daily Work vs Resolved vs SLA Breach Chart (Easy Side-by-Side Bars) */}
            <div className="bg-white rounded-3xl border border-slate-200/90 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-[#0f2925]">Assigned vs Resolved vs SLA Breached</h3>
                  <p className="text-[11px] text-slate-500">Day-by-day work comparison from real database history</p>
                </div>
                <div className="flex items-center gap-3 text-[10px] font-black">
                  <span className="inline-flex items-center gap-1 text-blue-700"><span className="w-2.5 h-2.5 rounded-sm bg-blue-500" /> Assigned</span>
                  <span className="inline-flex items-center gap-1 text-emerald-700"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Resolved</span>
                  <span className="inline-flex items-center gap-1 text-rose-700"><span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Breached</span>
                </div>
              </div>

              {workloadTimeline.length > 0 ? (
                <div className="h-44 flex items-end justify-around gap-3 pt-4 px-2 border-b border-slate-200">
                  {workloadTimeline.map(day => (
                    <div key={day.period} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                      <div className="w-full flex items-end justify-center gap-1 h-32">
                        <div
                          className="w-3 sm:w-4 rounded-t-md bg-blue-500 transition-all"
                          style={{ height: `${Math.max(day.assigned > 0 ? 12 : 0, (day.assigned / maxTimelineVal) * 100)}%` }}
                          title={`Assigned: ${day.assigned}`}
                        />
                        <div
                          className="w-3 sm:w-4 rounded-t-md bg-emerald-500 transition-all"
                          style={{ height: `${Math.max(day.resolved > 0 ? 12 : 0, (day.resolved / maxTimelineVal) * 100)}%` }}
                          title={`Resolved: ${day.resolved}`}
                        />
                        <div
                          className="w-3 sm:w-4 rounded-t-md bg-rose-500 transition-all"
                          style={{ height: `${Math.max(day.breached > 0 ? 12 : 0, (day.breached / maxTimelineVal) * 100)}%` }}
                          title={`SLA Breached: ${day.breached}`}
                        />
                      </div>
                      <span className="text-[10px] font-bold text-slate-600 truncate max-w-full">
                        {day.period.slice(5)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-10 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  No daily work timeline data available yet.
                </div>
              )}
            </div>
          </div>

          {/* 4. Team Members Details & Real Current Day Attendance */}
          <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-black text-[#0f2925] flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#095c54]" />
                  <span>Team Members &amp; Current Day Attendance ({teamData?.attendance?.date || 'Today'})</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Reflects actual check-in / check-out records for today — never marks unassigned workers as Present.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-800 text-xs font-black">
                {teamData?.attendance?.present_count ?? 0} / {teamData?.attendance?.total_count ?? todayLogs.length} Checked In Today
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-100">
                    <th className="py-3 px-4">Member Name &amp; Code</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Today&apos;s Real Attendance Status</th>
                    <th className="py-3 px-4">Check-In</th>
                    <th className="py-3 px-4">Check-Out</th>
                    <th className="py-3 px-4">GPS Match</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {todayLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        No members assigned to this team.
                      </td>
                    </tr>
                  ) : (
                    todayLogs.map((m: any) => (
                      <tr key={m.worker_id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-extrabold text-[#0f2925] flex items-center gap-1.5">
                            <span>{m.name}</span>
                            {m.is_leader && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-black">
                                <Crown className="w-2.5 h-2.5 text-amber-600" />
                                Temp Leader
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-400 font-mono">{m.worker_code}</span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 font-semibold">{m.designation}</td>
                        <td className="py-3 px-4">
                          <span className={`px-2.5 py-1 rounded-full text-[11px] font-black border ${getMemberAttendanceBadge(m.status)}`}>
                            {m.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700">{m.check_in_time || '-'}</td>
                        <td className="py-3 px-4 font-mono text-slate-700">{m.check_out_time || '-'}</td>
                        <td className="py-3 px-4 font-mono text-slate-600">{m.geofence_match_meters || '-'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 5. Current Assigned Work Details */}
          <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#095c54]" />
                <h3 className="text-sm sm:text-base font-black text-[#0f2925]">
                  Currently Assigned Work Details ({currentAssignedWorks.length})
                </h3>
              </div>
            </div>

            {currentAssignedWorks.length === 0 ? (
              <div className="p-6 rounded-2xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-500 font-semibold">
                No active work is currently assigned to this team.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {currentAssignedWorks.map(work => (
                  <div
                    key={work.id}
                    className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-black text-[#095c54] bg-teal-50 px-2 py-0.5 rounded-md border border-teal-200">
                        {work.task_code}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                          work.is_sla_breached
                            ? 'bg-rose-100 text-rose-800 border-rose-200'
                            : 'bg-blue-100 text-blue-800 border-blue-200'
                        }`}
                      >
                        {work.sla_status}
                      </span>
                    </div>
                    <h4 className="text-sm font-black text-slate-900">{work.title}</h4>
                    <div className="text-xs text-slate-600 space-y-1">
                      <div><strong>Area / Location:</strong> {work.location_name}</div>
                      <div><strong>Category:</strong> {work.category} · <strong>Priority:</strong> {work.priority}</div>
                      <div><strong>Assigned:</strong> {formatDateTimeShort(work.assigned_at)} · <strong>SLA Deadline:</strong> {formatDateTimeShort(work.deadline_at)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 6. Complete Work History Table */}
          <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-black text-[#0f2925]">
                  Work History Table ({filteredWorkHistory.length} Records)
                </h3>
                <p className="text-[11px] text-slate-500">Complete log of works assigned, SLA compliance, turnaround time, and reopens</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={workSearch}
                    onChange={e => setWorkSearch(e.target.value)}
                    placeholder="Search task or area..."
                    className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#095c54]"
                  />
                </div>
                {[
                  { id: 'all', label: 'All' },
                  { id: 'resolved', label: 'Resolved' },
                  { id: 'active', label: 'Active' },
                  { id: 'breached', label: 'SLA Breached' },
                  { id: 'reopened', label: 'Reopened' }
                ].map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setWorkFilter(f.id as any)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black border transition ${
                      workFilter === f.id
                        ? 'bg-[#095c54] text-white border-[#095c54]'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-100">
                    <th className="py-3 px-4">Task Code</th>
                    <th className="py-3 px-4">Work &amp; Category</th>
                    <th className="py-3 px-4">Area / Location</th>
                    <th className="py-3 px-4">Assigned</th>
                    <th className="py-3 px-4">Completed</th>
                    <th className="py-3 px-4">Time Taken</th>
                    <th className="py-3 px-4">SLA Status</th>
                    <th className="py-3 px-4">Status / Reopens</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredWorkHistory.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        No work history matches the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredWorkHistory.map(item => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-black text-[#095c54] whitespace-nowrap">{item.task_code}</td>
                        <td className="py-3 px-4 max-w-[230px]">
                          <div className="font-bold text-slate-900 truncate">{item.title}</div>
                          <span className="text-[10px] text-slate-500 font-semibold">{item.category}</span>
                        </td>
                        <td className="py-3 px-4 text-slate-700 font-medium">{item.location_name}</td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{formatDateTimeShort(item.assigned_at)}</td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{formatDateTimeShort(item.completed_at)}</td>
                        <td className="py-3 px-4 font-mono font-bold text-slate-800 whitespace-nowrap">
                          {item.duration_hours !== null ? `${item.duration_hours} hrs` : '-'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                              item.is_sla_breached
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : item.is_resolved
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`}
                          >
                            {item.sla_status}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 text-[10px] font-bold capitalize">
                              {String(item.status).replace(/_/g, ' ')}
                            </span>
                            {Number(item.reopen_count || 0) > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-black">
                                {item.reopen_count} Reopen
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: PERSON-WISE ATTENDANCE HISTORY
         ===================================================================== */}
      {activeTab === 'attendance' && (
        <div className="space-y-5">
          {/* Person Summary Filter Cards */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-black text-[#0f2925]">
                  Person-Wise Attendance History ({attendanceByPerson.length} Members)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Click any team member to filter their individual check-in/check-out records, GPS verification, and attendance rate.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPersonId('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition ${
                  selectedPersonId === 'all'
                    ? 'bg-[#095c54] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Show All Members ({attendanceByPerson.length})
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {attendanceByPerson.map(person => {
                const isSel = selectedPersonId === person.worker_id;
                return (
                  <button
                    key={person.worker_id}
                    type="button"
                    onClick={() => setSelectedPersonId(isSel ? 'all' : person.worker_id)}
                    className={`text-left p-4 rounded-2xl border transition space-y-2 ${
                      isSel
                        ? 'bg-emerald-50/70 border-[#095c54] ring-2 ring-[#095c54]/20'
                        : 'bg-slate-50/70 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-sm text-[#0f2925] flex items-center gap-1.5">
                          <span>{person.worker_name}</span>
                          {person.is_leader && <Crown className="w-3.5 h-3.5 text-amber-600" />}
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono">
                          {person.worker_code} · {person.designation}
                        </span>
                      </div>
                      <span className="text-lg font-black text-[#095c54]">{person.attendance_rate_pct}%</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                      <span className={`px-2 py-0.5 rounded-full border ${getMemberAttendanceBadge(person.today_status)}`}>
                        Today: {person.today_status}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                        {person.present_count}/{person.total_records} Verified
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                        {person.checked_out_count} Check-Outs
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Person-by-Person Chronological Attendance Tables */}
          {visiblePersons.map(person => (
            <div key={`hist-${person.worker_id}`} className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#095c54] text-white font-black text-xs flex items-center justify-center">
                    {String(person.worker_name || 'W').slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="font-black text-sm text-[#0f2925] flex items-center gap-1.5">
                      <span>{person.worker_name}</span>
                      {person.is_leader && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-black">
                          Leader
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500">
                      {person.worker_code} · {person.designation} · Rate: <strong>{person.attendance_rate_pct}%</strong>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs font-bold">
                  <span className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200">
                    Verified: {person.present_count}
                  </span>
                  <span className="px-2.5 py-1 rounded-xl bg-orange-50 text-orange-800 border border-orange-200">
                    Checked Out: {person.checked_out_count}
                  </span>
                  {person.mismatch_count > 0 && (
                    <span className="px-2.5 py-1 rounded-xl bg-rose-50 text-rose-700 border border-rose-200">
                      Alerts/Mismatch: {person.mismatch_count}
                    </span>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-100">
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Task &amp; Area</th>
                      <th className="py-2.5 px-4">Check-In Time</th>
                      <th className="py-2.5 px-4">Check-Out Time</th>
                      <th className="py-2.5 px-4">GPS Distance</th>
                      <th className="py-2.5 px-4">Verification Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(!person.records || person.records.length === 0) ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-500">
                          No historical attendance records logged for {person.worker_name} yet.
                        </td>
                      </tr>
                    ) : (
                      person.records.map((rec: any) => (
                        <tr key={rec.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono font-bold text-slate-800 whitespace-nowrap">{rec.date || '-'}</td>
                          <td className="py-2.5 px-4 max-w-[260px]">
                            <div className="font-bold text-slate-900 truncate">
                              {rec.task_code !== '-' ? `${rec.task_code} · ` : ''}{rec.task_title}
                            </div>
                            <span className="text-[10px] text-slate-500">{rec.location_name}</span>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">{rec.check_in_time || '-'}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                            {rec.check_out_time || (rec.attendance_type === 'completed_for_day' ? 'Completed Shift' : 'Not Checked Out')}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                            {rec.distance_meters !== null ? `${rec.distance_meters}m` : '-'}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-black border capitalize ${
                                rec.is_verified
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {String(rec.validation_status).replace(/_/g, ' ')}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
