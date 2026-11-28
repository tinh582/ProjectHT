import express from 'express';
import { runSql, sqlVal } from '../../nativeSql.js';
const router = express.Router();

function dateInTimeZone(value, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(value));
  const date = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${date.year}-${date.month}-${date.day}`;
}

function addCalendarDays(date, amount) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

// Copy-pasteable Supabase SQL Editor queries:
// 1) SELECT public.parking_report('Asia/Ho_Chi_Minh');
// 2) SELECT id, zone_name, total_capacity, current_occupancy, drainage_status, sensor_status, cctv_coverage, lighting_status FROM public.parking_zones WHERE vehicle_type = 'Ô tô';
// 3) SELECT id, status, zone_id FROM public.parking_slots WHERE status IN ('empty', 'rented', 'occupied');
// 4) SELECT ps.id, ps.vehicle_id, ps.status, v.type FROM public.parking_sessions ps INNER JOIN public.vehicles v ON v.id = ps.vehicle_id WHERE v.type = 'Ô tô' AND ps.status = 'active';
// 5) SELECT id, amount, plan_name, confirmed_at, created_at FROM public.transactions WHERE status = 'completed';
router.get(['/', '/car-metrics'], async (req, res) => {
  const p_time_zone = process.env.REPORT_TIME_ZONE || 'Asia/Ho_Chi_Minh';

  let baseReport = {};
  try {
    const rpcRes = await runSql(
      req.db,
      `SELECT public.parking_report(${sqlVal(p_time_zone)});`
    );
    baseReport = rpcRes.data || {};
  } catch (err) {
    console.warn('Base parking_report rpc failed, computing fallback report:', err.message);
  }

  const [carZones, carSlots, carSessions, activeSubscriptions, paymentReport] = await Promise.all([
    runSql(
      req.db,
      `SELECT id, zone_name, total_capacity, current_occupancy, drainage_status, sensor_status, cctv_coverage, lighting_status
       FROM public.parking_zones
       WHERE vehicle_type = 'Ô tô';`
    ),
    runSql(
      req.db,
      `SELECT id, status, zone_id
       FROM public.parking_slots
       WHERE status IN ('empty', 'rented', 'occupied');`
    ),
    runSql(
      req.db,
      `SELECT ps.id, ps.vehicle_id, ps.status, v.type
       FROM public.parking_sessions ps
       INNER JOIN public.vehicles v ON v.id = ps.vehicle_id
       WHERE v.type = 'Ô tô' AND ps.status = 'active';`
    ),
    runSql(
      req.db,
      `SELECT id, amount, plan_name, confirmed_at, created_at
       FROM public.transactions
       WHERE status = 'completed';`
    ),
    runSql(
      req.db,
      `SELECT t.id, p.name AS customer_name, p.email AS customer_email,
         t.plan_name, t.amount, t.status, t.created_at, t.confirmed_at
       FROM public.transactions t
       LEFT JOIN public.profiles p ON p.id = t.user_id
       ORDER BY t.created_at DESC
       LIMIT 100;`
    )
  ]);
  if (paymentReport.error) throw paymentReport.error;
  const reportEndDate = baseReport.reportEndDate || dateInTimeZone(new Date(), p_time_zone);
  const reportStartDate = baseReport.reportStartDate || addCalendarDays(reportEndDate, -6);
  const paymentReportItems = (paymentReport.data || []).filter((payment) => {
    const activityDate = payment.confirmed_at || payment.created_at;
    if (!activityDate) return false;
    const paymentDate = dateInTimeZone(activityDate, p_time_zone);
    return paymentDate >= reportStartDate && paymentDate <= reportEndDate;
  });

  const carZoneData = Array.isArray(carZones.data) ? carZones.data : [];
  const carCapacity = carZoneData.reduce((acc, z) => acc + (z.total_capacity || 0), 0);
  const carActiveInLot = Array.isArray(carSessions.data) ? carSessions.data.length : 0;
  const carOccupancy = carZoneData.reduce((acc, z) => acc + (z.current_occupancy || 0), 0);
  const carAvailable = Math.max(0, carCapacity - carOccupancy);

  const allTx = Array.isArray(activeSubscriptions.data) ? activeSubscriptions.data : [];
  const now = new Date();
  const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 3600 * 1000);

  const carDailyRevenue = Number(baseReport.todayRevenue || 0);
  const carWeeklyRevenue = Array.isArray(baseReport.reportData)
    ? baseReport.reportData.reduce((total, day) => total + Number(day.revenue || 0), 0)
    : 0;
  let carMonthlyRevenue = 0;
  const revenueByPlan = {};

  allTx.forEach(tx => {
    const amt = Number(tx.amount || 0);
    const txDate = new Date(tx.confirmed_at || tx.created_at);
    if (txDate >= oneMonthAgo) {
      carMonthlyRevenue += amt;
    }
    const pName = tx.plan_name || 'Gói tiêu chuẩn';
    revenueByPlan[pName] = (revenueByPlan[pName] || 0) + amt;
  });

  res.json({
    ...baseReport,
    paymentReport: paymentReportItems,
    carMetrics: {
      carCapacity,
      carActiveInLot,
      carAvailable,
      carOccupancyRate: carCapacity > 0 ? Math.round((carOccupancy / carCapacity) * 100) : 0,
      carDailyRevenue,
      carWeeklyRevenue,
      carMonthlyRevenue,
      revenueByPlan,
      activeCarSubscriptions: allTx.length,
      infrastructureZones: carZoneData,
    }
  });
});

export default router;
