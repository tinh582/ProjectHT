import { apiFetch } from '../../lib/api';
import React, { useState, useEffect, useCallback } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';

const MIN_REPORT_DATE = '2026-11-01';
const MIN_REPORT_MONTH = '2026-11';

function todayLocalIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const iso = `${y}-${m}-${d}`;
  return iso < MIN_REPORT_DATE ? MIN_REPORT_DATE : iso;
}

export default function AdminReports() {
  const [reportData, setReportData] = useState([]);
  const [paymentReport, setPaymentReport] = useState([]);
  const [monthlyBreakdown, setMonthlyBreakdown] = useState([]);
  const [reportStartDate, setReportStartDate] = useState(MIN_REPORT_DATE);
  const [reportEndDate, setReportEndDate] = useState(() => todayLocalIso());
  const [todayRevenue, setTodayRevenue] = useState(0);
  const [periodRevenue, setPeriodRevenue] = useState(0);

  const [activeSessions, setActiveSessions] = useState(0);
  const [availableSpots, setAvailableSpots] = useState(0);
  const [occupancyRate, setOccupancyRate] = useState(0);

  const [carMetrics, setCarMetrics] = useState(null);
  const [overallMetrics, setOverallMetrics] = useState(null);
  const [filterType, setFilterType] = useState('all'); // 'all' | 'car'

  // Default to "since_nov" so both car & overall analytics from Nov 2026 onwards show rich data immediately!
  const [periodMode, setPeriodMode] = useState('since_nov'); // 'since_nov' | 'day' | 'week' | 'month'
  const [selectedDate, setSelectedDate] = useState(() => todayLocalIso());
  const [selectedMonth, setSelectedMonth] = useState(() => todayLocalIso().slice(0, 7));
  const [loading, setLoading] = useState(false);

  const fetchReport = useCallback(async (mode, dateVal, monthVal) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('mode', mode);
      if (mode === 'month') {
        params.set('month', monthVal < MIN_REPORT_MONTH ? MIN_REPORT_MONTH : monthVal);
      } else if (mode === 'day' || mode === 'week') {
        params.set('date', dateVal < MIN_REPORT_DATE ? MIN_REPORT_DATE : dateVal);
      }
      const response = await apiFetch(`/api/components/admin/AdminReports?${params.toString()}`);
      if (response.ok) {
        const data = await response.json();
        setActiveSessions(data.activeSessions || 0);
        setAvailableSpots(data.availableSpots || 0);
        setOccupancyRate(data.occupancyRate || 0);
        setTodayRevenue(data.todayRevenue || 0);
        setPeriodRevenue(
          data.periodRevenue !== undefined
            ? Number(data.periodRevenue)
            : (data.reportData || []).reduce((acc, item) => acc + Number(item.revenue || 0), 0)
        );
        setReportData(data.reportData || []);
        setPaymentReport(data.paymentReport || []);
        setMonthlyBreakdown(data.monthlyBreakdown || []);
        setReportStartDate(data.reportStartDate || MIN_REPORT_DATE);
        setReportEndDate(data.reportEndDate || '');
        if (data.carMetrics) setCarMetrics(data.carMetrics);
        if (data.overallMetrics) setOverallMetrics(data.overallMetrics);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport(periodMode, selectedDate, selectedMonth);
  }, [fetchReport, periodMode, selectedDate, selectedMonth]);

  const isCarOnly = filterType === 'car';

  const activePeriodRevenue = isCarOnly
    ? Number(carMetrics?.periodRevenue || 0)
    : Number(overallMetrics?.periodRevenue ?? periodRevenue);
  const activeTodayRevenue = isCarOnly
    ? Number(carMetrics?.carDailyRevenue || 0)
    : Number(overallMetrics?.todayRevenue ?? todayRevenue);
  const activeWeekRevenue = isCarOnly
    ? Number(carMetrics?.carWeeklyRevenue || 0)
    : Number(overallMetrics?.weekRevenue || 0);
  const activeMonthRevenue = isCarOnly
    ? Number(carMetrics?.carMonthlyRevenue || 0)
    : Number(overallMetrics?.monthRevenue || 0);
  const activeSinceNovRevenue = isCarOnly
    ? Number(carMetrics?.carTotalSinceNov || 0)
    : Number(overallMetrics?.totalRevenueSinceNov || 0);
  const activeSinceNovCount = isCarOnly
    ? Number(carMetrics?.activeCarSubscriptions || 0)
    : Number(overallMetrics?.totalTxCountSinceNov || 0);
  const activeAvgTx = isCarOnly
    ? Number(carMetrics?.avgCarTransactionValue || 0)
    : Number(overallMetrics?.avgTransactionValue || 0);

  const activePlanMap = isCarOnly
    ? (carMetrics?.revenueByPlan || {})
    : (overallMetrics?.revenueByPlan || {});
  const activePlanCounts = isCarOnly
    ? (carMetrics?.planCounts || {})
    : (overallMetrics?.planCounts || {});
  const activeStatusSummary = isCarOnly
    ? (carMetrics?.statusSummary || { completed: 0, pending: 0, rejected: 0, refunded: 0, pendingAmount: 0 })
    : (overallMetrics?.statusSummary || { completed: 0, pending: 0, rejected: 0, refunded: 0, pendingAmount: 0 });
  const visibleZones = isCarOnly
    ? (carMetrics?.infrastructureZones || [])
    : (overallMetrics?.allZones || carMetrics?.infrastructureZones || []);
  const visiblePayments = isCarOnly
    ? paymentReport.filter((p) => p.vehicle_category === 'car')
    : paymentReport;

  const maxRevenue = Math.max(
    0,
    ...(reportData || []).map((d) => (isCarOnly ? Number(d.carRevenue || 0) : Number(d.revenue || 0)))
  );
  const yAxisDomain = [0, maxRevenue > 0 ? 'auto' : 1000000];

  const formatDate = (value) => {
    const [year, month, day] = String(value || '').split('-');
    return year && month && day ? `${day}/${month}/${year}` : '';
  };
  const formatMonth = (value) => {
    const [year, month] = String(value || '').split('-');
    return year && month ? `Tháng ${month}/${year}` : '';
  };

  const reportPeriod =
    periodMode === 'since_nov'
      ? `Từ 01/11/2026 đến ${formatDate(reportEndDate || todayLocalIso())}`
      : periodMode === 'day'
      ? `Ngày ${formatDate(reportStartDate || selectedDate)}`
      : periodMode === 'month'
      ? `${formatMonth(selectedMonth)} (${formatDate(reportStartDate)}–${formatDate(reportEndDate)})`
      : (reportStartDate && reportEndDate
          ? `${formatDate(reportStartDate)}–${formatDate(reportEndDate)}`
          : '7 ngày gần nhất');

  const chartHeading = isCarOnly
    ? `Biểu đồ doanh thu Ô tô — ${reportPeriod}`
    : `Biểu đồ doanh thu Tổng thể (Ô tô & Xe máy) — ${reportPeriod}`;

  const formatDateTime = (value) => (value ? new Date(value).toLocaleString('vi-VN') : '—');
  const formatVnd = (val) => `${Number(val || 0).toLocaleString('vi-VN')} đ`;

  const formatYAxis = (val) => {
    if (val === 0) return '0 đ';
    if (val >= 1000000) return `${(val / 1000000).toLocaleString('vi-VN')} tr`;
    if (val >= 1000) return `${(val / 1000).toLocaleString('vi-VN')} k`;
    return `${val.toLocaleString('vi-VN')} đ`;
  };

  const handleResetToday = () => {
    const today = todayLocalIso();
    setSelectedDate(today);
    setSelectedMonth(today.slice(0, 7));
  };

  const carSharePct = Number(overallMetrics?.carRevenueSharePercent || 0);
  const motoSharePct = Number(overallMetrics?.motorbikeRevenueSharePercent || 0);

  return (
    <div>
      <div className="page-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <p className="eyebrow">ANALYTICS • DỮ LIỆU TỪ THÁNG 11/2026 TRỞ ĐI</p>
          <h1>Báo cáo & Thống kê Chuyên sâu<span>.</span></h1>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={filterType === 'all' ? 'primary' : 'secondary'}
            onClick={() => setFilterType('all')}
            style={{ padding: '8px 16px', fontSize: '13px' }}
          >
            📊 Tổng thể toàn bãi (Ô tô + Xe máy)
          </button>
          <button
            type="button"
            className={filterType === 'car' ? 'primary' : 'secondary'}
            onClick={() => setFilterType('car')}
            style={{ padding: '8px 16px', fontSize: '13px' }}
          >
            🚗 Trọng tâm: Doanh thu Ô tô
          </button>
        </div>
      </div>

      {/* Period Selector Bar (Strictly from Nov 2026 onwards) */}
      <div
        className="panel"
        style={{
          marginTop: '16px',
          marginBottom: '18px',
          padding: '14px 16px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px'
        }}
      >
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#475569' }}>📅 Kỳ thống kê (từ 11/2026):</span>
          <button
            type="button"
            className={periodMode === 'since_nov' ? 'primary' : 'secondary'}
            onClick={() => setPeriodMode('since_nov')}
            style={{ padding: '7px 14px', fontSize: '12.5px' }}
          >
            Từ Tháng 11 đến nay
          </button>
          <button
            type="button"
            className={periodMode === 'month' ? 'primary' : 'secondary'}
            onClick={() => setPeriodMode('month')}
            style={{ padding: '7px 14px', fontSize: '12.5px' }}
          >
            Theo tháng
          </button>
          <button
            type="button"
            className={periodMode === 'week' ? 'primary' : 'secondary'}
            onClick={() => setPeriodMode('week')}
            style={{ padding: '7px 14px', fontSize: '12.5px' }}
          >
            Theo tuần (7 ngày)
          </button>
          <button
            type="button"
            className={periodMode === 'day' ? 'primary' : 'secondary'}
            onClick={() => setPeriodMode('day')}
            style={{ padding: '7px 14px', fontSize: '12.5px' }}
          >
            Theo ngày
          </button>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          {periodMode === 'month' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0, fontSize: '12.5px', fontWeight: 600 }}>
              <span>Chọn tháng:</span>
              <input
                type="month"
                min={MIN_REPORT_MONTH}
                value={selectedMonth}
                onChange={(e) => e.target.value && setSelectedMonth(e.target.value < MIN_REPORT_MONTH ? MIN_REPORT_MONTH : e.target.value)}
                style={{ width: 'auto', margin: 0, padding: '6px 10px', fontSize: '13px' }}
              />
            </label>
          )}
          {(periodMode === 'day' || periodMode === 'week') && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0, fontSize: '12.5px', fontWeight: 600 }}>
              <span>{periodMode === 'day' ? 'Chọn ngày:' : 'Ngày kết thúc tuần:'}</span>
              <input
                type="date"
                min={MIN_REPORT_DATE}
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value < MIN_REPORT_DATE ? MIN_REPORT_DATE : e.target.value)}
                style={{ width: 'auto', margin: 0, padding: '6px 10px', fontSize: '13px' }}
              />
            </label>
          )}
          {periodMode !== 'since_nov' && (
            <button
              type="button"
              className="secondary"
              onClick={handleResetToday}
              style={{ padding: '7px 12px', fontSize: '12.5px' }}
            >
              ↺ Hôm nay
            </button>
          )}
          {loading && <span style={{ fontSize: '12px', color: '#059669', fontWeight: 600 }}>Đang tải...</span>}
        </div>
      </div>

      {/* 6 Comprehensive KPI Cards */}
      <div className="stats" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
        <div>
          <span>{isCarOnly ? 'Doanh thu Ô tô (kỳ chọn)' : 'Tổng doanh thu (kỳ chọn)'}</span>
          <strong style={{ color: '#047857' }}>{formatVnd(activePeriodRevenue)}</strong>
          <small>
            {isCarOnly
              ? `${carMetrics?.periodTxCount || 0} giao dịch Ô tô đã duyệt`
              : `Ô tô: ${formatVnd(overallMetrics?.periodCarRevenue)} • Xe máy: ${formatVnd(overallMetrics?.periodMotorbikeRevenue)}`}
          </small>
        </div>

        <div>
          <span>{isCarOnly ? 'Lũy kế Ô tô (từ 11/2026)' : 'Lũy kế Tổng thể (từ 11/2026)'}</span>
          <strong>{formatVnd(activeSinceNovRevenue)}</strong>
          <small>
            {activeSinceNovCount} giao dịch hoàn tất • TB: {formatVnd(activeAvgTx)}/đơn
          </small>
        </div>

        <div>
          <span>Tỷ trọng doanh thu Ô tô / Xe máy</span>
          <strong>{carSharePct}% / {motoSharePct}%</strong>
          <small>
            Ô tô: {formatVnd(overallMetrics?.carRevenueSinceNov)} • Xe máy: {formatVnd(overallMetrics?.motorbikeRevenueSinceNov)}
          </small>
        </div>

        <div>
          <span>Doanh thu Hôm nay & 7 ngày</span>
          <strong>{formatVnd(activeTodayRevenue)}</strong>
          <small>7 ngày gần nhất: {formatVnd(activeWeekRevenue)} • Tháng này: {formatVnd(activeMonthRevenue)}</small>
        </div>

        <div>
          <span>{isCarOnly ? 'Chỗ trống Ô tô (Real-time)' : 'Chỗ trống toàn bãi (Real-time)'}</span>
          <strong>
            {isCarOnly
              ? `${carMetrics?.carAvailable ?? 0}/${carMetrics?.carCapacity ?? 0}`
              : `${overallMetrics?.totalAvailable ?? availableSpots}/${overallMetrics?.totalCapacity ?? 0}`}
          </strong>
          <small>
            Tỷ lệ lấp đầy: {isCarOnly ? (carMetrics?.carOccupancyRate ?? 0) : (overallMetrics?.totalOccupancyRate ?? occupancyRate)}% • Trong bãi: {isCarOnly ? (carMetrics?.carActiveInLot ?? 0) : (overallMetrics?.activeSessionsTotal ?? activeSessions)} xe
          </small>
        </div>

        <div>
          <span>Đối soát giao dịch trong kỳ</span>
          <strong>{activeStatusSummary.completed} duyệt / {activeStatusSummary.pending} chờ</strong>
          <small>
            Chờ duyệt: {formatVnd(activeStatusSummary.pendingAmount)} • Từ chối/Hoàn: {activeStatusSummary.rejected + activeStatusSummary.refunded}
          </small>
        </div>
      </div>

      {/* Main Revenue Chart: Stacked Car + Motorbike for Overall, Dedicated Car Bar for Car-Centric */}
      <div className="report-chart-panel" style={{ marginTop: '18px' }}>
        <h3 className="report-chart-title">{chartHeading}</h3>
        <div className="report-chart-container">
          <ResponsiveContainer width="100%" height={330}>
            <BarChart data={reportData} margin={{ top: 10, right: 20, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eaeaea" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#666', fontSize: 11 }} dy={8} />
              <YAxis
                axisLine={false}
                tickLine={false}
                domain={yAxisDomain}
                allowDecimals={false}
                width={74}
                tick={{ fill: '#666', fontSize: 12 }}
                tickFormatter={formatYAxis}
              />
              <Tooltip
                cursor={{ fill: 'rgba(53, 88, 62, 0.06)' }}
                formatter={(val, name) => [formatVnd(val), name]}
                labelFormatter={(label) => (periodMode === 'day' ? `Khung giờ ${label}` : `Ngày ${label}`)}
                contentStyle={{
                  backgroundColor: '#fff',
                  borderRadius: '8px',
                  border: '1px solid #e0e0e0',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                  fontSize: '13px'
                }}
              />
              <Legend wrapperStyle={{ fontSize: '13px', paddingTop: '8px' }} />
              {isCarOnly ? (
                <Bar dataKey="carRevenue" name="Doanh thu Ô tô" fill="#1e40af" radius={[4, 4, 0, 0]} maxBarSize={44} />
              ) : (
                <>
                  <Bar dataKey="carRevenue" name="Doanh thu Ô tô" stackId="rev" fill="#1e40af" radius={[0, 0, 0, 0]} maxBarSize={44} />
                  <Bar dataKey="motorbikeRevenue" name="Doanh thu Xe máy" stackId="rev" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={44} />
                </>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Monthly Comparison Table (Nov 2026 onwards) */}
      <div className="panel" style={{ marginTop: '20px' }}>
        <div style={{ marginBottom: '12px' }}>
          <h3 style={{ margin: 0 }}>📈 Tổng hợp doanh thu theo tháng (Từ Tháng 11/2026 trở đi)</h3>
          <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '13px' }}>
            So sánh trực tiếp đóng góp doanh thu giữa nhóm Ô tô, Xe máy và Tổng thể từng tháng.
          </p>
        </div>
        {monthlyBreakdown.length > 0 ? (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tháng</th>
                  <th>Số GD Ô tô</th>
                  <th>Doanh thu Ô tô</th>
                  <th>Số GD Xe máy</th>
                  <th>Doanh thu Xe máy</th>
                  <th>Tổng giao dịch</th>
                  <th>Tổng doanh thu</th>
                  <th>Tỷ trọng Ô tô</th>
                </tr>
              </thead>
              <tbody>
                {monthlyBreakdown.map((m) => (
                  <tr key={m.month}>
                    <td><strong>{m.label}</strong></td>
                    <td>{m.carCount}</td>
                    <td style={{ color: '#1e40af', fontWeight: 700 }}>{formatVnd(m.carRevenue)}</td>
                    <td>{m.motorbikeCount}</td>
                    <td style={{ color: '#047857', fontWeight: 700 }}>{formatVnd(m.motorbikeRevenue)}</td>
                    <td>{m.totalCount}</td>
                    <td><strong>{formatVnd(m.totalRevenue)}</strong></td>
                    <td><strong>{m.carSharePercent}%</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={{ color: '#64748b', margin: 0 }}>Chưa có dữ liệu doanh thu từ Tháng 11/2026 trở đi.</p>
        )}
      </div>

      {/* Revenue Breakdown by Cycle & by Plan */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px', marginTop: '20px', marginBottom: '20px' }}>
        <div style={{ background: '#fff', padding: '16px', borderRadius: '10px', border: '1px solid #e0e0e0' }}>
          <h4 style={{ margin: '0 0 10px 0' }}>
            📅 Cơ cấu doanh thu theo chu kỳ ({isCarOnly ? 'Ô tô' : 'Tổng thể'})
          </h4>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span>Kỳ đang chọn ({reportPeriod}):</span>
            <strong style={{ color: '#047857' }}>{formatVnd(activePeriodRevenue)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span>Hôm nay:</span>
            <strong>{formatVnd(activeTodayRevenue)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span>7 ngày gần nhất:</span>
            <strong>{formatVnd(activeWeekRevenue)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span>Tháng hiện tại:</span>
            <strong>{formatVnd(activeMonthRevenue)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0' }}>
            <span>Tích lũy từ 01/11/2026:</span>
            <strong style={{ color: '#1e40af' }}>{formatVnd(activeSinceNovRevenue)}</strong>
          </div>
          {/* Visual ratio bar */}
          <div style={{ marginTop: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#475569', marginBottom: '4px' }}>
              <span>🚗 Ô tô ({carSharePct}%)</span>
              <span>🛵 Xe máy ({motoSharePct}%)</span>
            </div>
            <div style={{ height: '10px', borderRadius: '999px', overflow: 'hidden', background: '#e2e8f0', display: 'flex' }}>
              <div style={{ width: `${carSharePct}%`, background: '#1e40af' }} />
              <div style={{ width: `${motoSharePct}%`, background: '#059669' }} />
            </div>
          </div>
        </div>

        <div style={{ background: '#fff', padding: '16px', borderRadius: '10px', border: '1px solid #e0e0e0' }}>
          <h4 style={{ margin: '0 0 10px 0' }}>
            📦 Doanh thu theo loại gói ({isCarOnly ? 'Gói Ô tô' : 'Tất cả gói'} • {reportPeriod})
          </h4>
          {Object.keys(activePlanMap).length > 0 ? (
            Object.entries(activePlanMap)
              .sort((a, b) => Number(b[1]) - Number(a[1]))
              .map(([name, val]) => (
                <div key={name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 0', borderBottom: '1px solid #f0f0f0', gap: '8px' }}>
                  <span>
                    {name} <small style={{ color: '#64748b' }}>({activePlanCounts[name] || 0} lượt)</small>
                  </span>
                  <strong>{formatVnd(val)}</strong>
                </div>
              ))
          ) : (
            <p style={{ margin: '8px 0 0', fontSize: '13px', color: '#64748b' }}>Chưa có doanh thu phát sinh trong kỳ này.</p>
          )}
        </div>
      </div>

      {/* Infrastructure & Zone Occupancy Overview */}
      {visibleZones.length > 0 && (
        <div
          style={{
            background: '#fff',
            padding: '16px',
            borderRadius: '10px',
            border: '1px solid #e0e0e0',
            marginBottom: '20px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
          }}
        >
          <h3 style={{ margin: '0 0 12px 0', fontSize: '16px' }}>
            🏢 Trạng thái Hạ tầng & Công suất Khu vực ({isCarOnly ? 'Khu vực Ô tô' : 'Toàn bộ Khu vực Ô tô & Xe máy'})
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
            {visibleZones.map((zone) => (
              <div key={zone.id} style={{ border: '1px solid #eee', padding: '12px', borderRadius: '8px', background: '#fafafa' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '15px' }}>Khu {zone.zone_name} ({zone.vehicle_type})</strong>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#1e40af' }}>{zone.occupancy_rate || 0}% đầy</span>
                </div>
                <div style={{ fontSize: '12.5px', color: '#475569', marginTop: '4px' }}>
                  Tổng {zone.slot_total ?? zone.total_capacity} ô • Trống: {zone.slot_empty ?? 0} • Đã thuê: {zone.slot_rented ?? 0} • Đang đỗ: {zone.slot_occupied ?? 0}
                </div>
                <div style={{ fontSize: '13px', marginTop: '6px' }}>💧 Thoát nước: <span style={{ color: '#2e7d32' }}>{zone.drainage_status || 'Tốt'}</span></div>
                <div style={{ fontSize: '13px' }}>📡 Cảm biến: <span style={{ color: '#2e7d32' }}>{zone.sensor_status || 'Hoạt động'}</span></div>
                <div style={{ fontSize: '13px' }}>📹 Camera: <span>{zone.cctv_coverage || 'Góc rộng 24/7'}</span></div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Detailed Customer Payment Report Table */}
      <div className="panel" style={{ marginTop: '20px' }}>
        <div style={{ marginBottom: '12px' }}>
          <h3 style={{ margin: 0 }}>
            Báo cáo thanh toán khách hàng ({isCarOnly ? 'Riêng nhóm Ô tô' : 'Tổng thể toàn bãi'})
          </h3>
          <p style={{ margin: '6px 0 0', color: '#64748b', fontSize: '13px' }}>
            Hiển thị {visiblePayments.length} giao dịch trong {reportPeriod} (dữ liệu từ 01/11/2026 trở đi), bao gồm cả các yêu cầu chờ xác nhận.
          </p>
        </div>
        {visiblePayments.length > 0 ? (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Mã giao dịch</th>
                  <th>Khách hàng</th>
                  <th>Loại xe</th>
                  <th>Gói cước</th>
                  <th>Số tiền</th>
                  <th>Ngày tạo</th>
                  <th>Ngày xác nhận</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {visiblePayments.map((payment) => (
                  <tr key={payment.id}>
                    <td>#{String(payment.id).length > 10 ? `${String(payment.id).slice(0, 4)}…${String(payment.id).slice(-4)}` : String(payment.id)}</td>
                    <td>
                      <strong>{payment.customer_name || payment.profiles?.name || 'Chưa cập nhật tên'}</strong>
                      <small style={{ display: 'block', color: '#64748b' }}>{payment.customer_email || payment.profiles?.email || '—'}</small>
                    </td>
                    <td>
                      {payment.vehicle_category === 'car'
                        ? '🚗 Ô tô'
                        : payment.vehicle_category === 'motorbike'
                        ? '🛵 Xe máy'
                        : 'Khác'}
                    </td>
                    <td>{payment.plan_name || '—'}</td>
                    <td><strong>{formatVnd(payment.amount)}</strong></td>
                    <td>{formatDateTime(payment.created_at)}</td>
                    <td>{formatDateTime(payment.confirmed_at)}</td>
                    <td>
                      {payment.status === 'completed'
                        ? 'Đã xác nhận'
                        : payment.status === 'pending'
                        ? 'Chờ xác nhận'
                        : payment.status === 'rejected'
                        ? 'Từ chối'
                        : payment.status === 'refunded'
                        ? 'Đã hoàn tiền'
                        : payment.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={{ color: '#64748b', margin: 0 }}>Không có giao dịch trong khoảng thời gian này.</p>
        )}
      </div>
    </div>
  );
}
