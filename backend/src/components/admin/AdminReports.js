import express from 'express';
import { runSql, sqlVal } from '../../nativeSql.js';
const router = express.Router();

const MIN_REPORT_DATE = '2026-11-01';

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

function formatMonthLabel(ym) {
  const [y, m] = ym.split('-');
  return `Tháng ${m}/${y}`;
}

function classifyVehicleCategory(planName = '') {
  const normalized = String(planName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (normalized.includes('o to') || normalized.includes('oto') || normalized.includes('car')) {
    return 'car';
  }
  if (normalized.includes('xe may') || normalized.includes('xemay') || normalized.includes('moto')) {
    return 'motorbike';
  }
  return 'other';
}

function clampFromMinDate(isoDate) {
  return isoDate < MIN_REPORT_DATE ? MIN_REPORT_DATE : isoDate;
}

// Copy-pasteable Supabase SQL Editor queries:
// 1) SELECT public.parking_report('Asia/Ho_Chi_Minh');
// 2) SELECT id, zone_name, vehicle_type, total_capacity, current_occupancy, drainage_status, sensor_status, cctv_coverage, lighting_status FROM public.parking_zones;
// 3) SELECT id, status, zone_id FROM public.parking_slots WHERE status IN ('empty', 'rented', 'occupied');
// 4) SELECT ps.id, ps.vehicle_id, ps.status, v.type FROM public.parking_sessions ps INNER JOIN public.vehicles v ON v.id = ps.vehicle_id WHERE ps.status = 'active';
// 5) SELECT t.id, p.name AS customer_name, p.email AS customer_email, t.plan_name, t.amount, t.status, t.created_at, t.confirmed_at FROM public.transactions t LEFT JOIN public.profiles p ON p.id = t.user_id ORDER BY t.created_at DESC LIMIT 500;
router.get(['/', '/car-metrics'], async (req, res) => {
  const p_time_zone = process.env.REPORT_TIME_ZONE || 'Asia/Ho_Chi_Minh';
  const rawMode = String(req.query?.mode || '').toLowerCase();
  const validModes = ['day', 'week', 'month', 'since_nov'];
  const hasCustomFilter = validModes.includes(rawMode) || isIsoDate(req.query?.date) || isIsoMonth(req.query?.month);
  const periodMode = validModes.includes(rawMode) ? rawMode : 'week';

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

  const [allZonesRes, allSlotsRes, activeSessionsRes, completedTxRes, paymentReportRes] = await Promise.all([
    runSql(
      req.db,
      `SELECT id, zone_name, vehicle_type, total_capacity, current_occupancy, drainage_status, sensor_status, cctv_coverage, lighting_status
       FROM public.parking_zones;`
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
       WHERE ps.status = 'active';`
    ),
    runSql(
      req.db,
      `SELECT id, amount, plan_name, status, confirmed_at, created_at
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
       LIMIT 500;`
    )
  ]);
  if (paymentReportRes.error) throw paymentReportRes.error;

  const todayIso = baseReport.reportEndDate || dateInTimeZone(new Date(), p_time_zone);

  // Filter all transactions strictly from November 1, 2026 onwards
  const rawCompletedTx = Array.isArray(completedTxRes.data) ? completedTxRes.data : [];
  const rawAllPayments = Array.isArray(paymentReportRes.data) ? paymentReportRes.data : [];

  const completedTxSinceNov = rawCompletedTx
    .map((tx) => {
      const ts = tx.confirmed_at || tx.created_at;
      const iso = ts ? dateInTimeZone(ts, p_time_zone) : '';
      return {
        ...tx,
        amount: Number(tx.amount || 0),
        activityTs: ts,
        activityDate: iso,
        vehicle_category: classifyVehicleCategory(tx.plan_name)
      };
    })
    .filter((tx) => (!tx.status || tx.status === 'completed') && tx.activityDate && tx.activityDate >= MIN_REPORT_DATE);

  const allPaymentsSinceNov = rawAllPayments
    .map((tx) => {
      const ts = tx.confirmed_at || tx.created_at;
      const iso = ts ? dateInTimeZone(ts, p_time_zone) : '';
      const prof = Array.isArray(tx.profiles) ? tx.profiles[0] : tx.profiles;
      return {
        ...tx,
        customer_name: tx.customer_name || prof?.name || '',
        customer_email: tx.customer_email || prof?.email || '',
        amount: Number(tx.amount || 0),
        activityDate: iso,
        vehicle_category: classifyVehicleCategory(tx.plan_name)
      };
    })
    .filter((tx) => tx.activityDate && tx.activityDate >= MIN_REPORT_DATE);

  // Determine reporting period & build detailed buckets (with revenue, carRevenue, motorbikeRevenue, counts)
  let reportStartDate = clampFromMinDate(baseReport.reportStartDate || addCalendarDays(todayIso, -6));
  let reportEndDate = todayIso < MIN_REPORT_DATE ? MIN_REPORT_DATE : todayIso;
  let reportData = [];

  const buildDailyBuckets = (startIso, endIso) => {
    const dayMap = new Map();
    const buckets = [];
    let cur = startIso;
    let guard = 0;
    while (cur <= endIso && guard < 400) {
      const item = {
        name: formatDayShort(cur),
        date: cur,
        revenue: 0,
        carRevenue: 0,
        motorbikeRevenue: 0,
        txCount: 0,
        carTxCount: 0,
        motorbikeTxCount: 0
      };
      dayMap.set(cur, item);
      buckets.push(item);
      cur = addCalendarDays(cur, 1);
      guard += 1;
    }
    completedTxSinceNov.forEach((tx) => {
      const item = dayMap.get(tx.activityDate);
      if (!item) return;
      item.revenue += tx.amount;
      item.txCount += 1;
      if (tx.vehicle_category === 'car') {
        item.carRevenue += tx.amount;
        item.carTxCount += 1;
      } else if (tx.vehicle_category === 'motorbike') {
        item.motorbikeRevenue += tx.amount;
        item.motorbikeTxCount += 1;
      }
    });
    return buckets;
  };

  if (periodMode === 'day' && hasCustomFilter) {
    const targetDate = clampFromMinDate(isIsoDate(req.query?.date) ? req.query.date : todayIso);
    reportStartDate = targetDate;
    reportEndDate = targetDate;
    const buckets = Array.from({ length: 8 }, (_, idx) => {
      const startH = String(idx * 3).padStart(2, '0');
      const endH = String((idx + 1) * 3).padStart(2, '0');
      return {
        name: `${startH}h–${endH}h`,
        date: targetDate,
        revenue: 0,
        carRevenue: 0,
        motorbikeRevenue: 0,
        txCount: 0,
        carTxCount: 0,
        motorbikeTxCount: 0
      };
    });
    completedTxSinceNov.forEach((tx) => {
      if (tx.activityDate !== targetDate || !tx.activityTs) return;
      const h = hourInTimeZone(tx.activityTs, p_time_zone);
      const bucket = buckets[Math.min(7, Math.floor(h / 3))];
      bucket.revenue += tx.amount;
      bucket.txCount += 1;
      if (tx.vehicle_category === 'car') {
        bucket.carRevenue += tx.amount;
        bucket.carTxCount += 1;
      } else if (tx.vehicle_category === 'motorbike') {
        bucket.motorbikeRevenue += tx.amount;
        bucket.motorbikeTxCount += 1;
      }
    });
    reportData = buckets;
  } else if (periodMode === 'month' && hasCustomFilter) {
    const rawMonth = isIsoMonth(req.query?.month)
      ? req.query.month
      : (isIsoDate(req.query?.date) ? req.query.date.slice(0, 7) : todayIso.slice(0, 7));
    const targetMonth = rawMonth < MIN_REPORT_DATE.slice(0, 7) ? MIN_REPORT_DATE.slice(0, 7) : rawMonth;
    const [yStr, mStr] = targetMonth.split('-');
    const totalDays = daysInMonth(Number(yStr), Number(mStr));
    reportStartDate = `${targetMonth}-01`;
    reportEndDate = `${targetMonth}-${String(totalDays).padStart(2, '0')}`;
    reportData = buildDailyBuckets(reportStartDate, reportEndDate);
  } else if (periodMode === 'since_nov') {
    const realTodayIso = dateInTimeZone(new Date(), p_time_zone);
    const maxEnd = realTodayIso > todayIso ? realTodayIso : todayIso;
    reportStartDate = MIN_REPORT_DATE;
    reportEndDate = maxEnd < MIN_REPORT_DATE ? MIN_REPORT_DATE : maxEnd;
    reportData = buildDailyBuckets(reportStartDate, reportEndDate);
  } else if (hasCustomFilter) {
    // Custom 7-day week ending on chosen date (clamped >= MIN_REPORT_DATE)
    const endIso = clampFromMinDate(isIsoDate(req.query?.date) ? req.query.date : todayIso);
    reportEndDate = endIso;
    reportStartDate = addCalendarDays(endIso, -6);
    reportData = buildDailyBuckets(reportStartDate, reportEndDate);
  } else {
    // Default (no custom query params): keep 7-day rolling window, enriched with carRevenue & motorbikeRevenue
    const defaultStart = clampFromMinDate(baseReport.reportStartDate || addCalendarDays(todayIso, -6));
    const defaultEnd = todayIso < MIN_REPORT_DATE ? MIN_REPORT_DATE : todayIso;
    reportStartDate = defaultStart;
    reportEndDate = defaultEnd;
    if (Array.isArray(baseReport.reportData) && baseReport.reportData.length > 0 && completedTxSinceNov.length === 0) {
      reportData = baseReport.reportData.map((d) => ({
        ...d,
        carRevenue: Number(d.carRevenue || 0),
        motorbikeRevenue: Number(d.motorbikeRevenue || 0),
        txCount: Number(d.txCount || 0),
        carTxCount: Number(d.carTxCount || 0),
        motorbikeTxCount: Number(d.motorbikeTxCount || 0)
      }));
    } else {
      reportData = buildDailyBuckets(reportStartDate, reportEndDate);
    }
  }

  // Payments inside selected period (already >= MIN_REPORT_DATE)
  const paymentReportItems = allPaymentsSinceNov.filter(
    (payment) => payment.activityDate >= reportStartDate && payment.activityDate <= reportEndDate
  );

  // Zones & slots breakdown (Car vs Motorbike vs Overall)
  const allZones = Array.isArray(allZonesRes.data) ? allZonesRes.data : [];
  const carZoneData = allZones.filter((z) => classifyVehicleCategory(z.vehicle_type) === 'car');
  const motorbikeZoneData = allZones.filter((z) => classifyVehicleCategory(z.vehicle_type) === 'motorbike');

  const allSlots = Array.isArray(allSlotsRes.data) ? allSlotsRes.data : [];
  const slotCountByZone = new Map();
  allSlots.forEach((s) => {
    const rec = slotCountByZone.get(s.zone_id) || { total: 0, empty: 0, rented: 0, occupied: 0 };
    rec.total += 1;
    if (s.status === 'empty') rec.empty += 1;
    else if (s.status === 'rented') rec.rented += 1;
    else if (s.status === 'occupied') rec.occupied += 1;
    slotCountByZone.set(s.zone_id, rec);
  });

  const enrichedZones = allZones.map((z) => {
    const sc = slotCountByZone.get(z.id);
    const capacity = Number(z.total_capacity || sc?.total || 0);
    const occupiedOrRented = sc ? (sc.rented + sc.occupied) : Number(z.current_occupancy || 0);
    const empty = sc ? sc.empty : Math.max(0, capacity - occupiedOrRented);
    return {
      ...z,
      vehicle_category: classifyVehicleCategory(z.vehicle_type),
      slot_total: capacity,
      slot_empty: empty,
      slot_rented: sc?.rented || 0,
      slot_occupied: sc?.occupied || Number(z.current_occupancy || 0),
      occupancy_rate: capacity > 0 ? Math.round((occupiedOrRented / capacity) * 100) : 0
    };
  });

  const carCapacity = carZoneData.reduce((acc, z) => acc + Number(z.total_capacity || 0), 0);
  const carOccupancy = carZoneData.reduce((acc, z) => acc + Number(z.current_occupancy || 0), 0);
  const carAvailable = Math.max(0, carCapacity - carOccupancy);

  const motorbikeCapacity = motorbikeZoneData.reduce((acc, z) => acc + Number(z.total_capacity || 0), 0);
  const motorbikeOccupancy = motorbikeZoneData.reduce((acc, z) => acc + Number(z.current_occupancy || 0), 0);
  const motorbikeAvailable = Math.max(0, motorbikeCapacity - motorbikeOccupancy);

  const totalCapacity = carCapacity + motorbikeCapacity;
  const totalOccupancy = carOccupancy + motorbikeOccupancy;
  const totalAvailable = Math.max(0, totalCapacity - totalOccupancy);

  const activeSessionsList = Array.isArray(activeSessionsRes.data) ? activeSessionsRes.data : [];
  const carActiveInLot = activeSessionsList.filter((s) => classifyVehicleCategory(s.type) === 'car').length;
  const motorbikeActiveInLot = activeSessionsList.filter((s) => classifyVehicleCategory(s.type) === 'motorbike').length;

  // Revenue aggregations (STRICTLY from MIN_REPORT_DATE = 2026-11-01 onwards)
  const weekStartIso = clampFromMinDate(addCalendarDays(todayIso, -6));
  const currentMonthPrefix = todayIso.slice(0, 7);

  let todayRevenueTotal = 0;
  let todayCarRevenue = 0;
  let todayMotorbikeRevenue = 0;

  let weekRevenueTotal = 0;
  let weekCarRevenue = 0;
  let weekMotorbikeRevenue = 0;

  let monthRevenueTotal = 0;
  let monthCarRevenue = 0;
  let monthMotorbikeRevenue = 0;

  let totalRevenueSinceNov = 0;
  let carRevenueSinceNov = 0;
  let motorbikeRevenueSinceNov = 0;

  let carTxCountSinceNov = 0;
  let motorbikeTxCountSinceNov = 0;

  const revenueByPlanAll = {};
  const revenueByPlanCar = {};
  const revenueByPlanMotorbike = {};
  const planCountsAll = {};
  const planCountsCar = {};
  const planCountsMotorbike = {};

  const monthlyMap = new Map();

  completedTxSinceNov.forEach((tx) => {
    const amt = tx.amount;
    const cat = tx.vehicle_category;
    const iso = tx.activityDate;
    const ym = iso.slice(0, 7);

    // Since-Nov cumulative
    totalRevenueSinceNov += amt;
    if (cat === 'car') {
      carRevenueSinceNov += amt;
      carTxCountSinceNov += 1;
    } else if (cat === 'motorbike') {
      motorbikeRevenueSinceNov += amt;
      motorbikeTxCountSinceNov += 1;
    }

    // Today
    if (iso === todayIso) {
      todayRevenueTotal += amt;
      if (cat === 'car') todayCarRevenue += amt;
      else if (cat === 'motorbike') todayMotorbikeRevenue += amt;
    }

    // Rolling 7 days
    if (iso >= weekStartIso && iso <= todayIso) {
      weekRevenueTotal += amt;
      if (cat === 'car') weekCarRevenue += amt;
      else if (cat === 'motorbike') weekMotorbikeRevenue += amt;
    }

    // Current calendar month
    if (ym === currentMonthPrefix) {
      monthRevenueTotal += amt;
      if (cat === 'car') monthCarRevenue += amt;
      else if (cat === 'motorbike') monthMotorbikeRevenue += amt;
    }

    // Monthly breakdown (Nov 2026, Dec 2026, ...)
    if (!monthlyMap.has(ym)) {
      monthlyMap.set(ym, {
        month: ym,
        label: formatMonthLabel(ym),
        totalRevenue: 0,
        carRevenue: 0,
        motorbikeRevenue: 0,
        totalCount: 0,
        carCount: 0,
        motorbikeCount: 0
      });
    }
    const mRec = monthlyMap.get(ym);
    mRec.totalRevenue += amt;
    mRec.totalCount += 1;
    if (cat === 'car') {
      mRec.carRevenue += amt;
      mRec.carCount += 1;
    } else if (cat === 'motorbike') {
      mRec.motorbikeRevenue += amt;
      mRec.motorbikeCount += 1;
    }

    // Plan breakdown inside selected period
    if (iso >= reportStartDate && iso <= reportEndDate) {
      const pName = tx.plan_name || 'Gói tiêu chuẩn';
      revenueByPlanAll[pName] = (revenueByPlanAll[pName] || 0) + amt;
      planCountsAll[pName] = (planCountsAll[pName] || 0) + 1;
      if (cat === 'car') {
        revenueByPlanCar[pName] = (revenueByPlanCar[pName] || 0) + amt;
        planCountsCar[pName] = (planCountsCar[pName] || 0) + 1;
      } else if (cat === 'motorbike') {
        revenueByPlanMotorbike[pName] = (revenueByPlanMotorbike[pName] || 0) + amt;
        planCountsMotorbike[pName] = (planCountsMotorbike[pName] || 0) + 1;
      }
    }
  });

  const monthlyBreakdown = Array.from(monthlyMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({
      ...m,
      carSharePercent: m.totalRevenue > 0 ? Math.round((m.carRevenue / m.totalRevenue) * 100) : 0,
      avgTransactionValue: m.totalCount > 0 ? Math.round(m.totalRevenue / m.totalCount) : 0
    }));

  // Period totals from reportData
  const periodRevenue = reportData.reduce((total, item) => total + Number(item.revenue || 0), 0);
  const periodCarRevenue = reportData.reduce((total, item) => total + Number(item.carRevenue || 0), 0);
  const periodMotorbikeRevenue = reportData.reduce((total, item) => total + Number(item.motorbikeRevenue || 0), 0);
  const periodTxCount = reportData.reduce((total, item) => total + Number(item.txCount || 0), 0);
  const periodCarTxCount = reportData.reduce((total, item) => total + Number(item.carTxCount || 0), 0);
  const periodMotorbikeTxCount = reportData.reduce((total, item) => total + Number(item.motorbikeTxCount || 0), 0);

  // Payment status reconciliation inside selected period (all vs car)
  const summarizeStatuses = (items) => {
    const out = { completed: 0, pending: 0, rejected: 0, refunded: 0, pendingAmount: 0, completedAmount: 0 };
    items.forEach((p) => {
      if (p.status === 'completed') {
        out.completed += 1;
        out.completedAmount += p.amount;
      } else if (p.status === 'pending') {
        out.pending += 1;
        out.pendingAmount += p.amount;
      } else if (p.status === 'rejected') {
        out.rejected += 1;
      } else if (p.status === 'refunded') {
        out.refunded += 1;
      }
    });
    return out;
  };

  const statusSummaryAll = summarizeStatuses(paymentReportItems);
  const statusSummaryCar = summarizeStatuses(paymentReportItems.filter((p) => p.vehicle_category === 'car'));

  const carRevenueSharePercent = totalRevenueSinceNov > 0
    ? Math.round((carRevenueSinceNov / totalRevenueSinceNov) * 100)
    : 0;
  const motorbikeRevenueSharePercent = totalRevenueSinceNov > 0
    ? Math.max(0, 100 - carRevenueSharePercent)
    : 0;

  res.json({
    ...baseReport,
    minReportDate: MIN_REPORT_DATE,
    periodMode,
    reportStartDate,
    reportEndDate,
    todayRevenue: todayRevenueTotal || Number(baseReport.todayRevenue || 0),
    periodRevenue,
    periodCarRevenue,
    periodMotorbikeRevenue,
    reportData,
    paymentReport: paymentReportItems,
    monthlyBreakdown,
    overallMetrics: {
      totalCapacity,
      totalOccupancy,
      totalAvailable,
      totalOccupancyRate: totalCapacity > 0 ? Math.round((totalOccupancy / totalCapacity) * 100) : Number(baseReport.occupancyRate || 0),
      activeSessionsTotal: activeSessionsList.length,
      motorbikeCapacity,
      motorbikeOccupancy,
      motorbikeAvailable,
      motorbikeActiveInLot,
      motorbikeOccupancyRate: motorbikeCapacity > 0 ? Math.round((motorbikeOccupancy / motorbikeCapacity) * 100) : 0,
      todayRevenue: todayRevenueTotal,
      todayCarRevenue,
      todayMotorbikeRevenue,
      weekRevenue: weekRevenueTotal,
      weekCarRevenue,
      weekMotorbikeRevenue,
      monthRevenue: monthRevenueTotal,
      monthCarRevenue,
      monthMotorbikeRevenue,
      periodRevenue,
      periodCarRevenue,
      periodMotorbikeRevenue,
      periodTxCount,
      periodCarTxCount,
      periodMotorbikeTxCount,
      totalRevenueSinceNov,
      carRevenueSinceNov,
      motorbikeRevenueSinceNov,
      totalTxCountSinceNov: completedTxSinceNov.length,
      carTxCountSinceNov,
      motorbikeTxCountSinceNov,
      carRevenueSharePercent,
      motorbikeRevenueSharePercent,
      avgTransactionValue: completedTxSinceNov.length > 0 ? Math.round(totalRevenueSinceNov / completedTxSinceNov.length) : 0,
      avgCarTransactionValue: carTxCountSinceNov > 0 ? Math.round(carRevenueSinceNov / carTxCountSinceNov) : 0,
      avgMotorbikeTransactionValue: motorbikeTxCountSinceNov > 0 ? Math.round(motorbikeRevenueSinceNov / motorbikeTxCountSinceNov) : 0,
      revenueByPlan: revenueByPlanAll,
      planCounts: planCountsAll,
      revenueByPlanMotorbike,
      planCountsMotorbike,
      statusSummary: statusSummaryAll,
      allZones: enrichedZones
    },
    carMetrics: {
      carCapacity,
      carActiveInLot,
      carAvailable,
      carOccupancyRate: carCapacity > 0 ? Math.round((carOccupancy / carCapacity) * 100) : 0,
      carDailyRevenue: todayCarRevenue,
      carWeeklyRevenue: weekCarRevenue,
      carMonthlyRevenue: monthCarRevenue,
      carTotalSinceNov: carRevenueSinceNov,
      periodRevenue: periodCarRevenue,
      periodTxCount: periodCarTxCount,
      avgCarTransactionValue: carTxCountSinceNov > 0 ? Math.round(carRevenueSinceNov / carTxCountSinceNov) : 0,
      carRevenueSharePercent,
      revenueByPlan: revenueByPlanCar,
      planCounts: planCountsCar,
      statusSummary: statusSummaryCar,
      activeCarSubscriptions: carTxCountSinceNov,
      infrastructureZones: enrichedZones.filter((z) => z.vehicle_category === 'car')
    }
  });
});

export default router;
