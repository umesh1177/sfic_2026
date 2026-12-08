import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  Crown,
  Plus,
  CheckCircle2,
  MapPin,
  RefreshCw,
  X,
  UserCheck,
  Pencil,
  Trash2,
  Activity,
  BarChart3,
  Search,
  Clock
} from 'lucide-react';
import { api } from '../../services/api.js';
import { useRealtimeRefresh } from '../../services/realtime.js';
import { ActiveTeamsMap } from './ActiveTeamsMap.js';
import { TeamPerformancePage } from './TeamPerformancePage.js';
import { TablePagination } from '../common/TablePagination.js';

interface TeamManagementViewProps {
  wardNumber?: number;
}

function getDutyStatusStyle(dutyStatus?: string): { bg: string; dot: string; label: string } {
  switch (dutyStatus) {
    case 'currently_working':
      return {
        bg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        dot: 'bg-emerald-500',
        label: 'Currently Working'
      };
    case 'off_duty_checked_out':
      return {
        bg: 'bg-orange-50 text-orange-800 border-orange-200',
        dot: 'bg-orange-500',
        label: 'Off Duty (All Checked Out)'
      };
    case 'assigned_pending':
      return {
        bg: 'bg-blue-50 text-blue-800 border-blue-200',
        dot: 'bg-blue-500',
        label: 'Assigned · Awaiting Check-In'
      };
    default:
      return {
        bg: 'bg-slate-100 text-slate-700 border-slate-200',
        dot: 'bg-slate-400',
        label: 'Off Duty / Standby'
      };
  }
}

export const TeamManagementView: React.FC<TeamManagementViewProps> = ({ wardNumber }) => {
  const [workers, setWorkers] = useState<any[]>([]);
  const [teams, setTeams] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionSuccess, setActionSuccess] = useState<string>('');
  const [actionError, setActionError] = useState<string>('');

  // Performance detail view state (opens new sub-page when clicking "Performance")
  const [selectedPerformanceTeamId, setSelectedPerformanceTeamId] = useState<string | null>(null);

  // Filters & Search for Teams Table
  const [dutyFilter, setDutyFilter] = useState<'all' | 'working' | 'assigned' | 'off_duty'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Map Highlight State
  const [highlightedTeamId, setHighlightedTeamId] = useState<string | null>(null);
  const [highlightedCoords, setHighlightedCoords] = useState<[number, number] | null>(null);

  // Pagination
  const [teamsPage, setTeamsPage] = useState<number>(1);
  const [rosterPage, setRosterPage] = useState<number>(1);
  const pageSize = 8;

  // Category specializations state for Create / Edit Team
  const [availableCategories, setAvailableCategories] = useState<string[]>([
    'Open Garbage Dumping',
    'Overflowing Dustbins',
    'Drainage Cleaning & Desilting',
    'Dead Animal Removal',
    'Road Sweeping & Litter Abatement',
    'Public Toilet Sanitation',
    'Construction & Demolition Waste',
    'Hazardous / Chemical Spills',
    'Emergency Monsoon Flood Response'
  ]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>(['Open Garbage Dumping', 'Overflowing Dustbins']);

  // Create Team Modal State
  const [showCreateTeamModal, setShowCreateTeamModal] = useState<boolean>(false);
  const [newTeamName, setNewTeamName] = useState<string>('');
  const [workType, setWorkType] = useState<string>('Waste Collection & Dumping Clearance');
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<string[]>([]);
  const [temporaryLeaderId, setTemporaryLeaderId] = useState<string>('');
  const [submittingTeam, setSubmittingTeam] = useState<boolean>(false);

  // Edit Team State
  const [editingTeam, setEditingTeam] = useState<any | null>(null);
  const [editTeamName, setEditTeamName] = useState<string>('');
  const [editWorkType, setEditWorkType] = useState<string>('Waste Collection & Dumping Clearance');
  const [editWorkerIds, setEditWorkerIds] = useState<string[]>([]);
  const [editTemporaryLeaderId, setEditTemporaryLeaderId] = useState<string>('');
  const [editSelectedCategories, setEditSelectedCategories] = useState<string[]>([]);
  const [submittingEditTeam, setSubmittingEditTeam] = useState<boolean>(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [workersRes, teamsRes, catsRes] = await Promise.all([
        api.getWardWorkers().catch(() => ({ data: [] })),
        api.getWardTeams(wardNumber).catch(() => ({ data: [] })),
        api.getCategories().catch(() => ({ data: [] }))
      ]);
      const fetchedWorkers = workersRes.data || [];
      const fetchedTeams = teamsRes.data || [];
      setWorkers(fetchedWorkers);
      setTeams(fetchedTeams);

      if (Array.isArray(catsRes.data) && catsRes.data.length > 0) {
        const names = catsRes.data.map((c: any) => c.category_name || c.name).filter(Boolean);
        if (names.length > 0) {
          setAvailableCategories(prev => Array.from(new Set([...names, ...prev])));
        }
      }

      if (fetchedWorkers.length > 0 && selectedWorkerIds.length === 0) {
        setSelectedWorkerIds([fetchedWorkers[0].id]);
        setTemporaryLeaderId(fetchedWorkers[0].id);
      }
    } catch (err) {
      console.error('Failed to load team data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [wardNumber]);

  useRealtimeRefresh(['teams', 'workers', 'assignments', 'attendance', 'evidence', 'complaints', 'feedback'], () => {
    fetchData();
  });

  const handleHighlightOnMap = (team: any) => {
    const loc = team.current_location;
    if (loc && loc.latitude && loc.longitude) {
      setHighlightedTeamId(team.id);
      setHighlightedCoords([Number(loc.latitude), Number(loc.longitude)]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleOpenEditTeam = (team: any) => {
    setEditingTeam(team);
    setEditTeamName(team.team_name);
    setEditWorkType(team.work_type || 'Waste Collection & Dumping Clearance');
    setEditWorkerIds(Array.isArray(team.worker_ids) ? [...team.worker_ids] : []);
    setEditTemporaryLeaderId(team.temporary_leader_id);
    setEditSelectedCategories(
      Array.isArray(team.specialized_categories) && team.specialized_categories.length > 0
        ? [...team.specialized_categories]
        : team.work_type
        ? [team.work_type]
        : ['Open Garbage Dumping']
    );
  };

  const handleUpdateTeamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTeam) return;
    setSubmittingEditTeam(true);
    setActionError('');
    try {
      const res = await api.updateWardTeam(editingTeam.id, {
        team_name: editTeamName,
        work_type: editWorkType,
        worker_ids: editWorkerIds,
        temporary_leader_id: editTemporaryLeaderId,
        specialized_categories: editSelectedCategories
      });
      if (res.data) {
        setTeams(prev => prev.map(t => (t.id === editingTeam.id ? { ...t, ...res.data } : t)));
      }
      setActionSuccess(res.message || 'Team updated successfully');
      setEditingTeam(null);
      await fetchData();
    } catch (err: any) {
      setActionError(err.message || 'Failed to update team');
    } finally {
      setSubmittingEditTeam(false);
    }
  };

  const handleDeleteTeam = async (teamId: string, teamName: string) => {
    if (!window.confirm(`Are you sure you want to disband squad "${teamName}"?`)) {
      return;
    }
    try {
      const res = await api.deleteWardTeam(teamId);
      setActionSuccess(res.message || `Squad "${teamName}" disbanded`);
      setTeams(prev => prev.filter(t => t.id !== teamId));
      await fetchData();
    } catch (err: any) {
      setActionError(err.message || 'Failed to delete team');
    }
  };

  const toggleWorkerSelection = (id: string) => {
    if (selectedWorkerIds.includes(id)) {
      if (selectedWorkerIds.length <= 1) return;
      const updated = selectedWorkerIds.filter(wId => wId !== id);
      setSelectedWorkerIds(updated);
      if (temporaryLeaderId === id) {
        setTemporaryLeaderId(updated[0]);
      }
    } else {
      setSelectedWorkerIds([...selectedWorkerIds, id]);
    }
  };

  const handleCreateTeamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim()) {
      setActionError('Team name is required');
      return;
    }
    if (selectedWorkerIds.length === 0) {
      setActionError('Please select at least one worker for the team');
      return;
    }
    if (!temporaryLeaderId) {
      setActionError('Please choose one worker to be the temporary Team Leader');
      return;
    }

    setSubmittingTeam(true);
    setActionError('');
    try {
      const res = await api.createWardTeam({
        team_name: newTeamName.trim(),
        work_type: workType,
        worker_ids: selectedWorkerIds,
        temporary_leader_id: temporaryLeaderId,
        specialized_categories: selectedCategories
      });

      const leader = workers.find(w => w.id === temporaryLeaderId);
      if (res.data) {
        setTeams(prev => [res.data, ...prev]);
      }
      setActionSuccess(
        res.message || `Team "${newTeamName}" created with temporary leader ${leader?.full_name || 'selected worker'}.`
      );
      setShowCreateTeamModal(false);
      setNewTeamName('');
      await fetchData();
      setTimeout(() => setActionSuccess(''), 5000);
    } catch (err: any) {
      setActionError(err.message || 'Failed to create team');
    } finally {
      setSubmittingTeam(false);
    }
  };

  // Summary KPIs from real DB metrics
  const workingNowTeams = teams.filter(t => t.duty_status === 'currently_working').length;
  const assignedPendingTeams = teams.filter(t => t.duty_status === 'assigned_pending').length;
  const offDutyTeams = teams.filter(t => t.duty_status === 'off_duty' || t.duty_status === 'off_duty_checked_out').length;
  const totalCheckedInToday = teams.reduce((acc, t) => acc + Number(t.attendance?.present_count || 0), 0);
  const totalRosterMembers = teams.reduce((acc, t) => acc + Number(t.attendance?.total_count || t.members?.length || 0), 0);

  // Filtered table rows
  const filteredTeams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return teams.filter(t => {
      if (dutyFilter === 'working' && t.duty_status !== 'currently_working') return false;
      if (dutyFilter === 'assigned' && (t.active_tasks_count || 0) <= 0) return false;
      if (dutyFilter === 'off_duty' && t.duty_status !== 'off_duty' && t.duty_status !== 'off_duty_checked_out') {
        return false;
      }
      if (q) {
        const hay = `${t.team_name} ${t.temporary_leader_name || ''} ${t.work_type || ''} ${t.current_location?.area_name || ''} ${t.assigned_work?.title || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [teams, dutyFilter, searchQuery]);

  // Worker real today status lookup from teams attendance logs
  const workerTodayStatusMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teams) {
      for (const log of t.attendance?.logs || []) {
        if (log.worker_id) map.set(String(log.worker_id), log.status);
      }
    }
    return map;
  }, [teams]);

  // If user clicked "Performance" on any team, open the dedicated Team Performance Page
  if (selectedPerformanceTeamId) {
    const initialTeam = teams.find(t => String(t.id) === String(selectedPerformanceTeamId));
    return (
      <TeamPerformancePage
        teamId={selectedPerformanceTeamId}
        wardNumber={wardNumber}
        initialTeam={initialTeam}
        onBack={() => setSelectedPerformanceTeamId(null)}
      />
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* 1. Direct Top Header */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#095c54] border border-emerald-200 text-[10px] font-black uppercase tracking-wider inline-block mb-1">
            Ward {wardNumber || ''} Field Workforce Operations
          </span>
          <h2 className="text-xl sm:text-2xl font-black text-[#0f2925] tracking-tight">
            Team Management &amp; Live Operations
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track assigned field teams on the ward map, monitor live working vs checked-out duty status, and open detailed team performance &amp; person attendance history.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            onClick={() => {
              setActionError('');
              setShowCreateTeamModal(true);
              setNewTeamName(`Sanitation Squad ${teams.length + 1}`);
              if (workers.length > 0) {
                setSelectedWorkerIds([workers[0].id]);
                setTemporaryLeaderId(workers[0].id);
              }
            }}
            className="px-4 py-2.5 rounded-xl bg-[#095c54] text-white hover:bg-[#074741] text-xs font-black transition shadow-xs flex items-center gap-1.5 active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>Form New Squad</span>
          </button>

          <button
            onClick={fetchData}
            className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
            title="Refresh teams and live status"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#095c54]' : ''}`} />
          </button>
        </div>
      </div>

      {actionSuccess && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {actionError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-900 flex items-center gap-2">
          <X className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* 2. Quick Live Operations KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-3xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Total Teams</span>
            <div className="text-2xl font-black text-[#0f2925] mt-0.5">{teams.length}</div>
          </div>
          <div className="p-2.5 rounded-2xl bg-slate-50 text-slate-600 border border-slate-100">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-emerald-50/60 border border-emerald-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider block">Currently Working</span>
            <div className="text-2xl font-black text-emerald-950 mt-0.5">{workingNowTeams}</div>
            <span className="text-[10px] font-bold text-emerald-700">{assignedPendingTeams} awaiting check-in</span>
          </div>
          <div className="p-2.5 rounded-2xl bg-emerald-100 text-emerald-700 border border-emerald-200">
            <Activity className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Off Duty / Checked Out</span>
            <div className="text-2xl font-black text-[#0f2925] mt-0.5">{offDutyTeams}</div>
            <span className="text-[10px] font-bold text-slate-400">Standby or Shift Done</span>
          </div>
          <div className="p-2.5 rounded-2xl bg-orange-50 text-orange-600 border border-orange-100">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Today Checked In</span>
            <div className="text-2xl font-black text-[#0f2925] mt-0.5">
              {totalCheckedInToday} / {totalRosterMembers}
            </div>
            <span className="text-[10px] font-bold text-slate-400">Real GPS Check-In Logs</span>
          </div>
          <div className="p-2.5 rounded-2xl bg-teal-50 text-[#095c54] border border-teal-100">
            <UserCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* 3. Interactive Ward-Only Assigned Teams Map (First View Directly Above Table) */}
      <ActiveTeamsMap
        teams={teams}
        wardNumber={wardNumber}
        highlightedTeamId={highlightedTeamId}
        highlightedCoords={highlightedCoords}
        onSelectTeamPerformance={id => setSelectedPerformanceTeamId(id)}
      />

      {/* 4. Teams List Table Directly Below Map (with Performance Button) */}
      <div className="rounded-3xl bg-white border border-[#e2e8f0] shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-black text-[#0f2925] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#095c54]" />
              <span>Ward Teams List ({filteredTeams.length})</span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Click <strong>Performance</strong> on any team to inspect KPIs, charts, attendance rate, SLA breach rate, reopen rate, work history, and person-wise attendance.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => {
                  setSearchQuery(e.target.value);
                  setTeamsPage(1);
                }}
                placeholder="Search team, area, task..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#095c54]"
              />
            </div>

            {[
              { id: 'all', label: 'All' },
              { id: 'working', label: 'Currently Working' },
              { id: 'assigned', label: 'Assigned Work' },
              { id: 'off_duty', label: 'Off Duty' }
            ].map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setDutyFilter(f.id as any);
                  setTeamsPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-black border transition ${
                  dutyFilter === f.id
                    ? 'bg-[#095c54] text-white border-[#095c54]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-100">
          {loading ? (
            <div className="py-8 text-center text-slate-500 text-xs">
              <RefreshCw className="w-5 h-5 text-[#095c54] animate-spin mx-auto mb-2" />
              Loading teams...
            </div>
          ) : filteredTeams.length === 0 ? (
            <div className="py-8 px-4 text-center text-slate-500 text-xs">No teams match the current filters.</div>
          ) : (
            filteredTeams
              .slice((teamsPage - 1) * pageSize, teamsPage * pageSize)
              .map(team => {
                const duty = getDutyStatusStyle(team.duty_status);
                return (
                  <div key={team.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: team.pin_color || '#095c54' }}
                          />
                          <span className="font-black text-sm text-[#0f2925]">{team.team_name}</span>
                        </div>
                        <span className="text-[11px] text-slate-500 block">{team.work_type}</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border inline-flex items-center gap-1 ${duty.bg}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${duty.dot}`} />
                        {duty.label}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 space-y-0.5">
                      <div><strong>Leader:</strong> {team.temporary_leader_name || 'Unassigned'} ({team.member_count || 0} members)</div>
                      <div><strong>Area:</strong> {team.current_location?.area_name || team.current_location?.name}</div>
                      <div><strong>Today Attendance:</strong> {team.attendance?.present_count ?? 0}/{team.attendance?.total_count ?? 0} checked in</div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedPerformanceTeamId(team.id)}
                        className="flex-1 py-2 px-3 rounded-xl bg-[#095c54] text-white font-black text-xs flex items-center justify-center gap-1.5"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Performance</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleHighlightOnMap(team)}
                        className="p-2 rounded-xl bg-slate-100 text-slate-700"
                        title="Locate on Map"
                      >
                        <MapPin className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEditTeam(team)}
                        className="p-2 rounded-xl bg-emerald-50 text-[#095c54]"
                        title="Edit Team"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTeam(team.id, team.team_name)}
                        className="p-2 rounded-xl bg-rose-50 text-rose-600"
                        title="Disband Team"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
          )}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-100">
                <th className="py-3 px-4">Team &amp; Specialization</th>
                <th className="py-3 px-4">Temp Leader &amp; Members</th>
                <th className="py-3 px-4">Highlighted Area &amp; Current Task</th>
                <th className="py-3 px-4">Live Duty Status</th>
                <th className="py-3 px-4">Today Attendance</th>
                <th className="py-3 px-4">Solved / SLA Breaches</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    <RefreshCw className="w-5 h-5 text-[#095c54] animate-spin mx-auto mb-2" />
                    Loading teams...
                  </td>
                </tr>
              ) : filteredTeams.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No squads found matching the selected criteria.
                  </td>
                </tr>
              ) : (
                filteredTeams
                  .slice((teamsPage - 1) * pageSize, teamsPage * pageSize)
                  .map(team => {
                    const duty = getDutyStatusStyle(team.duty_status);
                    const presentCnt = team.attendance?.present_count ?? 0;
                    const totalCnt = team.attendance?.total_count ?? team.members?.length ?? 0;

                    return (
                      <tr key={team.id} className="hover:bg-slate-50/70 transition">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-3 h-3 rounded-full shrink-0 border border-white shadow-2xs"
                              style={{ backgroundColor: team.pin_color || '#095c54' }}
                            />
                            <span className="font-extrabold text-[#0f2925] text-sm">{team.team_name}</span>
                          </div>
                          <span className="text-[11px] font-semibold text-[#095c54] block mt-0.5 pl-5">
                            {team.work_type}
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center gap-1 font-bold text-amber-900 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                            <Crown className="w-3 h-3 text-amber-600" />
                            {team.temporary_leader_name || 'Unassigned'}
                          </span>
                          <span className="text-[11px] text-slate-500 font-semibold block mt-1">
                            {totalCnt} Member{totalCnt === 1 ? '' : 's'}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 max-w-[230px]">
                          <div className="font-bold text-slate-800 truncate flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#095c54] shrink-0" />
                            <span>{team.current_location?.area_name || team.current_location?.name}</span>
                          </div>
                          <span className="text-[11px] text-slate-500 truncate block mt-0.5">
                            {team.assigned_work ? `${team.assigned_work.task_code}: ${team.assigned_work.title}` : 'No active work assigned'}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className={`px-2.5 py-1 rounded-full text-[11px] font-black border inline-flex items-center gap-1.5 ${duty.bg}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${duty.dot}`} />
                            {duty.label}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="font-extrabold text-slate-900">
                            {presentCnt} / {totalCnt} Checked In
                          </div>
                          <span className="text-[10px] text-slate-500 font-medium">
                            {team.attendance?.working_now_count ?? 0} working · {team.attendance?.checked_out_count ?? 0} out
                          </span>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="font-extrabold text-[#095c54]">
                            {team.works_resolved_count ?? 0} / {team.works_assigned_count ?? 0} Resolved
                          </div>
                          <span className={`text-[10px] font-bold ${(team.sla_breach_count || 0) > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                            {team.sla_breach_count ?? 0} SLA breaches
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedPerformanceTeamId(team.id)}
                              className="px-3 py-1.5 rounded-xl bg-[#095c54] hover:bg-[#074741] text-white font-black text-xs transition shadow-2xs inline-flex items-center gap-1.5"
                            >
                              <BarChart3 className="w-3.5 h-3.5" />
                              <span>Performance</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleHighlightOnMap(team)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                              title="Locate team pin on map"
                            >
                              <MapPin className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEditTeam(team)}
                              className="p-1.5 rounded-lg bg-emerald-50 text-[#095c54] hover:bg-emerald-100 border border-emerald-200 transition"
                              title="Edit squad"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTeam(team.id, team.team_name)}
                              className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200 transition"
                              title="Disband squad"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          currentPage={teamsPage}
          totalItems={filteredTeams.length}
          pageSize={pageSize}
          onPageChange={setTeamsPage}
        />
      </div>

      {/* 5. Ward Worker Personnel Roster */}
      <div className="rounded-3xl bg-white border border-[#e2e8f0] shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#095c54]" />
            <h3 className="text-sm font-extrabold text-[#0f2925]">
              Ward Worker Personnel Roster ({workers.length})
            </h3>
          </div>
          <span className="text-[11px] font-bold text-slate-400">Ward {wardNumber || ''} Field Staff</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-100">
                <th className="py-3 px-4">Worker Code</th>
                <th className="py-3 px-4">Full Name</th>
                <th className="py-3 px-4">Designation</th>
                <th className="py-3 px-4">Assigned Squads</th>
                <th className="py-3 px-4">Real Today Attendance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {workers
                .slice((rosterPage - 1) * pageSize, rosterPage * pageSize)
                .map(worker => {
                  const assignedTeams = teams.filter(t => (t.worker_ids || []).includes(worker.id));
                  const realStatus = workerTodayStatusMap.get(String(worker.id)) || (assignedTeams.length > 0 ? 'No Work Assigned' : 'Unassigned');
                  return (
                    <tr key={worker.id} className="hover:bg-slate-50/60 transition">
                      <td className="py-3 px-4 font-mono font-bold text-[#095c54]">
                        {worker.worker_code || 'WRK-NMC'}
                      </td>
                      <td className="py-3 px-4 font-extrabold text-[#0f2925]">
                        {worker.full_name || worker.name}
                      </td>
                      <td className="py-3 px-4 text-slate-600 font-medium">
                        {worker.designation || 'Sanitation Worker'}
                      </td>
                      <td className="py-3 px-4">
                        {assignedTeams.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {assignedTeams.map(at => (
                              <span key={at.id} className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 font-semibold text-slate-700">
                                {at.team_name}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400 font-medium">Unassigned</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold text-[10px] border ${
                            realStatus === 'Working (Checked In)'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : realStatus === 'Checked Out'
                              ? 'bg-orange-50 text-orange-800 border-orange-200'
                              : realStatus === 'Not Checked In'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {realStatus}
                        </span>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>

        <TablePagination
          currentPage={rosterPage}
          totalItems={workers.length}
          pageSize={pageSize}
          onPageChange={setRosterPage}
        />
      </div>

      {/* MODAL: CREATE NEW SQUAD */}
      {showCreateTeamModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-[#0f2925]">Form New Sanitation Squad</h3>
                <p className="text-xs text-slate-500">Select workers and designate one temporary Team Leader.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateTeamModal(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTeamSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Squad Name *</label>
                <input
                  type="text"
                  value={newTeamName}
                  onChange={e => setNewTeamName(e.target.value)}
                  placeholder="e.g., Sanitation Squad 4"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:border-[#095c54]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Work Specialization</label>
                <select
                  value={workType}
                  onChange={e => setWorkType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:border-[#095c54]"
                >
                  <option value="Waste Collection & Dumping Clearance">Waste Collection &amp; Dumping Clearance</option>
                  <option value="Drainage Cleaning & Desilting">Drainage Cleaning &amp; Desilting</option>
                  <option value="Mechanical Road Sweeping">Mechanical Road Sweeping</option>
                  <option value="Emergency Rapid Response">Emergency Rapid Response</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">
                    Target Civic Problem Categories ({selectedCategories.length} selected) *
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedCategories([...availableCategories])}
                      className="text-[10px] font-bold text-[#095c54] hover:underline"
                    >
                      Select All
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setSelectedCategories([])}
                      className="text-[10px] font-bold text-slate-400 hover:text-slate-600"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-1.5 border border-slate-200 rounded-xl bg-slate-50/50">
                  {availableCategories.map(cat => {
                    const isChecked = selectedCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          if (isChecked) {
                            setSelectedCategories(selectedCategories.filter(c => c !== cat));
                          } else {
                            setSelectedCategories([...selectedCategories, cat]);
                          }
                        }}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-left transition ${
                          isChecked
                            ? 'bg-[#095c54] text-white shadow-2xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 text-[10px] ${
                          isChecked ? 'bg-white text-[#095c54] font-black' : 'border border-slate-300'
                        }`}>
                          {isChecked && '✓'}
                        </div>
                        <span className="truncate">{cat}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Select Workers ({selectedWorkerIds.length} selected)
                </label>
                <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 p-1">
                  {workers.map(w => {
                    const isSelected = selectedWorkerIds.includes(w.id);
                    const isLeader = temporaryLeaderId === w.id;
                    return (
                      <div
                        key={w.id}
                        className={`p-2 rounded-lg flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                          isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                        }`}
                        onClick={() => toggleWorkerSelection(w.id)}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {}}
                            className="rounded text-[#095c54] focus:ring-[#095c54]"
                          />
                          <div>
                            <span className="font-extrabold text-[#0f2925] block">{w.full_name || w.name}</span>
                            <span className="text-[10px] text-slate-400 font-mono">{w.worker_code}</span>
                          </div>
                        </div>

                        {isSelected && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setTemporaryLeaderId(w.id);
                            }}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase flex items-center gap-1 ${
                              isLeader
                                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                : 'bg-slate-100 text-slate-600 hover:bg-amber-50 hover:text-amber-900'
                            }`}
                          >
                            <Crown className="w-3 h-3 text-amber-600" />
                            {isLeader ? 'Leader' : 'Make Leader'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateTeamModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingTeam}
                  className="px-4 py-2 rounded-xl bg-[#095c54] text-white hover:bg-[#074741] text-xs font-black transition disabled:opacity-50"
                >
                  {submittingTeam ? 'Creating Squad...' : 'Form Squad'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT SQUAD */}
      {editingTeam && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-[#0f2925]">Edit Squad: {editingTeam.team_name}</h3>
                <p className="text-xs text-slate-500">Update unit roster and temporary leadership assignment.</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTeam(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateTeamSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Squad Name *</label>
                <input
                  type="text"
                  value={editTeamName}
                  onChange={e => setEditTeamName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:border-[#095c54]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Work Specialization</label>
                <select
                  value={editWorkType}
                  onChange={e => setEditWorkType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:border-[#095c54]"
                >
                  <option value="Waste Collection & Dumping Clearance">Waste Collection &amp; Dumping Clearance</option>
                  <option value="Drainage Cleaning & Desilting">Drainage Cleaning &amp; Desilting</option>
                  <option value="Mechanical Road Sweeping">Mechanical Road Sweeping</option>
                  <option value="Emergency Rapid Response">Emergency Rapid Response</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">
                    Target Civic Problem Categories ({editSelectedCategories.length} selected) *
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditSelectedCategories([...availableCategories])}
                      className="text-[10px] font-bold text-[#095c54] hover:underline"
                    >
                      Select All
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setEditSelectedCategories([])}
                      className="text-[10px] font-bold text-slate-400 hover:text-slate-600"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-1.5 border border-slate-200 rounded-xl bg-slate-50/50">
                  {availableCategories.map(cat => {
                    const isChecked = editSelectedCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          if (isChecked) {
                            setEditSelectedCategories(editSelectedCategories.filter(c => c !== cat));
                          } else {
                            setEditSelectedCategories([...editSelectedCategories, cat]);
                          }
                        }}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-left transition ${
                          isChecked
                            ? 'bg-[#095c54] text-white shadow-2xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 text-[10px] ${
                          isChecked ? 'bg-white text-[#095c54] font-black' : 'border border-slate-300'
                        }`}>
                          {isChecked && '✓'}
                        </div>
                        <span className="truncate">{cat}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingTeam(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingEditTeam}
                  className="px-4 py-2 rounded-xl bg-[#095c54] text-white hover:bg-[#074741] text-xs font-black transition disabled:opacity-50"
                >
                  {submittingEditTeam ? 'Saving Changes...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
