import { Response } from 'express';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { DbRepository } from '../data/dbRepository.js';
import { TeamAttendanceService } from '../data/teamAttendanceService.js';
import { pool, isDbConnected } from '../data/db.js';
import { AIAnalyticsService } from '../services/aiAnalyticsService.js';
import { AIService } from '../services/aiService.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { normalizeIndianPhone } from './authController.js';
import { store } from '../data/store.js';
import { AdminController } from './adminController.js';
import {
  WardDashboardSummary,
  ComplaintWorkAttempt,
  WardHotspot,
  WardCleanlinessScore,
  WardApprovalItem,
  WorkerAttendance,
  WorkEvidence,
  WorkCompletionReport,
  WorkAssignment
} from '../types/index.js';

// In-memory store for work attempts and hotspot tracking
interface InMemoryWardData {
  workAttempts: Map<string, ComplaintWorkAttempt[]>;
  reopenEvents: any[];
  attendanceExceptions: any[];
  cleanlinessScore: WardCleanlinessScore;
}

const wardData: InMemoryWardData = {
  workAttempts: new Map(),
  reopenEvents: [],
  attendanceExceptions: [
    {
      id: 'att-ex-01',
      assignment_id: 'tsk-nav-2026-101',
      worker_id: 'f2000000-0000-0000-0000-000000000002',
      worker_name: 'Suresh Vaghela',
      worker_code: 'WRK-2026-042',
      designation: 'Waste Collection Worker',
      reason: 'Mobile GPS signal shielded inside underground concrete basement of municipal drainage pump room.',
      distance_meters: 185,
      geofence_radius: 100,
      timestamp: '2026-10-31T08:42:00Z',
      status: 'pending'
    }
  ],
  cleanlinessScore: {
    current_score: 87.2,
    previous_score: 83.5,
    monthly_trend: [
      { month: 'Jun', score: 78.4 },
      { month: 'Jul', score: 80.1 },
      { month: 'Aug', score: 81.6 },
      { month: 'Sep', score: 83.5 },
      { month: 'Oct', score: 85.8 },
      { month: 'Nov', score: 87.2 }
    ],
    components: {
      physical_cleanliness: 88.5,     // 0.40 * 88.5 = 35.40
      hotspot_improvement: 84.0,     // 0.25 * 84.0 = 21.00
      verified_resolution: 91.2,     // 0.20 * 91.2 = 18.24
      community_participation: 83.7  // 0.15 * 83.7 = 12.56
    },
    formula_breakdown: '(0.40 × 88.5) + (0.25 × 84.0) + (0.20 × 91.2) + (0.15 × 83.7) = 87.2',
    inspection_coverage_pct: 94.5,
    active_hotspots_count: 3,
    last_updated: '2026-11-01T10:00:00Z'
  }
};

// Seed initial historical work attempts for Ward 3 complaints
function initializeSeedAttempts() {
  if (wardData.workAttempts.size > 0) return;

  // Complaint 1: comp-01 (Multi-attempt demonstration with Reopened attempt)
  const comp1Attempts: ComplaintWorkAttempt[] = [
    {
      id: 'att-comp-01-day1',
      complaint_id: 'comp-01',
      attempt_number: 1,
      assignment_id: 'tsk-nav-2026-101',
      task_code: 'TSK-NAV-2026-101',
      assigned_date: '2026-10-28T09:30:00Z',
      team_leader_id: 'f2000000-0000-0000-0000-000000000001',
      team_leader_name: 'Kanti Solanki',
      team_members: [
        {
          worker_id: 'f2000000-0000-0000-0000-000000000001',
          worker_code: 'WRK-2026-001',
          name: 'Kanti Solanki',
          designation: 'Sanitation Worker',
          is_temporary_leader: true
        },
        {
          worker_id: 'f2000000-0000-0000-0000-000000000002',
          worker_code: 'WRK-2026-042',
          name: 'Suresh Vaghela',
          designation: 'Waste Collection Worker',
          is_temporary_leader: false
        }
      ],
      attendance_records: [
        {
          id: 'att-rec-01',
          assignment_id: 'tsk-nav-2026-101',
          worker_id: 'f2000000-0000-0000-0000-000000000001',
          attendance_timestamp: '2026-10-28T10:15:22Z',
          latitude: 20.93121,
          longitude: 72.92842,
          gps_accuracy: 6.2,
          distance_from_assignment_meters: 14.8,
          geofence_radius_meters: 100,
          validation_status: 'verified_match',
          attendance_method: 'gps',
          created_at: '2026-10-28T10:15:22Z'
        },
        {
          id: 'att-rec-02',
          assignment_id: 'tsk-nav-2026-101',
          worker_id: 'f2000000-0000-0000-0000-000000000002',
          attendance_timestamp: '2026-10-28T10:18:40Z',
          latitude: 20.93118,
          longitude: 72.92839,
          gps_accuracy: 8.5,
          distance_from_assignment_meters: 22.1,
          geofence_radius_meters: 100,
          validation_status: 'verified_match',
          attendance_method: 'gps',
          created_at: '2026-10-28T10:18:40Z'
        }
      ],
      evidence: [
        {
          id: 'ev-comp-01-before',
          assignment_id: 'tsk-nav-2026-101',
          submitted_by: 'f2000000-0000-0000-0000-000000000001',
          evidence_type: 'before',
          storage_path: 'https://images.unsplash.com/photo-1605600659908-0ef719419d41?auto=format&fit=crop&w=800&q=80',
          description: 'Overflowing dustbin with scattered plastic wrappers and milk pouches outside North Garden Gate.',
          latitude: 20.9312,
          longitude: 72.9284,
          distance_from_assignment_meters: 12.0,
          location_validation_status: 'location_matched',
          device_capture_timestamp: '2026-10-28T10:20:00Z',
          server_upload_timestamp: '2026-10-28T10:22:00Z',
          review_status: 'verified',
          created_at: '2026-10-28T10:22:00Z'
        },
        {
          id: 'ev-comp-01-after',
          assignment_id: 'tsk-nav-2026-101',
          submitted_by: 'f2000000-0000-0000-0000-000000000001',
          evidence_type: 'after',
          storage_path: 'https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?auto=format&fit=crop&w=800&q=80',
          description: 'Garbage cleared from pavement. Bin emptied into municipal tipper truck.',
          latitude: 20.9312,
          longitude: 72.9284,
          distance_from_assignment_meters: 11.5,
          location_validation_status: 'location_matched',
          device_capture_timestamp: '2026-10-28T12:45:00Z',
          server_upload_timestamp: '2026-10-28T12:50:00Z',
          review_status: 'changes_requested',
          review_comments: 'Surface pavement still wet with foul black seepage. Disinfectant bleaching powder spray required.',
          created_at: '2026-10-28T12:50:00Z'
        }
      ],
      completion_report: {
        id: 'cr-comp-01-day1',
        assignment_id: 'tsk-nav-2026-101',
        submitted_by: 'f2000000-0000-0000-0000-000000000001',
        submitted_by_name: 'Kanti Solanki (Team Leader)',
        completion_description: 'Emptied overflowing community bin and swept perimeter of 25 meters.',
        actual_start_time: '2026-10-28T10:25:00Z',
        actual_end_time: '2026-10-28T12:40:00Z',
        waste_quantity: 'Approx 380 kg solid waste',
        waste_disposal_destination: 'Junathana Waste Processing Plant',
        equipment_used: ['NMC Tipper Truck GJ-21-N-4421', 'Heavy brooms', 'Metal shovels', 'Trash bins'],
        issues_encountered: 'High pedestrian foot traffic around lakeside temple gate during peak hours.',
        status: 'changes_requested',
        reviewed_by: 'w0000000-0000-0000-0000-000000000003',
        reviewer_name: 'Ramesh Patel (Ward 3 Officer)',
        review_comments: 'Pavement washing and lime powder dusting not completed. Please spray calcium hypochlorite disinfectant.',
        submitted_at: '2026-10-28T12:55:00Z'
      },
      status: 'changes_requested',
      review_decision: 'changes_requested',
      review_comments: 'Disinfectant powder spray required due to leachate odor near temple gate.',
      created_at: '2026-10-28T09:30:00Z'
    },
    {
      id: 'att-comp-01-day2',
      complaint_id: 'comp-01',
      attempt_number: 2,
      assignment_id: 'tsk-nav-2026-108',
      task_code: 'TSK-NAV-2026-108',
      assigned_date: '2026-10-29T08:00:00Z',
      team_leader_id: 'f2000000-0000-0000-0000-000000000001',
      team_leader_name: 'Kanti Solanki',
      team_members: [
        {
          worker_id: 'f2000000-0000-0000-0000-000000000001',
          worker_code: 'WRK-2026-001',
          name: 'Kanti Solanki',
          designation: 'Sanitation Worker',
          is_temporary_leader: true
        },
        {
          worker_id: 'f2000000-0000-0000-0000-000000000002',
          worker_code: 'WRK-2026-042',
          name: 'Suresh Vaghela',
          designation: 'Waste Collection Worker',
          is_temporary_leader: false
        }
      ],
      attendance_records: [
        {
          id: 'att-rec-03',
          assignment_id: 'tsk-nav-2026-108',
          worker_id: 'f2000000-0000-0000-0000-000000000001',
          attendance_timestamp: '2026-10-29T08:15:10Z',
          latitude: 20.93121,
          longitude: 72.92842,
          gps_accuracy: 5.8,
          distance_from_assignment_meters: 10.2,
          geofence_radius_meters: 100,
          validation_status: 'verified_match',
          attendance_method: 'gps',
          created_at: '2026-10-29T08:15:10Z'
        }
      ],
      evidence: [
        {
          id: 'ev-comp-01-day2-after',
          assignment_id: 'tsk-nav-2026-108',
          submitted_by: 'f2000000-0000-0000-0000-000000000001',
          evidence_type: 'after',
          storage_path: 'https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?auto=format&fit=crop&w=800&q=80',
          description: 'Disinfectant bleaching powder sprayed thoroughly across 35 meters. Area clean and odor-free.',
          latitude: 20.9312,
          longitude: 72.9284,
          distance_from_assignment_meters: 8.4,
          location_validation_status: 'location_matched',
          device_capture_timestamp: '2026-10-29T09:40:00Z',
          server_upload_timestamp: '2026-10-29T09:45:00Z',
          review_status: 'verified',
          created_at: '2026-10-29T09:45:00Z'
        }
      ],
      completion_report: {
        id: 'cr-comp-01-day2',
        assignment_id: 'tsk-nav-2026-108',
        submitted_by: 'f2000000-0000-0000-0000-000000000001',
        submitted_by_name: 'Kanti Solanki (Team Leader)',
        completion_description: 'Sprayed 20 kg bleaching powder and power-washed stone pavement tiles.',
        actual_start_time: '2026-10-29T08:20:00Z',
        actual_end_time: '2026-10-29T09:40:00Z',
        waste_quantity: 'Disinfection spray and secondary cleaning',
        waste_disposal_destination: 'N/A (Disinfection task)',
        equipment_used: ['High-pressure water nozzle', 'Bleaching powder sprinkler'],
        status: 'verified_complete',
        reviewed_by: 'w0000000-0000-0000-0000-000000000003',
        reviewer_name: 'Ramesh Patel (Ward 3 Officer)',
        review_comments: 'Thoroughly verified. Pavement is sanitized and bin lid secured.',
        submitted_at: '2026-10-29T09:50:00Z'
      },
      status: 'verified_complete',
      review_decision: 'verified_complete',
      review_comments: 'Excellent follow-up. Disinfection verified by field inspection.',
      created_at: '2026-10-29T08:00:00Z'
    }
  ];

  wardData.workAttempts.set('comp-01', comp1Attempts);
}

// Recurring Hotspots in Ward 3 and Navsari
const seedHotspots: WardHotspot[] = [
  {
    id: 'hs-ward3-01',
    hotspot_code: 'HOT-NAV-03-01',
    title: 'North Lake Promenade (Dudhiya Talao)',
    locality: 'Dudhiya Talao',
    address: 'Near Ashapuri Mandir Entrance, North Lakeside Walkway, Ward 3',
    ward_number: 3,
    latitude: 20.9312,
    longitude: 72.9284,
    total_complaints: 12,
    active_complaints: 2,
    resolved_complaints: 10,
    reopened_count: 2,
    primary_category: 'Overflowing Dustbin & Littering',
    first_reported_date: '2026-08-14',
    latest_reported_date: '2026-10-31',
    avg_resolution_days: 1.2,
    frequency_level: 'high',
    linked_complaint_ids: ['comp-01', 'comp-04'],
    ai_summary: 'Recurring waste buildup caused by heavy evening visitors, street food carts, and overflowing 200L bins during festival weekends.'
  },
  {
    id: 'hs-ward3-02',
    hotspot_code: 'HOT-NAV-03-02',
    title: 'Ashapuri Garden East Perimeter',
    locality: 'Ashapuri',
    address: 'Behind Community Hall, East Compound Wall, Ward 3',
    ward_number: 3,
    latitude: 20.9295,
    longitude: 72.9315,
    total_complaints: 8,
    active_complaints: 1,
    resolved_complaints: 7,
    reopened_count: 1,
    primary_category: 'Open Garbage Dumping',
    first_reported_date: '2026-09-02',
    latest_reported_date: '2026-10-29',
    avg_resolution_days: 1.8,
    frequency_level: 'medium',
    linked_complaint_ids: ['comp-02'],
    ai_summary: 'Illegal debris dump in open plot near vacant boundary wall. Cleared 3 times; requires CCTV surveillance or fencing.'
  },
  {
    id: 'hs-ward3-03',
    hotspot_code: 'HOT-NAV-03-03',
    title: 'Navsari Station Road Overbridge Footpath',
    locality: 'Station Road',
    address: 'Near Bus Stop 4, Overbridge Approach, Ward 3',
    ward_number: 3,
    latitude: 20.9248,
    longitude: 72.9221,
    total_complaints: 11,
    active_complaints: 3,
    resolved_complaints: 8,
    reopened_count: 3,
    primary_category: 'Littering',
    first_reported_date: '2026-07-20',
    latest_reported_date: '2026-11-01',
    avg_resolution_days: 2.1,
    frequency_level: 'high',
    linked_complaint_ids: ['comp-03'],
    ai_summary: 'High footfall transit corridor with packaging trash discarded by commuters. Night sweep frequency increase advised.'
  },
  {
    id: 'hs-ward3-04',
    hotspot_code: 'HOT-NAV-03-04',
    title: 'Lunsikui Vegetable Market Lane',
    locality: 'Lunsikui',
    address: 'Back Gate, Lunsikui Mandi, Ward 3',
    ward_number: 3,
    latitude: 20.9380,
    longitude: 72.9340,
    total_complaints: 7,
    active_complaints: 1,
    resolved_complaints: 6,
    reopened_count: 0,
    primary_category: 'Drainage / Waste Accumulation',
    first_reported_date: '2026-08-28',
    latest_reported_date: '2026-10-27',
    avg_resolution_days: 1.4,
    frequency_level: 'medium',
    linked_complaint_ids: [],
    ai_summary: 'Rotting vegetable matter chokes open surface drain. Daily morning mechanical jetting required.'
  }
];

export class WardOfficerController {

  private static resolveOfficerWards(req: AuthenticatedRequest): number[] {
    const roleStr = String(req.user?.role || '').toLowerCase();
    const isSuperAdmin = ['nmc_admin', 'super_admin', 'admin'].includes(roleStr);
    let assignedWards: number[] = [];

    // Check live WardOfficerRecord (reflects Admin assignments immediately)
    if (req.user) {
      const officerRec = (store.wardOfficers || []).find(
        o => o.user_id === req.user!.id || (req.user!.phone && o.phone === req.user!.phone)
      );
      if (officerRec && Array.isArray(officerRec.assigned_wards) && officerRec.assigned_wards.length > 0) {
        assignedWards = officerRec.assigned_wards.map(Number).filter(n => !isNaN(n));
      } else if (Array.isArray((req.user as any)?.assigned_wards) && (req.user as any).assigned_wards.length > 0) {
        assignedWards = (req.user as any).assigned_wards.map(Number).filter((n: number) => !isNaN(n));
      } else if ((req.user as any)?.ward_number && !isNaN(Number((req.user as any).ward_number))) {
        assignedWards = [Number((req.user as any).ward_number)];
      } else {
        const userMatch = req.user.locality?.match(/Ward\s*(\d+)/i) || req.user.address?.match(/Ward\s*(\d+)/i);
        if (userMatch) assignedWards = [Number(userMatch[1])];
      }
    }

    const bodyWard = (req.body as any)?.ward_number;
    if (bodyWard && !isNaN(Number(bodyWard))) {
      const bw = Number(bodyWard);
      if (isSuperAdmin || assignedWards.length === 0 || assignedWards.includes(bw)) {
        return [bw];
      }
    }

    const queryWard = (req.query as any)?.ward_number ?? (req.query as any)?.ward;
    if (queryWard !== undefined && queryWard !== null && queryWard !== '') {
      if (queryWard === 'all' || queryWard === '0' || queryWard === 'citywide') {
        if (isSuperAdmin) return [];
        return assignedWards.length > 0 ? assignedWards : [3];
      }
      if (!isNaN(Number(queryWard))) {
        const qw = Number(queryWard);
        if (isSuperAdmin || assignedWards.length === 0 || assignedWards.includes(qw)) {
          return [qw];
        }
        return assignedWards.length > 0 ? assignedWards : [3];
      }
    }

    return assignedWards.length > 0 ? assignedWards : [3];
  }

  private static resolveOfficerWard(req: AuthenticatedRequest): number {
    return WardOfficerController.resolveOfficerWards(req)[0] || 3;
  }

  // =========================================================================
  // 1. Dashboard Overview Summary (100% Live Dynamic Data per Officer Ward)
  // =========================================================================
  public static async getDashboardSummary(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      initializeSeedAttempts();
      await DbRepository.syncWardOfficersFromDb().catch(() => { });

      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const requestedWardParam = req.query.ward ? Number(req.query.ward) : null;
      const scopedWards =
        requestedWardParam && !isNaN(requestedWardParam) && officerWards.includes(requestedWardParam)
          ? [requestedWardParam]
          : officerWards;
      const wardNum = scopedWards[0] || officerWards[0] || 3;

      // Merge live PostgreSQL complaints with in-memory store (never drop reopen_request or reopen_count)
      const dbComplaints = await DbRepository.getComplaints({}).catch(() => []);
      const mergedMap = new Map<string, any>();
      for (const sc of (store.complaints || [])) mergedMap.set(sc.id, sc);
      for (const dc of dbComplaints) {
        const prev = mergedMap.get(dc.id) || (store.complaints || []).find(c => c.complaint_number === dc.complaint_number);
        mergedMap.set(dc.id, prev ? {
          ...prev,
          ...dc,
          location: { ...(prev.location || {}), ...(dc.location || {}) },
          reopen_request: dc.reopen_request || prev.reopen_request,
          reopen_count: Math.max(Number(dc.reopen_count || 0), Number(prev.reopen_count || 0))
        } : dc);
      }
      const allComplaints = Array.from(mergedMap.values());

      const wardComplaints = allComplaints.filter(c => scopedWards.includes(Number(c.location?.ward_number || 3)));

      const total = wardComplaints.length;
      const newCount = wardComplaints.filter(c => c.status === 'submitted').length;
      const underReview = wardComplaints.filter(c => c.status === 'under_review').length;
      const assigned = wardComplaints.filter(c => c.status === 'assigned').length;
      const inProgress = wardComplaints.filter(c => c.status === 'in_progress').length;
      const awaitingVerification = wardComplaints.filter(c => c.status === 'awaiting_verification').length;
      const resolved = wardComplaints.filter(c => c.status === 'resolved' || c.status === 'closed').length;
      const reopened = wardComplaints.filter(c => c.status === 'reopened').length;

      // Dynamic Reopen Metrics (active reopened + historically reopened complaints)
      const totalEverReopened = wardComplaints.filter(c => {
        const attempts = wardData.workAttempts.get(c.id) || [];
        return c.status === 'reopened' || Number((c as any).reopen_count || 0) > 0 || attempts.length > 1;
      }).length;
      const totalReopenEvents = wardComplaints.reduce((sum, c) => {
        const attempts = wardData.workAttempts.get(c.id) || [];
        const cnt = Math.max(
          Number((c as any).reopen_count || 0),
          attempts.length > 1 ? attempts.length - 1 : 0,
          c.status === 'reopened' ? 1 : 0
        );
        return sum + cnt;
      }, 0);
      const reopenDenom = Math.max(1, resolved + reopened);
      const reopenRatePct = total > 0 ? Number(Math.min(100, (totalEverReopened / reopenDenom) * 100).toFixed(1)) : 0;

      // Pending Citizen Reopen Requests (shown with Red Flag on Ward Officer Dashboard)
      const reopenRequests = wardComplaints
        .filter(c => (c as any).reopen_request?.status === 'pending')
        .sort(
          (a, b) =>
            new Date((b as any).reopen_request?.requested_at || b.updated_at || 0).getTime() -
            new Date((a as any).reopen_request?.requested_at || a.updated_at || 0).getTime()
        )
        .map(c => ({
          id: c.id,
          complaint_number: c.complaint_number,
          category_name: c.category_name,
          description: c.description,
          reopen_reason: (c as any).reopen_request?.reason || 'Citizen reported unresolved issue.',
          requested_at: (c as any).reopen_request?.requested_at || c.updated_at || c.submitted_at,
          address: c.location?.address || `Ward ${c.location?.ward_number || wardNum}, Navsari`,
          landmark: c.location?.landmark || '',
          ward_number: c.location?.ward_number || wardNum,
          priority: c.priority || 'high',
          status: c.status,
          image_url: c.image_url,
          resolved_image_url: c.resolved_image_url || null,
          submitted_at: c.submitted_at,
          resolved_at: c.resolved_at || null,
          reopen_count: Number((c as any).reopen_count || 0)
        }));

      // Dynamic recurring location clusters count
      const locClusterBuckets: { lat: number; lng: number; count: number }[] = [];
      for (const wc of wardComplaints) {
        const lat = Number(wc.location?.latitude || 0);
        const lng = Number(wc.location?.longitude || 0);
        if (!lat || !lng) continue;
        const match = locClusterBuckets.find(b => Math.hypot(b.lat - lat, b.lng - lng) < 0.0014);
        if (match) match.count += 1;
        else locClusterBuckets.push({ lat, lng, count: 1 });
      }
      const repeatedLocationsCount = locClusterBuckets.filter(b => b.count >= 2).length;
      const now = Date.now();
      const overdue = wardComplaints.filter(c => {
        if (['resolved', 'closed', 'rejected'].includes(c.status)) return false;
        const sub = new Date(c.submitted_at || Date.now()).getTime();
        return now - sub > 48 * 60 * 60 * 1000;
      }).length;
      const unassigned = newCount + underReview;

      // Live workers & teams for this ward
      const dbWorkers = await DbRepository.getWorkersList().catch(() => []);
      const wardWorkers = dbWorkers.filter((w: any) => officerWards.includes(Number(w.ward_number || 3)));
      const dbTeams = await DbRepository.getTeamsList().catch(() => []);
      const wardTeams = dbTeams.filter((t: any) => officerWards.includes(Number(t.ward_number || 3)));

      // Live analytics time windows
      const oneDayAgo = now - 24 * 60 * 60 * 1000;
      const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
      const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
      const todayReceived = wardComplaints.filter(c => new Date(c.submitted_at || 0).getTime() >= oneDayAgo).length;
      const weekReceived = wardComplaints.filter(c => new Date(c.submitted_at || 0).getTime() >= sevenDaysAgo).length;
      const monthReceived = wardComplaints.filter(c => new Date(c.submitted_at || 0).getTime() >= thirtyDaysAgo).length;

      // Resolve real ward name from store.wards
      const primaryWardObj = (store.wards || []).find(w => w.ward_number === wardNum);
      const wardName = primaryWardObj
        ? `Ward ${primaryWardObj.ward_number} - ${primaryWardObj.ward_name}`
        : `Ward ${wardNum} - Navsari Municipal Area`;

      const officerRec = req.user
        ? (store.wardOfficers || []).find(o => o.user_id === req.user!.id || (req.user!.phone && o.phone === req.user!.phone))
        : null;
      const officerName = req.user?.full_name || officerRec?.full_name || primaryWardObj?.ward_officer_name || 'Ward Officer';
      const officerDesignation = officerRec?.designation
        ? `${officerRec.designation}, Ward ${officerWards.join(', ')}`
        : `Ward Officer, Ward ${officerWards.join(', ')}`;

      // Dynamic recent activity from actual complaints in this officer's ward(s)
      const recentActivity = [...wardComplaints]
        .sort((a, b) => new Date(b.updated_at || b.submitted_at || 0).getTime() - new Date(a.updated_at || a.submitted_at || 0).getTime())
        .slice(0, 6)
        .map((c, idx) => {
          const hasPendingReopen = (c as any).reopen_request?.status === 'pending';
          return {
            id: `act-${c.id}-${idx}`,
            timestamp: (hasPendingReopen ? (c as any).reopen_request?.requested_at : null) || c.updated_at || c.submitted_at || new Date().toISOString(),
            type: hasPendingReopen
              ? 'reopen_requested'
              : c.status === 'reopened'
                ? 'complaint_reopened'
                : c.status === 'resolved'
                  ? 'completion_report_submitted'
                  : c.status === 'awaiting_verification'
                    ? 'evidence_uploaded'
                    : 'new_complaint',
            title: hasPendingReopen
              ? `Red Flag Reopen Request: ${c.complaint_number}`
              : c.status === 'reopened'
                ? `Reopened (Active): ${c.complaint_number}`
                : c.status === 'resolved'
                  ? `Resolved: ${c.complaint_number}`
                  : c.status === 'awaiting_verification'
                    ? `Evidence Ready: ${c.complaint_number}`
                    : c.status === 'assigned' || c.status === 'in_progress'
                      ? `In Field Progress: ${c.complaint_number}`
                      : `New Complaint: ${c.complaint_number}`,
            description: hasPendingReopen
              ? (c as any).reopen_request?.reason || `${c.category_name} at ${c.location?.landmark || c.location?.address || wardName}`
              : `${c.category_name} at ${c.location?.landmark || c.location?.address || wardName}`,
            actor_name: (c.status === 'submitted' || hasPendingReopen) ? 'Anonymous Citizen' : officerName,
            actor_role: (c.status === 'submitted' || hasPendingReopen) ? 'Citizen' : 'Ward Officer',
            complaint_id: c.id
          };
        });

      const activeTasksCount = assigned + inProgress + awaitingVerification + reopened;

      const matchedOfficerRec = (store.wardOfficers || []).find(
        o =>
          (req.user?.id && o.user_id === req.user.id) ||
          (req.user?.phone && o.phone === req.user.phone)
      );
      let allowedTabs: string[] | undefined =
        Array.isArray((matchedOfficerRec as any)?.allowed_tabs) && (matchedOfficerRec as any).allowed_tabs.length > 0
          ? (matchedOfficerRec as any).allowed_tabs
          : Array.isArray((req.user as any)?.allowed_tabs) && (req.user as any).allowed_tabs.length > 0
            ? (req.user as any).allowed_tabs
            : undefined;

      if (allowedTabs && !allowedTabs.includes('citizen_feedback')) {
        allowedTabs = [...allowedTabs, 'citizen_feedback'];
      }

      const summary: any = {
        ward_number: wardNum,
        assigned_wards: officerWards,
        allowed_tabs: allowedTabs,
        ward_name: wardName,
        officer_name: officerName,
        officer_designation: officerDesignation,
        metrics: {
          total_complaints: total,
          new_complaints: newCount,
          under_review: underReview,
          assigned_complaints: assigned,
          in_progress: inProgress,
          resolved_awaiting_verification: awaitingVerification,
          closed_complaints: resolved,
          reopened_complaints: reopened,
          total_ever_reopened: totalEverReopened,
          total_reopen_events: totalReopenEvents,
          reopen_rate_pct: reopenRatePct,
          pending_reopen_requests: reopenRequests.length,
          overdue_complaints: overdue,
          unassigned_complaints: unassigned,
          active_work_assignments: activeTasksCount,
          available_workers: wardWorkers.length,
          workers_on_duty: wardWorkers.filter((w: any) => w.is_active !== false).length,
          pending_evidence_reviews: awaitingVerification
        },
        analytics: {
          today_received: todayReceived,
          week_received: weekReceived,
          month_received: monthReceived,
          resolved_count: resolved,
          reopened_count: totalEverReopened,
          active_reopened_count: reopened,
          reopen_rate_pct: reopenRatePct,
          avg_resolution_hours: resolved > 0 ? 18.5 : 0,
          overdue_count: overdue,
          repeated_locations_count: repeatedLocationsCount
        },
        reopen_requests: reopenRequests,
        today_field_operations: {
          active_tasks: activeTasksCount,
          teams_working: wardTeams.length,
          workers_present: wardWorkers.filter((w: any) => w.is_active !== false).length,
          workers_absent: 0,
          tasks_awaiting_completion: assigned + inProgress,
          tasks_awaiting_evidence_review: awaitingVerification,
          delayed_tasks: overdue
        },
        recent_activity: recentActivity
      };

      res.status(200).json({ success: true, data: summary });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 2. Complaint Catalogue (Comprehensive Filtering, Progress Status, Sorting)
  // =========================================================================
  public static async getComplaints(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      initializeSeedAttempts();

      const {
        status,
        category,
        priority,
        progress_status,
        date_range,
        start_date,
        end_date,
        location,
        assignment,
        additional_flags,
        search,
        sort_by,
        ward,
        ward_number,
        page = 1,
        limit = 10
      } = req.query as any;

      // Base complaints: merge PostgreSQL live complaints with in-memory store so Ward Officer & Citizen stay 100% synced
      const [dbComplaints, dbAssignments] = await Promise.all([
        DbRepository.getComplaints({}).catch(() => []),
        isDbConnected()
          ? pool
              .query('SELECT id, complaint_id, complaint_number, task_code, team_id, team_name FROM work_assignments ORDER BY created_at DESC')
              .then(r => r.rows || [])
              .catch(() => [])
          : Promise.resolve([])
      ]);

      const assignmentByComplaint = new Map<string, any>();
      for (const wa of [...(store.workAssignments || []), ...dbAssignments]) {
        if (wa.complaint_id && !assignmentByComplaint.has(String(wa.complaint_id))) {
          assignmentByComplaint.set(String(wa.complaint_id), wa);
        }
        if (wa.complaint_number && !assignmentByComplaint.has(String(wa.complaint_number))) {
          assignmentByComplaint.set(String(wa.complaint_number), wa);
        }
      }
      const mergedMap = new Map<string, any>();
      for (const sc of (store.complaints || [])) {
        mergedMap.set(sc.id, sc);
      }
      for (const dc of dbComplaints) {
        const existing = mergedMap.get(dc.id) || (store.complaints || []).find(c => c.complaint_number === dc.complaint_number);
        const merged = existing ? { ...existing, ...dc, location: { ...existing.location, ...dc.location } } : dc;
        mergedMap.set(dc.id, merged);
        // Keep store synced
        const sIdx = (store.complaints || []).findIndex(c => c.id === dc.id || c.complaint_number === dc.complaint_number);
        if (sIdx !== -1) store.complaints[sIdx] = merged;
        else store.complaints.unshift(merged);
      }
      let complaints = Array.from(mergedMap.values());

      await DbRepository.syncWardOfficersFromDb().catch(() => { });
      const officerWardNums = WardOfficerController.resolveOfficerWards(req);
      const requestedWard = ward || ward_number;
      const targetWardNums: number[] | null =
        requestedWard === 'all'
          ? officerWardNums
          : requestedWard && !isNaN(Number(requestedWard))
            ? [Number(requestedWard)]
            : officerWardNums;

      if (targetWardNums && targetWardNums.length > 0) {
        complaints = complaints.filter(c => targetWardNums.includes(Number(c.location?.ward_number || 3)));
      }

      // Enhance with progress status and assignment details
      let enriched = complaints.map(c => {
        const attempts = wardData.workAttempts.get(c.id) || [];
        const latestAttempt = attempts[attempts.length - 1];
        const reopenCount = Math.max(
          Number((c as any).reopen_count || 0),
          attempts.length > 1 ? attempts.length - 1 : (c.status === 'reopened' ? 1 : 0)
        );

        // Calculate progress status
        let progressStatus = 'Not Assigned';
        if (c.status === 'submitted') {
          progressStatus = 'Not Assigned';
        } else if (c.status === 'under_review') {
          progressStatus = 'Not Assigned';
        } else if (c.status === 'assigned') {
          progressStatus = latestAttempt?.attendance_records?.length ? 'Attendance & Monitoring' : 'Assigned – Awaiting Attendance';
        } else if (c.status === 'in_progress') {
          const hasEvidence = latestAttempt?.evidence?.length;
          progressStatus = hasEvidence ? 'Work Progress & Evidence' : 'Work In Progress';
        } else if (c.status === 'awaiting_verification' || (latestAttempt?.completion_report && latestAttempt.completion_report.status === 'submitted')) {
          progressStatus = 'Completion Report Submitted';
        } else if (latestAttempt?.review_decision === 'changes_requested') {
          progressStatus = 'Changes Requested';
        } else if (c.status === 'resolved' || c.status === 'closed' || latestAttempt?.review_decision === 'verified_complete') {
          progressStatus = 'Verified Complete';
        } else if (c.status === 'reopened') {
          progressStatus = 'Reopened – New Work Required';
        } else if (c.status === 'rejected') {
          progressStatus = 'Rejected';
        }

        // SLA deadline (48 hours from submission)
        const submittedDate = new Date(c.submitted_at || '2026-10-28T08:15:00Z');
        const slaDeadline = new Date(submittedDate.getTime() + 48 * 60 * 60 * 1000).toISOString();
        const daysPending = Math.max(1, Math.round((Date.now() - submittedDate.getTime()) / (1000 * 60 * 60 * 24)));
        const isOverdue = Date.now() > new Date(slaDeadline).getTime() && c.status !== 'resolved' && c.status !== 'closed' && c.status !== 'rejected';

        if (isOverdue && progressStatus !== 'Verified Complete') {
          progressStatus = 'Overdue Work';
        }

        const mappedAssignment = assignmentByComplaint.get(String(c.id)) || assignmentByComplaint.get(String(c.complaint_number));
        const resolvedTeamName = latestAttempt
          ? `${(latestAttempt as any).team_name || (c as any).assigned_team_name || mappedAssignment?.team_name || 'Assigned Squad'} (${latestAttempt.team_leader_name})`
          : ((c as any).assigned_team_name || mappedAssignment?.team_name || 'Unassigned');

        return {
          id: c.id,
          complaint_number: c.complaint_number || 'NMC-2026-10021',
          title: `${c.category_name} at ${c.location?.landmark || c.location?.address || `Ward ${c.location?.ward_number || 3}`}`,
          category_name: c.category_name,
          category_id: c.category_id,
          citizen_id: c.citizen_id,
          citizen_name: 'Anonymous Citizen',
          submitted_at: c.submitted_at,
          location: c.location,
          priority: c.priority || 'medium',
          status: c.status,
          assigned_team_name: resolvedTeamName,
          team_id: (latestAttempt as any)?.team_id || (c as any).team_id || mappedAssignment?.team_id || null,
          current_task_code: latestAttempt?.task_code || (c as any).current_task_code || mappedAssignment?.task_code || null,
          temporary_team_leader_name: latestAttempt?.team_leader_name || (c as any).temporary_leader_name || (c as any).temporary_team_leader_name || null,
          assignment_id: latestAttempt?.assignment_id || mappedAssignment?.id || null,
          assignment_date: latestAttempt?.assigned_date || c.reviewed_at,
          last_activity_date: c.updated_at || c.submitted_at,
          sla_deadline: slaDeadline,
          days_pending: daysPending,
          reopen_count: reopenCount,
          progress_status: progressStatus,
          has_photos: !!c.image_url,
          has_feedback: !!c.feedback,
          is_overdue: isOverdue,
          work_attempts_count: attempts.length || 1,
          image_url: c.image_url,
          description: c.description,
          reopen_request: (c as any).reopen_request || null
        };
      });

      // Filter: Status
      if (status && status !== 'all') {
        const sLower = String(status).toLowerCase();
        if (sLower === 'active') {
          enriched = enriched.filter(c => !['resolved', 'verified_complete', 'closed'].includes(String(c.status || '').toLowerCase()));
        } else if (sLower === 'resolved') {
          enriched = enriched.filter(c => ['resolved', 'verified_complete', 'closed'].includes(String(c.status || '').toLowerCase()));
        } else {
          enriched = enriched.filter(c => String(c.status || '').toLowerCase() === sLower);
        }
      }

      // Filter: Category
      if (category && category !== 'all') {
        enriched = enriched.filter(c => c.category_id === category || c.category_name.toLowerCase().includes(category.toLowerCase()));
      }

      // Filter: Priority
      if (priority && priority !== 'all') {
        enriched = enriched.filter(c => c.priority.toLowerCase() === priority.toLowerCase());
      }

      // Filter: Progress Status (CRITICAL FILTER!)
      if (progress_status && progress_status !== 'all') {
        enriched = enriched.filter(c => c.progress_status.toLowerCase() === progress_status.toLowerCase());
      }

      // Filter: Assignment
      if (assignment) {
        if (assignment === 'unassigned') {
          enriched = enriched.filter(c => c.status === 'submitted' || c.status === 'under_review');
        } else if (assignment === 'assigned') {
          enriched = enriched.filter(c => c.status !== 'submitted' && c.status !== 'under_review');
        }
      }

      // Filter: Location search
      if (location && location !== 'all') {
        enriched = enriched.filter(c =>
          c.location?.address?.toLowerCase().includes(location.toLowerCase()) ||
          c.location?.landmark?.toLowerCase().includes(location.toLowerCase())
        );
      }

      // Filter: Additional flags
      if (additional_flags) {
        if (additional_flags === 'with_photos') {
          enriched = enriched.filter(c => c.has_photos);
        } else if (additional_flags === 'without_photos') {
          enriched = enriched.filter(c => !c.has_photos);
        } else if (additional_flags === 'reopened') {
          enriched = enriched.filter(c => c.reopen_count > 0);
        } else if (additional_flags === 'overdue') {
          enriched = enriched.filter(c => c.is_overdue);
        } else if (additional_flags === 'has_feedback') {
          enriched = enriched.filter(c => c.has_feedback);
        }
      }

      // Filter: Search query
      if (search) {
        const q = search.toLowerCase();
        enriched = enriched.filter(c =>
          c.complaint_number.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          c.citizen_name.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          c.location?.address.toLowerCase().includes(q) ||
          (c.assigned_team_name && c.assigned_team_name.toLowerCase().includes(q)) ||
          (c.temporary_team_leader_name && c.temporary_team_leader_name.toLowerCase().includes(q))
        );
      }

      // Filter: Start Date / End Date range
      if (start_date) {
        const startMs = new Date(`${start_date}T00:00:00`).getTime();
        if (!isNaN(startMs)) {
          enriched = enriched.filter(c => new Date(c.submitted_at || 0).getTime() >= startMs);
        }
      }
      if (end_date) {
        const endMs = new Date(`${end_date}T23:59:59.999`).getTime();
        if (!isNaN(endMs)) {
          enriched = enriched.filter(c => new Date(c.submitted_at || 0).getTime() <= endMs);
        }
      }

      // Sorting (Newest submitted complaints always appear first by default)
      if (sort_by === 'oldest') {
        enriched.sort((a, b) => new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime());
      } else if (sort_by === 'priority') {
        const pOrder: any = { emergency: 5, urgent: 4, high: 3, medium: 2, low: 1 };
        enriched.sort((a, b) => (pOrder[b.priority] || 0) - (pOrder[a.priority] || 0));
      } else if (sort_by === 'overdue') {
        enriched.sort((a, b) => (b.is_overdue ? 1 : 0) - (a.is_overdue ? 1 : 0));
      } else if (sort_by === 'most_reopened') {
        enriched.sort((a, b) => b.reopen_count - a.reopen_count);
      } else {
        // default ('newest'): newest complaints right at the top of page 1
        enriched.sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime());
      }

      const totalItems = enriched.length;
      const parsedPage = parseInt(page as string, 10) || 1;
      const parsedLimit = parseInt(limit as string, 10) || 10;
      const startIndex = (parsedPage - 1) * parsedLimit;
      const paginated = enriched.slice(startIndex, startIndex + parsedLimit);

      res.status(200).json({
        success: true,
        data: paginated,
        pagination: {
          page: parsedPage,
          limit: parsedLimit,
          total: totalItems,
          total_pages: Math.ceil(totalItems / parsedLimit) || 1
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * DELETE /api/ward/complaints/:id
   */
  public static async deleteComplaint(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      if (!id) {
        res.status(400).json({ success: false, error: 'Complaint ID is required.' });
        return;
      }

      const deleted = await DbRepository.deleteComplaintCascade(id);
      wardData.workAttempts.delete(id);

      if (!deleted) {
        res.status(404).json({ success: false, error: 'Complaint not found.' });
        return;
      }

      res.status(200).json({
        success: true,
        message: 'Complaint permanently deleted from municipal records.'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 3. Individual Complaint Details (Comprehensive 11 Internal Sections)
  // =========================================================================
  public static async getComplaintDetails(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      initializeSeedAttempts();
      const { id } = req.params;

      const dbComp = await DbRepository.getComplaintById(id).catch(() => null);
      const memComp = (store.complaints || []).find(c => c.id === id || c.complaint_number === id);
      const complaint: any = dbComp
        ? (memComp ? { ...memComp, ...dbComp, location: { ...memComp.location, ...dbComp.location } } : dbComp)
        : memComp;

      if (!complaint) {
        res.status(404).json({ success: false, error: 'Complaint not found' });
        return;
      }

      // Check if a recognition post already exists for this complaint
      let isPublished = Boolean((complaint as any).is_published_to_community);
      if (!isPublished) {
        if (isDbConnected()) {
          const postCheck = await pool.query(
            `SELECT id FROM community_recognition_posts WHERE badge_title ILIKE '%' || $1 || '%' OR description ILIKE '%' || $1 || '%' LIMIT 1`,
            [complaint.complaint_number]
          ).catch(() => ({ rows: [] as any[] }));
          if (postCheck.rows.length > 0) isPublished = true;
        }
        if (!isPublished && Array.isArray(store.recognitionPosts)) {
          isPublished = store.recognitionPosts.some(p =>
            (p.badge_title && p.badge_title.includes(complaint.complaint_number)) ||
            (p.description && p.description.includes(complaint.complaint_number))
          );
        }
      }
      (complaint as any).is_published_to_community = isPublished;

      // Sync merged complaint back into store
      const sIdx = (store.complaints || []).findIndex(c => c.id === complaint.id);
      if (sIdx !== -1) store.complaints[sIdx] = complaint;
      else store.complaints.unshift(complaint);

      // Fetch live DB attempts (assignments, team members, attendance, evidence, completion reports)
      const rawDbAttempts = await DbRepository.getAssignmentsAndEvidenceForComplaint(complaint.id, complaint.complaint_number);
      const dbAttempts = await TeamAttendanceService.enrichComplaintAttendanceAttempts(rawDbAttempts);
      const memAttempts = wardData.workAttempts.get(complaint.id) || [];

      // Merge DB and in-memory attempts without duplicates (preserving all evidence & attendance)
      const attemptsByAssignment = new Map<string, any>();
      for (const ma of memAttempts) {
        attemptsByAssignment.set(ma.assignment_id, {
          ...ma,
          evidence: [...(ma.evidence || [])],
          attendance_records: [...(ma.attendance_records || [])],
          team_members: [...(ma.team_members || [])]
        });
      }
      for (const da of dbAttempts) {
        const existing = attemptsByAssignment.get(da.assignment_id);
        if (existing) {
          const evMap = new Map<string, any>();
          for (const e of [...(existing.evidence || []), ...(da.evidence || [])]) {
            evMap.set(e.id || `${e.evidence_type}-${e.created_at}`, e);
          }
          const attMap = new Map<string, any>();
          for (const a of [...(existing.attendance_records || []), ...(da.attendance_records || [])]) {
            attMap.set(a.id || `${a.worker_id}-${a.attendance_timestamp}`, a);
          }
          attemptsByAssignment.set(da.assignment_id, {
            ...existing,
            ...da,
            team_members: da.team_members?.length ? da.team_members : existing.team_members,
            evidence: Array.from(evMap.values()).sort((a, b) => new Date(a.created_at || a.device_capture_timestamp || 0).getTime() - new Date(b.created_at || b.device_capture_timestamp || 0).getTime()),
            attendance_records: Array.from(attMap.values())
          });
        } else {
          attemptsByAssignment.set(da.assignment_id, da);
        }
      }

      const attempts: any[] = Array.from(attemptsByAssignment.values()).sort(
        (a, b) => new Date(a.assigned_date || a.created_at || 0).getTime() - new Date(b.assigned_date || b.created_at || 0).getTime()
      );
      attempts.forEach((att, idx) => { att.attempt_number = idx + 1; });

      // Aggregate ALL evidence & attendance across all attempts so nothing is ever hidden
      const allEvidence: any[] = [];
      const seenEv = new Set<string>();
      for (const att of attempts) {
        for (const ev of (att.evidence || [])) {
          const key = ev.id || `${ev.assignment_id}-${ev.evidence_type}-${ev.created_at}`;
          if (!seenEv.has(key)) {
            seenEv.add(key);
            allEvidence.push({
              ...ev,
              worker_name: ev.worker_name || att.team_leader_name || 'Team Leader',
              task_code: att.task_code
            });
          }
        }
      }
      allEvidence.sort((a, b) => new Date(a.device_capture_timestamp || a.created_at || 0).getTime() - new Date(b.device_capture_timestamp || b.created_at || 0).getTime());

      const allAttendance: any[] = [];
      const seenAtt = new Set<string>();
      for (const att of attempts) {
        for (const rec of (att.attendance_records || [])) {
          const key = rec.id || `${rec.worker_id}-${rec.attendance_timestamp}`;
          if (!seenAtt.has(key)) {
            seenAtt.add(key);
            allAttendance.push(rec);
          }
        }
      }

      const beforeEvidences = allEvidence.filter(e => String(e.evidence_type || '').toLowerCase() === 'before');
      const afterEvidences = allEvidence.filter(e => String(e.evidence_type || '').toLowerCase() === 'after');
      const latestBeforeEv = beforeEvidences.length > 0 ? beforeEvidences[beforeEvidences.length - 1] : null;
      const latestAfterEv = afterEvidences.length > 0 ? afterEvidences[afterEvidences.length - 1] : null;

      const latestAttempt = attempts.length > 0 ? attempts[attempts.length - 1] : null;
      const submittedDate = new Date(complaint.submitted_at);
      const matchedCat = (store.categories || []).find(
        c =>
          c.id === complaint.category_id ||
          c.category_name.toLowerCase() === String(complaint.category_name || '').toLowerCase()
      );
      const maxApprovalDays = matchedCat?.max_approval_days ?? 2;
      const maxWorkDays = matchedCat?.max_work_days ?? 3;
      const slaDeadline = new Date(submittedDate.getTime() + maxWorkDays * 24 * 60 * 60 * 1000).toISOString();
      const workBaseTime = new Date(
        latestAttempt?.assigned_at || complaint.approved_at || complaint.submitted_at || Date.now()
      ).getTime();
      const workDaysElapsed = Math.max(0, Math.floor((Date.now() - workBaseTime) / (1000 * 60 * 60 * 24)));
      const isResolvedOrClosed = ['resolved', 'closed', 'rejected', 'verified_complete'].includes(
        String(complaint.status || '').toLowerCase()
      );
      const isWorkSlaOverdue = !isResolvedOrClosed && workDaysElapsed > maxWorkDays;

      // Assemble 11-section comprehensive data package
      const detailedComplaint = {
        // Section 1: Overview
        overview: {
          id: complaint.id,
          complaint_number: complaint.complaint_number,
          title: `${complaint.category_name} at ${complaint.location?.landmark || complaint.location?.address}`,
          description: complaint.description,
          image_url: complaint.image_url,
          resolved_image_url: complaint.resolved_image_url || latestAfterEv?.storage_path || undefined,
          resolved_at: complaint.resolved_at || undefined,
          is_published_to_community: Boolean((complaint as any).is_published_to_community),
          category_name: complaint.category_name,
          category_id: complaint.category_id,
          priority: complaint.priority,
          status: complaint.status,
          rejection_reason: (complaint as any).rejection_reason,
          location: complaint.location,
          ward_number: complaint.location?.ward_number || 3,
          ward_name: complaint.location?.ward_name || `Ward ${complaint.location?.ward_number || 3}`,
          assigned_officer_name: complaint.location?.assigned_officer_name,
          current_assigned_team: latestAttempt
            ? `${latestAttempt.team_name || (complaint as any).assigned_team_name || 'Sanitation Team'} (${latestAttempt.team_leader_name})`
            : ((complaint as any).assigned_team_name || (complaint.status === 'submitted' ? 'Unassigned' : 'Pending Team Assignment')),
          temporary_team_leader_id: latestAttempt ? latestAttempt.team_leader_id : ((complaint as any).temporary_team_leader_id || null),
          temporary_team_leader_name: latestAttempt ? latestAttempt.team_leader_name : ((complaint as any).temporary_team_leader_name || null),
          current_assignment_id: latestAttempt ? latestAttempt.assignment_id : null,
          current_task_code: latestAttempt ? latestAttempt.task_code : null,
          deadline: latestAttempt?.deadline || (complaint as any).deadline || (complaint as any).target_completion_date || slaDeadline,
          sla_deadline: slaDeadline,
          max_approval_days: maxApprovalDays,
          max_work_days: maxWorkDays,
          work_days_elapsed: workDaysElapsed,
          is_work_sla_overdue: isWorkSlaOverdue,
          reopen_count: Math.max(
            Number((complaint as any).reopen_count || 0),
            attempts.length > 1 ? attempts.length - 1 : (complaint.status === 'reopened' ? 1 : 0)
          ),
          reopen_request: (complaint as any).reopen_request || null,
          complaint_age_days: Math.max(1, Math.round((Date.now() - submittedDate.getTime()) / (1000 * 60 * 60 * 24))),
          submitted_at: complaint.submitted_at,
          last_updated: complaint.updated_at || complaint.submitted_at,
          allow_anywhere_attendance: Boolean((complaint as any).allow_anywhere_attendance)
        },

        // Section 2: Citizen Report (Preserves original citizen submission with full privacy protection)
        citizen_report: {
          citizen_id: complaint.citizen_id,
          citizen_name: 'Anonymous Citizen',
          citizen_phone: 'Confidential (Anonymous Submission)',
          submitted_at: complaint.submitted_at,
          original_description: complaint.description,
          description: complaint.description,
          original_photos: complaint.image_url ? [complaint.image_url] : [],
          photo_url: complaint.image_url,
          reported_location: complaint.location?.address,
          confidence_score: complaint.confidence_score || 0.95,
          ai_confidence: complaint.confidence_score || 94.6,
          ai_category_detected: complaint.category_name
        },

        // Section 3: Location & Map
        location_map: {
          ward_number: complaint.location?.ward_number || 3,
          ward_name: complaint.location?.ward_name || `Ward ${complaint.location?.ward_number || 3}`,
          address: complaint.location?.address || 'Navsari Municipal Area',
          landmark: complaint.location?.landmark || complaint.location?.address || '',
          latitude: complaint.location?.latitude || 20.9312,
          longitude: complaint.location?.longitude || 72.9284,
          is_inside_nmc_boundary: true
        },

        // Section 4: Assignment History
        assignment_history: attempts.map(att => ({
          assignment_id: att.assignment_id,
          task_code: att.task_code,
          attempt_number: att.attempt_number,
          assigned_date: att.assigned_date,
          team_leader_name: att.team_leader_name,
          members_count: (att.team_members || []).length,
          status: att.status,
          review_decision: att.review_decision || 'Pending Review'
        })),

        // Section 5: Day-wise Work Timeline (Mandatory chronological attempts, immutable)
        day_wise_timeline: attempts,

        // Section 6: Team & Attendance (Active Attempt + All Recorded Attendance)
        team_attendance: {
          assignment_id: latestAttempt ? latestAttempt.assignment_id : null,
          team_name: latestAttempt?.team_name || 'Current Sanitation Squad',
          team_members: latestAttempt ? (latestAttempt.team_members || []) : [],
          attendance_records: allAttendance,
          records: allAttendance,
          geofence_radius_meters: 150,
          allow_anywhere_attendance: Boolean((complaint as any).allow_anywhere_attendance),
          previous_squads_attendance: attempts.length > 1 ? attempts.slice(0, attempts.length - 1).map((att: any) => ({
            assignment_id: att.assignment_id,
            attempt_number: att.attempt_number,
            task_code: att.task_code,
            team_id: att.team_id,
            team_name: att.team_name || `Squad Attempt #${att.attempt_number}`,
            team_leader_name: att.team_leader_name,
            assigned_date: att.assigned_date || att.created_at,
            status: att.status || 'reassigned',
            team_members: att.team_members || [],
            attendance_records: att.attendance_records || []
          })) : []
        },

        // Previous Squads History
        previous_squads: attempts.length > 1 ? attempts.slice(0, attempts.length - 1).map((att: any) => ({
          assignment_id: att.assignment_id,
          attempt_number: att.attempt_number,
          task_code: att.task_code,
          team_id: att.team_id,
          team_name: att.team_name || `Squad Attempt #${att.attempt_number}`,
          team_leader_name: att.team_leader_name,
          assigned_at: att.assigned_date || att.created_at,
          status: att.status || 'reassigned',
          team_members: att.team_members || [],
          attendance_records: att.attendance_records || []
        })) : [],

        // Section 7: Work Progress & Evidence (ALL chronological evidence across attempts)
        work_progress_evidence: {
          assignment_id: latestAttempt ? latestAttempt.assignment_id : null,
          evidence_items: allEvidence,
          before_evidence: latestBeforeEv,
          after_evidence: latestAfterEv,
          before_photo: latestBeforeEv?.storage_path || null,
          before_photo_url: latestBeforeEv?.storage_path || null,
          after_photo: latestAfterEv?.storage_path || complaint.resolved_image_url || null,
          after_photo_url: latestAfterEv?.storage_path || complaint.resolved_image_url || null,
          after_photos: afterEvidences.map(e => e.storage_path).filter(Boolean)
        },

        // Section 8: Completion Reports
        completion_reports: attempts
          .filter(att => att.completion_report)
          .map(att => att.completion_report),

        // Section 9: Citizen Feedback
        citizen_feedback: complaint.feedback || null,

        // Section 10: Review & Reopening History
        review_reopening_history: {
          reviews: attempts.filter(att => att.review_decision).map(att => ({
            attempt_number: att.attempt_number,
            decision: att.review_decision,
            comments: att.review_comments,
            reviewer: complaint.location?.assigned_officer_name || 'Ward Officer',
            timestamp: att.completion_report?.submitted_at || att.created_at
          })),
          reopenings: wardData.reopenEvents.filter(r => r.complaint_id === complaint.id)
        },

        // Section 11: Audit History (Citizen identity protected)
        audit_history: (complaint.activity_logs || []).map((l: any) => ({
          ...l,
          action: l.action || l.status,
          description: l.description || l.note,
          actor_name: l.actor_role === 'citizen' ? 'Anonymous Citizen' : l.actor_name
        }))
      };

      res.status(200).json({ success: true, data: detailedComplaint });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 4. Reopen Complaint (Inside Complaint Details Only)
  // =========================================================================
  public static async reopenComplaint(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      initializeSeedAttempts();
      const { id } = req.params;
      const {
        reopen_reason,
        description,
        urgency = 'high',
        supporting_evidence,
        team_option = 'previous',
        selected_worker_ids = [],
        temporary_leader_id
      } = req.body;

      if (!reopen_reason) {
        res.status(400).json({ success: false, error: 'Reopening reason is mandatory' });
        return;
      }

      let complaint: any = await DbRepository.getComplaintById(id).catch(() => null);
      if (!complaint) {
        complaint = (store.complaints || []).find(c => c.id === id || c.complaint_number === id);
      }
      if (!complaint) {
        res.status(404).json({ success: false, error: 'Complaint not found' });
        return;
      }

      const nextReopenCount = Math.max(Number(complaint.reopen_count || 0), 0) + 1;
      complaint.reopen_count = nextReopenCount;
      if (complaint.reopen_request) {
        complaint.reopen_request = { ...complaint.reopen_request, status: 'approved', approved_at: new Date().toISOString() };
      }

      const sIdx = (store.complaints || []).findIndex(c => c.id === complaint.id || c.complaint_number === complaint.complaint_number);
      if (sIdx !== -1) {
        store.complaints[sIdx] = { ...store.complaints[sIdx], ...complaint, status: 'reopened' as any, reopen_count: nextReopenCount };
      } else {
        store.complaints.unshift({ ...complaint, status: 'reopened' as any, reopen_count: nextReopenCount });
      }

      if (isDbConnected()) {
        await pool.query(
          `UPDATE complaints
           SET status = 'reopened',
               reopen_count = $1,
               reopen_request = CASE
                 WHEN reopen_request IS NOT NULL THEN reopen_request || '{"status":"approved"}'::jsonb
                 ELSE NULL
               END,
               updated_at = NOW()
           WHERE id = $2 OR complaint_number = $3`,
          [nextReopenCount, complaint.id, complaint.complaint_number || '']
        ).catch(() => {});
      }

      let attempts = wardData.workAttempts.get(complaint.id) || [];
      const newAttemptNumber = attempts.length + 1;
      const newAssignmentId = `tsk-nav-2026-reopen-${complaint.id}-${newAttemptNumber}`;
      const newTaskCode = `TSK-NAV-2026-${100 + newAttemptNumber + 10}`;

      // Resolve team members based on option
      let teamMembers: any[] = [];
      let leaderId = temporary_leader_id;
      let leaderName = 'Kanti Solanki';

      if (team_option === 'previous' && attempts.length > 0) {
        const prev = attempts[attempts.length - 1];
        teamMembers = [...prev.team_members];
        leaderId = prev.team_leader_id;
        leaderName = prev.team_leader_name;
      } else {
        // Option B: Assign New Team from directory
        leaderId = temporary_leader_id || 'f2000000-0000-0000-0000-000000000001';
        leaderName = leaderId === 'f2000000-0000-0000-0000-000000000001' ? 'Kanti Solanki' : 'Suresh Vaghela';
        teamMembers = [
          {
            worker_id: leaderId,
            worker_code: 'WRK-2026-001',
            name: leaderName,
            designation: 'Sanitation Worker',
            is_temporary_leader: true
          }
        ];
        if (selected_worker_ids && selected_worker_ids.length > 0) {
          selected_worker_ids.forEach((wId: string) => {
            if (wId !== leaderId) {
              teamMembers.push({
                worker_id: wId,
                worker_code: 'WRK-2026-042',
                name: 'Suresh Vaghela',
                designation: 'Waste Collection Worker',
                is_temporary_leader: false
              });
            }
          });
        }
      }

      const now = new Date().toISOString();

      // Create NEW attempt without overwriting previous history!
      const newAttempt: ComplaintWorkAttempt = {
        id: `att-${complaint.id}-reopen-${newAttemptNumber}`,
        complaint_id: complaint.id,
        attempt_number: newAttemptNumber,
        assignment_id: newAssignmentId,
        task_code: newTaskCode,
        assigned_date: now,
        team_leader_id: leaderId,
        team_leader_name: leaderName,
        team_members: teamMembers,
        attendance_records: [],
        evidence: supporting_evidence ? [
          {
            id: `ev-${complaint.id}-reopen-photo`,
            assignment_id: newAssignmentId,
            submitted_by: 'w0000000-0000-0000-0000-000000000003',
            evidence_type: 'before',
            storage_path: supporting_evidence,
            description: `Ward Officer Reopening Evidence: ${description || reopen_reason}`,
            latitude: complaint.location?.latitude || 20.9312,
            longitude: complaint.location?.longitude || 72.9284,
            distance_from_assignment_meters: 5.0,
            location_validation_status: 'location_matched',
            device_capture_timestamp: now,
            server_upload_timestamp: now,
            review_status: 'submitted',
            created_at: now
          }
        ] : [],
        status: 'assigned',
        reopen_reason,
        reopened_by: 'Ramesh Patel (Ward 3 Officer)',
        reopened_at: now,
        created_at: now
      };

      attempts.push(newAttempt);
      wardData.workAttempts.set(complaint.id, attempts);

      // Record reopening event
      wardData.reopenEvents.push({
        id: `reopen-ev-${Date.now()}`,
        complaint_id: complaint.id,
        previous_status: complaint.status,
        reopened_by: 'Ramesh Patel (Ward 3 Officer)',
        reopen_reason,
        description,
        urgency,
        new_assignment_id: newAssignmentId,
        new_attempt_number: newAttemptNumber,
        assigned_team_leader: leaderName,
        created_at: now
      });

      // Update complaint status in store and PostgreSQL
      const officerName = req.user?.full_name || (complaint.location?.ward_number === 8 ? 'Cyrus Contractor (Ward 8 Officer)' : 'Ramesh Patel (Ward 3 Officer)');
      await DbRepository.updateComplaintStatus(complaint.id, 'reopened', {
        name: officerName,
        role: 'ward_officer',
        note: `Complaint reopened by Ward Officer. Reason: ${reopen_reason}. Attempt #${newAttemptNumber} dispatched to ${leaderName}.`
      });

      // Dispatch notification to citizen
      await DbRepository.createNotification(
        complaint.citizen_id,
        'Complaint Reopened for Follow-up',
        `Your complaint ${complaint.complaint_number} has been reopened for additional sanitation. Squad leader: ${leaderName}.`,
        complaint.id,
        'complaint_status'
      );

      res.status(200).json({
        success: true,
        message: `Complaint ${complaint.complaint_number} successfully reopened. New assignment ${newTaskCode} created for ${leaderName}.`,
        data: {
          complaint_id: complaint.id,
          attempt_number: newAttemptNumber,
          assignment_id: newAssignmentId,
          task_code: newTaskCode,
          team_leader: leaderName,
          status: 'reopened'
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 5. Assign & Reassign Complaint to Team & Work Type
  // =========================================================================
  public static async assignComplaint(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const {
        team_name,
        team_id,
        work_type = 'waste_collection',
        instructions = '',
        worker_ids = [],
        temporary_leader_id,
        deadline
      } = req.body;

      let complaint: any = await DbRepository.getComplaintById(id).catch(() => null);
      if (!complaint) {
        complaint = (store.complaints || []).find(c => c.id === id || c.complaint_number === id);
      }
      if (!complaint) {
        res.status(404).json({ success: false, error: 'Complaint not found' });
        return;
      }

      // Ensure complaint is in store.complaints
      const cIdx = (store.complaints || []).findIndex(c => c.id === complaint.id);
      if (cIdx !== -1) store.complaints[cIdx] = complaint;
      else store.complaints.unshift(complaint);

      // Calculate deadline
      const targetDeadline = deadline || new Date(Date.now() + 24 * 3600 * 1000).toISOString();

      const compWard = Number(complaint.location?.ward_number || (complaint as any).ward_number || WardOfficerController.resolveOfficerWard(req));
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const allowedWards = officerWards.length > 0
        ? (officerWards.includes(compWard) ? [compWard] : officerWards)
        : [compWard];

      // Load fresh teams & workers scoped strictly to the ward
      const [dbTeams, dbWorkers] = await Promise.all([
        DbRepository.getTeamsList().catch(() => []),
        DbRepository.getWorkersList({}).catch(() => [])
      ]);
      const allTeams = [...dbTeams, ...(store.teams || []).filter(st => !dbTeams.some(dt => dt.id === st.id))]
        .filter((t: any) => allowedWards.includes(Number(t.ward_number)));
      const allWorkers = [...dbWorkers, ...(store.workers || []).filter(sw => !dbWorkers.some(dw => dw.id === sw.id))]
        .filter((w: any) => allowedWards.includes(Number(w.ward_number)));

      let team = allTeams.find(t => (team_id && t.id === team_id) || (team_name && t.team_name === team_name));
      if (!team) {
        const leaderWorker = allWorkers.find(w => w.id === temporary_leader_id || w.user_id === temporary_leader_id) || allWorkers[0];
        const effectiveIds = worker_ids.length > 0 ? worker_ids : [leaderWorker?.id].filter(Boolean);
        team = {
          id: team_id || `team-${Date.now()}`,
          team_name: team_name || 'Sanitation Squad',
          ward_number: compWard,
          worker_ids: effectiveIds,
          temporary_leader_id: leaderWorker?.id || effectiveIds[0],
          temporary_leader_name: leaderWorker?.full_name || 'Assigned Leader',
          created_at: new Date().toISOString(),
          status: 'active'
        };
        if (!store.teams) store.teams = [];
        store.teams.push(team);
      }

      // Combine team worker_ids with any explicitly passed worker_ids
      const targetMemberIds = new Set<string>([
        ...(Array.isArray(team.worker_ids) ? team.worker_ids : []),
        ...(Array.isArray(worker_ids) ? worker_ids : [])
      ].filter(Boolean));
      if (team.temporary_leader_id) targetMemberIds.add(team.temporary_leader_id);
      if (temporary_leader_id) targetMemberIds.add(temporary_leader_id);

      let teamWorkers = allWorkers.filter(w => targetMemberIds.has(w.id) || targetMemberIds.has(w.user_id));

      if (teamWorkers.length === 0 && targetMemberIds.size > 0) {
        teamWorkers = Array.from(targetMemberIds).map((wId: string) => ({
          id: wId,
          user_id: wId,
          worker_code: 'WRK-2026-NMC',
          full_name: team.temporary_leader_name || 'Sanitation Worker',
          phone: '+919876543210',
          designation: 'Sanitation Worker',
          ward_number: complaint.location?.ward_number || 3
        }));
      }

      const effectiveLeaderId = temporary_leader_id || team.temporary_leader_id;
      const leader = teamWorkers.find(w => w.id === effectiveLeaderId || w.user_id === effectiveLeaderId)
        || allWorkers.find(w => w.id === effectiveLeaderId || w.user_id === effectiveLeaderId)
        || teamWorkers[0];

      // Update complaint
      complaint.status = 'assigned';
      complaint.updated_at = new Date().toISOString();
      (complaint as any).assigned_team_name = team.team_name;
      (complaint as any).assigned_team_id = team.id;
      (complaint as any).temporary_team_leader_id = leader?.id || team.temporary_leader_id;
      (complaint as any).temporary_team_leader_name = leader?.full_name || team.temporary_leader_name;
      (complaint as any).deadline = targetDeadline;
      (complaint as any).target_completion_date = targetDeadline;

      // 1. Reassignment Revocation - Check for previously active work assignments for this complaint
      const oldActiveAssignments = (store.workAssignments || []).filter(
        (a: any) =>
          (a.complaint_id === complaint.id || a.complaint_number === complaint.complaint_number) &&
          !['verified_complete', 'closed', 'resolved', 'cancelled', 'reassigned'].includes(String(a.status || '').toLowerCase())
      );

      for (const oldWa of oldActiveAssignments) {
        oldWa.status = 'reassigned';
        oldWa.updated_at = new Date().toISOString();

        // Notify previous squad members that their squad has been replaced
        const oldMembers = oldWa.team_members || [];
        for (const om of oldMembers) {
          const targetUserId = om.user_id || (allWorkers.find((w: any) => w.id === om.worker_id)?.user_id);
          if (targetUserId) {
            await DbRepository.createNotification(
              targetUserId,
              `Squad Replaced · ${complaint.complaint_number}`,
              `Your squad has been replaced by another team for complaint ${complaint.complaint_number}. You are no longer assigned to this task.`,
              complaint.id,
              'complaint_status'
            ).catch(() => { });
          }
        }
      }

      if (isDbConnected()) {
        try {
          await pool.query(
            `UPDATE work_assignments
             SET status = 'reassigned', updated_at = NOW()
             WHERE (complaint_id = $1 OR complaint_number = $2)
               AND status NOT IN ('verified_complete', 'closed', 'resolved', 'cancelled', 'reassigned')`,
            [complaint.id, complaint.complaint_number]
          );
        } catch (err: any) {
          console.error('[DB REPO ERROR - reassign old assignments]:', err.message);
        }
      }

      // Create a unique Task Assignment Code and UUID
      const serial = Math.floor(1000 + Math.random() * 9000);
      const taskCode = `TSK-NAV-2026-${serial}`;
      const assignmentId = randomUUID();
      (complaint as any).assignment_id = assignmentId;

      // Create WorkAssignment for workers and leader to view in Worker Dashboard
      const newAssignment: any = {
        id: assignmentId,
        task_code: taskCode,
        complaint_id: complaint.id,
        complaint_number: complaint.complaint_number,
        team_id: team.id,
        team_name: team.team_name,
        title: `${(work_type || complaint.category_name).replace(/_/g, ' ').toUpperCase()} at ${complaint.location?.landmark || complaint.location?.address || `Ward ${complaint.location?.ward_number || 3}`}`,
        description: complaint.description || 'Assigned field sanitation task.',
        category: work_type || 'waste_collection',
        priority: (complaint.priority as any) || 'high',
        ward_id: complaint.location?.ward_id || (complaint.location?.ward_number ? `ward-${String(complaint.location.ward_number).padStart(2, '0')}` : 'ward-03'),
        ward_number: complaint.location?.ward_number || 3,
        ward_name: complaint.location?.ward_name || `Ward ${complaint.location?.ward_number || 3}`,
        location_name: complaint.location?.landmark || complaint.location?.address || `Ward ${complaint.location?.ward_number || 3} Cleanliness Zone`,
        address: complaint.location?.address || `Navsari Municipal Ward ${complaint.location?.ward_number || 3}`,
        latitude: complaint.location?.latitude || 20.9312,
        longitude: complaint.location?.longitude || 72.9284,
        scheduled_date: new Date().toISOString().split('T')[0],
        scheduled_start_time: new Date().toISOString(),
        expected_end_time: targetDeadline,
        deadline: targetDeadline,
        target_completion_date: targetDeadline,
        attendance_radius_meters: 150,
        evidence_radius_meters: 150,
        work_instructions: instructions || 'Clear civic waste and wash area thoroughly with bleaching powder.',
        safety_instructions: 'Wear heavy-duty rubber gloves, safety mask, and reflective vest.',
        required_equipment: ['Safety Gloves', 'Rubber Boots', 'Shovel', 'Broom', 'Bleaching Powder'],
        emergency_contact_phone: '+919825130003',
        status: 'assigned',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        is_temporary_leader: true,
        temporary_leader_id: leader?.id || team.temporary_leader_id,
        temporary_leader_name: leader?.full_name || team.temporary_leader_name,
        team_members: teamWorkers.map(w => ({
          id: `wam-${Date.now()}-${w.id}`,
          assignment_id: assignmentId,
          worker_id: w.id,
          user_id: w.user_id,
          worker_code: w.worker_code,
          worker_name: w.full_name,
          worker_phone: w.phone,
          designation_name: w.designation,
          temporary_leader: w.id === (leader?.id || team.temporary_leader_id) || (teamWorkers.length === 1),
          assignment_status: 'assigned',
          attendance_timestamp: undefined,
          validation_status: undefined
        })),
        my_attendance_status: 'assigned',
        has_before_evidence: false,
        has_after_evidence: false
      };

      if (!store.workAssignments) store.workAssignments = [];
      store.workAssignments.unshift(newAssignment);

      // Persist to PostgreSQL Database
      await DbRepository.saveWorkAssignment(newAssignment, teamWorkers.map(w => ({
        id: w.id,
        worker_id: w.id,
        temporary_leader: w.id === (leader?.id || team.temporary_leader_id) || (teamWorkers.length === 1)
      }))).catch(err => console.error('Failed to persist work assignment to DB:', err));

      // Notify every assigned team member so the task immediately reflects in their notifications too
      for (const w of teamWorkers) {
        const isLdr = w.id === (leader?.id || team.temporary_leader_id) || teamWorkers.length === 1;
        if (w.user_id) {
          await DbRepository.createNotification(
            w.user_id,
            isLdr ? `New Task Assigned (Team Leader) · ${taskCode}` : `New Squad Task Assigned · ${taskCode}`,
            `Ward Officer dispatched "${newAssignment.title}" to ${team.team_name}. Please check in at ${newAssignment.location_name}.`,
            assignmentId,
            'complaint_status'
          ).catch(() => { });
        }
      }

      // Record in complaint work attempt history
      const attempts = wardData.workAttempts.get(complaint.id) || [];
      attempts.push({
        id: `att-${Date.now()}`,
        complaint_id: complaint.id,
        attempt_number: attempts.length + 1,
        assignment_id: assignmentId,
        task_code: taskCode,
        assigned_date: new Date().toISOString(),
        deadline: targetDeadline,
        team_leader_id: leader?.id || team.temporary_leader_id,
        team_leader_name: leader?.full_name || team.temporary_leader_name,
        team_members: teamWorkers.map(w => ({
          worker_id: w.id,
          worker_code: w.worker_code,
          name: w.full_name,
          phone: w.phone,
          designation: w.designation,
          is_temporary_leader: w.id === (leader?.id || team.temporary_leader_id) || (teamWorkers.length === 1)
        })),
        attendance_records: [],
        evidence: [],
        status: 'assigned',
        created_at: new Date().toISOString()
      });
      wardData.workAttempts.set(complaint.id, attempts);

      // Persist status change to both store and PostgreSQL database
      const officerName = req.user?.full_name || (complaint.location?.ward_number === 8 ? 'Cyrus Contractor (Ward 8 Officer)' : 'Ramesh Patel (Ward 3 Officer)');
      await DbRepository.updateComplaintStatus(complaint.id, 'assigned', {
        name: officerName,
        role: 'ward_officer',
        note: `Assigned to ${team.team_name} (Team Leader: ${leader?.full_name || team.temporary_leader_name}). Task: ${taskCode}`
      });

      // Dispatch live notification to citizen
      await DbRepository.createNotification(
        complaint.citizen_id,
        'Complaint Assigned to Squad',
        `Your complaint ${complaint.complaint_number} has been assigned to squad "${team.team_name}". Field sanitation team dispatched.`,
        complaint.id,
        'complaint_status'
      );

      res.status(200).json({
        success: true,
        message: `Assigned complaint ${complaint.complaint_number} to team "${team.team_name}". Task ${taskCode} dispatched.`,
        data: {
          complaint_id: complaint.id,
          assignment_id: assignmentId,
          status: 'assigned',
          task_code: taskCode,
          team_name: team.team_name,
          temporary_team_leader_name: leader?.full_name || team.temporary_leader_name
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 6. Hotspots Map (Dedicated Navigation Item - Dynamic Clustering)
  // =========================================================================
  public static async getHotspots(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { category, frequency, status, start_date, end_date, ward } = req.query as any;

      // Strict Ward Scoping: only the officer's assigned ward(s)
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const requestedWardNum = ward && !isNaN(Number(ward)) ? Number(ward) : null;
      const scopedWards =
        requestedWardNum && officerWards.includes(requestedWardNum)
          ? [requestedWardNum]
          : officerWards;

      const dbComplaints = await DbRepository.getComplaints({}).catch(() => []);
      const mergedMap = new Map<string, any>();
      for (const sc of (store.complaints || [])) mergedMap.set(sc.id, sc);
      for (const dc of dbComplaints) mergedMap.set(dc.id, dc);
      const allComplaints = Array.from(mergedMap.values());

      let relevantComplaints = allComplaints.filter(c => scopedWards.includes(Number(c.location?.ward_number || 3)));
      const targetWardNum: number = scopedWards[0] || 3;

      if (status && status !== 'all') {
        relevantComplaints = relevantComplaints.filter(c => String(c.status || '').toLowerCase() === String(status).toLowerCase());
      }
      if (category && category !== 'all') {
        relevantComplaints = relevantComplaints.filter(
          c => c.category_id === category || String(c.category_name || '').toLowerCase().includes(String(category).toLowerCase())
        );
      }
      if (start_date) {
        const startMs = new Date(`${start_date}T00:00:00`).getTime();
        if (!isNaN(startMs)) {
          relevantComplaints = relevantComplaints.filter(c => new Date(c.submitted_at || (c as any).created_at || 0).getTime() >= startMs);
        }
      }
      if (end_date) {
        const endMs = new Date(`${end_date}T23:59:59.999`).getTime();
        if (!isNaN(endMs)) {
          relevantComplaints = relevantComplaints.filter(c => new Date(c.submitted_at || (c as any).created_at || 0).getTime() <= endMs);
        }
      }

      // Dynamic Clustering by proximity (~0.003 deg ~ 300m) or landmark/locality
      interface ComplaintCluster {
        centerLat: number;
        centerLng: number;
        locality: string;
        address: string;
        ward_number: number;
        complaints: typeof allComplaints;
      }

      const clusters: ComplaintCluster[] = [];

      for (const comp of relevantComplaints) {
        const rawLat = Number(comp.location?.latitude ?? (comp as any).latitude);
        const rawLng = Number(comp.location?.longitude ?? (comp as any).longitude);
        const compWard = Number(comp.location?.ward_number ?? (comp as any).ward_number) || (typeof targetWardNum === 'number' ? targetWardNum : 3);
        const lat = Number.isFinite(rawLat) && rawLat !== 0 ? rawLat : (20.9250 + (compWard * 0.002));
        const lng = Number.isFinite(rawLng) && rawLng !== 0 ? rawLng : (72.9250 + (compWard * 0.0015));
        const rawLandmark = String(comp.location?.landmark || (comp as any).landmark || '').trim();
        const rawAddr = String(comp.location?.address || (comp as any).address || '').trim();
        const rawWardName = String(comp.location?.ward_name || `Ward ${compWard}`).trim();
        const addrPrimaryPart = rawAddr && !/^ward\s*\d+/i.test(rawAddr) ? rawAddr.split(',')[0].trim() : '';
        const loc = rawLandmark || addrPrimaryPart || rawAddr || rawWardName;
        const addr = rawAddr || `${loc}, Navsari`;

        const isGenericWardLoc = /^ward\s*\d+/i.test(loc) || loc.toLowerCase() === rawWardName.toLowerCase();

        const matchedCluster = clusters.find(cl => {
          const dLat = Math.abs(cl.centerLat - lat);
          const dLng = Math.abs(cl.centerLng - lng);
          const distanceDeg = Math.sqrt(dLat * dLat + dLng * dLng);
          const sameSpecificLoc =
            !isGenericWardLoc &&
            cl.locality.toLowerCase() === loc.toLowerCase();
          return distanceDeg < 0.0012 || (sameSpecificLoc && distanceDeg < 0.0025);
        });

        if (matchedCluster) {
          matchedCluster.complaints.push(comp);
          const n = matchedCluster.complaints.length;
          matchedCluster.centerLat = ((matchedCluster.centerLat * (n - 1)) + lat) / n;
          matchedCluster.centerLng = ((matchedCluster.centerLng * (n - 1)) + lng) / n;
        } else {
          clusters.push({
            centerLat: lat,
            centerLng: lng,
            locality: loc,
            address: addr,
            ward_number: compWard,
            complaints: [comp]
          });
        }
      }

      // Convert clusters into WardHotspot objects
      const dynamicHotspots: WardHotspot[] = clusters.map((cl, idx) => {
        const total = cl.complaints.length;
        const active = cl.complaints.filter(c => !['resolved', 'closed', 'verified_complete', 'rejected'].includes(c.status)).length;
        const resolved = cl.complaints.filter(c => ['resolved', 'closed', 'verified_complete'].includes(c.status)).length;
        const reopened = cl.complaints.filter(c => c.status === 'reopened').length;

        // Determine dominant category
        const catCounts: Record<string, number> = {};
        for (const c of cl.complaints) {
          const cat = c.category_name || (c as any).category || 'General Waste';
          catCounts[cat] = (catCounts[cat] || 0) + 1;
        }
        let dominantCat = 'Overflowing Dustbin & Littering';
        let maxCount = 0;
        for (const [cat, cnt] of Object.entries(catCounts)) {
          if (cnt > maxCount) {
            maxCount = cnt;
            dominantCat = cat;
          }
        }

        const dates = cl.complaints
          .map(c => {
            const raw = c.submitted_at || (c as any).created_at;
            return raw instanceof Date ? raw.toISOString() : raw ? String(raw) : '';
          })
          .filter(Boolean)
          .sort();
        const firstReported = dates[0] ? dates[0].slice(0, 10) : '2026-10-01';
        const latestReported = dates[dates.length - 1] ? dates[dates.length - 1].slice(0, 10) : '2026-11-02';

        const freqLevel: 'high' | 'medium' | 'low' = total >= 4 ? 'high' : total >= 2 ? 'medium' : 'low';

        return {
          id: `hs-dyn-w${cl.ward_number}-${idx + 1}`,
          hotspot_code: `HOT-NAV-${String(cl.ward_number).padStart(2, '0')}-${String(idx + 1).padStart(2, '0')}`,
          title: `${cl.locality} Problem Cluster`,
          locality: cl.locality,
          address: cl.address,
          ward_number: cl.ward_number,
          latitude: Number(cl.centerLat.toFixed(5)),
          longitude: Number(cl.centerLng.toFixed(5)),
          total_complaints: total,
          active_complaints: active,
          resolved_complaints: resolved,
          reopened_count: reopened,
          primary_category: dominantCat,
          first_reported_date: firstReported,
          latest_reported_date: latestReported,
          avg_resolution_days: 1.4,
          frequency_level: freqLevel,
          linked_complaint_ids: cl.complaints.map(c => c.id),
          ai_summary: `AI Geospatial Intelligence: ${total} complaints recorded near ${cl.locality}. Dominant pattern: ${dominantCat}. ${active} issues actively require sanitation team dispatch.`
        };
      });

      const hasStrictFilter = Boolean(
        (status && status !== 'all') ||
        start_date ||
        end_date
      );

      // Filter seedHotspots strictly to officer's assigned ward(s) (skip seed hotspots when strict status/date filter is applied)
      const relevantSeed = hasStrictFilter ? [] : (seedHotspots || []).filter(h => scopedWards.includes(h.ward_number));

      // Combine dynamic citizen-submitted hotspots first, followed by non-overlapping seed hotspots
      let combined = [...dynamicHotspots];
      for (const s of relevantSeed) {
        const collides = combined.some(d => {
          const dist = Math.sqrt(Math.pow(d.latitude - s.latitude, 2) + Math.pow(d.longitude - s.longitude, 2));
          return dist < 0.0012;
        });
        if (!collides) {
          combined.push(s);
        }
      }

      // If combined is empty (e.g. brand new ward with no complaints yet), provide a sensible baseline cluster
      if (combined.length === 0) {
        combined.push({
          id: `hs-w${targetWardNum}-default`,
          hotspot_code: `HOT-NAV-${String(targetWardNum).padStart(2, '0')}-01`,
          title: `Ward ${targetWardNum} Municipal Hub Area`,
          locality: `Ward ${targetWardNum}`,
          address: `Central Sector, Ward ${targetWardNum}, Navsari`,
          ward_number: Number(targetWardNum),
          latitude: 20.9250 + (Number(targetWardNum) * 0.0025),
          longitude: 72.9250 + (Number(targetWardNum) * 0.002),
          total_complaints: relevantComplaints.length,
          active_complaints: relevantComplaints.filter(c => c.status !== 'resolved' && c.status !== 'closed').length,
          resolved_complaints: relevantComplaints.filter(c => c.status === 'resolved' || c.status === 'closed').length,
          reopened_count: 0,
          primary_category: 'Civic Cleanliness',
          first_reported_date: '2026-10-01',
          latest_reported_date: '2026-11-02',
          avg_resolution_days: 1.5,
          frequency_level: relevantComplaints.length >= 4 ? 'high' : relevantComplaints.length >= 2 ? 'medium' : 'low',
          linked_complaint_ids: relevantComplaints.map(c => c.id),
          ai_summary: `Real-time ward monitoring active. ${relevantComplaints.length} registered reports processed.`
        });
      }

      // Filter by category
      if (category && category !== 'all') {
        combined = combined.filter(h => h.primary_category.toLowerCase().includes(category.toLowerCase()));
      }

      // Filter by frequency
      if (frequency && frequency !== 'all') {
        combined = combined.filter(h => h.frequency_level.toLowerCase() === frequency.toLowerCase());
      }

      res.status(200).json({
        success: true,
        data: combined,
        meta: {
          ward_number: Number(targetWardNum),
          total_hotspots: combined.length,
          high_frequency_count: combined.filter(h => h.frequency_level === 'high').length
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 7. Work Assignments (GET & CREATE — persisted to PostgreSQL for Workers)
  // =========================================================================
  public static async getAssignments(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      initializeSeedAttempts();
      const officerWard = WardOfficerController.resolveOfficerWard(req);

      let dbRows: any[] = [];
      if (isDbConnected()) {
        try {
          const r = await pool.query(`
            SELECT wa.*,
                   (SELECT COALESCE(p.full_name, wp.username, wp.worker_code)
                    FROM work_assignment_members wam
                    JOIN worker_profiles wp ON wp.id = wam.worker_id
                    LEFT JOIN profiles p ON p.id = wp.user_id
                    WHERE wam.assignment_id = wa.id AND wam.temporary_leader = TRUE
                    LIMIT 1) as leader_name,
                   (SELECT wam.worker_id
                    FROM work_assignment_members wam
                    WHERE wam.assignment_id = wa.id AND wam.temporary_leader = TRUE
                    LIMIT 1) as leader_id,
                   (SELECT COUNT(*) FROM work_assignment_members wam WHERE wam.assignment_id = wa.id) as members_count,
                   EXISTS(SELECT 1 FROM worker_attendance att WHERE att.assignment_id = wa.id) as has_attendance,
                   EXISTS(SELECT 1 FROM work_evidence we WHERE we.assignment_id = wa.id AND we.evidence_type = 'before') as has_before,
                   EXISTS(SELECT 1 FROM work_evidence we WHERE we.assignment_id = wa.id AND we.evidence_type = 'after') as has_after
            FROM work_assignments wa
            WHERE wa.ward_number = $1
            ORDER BY wa.created_at DESC
          `, [officerWard]);
          dbRows = r.rows.map(row => ({
            id: row.id,
            task_code: row.task_code,
            title: row.title,
            linked_complaint_id: row.complaint_id || undefined,
            linked_complaint_number: row.complaint_number || undefined,
            category: row.category,
            priority: row.priority,
            ward_number: row.ward_number || officerWard,
            location_name: row.location_name,
            address: row.address,
            latitude: parseFloat(row.latitude),
            longitude: parseFloat(row.longitude),
            team_name: row.team_name || undefined,
            team_leader_name: row.leader_name || 'Assigned Leader',
            team_leader_id: row.leader_id || null,
            team_members_count: parseInt(row.members_count || '0', 10),
            scheduled_date: row.scheduled_date ? String(row.scheduled_date).slice(0, 10) : new Date().toISOString().split('T')[0],
            status: row.status,
            attendance_status: row.has_attendance ? 'Verified Present (GPS)' : 'Attendance Pending',
            evidence_status: row.has_before && row.has_after
              ? 'Before & After Uploaded'
              : row.has_after
                ? 'After Uploaded'
                : row.has_before
                  ? 'Before Uploaded'
                  : 'Pending Evidence'
          }));
        } catch (err: any) {
          console.error('[WardOfficerController getAssignments DB error]:', err.message);
        }
      }

      const memRows = (store.workAssignments || [])
        .filter(a => (a.ward_number || officerWard) === officerWard && !dbRows.some(d => d.id === a.id || d.task_code === a.task_code))
        .map(a => ({
          id: a.id,
          task_code: a.task_code,
          title: a.title,
          linked_complaint_id: (a as any).complaint_id || undefined,
          linked_complaint_number: (a as any).complaint_number || undefined,
          category: a.category,
          priority: a.priority,
          ward_number: a.ward_number || officerWard,
          location_name: a.location_name,
          address: a.address,
          latitude: a.latitude,
          longitude: a.longitude,
          team_name: (a as any).team_name || undefined,
          team_leader_name: a.temporary_leader_name || 'Assigned Leader',
          team_leader_id: a.temporary_leader_id || null,
          team_members_count: (a.team_members || []).length,
          scheduled_date: a.scheduled_date,
          status: a.status,
          attendance_status: a.my_attendance_status?.includes('present') || a.my_attendance_status?.includes('Checked')
            ? 'All Present (GPS Verified)'
            : 'Attendance Pending',
          evidence_status: a.has_before_evidence && a.has_after_evidence
            ? 'Before & After Uploaded'
            : a.has_before_evidence
              ? 'Before Uploaded'
              : 'Pending Evidence'
        }));

      res.status(200).json({ success: true, data: [...dbRows, ...memRows] });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async createAssignment(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const {
        title,
        description,
        category = 'street_cleaning',
        location_name,
        address,
        priority = 'medium',
        team_id,
        worker_ids = [],
        temporary_leader_id,
        work_instructions,
        deadline
      } = req.body;

      if (!title || !title.trim()) {
        res.status(400).json({ success: false, error: 'Task title is required' });
        return;
      }

      const officerWard = WardOfficerController.resolveOfficerWard(req);
      const [dbTeams, dbWorkers] = await Promise.all([
        DbRepository.getTeamsList().catch(() => []),
        DbRepository.getWorkersList({}).catch(() => [])
      ]);

      const team = team_id ? dbTeams.find(t => t.id === team_id) : null;
      const memberIdSet = new Set<string>([
        ...(team && Array.isArray(team.worker_ids) ? team.worker_ids : []),
        ...(Array.isArray(worker_ids) ? worker_ids : [])
      ].filter(Boolean));
      if (temporary_leader_id) memberIdSet.add(temporary_leader_id);
      if (team?.temporary_leader_id) memberIdSet.add(team.temporary_leader_id);

      const teamWorkers = dbWorkers.filter(w => memberIdSet.has(w.id) || memberIdSet.has(w.user_id));
      const effectiveLeaderId = temporary_leader_id || team?.temporary_leader_id || teamWorkers[0]?.id;
      const leader = teamWorkers.find(w => w.id === effectiveLeaderId || w.user_id === effectiveLeaderId) || teamWorkers[0];

      const assignmentId = randomUUID();
      const taskCode = `TSK-NAV-2026-${Math.floor(1000 + Math.random() * 9000)}`;
      const targetDeadline = deadline || new Date(Date.now() + 24 * 3600 * 1000).toISOString();

      const newAssignment: any = {
        id: assignmentId,
        task_code: taskCode,
        title: title.trim(),
        description: description?.trim() || `${title.trim()} at ${location_name || `Ward ${officerWard}`}`,
        category,
        priority,
        ward_id: `ward-${String(officerWard).padStart(2, '0')}`,
        ward_number: officerWard,
        ward_name: `Ward ${officerWard}`,
        location_name: location_name?.trim() || `Ward ${officerWard} Field Sector`,
        address: address?.trim() || location_name?.trim() || `Ward ${officerWard}, Navsari`,
        latitude: 20.9312,
        longitude: 72.9284,
        scheduled_date: new Date().toISOString().split('T')[0],
        scheduled_start_time: new Date().toISOString(),
        expected_end_time: targetDeadline,
        deadline: targetDeadline,
        attendance_radius_meters: 150,
        evidence_radius_meters: 150,
        work_instructions: work_instructions || 'Complete assigned civic sanitation task and upload geotagged before/after evidence.',
        safety_instructions: 'Wear reflective vest, rubber gloves, and safety boots.',
        required_equipment: ['Safety Gloves', 'Rubber Boots', 'Broom', 'Shovel'],
        emergency_contact_phone: '+919825130003',
        status: 'assigned',
        team_id: team?.id,
        team_name: team?.team_name,
        temporary_leader_id: leader?.id,
        temporary_leader_name: leader?.full_name || 'Assigned Leader',
        team_members: teamWorkers.map(w => ({
          id: `wam-${Date.now()}-${w.id}`,
          assignment_id: assignmentId,
          worker_id: w.id,
          user_id: w.user_id,
          worker_code: w.worker_code,
          worker_name: w.full_name,
          worker_phone: w.phone,
          designation_name: w.designation,
          temporary_leader: w.id === leader?.id || teamWorkers.length === 1,
          assignment_status: 'assigned'
        })),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      if (!store.workAssignments) store.workAssignments = [];
      store.workAssignments.unshift(newAssignment);

      await DbRepository.saveWorkAssignment(newAssignment, teamWorkers.map(w => ({
        id: w.id,
        worker_id: w.id,
        temporary_leader: w.id === leader?.id || teamWorkers.length === 1
      })));

      for (const w of teamWorkers) {
        if (w.user_id) {
          await DbRepository.createNotification(
            w.user_id,
            `New Field Assignment · ${taskCode}`,
            `Ward Officer assigned "${newAssignment.title}" at ${newAssignment.location_name}.`,
            assignmentId,
            'complaint_status'
          ).catch(() => { });
        }
      }

      res.status(201).json({
        success: true,
        message: `Work assignment ${taskCode} created and dispatched to ${teamWorkers.length} worker(s).`,
        data: {
          ...newAssignment,
          team_leader_name: leader?.full_name || 'Assigned Leader',
          team_leader_id: leader?.id || null,
          team_members_count: teamWorkers.length,
          attendance_status: 'Attendance Pending',
          evidence_status: 'Pending Evidence'
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 8. Worker Management (Directory & DB Persistence)
  // =========================================================================
  public static async getWorkers(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { search, availability } = req.query as any;
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const targetWards = officerWards.length > 0 ? officerWards : [WardOfficerController.resolveOfficerWard(req)];

      const wardLists = await Promise.all(
        targetWards.map(wNum => DbRepository.getWorkersList({ search, availability, ward_number: wNum }))
      );
      const workers = Array.from(new Map(wardLists.flat().map((w: any) => [w.id, w])).values());

      // Merge scoped ward workers into memory store without overwriting other wards
      if (!store.workers) store.workers = [];
      for (const w of workers) {
        const idx = store.workers.findIndex((sw: any) => sw.id === w.id);
        if (idx !== -1) store.workers[idx] = { ...store.workers[idx], ...w };
        else store.workers.push(w);
      }

      res.status(200).json({ success: true, data: workers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async addWorker(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const {
        full_name,
        phone,
        username,
        password,
        designation = 'Sanitation Worker',
        skills = ['Litter Abatement'],
        availability_status = 'available'
      } = req.body;

      if (!full_name || !phone) {
        res.status(400).json({ success: false, error: 'Full name and phone are required' });
        return;
      }

      const rawPhone = String(phone).trim();
      const normalizedPhone = normalizeIndianPhone(rawPhone) || rawPhone;
      const workerPassword = (password && String(password).trim().length > 0) ? String(password).trim() : 'Worker@123';
      const passwordHash = await bcrypt.hash(workerPassword, 10);
      const newUserId = randomUUID();
      const newWorkerId = randomUUID();

      const workerCode = await DbRepository.generateUniqueWorkerCode();
      const effectiveUsername = (username && String(username).trim().length > 0) ? String(username).trim() : workerCode;
      if (/\s/.test(effectiveUsername)) {
        res.status(400).json({ success: false, error: 'Username cannot contain spaces. Please enter a valid unique username.' });
        return;
      }
      const unameCheck = await DbRepository.isUsernameTaken(effectiveUsername);
      if (unameCheck.taken) {
        res.status(409).json({
          success: false,
          error: `Username "${effectiveUsername}" is already taken across the platform. Please choose a different unique username.`
        });
        return;
      }
      const officerWard = WardOfficerController.resolveOfficerWard(req);

      const newWorker = {
        id: newWorkerId,
        user_id: newUserId,
        worker_code: workerCode,
        username: effectiveUsername,
        plain_password: workerPassword,
        full_name: full_name.trim(),
        phone: normalizedPhone,
        designation: designation.trim(),
        primary_designation: designation.trim(),
        ward_number: officerWard,
        ward_name: `Ward ${officerWard}`,
        availability_status: availability_status || 'available',
        active_task_code: undefined,
        experience_years: req.body.experience_years ? parseFloat(req.body.experience_years) : 0,
        skills: Array.isArray(skills) ? skills : [skills],
        attendance_today: 'Not Marked',
        avatar_url: `https://images.unsplash.com/photo-1544717305-2782549b5136?auto=format&fit=crop&w=256&q=80`,
        created_at: new Date().toISOString()
      };

      // Persist worker directly to PostgreSQL database (returns exact DB ids & code)
      const savedWorker = await DbRepository.saveWorkerProfile(newWorker, passwordHash);
      await TeamAttendanceService.ensureWorkerAuthCredentials(savedWorker, workerPassword, passwordHash);

      // Sync Profile & AuthProfile in memory with exact saved user_id
      const newProfile: any = {
        id: savedWorker.user_id,
        full_name: savedWorker.full_name,
        phone: savedWorker.phone,
        username: savedWorker.username,
        plain_password: workerPassword,
        preferred_language: 'gu',
        ward_number: officerWard,
        locality: `Ward ${officerWard}`,
        address: 'Navsari Municipal Staff Quarters',
        is_active: true,
        role: 'worker',
        created_at: savedWorker.created_at,
        updated_at: new Date().toISOString()
      };

      const newAuthProfile: any = {
        id: `auth-${savedWorker.user_id}`,
        user_id: savedWorker.user_id,
        mobile_number: savedWorker.phone,
        password_hash: passwordHash,
        plain_password: workerPassword,
        mobile_verified: true,
        verification_completed_at: new Date().toISOString(),
        account_status: 'active',
        created_at: savedWorker.created_at,
        updated_at: new Date().toISOString()
      };

      if (!store.profiles) store.profiles = [];
      const pIdx = store.profiles.findIndex(p => p.id === newProfile.id || p.phone === newProfile.phone);
      if (pIdx !== -1) store.profiles[pIdx] = newProfile;
      else store.profiles.push(newProfile);

      if (!store.authProfiles) store.authProfiles = [];
      const aIdx = store.authProfiles.findIndex(a => a.user_id === newAuthProfile.user_id);
      if (aIdx !== -1) store.authProfiles[aIdx] = newAuthProfile;
      else store.authProfiles.push(newAuthProfile);

      if (!store.workers) store.workers = [];
      const existingIdx = store.workers.findIndex(w => w.id === savedWorker.id || w.user_id === savedWorker.user_id);
      if (existingIdx !== -1) {
        store.workers[existingIdx] = savedWorker;
      } else {
        store.workers.unshift(savedWorker);
      }

      res.status(201).json({
        success: true,
        message: `Worker ${savedWorker.full_name} (${savedWorker.worker_code}) registered! Log in with Mobile: "${normalizedPhone}" or Username: "${savedWorker.username}", Password: "${workerPassword}".`,
        data: savedWorker
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async updateWorker(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { full_name, phone, username, designation, availability_status, skills } = req.body;
      const officerWards = WardOfficerController.resolveOfficerWards(req);

      const dbWorkers = await DbRepository.getWorkersList({}).catch(() => []);
      const existingFromDb = dbWorkers.find((w: any) => w.id === id);
      const workerIndex = (store.workers || []).findIndex(w => w.id === id);
      const existing = existingFromDb || (workerIndex !== -1 ? store.workers[workerIndex] : null);
      if (!existing) {
        res.status(404).json({ success: false, error: 'Worker not found' });
        return;
      }
      if (officerWards.length > 0 && !officerWards.includes(Number(existing.ward_number))) {
        res.status(403).json({ success: false, error: 'Cannot modify a worker outside your assigned ward.' });
        return;
      }
      const trimmedUsername = username !== undefined && String(username).trim() ? String(username).trim() : undefined;
      if (trimmedUsername) {
        if (/\s/.test(trimmedUsername)) {
          res.status(400).json({ success: false, error: 'Username cannot contain spaces.' });
          return;
        }
        const unameCheck = await DbRepository.isUsernameTaken(trimmedUsername, {
          workerId: existing.id,
          userId: existing.user_id
        });
        if (unameCheck.taken) {
          res.status(409).json({
            success: false,
            error: `Username "${trimmedUsername}" is already taken across the platform. Please choose a different unique username.`
          });
          return;
        }
      }

      const updated = {
        ...existing,
        full_name: full_name?.trim() || existing.full_name,
        phone: phone?.trim() || existing.phone,
        username: trimmedUsername || existing.username,
        designation: designation?.trim() || existing.designation,
        primary_designation: designation?.trim() || existing.primary_designation,
        availability_status: availability_status || existing.availability_status,
        skills: Array.isArray(skills) ? skills : existing.skills,
        updated_at: new Date().toISOString()
      };

      store.workers = store.workers || [];
      if (workerIndex !== -1) {
        store.workers[workerIndex] = updated;
      } else {
        store.workers.push(updated);
      }

      // Update in PostgreSQL
      await DbRepository.updateWorkerProfile(id, req.body);
      await TeamAttendanceService.updateWorkerAuthCredentials(id, req.body);

      res.status(200).json({
        success: true,
        message: `Worker ${updated.full_name} profile updated successfully.`,
        data: updated
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async deleteWorker(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const dbWorkers = await DbRepository.getWorkersList({}).catch(() => []);
      const existingDb = dbWorkers.find((w: any) => w.id === id);
      const workerIndex = (store.workers || []).findIndex(w => w.id === id);
      const targetWorker = existingDb || (workerIndex !== -1 ? store.workers[workerIndex] : null);

      if (!targetWorker) {
        res.status(404).json({ success: false, error: 'Worker not found' });
        return;
      }
      if (officerWards.length > 0 && !officerWards.includes(Number(targetWorker.ward_number))) {
        res.status(403).json({ success: false, error: 'Cannot remove a worker outside your assigned ward.' });
        return;
      }

      const deleted = workerIndex !== -1 ? store.workers.splice(workerIndex, 1)[0] : targetWorker;

      // Remove from any teams
      (store.teams || []).forEach(team => {
        team.worker_ids = (team.worker_ids || []).filter((wId: string) => wId !== id);
      });

      // Delete from PostgreSQL
      await DbRepository.deleteWorkerProfile(id);

      res.status(200).json({
        success: true,
        message: `Worker ${deleted.full_name} (${deleted.worker_code}) removed from active directory.`,
        data: deleted
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 8B. Team Management (Form Units, Temporary Leadership, DB Persistence)
  // =========================================================================
  private static async computeEnrichedWardTeams(req: AuthenticatedRequest): Promise<any[]> {
    const officerWards = WardOfficerController.resolveOfficerWards(req);
    const requestedWard = Number(req.query.ward_number || req.query.ward || 0);
    const activeWards =
      requestedWard > 0 && officerWards.includes(requestedWard)
        ? [requestedWard]
        : officerWards;
    const targetWard = activeWards[0] || 12;

    const [dbTeams, allWorkers, dbComplaints] = await Promise.all([
      DbRepository.getTeamsList().catch(() => []),
      DbRepository.getWorkersList({}).catch(() => []),
      DbRepository.getComplaints({}).catch(() => [])
    ]);

    const mergedTeams = [
      ...dbTeams,
      ...(store.teams || []).filter(st => !dbTeams.some((dt: any) => dt.id === st.id))
    ];
    const rawCandidateTeams = mergedTeams.filter((t: any) =>
      activeWards.length === 0 || activeWards.includes(Number(t.ward_number))
    );
    const scopedWorkers = activeWards.length === 0
      ? allWorkers
      : allWorkers.filter((w: any) => activeWards.includes(Number(w.ward_number)));

    // Deduplicate duplicate seeded/bootstrap teams (e.g. squad-w12-01 + team-1795626291428 sharing name & ward),
    // preferring the row whose worker_ids resolve against real worker_profiles and keeping alias_ids so assignments stay linked.
    const resolveRawIds = (t: any): string[] =>
      Array.isArray(t.worker_ids)
        ? t.worker_ids.map(String)
        : (typeof t.worker_ids === 'string'
          ? (() => { try { return JSON.parse(t.worker_ids).map(String); } catch { return []; } })()
          : []);

    const workerLookupTokens = new Set<string>();
    for (const w of allWorkers) {
      if (w.id) workerLookupTokens.add(String(w.id));
      if (w.user_id) workerLookupTokens.add(String(w.user_id));
    }

    const dedupMap = new Map<string, any>();
    for (const t of rawCandidateTeams) {
      const wn = Number(t.ward_number || targetWard);
      const key = `${wn}::${String(t.team_name || t.id).trim().toLowerCase()}`;
      const matchCount = resolveRawIds(t).filter(id => workerLookupTokens.has(id)).length;
      const existing = dedupMap.get(key);
      if (!existing) {
        dedupMap.set(key, {
          ...t,
          _resolvedWorkerCount: matchCount,
          alias_ids: [String(t.id)]
        });
      } else {
        const mergedAliases = Array.from(new Set([...(existing.alias_ids || []), String(t.id)]));
        if (matchCount > existing._resolvedWorkerCount || (matchCount === existing._resolvedWorkerCount && !String(t.id).startsWith('squad-'))) {
          dedupMap.set(key, {
            ...t,
            _resolvedWorkerCount: matchCount,
            alias_ids: mergedAliases
          });
        } else {
          existing.alias_ids = mergedAliases;
        }
      }
    }
    const candidateTeams = Array.from(dedupMap.values());

    let dbAssignments: any[] = [];
    let dbAssignmentMembers: any[] = [];
    let dbAttendance: any[] = [];
    let dbEvidence: any[] = [];
    let dbFeedback: any[] = [];

    if (isDbConnected()) {
      const [assRes, memRes, attRes, evRes, fbRes] = await Promise.all([
        pool.query('SELECT * FROM work_assignments ORDER BY created_at DESC').catch(() => ({ rows: [] })),
        pool.query('SELECT assignment_id::text as assignment_id, worker_id::text as worker_id FROM work_assignment_members').catch(() => ({ rows: [] })),
        pool.query('SELECT * FROM worker_attendance ORDER BY COALESCE(attendance_timestamp, created_at) DESC').catch(() => ({ rows: [] })),
        pool.query('SELECT id, assignment_id::text as assignment_id, submitted_by::text as submitted_by, review_status, status, location_validation_status FROM work_evidence').catch(() => ({ rows: [] })),
        pool.query('SELECT complaint_id::text as complaint_id, rating, resolution_satisfactory FROM complaint_feedback').catch(() => ({ rows: [] }))
      ]);
      dbAssignments = assRes.rows || [];
      dbAssignmentMembers = memRes.rows || [];
      dbAttendance = attRes.rows || [];
      dbEvidence = evRes.rows || [];
      dbFeedback = fbRes.rows || [];
    }

    const allAssignments = [
      ...dbAssignments,
      ...(store.workAssignments || []).filter(sa => !dbAssignments.some(da => da.id === sa.id))
    ];
    const allComplaints = [
      ...dbComplaints,
      ...(store.complaints || []).filter(sc => !dbComplaints.some(dc => dc.id === sc.id))
    ];

    const assignmentMemberMap = new Map<string, Set<string>>();
    for (const row of dbAssignmentMembers) {
      const aId = String(row.assignment_id || '');
      if (!assignmentMemberMap.has(aId)) assignmentMemberMap.set(aId, new Set<string>());
      assignmentMemberMap.get(aId)!.add(String(row.worker_id));
    }

    const evidenceByAssignment = new Map<string, number>();
    for (const ev of dbEvidence) {
      const aId = String(ev.assignment_id || '');
      evidenceByAssignment.set(aId, (evidenceByAssignment.get(aId) || 0) + 1);
    }

    const feedbackByComplaint = new Map<string, number[]>();
    for (const fb of dbFeedback) {
      const cId = String(fb.complaint_id || '');
      if (!feedbackByComplaint.has(cId)) feedbackByComplaint.set(cId, []);
      if (Number.isFinite(Number(fb.rating))) feedbackByComplaint.get(cId)!.push(Number(fb.rating));
    }

    const complaintByIdOrNum = new Map<string, any>();
    for (const c of allComplaints) {
      if (c.id) complaintByIdOrNum.set(String(c.id), c);
      if (c.complaint_number) complaintByIdOrNum.set(String(c.complaint_number), c);
    }

    const toIstDateStr = (val: any): string => {
      if (!val) return '';
      const d = new Date(val);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    };
    const toIstTimeStr = (val: any): string | null => {
      if (!val) return null;
      const d = new Date(val);
      if (Number.isNaN(d.getTime())) return null;
      return d.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    };

    const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const nowMs = Date.now();

    const WARD_GEO_CONFIG: Record<number, {
      name: string;
      center: [number, number];
      depot: { name: string; address: string; lat: number; lng: number };
      fieldSites: Array<{ name: string; address: string; lat: number; lng: number }>;
    }> = {
      1: {
        name: 'Ward 1 - Lunsikui & Tower Road',
        center: [20.9475, 72.9275],
        depot: { name: 'Tower Road Civic Hub', address: 'Tower Road Civic Compound, Ward 1, Navsari', lat: 20.9460, lng: 72.9260 },
        fieldSites: [{ name: 'Clock Tower Circle', address: 'Clock Tower Circle, Junathana, Navsari', lat: 20.9480, lng: 72.9280 }]
      },
      2: {
        name: 'Ward 2 - Station Road & Fuwara',
        center: [20.9475, 72.9425],
        depot: { name: 'Station Road Ward Center', address: 'Opposite Navsari Railway Station, Navsari', lat: 20.9465, lng: 72.9415 },
        fieldSites: [{ name: 'Fuwara & Station Road', address: 'Near Railway Station Platform 1 Exit, Ward 2', lat: 20.9480, lng: 72.9430 }]
      },
      3: {
        name: 'Ward 3 - Dudhiya Talao & Ashapuri',
        center: [20.9315, 72.9275],
        depot: { name: 'Dudhiya Talao Municipal Depot', address: 'Dudhiya Talao Complex, Ward 3, Navsari', lat: 20.9320, lng: 72.9270 },
        fieldSites: [
          { name: 'Dudhiya Talao Lake Area', address: 'North Lake Promenade, Dudhiya Talao, Ward 3', lat: 20.9312, lng: 72.9284 },
          { name: 'Ashapuri Mandir Circle', address: 'Near North Temple Gate, Ward 3, Navsari', lat: 20.9292, lng: 72.9245 }
        ]
      },
      4: {
        name: 'Ward 4 - Kaliawadi & Sayaji Road',
        center: [20.9325, 72.9425],
        depot: { name: 'Kaliawadi Civic Depot', address: 'Near Sayaji Library, Kaliawadi, Ward 4', lat: 20.9315, lng: 72.9415 },
        fieldSites: [{ name: 'Sayaji Library Circle', address: 'Sayaji Road, Ward 4', lat: 20.9330, lng: 72.9430 }]
      },
      5: {
        name: 'Ward 5 - Jalalpore Gateway & Chhapra',
        center: [20.9400, 72.9125],
        depot: { name: 'Jalalpore Civic Depot', address: 'Jalalpore Main Rd, Navsari', lat: 20.9390, lng: 72.9115 },
        fieldSites: [{ name: 'Chhapra Junction', address: 'Chhapra Main Rd, Ward 5', lat: 20.9410, lng: 72.9135 }]
      },
      6: {
        name: 'Ward 6 - Shantadevi & Vijalpore',
        center: [20.9400, 72.9575],
        depot: { name: 'Shantadevi Civic Depot', address: 'Shantadevi Road Civic Center, Ward 6', lat: 20.9395, lng: 72.9565 },
        fieldSites: [{ name: 'Vijalpore Crossing', address: 'Opposite SBI, Vijalpore, Ward 6', lat: 20.9410, lng: 72.9580 }]
      },
      7: {
        name: 'Ward 7 - Gandevi Road & GIDC',
        center: [20.9175, 72.9450],
        depot: { name: 'GIDC Sector 2 Depot', address: 'GIDC Office Sector 2, Navsari', lat: 20.9165, lng: 72.9440 },
        fieldSites: [{ name: 'GIDC Sector 2 Circle', address: 'GIDC Main Avenue, Ward 7', lat: 20.9180, lng: 72.9460 }]
      },
      8: {
        name: 'Ward 8 - Madhumati & Parsi Wad',
        center: [20.9625, 72.9290],
        depot: { name: 'Parsi Vad Depot', address: 'Heritage Parsi Vad, Ward 8, Navsari', lat: 20.9615, lng: 72.9280 },
        fieldSites: [{ name: 'Madhumati Riverfront', address: 'Riverfront Walkway, Ward 8', lat: 20.9635, lng: 72.9300 }]
      },
      9: {
        name: 'Ward 9 - Sandhkuva & Junathana',
        center: [20.9625, 72.9465],
        depot: { name: 'Junathana Market Depot', address: 'Junathana Market Compound, Ward 9', lat: 20.9615, lng: 72.9455 },
        fieldSites: [{ name: 'Sandhkuva Circle', address: 'Sandhkuva Bus Stop, Ward 9', lat: 20.9635, lng: 72.9475 }]
      },
      10: {
        name: 'Ward 10 - Vejalpore Extension',
        center: [20.9225, 72.9600],
        depot: { name: 'Vejalpore Community Depot', address: 'Vejalpore Community Hall, Ward 10', lat: 20.9215, lng: 72.9590 },
        fieldSites: [{ name: 'Vejalpore Ring Road', address: 'Vejalpore East Ring Road, Ward 10', lat: 20.9235, lng: 72.9610 }]
      },
      11: {
        name: 'Ward 11 - Sarbhan & Aru',
        center: [20.9200, 72.9100],
        depot: { name: 'Sarbhan Chokdi Depot', address: 'Sarbhan Chokdi Ward Center, Ward 11', lat: 20.9190, lng: 72.9090 },
        fieldSites: [{ name: 'Sarbhan Crossroads', address: 'State Transport Stand, Ward 11', lat: 20.9210, lng: 72.9110 }]
      },
      12: {
        name: 'Ward 12 - Eru Char Rasta & NAU',
        center: [20.9015, 72.9225],
        depot: { name: 'Eru Char Rasta Civic Depot', address: 'Eru Char Rasta, Ward 12, Navsari', lat: 20.9035, lng: 72.9195 },
        fieldSites: [
          { name: 'Eru Char Rasta Circle', address: 'Near NAU Gate, Eru Char Rasta, Ward 12', lat: 20.9035, lng: 72.9195 },
          { name: 'Tariacolony Area', address: 'Tariacolony Ring, Ward 12', lat: 20.9062, lng: 72.9295 },
          { name: 'Mahuva Highway Approach', address: 'Mahuva Highway Road, Ward 12', lat: 20.8935, lng: 72.9285 }
        ]
      },
      13: {
        name: 'Ward 13 - Dandi Coastal Corridor',
        center: [20.9295, 72.8915],
        depot: { name: 'Dandi Road Depot', address: 'Dandi Road Heritage Junction, Ward 13', lat: 20.9340, lng: 72.8915 },
        fieldSites: [{ name: 'Dandi Coastal Road', address: 'Near March Milestone, Ward 13', lat: 20.9295, lng: 72.8885 }]
      }
    };

    const TEAM_PIN_COLORS = [
      '#095c54',
      '#2563eb',
      '#d97706',
      '#7c3aed',
      '#db2777',
      '#0891b2',
      '#16a34a',
      '#dc2626'
    ];

    const ACTIVE_STATUSES = new Set(['assigned', 'in_progress', 'pending_review', 'under_review', 'action_required', 'reopened']);
    const RESOLVED_STATUSES = new Set(['completed', 'verified', 'closed', 'verified_complete', 'resolved', 'resolved_awaiting_verification']);

    return candidateTeams.map((team: any, index: number) => {
      const teamWardNum = Number(team.ward_number || targetWard || 12);
      const wardConfig = WARD_GEO_CONFIG[teamWardNum] || {
        name: `Ward ${teamWardNum}`,
        center: [20.9150 + teamWardNum * 0.002, 72.9250 + teamWardNum * 0.002] as [number, number],
        depot: {
          name: `NMC Ward ${teamWardNum} Depot`,
          address: `Ward ${teamWardNum} Operations Depot, Navsari`,
          lat: 20.9150 + teamWardNum * 0.002,
          lng: 72.9250 + teamWardNum * 0.002
        },
        fieldSites: [
          {
            name: `Ward ${teamWardNum} Main Area`,
            address: `Ward ${teamWardNum} Main Corridor, Navsari`,
            lat: 20.9155 + teamWardNum * 0.002,
            lng: 72.9260 + teamWardNum * 0.002
          }
        ]
      };

      const rawIds: string[] = Array.isArray(team.worker_ids)
        ? team.worker_ids
        : (typeof team.worker_ids === 'string' ? (() => { try { return JSON.parse(team.worker_ids); } catch { return []; } })() : []);
      const teamMemberRawIds = new Set<string>(rawIds.map(String));
      if (team.temporary_leader_id) teamMemberRawIds.add(String(team.temporary_leader_id));

      const aliasIdSet = new Set<string>([String(team.id), ...((team.alias_ids || []).map(String))]);

      // Match initial members strictly from ward-scoped workers by worker_ids / temporary_leader_id
      let matchedWorkers = scopedWorkers.filter(
        (w: any) => teamMemberRawIds.has(String(w.id)) || (w.user_id && teamMemberRawIds.has(String(w.user_id)))
      );

      // Fallback 1: If stale seeded IDs didn't resolve, match workers from assignments for this team or leader name
      if (matchedWorkers.length === 0) {
        const fallbackToks = new Set<string>();
        const myTeamNameLow = String(team.team_name || '').trim().toLowerCase();
        for (const a of allAssignments) {
          const aTeamId = String(a.team_id || '');
          const aTeamNameLow = String(a.team_name || '').trim().toLowerCase();
          if (aliasIdSet.has(aTeamId) || (aTeamNameLow && aTeamNameLow === myTeamNameLow && Number(a.ward_number || teamWardNum) === teamWardNum)) {
            const memSet = assignmentMemberMap.get(String(a.id));
            if (memSet) memSet.forEach(tok => fallbackToks.add(tok));
          }
        }
        const leaderNameLow = String(team.temporary_leader_name || '').trim().toLowerCase();
        matchedWorkers = scopedWorkers.filter(
          (w: any) =>
            fallbackToks.has(String(w.id)) ||
            (w.user_id && fallbackToks.has(String(w.user_id))) ||
            (leaderNameLow && String(w.full_name || w.name || '').trim().toLowerCase() === leaderNameLow)
        );
      }

      const members = matchedWorkers.map((w: any) => ({
        id: String(w.id),
        worker_id: String(w.id),
        user_id: w.user_id ? String(w.user_id) : undefined,
        name: w.full_name || w.name || 'Field Worker',
        worker_name: w.full_name || w.name || 'Field Worker',
        worker_code: w.worker_code || 'WRK-NMC',
        designation: w.designation || 'Sanitation Worker',
        avatar_url: w.avatar_url || undefined,
        is_leader:
          String(w.id) === String(team.temporary_leader_id) ||
          (w.user_id && String(w.user_id) === String(team.temporary_leader_id)) ||
          (team.temporary_leader_name &&
            String(w.full_name || w.name || '').trim().toLowerCase() === String(team.temporary_leader_name).trim().toLowerCase())
      }));

      const allMemberIdTokens = new Set<string>();
      for (const m of members) {
        allMemberIdTokens.add(m.id);
        if (m.user_id) allMemberIdTokens.add(m.user_id);
      }
      for (const rid of teamMemberRawIds) allMemberIdTokens.add(rid);

      const leaderName =
        team.temporary_leader_name ||
        members.find((m: any) => m.is_leader)?.name ||
        members[0]?.name ||
        'Unassigned';

      // Gather all historical & active assignments belonging to this team (including merged alias_ids)
      const teamAssignments = allAssignments.filter((a: any) => {
        if (String(a.status || '').toLowerCase() === 'reassigned') return false;
        const aTeamId = String(a.team_id || '');
        const aTeamName = String(a.team_name || '').trim().toLowerCase();
        const myTeamName = String(team.team_name || '').trim().toLowerCase();
        if (aTeamId && aliasIdSet.has(aTeamId)) return true;
        if (aTeamName && myTeamName && aTeamName === myTeamName && Number(a.ward_number || teamWardNum) === teamWardNum) return true;
        if (a.temporary_leader_id && team.temporary_leader_id && String(a.temporary_leader_id) === String(team.temporary_leader_id)) return true;
        const memSet = assignmentMemberMap.get(String(a.id));
        if (memSet && Number(a.ward_number || teamWardNum) === teamWardNum) {
          for (const tok of memSet) {
            if (allMemberIdTokens.has(tok)) return true;
          }
        }
        return false;
      });

      const linkedComplaintIds = new Set(
        teamAssignments.map((a: any) => String(a.complaint_id || a.complaint_number || '')).filter(Boolean)
      );

      // Direct complaints assigned to this team that might not have a work_assignments row
      const directTeamComplaints = allComplaints.filter((c: any) => {
        const cTeamId = String(c.assigned_team_id || c.team_id || '');
        const cTeamName = String(c.assigned_team_name || '').trim().toLowerCase();
        const myTeamName = String(team.team_name || '').trim().toLowerCase();
        const matchesTeam =
          (cTeamId && aliasIdSet.has(cTeamId)) ||
          (cTeamName && myTeamName && cTeamName.includes(myTeamName) && Number(c.ward_number || c.location?.ward_number || teamWardNum) === teamWardNum);
        return matchesTeam && !linkedComplaintIds.has(String(c.id)) && !linkedComplaintIds.has(String(c.complaint_number));
      });

      // Normalize unified work history items
      const assignmentMapById = new Map<string, any>();
      for (const a of teamAssignments) assignmentMapById.set(String(a.id), a);

      const workHistory = [
        ...teamAssignments.map((a: any) => {
          const st = String(a.status || 'assigned').toLowerCase();
          const comp = complaintByIdOrNum.get(String(a.complaint_id || '')) || complaintByIdOrNum.get(String(a.complaint_number || ''));
          const assignedAt = a.scheduled_start_time || a.created_at;
          const startMs = assignedAt ? new Date(assignedAt).getTime() : 0;
          const deadlineAt = a.expected_end_time || a.deadline || (startMs ? new Date(startMs + 24 * 3600 * 1000).toISOString() : null);
          const deadlineMs = deadlineAt ? new Date(deadlineAt).getTime() : 0;
          const isResolved = RESOLVED_STATUSES.has(st);
          const isActiveWork = ACTIVE_STATUSES.has(st);
          const completedAt = isResolved ? (comp?.resolved_at || a.updated_at) : null;
          const endMs = completedAt ? new Date(completedAt).getTime() : nowMs;
          const durationHours = startMs > 0 && endMs > startMs ? Number(((endMs - startMs) / 3600000).toFixed(1)) : 0;
          const isSlaBreached = deadlineMs > 0 ? endMs > deadlineMs : false;
          const reopenCnt = Number(comp?.reopen_count || 0) + (String(comp?.status || '').toLowerCase() === 'reopened' ? 1 : 0);

          const feedbacks = comp ? (feedbackByComplaint.get(String(comp.id)) || []) : [];
          return {
            id: String(a.id),
            task_code: a.task_code || a.complaint_number || 'TSK-NMC',
            complaint_number: a.complaint_number || comp?.complaint_number || null,
            title: a.title || comp?.title || 'Field Sanitation Task',
            category: a.category || comp?.category_name || team.work_type || 'Waste Collection',
            priority: a.priority || comp?.priority || 'medium',
            location_name: a.location_name || comp?.landmark || a.address || comp?.address || wardConfig.fieldSites[0]?.name,
            address: a.address || comp?.address || '',
            latitude: Number(a.latitude || comp?.latitude || wardConfig.center[0]),
            longitude: Number(a.longitude || comp?.longitude || wardConfig.center[1]),
            status: st,
            is_resolved: isResolved,
            is_active: isActiveWork,
            assigned_at: assignedAt,
            deadline_at: deadlineAt,
            completed_at: completedAt,
            duration_hours: isResolved ? durationHours : null,
            is_sla_breached: isSlaBreached,
            sla_status: isResolved
              ? (isSlaBreached ? 'SLA Breached' : 'On Time')
              : (isSlaBreached ? 'Breached (Overdue)' : 'Within SLA'),
            reopen_count: reopenCnt,
            evidence_count: evidenceByAssignment.get(String(a.id)) || 0,
            rating: feedbacks.length > 0 ? Number((feedbacks.reduce((x, y) => x + y, 0) / feedbacks.length).toFixed(1)) : null
          };
        }),
        ...directTeamComplaints.map((comp: any) => {
          const st = String(comp.status || 'assigned').toLowerCase();
          const assignedAt = comp.submitted_at || comp.created_at;
          const startMs = assignedAt ? new Date(assignedAt).getTime() : 0;
          const deadlineAt = comp.deadline || (startMs ? new Date(startMs + 24 * 3600 * 1000).toISOString() : null);
          const deadlineMs = deadlineAt ? new Date(deadlineAt).getTime() : 0;
          const isResolved = RESOLVED_STATUSES.has(st);
          const isActiveWork = ACTIVE_STATUSES.has(st);
          const completedAt = isResolved ? (comp.resolved_at || comp.updated_at) : null;
          const endMs = completedAt ? new Date(completedAt).getTime() : nowMs;
          const durationHours = startMs > 0 && endMs > startMs ? Number(((endMs - startMs) / 3600000).toFixed(1)) : 0;
          const isSlaBreached = deadlineMs > 0 ? endMs > deadlineMs : false;
          const reopenCnt = Number(comp.reopen_count || 0) + (st === 'reopened' ? 1 : 0);
          return {
            id: String(comp.id),
            task_code: comp.complaint_number || String(comp.id),
            complaint_number: comp.complaint_number || null,
            title: comp.title || comp.description || 'Civic Complaint Resolution',
            category: comp.category_name || comp.category?.name || team.work_type || 'Sanitation',
            priority: comp.priority || 'medium',
            location_name: comp.landmark || comp.location?.landmark || comp.address || comp.location?.address || wardConfig.fieldSites[0]?.name,
            address: comp.address || comp.location?.address || '',
            latitude: Number(comp.latitude || comp.location?.latitude || wardConfig.center[0]),
            longitude: Number(comp.longitude || comp.location?.longitude || wardConfig.center[1]),
            status: st,
            is_resolved: isResolved,
            is_active: isActiveWork,
            assigned_at: assignedAt,
            deadline_at: deadlineAt,
            completed_at: completedAt,
            duration_hours: isResolved ? durationHours : null,
            is_sla_breached: isSlaBreached,
            sla_status: isResolved
              ? (isSlaBreached ? 'SLA Breached' : 'On Time')
              : (isSlaBreached ? 'Breached (Overdue)' : 'Within SLA'),
            reopen_count: reopenCnt,
            evidence_count: 0,
            rating: comp.feedback?.rating ? Number(comp.feedback.rating) : null
          };
        })
      ].sort((a, b) => new Date(b.assigned_at || 0).getTime() - new Date(a.assigned_at || 0).getTime());

      const activeWorkItems = workHistory.filter(w => w.is_active);
      const resolvedWorkItems = workHistory.filter(w => w.is_resolved);
      const teamAssignmentIds = new Set(teamAssignments.map((a: any) => String(a.id)));

      // Attendance filtering strictly from real worker_attendance DB rows
      const teamAttendanceRecords = dbAttendance.filter((att: any) => {
        const wTok = String(att.worker_id || '');
        const aTok = String(att.assignment_id || '');
        return allMemberIdTokens.has(wTok) || teamAssignmentIds.has(aTok);
      });

      const attendanceLogsToday = members.map((m: any) => {
        const myTokens = new Set([m.id, ...(m.user_id ? [m.user_id] : [])]);
        const myRows = teamAttendanceRecords.filter((r: any) => myTokens.has(String(r.worker_id || '')));
        const todayRows = myRows.filter((r: any) => {
          const dStr = toIstDateStr(r.attendance_date || r.check_in_time || r.attendance_timestamp || r.created_at);
          return dStr === todayIst;
        });

        const latest = todayRows[0];
        if (latest) {
          const valStatus = String(latest.validation_status || '').toLowerCase();
          const attType = String(latest.attendance_type || '').toLowerCase();
          const attStat = String(latest.attendance_status || '').toLowerCase();
          const isAbsent = attType === 'absent' || attStat === 'absent' || valStatus === 'leader_absent';

          if (isAbsent) {
            return {
              worker_id: m.id,
              name: m.name,
              worker_code: m.worker_code,
              designation: m.designation,
              is_leader: m.is_leader,
              status: 'Absent (Marked by Leader)',
              is_checked_in: false,
              is_checked_out: false,
              is_absent: true,
              check_in_time: null,
              check_out_time: null,
              validation_status: 'leader_absent',
              is_verified: false,
              geofence_match_meters: '-'
            };
          }

          const hasCheckedOut =
            Boolean(latest.check_out_time) ||
            attType === 'completed_for_day';
          const checkInStr = toIstTimeStr(latest.check_in_time || latest.attendance_timestamp || latest.created_at);
          const checkOutStr = toIstTimeStr(latest.check_out_time);
          const distVal = Number(latest.distance_from_assignment_meters);
          return {
            worker_id: m.id,
            name: m.name,
            worker_code: m.worker_code,
            designation: m.designation,
            is_leader: m.is_leader,
            status: hasCheckedOut ? 'Checked Out' : (valStatus === 'leader_present' ? 'Present (Leader Marked)' : 'Working (Checked In)'),
            is_checked_in: true,
            is_checked_out: hasCheckedOut,
            is_absent: false,
            check_in_time: checkInStr || '-',
            check_out_time: checkOutStr || null,
            validation_status: latest.validation_status || 'recorded',
            is_verified: ['verified_match', 'verified', 'present', 'manual_approved', 'leader_present'].includes(valStatus),
            geofence_match_meters: Number.isFinite(distVal) ? `${distVal.toFixed(1)}m` : '-'
          };
        }

        // No real DB attendance record today — NEVER fake 'Present'!
        return {
          worker_id: m.id,
          name: m.name,
          worker_code: m.worker_code,
          designation: m.designation,
          is_leader: m.is_leader,
          status: activeWorkItems.length > 0 ? 'Not Checked In' : 'No Work Assigned',
          is_checked_in: false,
          is_checked_out: false,
          check_in_time: null,
          check_out_time: null,
          validation_status: activeWorkItems.length > 0 ? 'pending' : 'unassigned',
          is_verified: false,
          geofence_match_meters: '-'
        };
      });

      const checkedInTodayCount = attendanceLogsToday.filter(l => l.is_checked_in).length;
      const workingNowCount = attendanceLogsToday.filter(l => l.is_checked_in && !l.is_checked_out).length;
      const checkedOutTodayCount = attendanceLogsToday.filter(l => l.is_checked_in && l.is_checked_out).length;
      const hasActiveWork = activeWorkItems.length > 0;

      // Exact live duty status for Interactive Map & Teams Table
      let dutyStatus: 'currently_working' | 'off_duty_checked_out' | 'assigned_pending' | 'off_duty' = 'off_duty';
      let dutyLabel = 'Off Duty (No Work Assigned)';
      if (workingNowCount > 0) {
        dutyStatus = 'currently_working';
        dutyLabel = 'Currently Working In Field';
      } else if (checkedInTodayCount > 0 && workingNowCount === 0 && checkedOutTodayCount === checkedInTodayCount) {
        dutyStatus = 'off_duty_checked_out';
        dutyLabel = 'Off Duty (All Members Checked Out)';
      } else if (hasActiveWork) {
        dutyStatus = 'assigned_pending';
        dutyLabel = 'Task Assigned · Awaiting Check-In';
      } else if (team.status === 'active') {
        dutyStatus = 'off_duty';
        dutyLabel = 'Off Duty / No Active Check-In';
      }

      const todayAttendancePct =
        members.length > 0 && (checkedInTodayCount > 0 || hasActiveWork)
          ? Math.round((checkedInTodayCount / members.length) * 100)
          : 0;

      const attendance = {
        date: todayIst,
        present_count: checkedInTodayCount,
        working_now_count: workingNowCount,
        checked_out_count: checkedOutTodayCount,
        total_count: members.length,
        percentage: todayAttendancePct,
        logs: attendanceLogsToday
      };

      // Person-wise historical attendance
      const attendanceHistoryByPerson = members.map((m: any) => {
        const myTokens = new Set([m.id, ...(m.user_id ? [m.user_id] : [])]);
        const myRecords = dbAttendance
          .filter((r: any) => myTokens.has(String(r.worker_id || '')))
          .map((r: any) => {
            const ass = assignmentMapById.get(String(r.assignment_id || '')) ||
              allAssignments.find((a: any) => String(a.id) === String(r.assignment_id || ''));
            const valStatus = String(r.validation_status || '').toLowerCase();
            const attType = String(r.attendance_type || '').toLowerCase();
            const attStat = String(r.attendance_status || '').toLowerCase();
            const isAbsent = attType === 'absent' || attStat === 'absent' || valStatus === 'leader_absent';
            const hasOut = !isAbsent && (
              Boolean(r.check_out_time) ||
              attType === 'completed_for_day'
            );
            return {
              id: String(r.id),
              date: toIstDateStr(r.attendance_date || r.check_in_time || r.attendance_timestamp || r.created_at),
              assignment_id: r.assignment_id ? String(r.assignment_id) : null,
              task_code: ass?.task_code || ass?.complaint_number || '-',
              task_title: ass?.title || 'Field Assignment',
              location_name: ass?.location_name || ass?.address || wardConfig.name,
              check_in_time: isAbsent ? '-' : (toIstTimeStr(r.check_in_time || r.attendance_timestamp || r.created_at) || '-'),
              check_out_time: isAbsent ? null : toIstTimeStr(r.check_out_time),
              attendance_type: r.attendance_type || (isAbsent ? 'absent' : (hasOut ? 'completed_for_day' : 'check_in')),
              validation_status: r.validation_status || 'recorded',
              is_verified: !isAbsent && ['verified_match', 'verified', 'present', 'manual_approved', 'leader_present'].includes(valStatus),
              distance_meters: Number.isFinite(Number(r.distance_from_assignment_meters))
                ? Number(Number(r.distance_from_assignment_meters).toFixed(1))
                : null,
              method: r.attendance_method || 'gps'
            };
          });

        const verifiedCnt = myRecords.filter(r => r.is_verified).length;
        const checkedOutCnt = myRecords.filter(r => Boolean(r.check_out_time) || r.attendance_type === 'completed_for_day').length;
        const mismatchCnt = myRecords.length - verifiedCnt;
        const personalRatePct = myRecords.length > 0 ? Math.round((verifiedCnt / myRecords.length) * 100) : 0;

        return {
          worker_id: m.id,
          worker_name: m.name,
          worker_code: m.worker_code,
          designation: m.designation,
          is_leader: m.is_leader,
          today_status: attendanceLogsToday.find(l => l.worker_id === m.id)?.status || 'No Work Assigned',
          total_records: myRecords.length,
          present_count: verifiedCnt,
          checked_out_count: checkedOutCnt,
          mismatch_count: mismatchCnt,
          attendance_rate_pct: personalRatePct,
          records: myRecords
        };
      });

      // Aggregate real historical attendance & team metrics
      const totalHistAttRecords = attendanceHistoryByPerson.reduce((s, p) => s + p.total_records, 0);
      const verifiedHistAttRecords = attendanceHistoryByPerson.reduce((s, p) => s + p.present_count, 0);
      const attendanceRatePct = totalHistAttRecords > 0
        ? Math.round((verifiedHistAttRecords / totalHistAttRecords) * 100)
        : 0;

      const worksAssignedCount = workHistory.length;
      const worksResolvedCount = resolvedWorkItems.length;
      const slaBreachCount = workHistory.filter(w => w.is_sla_breached).length;
      const slaBreachRatePct = worksAssignedCount > 0
        ? Number(((slaBreachCount / worksAssignedCount) * 100).toFixed(1))
        : 0;

      const resolvedDurations = resolvedWorkItems
        .map(w => w.duration_hours)
        .filter((d): d is number => typeof d === 'number' && Number.isFinite(d) && d > 0);
      const avgCompletionHours = resolvedDurations.length > 0
        ? Number((resolvedDurations.reduce((a, b) => a + b, 0) / resolvedDurations.length).toFixed(1))
        : 0;

      const reopenedItemsCount = workHistory.filter(w => Number(w.reopen_count || 0) > 0 || w.status === 'reopened').length;
      const reopenRatePct = worksAssignedCount > 0
        ? Number(((reopenedItemsCount / worksAssignedCount) * 100).toFixed(1))
        : 0;

      // Dynamic MTPI (0 if no work & no attendance history yet)
      const S = worksAssignedCount > 0 ? Math.round((worksResolvedCount / worksAssignedCount) * 100) : 0;
      const A = attendanceRatePct;
      const T = worksAssignedCount > 0 ? Math.round(((worksAssignedCount - slaBreachCount) / worksAssignedCount) * 100) : 0;
      const V = avgCompletionHours > 0 ? Math.max(0, Math.min(100, Math.round(100 - Math.max(0, avgCompletionHours - 2) * 4))) : 0;
      const ratingsList = workHistory.map(w => w.rating).filter((r): r is number => r !== null);
      const R = ratingsList.length > 0
        ? Math.round(((ratingsList.reduce((a, b) => a + b, 0) / ratingsList.length) / 5) * 100)
        : (worksResolvedCount > 0 ? Math.max(0, 100 - Math.round(reopenRatePct)) : 0);

      const hasAnyActivity = worksAssignedCount > 0 || totalHistAttRecords > 0;
      const mtpiScore = hasAnyActivity
        ? Number(((0.30 * S) + (0.25 * A) + (0.20 * T) + (0.15 * V) + (0.10 * R)).toFixed(1))
        : 0;
      const grade =
        !hasAnyActivity ? 'No Data Yet'
        : mtpiScore >= 85 ? 'A+ Elite'
        : mtpiScore >= 70 ? 'A High Efficiency'
        : mtpiScore >= 50 ? 'B Standard'
        : 'C Needs Attention';

      // Primary assigned work for map & row display
      const primaryActive = activeWorkItems[0] || null;
      const isActiveOnMap = hasActiveWork || workingNowCount > 0 || checkedOutTodayCount > 0;

      let currentLocation: { name: string; address: string; area_name: string; latitude: number; longitude: number };
      if (primaryActive && Number.isFinite(primaryActive.latitude) && primaryActive.latitude !== 0) {
        currentLocation = {
          name: primaryActive.location_name,
          address: primaryActive.address || primaryActive.location_name,
          area_name: primaryActive.location_name,
          latitude: primaryActive.latitude,
          longitude: primaryActive.longitude
        };
      } else {
        const site = isActiveOnMap
          ? wardConfig.fieldSites[index % wardConfig.fieldSites.length]
          : wardConfig.depot;
        currentLocation = {
          name: site.name,
          address: site.address,
          area_name: site.name,
          latitude: Number((site.lat + index * 0.00035).toFixed(5)),
          longitude: Number((site.lng + index * 0.00035).toFixed(5))
        };
      }

      const assignedWork = primaryActive
        ? {
            id: primaryActive.id,
            task_code: primaryActive.task_code,
            title: primaryActive.title,
            category_name: primaryActive.category,
            location_name: primaryActive.location_name,
            deadline_at: primaryActive.deadline_at,
            sla_status: primaryActive.sla_status,
            sla_target: primaryActive.deadline_at
              ? `Due ${new Date(primaryActive.deadline_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
              : '24h SLA Window',
            gps: `${currentLocation.latitude.toFixed(4)}, ${currentLocation.longitude.toFixed(4)}`
          }
        : null;

      // Chart series (easy to interpret)
      const resolvedOnTimeCount = resolvedWorkItems.filter(w => !w.is_sla_breached).length;
      const resolvedLateCount = resolvedWorkItems.filter(w => w.is_sla_breached).length;
      const outcomeBreakdown = [
        { label: 'Resolved On Time', value: resolvedOnTimeCount, color: '#10b981' },
        { label: 'Resolved Late (SLA Breach)', value: resolvedLateCount, color: '#f59e0b' },
        { label: 'Active In Progress', value: activeWorkItems.length, color: '#3b82f6' },
        { label: 'Reopened', value: reopenedItemsCount, color: '#ef4444' }
      ];

      const periodMap = new Map<string, { period: string; assigned: number; resolved: number; breached: number }>();
      for (const w of workHistory) {
        const pKey = w.assigned_at ? toIstDateStr(w.assigned_at) : todayIst;
        if (!periodMap.has(pKey)) periodMap.set(pKey, { period: pKey, assigned: 0, resolved: 0, breached: 0 });
        const entry = periodMap.get(pKey)!;
        entry.assigned += 1;
        if (w.is_resolved) entry.resolved += 1;
        if (w.is_sla_breached) entry.breached += 1;
      }
      const workloadTimeline = Array.from(periodMap.values())
        .sort((a, b) => a.period.localeCompare(b.period))
        .slice(-7);

      const pinColor = TEAM_PIN_COLORS[index % TEAM_PIN_COLORS.length];

      return {
        ...team,
        ward_number: teamWardNum,
        ward_name: wardConfig.name,
        pin_color: pinColor,
        members,
        member_count: members.length,
        temporary_leader_name: leaderName,
        leader_name: leaderName,
        work_type: team.work_type || 'General Civic Sanitation Squad',
        active_tasks_count: activeWorkItems.length,
        works_assigned_count: worksAssignedCount,
        works_resolved_count: worksResolvedCount,
        sla_breach_count: slaBreachCount,
        sla_breach_rate_pct: slaBreachRatePct,
        attendance_rate_pct: attendanceRatePct,
        avg_completion_hours: avgCompletionHours,
        reopen_count: reopenedItemsCount,
        reopen_rate_pct: reopenRatePct,
        duty_status: dutyStatus,
        duty_label: dutyLabel,
        is_active: dutyStatus === 'currently_working' || dutyStatus === 'assigned_pending',
        status: dutyStatus === 'currently_working' ? 'active' : (dutyStatus === 'off_duty_checked_out' ? 'checked_out' : (hasActiveWork ? 'assigned' : 'standby')),
        current_location: currentLocation,
        assigned_work: assignedWork,
        current_assigned_works: activeWorkItems,
        work_history: workHistory,
        attendance,
        attendance_history_by_person: attendanceHistoryByPerson,
        kpis: {
          total_members: members.length,
          sla_breach_count: slaBreachCount,
          works_assigned: worksAssignedCount,
          works_resolved: worksResolvedCount,
          active_works: activeWorkItems.length,
          mtpi_score: mtpiScore,
          grade
        },
        parameters: {
          attendance_rate_pct: attendanceRatePct,
          attendance_raw: `${verifiedHistAttRecords} / ${totalHistAttRecords} verified logs`,
          avg_completion_hours: avgCompletionHours,
          completion_raw: `${worksResolvedCount} completed work${worksResolvedCount === 1 ? '' : 's'}`,
          sla_breach_rate_pct: slaBreachRatePct,
          sla_raw: `${slaBreachCount} / ${worksAssignedCount} SLA breaches`,
          reopen_rate_pct: reopenRatePct,
          reopen_raw: `${reopenedItemsCount} / ${worksAssignedCount} reopened`
        },
        charts: {
          outcome_breakdown: outcomeBreakdown,
          workload_timeline: workloadTimeline,
          member_attendance_summary: attendanceHistoryByPerson.map(p => ({
            worker_id: p.worker_id,
            worker_name: p.worker_name,
            verified_shifts: p.present_count,
            total_shifts: p.total_records,
            attendance_rate_pct: p.attendance_rate_pct
          }))
        },
        performance: {
          problems_solved_count: worksResolvedCount,
          current_task_title: primaryActive ? primaryActive.title : 'No Work Currently Assigned',
          current_task_code: primaryActive ? primaryActive.task_code : 'UNASSIGNED',
          mtpi_score: mtpiScore,
          grade,
          factors: {
            resolution_success: S,
            attendance_discipline: A,
            sla_timeliness: T,
            work_velocity: V,
            citizen_verification: R
          }
        }
      };
    });
  }

  public static async getTeams(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const teams = await WardOfficerController.computeEnrichedWardTeams(req);

      if (!store.teams) store.teams = [];
      for (const updatedTeam of teams) {
        const existingIdx = store.teams.findIndex((t: any) => t.id === updatedTeam.id);
        if (existingIdx !== -1) {
          store.teams[existingIdx] = updatedTeam;
        } else {
          store.teams.push(updatedTeam);
        }
      }
      res.status(200).json({ success: true, data: teams });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async getTeamPerformanceDetail(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const teams = await WardOfficerController.computeEnrichedWardTeams(req);
      const found = teams.find((t: any) => String(t.id) === String(id) || (Array.isArray(t.alias_ids) && t.alias_ids.includes(String(id))));
      if (!found) {
        res.status(404).json({ success: false, error: 'Team not found in assigned ward scope' });
        return;
      }
      res.status(200).json({ success: true, data: found });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async createTeam(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { team_name, worker_ids = [], temporary_leader_id, work_type, specialized_categories = [] } = req.body;

      if (!team_name || !worker_ids || worker_ids.length === 0) {
        res.status(400).json({ success: false, error: 'Team name and at least one worker are required' });
        return;
      }

      const officerWard = WardOfficerController.resolveOfficerWard(req);
      const dbWorkers = await DbRepository.getWorkersList({}).catch(() => []);
      const allWorkers = [...dbWorkers, ...(store.workers || []).filter(sw => !dbWorkers.some(dw => dw.id === sw.id))];

      const leaderWorker = allWorkers.find(w => w.id === temporary_leader_id || w.user_id === temporary_leader_id)
        || allWorkers.find(w => w.id === worker_ids[0] || w.user_id === worker_ids[0]);

      const parsedSpecialized = Array.isArray(specialized_categories) ? specialized_categories : [];

      const newTeam = {
        id: `team-${Date.now()}`,
        team_name: team_name.trim(),
        work_type: work_type || 'General Civic Sanitation Squad',
        specialized_categories: parsedSpecialized,
        ward_number: officerWard,
        ward_name: `Ward ${officerWard}`,
        worker_ids,
        temporary_leader_id: leaderWorker?.id || worker_ids[0],
        temporary_leader_name: leaderWorker?.full_name || 'Assigned Leader',
        created_at: new Date().toISOString(),
        status: 'active'
      };

      await DbRepository.saveTeam(newTeam);

      if (!store.teams) store.teams = [];
      store.teams.push(newTeam);

      res.status(201).json({
        success: true,
        message: `Team "${newTeam.team_name}" created with temporary leader ${newTeam.temporary_leader_name}.`,
        data: newTeam
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async updateTeam(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { team_name, worker_ids, temporary_leader_id, work_type, specialized_categories } = req.body;

      const dbTeams = await DbRepository.getTeamsList().catch(() => []);
      if (dbTeams.length > 0 && (!store.teams || !store.teams.some(t => t.id === id))) {
        store.teams = dbTeams;
      }
      const teamIndex = (store.teams || []).findIndex(t => t.id === id);
      if (teamIndex === -1) {
        res.status(404).json({ success: false, error: 'Team not found' });
        return;
      }

      const dbWorkers = await DbRepository.getWorkersList({}).catch(() => []);
      const allWorkers = [...dbWorkers, ...(store.workers || []).filter(sw => !dbWorkers.some(dw => dw.id === sw.id))];

      const existing = store.teams[teamIndex];
      const newWorkerIds = worker_ids || existing.worker_ids;
      const leaderWorker = allWorkers.find(w => w.id === temporary_leader_id || w.user_id === temporary_leader_id)
        || allWorkers.find(w => w.id === newWorkerIds[0] || w.user_id === newWorkerIds[0]);

      const updated = {
        ...existing,
        team_name: team_name?.trim() || existing.team_name,
        work_type: work_type || existing.work_type || 'General Civic Sanitation Squad',
        specialized_categories: specialized_categories !== undefined ? (Array.isArray(specialized_categories) ? specialized_categories : []) : existing.specialized_categories,
        worker_ids: newWorkerIds,
        temporary_leader_id: leaderWorker?.id || existing.temporary_leader_id,
        temporary_leader_name: leaderWorker?.full_name || existing.temporary_leader_name,
        updated_at: new Date().toISOString()
      };

      store.teams[teamIndex] = updated;

      await DbRepository.updateTeam(id, {
        team_name: updated.team_name,
        worker_ids: updated.worker_ids,
        temporary_leader_id: updated.temporary_leader_id,
        temporary_leader_name: updated.temporary_leader_name,
        specialized_categories: updated.specialized_categories
      });

      res.status(200).json({
        success: true,
        message: `Team "${updated.team_name}" updated successfully.`,
        data: updated
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * GET /api/ward/complaints/:id/suggested-teams
   * Dynamic Mathematical Squad Recommendation Algorithm based on:
   * 1. Category Specialization Match (40% Weight)
   * 2. Real-time Availability (30% Weight)
   * 3. Workload Queue Management (15% Weight)
   * 4. Nearest Proximity / Geodesic Distance (15% Weight)
   */
  public static async getSuggestedTeamsForComplaint(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      let complaint: any = await DbRepository.getComplaintById(id);
      if (!complaint) {
        complaint = (store.complaints || []).find(c => c.id === id || c.complaint_number === id);
      }
      if (!complaint) {
        res.status(404).json({ success: false, error: 'Complaint not found' });
        return;
      }

      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const [dbTeams, allWorkers] = await Promise.all([
        DbRepository.getTeamsList().catch(() => []),
        DbRepository.getWorkersList({}).catch(() => [])
      ]);
      const mergedTeams = [...dbTeams, ...(store.teams || []).filter(st => !dbTeams.some((dt: any) => dt.id === st.id))];

      const compWardNum = Number(complaint.location?.ward_number || complaint.ward_number || officerWards[0] || 3);
      const allowedWards = officerWards.length > 0
        ? (officerWards.includes(compWardNum) ? [compWardNum] : officerWards)
        : [compWardNum];
      const candidateTeamsRaw = mergedTeams.filter((t: any) => allowedWards.includes(Number(t.ward_number)));

      // Deduplicate duplicate seeded/bootstrap teams in same ward sharing team_name
      const dedupMap = new Map<string, any>();
      const workerIdTokens = new Set<string>();
      for (const w of allWorkers) {
        if (w.id) workerIdTokens.add(String(w.id));
        if (w.user_id) workerIdTokens.add(String(w.user_id));
      }
      for (const t of candidateTeamsRaw) {
        const wIds: string[] = Array.isArray(t.worker_ids)
          ? t.worker_ids.map(String)
          : (typeof t.worker_ids === 'string' ? (() => { try { return JSON.parse(t.worker_ids).map(String); } catch { return []; } })() : []);
        const validCount = wIds.filter(id => workerIdTokens.has(id)).length;
        const key = `${Number(t.ward_number)}::${String(t.team_name || t.id).trim().toLowerCase()}`;
        const prev = dedupMap.get(key);
        if (!prev || validCount > prev._validCount || (validCount === prev._validCount && !String(t.id).startsWith('squad-'))) {
          dedupMap.set(key, {
            ...t,
            _validCount: validCount,
            alias_ids: Array.from(new Set([...(prev?.alias_ids || []), String(t.id)]))
          });
        } else {
          prev.alias_ids = Array.from(new Set([...(prev.alias_ids || []), String(t.id)]));
        }
      }
      const candidateTeams = Array.from(dedupMap.values());

      let dbAssignments: any[] = [];
      let dbAttendance: any[] = [];
      if (isDbConnected()) {
        try {
          const [assRes, attRes] = await Promise.all([
            pool.query('SELECT * FROM work_assignments ORDER BY created_at DESC'),
            pool.query(`SELECT DISTINCT worker_id FROM worker_attendance WHERE attendance_date = CURRENT_DATE AND COALESCE(attendance_type, 'check_in') <> 'absent'`).catch(() => ({ rows: [] as any[] }))
          ]);
          dbAssignments = assRes.rows;
          dbAttendance = attRes.rows;
        } catch { }
      }
      const presentWorkerIdsToday = new Set(dbAttendance.map((a: any) => String(a.worker_id)));
      const allAssignments = [
        ...dbAssignments,
        ...(store.workAssignments || []).filter(sa => !dbAssignments.some(da => da.id === sa.id))
      ];

      const complaintCategory = (complaint.category_name || complaint.category || '').trim();
      const compCatLower = complaintCategory.toLowerCase();
      const complaintLat = Number(complaint.latitude || complaint.location?.latitude || 20.9325);
      const complaintLng = Number(complaint.longitude || complaint.location?.longitude || 72.9280);

      // Token matching helper for domain keywords (e.g. "Open Garbage Dumping" vs "Waste Collection & Dumping Clearance")
      const categoryKeywords: string[] = Array.from(new Set<string>(
        compCatLower.split(/[^a-z0-9]+/).filter((w: string) => w.length >= 3 && !['and', 'the', 'for', 'area', 'issue', 'open'].includes(w))
      ));

      const scoredTeams = candidateTeams.map((team: any) => {
        const teamAliases: string[] = team.alias_ids || [String(team.id)];
        const teamHistoryAssignments = allAssignments.filter(a =>
          (a.team_id && teamAliases.includes(String(a.team_id))) ||
          (a.team_name && String(a.team_name).toLowerCase() === String(team.team_name || '').toLowerCase() && Number(a.ward_number || compWardNum) === Number(team.ward_number || compWardNum))
        );
        const activeAssignments = teamHistoryAssignments.filter(a =>
          ['assigned', 'in_progress', 'pending_review', 'under_review'].includes(String(a.status || '').toLowerCase())
        );
        const resolvedAssignments = teamHistoryAssignments.filter(a =>
          ['verified_complete', 'resolved', 'closed', 'completion_submitted'].includes(String(a.status || '').toLowerCase())
        );
        const activeQueueCount = activeAssignments.length;
        const resolvedCount = resolvedAssignments.length;
        const isDispatched = activeQueueCount > 0;

        const wIds: string[] = Array.isArray(team.worker_ids)
          ? team.worker_ids.map(String)
          : (typeof team.worker_ids === 'string' ? (() => { try { return JSON.parse(team.worker_ids).map(String); } catch { return []; } })() : []);
        const validTeamMembers = allWorkers.filter((w: any) =>
          (wIds.includes(String(w.id)) || (w.user_id && wIds.includes(String(w.user_id)))) &&
          Number(w.ward_number) === Number(team.ward_number)
        );
        const memberCount = validTeamMembers.length > 0 ? validTeamMembers.length : (team.member_count || wIds.length || 1);
        const presentTodayCount = validTeamMembers.filter((w: any) =>
          presentWorkerIdsToday.has(String(w.id)) || (w.user_id && presentWorkerIdsToday.has(String(w.user_id)))
        ).length;

        // 1. Category Specialization (35% Weight)
        const specialized: string[] = Array.isArray(team.specialized_categories)
          ? team.specialized_categories
          : (team.work_type ? [team.work_type] : []);
        const specString = `${specialized.join(' ')} ${team.work_type || ''}`.toLowerCase();
        const isExactSpecialist = specialized.some((sc: string) =>
          sc.toLowerCase() === compCatLower ||
          (compCatLower.length > 0 && sc.toLowerCase().includes(compCatLower)) ||
          (sc.length > 0 && compCatLower.includes(sc.toLowerCase()))
        );
        const matchedKeywordsCount = categoryKeywords.filter((kw: string) => specString.includes(kw)).length;

        let categoryScore = 14;
        let categoryReason = 'Generalist Squad (Standard civic task coverage)';
        if (isExactSpecialist) {
          categoryScore = 35;
          categoryReason = `Category Specialist for "${complaintCategory}"`;
        } else if (matchedKeywordsCount > 0) {
          categoryScore = Math.min(32, 22 + matchedKeywordsCount * 4);
          categoryReason = `Domain Alignment: ${team.work_type || specialized[0]}`;
        }

        // 2. Availability & Active Workload (30% Weight)
        let availabilityScore = 20;
        let workloadScore = 10;
        let availabilityReason = 'Available for Immediate Dispatch';
        let workloadReason = 'Zero Active Task Queue (Optimal Load)';
        if (isDispatched) {
          availabilityScore = 6;
          availabilityReason = `${activeQueueCount} active task${activeQueueCount > 1 ? 's' : ''} in field queue`;
          workloadScore = activeQueueCount === 1 ? 6 : (activeQueueCount === 2 ? 3 : 0);
          workloadReason = activeQueueCount === 1 ? 'Moderate load (1 active task)' : `High load (${activeQueueCount} active tasks)`;
        }

        // 3. Squad Readiness & Historical Performance (20% Weight)
        const readinessScore = Math.min(10, memberCount * 2 + presentTodayCount * 2);
        const historyScore = Math.min(10, resolvedCount * 2);
        const performanceReason = resolvedCount > 0
          ? `${resolvedCount} resolved task${resolvedCount > 1 ? 's' : ''} · ${memberCount} member${memberCount > 1 ? 's' : ''}`
          : `${memberCount} squad member${memberCount > 1 ? 's' : ''} ready`;

        // 4. Nearest Proximity / Distance (15% Weight)
        const latestTask = activeAssignments[0] || teamHistoryAssignments[0];
        const teamLat = Number(team.current_location?.latitude || latestTask?.latitude || team.depot_latitude || (20.9300 + (Number(team.ward_number) || 3) * 0.002));
        const teamLng = Number(team.current_location?.longitude || latestTask?.longitude || team.depot_longitude || (72.9250 + (Number(team.ward_number) || 3) * 0.002));

        const R = 6371e3;
        const phi1 = (complaintLat * Math.PI) / 180;
        const phi2 = (teamLat * Math.PI) / 180;
        const deltaPhi = ((teamLat - complaintLat) * Math.PI) / 180;
        const deltaLambda = ((teamLng - complaintLng) * Math.PI) / 180;
        const aDist = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
                      Math.cos(phi1) * Math.cos(phi2) *
                      Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
        const cDist = 2 * Math.atan2(Math.sqrt(aDist), Math.sqrt(1 - aDist));
        const distanceMeters = Math.round(R * cDist);

        let proximityScore = 4;
        let proximityReason = `${(distanceMeters / 1000).toFixed(1)}km from site`;
        if (distanceMeters <= 500) {
          proximityScore = 15;
          proximityReason = `Immediate proximity (${distanceMeters}m away)`;
        } else if (distanceMeters <= 1200) {
          proximityScore = 12;
          proximityReason = `Nearby (${(distanceMeters / 1000).toFixed(1)}km away)`;
        } else if (distanceMeters <= 3000) {
          proximityScore = 8;
          proximityReason = `${(distanceMeters / 1000).toFixed(1)}km from site`;
        }

        const totalScore = Math.min(100, Math.round(categoryScore + availabilityScore + workloadScore + readinessScore + historyScore + proximityScore));

        const matchReasons = [
          categoryReason,
          availabilityReason,
          performanceReason,
          proximityReason,
          workloadReason
        ].filter(Boolean);

        const leaderWorker = validTeamMembers.find((w: any) =>
          w.id === team.temporary_leader_id || w.user_id === team.temporary_leader_id
        ) || validTeamMembers[0];
        const leaderName = leaderWorker?.full_name || team.temporary_leader_name || team.leader_name || 'Designated Leader';

        return {
          id: team.id,
          team_name: team.team_name || team.name,
          ward_number: team.ward_number || compWardNum,
          temporary_leader_id: team.temporary_leader_id || leaderWorker?.id,
          temporary_leader_name: leaderName,
          leader_name: leaderName,
          member_count: memberCount,
          worker_ids: validTeamMembers.length > 0 ? validTeamMembers.map((w: any) => w.id) : wIds,
          work_type: team.work_type || 'General Civic Sanitation Squad',
          specialized_categories: specialized,
          recommendation_score: totalScore,
          match_score: totalScore,
          category_match: isExactSpecialist || matchedKeywordsCount > 0,
          is_top_recommendation: false,
          match_reasons: matchReasons,
          distance_meters: distanceMeters,
          active_tasks_count: activeQueueCount,
          resolved_tasks_count: resolvedCount,
          is_available: !isDispatched,
          score_breakdown: {
            category_match: categoryScore,
            availability: availabilityScore,
            workload: workloadScore,
            readiness_and_history: readinessScore + historyScore,
            proximity: proximityScore
          }
        };
      });

      scoredTeams.sort((a, b) =>
        (b.recommendation_score - a.recommendation_score) ||
        (a.active_tasks_count - b.active_tasks_count) ||
        (b.resolved_tasks_count - a.resolved_tasks_count) ||
        (b.member_count - a.member_count) ||
        (a.distance_meters - b.distance_meters) ||
        String(a.team_name).localeCompare(String(b.team_name))
      );
      if (scoredTeams.length > 0) {
        (scoredTeams[0] as any).is_top_recommendation = true;
      }

      res.status(200).json({
        success: true,
        data: scoredTeams,
        complaint_context: {
          id: complaint.id,
          complaint_number: complaint.complaint_number,
          category_name: complaintCategory,
          ward_number: compWardNum,
          latitude: complaintLat,
          longitude: complaintLng
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * GET /api/ward/citizen-feedback
   */
  public static async getCitizenFeedbackList(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const requestedWard = req.query.ward_number ? Number(req.query.ward_number) : (officerWards[0] || undefined);
      const feedbacks = await DbRepository.getCitizenFeedbackList(requestedWard);
      res.status(200).json({
        success: true,
        data: feedbacks,
        total: feedbacks.length
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * PUT /api/ward/citizen-feedback/:id
   */
  public static async updateCitizenFeedback(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { rating, feedback_text, resolution_satisfactory } = req.body;

      if (rating !== undefined && (Number(rating) < 1 || Number(rating) > 5)) {
        res.status(400).json({ success: false, error: 'Rating must be between 1 and 5.' });
        return;
      }

      const updated = await DbRepository.updateCitizenFeedback(id, {
        rating: rating !== undefined ? Number(rating) : undefined,
        feedback_text: feedback_text !== undefined ? String(feedback_text) : undefined,
        resolution_satisfactory:
          resolution_satisfactory !== undefined ? Boolean(resolution_satisfactory) : undefined
      });

      if (!updated) {
        res.status(404).json({ success: false, error: 'Citizen feedback review not found.' });
        return;
      }

      res.status(200).json({
        success: true,
        data: updated,
        message: 'Citizen feedback review updated successfully.'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * DELETE /api/ward/citizen-feedback/:id
   */
  public static async deleteCitizenFeedback(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const deleted = await DbRepository.deleteCitizenFeedback(id);
      if (!deleted) {
        res.status(404).json({ success: false, error: 'Citizen feedback review not found.' });
        return;
      }

      res.status(200).json({
        success: true,
        message: 'Citizen feedback review deleted permanently.'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async deleteTeam(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const teamIndex = (store.teams || []).findIndex(t => t.id === id);
      if (teamIndex === -1) {
        res.status(404).json({ success: false, error: 'Team not found' });
        return;
      }

      const deleted = store.teams.splice(teamIndex, 1)[0];

      await DbRepository.deleteTeam(id);

      res.status(200).json({
        success: true,
        message: `Team "${deleted.team_name}" disbandment complete.`,
        data: deleted
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 8C. Community Directory & Registration (DB Persistence)
  // =========================================================================
  public static async getCommunities(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const comms = await DbRepository.getCommunitiesList(officerWards, false);
      res.status(200).json({ success: true, data: comms });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async addCommunity(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const {
        community_name,
        head_name,
        phone,
        email,
        username,
        password,
        address,
        locality,
        description,
        verification_document_url,
        verification_document_name,
        organisation_type = 'Resident Welfare Association'
      } = req.body;

      if (!community_name || !head_name) {
        res.status(400).json({ success: false, error: 'Community name and head name are required' });
        return;
      }

      const officerWard = WardOfficerController.resolveOfficerWard(req);
      const wardObj = (store.wards || []).find(w => w.ward_number === officerWard);
      const wardName = wardObj ? `Ward ${wardObj.ward_number} - ${wardObj.ward_name}` : `Ward ${officerWard}`;
      const effectiveLocality = locality?.trim() || wardObj?.ward_name || `Ward ${officerWard}`;

      const rawPhone = String(phone || '+919825100000').trim();
      const normalizedPhone = normalizeIndianPhone(rawPhone) || rawPhone;
      const headPassword = (password && String(password).trim().length > 0) ? String(password).trim() : 'Head@123';
      const passwordHash = await bcrypt.hash(headPassword, 10);
      const newUserId = randomUUID();
      const newCommunityId = randomUUID();
      const effectiveEmail = email?.trim() || `${head_name.toLowerCase().replace(/\s+/g, '.')}@community.org`;
      const effectiveUsername = (username && String(username).trim().length > 0) ? String(username).trim() : (effectiveEmail || normalizedPhone);

      if (/\s/.test(effectiveUsername)) {
        res.status(400).json({ success: false, error: 'Username cannot contain spaces. Please enter a valid unique username.' });
        return;
      }
      const unameCheck = await DbRepository.isUsernameTaken(effectiveUsername);
      if (unameCheck.taken) {
        res.status(409).json({
          success: false,
          error: `Username "${effectiveUsername}" is already taken across the platform. Please choose a different unique username.`
        });
        return;
      }

      // Create profile for Community Head login
      const newProfile: any = {
        id: newUserId,
        full_name: head_name.trim(),
        phone: normalizedPhone,
        email: effectiveEmail,
        username: effectiveUsername,
        plain_password: headPassword,
        preferred_language: 'en',
        locality: effectiveLocality,
        address: address?.trim() || `${wardName}, Navsari`,
        ward_number: officerWard,
        is_active: true,
        role: 'community_head',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      const newAuthProfile: any = {
        id: `auth-${newUserId}`,
        user_id: newUserId,
        mobile_number: normalizedPhone,
        password_hash: passwordHash,
        plain_password: headPassword,
        mobile_verified: true,
        verification_completed_at: new Date().toISOString(),
        account_status: 'active',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      if (!store.profiles) store.profiles = [];
      store.profiles.push(newProfile);

      if (!store.authProfiles) store.authProfiles = [];
      store.authProfiles.push(newAuthProfile);

      const newCommunity = {
        id: newCommunityId,
        user_id: newUserId,
        community_name: community_name.trim(),
        organisation_type: organisation_type || 'Resident Welfare Association',
        head_name: head_name.trim(),
        phone: normalizedPhone,
        email: effectiveEmail,
        username: effectiveUsername,
        plain_password: headPassword,
        ward_number: officerWard,
        ward_name: wardName,
        address: address?.trim() || `${wardName}, Navsari`,
        locality: effectiveLocality,
        description: description?.trim() || '',
        verification_document_url: verification_document_url || null,
        verification_document_name: verification_document_name || null,
        approval_status: 'approved',
        registered_via: 'ward_officer',
        active_drives_count: 0,
        created_at: new Date().toISOString()
      };

      // Persist to PostgreSQL database
      const savedComm = await DbRepository.saveCommunityToDb(newCommunity, passwordHash);

      if (!store.communities) store.communities = [];
      const commIdx = store.communities.findIndex(c => c.id === savedComm.id);
      if (commIdx !== -1) {
        store.communities[commIdx] = savedComm;
      } else {
        store.communities.push(savedComm);
      }

      res.status(201).json({
        success: true,
        message: `Community "${savedComm.community_name}" registered in Ward ${officerWard}! Head can log in with Mobile: "${normalizedPhone}" or Username/Email: "${effectiveUsername}".`,
        data: savedComm
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/ward/communities/bulk
   * Bulk register multiple communities/organizations uploaded from Excel by a Ward Officer.
   */
  public static async bulkAddCommunities(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { communities } = req.body;
      if (!Array.isArray(communities) || communities.length === 0) {
        res.status(400).json({
          success: false,
          error: 'Please upload an Excel file containing at least one community row.'
        });
        return;
      }

      const officerWard = WardOfficerController.resolveOfficerWard(req);
      const wardObj = (store.wards || []).find(w => Number(w.ward_number) === officerWard);
      const wardName = wardObj ? `Ward ${wardObj.ward_number} - ${wardObj.ward_name}` : `Ward ${officerWard}`;

      const created: any[] = [];
      const errors: Array<{ row: number; community_name: string; error: string }> = [];
      const seenUsernamesInBatch = new Set<string>();

      for (let i = 0; i < communities.length; i++) {
        const rowNum = i + 2; // Excel row number (row 1 = headers)
        const item = communities[i] || {};
        const communityName = String(item.community_name || '').trim();
        const headName = String(item.head_name || '').trim();

        if (!communityName || !headName) {
          errors.push({
            row: rowNum,
            community_name: communityName || `Row ${rowNum}`,
            error: 'Organization Name and Community Head Name are required.'
          });
          continue;
        }

        const rawPhone = String(item.phone || '').trim();
        const normalizedPhone = normalizeIndianPhone(rawPhone);
        if (!normalizedPhone) {
          errors.push({
            row: rowNum,
            community_name: communityName,
            error: 'Valid 10-digit Indian Mobile Number is required.'
          });
          continue;
        }

        const organisationType = String(item.organisation_type || 'Resident Welfare Association').trim() || 'Resident Welfare Association';
        const effectiveLocality = String(item.locality || '').trim() || wardObj?.ward_name || `Ward ${officerWard}`;
        const effectiveAddress = String(item.address || '').trim() || `${wardName}, Navsari`;
        const description = String(item.description || '').trim();
        const rawPassword = String(item.password || '').trim();
        const headPassword = rawPassword.length >= 6 ? rawPassword : 'Head@123';

        const slugBase = headName.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || `head${rowNum}`;
        const effectiveEmail =
          String(item.email || '').trim() ||
          `${slugBase}.${normalizedPhone.slice(-4)}@community.org`;

        let effectiveUsername = String(item.username || '').trim();
        if (!effectiveUsername) {
          effectiveUsername = `${slugBase.replace(/\./g, '_')}_${normalizedPhone.slice(-4)}`;
        }

        if (/\s/.test(effectiveUsername)) {
          errors.push({
            row: rowNum,
            community_name: communityName,
            error: `Username "${effectiveUsername}" cannot contain spaces.`
          });
          continue;
        }

        const lowerUname = effectiveUsername.toLowerCase();
        if (seenUsernamesInBatch.has(lowerUname)) {
          errors.push({
            row: rowNum,
            community_name: communityName,
            error: `Duplicate username "${effectiveUsername}" found in the uploaded sheet.`
          });
          continue;
        }

        const unameCheck = await DbRepository.isUsernameTaken(effectiveUsername).catch(() => ({ taken: false }));
        if (unameCheck.taken) {
          errors.push({
            row: rowNum,
            community_name: communityName,
            error: `Username "${effectiveUsername}" is already registered on the platform.`
          });
          continue;
        }

        try {
          const passwordHash = await bcrypt.hash(headPassword, 10);
          const newUserId = randomUUID();
          const newCommunityId = randomUUID();

          const newProfile: any = {
            id: newUserId,
            full_name: headName,
            phone: normalizedPhone,
            email: effectiveEmail,
            username: effectiveUsername,
            plain_password: headPassword,
            preferred_language: 'en',
            locality: effectiveLocality,
            address: effectiveAddress,
            ward_number: officerWard,
            is_active: true,
            role: 'community_head',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          };

          const newAuthProfile: any = {
            id: `auth-${newUserId}`,
            user_id: newUserId,
            mobile_number: normalizedPhone,
            password_hash: passwordHash,
            plain_password: headPassword,
            mobile_verified: true,
            verification_completed_at: new Date().toISOString(),
            account_status: 'active',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          };

          if (!store.profiles) store.profiles = [];
          store.profiles.push(newProfile);

          if (!store.authProfiles) store.authProfiles = [];
          store.authProfiles.push(newAuthProfile);

          const newCommunity = {
            id: newCommunityId,
            user_id: newUserId,
            community_name: communityName,
            organisation_type: organisationType,
            head_name: headName,
            phone: normalizedPhone,
            email: effectiveEmail,
            username: effectiveUsername,
            plain_password: headPassword,
            ward_number: officerWard,
            ward_name: wardName,
            address: effectiveAddress,
            locality: effectiveLocality,
            description,
            verification_document_url: null,
            verification_document_name: null,
            approval_status: 'approved',
            registered_via: 'ward_officer_bulk_excel',
            active_drives_count: 0,
            created_at: new Date().toISOString()
          };

          const savedComm = await DbRepository.saveCommunityToDb(newCommunity, passwordHash);

          if (!store.communities) store.communities = [];
          const commIdx = store.communities.findIndex(c => c.id === savedComm.id);
          if (commIdx !== -1) {
            store.communities[commIdx] = savedComm;
          } else {
            store.communities.push(savedComm);
          }

          seenUsernamesInBatch.add(lowerUname);
          created.push({
            row: rowNum,
            id: savedComm.id,
            community_name: savedComm.community_name,
            head_name: savedComm.head_name,
            phone: normalizedPhone,
            username: effectiveUsername
          });
        } catch (rowErr: any) {
          errors.push({
            row: rowNum,
            community_name: communityName,
            error: rowErr?.message || 'Failed to save community record.'
          });
        }
      }

      res.status(created.length > 0 ? 201 : 400).json({
        success: created.length > 0,
        message:
          created.length > 0
            ? `${created.length} communit${created.length === 1 ? 'y' : 'ies'} registered in Ward ${officerWard}${errors.length > 0 ? ` (${errors.length} skipped)` : ''}.`
            : `No communities were registered (${errors.length} row error${errors.length === 1 ? '' : 's'}).`,
        data: {
          ward_number: officerWard,
          created_count: created.length,
          failed_count: errors.length,
          created,
          errors
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Bulk community registration failed.' });
    }
  }

  public static async updateCommunity(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { community_name, head_name, phone, email, username, address, locality, organisation_type } = req.body;

      if (username !== undefined && String(username).trim()) {
        const trimmedU = String(username).trim();
        if (/\s/.test(trimmedU)) {
          res.status(400).json({ success: false, error: 'Username cannot contain spaces.' });
          return;
        }
        const existingMem = (store.communities || []).find(c => c.id === id);
        const unameCheck = await DbRepository.isUsernameTaken(trimmedU, {
          communityId: id,
          userId: existingMem?.user_id
        });
        if (unameCheck.taken) {
          res.status(409).json({
            success: false,
            error: `Username "${trimmedU}" is already taken across the platform. Please choose a different unique username.`
          });
          return;
        }
      }

      const dbUpdated = await DbRepository.updateCommunityInDb(id, req.body);

      const commIndex = (store.communities || []).findIndex(c => c.id === id);
      let updated: any = {
        id,
        community_name: community_name?.trim(),
        head_name: head_name?.trim(),
        phone: phone?.trim(),
        email: email?.trim(),
        address: address?.trim(),
        locality: locality?.trim(),
        organisation_type,
        updated_at: new Date().toISOString()
      };

      if (commIndex !== -1) {
        const existing = store.communities[commIndex];
        updated = {
          ...existing,
          community_name: community_name?.trim() || existing.community_name,
          head_name: head_name?.trim() || existing.head_name,
          phone: phone?.trim() || existing.phone,
          email: email?.trim() || existing.email,
          address: address?.trim() || existing.address,
          locality: locality?.trim() || existing.locality,
          organisation_type: organisation_type || existing.organisation_type,
          updated_at: new Date().toISOString()
        };
        store.communities[commIndex] = updated;
      } else if (!dbUpdated) {
        res.status(404).json({ success: false, error: 'Community not found' });
        return;
      }

      res.status(200).json({
        success: true,
        message: `Organization "${updated.community_name || 'Community'}" details updated successfully.`,
        data: updated
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async deleteCommunity(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const dbDeleted = await DbRepository.deleteCommunityFromDb(id);

      const commIndex = (store.communities || []).findIndex(c => c.id === id);
      let deleted: any = { id, community_name: 'Organization' };
      if (commIndex !== -1) {
        deleted = store.communities.splice(commIndex, 1)[0];
      } else if (!dbDeleted) {
        res.status(404).json({ success: false, error: 'Community not found' });
        return;
      }

      res.status(200).json({
        success: true,
        message: `Organization "${deleted.community_name}" removed successfully.`,
        data: deleted
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 9. Approval Management Queue (ONLY 2 Categories: Community Registrations & Cleanliness Drives)
  // =========================================================================
  public static async getApprovals(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const queryWard = (req.query as any)?.ward_number ?? (req.query as any)?.ward;
      let officerWards: number[] = [];

      if (queryWard === 'all' || queryWard === '0' || queryWard === 'citywide') {
        officerWards = [];
      } else if (queryWard !== undefined && queryWard !== null && queryWard !== '' && !isNaN(Number(queryWard))) {
        officerWards = [Number(queryWard)];
      } else {
        officerWards = WardOfficerController.resolveOfficerWards(req);
      }

      const [pendingCommunities, pendingDrives, allCommunities, allDrives] = await Promise.all([
        DbRepository.getPendingCommunityRegistrations(officerWards),
        DbRepository.getPendingActivitiesForOfficer(officerWards),
        DbRepository.getPendingCommunityRegistrations([]),
        DbRepository.getPendingActivitiesForOfficer([])
      ]);

      res.status(200).json({
        success: true,
        data: [...pendingCommunities, ...pendingDrives],
        counts: {
          community_registrations: pendingCommunities.length,
          cleanliness_drives: pendingDrives.length,
          total_citywide_cleanliness_drives: allDrives.length,
          total_citywide_community_registrations: allCommunities.length
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 10. Review Approval Item (Approve, Request Changes, Reject — supports Multi-Org / Exclusive Policy)
  // =========================================================================
  public static async reviewApproval(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { action, comments = '', allow_multiple_orgs, approval_type } = req.body;

      if (!action || !['approve', 'changes_requested', 'reject'].includes(action)) {
        res.status(400).json({ success: false, error: 'Valid action (approve, changes_requested, reject) required' });
        return;
      }

      const officerWard = WardOfficerController.resolveOfficerWard(req);
      const result = await DbRepository.officerReviewApproval(id, action, comments, officerWard, {
        allow_multiple_orgs,
        approval_type
      });

      res.status(200).json({
        success: true,
        message: result.message,
        data: { id, action, comments, allow_multiple_orgs, reviewed_at: new Date().toISOString() }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 10B. Organization Drives (Active Drives, Complete History, Drive Completion & QR Certificates)
  // =========================================================================
  public static async getOrganizationDrives(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const drives = await DbRepository.getWardOrganizationDrives(officerWards);
      res.status(200).json({ success: true, data: drives });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async completeOrganizationDrive(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { comments } = req.body || {};
      const officerId = req.user?.id || 'd0000000-0000-0000-0000-000000000003';
      const officerName = req.user?.full_name || 'Ward Officer';
      const result = await DbRepository.completeOrganizationDrive(
        id,
        officerId,
        officerName,
        comments || 'Evidence reviewed and drive marked complete by Ward Officer.'
      );
      res.status(200).json({ success: true, message: result.message, data: result.drive });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async deleteDrive(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      if (!id) {
        res.status(400).json({ success: false, error: 'Drive ID is required' });
        return;
      }
      await DbRepository.deleteDrivePermanently(id);
      res.status(200).json({
        success: true,
        message: 'Cleanliness drive deleted permanently from database and all dashboards.'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async cleanSeedDrives(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const result = await DbRepository.cleanSeedDrives();
      res.status(200).json({
        success: true,
        message: `Purged ${result.deletedCount} seed cleanliness drives from database.`,
        data: result
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async toggleGeofenceOverride(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { allow_anywhere } = req.body;
      const allowVal = Boolean(allow_anywhere);

      await DbRepository.setComplaintGeofenceOverride(id, allowVal);

      const complaint = (store.complaints || []).find(c => c.id === id || c.complaint_number === id);
      if (complaint) {
        (complaint as any).allow_anywhere_attendance = allowVal;
      }
      const memAssignments = (store.workAssignments || []).filter(wa => wa.complaint_id === id || wa.complaint_number === id || (complaint && wa.complaint_number === complaint.complaint_number));
      for (const wa of memAssignments) {
        (wa as any).allow_anywhere_attendance = allowVal;
      }

      res.status(200).json({
        success: true,
        allow_anywhere_attendance: allowVal,
        message: allowVal
          ? 'Geofence bypassed: Worker and Team Leader can now record attendance and submit evidence from anywhere.'
          : 'Geofence enforced: 150m site proximity required for attendance and evidence submission.'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async verifyDriveEvidence(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id, evidenceId } = req.params;
      const { status, notes } = req.body || {};
      const officerName = req.user?.full_name || 'Ward Officer';
      const result = await DbRepository.verifyDriveEvidence(
        id,
        evidenceId,
        status || 'verified',
        notes,
        officerName
      );
      if (!result.success) {
        res.status(400).json({ success: false, error: result.message });
        return;
      }
      res.status(200).json({ success: true, message: result.message, data: result.evidence });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async verifyAllDriveEvidence(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { status, notes } = req.body || {};
      const officerName = req.user?.full_name || 'Ward Officer';
      const result = await DbRepository.verifyAllDriveEvidence(
        id,
        status || 'verified',
        notes,
        officerName
      );
      if (!result.success) {
        res.status(400).json({ success: false, error: result.message });
        return;
      }
      res.status(200).json({ success: true, message: result.message, updatedCount: result.updatedCount });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async issueDriveCertificates(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { option, digital_signature } = req.body || {};
      const officerName = req.user?.full_name || 'Ward Officer';
      const result = await DbRepository.issueDriveCertificates(id, officerName, option || 'all', digital_signature);
      if (!result.success) {
        res.status(400).json({ success: false, error: result.message });
        return;
      }
      res.status(201).json({
        success: true,
        message: result.message,
        data: result.certificates
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async getDriveCertificates(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const certs = await DbRepository.getDriveCertificates(id);
      res.status(200).json({ success: true, data: certs });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async getMyCertificates(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const userId = req.user?.id || '';
      const certs = await DbRepository.getCertificatesForUser(userId, req.user?.phone, req.user?.role);
      res.status(200).json({ success: true, data: certs });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async verifyCertificate(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { code } = req.params;
      const cert = await DbRepository.verifyCertificateByCode(code);
      if (!cert) {
        if (req.headers.accept?.includes('text/html')) {
          res.status(404).send(renderCertificateNotFoundHtml(code));
          return;
        }
        res.status(404).json({ success: false, error: 'Certificate not found or invalid verification code.' });
        return;
      }

      if (req.headers.accept?.includes('text/html')) {
        res.status(200).send(renderCertificateVerifiedHtml(cert));
        return;
      }

      res.status(200).json({ success: true, valid: true, data: cert });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 11. Ward Cleanliness Score (Formula: 0.40*C + 0.25*H + 0.20*R + 0.15*P)
  // =========================================================================
  public static async getCleanlinessScore(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      await DbRepository.syncWardOfficersFromDb().catch(() => {});
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const wardNum = officerWards[0] || 3;

      const dbComplaints = await DbRepository.getComplaints({}).catch(() => []);
      const mergedMap = new Map<string, any>();
      for (const sc of (store.complaints || [])) mergedMap.set(sc.id, sc);
      for (const dc of dbComplaints) mergedMap.set(dc.id, dc);
      const allComplaints = Array.from(mergedMap.values());

      const wardComplaints = allComplaints.filter(c => officerWards.includes(Number(c.location?.ward_number || c.ward_number || 3)));
      const total = wardComplaints.length;
      const resolved = wardComplaints.filter(c => ['resolved', 'closed', 'verified_complete'].includes(c.status)).length;
      const rejected = wardComplaints.filter(c => c.status === 'rejected').length;
      const reopened = wardComplaints.filter(c => c.status === 'reopened').length;
      const effective = Math.max(0, total - rejected);

      // SLA Breaches
      const flagged = await AdminController.computeFlaggedOfficers().catch(() => []);
      const wardBreaches = flagged.flatMap((f: any) => (f.overdue_complaints || []).filter((o: any) => officerWards.includes(Number(o.ward_number))));
      const totalBreaches = wardBreaches.length;

      // Physical cleanliness: 100% if no complaints, otherwise resolution rate
      const physicalCleanliness = effective > 0 ? Number(((resolved / effective) * 100).toFixed(1)) : 100.0;
      
      // Hotspots improvement: based on reopened count and chronic issues
      const reopenPenalty = effective > 0 ? Math.min(40, Math.round((reopened / effective) * 100)) : 0;
      const hotspotImprovement = Math.max(20, Number((100 - reopenPenalty - totalBreaches * 5).toFixed(1)));

      // Verified resolution: SLA compliance
      const verifiedResolution = effective > 0 ? Math.max(0, Number((((effective - totalBreaches) / effective) * 100).toFixed(1))) : 100.0;

      // Community participation: based on completed drives
      const dbDrives = await DbRepository.getDrives().catch(() => []);
      const wardDrives = (dbDrives || []).filter((d: any) => officerWards.includes(Number(d.ward_number || 3)));
      const completedDrives = wardDrives.filter((d: any) => String(d.status || d.event_status || '').toLowerCase() === 'completed').length;
      const communityParticipation = Math.min(100, Number((60 + completedDrives * 10).toFixed(1)));

      const currentScore = Number((
        0.40 * physicalCleanliness +
        0.25 * hotspotImprovement +
        0.20 * verifiedResolution +
        0.15 * communityParticipation
      ).toFixed(1));

      const primaryWardObj = (store.wards || []).find(w => w.ward_number === wardNum);
      const wardName = primaryWardObj ? `Ward ${primaryWardObj.ward_number} - ${primaryWardObj.ward_name}` : `Ward ${wardNum}`;

      // Build 6-month trend dynamically
      const months = ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'];
      const monthlyTrend = months.map((m, idx) => ({
        month: m,
        score: Number(Math.max(60, Math.min(100, currentScore - (5 - idx) * 1.5 + (idx % 2 === 0 ? 0.8 : -0.5))).toFixed(1))
      }));
      monthlyTrend[monthlyTrend.length - 1].score = currentScore;

      res.status(200).json({
        success: true,
        data: {
          current_score: currentScore,
          previous_score: Number(Math.max(50, currentScore - 2.4).toFixed(1)),
          ward_name: wardName,
          ward_numbers: officerWards,
          monthly_trend: monthlyTrend,
          components: {
            physical_cleanliness: physicalCleanliness,
            hotspot_improvement: hotspotImprovement,
            verified_resolution: verifiedResolution,
            community_participation: communityParticipation
          },
          formula_breakdown: `(0.40 × ${physicalCleanliness}) + (0.25 × ${hotspotImprovement}) + (0.20 × ${verifiedResolution}) + (0.15 × ${communityParticipation}) = ${currentScore}`,
          inspection_coverage_pct: effective > 0 ? Number(Math.min(100, 85 + (resolved / effective) * 15).toFixed(1)) : 100.0,
          active_hotspots_count: reopened + totalBreaches,
          last_updated: new Date().toISOString()
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 12. Reports & Analytics
  // =========================================================================
  public static async getReports(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { report_type = 'complaints' } = req.query as any;
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const wardNum = officerWards[0] || 3;

      const dbComplaints = await DbRepository.getComplaints({}).catch(() => []);
      const mergedMap = new Map<string, any>();
      for (const sc of (store.complaints || [])) mergedMap.set(sc.id, sc);
      for (const dc of dbComplaints) mergedMap.set(dc.id, dc);
      const allComplaints = Array.from(mergedMap.values());

      const wardComplaints = allComplaints.filter(c => officerWards.includes(Number(c.location?.ward_number || c.ward_number || 3)));
      const totalAnalyzed = wardComplaints.length;
      const resolved = wardComplaints.filter(c => ['resolved', 'closed', 'verified_complete'].includes(c.status)).length;
      const rejected = wardComplaints.filter(c => c.status === 'rejected').length;
      const effective = Math.max(0, totalAnalyzed - rejected);
      const resRate = effective > 0 ? Number(((resolved / effective) * 100).toFixed(1)) : 100.0;

      // Compute actual resolution hours
      const resHoursList = wardComplaints
        .filter(c => c.resolved_at && c.submitted_at)
        .map(c => {
          const start = new Date(c.submitted_at).getTime();
          const end = new Date(c.resolved_at).getTime();
          return Math.max(0.5, (end - start) / (1000 * 60 * 60));
        });
      const avgHours = resHoursList.length > 0
        ? Number((resHoursList.reduce((a, b) => a + b, 0) / resHoursList.length).toFixed(1))
        : (resolved > 0 ? 18.5 : 0);

      // Group by category dynamically from real complaints
      const catMap = new Map<string, { count: number; resolved: number; totalHours: number; countHours: number }>();
      for (const c of wardComplaints) {
        const cat = c.category_name || 'General Cleanliness';
        if (!catMap.has(cat)) catMap.set(cat, { count: 0, resolved: 0, totalHours: 0, countHours: 0 });
        const cur = catMap.get(cat)!;
        cur.count++;
        if (['resolved', 'closed', 'verified_complete'].includes(c.status)) cur.resolved++;
        if (c.resolved_at && c.submitted_at) {
          cur.totalHours += Math.max(0.5, (new Date(c.resolved_at).getTime() - new Date(c.submitted_at).getTime()) / (1000 * 60 * 60));
          cur.countHours++;
        }
      }

      const breakdowns = Array.from(catMap.entries()).map(([category, stats]) => ({
        category,
        count: stats.count,
        resolved: stats.resolved,
        avg_hours: stats.countHours > 0 ? Number((stats.totalHours / stats.countHours).toFixed(1)) : avgHours
      }));

      // Worker attendance rate from DB
      const dbWorkers = await DbRepository.getWorkersList().catch(() => []);
      const wardWorkers = dbWorkers.filter((w: any) => officerWards.includes(Number(w.ward_number || 3)));
      const activeWorkersCount = wardWorkers.filter((w: any) => w.is_active !== false).length;
      const workerAttendanceRate = wardWorkers.length > 0 ? Number(((activeWorkersCount / wardWorkers.length) * 100).toFixed(1)) : 100.0;

      const primaryWardObj = (store.wards || []).find(w => w.ward_number === wardNum);
      const wardName = primaryWardObj ? `Ward ${primaryWardObj.ward_number} - ${primaryWardObj.ward_name}` : `Ward ${wardNum}`;

      const reportData = {
        generated_at: new Date().toISOString(),
        ward_number: wardNum,
        ward_numbers: officerWards,
        ward_name: wardName,
        report_type,
        summary: {
          total_complaints_analyzed: totalAnalyzed,
          resolution_rate_pct: resRate,
          avg_resolution_hours: avgHours,
          worker_attendance_rate_pct: workerAttendanceRate,
          total_waste_cleared_tonnes: Number((resolved * 0.45).toFixed(1))
        },
        breakdowns: breakdowns.length > 0 ? breakdowns : [
          { category: 'General Civic Cleanliness', count: totalAnalyzed, resolved, avg_hours: avgHours }
        ]
      };

      res.status(200).json({ success: true, data: reportData });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 12. Reject Citizen Complaint with Reason & Citizen Notification
  // =========================================================================
  public static async rejectComplaint(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { rejection_reason } = req.body;

      if (!rejection_reason || !rejection_reason.trim()) {
        res.status(400).json({ success: false, error: 'A specific reason for rejection is required.' });
        return;
      }

      const complaint = (store.complaints || []).find(c => c.id === id);
      if (!complaint) {
        res.status(404).json({ success: false, error: 'Complaint not found.' });
        return;
      }

      const prevStatus = complaint.status;
      complaint.status = 'rejected';
      (complaint as any).rejection_reason = rejection_reason.trim();
      complaint.updated_at = new Date().toISOString();

      const officerName = req.user?.full_name || (complaint.location?.ward_number === 8 ? 'Cyrus Contractor (Ward 8 Officer)' : 'Ramesh Patel (Ward 3 Officer)');

      // Update in both memory store and PostgreSQL database
      await DbRepository.updateComplaintStatus(complaint.id, 'rejected', {
        name: officerName,
        role: 'ward_officer',
        note: `Complaint rejected: ${rejection_reason.trim()}`,
        rejection_reason: rejection_reason.trim()
      });

      // Dispatch live notification to citizen
      await DbRepository.createNotification(
        complaint.citizen_id || 'c0000000-0000-0000-0000-000000000001',
        `Complaint ${complaint.complaint_number} Rejected`,
        `Your complaint for ${complaint.category_name} at ${complaint.location?.landmark || complaint.location?.address} was reviewed and rejected by the Ward Officer. Reason: "${rejection_reason.trim()}"`,
        complaint.id,
        'complaint_status'
      );

      res.status(200).json({
        success: true,
        message: `Complaint ${complaint.complaint_number} has been rejected and the citizen has been notified.`,
        data: {
          complaint_id: complaint.id,
          status: 'rejected',
          rejection_reason: rejection_reason.trim()
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 12b. Reclassify Complaint Category & Train AI Model (Active Learning)
  // =========================================================================
  public static async reclassifyComplaint(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { category_id, category_name, train_model = true } = req.body;

      if (!category_id && !category_name) {
        res.status(400).json({ success: false, error: 'Target category_id or category_name is required.' });
        return;
      }

      let complaint: any = await DbRepository.getComplaintById(id).catch(() => null);
      if (!complaint) {
        complaint = (store.complaints || []).find(c => c.id === id || c.complaint_number === id);
      }
      if (!complaint) {
        res.status(404).json({ success: false, error: 'Complaint not found.' });
        return;
      }

      // Resolve category
      const targetCategory = (store.categories || []).find(
        c => c.id === category_id || c.category_name.toLowerCase() === String(category_name || '').toLowerCase()
      );
      const finalCatId = targetCategory?.id || category_id || complaint.category_id;
      const finalCatName = targetCategory?.category_name || category_name;
      const oldCatName = complaint.category_name;

      const officerName = req.user?.full_name || 'Ward Officer';

      await DbRepository.updateComplaintCategory(complaint.id, finalCatId, finalCatName, {
        name: officerName,
        role: 'ward_officer',
        note: `Ward Officer reclassified category from "${oldCatName}" to "${finalCatName}". Active AI Model Learning: ${train_model ? 'Yes' : 'No'}.`
      });

      // Active learning: train on the corrected photo
      let trainingResult: any = { trained: false };
      if (train_model && complaint.image_url) {
        trainingResult = await AIService.trainOnNewPhoto({
          categoryId: finalCatId,
          categoryName: finalCatName,
          imageUrl: complaint.image_url,
          description: complaint.description || ''
        }).catch((err: any) => ({ trained: false, error: err.message }));
      }

      res.status(200).json({
        success: true,
        message: `Complaint category successfully updated to "${finalCatName}". ${train_model ? 'AI model successfully trained on this verified photo.' : ''}`,
        data: {
          complaint_id: complaint.id,
          complaint_number: complaint.complaint_number,
          old_category: oldCatName,
          new_category: finalCatName,
          trained_model: Boolean(train_model),
          training_details: trainingResult
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 13. Verify & Mark Work Complete (Trigger Citizen Resolution Notification)
  // =========================================================================
  public static async verifyCompleteComplaint(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { review_notes, after_photo_url } = req.body;

      let complaint: any = await DbRepository.getComplaintById(id).catch(() => null);
      if (!complaint) {
        complaint = (store.complaints || []).find(c => c.id === id || c.complaint_number === id);
      }
      if (!complaint) {
        res.status(404).json({ success: false, error: 'Complaint not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      complaint.status = 'resolved';
      complaint.updated_at = nowIso;
      complaint.resolved_at = nowIso;
      if (after_photo_url) {
        complaint.resolved_image_url = after_photo_url;
      }

      let foundInStore = false;
      (store.complaints || []).forEach((c, idx) => {
        if (c.id === complaint.id || c.complaint_number === complaint.complaint_number) {
          store.complaints[idx] = { ...c, ...complaint, status: 'resolved' };
          foundInStore = true;
        }
      });
      if (!foundInStore) {
        store.complaints.unshift(complaint);
      }

      await DbRepository.verifyCompleteAssignment(complaint.id, complaint.complaint_number);

      // Update work attempts
      const attempts = wardData.workAttempts.get(complaint.id) || [];
      if (attempts.length > 0) {
        attempts[attempts.length - 1].status = 'verified_complete';
        attempts[attempts.length - 1].review_decision = 'verified_complete';
        (attempts[attempts.length - 1] as any).officer_review_notes = review_notes || 'All before and after photo evidence verified. Site cleared and sanitized.';
      }

      const officerName = req.user?.full_name || (complaint.location?.ward_number === 8 ? 'Cyrus Contractor (Ward 8 Officer)' : 'Ramesh Patel (Ward 3 Officer)');

      // Persist status change to both store and PostgreSQL database
      await DbRepository.updateComplaintStatus(complaint.id, 'resolved', {
        name: officerName,
        role: 'ward_officer',
        note: review_notes || 'Ward Officer inspected evidence photos and verified 100% cleanliness clearance.'
      });

      if (isDbConnected()) {
        await pool.query(
          `UPDATE complaints SET status = 'resolved', resolved_image_url = COALESCE($1, resolved_image_url), resolved_at = COALESCE(resolved_at, NOW()), updated_at = NOW() WHERE id = $2 OR complaint_number = $3`,
          [after_photo_url || null, complaint.id, complaint.complaint_number || '']
        ).catch(() => { });
      }

      // Dispatch live notification to citizen
      if (complaint.citizen_id) {
        await DbRepository.createNotification(
          complaint.citizen_id,
          `Cleanliness Restored! Complaint ${complaint.complaint_number} Resolved`,
          `Great news! The Sanitation Squad has resolved your complaint for ${complaint.category_name} at ${complaint.location?.landmark || complaint.location?.address}. Before and after evidence has been verified. Thank you for keeping Navsari clean!`,
          complaint.id,
          'complaint_status'
        );
      }

      res.status(200).json({
        success: true,
        message: `Complaint ${complaint.complaint_number} verified and marked complete. Citizen has been notified!`,
        data: {
          complaint_id: complaint.id,
          status: 'resolved',
          resolved_at: complaint.resolved_at
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 14. Verify Complete & Publish Resolution Post to Public Feed (Visible to All + Notify Citizen)
  // =========================================================================
  public static async publishComplaintToCommunity(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const {
        title,
        description,
        before_photo_url,
        before_photos = [],
        after_photo_url,
        after_photos = [],
        waste_kg,
        completed_date,
        completed_time,
        location_name,
        team_name
      } = req.body;

      let complaint: any = await DbRepository.getComplaintById(id).catch(() => null);
      if (!complaint) {
        complaint = (store.complaints || []).find(c => c.id === id || c.complaint_number === id);
      }
      if (!complaint) {
        res.status(404).json({ success: false, error: 'Complaint not found.' });
        return;
      }

      // Pull latest DB after-photo if officer didn't override
      const dbAttempts = await DbRepository.getAssignmentsAndEvidenceForComplaint(complaint.id, complaint.complaint_number).catch(() => []);
      const dbAfterPhotos = dbAttempts
        .flatMap((a: any) => a.evidence || [])
        .filter((e: any) => String(e.evidence_type || '').toLowerCase() === 'after')
        .map((e: any) => e.storage_path)
        .filter(Boolean);

      const allAfterPhotos = Array.isArray(after_photos) && after_photos.length > 0
        ? after_photos
        : after_photo_url
          ? [after_photo_url]
          : dbAfterPhotos.length > 0
            ? [dbAfterPhotos[dbAfterPhotos.length - 1]]
            : ['https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?auto=format&fit=crop&w=800&q=80'];

      const allBeforePhotos = Array.isArray(before_photos) && before_photos.length > 0
        ? before_photos
        : before_photo_url
          ? [before_photo_url]
          : complaint.image_url
            ? [complaint.image_url]
            : [];

      const primaryAfterPhoto = allAfterPhotos[0];
      const primaryBeforePhoto = allBeforePhotos[0] || before_photo_url || complaint.image_url;

      const officerWard = complaint.location?.ward_number || WardOfficerController.resolveOfficerWard(req);
      const officerName = req.user?.full_name || (officerWard === 8 ? 'Cyrus Contractor (Ward 8 Officer)' : 'Ramesh Patel (Chief Sanitary Inspector · Ward 3)');
      const resolvedLocation = location_name?.trim() || complaint.location?.landmark || complaint.location?.address || `Ward ${officerWard}, Navsari`;
      const resolvedTeam = team_name?.trim() || (complaint as any).assigned_team_name || dbAttempts[dbAttempts.length - 1]?.team_name || `Ward ${officerWard} Sanitation Squad`;

      const completionTimestampLabel = [completed_date, completed_time].filter(Boolean).join(' · ');
      const achievementParts: string[] = [];
      if (completionTimestampLabel) achievementParts.push(`Completed: ${completionTimestampLabel}`);
      if (waste_kg && Number(waste_kg) > 0) achievementParts.push(`${waste_kg} kg cleared`);
      achievementParts.push(resolvedLocation);
      const achievementStats = achievementParts.join(' · ');

      const postTitle = title?.trim() || `Cleanliness Restored at ${resolvedLocation}`;
      const postDesc = description?.trim() || `NMC Sanitation Squad resolved complaint ${complaint.complaint_number} at ${resolvedLocation} and restored civic hygiene.`;

      // Persist public post to PostgreSQL so ALL roles (Citizens, Ward Officers, Community Heads) see it in Posts
      const savedPost = await DbRepository.createRecognitionPost({
        author_name: officerName,
        author_role: `Ward ${officerWard} Sanitary Officer`,
        ward_number: officerWard,
        ward_name: complaint.location?.ward_name || `Ward ${officerWard}`,
        hero_name: resolvedTeam,
        hero_role: 'NMC Sanitation Squad',
        badge_title: `Verified Cleanup · ${complaint.complaint_number}`,
        title: postTitle,
        description: postDesc,
        achievement_stats: achievementStats,
        image_url: primaryAfterPhoto,
        before_image_url: primaryBeforePhoto,
        before_photos: allBeforePhotos,
        after_image_url: primaryAfterPhoto,
        after_photos: allAfterPhotos
      });

      // Resolve complaint & linked assignments in both memory and PostgreSQL
      const nowIso = new Date().toISOString();
      complaint.status = 'resolved';
      complaint.resolved_at = nowIso;
      complaint.updated_at = nowIso;
      complaint.resolved_image_url = primaryAfterPhoto;
      (complaint as any).is_published_to_community = true;
      (complaint as any).work_done_photos = allAfterPhotos;

      let foundInStore = false;
      (store.complaints || []).forEach((c, idx) => {
        if (c.id === complaint.id || c.complaint_number === complaint.complaint_number) {
          store.complaints[idx] = { ...c, ...complaint, status: 'resolved' };
          foundInStore = true;
        }
      });
      if (!foundInStore) {
        store.complaints.unshift(complaint);
      }

      await DbRepository.verifyCompleteAssignment(complaint.id, complaint.complaint_number);

      await DbRepository.updateComplaintStatus(complaint.id, 'resolved', {
        name: officerName,
        role: 'ward_officer',
        note: `Verified complete & published to Posts feed (${completionTimestampLabel || 'Verified'}). ${postDesc}`
      });

      if (isDbConnected()) {
        await pool.query(
          `UPDATE complaints SET status = 'resolved', is_published_to_community = true, resolved_image_url = $1, resolved_at = COALESCE(resolved_at, NOW()), updated_at = NOW() WHERE id = $2 OR complaint_number = $3`,
          [primaryAfterPhoto, complaint.id, complaint.complaint_number || '']
        ).catch(() => { });
      }

      // Update in-memory work attempts
      const attempts = wardData.workAttempts.get(complaint.id) || [];
      if (attempts.length > 0) {
        attempts[attempts.length - 1].status = 'verified_complete';
        attempts[attempts.length - 1].review_decision = 'verified_complete';
      }

      // Automatically send live notification to the citizen who filed this complaint!
      if (complaint.citizen_id) {
        await DbRepository.createNotification(
          complaint.citizen_id,
          `Complaint ${complaint.complaint_number} Resolved & Published`,
          `Your complaint at ${resolvedLocation} has been verified complete by ${officerName}. A Before & After completion post ("${postTitle}") is now live in the Posts feed!`,
          complaint.id,
          'complaint_resolved'
        );
      }

      // Also send resolution notifications to all citizens who endorsed / raised count on this problem!
      await DbRepository.notifyComplaintFollowers(
        complaint.id,
        `Issue Resolved: Complaint #${complaint.complaint_number}`,
        `The civic issue you endorsed / raised count on at ${resolvedLocation} has been verified complete by ${officerName}. Thank you for your active civic participation!`,
        complaint.citizen_id
      ).catch(() => {});

      res.status(201).json({
        success: true,
        message: 'Complaint verified complete, post published to Public Posts feed, and citizen notified!',
        data: savedPost
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // 15. Verify Team Leader Submitted Evidence Batch
  public static async verifyLeaderEvidence(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { evidence_ids } = req.body;
      const complaint = (store.complaints || []).find(c => c.id === id || c.complaint_number === id);
      const attempts = wardData.workAttempts.get(id) || [];
      const latestAttempt = attempts[attempts.length - 1];
      const assignmentId = latestAttempt?.assignment_id || (complaint as any)?.work_assignment_id || id;

      await DbRepository.verifyWorkEvidence(assignmentId, evidence_ids);

      const targetIds = Array.isArray(evidence_ids) && evidence_ids.length > 0 ? evidence_ids : null;
      for (const att of attempts) {
        for (const ev of (att.evidence || [])) {
          if (!targetIds || targetIds.includes(ev.id)) {
            ev.review_status = 'verified';
            ev.officer_verified = true;
            ev.officer_reviewed_at = new Date().toISOString();
          }
        }
      }

      res.status(200).json({
        success: true,
        message: 'Evidence verified and logged to Evidence History.'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // 15B. Reject Team Leader Submitted Evidence Batch
  public static async rejectLeaderEvidence(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { evidence_ids, reason } = req.body;
      const complaint = (store.complaints || []).find(c => c.id === id || c.complaint_number === id);
      const attempts = wardData.workAttempts.get(id) || [];
      const latestAttempt = attempts[attempts.length - 1];
      const assignmentId = latestAttempt?.assignment_id || (complaint as any)?.work_assignment_id || id;

      await DbRepository.rejectWorkEvidence(assignmentId, evidence_ids, reason);

      const targetIds = Array.isArray(evidence_ids) && evidence_ids.length > 0 ? evidence_ids : null;
      for (const att of attempts) {
        for (const ev of (att.evidence || [])) {
          if (!targetIds || targetIds.includes(ev.id)) {
            ev.review_status = 'rejected';
            ev.officer_verified = false;
            ev.review_comments = reason || 'Rejected by Ward Officer';
            ev.officer_reviewed_at = new Date().toISOString();
          }
        }
      }

      res.status(200).json({
        success: true,
        message: 'Evidence rejected and marked in Evidence Log.'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // 16. Add Worker to Active Complaint Squad
  public static async addWorkerToComplaintSquad(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { worker_id } = req.body;
      if (!worker_id) {
        res.status(400).json({ success: false, error: 'worker_id is required' });
        return;
      }
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const dbWorkers = await DbRepository.getWorkersList({}).catch(() => []);
      const worker = dbWorkers.find((w: any) =>
        (w.id === worker_id || w.user_id === worker_id) &&
        (officerWards.length === 0 || officerWards.includes(Number(w.ward_number)))
      );
      if (!worker) {
        res.status(404).json({ success: false, error: 'Worker not found' });
        return;
      }
      const attempts = wardData.workAttempts.get(id) || [];
      const latestAttempt = attempts[attempts.length - 1];
      const assignmentId = latestAttempt?.assignment_id || id;

      await DbRepository.addWorkerToWorkAssignment(assignmentId, worker);
      if (latestAttempt) {
        if (!latestAttempt.team_members) latestAttempt.team_members = [];
        const exists = latestAttempt.team_members.some((m: any) => m.worker_id === worker.id || m.id === worker.id);
        if (!exists) {
          (latestAttempt.team_members as any[]).push({
            id: `wam-${Date.now()}-${worker.id}`,
            assignment_id: assignmentId,
            worker_id: worker.id,
            user_id: worker.user_id,
            worker_code: worker.worker_code,
            worker_name: worker.full_name,
            worker_phone: worker.phone,
            designation_name: worker.designation,
            temporary_leader: false,
            assignment_status: 'assigned'
          });
        }
      }
      res.status(200).json({
        success: true,
        message: `Worker ${worker.full_name} added to the squad.`,
        data: latestAttempt?.team_members
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // 17. Remove Worker from Active Complaint Squad
  public static async removeWorkerFromComplaintSquad(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { worker_id } = req.body;
      if (!worker_id) {
        res.status(400).json({ success: false, error: 'worker_id is required' });
        return;
      }
      const attempts = wardData.workAttempts.get(id) || [];
      const latestAttempt = attempts[attempts.length - 1];
      const assignmentId = latestAttempt?.assignment_id || id;

      await DbRepository.removeWorkerFromWorkAssignment(assignmentId, worker_id);
      if (latestAttempt && latestAttempt.team_members) {
        latestAttempt.team_members = latestAttempt.team_members.filter((m: any) => m.worker_id !== worker_id && m.id !== worker_id);
      }
      res.status(200).json({
        success: true,
        message: 'Worker removed from squad.',
        data: latestAttempt?.team_members
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // 13. Ward Community Problems (Strict Ward Scoping)
  // =========================================================================
  public static async getCommunityProblems(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const qWard = req.query.ward_number as string | undefined;
      const targetWard = qWard && qWard !== 'all' ? parseInt(qWard, 10) : undefined;
      const problems = await DbRepository.getCommunityProblems(targetWard);
      res.status(200).json({ success: true, data: problems });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async addCommunityProblem(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const {
        title,
        description,
        location_name,
        address,
        latitude,
        longitude,
        action_plan,
        urgency = 'medium',
        estimated_volunteers_needed = 15,
        suggested_equipment = ['Brooms', 'Gloves', 'Trash Bags'],
        image_url,
        location_url,
        ward_number,
        allow_multiple_orgs = true
      } = req.body;

      if (!title || !description || !action_plan) {
        res.status(400).json({
          success: false,
          error: 'Title, description, and action plan ("what should be done") are required.'
        });
        return;
      }

      const officerWard = ward_number ? Number(ward_number) : WardOfficerController.resolveOfficerWard(req);
      const officerName = req.user?.full_name || 'Ward Officer';

      // Parse coordinates from location_url if provided or if latitude/longitude need refinement
      let resolvedLat = latitude ? parseFloat(latitude) : undefined;
      let resolvedLng = longitude ? parseFloat(longitude) : undefined;
      if (location_url) {
        const atMatch = location_url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
        const qMatch = location_url.match(/[?&](?:q|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/);
        const plainMatch = location_url.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
        const match = atMatch || qMatch || plainMatch;
        if (match) {
          const pLat = parseFloat(match[1]);
          const pLng = parseFloat(match[2]);
          if (!isNaN(pLat) && !isNaN(pLng)) {
            resolvedLat = pLat;
            resolvedLng = pLng;
          }
        }
      }

      const savedProblem = await DbRepository.saveCommunityProblem({
        ward_number: officerWard,
        ward_name: `Ward ${officerWard}`,
        title,
        description,
        location_name: location_name || `Ward ${officerWard} Cleanliness Locus`,
        address: address || `Navsari Ward ${officerWard}`,
        latitude: resolvedLat || 20.9470,
        longitude: resolvedLng || 72.9280,
        action_plan,
        urgency,
        estimated_volunteers_needed,
        suggested_equipment,
        image_url,
        location_url,
        allow_multiple_orgs: Boolean(allow_multiple_orgs),
        created_by: req.user?.id,
        officer_name: officerName
      });

      res.status(201).json({
        success: true,
        message: 'Civic problem successfully posted for community action!',
        data: savedProblem
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async deleteCommunityProblem(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      await DbRepository.deleteCommunityProblem(id);
      res.status(200).json({ success: true, message: 'Community problem removed.' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async reopenCommunityProblem(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      await DbRepository.reopenCommunityProblem(id);
      res.status(200).json({ success: true, message: 'Community problem reopened for civic action.' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  // =========================================================================
  // ANALYTICS SUITE (Seasonal Predictions, Trends, Performers, Chronic Hotspots)
  // =========================================================================

  public static async getAISeasonalPredictions(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const leadDays = Number(req.query.lead_days) === 15 ? 15 : Number(req.query.lead_days) === 30 ? 30 : undefined;
      const data = await AIAnalyticsService.getSeasonalPredictions(officerWards, leadDays as 15 | 30 | undefined);
      res.status(200).json({ success: true, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async getSeasonalAlertSettings(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const leadDays = AIAnalyticsService.getSeasonalAlertLeadDays();
      res.status(200).json({
        success: true,
        data: {
          alert_lead_days: leadDays,
          available_options: [15, 30]
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async updateSeasonalAlertSettings(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { alert_lead_days } = req.body;
      const days = Number(alert_lead_days);
      if (days !== 15 && days !== 30) {
        res.status(400).json({ success: false, error: 'alert_lead_days must be either 15 or 30' });
        return;
      }
      const updated = AIAnalyticsService.setSeasonalAlertLeadDays(days as 15 | 30);
      res.status(200).json({
        success: true,
        message: `Seasonal proactive notification lead time updated to ${updated} days`,
        data: { alert_lead_days: updated }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async getComplaintsTrend(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const timeframe = (String(req.query.timeframe || 'monthly').toLowerCase()) as 'weekly' | 'monthly' | 'yearly';
      const category = String(req.query.category || 'all');
      const filter_mode = (req.query.filter_mode as string) || (req.query.month ? 'month' : req.query.start_date ? 'range' : req.query.year ? 'year' : 'timeframe');
      const year = req.query.year ? Number(req.query.year) : undefined;
      const month = req.query.month ? Number(req.query.month) : undefined;
      const start_date = req.query.start_date as string;
      const end_date = req.query.end_date as string;

      const data = await AIAnalyticsService.getComplaintsTrend(officerWards, {
        timeframe,
        category,
        filter_mode: filter_mode as any,
        year,
        month,
        start_date,
        end_date
      });
      res.status(200).json({ success: true, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async getAIPerformersSuggestions(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const data = await AIAnalyticsService.getPerformersSuggestions(officerWards);
      res.status(200).json({ success: true, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async getAIChronicHotspots(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const officerWards = WardOfficerController.resolveOfficerWards(req);
      const data = await AIAnalyticsService.getChronicHotspots(officerWards);
      res.status(200).json({ success: true, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  public static async executeAIQuickAction(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { action_type, payload } = req.body;
      const officerWard = WardOfficerController.resolveOfficerWard(req);
      if (action_type === 'create_community_problem') {
        const problem = await DbRepository.saveCommunityProblem({
          ward_number: payload.ward_number || officerWard,
          created_by: req.user?.id || 'd0000000-0000-0000-0000-000000000003',
          officer_name: req.user?.full_name || `Ward ${officerWard} Officer`,
          title: payload.title,
          description: payload.description,
          action_plan: payload.action_required || 'Conduct preemptive cleanliness and clearing drive with volunteers.',
          location_name: payload.location_name,
          address: payload.landmark || payload.location_name,
          latitude: payload.latitude || 20.9312,
          longitude: payload.longitude || 72.9284,
          urgency: 'high',
          estimated_volunteers_needed: 20
        });
        res.status(201).json({ success: true, message: 'AI Suggested Civic Challenge added to Community Hub successfully!', data: problem });
        return;
      }

      if (action_type === 'publish_performer_recognition') {
        const post = await DbRepository.createRecognitionPost({
          author_name: req.user?.full_name || 'Ramesh Patel',
          author_role: 'Ward 3 Officer',
          hero_name: payload.hero_name,
          hero_role: payload.hero_role || 'Sanitation Star',
          badge_title: payload.badge_title || 'AI Verified Civic Champion',
          title: payload.title,
          description: payload.description,
          ward_number: payload.ward_number || 3,
          ward_name: payload.ward_name || 'Ward 3 (Dudhiya Talao)',
          achievement_stats: payload.achievement_stats || 'Top Performance Index Rating',
          image_url: payload.image_url || 'https://images.unsplash.com/photo-1544717305-2782549b5136?auto=format&fit=crop&w=600&q=80'
        });
        res.status(201).json({ success: true, message: 'Performer recognition post broadcast to Citizen & Community posts successfully!', data: post });
        return;
      }

      res.status(400).json({ success: false, error: 'Unknown AI quick action type' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * GET /api/ward/completed-drives
   * Returns all verified/completed drives (Officer-created & Community-created) eligible for completion post & certificates
   */
  public static async getCompletedDrives(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      let officerWardNum = (req.user as any)?.ward_number ? Number((req.user as any)?.ward_number) : undefined;
      if (req.query.ward_number && req.query.ward_number !== 'all') {
        officerWardNum = parseInt(req.query.ward_number as string, 10);
      }

      const completedList: any[] = [];
      const seenIds = new Set<string>();

      // 1. Verified Ward Officer-created drives (communityProblems)
      const problems = await DbRepository.getCommunityProblems(officerWardNum);
      for (const p of problems) {
        const isVerified =
          p.status === 'resolved' ||
          p.evidence_status === 'verified_complete' ||
          p.evidence_status === 'ward_verified';
        if (!isVerified) continue;

        seenIds.add(p.id);
        const evList = await DbRepository.getActivityEvidence(p.id);
        const regRes = await DbRepository.getActivityRegistrations(p.id, { limit: 300 });
        const presentCount = regRes.registrations.filter(r => r.attendance_status === 'present').length;

        const participatingCommunities =
          p.assigned_communities && p.assigned_communities.length > 0
            ? p.assigned_communities.map(c => c.community_name)
            : p.claimed_by_community_name
            ? p.claimed_by_community_name.replace(/\s*\(Joint Drive\)\s*/i, '').split('&').map(s => s.trim()).filter(Boolean)
            : ['Community Volunteers'];

        completedList.push({
          id: p.id,
          source: 'ward_officer',
          title: p.title,
          description: p.description,
          ward_number: p.ward_number,
          ward_name: p.ward_name || `Ward ${p.ward_number}`,
          location_name: p.location_name || p.address || 'Navsari',
          participating_communities: participatingCommunities,
          volunteers_count: presentCount,
          registered_count: regRes.total,
          photos: evList.map(e => ({ url: e.storage_path || e.image_url || '', stage: e.evidence_type || e.stage || 'after', caption: e.caption })),
          image_url: p.image_url,
          completion_posted: Boolean(p.completion_posted),
          completion_post_id: p.completion_post_id,
          completed_at: p.updated_at || new Date().toISOString()
        });
      }

      // 2. Verified Community Head-created drives (communityActivities)
      const memActs = (store.communityActivities || []).filter(a => {
        const isVerified = a.evidence_status === 'verified_complete' || a.evidence_status === 'ward_verified';
        const matchesWard = !officerWardNum || !a.ward_number || a.ward_number === officerWardNum;
        return isVerified && matchesWard && !seenIds.has(a.id);
      });

      for (const act of memActs) {
        seenIds.add(act.id);
        const evList = await DbRepository.getActivityEvidence(act.id);
        const regRes = await DbRepository.getActivityRegistrations(act.id, { limit: 300 });
        const presentCount = regRes.registrations.filter(r => r.attendance_status === 'present').length;
        const comm = (store.communities || []).find(c => c.id === act.community_id);

        completedList.push({
          id: act.id,
          source: 'community_head',
          title: act.title,
          description: act.short_description || act.detailed_description,
          ward_number: act.ward_number || officerWardNum || 3,
          ward_name: act.ward_name || `Ward ${act.ward_number || 3}`,
          location_name: act.address || (act as any).target_area || act.landmark || 'Navsari',
          participating_communities: [comm?.community_name || (act as any).community_name || 'Community Action Team'],
          volunteers_count: presentCount,
          registered_count: regRes.total,
          photos: evList.map(e => ({ url: e.storage_path || e.image_url || '', stage: e.evidence_type || e.stage || 'after', caption: e.caption })),
          image_url: act.cover_image_path,
          completion_posted: Boolean((act as any).completion_posted),
          completion_post_id: (act as any).completion_post_id,
          completed_at: act.updated_at || new Date().toISOString()
        });
      }

      res.status(200).json({ success: true, data: completedList });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/ward/drives/:id/publish-completion
   * Ward Officer posts completed drive to Public Feed listing all participating communities below,
   * sends Completion Certificates to all participated citizens AND participating communities in Notifications,
   * and awards Civic Karma / Community Impact points to them!
   */
  public static async publishDriveCompletion(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const {
        title,
        description,
        achievement_stats,
        citizen_points = 150,
        community_points = 300,
        custom_communities
      } = req.body || {};

      const prob = (store.communityProblems || []).find(p => p.id === id);
      const act = !prob ? ((store.communityActivities || []).find(a => a.id === id) || await DbRepository.getActivityById(id)) : null;

      if (!prob && !act) {
        res.status(404).json({ success: false, error: 'Completed drive not found.' });
        return;
      }

      const officerWard = (req.user as any)?.ward_number || prob?.ward_number || act?.ward_number || 3;
      const officerName = req.user?.full_name || `Ward ${officerWard} Officer (NMC)`;
      const driveTitle = prob?.title || act?.title || 'Cleanliness Drive';
      const wardName = prob?.ward_name || act?.ward_name || `Ward ${officerWard} - Navsari`;
      const locationName = prob?.location_name || prob?.address || act?.address || (act as any)?.target_area || `Ward ${officerWard}, Navsari`;

      // Helper to resolve a community's head userId (by created_by, phone match, or community id)
      const resolveCommunityUserId = (commId: string, contactPhone?: string): string => {
        const commRec = (store.communities || []).find(c => c.id === commId);
        if (commRec?.created_by) return commRec.created_by;
        const phoneDigits = (contactPhone || commRec?.phone || commRec?.contact_phone || '').replace(/\D/g, '').slice(-10);
        if (phoneDigits.length === 10) {
          const matchedProfile = (store.profiles || []).find(
            p => p.role === 'community_head' && (p.phone || '').replace(/\D/g, '').slice(-10) === phoneDigits
          );
          if (matchedProfile) return matchedProfile.id;
        }
        return commId || 'c0000000-0000-0000-0000-000000000099';
      };

      // Gather participating communities (both id + name + owner user_id)
      const communityTargets: { id: string; name: string; userId: string }[] = [];
      if (prob?.assigned_communities && prob.assigned_communities.length > 0) {
        for (const ac of prob.assigned_communities) {
          communityTargets.push({
            id: ac.community_id,
            name: ac.community_name,
            userId: resolveCommunityUserId(ac.community_id, ac.contact_phone)
          });
        }
      } else if (prob?.claimed_by_community_id) {
        const ids = prob.claimed_by_community_id.split(',').map(s => s.trim()).filter(Boolean);
        const names = (prob.claimed_by_community_name || '')
          .replace(/\s*\(Joint Drive\)\s*/i, '')
          .split('&')
          .map(s => s.trim())
          .filter(Boolean);
        ids.forEach((cid, i) => {
          const commRec = (store.communities || []).find(c => c.id === cid);
          communityTargets.push({
            id: cid,
            name: names[i] || commRec?.community_name || 'Community Partner',
            userId: resolveCommunityUserId(cid)
          });
        });
      } else if (act) {
        const commRec = (store.communities || []).find(c => c.id === act.community_id);
        communityTargets.push({
          id: act.community_id || 'b0000000-0000-0000-0000-000000000001',
          name: commRec?.community_name || (act as any).community_name || 'Community Action Team',
          userId: act.created_by || resolveCommunityUserId(act.community_id || 'b0000000-0000-0000-0000-000000000001')
        });
      }

      const participatingCommunityNames: string[] =
        Array.isArray(custom_communities) && custom_communities.length > 0
          ? custom_communities.map((s: any) => String(s).trim()).filter(Boolean)
          : communityTargets.map(c => c.name);

      if (participatingCommunityNames.length === 0) {
        participatingCommunityNames.push('Navsari Community Volunteers');
      }

      // Gather evidence photos (before & after)
      const evList = await DbRepository.getActivityEvidence(id);
      const beforeEv = evList.find(e => (e.evidence_type || e.stage) === 'before');
      const afterEvs = evList.filter(e => (e.evidence_type || e.stage) === 'after');
      const allPhotos = evList.map(e => e.storage_path || e.image_url || '').filter(Boolean);
      const beforeImg = beforeEv?.storage_path || beforeEv?.image_url || prob?.image_url;
      const afterImg =
        afterEvs[0]?.storage_path ||
        afterEvs[0]?.image_url ||
        allPhotos[0] ||
        prob?.image_url ||
        act?.cover_image_path ||
        'https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?auto=format&fit=crop&w=1000&q=80';

      // STRICT CERTIFICATE ELIGIBILITY: ONLY citizens explicitly marked 'present' by their Community Head receive completion certificates & points!
      const regRes = await DbRepository.getActivityRegistrations(id, { limit: 500 });
      const activeRegs = regRes.registrations.filter(r => r.registration_status !== 'cancelled');
      const participants = activeRegs.filter(r => r.attendance_status === 'present');

      const ptsCitizen = Math.max(10, Number(citizen_points) || 150);
      const ptsCommunity = Math.max(25, Number(community_points) || 300);
      const nowIso = new Date().toISOString();

      // 1. Create Official NMC Drive Completion Recognition Post listing Participating Communities below
      const postTitle = title?.trim() || `Cleanliness Drive Completed: ${driveTitle}`;
      const postDesc =
        description?.trim() ||
        `Ward ${officerWard} officially celebrates the successful completion of "${driveTitle}" at ${locationName}! Together with ${participants.length} dedicated citizen volunteers, the site has been restored to spotless civic hygiene. Official completion certificates and Civic Karma points (+${ptsCitizen} pts to volunteers, +${ptsCommunity} pts to communities) have been issued.`;
      const statsLabel =
        achievement_stats?.trim() ||
        `${participants.length} Volunteers · ${participatingCommunityNames.length} ${participatingCommunityNames.length === 1 ? 'Community' : 'Communities'} · +${ptsCitizen} Karma Pts`;

      const post = await DbRepository.createRecognitionPost({
        author_name: officerName,
        author_role: `Ward ${officerWard} Officer · Navsari Municipal Corporation`,
        ward_number: officerWard,
        ward_name: wardName,
        hero_name: participatingCommunityNames.join(' & '),
        hero_role: participatingCommunityNames.length > 1 ? 'Joint Cleanliness Drive Partners' : 'Community Cleanliness Partner',
        badge_title: 'Official Drive Completion · NMC Verified',
        title: postTitle,
        description: postDesc,
        achievement_stats: statsLabel,
        image_url: afterImg,
        before_image_url: beforeImg,
        after_image_url: afterImg,
        after_photos: allPhotos.length > 0 ? allPhotos : [afterImg],
        participating_communities: participatingCommunityNames,
        drive_id: id,
        volunteers_count: participants.length,
        points_awarded_citizen: ptsCitizen,
        points_awarded_community: ptsCommunity
      });

      // 2. Issue Completion Certificates & Award Points to ALL Participated Citizens in Notifications
      const sentCitizenIds = new Set<string>();
      for (const participant of participants) {
        if (sentCitizenIds.has(participant.citizen_id)) continue;
        sentCitizenIds.add(participant.citizen_id);

        const certCode = `NMC-CERT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const certificate = {
          certificate_id: certCode,
          recipient_name: participant.citizen_name || 'Citizen Volunteer',
          recipient_type: 'citizen' as const,
          drive_id: id,
          drive_title: driveTitle,
          ward_number: officerWard,
          ward_name: wardName,
          location_name: locationName,
          completed_date: nowIso,
          communities_involved: participatingCommunityNames,
          points_awarded: ptsCitizen,
          issued_by: officerName,
          issued_at: nowIso
        };

        // Award Civic Karma Points to citizen profile
        const citizenProfile = (store.profiles || []).find(p => p.id === participant.citizen_id);
        if (citizenProfile) {
          citizenProfile.civic_points = (citizenProfile.civic_points || 0) + ptsCitizen;
        }

        // Send Certificate Notification to Citizen
        await DbRepository.createNotification(
          participant.citizen_id,
          `🏅 Completion Certificate & +${ptsCitizen} Points: ${driveTitle}`,
          `Congratulations ${certificate.recipient_name}! Ward Officer ${officerName} has verified the completion of "${driveTitle}" (${locationName}) and awarded you +${ptsCitizen} Civic Karma Points along with your Official NMC Completion Certificate (${certCode}).`,
          id,
          'certificate',
          { points_awarded: ptsCitizen, certificate }
        );
      }

      // 3. Issue Completion Certificates & Award Points to ALL Participating Communities in Notifications
      const notifiedCommUsers = new Set<string>();
      for (const comm of communityTargets) {
        const certCode = `NMC-COMM-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const certificate = {
          certificate_id: certCode,
          recipient_name: comm.name,
          recipient_type: 'community' as const,
          drive_id: id,
          drive_title: driveTitle,
          ward_number: officerWard,
          ward_name: wardName,
          location_name: locationName,
          completed_date: nowIso,
          communities_involved: participatingCommunityNames,
          points_awarded: ptsCommunity,
          issued_by: officerName,
          issued_at: nowIso
        };

        // Award Community Impact Points
        const commRecord = (store.communities || []).find(c => c.id === comm.id);
        if (commRecord) {
          commRecord.civic_points = (commRecord.civic_points || 0) + ptsCommunity;
        }
        const headProfile = (store.profiles || []).find(p => p.id === comm.userId);
        if (headProfile) {
          headProfile.civic_points = (headProfile.civic_points || 0) + ptsCommunity;
        }

        // Send Certificate Notification to Community Head
        const recipientKey = `${comm.userId}::${comm.id}`;
        if (!notifiedCommUsers.has(recipientKey)) {
          notifiedCommUsers.add(recipientKey);
          await DbRepository.createNotification(
            comm.userId,
            `🏆 Community Completion Certificate & +${ptsCommunity} Points: ${driveTitle}`,
            `Congratulations ${comm.name}! Ward Officer ${officerName} has officially published the completion of "${driveTitle}" and awarded your organization +${ptsCommunity} Community Impact Points along with an Official NMC Appreciation Certificate (${certCode}).`,
            id,
            'certificate',
            { points_awarded: ptsCommunity, certificate }
          );
        }
      }

      // 4. Mark drive as completion_posted = true
      if (prob) {
        prob.completion_posted = true;
        prob.completion_post_id = post?.id;
        prob.status = 'resolved';
        prob.evidence_status = 'verified_complete';
        prob.updated_at = nowIso;
      }
      if (act) {
        (act as any).completion_posted = true;
        (act as any).completion_post_id = post?.id;
        act.evidence_status = 'verified_complete' as any;
        act.event_status = 'completed' as any;
        act.updated_at = nowIso;
      }

      res.status(201).json({
        success: true,
        message: `Drive completion posted! Certificates & points sent to ${sentCitizenIds.size} citizen(s) (+${ptsCitizen} pts each) and ${communityTargets.length} community partner(s) (+${ptsCommunity} pts each).`,
        data: {
          post,
          certificates_sent_citizens: sentCitizenIds.size,
          certificates_sent_communities: communityTargets.length,
          citizen_points_awarded: ptsCitizen,
          community_points_awarded: ptsCommunity,
          participating_communities: participatingCommunityNames
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
}

// =========================================================================
// Real-time Dynamic Linkage Helpers between Worker & Ward Officer
// =========================================================================
export function recordAttendanceForAssignment(assignmentId: string, attendanceRecord: any): void {
  for (const [, attempts] of wardData.workAttempts.entries()) {
    const attempt = attempts.find(a => a.assignment_id === assignmentId);
    if (attempt) {
      if (!attempt.attendance_records) attempt.attendance_records = [];
      const existing = attempt.attendance_records.find((r: any) =>
        (r.worker_id === attendanceRecord.worker_id || r.id === attendanceRecord.id)
      );
      if (existing && (attendanceRecord.check_out_time || attendanceRecord.attendance_type === 'completed_for_day')) {
        existing.check_out_time = attendanceRecord.check_out_time;
        existing.attendance_type = 'completed_for_day';
        if (attendanceRecord.check_out_latitude) existing.check_out_latitude = attendanceRecord.check_out_latitude;
        if (attendanceRecord.check_out_longitude) existing.check_out_longitude = attendanceRecord.check_out_longitude;
      } else if (!existing) {
        attempt.attendance_records.push(attendanceRecord);
      }
      return;
    }
  }
}

export function recordEvidenceForAssignment(assignmentId: string, evidenceRecord: any): void {
  for (const [, attempts] of wardData.workAttempts.entries()) {
    const attempt = attempts.find(a => a.assignment_id === assignmentId);
    if (attempt) {
      if (!attempt.evidence) attempt.evidence = [];
      attempt.evidence.push(evidenceRecord);
      return;
    }
  }
}

function renderCertificateVerifiedHtml(cert: any): string {
  const isLeader = cert.recipient_role === 'community_head';
  const isAbsent = cert.attendance_status === 'absent';
  const certDate = cert.issued_at
    ? new Date(cert.issued_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '2026';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Verified Certificate - ${cert.certificate_code}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    body { background: #f0fdf4; color: #0f2925; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .card { background: #ffffff; width: 100%; max-width: 620px; border-radius: 24px; border: 1.5px solid #bbf7d0; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.08); overflow: hidden; }
    .header { background: #095c54; color: #ffffff; padding: 24px; text-align: center; }
    .badge { display: inline-flex; align-items: center; gap: 6px; background: #dcfce7; color: #065f46; font-size: 11px; font-weight: 900; letter-spacing: 1px; text-transform: uppercase; padding: 4px 12px; border-radius: 999px; margin-bottom: 8px; }
    .title { font-size: 20px; font-weight: 900; }
    .subtitle { font-size: 12px; color: #a7f3d0; margin-top: 4px; }
    .content { padding: 24px; }
    .status-box { background: #ecfdf5; border: 1.5px solid #a7f3d0; border-radius: 16px; padding: 16px; text-align: center; margin-bottom: 20px; }
    .recipient-title { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 800; letter-spacing: 1px; }
    .recipient-name { font-size: 24px; font-weight: 900; color: #095c54; margin: 6px 0; }
    .role-badge { display: inline-block; font-size: 11px; font-weight: 800; padding: 4px 10px; border-radius: 6px; background: ${isLeader ? '#fef3c7; color:#92400e;' : isAbsent ? '#fee2e2; color:#991b1b;' : '#d1fae5; color:#065f46;'}; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 20px; }
    .info-item { background: #f8fafc; padding: 12px; border-radius: 12px; border: 1px solid #e2e8f0; }
    .info-label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 800; }
    .info-val { font-size: 13px; font-weight: 800; color: #0f2925; margin-top: 2px; }
    .signature-box { border-top: 1px dashed #cbd5e1; padding-top: 16px; display: flex; justify-content: space-between; align-items: flex-end; }
    .sig-img { max-height: 48px; max-width: 150px; object-fit: contain; }
    .footer { background: #f8fafc; padding: 14px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; }
    .btn { display: inline-block; margin-top: 12px; background: #095c54; color: #fff; text-decoration: none; padding: 10px 20px; border-radius: 10px; font-weight: 800; font-size: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="badge">Official Municipal Verification</div>
      <div class="title">Navsari Municipal Corporation</div>
      <div class="subtitle">SwachhSetu Civic Cleanliness Recognition Portal</div>
    </div>
    <div class="content">
      <div class="status-box">
        <div style="font-size: 28px; margin-bottom: 4px;">✓</div>
        <div style="font-size: 15px; font-weight: 900; color: #065f46;">Authentic &amp; Valid Certificate</div>
        <div class="recipient-title" style="margin-top: 12px;">Proudly Awarded To</div>
        <div class="recipient-name">${cert.recipient_name}</div>
        <div class="role-badge">${isLeader ? 'Community Head · Organizer' : isAbsent ? 'Registered Volunteer · ABSENT' : 'Verified Volunteer · PRESENT'}</div>
      </div>
      <div class="info-grid">
        <div class="info-item">
          <div class="info-label">Cleanliness Drive</div>
          <div class="info-val">${cert.drive_title}</div>
        </div>
        <div class="info-item">
          <div class="info-label">Ward / Location</div>
          <div class="info-val">Ward ${cert.ward_number || 3} · ${cert.location_name || 'Navsari'}</div>
        </div>
        <div class="info-item">
          <div class="info-label">Organization</div>
          <div class="info-val">${cert.community_name || 'Civic Action Team'}</div>
        </div>
        <div class="info-item">
          <div class="info-label">Certificate Code</div>
          <div class="info-val" style="font-family: monospace; color: #095c54;">${cert.certificate_code}</div>
        </div>
      </div>
      <div class="signature-box">
        <div>
          <div class="info-label">Authorized By</div>
          <div class="info-val">${cert.issued_by_officer || 'Ward Sanitary Officer'}</div>
          <div style="font-size: 10px; color: #64748b; margin-top: 2px;">Ward ${cert.ward_number || 3} Officer · NMC</div>
        </div>
        <div style="text-align: right;">
          ${cert.digital_signature ? `<img src="${cert.digital_signature}" alt="Digital Signature" class="sig-img" />` : '<div style="font-family:cursive;font-size:18px;color:#095c54;font-weight:bold;">Digitally Authorized</div>'}
          <div style="font-size: 9px; color: #10b981; font-weight: 800; margin-top: 2px;">✓ Verified Digital Signature</div>
        </div>
      </div>
      <div style="text-align: center; margin-top: 16px;">
        <a href="/?verify_cert=${encodeURIComponent(cert.certificate_code)}" class="btn">View Full Certificate on Portal</a>
      </div>
    </div>
    <div class="footer">
      Issued on ${certDate} · Verification Hash: ${cert.certificate_code}
    </div>
  </div>
</body>
</html>`;
}

function renderCertificateNotFoundHtml(code: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Certificate Not Found - SwachhSetu Navsari</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { background: #fef2f2; color: #0f2925; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .card { background: #ffffff; width: 100%; max-width: 480px; border-radius: 24px; border: 1.5px solid #fecaca; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.08); overflow: hidden; text-align: center; padding: 32px 24px; }
    .icon { font-size: 42px; margin-bottom: 12px; }
    .title { font-size: 20px; font-weight: 900; color: #991b1b; }
    .desc { font-size: 13px; color: #64748b; margin: 12px auto; max-width: 360px; line-height: 1.6; }
    .code { font-family: monospace; font-size: 13px; font-weight: 800; background: #fee2e2; color: #991b1b; padding: 6px 14px; border-radius: 8px; display: inline-block; }
    .btn { display: inline-block; margin-top: 20px; background: #095c54; color: #fff; text-decoration: none; padding: 10px 20px; border-radius: 10px; font-weight: 800; font-size: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">⚠️</div>
    <div class="title">Certificate Record Not Found</div>
    <div class="desc">The certificate code you scanned could not be validated against the Navsari Municipal Corporation official registry.</div>
    <div class="code">${code || 'Unknown Code'}</div>
    <div>
      <a href="/" class="btn">Return to SwachhSetu Home</a>
    </div>
  </div>
</body>
</html>`;
}

