import React, { useState, useEffect } from 'react';
import {
  BarChart3,
  CloudRain,
  Award,
  AlertTriangle,
  MapPin,
  Calendar,
  CheckCircle2,
  Clock,
  Sparkles,
  RefreshCw,
  Send,
  Users,
  Check,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  UserCheck,
  Trophy,
  HeartHandshake,
  Wrench,
  RotateCcw,
  Lightbulb,
  ExternalLink,
  Plus,
  Info,
  X,
  Database,
  Cpu,
  BarChart2,
  Layers,
  Bell,
  Sliders
} from 'lucide-react';
import { api } from '../../services/api.js';
import { useRealtimeRefresh } from '../../services/realtime.js';
import {
  SeasonalPrediction,
  WorkerPerformerSuggestion,
  CommunityPerformerSuggestion,
  CitizenPerformerSuggestion,
  ChronicHotspotSuggestion,
  PerformerAlgorithmBreakdown
} from '../../types/index.js';
import { ComplaintsTrendView } from './ComplaintsTrendView.js';
import { ChronicHotspotsMapView } from './ChronicHotspotsMapView.js';
import { SeasonalPredictionView } from './SeasonalPredictionView.js';

interface WardAIAnalyticsProps {
  wardNumber: number;
}

export const WardAIAnalytics: React.FC<WardAIAnalyticsProps> = ({ wardNumber }) => {
  // Main horizontal sub-navigation: 'seasonal' | 'trend' | 'chronic' | 'performers'
  const [activeSubTab, setActiveSubTab] = useState<'seasonal' | 'trend' | 'chronic' | 'performers'>('seasonal');

  // Proactive notification lead time setting (15 or 30 days)
  const [leadDays, setLeadDays] = useState<15 | 30>(30);
  const [updatingLeadDays, setUpdatingLeadDays] = useState<boolean>(false);

  // Performers internal cohort filter: 'workers' | 'communities' | 'citizens'
  const [performerCohort, setPerformerCohort] = useState<'workers' | 'communities' | 'citizens'>('workers');

  // Seasonal filter: 'all' | 'monsoon' | 'post_monsoon_festive' | 'summer_pre_monsoon' | 'winter_uttarayan'
  const [seasonFilter, setSeasonFilter] = useState<string>('all');

  // Accordion state to avoid text clutter: expanded card IDs
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});

  // Model Transparency Modal
  const [showHowItWorksModal, setShowHowItWorksModal] = useState<boolean>(false);

  // Selected Performer for "View Analytics" modal (real DB work done + algorithm breakdown)
  const [selectedPerformerAnalytics, setSelectedPerformerAnalytics] = useState<{
    name: string;
    subtitle: string;
    rank: number;
    wardNumber: number;
    compositeScore: number;
    badge: string;
    summary: string;
    breakdown?: PerformerAlgorithmBreakdown;
  } | null>(null);

  // State data
  const [loading, setLoading] = useState<boolean>(true);
  const [seasonalData, setSeasonalData] = useState<{
    current_season: string;
    forecast_month: string;
    active_lead_days?: 15 | 30;
    active_alerts_count?: number;
    predictions: SeasonalPrediction[];
  }>({
    current_season: '',
    forecast_month: '',
    active_lead_days: 30,
    active_alerts_count: 0,
    predictions: []
  });

  const [performersData, setPerformersData] = useState<{
    top_workers: WorkerPerformerSuggestion[];
    top_communities: CommunityPerformerSuggestion[];
    top_citizens: CitizenPerformerSuggestion[];
  }>({
    top_workers: [],
    top_communities: [],
    top_citizens: []
  });

  const [chronicData, setChronicData] = useState<{
    total_chronic_spots: number;
    high_reopen_spots_count: number;
    chronic_hotspots: ChronicHotspotSuggestion[];
  }>({
    total_chronic_spots: 0,
    high_reopen_spots_count: 0,
    chronic_hotspots: []
  });

  // Action status state
  const [actionSuccess, setActionSuccess] = useState<string>('');
  const [actionError, setActionError] = useState<string>('');
  const [actionLoadingId, setActionLoadingId] = useState<string>('');

  const toggleCardExpansion = (id: string) => {
    setExpandedCardIds(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const fetchAllAnalytics = async (customLeadDays?: 15 | 30) => {
    setLoading(true);
    setActionError('');
    const targetLeadDays = customLeadDays || leadDays;
    try {
      const [seasonalRes, performersRes, chronicRes, settingsRes] = await Promise.all([
        api.getAISeasonalPredictions(wardNumber, targetLeadDays),
        api.getAIPerformersSuggestions(wardNumber),
        api.getAIChronicHotspots(wardNumber),
        api.getSeasonalAlertSettings().catch(() => null)
      ]);

      if (seasonalRes?.success && seasonalRes.data) {
        setSeasonalData(seasonalRes.data);
        if (seasonalRes.data.active_lead_days) {
          setLeadDays(seasonalRes.data.active_lead_days);
        }
      }
      if (settingsRes?.success && settingsRes.data?.alert_lead_days) {
        setLeadDays(settingsRes.data.alert_lead_days);
      }
      if (performersRes?.success && performersRes.data) {
        setPerformersData(performersRes.data);
      }
      if (chronicRes?.success && chronicRes.data) {
        setChronicData(chronicRes.data);
      }
    } catch (err: any) {
      console.error('Failed to load analytics:', err);
      setActionError(err.message || 'Failed to load predictive analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllAnalytics();
  }, [wardNumber]);

  useRealtimeRefresh(['complaints', 'analytics', 'assignments'], () => {
    fetchAllAnalytics();
  });

  // Handle changing proactive alert lead time (15 or 30 days)
  const handleUpdateLeadDays = async (newDays: 15 | 30) => {
    if (newDays === leadDays) return;
    setUpdatingLeadDays(true);
    try {
      const res = await api.updateSeasonalAlertSettings(newDays);
      if (res?.success) {
        setLeadDays(newDays);
        setActionSuccess(`Proactive notification window updated to ${newDays} days before seasonal surge`);
        fetchAllAnalytics(newDays);
      }
    } catch (err: any) {
      setActionError(err.message || 'Failed to update alert lead days');
    } finally {
      setUpdatingLeadDays(false);
    }
  };

  // Handle 1-Click AI Quick Actions
  const handleCreateCommunityProblemFromAI = async (
    title: string,
    category: string,
    location_name: string,
    landmark: string,
    description: string,
    action_required: string,
    latitude: number,
    longitude: number
  ) => {
    setActionLoadingId(`prob-${location_name}`);
    setActionSuccess('');
    setActionError('');
    try {
      const res = await api.executeAIQuickAction('create_community_problem', {
        ward_number: wardNumber,
        title: `[Seasonal Alert] Preemptive Cleanliness Drive: ${title}`,
        category,
        location_name,
        landmark,
        description,
        action_required,
        latitude,
        longitude
      });
      setActionSuccess(res.message || 'Challenge successfully dispatched to Community Heads!');
    } catch (err: any) {
      setActionError(err.message || 'Failed to dispatch community challenge');
    } finally {
      setActionLoadingId('');
    }
  };

  const handlePublishPerformerRecognition = async (
    heroName: string,
    heroRole: string,
    badgeTitle: string,
    achievementStats: string,
    reason: string
  ) => {
    setActionLoadingId(`recog-${heroName}`);
    setActionSuccess('');
    setActionError('');
    try {
      const res = await api.executeAIQuickAction('publish_performer_recognition', {
        ward_number: wardNumber,
        hero_name: heroName,
        hero_role: heroRole,
        badge_title: badgeTitle,
        achievement_stats: achievementStats,
        reason
      });
      setActionSuccess(res.message || `Recognition notice published for ${heroName}!`);
    } catch (err: any) {
      setActionError(err.message || 'Failed to broadcast recognition notice');
    } finally {
      setActionLoadingId('');
    }
  };

  // Filter seasonal predictions by selected timeline
  const filteredPredictions = seasonalData.predictions.filter(pred => {
    if (seasonFilter === 'all') return true;
    return pred.season_code === seasonFilter;
  });

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* 1. Analytics Hub Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 sm:p-5 rounded-2xl border border-[#e2e8f0] shadow-2xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#095c54] animate-pulse" />
            <span className="text-[11px] font-bold text-[#095c54] uppercase tracking-wider">
              Civic Intelligence & Mathematical Forecasting
            </span>
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#095c54] text-[10px] font-black border border-emerald-200">
              Ward {wardNumber}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-[#0f2925] tracking-tight">
            Analytics & Operations Intelligence
          </h1>
        </div>
      </div>

      {/* Notifications */}
      {actionSuccess && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm font-bold flex items-center gap-3 animate-fadeIn">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {actionError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-bold flex items-center gap-3 animate-fadeIn">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* 2. Top Metric KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="p-4 rounded-2xl bg-white border border-[#e2e8f0] shadow-2xs space-y-1.5 hover:border-emerald-200 transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Seasonal Predictions</span>
            <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <CloudRain className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 tracking-tight">
            {seasonalData.predictions.length} <span className="text-xs font-bold text-slate-400">Recurring Risks</span>
          </div>
          <p className="text-[11px] text-slate-500 font-medium truncate">
            Current: <strong className="text-[#095c54]">{seasonalData.current_season || 'Active Window'}</strong>
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#e2e8f0] shadow-2xs space-y-1.5 hover:border-emerald-200 transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Market Trend Index</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-700 tracking-tight">
            NAV-W{wardNumber} <span className="text-xs font-bold text-slate-400">Stock Series</span>
          </div>
          <p className="text-[11px] text-emerald-700 font-bold truncate">
            Candlestick OHLCV Live
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#e2e8f0] shadow-2xs space-y-1.5 hover:border-rose-200 transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Chronic Hotspots</span>
            <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <RotateCcw className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 tracking-tight">
            {chronicData.total_chronic_spots} <span className="text-xs font-bold text-rose-600">Recurring Spots</span>
          </div>
          <p className="text-[11px] text-rose-600 font-bold truncate">
            {chronicData.high_reopen_spots_count} locations with repeat reopen complaints
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#e2e8f0] shadow-2xs space-y-1.5 hover:border-emerald-200 transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Star Performers</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Trophy className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 tracking-tight">
            {performersData.top_workers.length + performersData.top_communities.length} <span className="text-xs font-bold text-slate-400">Recognized</span>
          </div>
          <p className="text-[11px] text-slate-500 font-medium">
            {performersData.top_workers.length} Workers · {performersData.top_communities.length} Communities
          </p>
        </div>
      </div>

      {/* 3. Horizontal Sub-Tab Navigation (4 Sub-Tabs) */}
      <div className="bg-white p-1 rounded-2xl border border-[#e2e8f0] shadow-2xs flex flex-wrap gap-1">
        <button
          onClick={() => setActiveSubTab('seasonal')}
          className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs sm:text-sm transition ${
            activeSubTab === 'seasonal'
              ? 'bg-[#095c54] text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <CloudRain className="w-4 h-4" />
          <span>1. Seasonal Prediction</span>
          <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${activeSubTab === 'seasonal' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
            {seasonalData.predictions.length}
          </span>
        </button>

        <button
          onClick={() => setActiveSubTab('trend')}
          className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs sm:text-sm transition ${
            activeSubTab === 'trend'
              ? 'bg-[#095c54] text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>2. Trend</span>
          <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${activeSubTab === 'trend' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
            Line Chart
          </span>
        </button>

        <button
          onClick={() => setActiveSubTab('chronic')}
          className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs sm:text-sm transition ${
            activeSubTab === 'chronic'
              ? 'bg-[#095c54] text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          <span>3. Chronic Hotspots & Reopens</span>
          <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${activeSubTab === 'chronic' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
            {chronicData.total_chronic_spots}
          </span>
        </button>

        <button
          onClick={() => setActiveSubTab('performers')}
          className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs sm:text-sm transition ${
            activeSubTab === 'performers'
              ? 'bg-[#095c54] text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Award className="w-4 h-4" />
          <span>4. Star Performers</span>
          <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${activeSubTab === 'performers' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
            {performersData.top_workers.length + performersData.top_communities.length}
          </span>
        </button>
      </div>

      {/* 4. Sub-Tab 1: SEASONAL PREDICTION (INTERACTIVE SEASONS & BOUND MONTHS + COMPLAINTS TABLE + LEAFLET MAP) */}
      {activeSubTab === 'seasonal' && (
        <SeasonalPredictionView wardNumber={wardNumber} />
      )}

      {/* 5. Sub-Tab 2: TREND (RAISE & FALL TRAJECTORY GRAPH) */}
      {activeSubTab === 'trend' && (
        <ComplaintsTrendView wardNumber={wardNumber} />
      )}

      {/* 6. Sub-Tab 3: CHRONIC HOTSPOTS & REOPENS (LEAFLET MAP WITH CATEGORY-COLORED CIRCLES) */}
      {activeSubTab === 'chronic' && (
        <ChronicHotspotsMapView
          wardNumber={wardNumber}
          hotspots={chronicData.chronic_hotspots}
          onCreateCommunityProblem={handleCreateCommunityProblemFromAI}
          actionLoadingId={actionLoadingId}
        />
      )}

      {/* 7. Sub-Tab 4: STAR PERFORMERS & RECOGNITION */}
      {activeSubTab === 'performers' && (
        <div className="space-y-4">
          {/* Cohort Selector (Workers, Communities, Citizens) */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-[#e2e8f0]">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setPerformerCohort('workers')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${
                  performerCohort === 'workers'
                    ? 'bg-[#095c54] text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Workers ({performersData.top_workers.length})</span>
              </button>

              <button
                onClick={() => setPerformerCohort('communities')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${
                  performerCohort === 'communities'
                    ? 'bg-[#095c54] text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <HeartHandshake className="w-3.5 h-3.5" />
                <span>Communities ({performersData.top_communities.length})</span>
              </button>

              <button
                onClick={() => setPerformerCohort('citizens')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${
                  performerCohort === 'citizens'
                    ? 'bg-[#095c54] text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Citizens ({performersData.top_citizens.length})</span>
              </button>
            </div>

            <span className="text-[11px] text-slate-400 font-bold">
              Multi-criteria weighted scoring model
            </span>
          </div>

          {/* Workers Grid */}
          {/* Workers Compact List View */}
          {performerCohort === 'workers' && (
            <div className="bg-white rounded-2xl border border-[#e2e8f0] divide-y divide-slate-100 overflow-hidden shadow-2xs">
              {performersData.top_workers.length === 0 ? (
                <div className="p-8 text-center text-xs font-semibold text-slate-500">
                  No field workers found in Ward {wardNumber} database records.
                </div>
              ) : (
                performersData.top_workers.map((w, idx) => (
                  <div
                    key={w.worker_id}
                    className="p-3.5 sm:px-5 sm:py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-xl text-white font-black text-xs flex items-center justify-center shrink-0 ${
                          idx === 0 ? 'bg-amber-500' : idx === 1 ? 'bg-slate-500' : 'bg-[#095c54]'
                        }`}
                      >
                        #{idx + 1}
                      </span>
                      <img
                        src={w.avatar_url || 'https://images.unsplash.com/photo-1544717305-2782549b5136?auto=format&fit=crop&w=256&q=80'}
                        alt={w.full_name}
                        className="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-extrabold text-slate-900 truncate">{w.full_name}</h3>
                          <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-black">
                            {w.ai_accolade}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 font-medium truncate">
                          {w.designation} · {w.worker_code} · Ward {w.ward_number}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 sm:gap-4 shrink-0">
                      <div className="flex items-center gap-3 text-xs">
                        <div className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                          Tasks: <span className="font-black">{w.tasks_completed}/{w.tasks_assigned}</span>
                        </div>
                        <div className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                          Evidence: <span className="font-black text-emerald-700">{w.avg_truth_score_pct}%</span>
                        </div>
                        <div className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                          GPS Check-in: <span className="font-black text-teal-700">{w.geofence_match_pct}%</span>
                        </div>
                        <div className="px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[#095c54] font-black">
                          Score: {w.composite_score}/100
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPerformerAnalytics({
                              name: w.full_name,
                              subtitle: `${w.designation} · ${w.worker_code}`,
                              rank: idx + 1,
                              wardNumber: w.ward_number,
                              compositeScore: w.composite_score,
                              badge: w.ai_accolade,
                              summary: w.ai_reason,
                              breakdown: w.algorithm_breakdown
                            })
                          }
                          className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-[#095c54] hover:text-[#095c54] text-slate-700 font-black text-xs transition flex items-center gap-1.5"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          <span>View Analytics</span>
                        </button>

                        <button
                          onClick={() =>
                            handlePublishPerformerRecognition(
                              w.full_name,
                              w.designation,
                              w.ai_accolade,
                              `${w.tasks_completed}/${w.tasks_assigned} Tasks · ${w.avg_turnaround_hours}h avg`,
                              w.ai_reason
                            )
                          }
                          disabled={actionLoadingId === `recog-${w.full_name}`}
                          className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs transition shadow-xs flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                        >
                          <Trophy className="w-3.5 h-3.5" />
                          <span>{actionLoadingId === `recog-${w.full_name}` ? 'Publishing...' : 'Recognize'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Communities Compact List View */}
          {performerCohort === 'communities' && (
            <div className="bg-white rounded-2xl border border-[#e2e8f0] divide-y divide-slate-100 overflow-hidden shadow-2xs">
              {performersData.top_communities.length === 0 ? (
                <div className="p-8 text-center text-xs font-semibold text-slate-500">
                  No approved partner communities found in Ward {wardNumber} database records.
                </div>
              ) : (
                performersData.top_communities.map((c, idx) => (
                  <div
                    key={c.community_id}
                    className="p-3.5 sm:px-5 sm:py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-xl text-white font-black text-xs flex items-center justify-center shrink-0 ${
                          idx === 0 ? 'bg-amber-500' : 'bg-[#095c54]'
                        }`}
                      >
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-extrabold text-slate-900 truncate">{c.community_name}</h3>
                          <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-[#095c54] text-[10px] font-black">
                            {c.ai_accolade}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 font-medium truncate">
                          Head: <strong className="text-slate-700">{c.head_name}</strong> · Ward {c.ward_number}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 sm:gap-4 shrink-0">
                      <div className="flex items-center gap-3 text-xs">
                        <div className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                          Drives: <span className="font-black">{c.drives_completed}/{c.drives_total ?? c.drives_completed}</span>
                        </div>
                        <div className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                          Volunteers: <span className="font-black text-[#095c54]">{c.total_volunteers_attended}</span>
                        </div>
                        <div className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                          Solved: <span className="font-black text-emerald-700">{c.ward_problems_resolved}</span>
                        </div>
                        <div className="px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[#095c54] font-black">
                          Score: {c.composite_score}/100
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPerformerAnalytics({
                              name: c.community_name,
                              subtitle: `Head: ${c.head_name}`,
                              rank: idx + 1,
                              wardNumber: c.ward_number,
                              compositeScore: c.composite_score,
                              badge: c.ai_accolade,
                              summary: c.ai_reason,
                              breakdown: c.algorithm_breakdown
                            })
                          }
                          className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-[#095c54] hover:text-[#095c54] text-slate-700 font-black text-xs transition flex items-center gap-1.5"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          <span>View Analytics</span>
                        </button>

                        <button
                          onClick={() =>
                            handlePublishPerformerRecognition(
                              c.community_name,
                              `Community Organization (Head: ${c.head_name})`,
                              c.ai_accolade,
                              `${c.drives_completed} Drives · ${c.total_volunteers_attended} Volunteers`,
                              c.ai_reason
                            )
                          }
                          disabled={actionLoadingId === `recog-${c.community_name}`}
                          className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-black text-xs transition shadow-xs flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                        >
                          <Trophy className="w-3.5 h-3.5" />
                          <span>{actionLoadingId === `recog-${c.community_name}` ? 'Publishing...' : 'Recognize'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Citizens Compact List View */}
          {performerCohort === 'citizens' && (
            <div className="bg-white rounded-2xl border border-[#e2e8f0] divide-y divide-slate-100 overflow-hidden shadow-2xs">
              {performersData.top_citizens.length === 0 ? (
                <div className="p-8 text-center text-xs font-semibold text-slate-500">
                  No citizen participation or reporting activity recorded yet in Ward {wardNumber}.
                </div>
              ) : (
                performersData.top_citizens.map((cit, idx) => (
                  <div
                    key={cit.citizen_id}
                    className="p-3.5 sm:px-5 sm:py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-7 h-7 rounded-xl bg-purple-600 text-white font-black text-xs flex items-center justify-center shrink-0">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-extrabold text-slate-900 truncate">{cit.alias_display}</h3>
                          <span className="px-2 py-0.5 rounded-md bg-purple-50 border border-purple-200 text-purple-900 text-[10px] font-black">
                            {cit.ai_badge}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 font-medium truncate">
                          Ward {cit.ward_number} · Verified Civic Steward
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 sm:gap-4 shrink-0">
                      <div className="flex items-center gap-3 text-xs">
                        <div className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                          Drives: <span className="font-black">{cit.events_attended_count}</span>
                        </div>
                        <div className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                          Reports: <span className="font-black text-[#095c54]">{cit.valid_complaints_count}</span>
                        </div>
                        <div className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                          Feedback: <span className="font-black text-purple-700">{cit.feedback_given_count ?? 0}</span>
                        </div>
                        <div className="px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[#095c54] font-black">
                          Score: {cit.composite_score}/100
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPerformerAnalytics({
                              name: cit.alias_display,
                              subtitle: 'Privacy-Preserved Citizen Contributor',
                              rank: idx + 1,
                              wardNumber: cit.ward_number,
                              compositeScore: cit.composite_score,
                              badge: cit.ai_badge,
                              summary: cit.ai_reason,
                              breakdown: cit.algorithm_breakdown
                            })
                          }
                          className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-[#095c54] hover:text-[#095c54] text-slate-700 font-black text-xs transition flex items-center gap-1.5"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          <span>View Analytics</span>
                        </button>

                        <button
                          onClick={() =>
                            handlePublishPerformerRecognition(
                              cit.alias_display,
                              'Citizen Volunteer Hero',
                              cit.ai_badge,
                              `${cit.events_attended_count} Cleanliness Drives · ${cit.valid_complaints_count} Reports`,
                              cit.ai_reason
                            )
                          }
                          disabled={actionLoadingId === `recog-${cit.alias_display}`}
                          className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-black text-xs transition shadow-xs flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                        >
                          <Trophy className="w-3.5 h-3.5" />
                          <span>{actionLoadingId === `recog-${cit.alias_display}` ? 'Publishing...' : 'Award Badge'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* View Analytics Breakdown Modal (100% Dynamic Algorithm Parameters & Work Done) */}
          {selectedPerformerAnalytics && (
            <div className="fixed inset-0 z-[1000] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-black">
                        Rank #{selectedPerformerAnalytics.rank}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-black">
                        Ward {selectedPerformerAnalytics.wardNumber}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-teal-50 text-[#095c54] text-[10px] font-black">
                        {selectedPerformerAnalytics.badge}
                      </span>
                    </div>
                    <h3 className="text-lg font-black text-slate-900 mt-1.5">
                      {selectedPerformerAnalytics.name}
                    </h3>
                    <p className="text-xs text-slate-500 font-medium">{selectedPerformerAnalytics.subtitle}</p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right px-3 py-1.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                      <span className="text-2xl font-black text-[#095c54] leading-none block">
                        {selectedPerformerAnalytics.compositeScore}
                      </span>
                      <span className="text-[10px] font-black text-emerald-700 uppercase">/ 100 Score</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedPerformerAnalytics(null)}
                      className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 font-medium leading-relaxed">
                  {selectedPerformerAnalytics.summary}
                </div>

                {/* Section 1: Actual Work Done */}
                {selectedPerformerAnalytics.breakdown?.work_done_details && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-black text-slate-500 uppercase tracking-wider">
                      Recorded Work Done (Live PostgreSQL Metrics)
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {selectedPerformerAnalytics.breakdown.work_done_details.map((item, i) => (
                        <div
                          key={i}
                          className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <span className="text-xs text-slate-600 font-semibold">{item.label}</span>
                          <span className="text-xs font-black text-slate-900">{item.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Section 2: Algorithm Parameters & Weighted Calculation */}
                {selectedPerformerAnalytics.breakdown && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-black text-slate-500 uppercase tracking-wider">
                        Scoring Algorithm Parameters & Weightage
                      </h4>
                      <span className="text-[11px] font-mono text-[#095c54] bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-200">
                        {selectedPerformerAnalytics.breakdown.formula_summary}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {selectedPerformerAnalytics.breakdown.parameters.map(param => (
                        <div
                          key={param.key}
                          className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black text-slate-900">{param.label}</span>
                              <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[10px] font-black">
                                Weight: {param.weight_pct}%
                              </span>
                            </div>
                            <span className="text-xs font-black text-[#095c54]">
                              +{param.weighted_contribution} pts ({param.normalized_score}/100)
                            </span>
                          </div>

                          <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#095c54] transition-all"
                              style={{ width: `${Math.min(100, Math.max(0, param.normalized_score))}%` }}
                            />
                          </div>

                          <div className="text-[11px] text-slate-600 font-medium">
                            Measured Input: <strong className="text-slate-800">{param.raw_value_label}</strong>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSelectedPerformerAnalytics(null)}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800 transition"
                  >
                    Close Analytics
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

    </div>
  );
};
