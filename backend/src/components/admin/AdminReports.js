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

function hourInTimeZone(value, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    hour12: false
  }).formatToParts(new Date(value));
  const h = Number(parts.find(({ type }) => type === 'hour')?.value || 0);
  return Number.isFinite(h) ? h % 24 : 0;
}

function addCalendarDays(date, amount) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isIsoMonth(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}$/.test(value);
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function formatDayShort(isoDate) {
  const [, m, d] = isoDate.split('-');
  return `${d}/${m}`;
}

// Copy-pasteable Supabase SQL Editor queries:
// 1) SELECT public.parking_report('Asia/Ho_Chi_Minh');
// 2) SELECT id, zone_name, total_capacity, current_occupancy, drainage_status, sensor_status, cctv_coverage, lighting_status FROM public.parking_zones WHERE vehicle_type = 'Ô tô';
// 3) SELECT id, status, zone_id FROM public.parking_slots WHERE status IN ('empty', 'rented', 'occupied');
// 4) SELECT ps.id, ps.vehicle_id, ps.status, v.type FROM public.parking_sessions ps INNER JOIN public.vehicles v ON v.id = ps.vehicle_id WHERE v.type = 'Ô tô' AND ps.status = 'active';
// 5) SELECT id, amount, plan_name, confirmed_at, created_at FROM public.transactions WHERE status = 'completed';
router.get(['/', '/car-metrics'], async (req, res) => {
  const p_time_zone = process.env.REPORT_TIME_ZONE || 'Asia/Ho_Chi_Minh';
  const rawMode = String(req.query?.mode || '').toLowerCase();
  const hasCustomFilter = ['day', 'week', 'month'].includes(rawMode) || isIsoDate(req.query?.date) || isIsoMonth(req.query?.month);
  const periodMode = ['day', 'week', 'month'].includes(rawMode) ? rawMode : 'week';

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
       LIMIT 300;`
    )
  ]);
  if (paymentReport.error) throw paymentReport.error;

  const todayIso = baseReport.reportEndDate || dateInTimeZone(new Date(), p_time_zone);
  const allTx = Array.isArray(activeSubscriptions.data) ? activeSubscriptions.data : [];

  let reportStartDate = baseReport.reportStartDate || addCalendarDays(todayIso, -6);
  let reportEndDate = todayIso;
  let reportData = Array.isArray(baseReport.reportData) ? baseReport.reportData : [];

  if (hasCustomFilter) {
    if (periodMode === 'day') {
      const targetDate = isIsoDate(req.query?.date) ? req.query.date : todayIso;
      reportStartDate = targetDate;
      reportEndDate = targetDate;
      // 8 three-hour buckets (00-03, 03-06, ..., 21-24) so any chosen day shows crisp intraday distribution
      const buckets = Array.from({ length: 8 }, (_, idx) => {
        const startH = String(idx * 3).padStart(2, '0');
        const endH = String((idx + 1) * 3).padStart(2, '0');
        return { name: `${startH}h–${endH}h`, date: targetDate, revenue: 0 };
      });
      allTx.forEach((tx) => {
        const ts = tx.confirmed_at || tx.created_at;
        if (!ts) return;
        if (dateInTimeZone(ts, p_time_zone) !== targetDate) return;
        const h = hourInTimeZone(ts, p_time_zone);
        const bucketIdx = Math.min(7, Math.floor(h / 3));
        buckets[bucketIdx].revenue += Number(tx.amount || 0);
      });
      reportData = buckets;
    } else if (periodMode === 'month') {
      const targetMonth = isIsoMonth(req.query?.month)
        ? req.query.month
        : (isIsoDate(req.query?.date) ? req.query.date.slice(0, 7) : todayIso.slice(0, 7));
      const [yStr, mStr] = targetMonth.split('-');
      const totalDays = daysInMonth(Number(yStr), Number(mStr));
      reportStartDate = `${targetMonth}-01`;
      reportEndDate = `${targetMonth}-${String(totalDays).padStart(2, '0')}`;

      const dayMap = new Map();
      const buckets = [];
      for (let d = 1; d <= totalDays; d++) {
        const iso = `${targetMonth}-${String(d).padStart(2, '0')}`;
        const item = { name: `${String(d).padStart(2, '0')}/${mStr}`, date: iso, revenue: 0 };
        dayMap.set(iso, item);
        buckets.push(item);
      }
      allTx.forEach((tx) => {
        const ts = tx.confirmed_at || tx.created_at;
        if (!ts) return;
        const iso = dateInTimeZone(ts, p_time_zone);
        const item = dayMap.get(iso);
        if (item) item.revenue += Number(tx.amount || 0);
      });
      reportData = buckets;
    } else {
      // Custom 7-day week ending on chosen date
      const endIso = isIsoDate(req.query?.date) ? req.query.date : todayIso;
      reportEndDate = endIso;
      reportStartDate = addCalendarDays(endIso, -6);
      const dayMap = new Map();
      const buckets = [];
      for (let offset = -6; offset <= 0; offset++) {
        const iso = addCalendarDays(endIso, offset);
        const item = { name: formatDayShort(iso), date: iso, revenue: 0 };
        dayMap.set(iso, item);
        buckets.push(item);
      }
      allTx.forEach((tx) => {
        const ts = tx.confirmed_at || tx.created_at;
        if (!ts) return;
        const iso = dateInTimeZone(ts, p_time_zone);
        const item = dayMap.get(iso);
        if (item) item.revenue += Number(tx.amount || 0);
      });
      reportData = buckets;
    }
  }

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

  const now = new Date();
  const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 3600 * 1000);

  const carDailyRevenue = Number(baseReport.todayRevenue || 0);
  const periodRevenue = reportData.reduce((total, item) => total + Number(item.revenue || 0), 0);
  const carWeeklyRevenue = Array.isArray(baseReport.reportData)
    ? baseReport.reportData.reduce((total, day) => total + Number(day.revenue || 0), 0)
    : periodRevenue;

  let carMonthlyRevenue = 0;
  const revenueByPlan = {};

  allTx.forEach(tx => {
    const amt = Number(tx.amount || 0);
    const txDate = new Date(tx.confirmed_at || tx.created_at);
    if (txDate >= oneMonthAgo) {
      carMonthlyRevenue += amt;
    }
    const activityDate = tx.confirmed_at || tx.created_at;
    const txIso = activityDate ? dateInTimeZone(activityDate, p_time_zone) : '';
    if (!hasCustomFilter || (txIso >= reportStartDate && txIso <= reportEndDate)) {
      const pName = tx.plan_name || 'Gói tiêu chuẩn';
      revenueByPlan[pName] = (revenueByPlan[pName] || 0) + amt;
    }
  });

  res.json({
    ...baseReport,
    periodMode,
    reportStartDate,
    reportEndDate,
    periodRevenue,
    reportData,
    paymentReport: paymentReportItems,
    carMetrics: {
      carCapacity,
      carActiveInLot,
      carAvailable,
      carOccupancyRate: carCapacity > 0 ? Math.round((carOccupancy / carCapacity) * 100) : 0,
      carDailyRevenue,
      carWeeklyRevenue,
      carMonthlyRevenue,
      periodRevenue,
      revenueByPlan,
      activeCarSubscriptions: allTx.length,
      infrastructureZones: carZoneData,
    }
  });
});

export default router;
