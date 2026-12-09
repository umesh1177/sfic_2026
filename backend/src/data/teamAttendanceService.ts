import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { pool, isDbConnected } from './db.js';
import { store } from './store.js';
import { DbRepository } from './dbRepository.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isValidUUID = (val?: string | null): val is string => Boolean(val && UUID_REGEX.test(val));

const formatIST = (val: any): string | null => {
  if (!val) return null;
  const d = new Date(val);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
};

/**
 * Coordinates Team Leader squad attendance inspection, Present/Absent marking,
 * worker attendance queries, and worker credential sync across PostgreSQL and memory.
 */
export class TeamAttendanceService {
  public static async getAssignmentTeamMembers(assignmentId: string): Promise<any[]> {
    if (isDbConnected() && isValidUUID(assignmentId)) {
      try {
        const res = await pool.query(`
          SELECT wam.*, COALESCE(wp.worker_code, 'WRK') as worker_code, wp.user_id,
                 COALESCE(p.full_name, wp.username, wp.worker_code) as worker_name,
                 COALESCE(p.phone, '') as worker_phone,
                 COALESCE(wp.designation, wd.designation_name, 'Sanitation Worker') as designation_name,
                 wa_att.attendance_timestamp, wa_att.check_in_time, wa_att.check_out_time,
                 wa_att.attendance_type, wa_att.attendance_status, wa_att.attendance_method,
                 wa_att.marked_by, wa_att.validation_status, wa_att.distance_from_assignment_meters
          FROM work_assignment_members wam
          LEFT JOIN worker_profiles wp ON (wp.id = wam.worker_id OR wp.user_id = wam.worker_id)
          LEFT JOIN profiles p ON p.id = wp.user_id
          LEFT JOIN worker_designations wd ON wd.id = wp.primary_designation_id
          LEFT JOIN LATERAL (
            SELECT attendance_timestamp, check_in_time, check_out_time,
                   attendance_type, attendance_status, attendance_method, marked_by,
                   validation_status, distance_from_assignment_meters
            FROM worker_attendance
            WHERE assignment_id = wam.assignment_id
              AND (worker_id = wam.worker_id OR worker_id = wp.id OR worker_id = wp.user_id)
            ORDER BY attendance_timestamp DESC
            LIMIT 1
          ) wa_att ON TRUE
          WHERE wam.assignment_id = $1
          ORDER BY wam.temporary_leader DESC, worker_name ASC
        `, [assignmentId]);

        return res.rows.map(r => ({
          id: r.id,
          assignment_id: r.assignment_id,
          worker_id: r.worker_id,
          user_id: r.user_id,
          worker_name: r.worker_name,
          worker_code: r.worker_code,
          worker_phone: r.worker_phone,
          designation_name: r.designation_name || 'Sanitation Worker',
          temporary_leader: Boolean(r.temporary_leader),
          assignment_status: r.assignment_status,
          attendance_timestamp: r.attendance_timestamp ? new Date(r.attendance_timestamp).toISOString() : undefined,
          check_in_time: r.check_in_time ? new Date(r.check_in_time).toISOString() : undefined,
          check_out_time: r.check_out_time ? new Date(r.check_out_time).toISOString() : undefined,
          attendance_type: r.attendance_type || undefined,
          attendance_status: r.attendance_status || undefined,
          attendance_method: r.attendance_method || undefined,
          marked_by: r.marked_by || undefined,
          validation_status: r.validation_status,
          distance_from_assignment_meters: r.distance_from_assignment_meters ? parseFloat(r.distance_from_assignment_meters) : undefined
        }));
      } catch (err: any) {
        console.error('[TEAM ATTENDANCE SERVICE - getAssignmentTeamMembers]:', err.message);
      }
    }

    const matchedAssignment = (store.workAssignments || []).find(a => a.id === assignmentId);
    if (matchedAssignment && matchedAssignment.team_members && matchedAssignment.team_members.length > 0) {
      return matchedAssignment.team_members;
    }
    return [];
  }

  public static async getTodayWorkerAttendance(
    workerId: string,
    assignmentId?: string
  ): Promise<{
    date: string;
    status: 'none' | 'checked_in' | 'completed_for_day' | 'absent';
    checkInTime?: string;
    checkOutTime?: string;
    rawCheckInTime?: string;
    rawCheckOutTime?: string;
    latitude?: number;
    longitude?: number;
    assignment_id?: string;
    attendanceMethod?: string;
    validationStatus?: string;
    markedBy?: string;
  }> {
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    if (isDbConnected()) {
      try {
        let res;
        if (assignmentId && isValidUUID(assignmentId)) {
          res = await pool.query(`
            SELECT * FROM worker_attendance
            WHERE (worker_id = $1 OR worker_id IN (SELECT id FROM worker_profiles WHERE user_id = $1))
              AND (assignment_id = $2 OR assignment_id::text = $2::text)
              AND (
                attendance_date = CURRENT_DATE
                OR DATE(attendance_timestamp AT TIME ZONE 'Asia/Kolkata') = CURRENT_DATE
                OR DATE(attendance_timestamp) = CURRENT_DATE
              )
            ORDER BY attendance_timestamp DESC
            LIMIT 1
          `, [workerId, assignmentId]);
        } else {
          res = await pool.query(`
            SELECT * FROM worker_attendance
            WHERE (worker_id = $1 OR worker_id IN (SELECT id FROM worker_profiles WHERE user_id = $1))
              AND (
                attendance_date = CURRENT_DATE
                OR DATE(attendance_timestamp AT TIME ZONE 'Asia/Kolkata') = CURRENT_DATE
                OR DATE(attendance_timestamp) = CURRENT_DATE
              )
            ORDER BY attendance_timestamp DESC
            LIMIT 1
          `, [workerId]);
        }

        if (res.rows.length > 0) {
          const r = res.rows[0];
          const isMarkedAbsent =
            r.attendance_type === 'absent' ||
            r.attendance_status === 'absent' ||
            r.validation_status === 'leader_absent';
          const hasCheckedOut = !isMarkedAbsent && Boolean(r.check_out_time || r.attendance_type === 'completed_for_day');
          const hasCheckedIn = !isMarkedAbsent && Boolean(r.check_in_time || r.attendance_type === 'check_in' || r.attendance_status === 'present' || r.attendance_timestamp);
          const cin = isMarkedAbsent ? undefined : (r.check_in_time || r.attendance_timestamp);
          const cout = isMarkedAbsent ? undefined : r.check_out_time;

          return {
            date: todayStr,
            status: isMarkedAbsent ? 'absent' : (hasCheckedOut ? 'completed_for_day' : (hasCheckedIn ? 'checked_in' : 'none')),
            checkInTime: formatIST(cin) || undefined,
            checkOutTime: formatIST(cout) || undefined,
            rawCheckInTime: cin ? new Date(cin).toISOString() : undefined,
            rawCheckOutTime: cout ? new Date(cout).toISOString() : undefined,
            latitude: r.latitude ? parseFloat(r.latitude) : undefined,
            longitude: r.longitude ? parseFloat(r.longitude) : undefined,
            assignment_id: r.assignment_id,
            attendanceMethod: r.attendance_method || undefined,
            validationStatus: r.validation_status || undefined,
            markedBy: r.marked_by || undefined
          };
        } else if (assignmentId) {
          return {
            date: todayStr,
            status: 'none',
            assignment_id: assignmentId
          };
        }
      } catch (err: any) {
        console.error('[TEAM ATTENDANCE SERVICE - getTodayWorkerAttendance]:', err.message);
      }
    }

    const memList: any[] = (store as any).workerAttendances || [];
    const todayRec = memList.find((a: any) => {
      const matchWorker = a.worker_id === workerId || (a.user_id && a.user_id === workerId);
      const matchAssignment = !assignmentId || a.assignment_id === assignmentId;
      const recDate = (a.attendance_timestamp || a.created_at || '').split('T')[0];
      return matchWorker && matchAssignment && recDate === todayStr;
    });

    if (todayRec) {
      const isMarkedAbsent =
        todayRec.attendance_type === 'absent' ||
        todayRec.attendance_status === 'absent' ||
        todayRec.validation_status === 'leader_absent';
      const isCompleted = !isMarkedAbsent && (todayRec.attendance_type === 'completed_for_day' || Boolean(todayRec.check_out_time));
      const isCheckedIn = !isMarkedAbsent && (todayRec.attendance_type === 'check_in' || todayRec.attendance_status === 'present' || Boolean(todayRec.check_in_time || todayRec.attendance_timestamp));
      const cin = isMarkedAbsent ? undefined : (todayRec.check_in_time || todayRec.attendance_timestamp);
      const cout = isMarkedAbsent ? undefined : todayRec.check_out_time;
      return {
        date: todayStr,
        status: isMarkedAbsent ? 'absent' : (isCompleted ? 'completed_for_day' : (isCheckedIn ? 'checked_in' : 'none')),
        checkInTime: formatIST(cin) || undefined,
        checkOutTime: formatIST(cout) || undefined,
        rawCheckInTime: cin ? new Date(cin).toISOString() : undefined,
        rawCheckOutTime: cout ? new Date(cout).toISOString() : undefined,
        latitude: todayRec.latitude,
        longitude: todayRec.longitude,
        assignment_id: todayRec.assignment_id,
        attendanceMethod: todayRec.attendance_method,
        validationStatus: todayRec.validation_status,
        markedBy: todayRec.marked_by
      };
    }

    return {
      date: todayStr,
      status: 'none',
      assignment_id: assignmentId
    };
  }

  public static async getWorkerAttendanceHistory(workerId: string): Promise<any[]> {
    if (isDbConnected() && isValidUUID(workerId)) {
      try {
        const res = await pool.query(`
          SELECT wa.*
          FROM worker_attendance wa
          WHERE wa.worker_id = $1
             OR wa.worker_id IN (SELECT id FROM worker_profiles WHERE user_id = $1)
          ORDER BY wa.attendance_timestamp DESC
        `, [workerId]);

        return res.rows.map(r => ({
          id: r.id,
          assignment_id: r.assignment_id,
          worker_id: r.worker_id,
          attendance_timestamp: r.attendance_timestamp.toISOString(),
          check_in_time: r.check_in_time ? new Date(r.check_in_time).toISOString() : undefined,
          check_out_time: r.check_out_time ? new Date(r.check_out_time).toISOString() : undefined,
          attendance_type: r.attendance_type || (r.attendance_status === 'absent' || r.validation_status === 'leader_absent' ? 'absent' : undefined),
          attendance_status: r.attendance_status || undefined,
          marked_by: r.marked_by || undefined,
          latitude: parseFloat(r.latitude || '0'),
          longitude: parseFloat(r.longitude || '0'),
          gps_accuracy: parseFloat(r.gps_accuracy || '10'),
          distance_from_assignment_meters: parseFloat(r.distance_from_assignment_meters || '0'),
          geofence_radius_meters: parseInt(r.geofence_radius_meters || '150', 10),
          validation_status: r.validation_status,
          validation_reason: r.validation_reason,
          attendance_method: r.attendance_method,
          created_at: r.created_at ? r.created_at.toISOString() : new Date().toISOString()
        }));
      } catch (err: any) {
        console.error('[TEAM ATTENDANCE SERVICE - getWorkerAttendanceHistory]:', err.message);
      }
    }

    return ((store as any).workerAttendances || []).filter(
      (a: any) => a.worker_id === workerId
    );
  }

  public static async enrichComplaintAttendanceAttempts(attempts: any[]): Promise<any[]> {
    if (!isDbConnected() || !Array.isArray(attempts) || attempts.length === 0) return attempts;
    const assIds = attempts.map(a => a.assignment_id).filter((id: any) => isValidUUID(id));
    if (assIds.length === 0) return attempts;

    try {
      const res = await pool.query(
        `SELECT id, assignment_id, worker_id, attendance_type, attendance_status, validation_status, attendance_method, marked_by, check_in_time, check_out_time, attendance_timestamp
         FROM worker_attendance
         WHERE assignment_id = ANY($1::uuid[])`,
        [assIds]
      );
      const byAssId = new Map<string, any[]>();
      for (const r of res.rows) {
        const key = String(r.assignment_id);
        if (!byAssId.has(key)) byAssId.set(key, []);
        byAssId.get(key)!.push(r);
      }

      return attempts.map(att => {
        const dbRows = byAssId.get(String(att.assignment_id)) || [];
        if (dbRows.length === 0) return att;
        const dbMap = new Map<string, any>(dbRows.map(r => [String(r.id), r]));
        return {
          ...att,
          attendance_records: (att.attendance_records || []).map((rec: any) => {
            const raw = dbMap.get(String(rec.id)) || dbRows.find(r => String(r.worker_id) === String(rec.worker_id));
            if (!raw) return rec;
            const isAbsent = raw.attendance_type === 'absent' || raw.attendance_status === 'absent' || raw.validation_status === 'leader_absent';
            return {
              ...rec,
              attendance_type: raw.attendance_type || (isAbsent ? 'absent' : rec.attendance_type),
              attendance_status: raw.attendance_status || (isAbsent ? 'absent' : 'present'),
              attendance_method: raw.attendance_method || rec.attendance_method,
              marked_by: raw.marked_by || rec.marked_by,
              validation_status: raw.validation_status || rec.validation_status,
              check_in_time: isAbsent ? undefined : (raw.check_in_time ? new Date(raw.check_in_time).toISOString() : rec.check_in_time),
              check_out_time: isAbsent ? undefined : (raw.check_out_time ? new Date(raw.check_out_time).toISOString() : rec.check_out_time)
            };
          })
        };
      });
    } catch {
      return attempts;
    }
  }

  public static async ensureWorkerAuthCredentials(
    savedWorker: any,
    workerPassword: string,
    passwordHash?: string
  ): Promise<void> {
    if (!isDbConnected() || !savedWorker) return;
    try {
      const validUserId = isValidUUID(savedWorker.user_id) ? savedWorker.user_id : randomUUID();
      const hash = passwordHash || await bcrypt.hash(workerPassword || 'Worker@123', 10);
      const effectiveUsername = savedWorker.username && String(savedWorker.username).trim()
        ? String(savedWorker.username).trim()
        : savedWorker.worker_code;
      const cleanPhone = savedWorker.phone && String(savedWorker.phone).trim() ? String(savedWorker.phone).trim() : null;

      await pool.query(
        `INSERT INTO profiles (id, full_name, phone, username, plain_password, address, locality, ward_number, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'worker', TRUE)
         ON CONFLICT (id) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           phone = COALESCE(EXCLUDED.phone, profiles.phone),
           username = COALESCE(EXCLUDED.username, profiles.username),
           plain_password = COALESCE(EXCLUDED.plain_password, profiles.plain_password),
           ward_number = EXCLUDED.ward_number,
           role = 'worker',
           is_active = TRUE,
           updated_at = CURRENT_TIMESTAMP`,
        [
          validUserId,
          savedWorker.full_name?.trim() || 'Municipal Worker',
          cleanPhone,
          effectiveUsername,
          workerPassword,
          savedWorker.address || 'Navsari Municipal Staff Quarters',
          savedWorker.locality || `Ward ${savedWorker.ward_number || 3}`,
          savedWorker.ward_number || 3
        ]
      ).catch(() => { });

      await pool.query(
        `INSERT INTO citizen_auth_profiles (id, user_id, mobile_number, password_hash, plain_password, mobile_verified, account_status)
         VALUES ($1, $2, $3, $4, $5, TRUE, 'active')
         ON CONFLICT (user_id) DO UPDATE SET
           mobile_number = COALESCE(EXCLUDED.mobile_number, citizen_auth_profiles.mobile_number),
           password_hash = COALESCE(EXCLUDED.password_hash, citizen_auth_profiles.password_hash),
           plain_password = COALESCE(EXCLUDED.plain_password, citizen_auth_profiles.plain_password),
           account_status = 'active',
           updated_at = CURRENT_TIMESTAMP`,
        [randomUUID(), validUserId, cleanPhone, hash, workerPassword]
      ).catch(() => { });

      await pool.query(
        `INSERT INTO user_roles (user_id, role) VALUES ($1, 'worker') ON CONFLICT (user_id, role) DO NOTHING`,
        [validUserId]
      ).catch(() => { });

      if (isValidUUID(savedWorker.id)) {
        await pool.query(
          `UPDATE worker_profiles SET user_id = $1, username = COALESCE(username, $2), plain_password = COALESCE(plain_password, $3) WHERE id = $4`,
          [validUserId, effectiveUsername, workerPassword, savedWorker.id]
        ).catch(() => { });
      }
    } catch (err: any) {
      console.error('[TEAM ATTENDANCE SERVICE - ensureWorkerAuthCredentials]:', err.message);
    }
  }

  public static async updateWorkerAuthCredentials(workerId: string, updates: any): Promise<void> {
    if (!isDbConnected() || !isValidUUID(workerId)) return;
    if (!updates?.username && !updates?.plain_password && !updates?.password && !updates?.full_name && !updates?.phone) return;
    try {
      const wpRes = await pool.query(`SELECT user_id FROM worker_profiles WHERE id = $1 LIMIT 1`, [workerId]);
      const userId = wpRes.rows[0]?.user_id;
      const trimmedUsername = updates.username && String(updates.username).trim() ? String(updates.username).trim() : null;
      const newPass = updates.plain_password || updates.password;
      const trimmedPass = newPass && String(newPass).trim() ? String(newPass).trim() : null;

      if (trimmedUsername || trimmedPass) {
        await pool.query(
          `UPDATE worker_profiles
           SET username = COALESCE($1, username),
               plain_password = COALESCE($2, plain_password),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $3`,
          [trimmedUsername, trimmedPass, workerId]
        );
      }

      if (userId) {
        if (trimmedUsername || trimmedPass) {
          await pool.query(
            `UPDATE profiles
             SET username = COALESCE($1, username),
                 plain_password = COALESCE($2, plain_password),
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $3`,
            [trimmedUsername, trimmedPass, userId]
          );
        }
        if (trimmedPass) {
          const pwdHash = await bcrypt.hash(trimmedPass, 10);
          await pool.query(
            `UPDATE citizen_auth_profiles
             SET password_hash = $1,
                 plain_password = $2,
                 updated_at = CURRENT_TIMESTAMP
             WHERE user_id = $3`,
            [pwdHash, trimmedPass, userId]
          ).catch(() => { });
        }
      }
    } catch (err: any) {
      console.error('[TEAM ATTENDANCE SERVICE - updateWorkerAuthCredentials]:', err.message);
    }
  }

  public static async getAssignmentTeamAttendanceDetails(assignmentId: string): Promise<{
    assignment: any;
    members: any[];
    summary: { total: number; present: number; absent: number; pending: number };
  }> {
    const assignment = await DbRepository.getAssignmentById(assignmentId);
    const members = await this.getAssignmentTeamMembers(assignmentId);

    let attRows: any[] = [];
    if (isDbConnected() && isValidUUID(assignmentId)) {
      try {
        const res = await pool.query(
          `SELECT * FROM worker_attendance WHERE assignment_id = $1 ORDER BY attendance_timestamp DESC`,
          [assignmentId]
        );
        attRows = res.rows;
      } catch (err: any) {
        console.error('[TEAM ATTENDANCE SERVICE - getAssignmentTeamAttendanceDetails]:', err.message);
      }
    } else {
      attRows = ((store as any).workerAttendances || []).filter((a: any) => a.assignment_id === assignmentId);
    }

    const enrichedMembers = (members || []).map((m: any) => {
      const mIds = [m.worker_id, m.user_id].filter(Boolean).map(String);
      const rec = attRows.find((r: any) => mIds.includes(String(r.worker_id)));

      const isAbsent = Boolean(
        rec && (
          rec.attendance_type === 'absent' ||
          rec.attendance_status === 'absent' ||
          rec.validation_status === 'leader_absent'
        )
      );
      const isPresent = Boolean(rec && !isAbsent);

      const rawCin = isAbsent ? null : (rec?.check_in_time || rec?.attendance_timestamp || m.check_in_time || m.attendance_timestamp || null);
      const rawCout = isAbsent ? null : (rec?.check_out_time || m.check_out_time || null);
      const attendance_status: 'present' | 'absent' | 'pending' = isAbsent ? 'absent' : (isPresent ? 'present' : 'pending');

      return {
        worker_id: m.worker_id,
        user_id: m.user_id || null,
        worker_name: m.worker_name || m.full_name || m.name || 'Assigned Worker',
        worker_code: m.worker_code || 'WRK',
        worker_phone: m.worker_phone || '',
        designation_name: m.designation_name || 'Sanitation Worker',
        temporary_leader: Boolean(m.temporary_leader),
        assignment_status: m.assignment_status || 'assigned',
        attendance_status,
        validation_status: rec?.validation_status || m.validation_status || null,
        attendance_method: rec?.attendance_method || m.attendance_method || null,
        marked_by: rec?.marked_by || m.marked_by || null,
        check_in_time: rawCin ? new Date(rawCin).toISOString() : null,
        check_out_time: rawCout ? new Date(rawCout).toISOString() : null,
        check_in_display: formatIST(rawCin),
        check_out_display: formatIST(rawCout),
        attendance_timestamp: rec?.attendance_timestamp ? new Date(rec.attendance_timestamp).toISOString() : null,
        distance_from_assignment_meters: rec?.distance_from_assignment_meters !== undefined && rec?.distance_from_assignment_meters !== null
          ? parseFloat(rec.distance_from_assignment_meters)
          : (m.distance_from_assignment_meters ?? null)
      };
    });

    const summary = {
      total: enrichedMembers.length,
      present: enrichedMembers.filter(m => m.attendance_status === 'present').length,
      absent: enrichedMembers.filter(m => m.attendance_status === 'absent').length,
      pending: enrichedMembers.filter(m => m.attendance_status === 'pending').length
    };

    return { assignment, members: enrichedMembers, summary };
  }

  public static async markTeamMemberAttendanceByLeader(
    assignmentId: string,
    targetWorkerId: string,
    leaderWorkerId: string,
    leaderName: string,
    status: 'present' | 'absent'
  ): Promise<{ success: boolean; attendance: any; members: any[]; summary: any; message: string }> {
    const members = await this.getAssignmentTeamMembers(assignmentId);
    const matchedMember: any = members.find((m: any) =>
      String(m.worker_id) === String(targetWorkerId) ||
      (m.user_id && String(m.user_id) === String(targetWorkerId))
    );
    if (!matchedMember) {
      throw new Error('Target worker is not a member of this assignment squad.');
    }

    const canonicalWorkerId = String(matchedMember.worker_id);
    const assignment = await DbRepository.getAssignmentById(assignmentId);
    const taskLat = assignment?.latitude ?? 20.9485;
    const taskLon = assignment?.longitude ?? 72.9260;
    const geofenceRadius = assignment?.attendance_radius_meters ?? 150;
    const nowIso = new Date().toISOString();
    const validationStatus = status === 'present' ? 'leader_present' : 'leader_absent';
    const attendanceType = status === 'present' ? 'check_in' : 'absent';
    const validationReason = status === 'present'
      ? `Marked Present by Team Leader (${leaderName})`
      : `Marked Absent by Team Leader (${leaderName})`;

    const savedRecord: any = {
      id: `att-${Date.now()}`,
      assignment_id: assignmentId,
      worker_id: canonicalWorkerId,
      user_id: matchedMember.user_id || undefined,
      attendance_timestamp: nowIso,
      check_in_time: status === 'present' ? nowIso : undefined,
      check_out_time: undefined,
      attendance_type: attendanceType,
      attendance_status: status,
      attendance_method: 'leader_marked',
      marked_by: leaderName,
      latitude: taskLat,
      longitude: taskLon,
      gps_accuracy: 10,
      distance_from_assignment_meters: 0,
      geofence_radius_meters: geofenceRadius,
      validation_status: validationStatus,
      validation_reason: validationReason,
      created_at: nowIso
    };

    if (isDbConnected() && isValidUUID(assignmentId) && isValidUUID(canonicalWorkerId)) {
      const existing = await pool.query(`
        SELECT id, check_in_time, check_out_time FROM worker_attendance
        WHERE assignment_id = $1
          AND (worker_id = $2 OR ($3::text <> '' AND worker_id::text = $3::text))
          AND (
            attendance_date = CURRENT_DATE
            OR DATE(attendance_timestamp AT TIME ZONE 'Asia/Kolkata') = CURRENT_DATE
            OR DATE(attendance_timestamp) = CURRENT_DATE
          )
        ORDER BY attendance_timestamp DESC
        LIMIT 1
      `, [assignmentId, canonicalWorkerId, matchedMember.user_id ? String(matchedMember.user_id) : '']);

      if (existing.rows.length > 0) {
        const rec = existing.rows[0];
        if (status === 'present') {
          const upd = await pool.query(`
            UPDATE worker_attendance
            SET attendance_type = CASE WHEN check_out_time IS NOT NULL THEN 'completed_for_day' ELSE 'check_in' END,
                attendance_status = 'present',
                check_in_time = COALESCE(check_in_time, CURRENT_TIMESTAMP),
                attendance_timestamp = CURRENT_TIMESTAMP,
                validation_status = 'leader_present',
                validation_reason = $2,
                attendance_method = 'leader_marked',
                marked_by = $3
            WHERE id = $1
            RETURNING *
          `, [rec.id, validationReason, leaderName]);
          if (upd.rows[0]) {
            savedRecord.id = upd.rows[0].id;
            savedRecord.check_in_time = upd.rows[0].check_in_time ? new Date(upd.rows[0].check_in_time).toISOString() : nowIso;
            savedRecord.check_out_time = upd.rows[0].check_out_time ? new Date(upd.rows[0].check_out_time).toISOString() : undefined;
          }
        } else {
          const upd = await pool.query(`
            UPDATE worker_attendance
            SET attendance_type = 'absent',
                attendance_status = 'absent',
                check_in_time = NULL,
                check_out_time = NULL,
                attendance_timestamp = CURRENT_TIMESTAMP,
                validation_status = 'leader_absent',
                validation_reason = $2,
                attendance_method = 'leader_marked',
                marked_by = $3
            WHERE id = $1
            RETURNING *
          `, [rec.id, validationReason, leaderName]);
          if (upd.rows[0]) {
            savedRecord.id = upd.rows[0].id;
          }
        }
      } else {
        const ins = await pool.query(`
          INSERT INTO worker_attendance (
            assignment_id, worker_id, latitude, longitude, gps_accuracy,
            distance_from_assignment_meters, geofence_radius_meters,
            validation_status, validation_reason, attendance_method,
            attendance_type, attendance_status, marked_by,
            check_in_time, attendance_date
          ) VALUES ($1, $2, $3, $4, 10, 0, $5, $6, $7, 'leader_marked', $8, $9, $10, $11, CURRENT_DATE)
          RETURNING *
        `, [
          assignmentId,
          canonicalWorkerId,
          taskLat,
          taskLon,
          geofenceRadius,
          validationStatus,
          validationReason,
          attendanceType,
          status,
          leaderName,
          status === 'present' ? new Date() : null
        ]);
        if (ins.rows[0]) {
          savedRecord.id = ins.rows[0].id;
        }
      }

      await pool.query(`
        UPDATE work_assignment_members
        SET assignment_status = $1
        WHERE assignment_id = $2 AND worker_id = $3
      `, [status === 'present' ? 'present' : 'absent', assignmentId, canonicalWorkerId]).catch(() => { });

      await pool.query(`
        UPDATE worker_profiles
        SET attendance_today = $1
        WHERE id = $2
      `, [status === 'present' ? 'Present' : 'Absent', canonicalWorkerId]).catch(() => { });

      if (status === 'present') {
        await pool.query(`
          UPDATE work_assignments
          SET status = CASE WHEN status = 'assigned' THEN 'in_progress' ELSE status END,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
        `, [assignmentId]).catch(() => { });
      }
    }

    if (!(store as any).workerAttendances) (store as any).workerAttendances = [];
    const memAtts: any[] = (store as any).workerAttendances;
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const idx = memAtts.findIndex(a =>
      a.assignment_id === assignmentId &&
      (a.worker_id === canonicalWorkerId || (matchedMember.user_id && a.worker_id === matchedMember.user_id)) &&
      (a.attendance_timestamp || a.created_at || '').startsWith(todayStr)
    );
    if (idx >= 0) {
      memAtts[idx] = { ...memAtts[idx], ...savedRecord };
    } else {
      memAtts.unshift(savedRecord);
    }

    const memWa = (store.workAssignments || []).find(a => a.id === assignmentId);
    if (memWa) {
      if (status === 'present' && memWa.status === 'assigned') memWa.status = 'in_progress';
      const memM = (memWa.team_members || []).find((m: any) => m.worker_id === canonicalWorkerId || m.user_id === canonicalWorkerId);
      if (memM) {
        memM.assignment_status = status === 'present' ? 'present' : 'absent';
      }
    }
    const memW = (store.workers || []).find((w: any) => w.id === canonicalWorkerId || w.user_id === canonicalWorkerId);
    if (memW) {
      memW.attendance_today = status === 'present' ? 'Present' : 'Absent';
    }

    const updated = await this.getAssignmentTeamAttendanceDetails(assignmentId);
    return {
      success: true,
      attendance: savedRecord,
      members: updated.members,
      summary: updated.summary,
      message: `${matchedMember.worker_name} marked ${status === 'present' ? 'Present' : 'Absent'} by ${leaderName}.`
    };
  }
}
