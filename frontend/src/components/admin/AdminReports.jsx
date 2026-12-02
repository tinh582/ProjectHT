import { apiFetch } from '../../lib/api';
import React, { useState, useEffect, useCallback } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

function todayLocalIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function AdminReports() {
  const [reportData, setReportData] = useState([]);
  const [paymentReport, setPaymentReport] = useState([]);
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportEndDate, setReportEndDate] = useState('');
  const [todayRevenue, setTodayRevenue] = useState(0);
  const [periodRevenue, setPeriodRevenue] = useState(0);

  const [todayTraffic, setTodayTraffic] = useState(0);
  const [activeSessions, setActiveSessions] = useState(0);
  const [availableSpots, setAvailableSpots] = useState(0);
  const [occupancyRate, setOccupancyRate] = useState(0);

  const [carMetrics, setCarMetrics] = useState(null);
  const [filterType, setFilterType] = useState('car'); // 'car' | 'all'

  // Custom date/week/month selector state
  const [periodMode, setPeriodMode] = useState('week'); // 'day' | 'week' | 'month'
  const [selectedDate, setSelectedDate] = useState(() => todayLocalIso());
  const [selectedMonth, setSelectedMonth] = useState(() => todayLocalIso().slice(0, 7));
  const [loading, setLoading] = useState(false);

  const fetchReport = useCallback(async (mode, dateVal, monthVal) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('mode', mode);
      if (mode === 'month') {
        params.set('month', monthVal);
      } else {
        params.set('date', dateVal);
      }
      const response = await apiFetch(`/api/components/admin/AdminReports?${params.toString()}`);
      if (response.ok) {
        const data = await response.json();
        setTodayTraffic(data.todayTraffic || 0);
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
        setReportStartDate(data.reportStartDate || '');
        setReportEndDate(data.reportEndDate || '');
        if (data.carMetrics) {
          setCarMetrics(data.carMetrics);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport(periodMode, selectedDate, selectedMonth);
  }, [fetchReport, periodMode, selectedDate, selectedMonth]);

  const maxRevenue = Math.max(0, ...(reportData || []).map(d => d.revenue || 0));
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
    periodMode === 'day'
      ? `Ngày ${formatDate(reportStartDate || selectedDate)}`
      : periodMode === 'month'
      ? `${formatMonth(selectedMonth)} (${formatDate(reportStartDate)}–${formatDate(reportEndDate)})`
      : (reportStartDate && reportEndDate
          ? `${formatDate(reportStartDate)}–${formatDate(reportEndDate)}`
          : '7 ngày gần nhất');

  const chartHeading =
    periodMode === 'day'
      ? `Biểu đồ doanh thu chi tiết trong ${reportPeriod}`
      : periodMode === 'month'
      ? `Biểu đồ doanh thu theo ngày — ${formatMonth(selectedMonth)}`
      : `Biểu đồ doanh thu 7 ngày (${reportPeriod})`;

  const formatDateTime = (value) => value
    ? new Date(value).toLocaleString('vi-VN')
    : '—';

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

  return (
    <div>
      <div className="page-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div>
          <p className="eyebrow">ANALYTICS & CAR-CENTRIC INSIGHTS</p>
          <h1>Báo cáo & Thống kê Chuyên sâu<span>.</span></h1>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            className={filterType === 'car' ? 'primary' : 'secondary'}
            onClick={() => setFilterType('car')}
            style={{ padding: '8px 16px', fontSize: '13px' }}
          >
            🚗 Trọng tâm: Ô tô (Car-Centric)
          </button>
          <button
            className={filterType === 'all' ? 'primary' : 'secondary'}
            onClick={() => setFilterType('all')}
            style={{ padding: '8px 16px', fontSize: '13px' }}
          >
            📊 Toàn bộ bãi xe
          </button>
        </div>
      </div>

      {/* Custom Period Selector Bar: Day / Week / Month */}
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
          <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#475569' }}>📅 Chế độ thống kê:</span>
          <button
            type="button"
            className={periodMode === 'day' ? 'primary' : 'secondary'}
            onClick={() => setPeriodMode('day')}
            style={{ padding: '7px 14px', fontSize: '12.5px' }}
          >
            Theo ngày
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
            className={periodMode === 'month' ? 'primary' : 'secondary'}
            onClick={() => setPeriodMode('month')}
            style={{ padding: '7px 14px', fontSize: '12.5px' }}
          >
            Theo tháng
          </button>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          {periodMode === 'month' ? (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0, fontSize: '12.5px', fontWeight: 600 }}>
              <span>Chọn tháng:</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                style={{ width: 'auto', margin: 0, padding: '6px 10px', fontSize: '13px' }}
              />
            </label>
          ) : (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0, fontSize: '12.5px', fontWeight: 600 }}>
              <span>{periodMode === 'day' ? 'Chọn ngày:' : 'Ngày kết thúc tuần:'}</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                style={{ width: 'auto', margin: 0, padding: '6px 10px', fontSize: '13px' }}
              />
            </label>
          )}
          <button
            type="button"
            className="secondary"
            onClick={handleResetToday}
            style={{ padding: '7px 12px', fontSize: '12.5px' }}
          >
            ↺ Hôm nay
          </button>
          {loading && <span style={{ fontSize: '12px', color: '#059669', fontWeight: 600 }}>Đang tải...</span>}
        </div>
      </div>

      <div className="stats">
        <div>
          <span>{filterType === 'car' ? 'Chỗ trống ô tô (Real-time)' : 'Chỗ trống hiện tại'}</span>
          <strong>{filterType === 'car' && carMetrics ? carMetrics.carAvailable : availableSpots}</strong>
          <small>Tỷ lệ lấp đầy: {filterType === 'car' && carMetrics ? carMetrics.carOccupancyRate : occupancyRate}%</small>
        </div>

        <div>
          <span>{filterType === 'car' ? 'Xe ô tô đang trong bãi' : 'Xe đang hoạt động'}</span>
          <strong>{filterType === 'car' && carMetrics ? carMetrics.carActiveInLot : activeSessions}</strong>
          <small>Sức chứa ô tô: {carMetrics?.carCapacity || 100} chỗ</small>
        </div>

        <div>
          <span>Gói cước đang hoạt động</span>
          <strong>{carMetrics?.activeCarSubscriptions || 0}</strong>
          <small>Tổng lượt thuê ô tô hiệu lực</small>
        </div>

        <div>
          <span>Doanh thu kỳ đang chọn</span>
          <strong>{periodRevenue.toLocaleString('vi-VN')} đ</strong>
          <small>{reportPeriod} (Hôm nay: {(filterType === 'car' && carMetrics ? carMetrics.carDailyRevenue : todayRevenue).toLocaleString('vi-VN')} đ)</small>
        </div>
      </div>

      {/* Technical Infrastructure Status Overview */}
      {carMetrics?.infrastructureZones && (
        <div style={{
          background: '#fff',
          padding: '16px',
          borderRadius: '10px',
          border: '1px solid #e0e0e0',
          marginBottom: '20px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
        }}>
          <h3 style={{ margin: '0 0 12px 0', fontSize: '16px' }}>🏢 Trạng thái Hạ tầng Kỹ thuật Khu vực Ô tô</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            {carMetrics.infrastructureZones.map(zone => (
              <div key={zone.id} style={{ border: '1px solid #eee', padding: '12px', borderRadius: '8px', background: '#fafafa' }}>
                <strong style={{ fontSize: '15px' }}>{zone.zone_name}</strong>
                <div style={{ fontSize: '13px', marginTop: '6px' }}>💧 Thoát nước: <span style={{ color: '#2e7d32' }}>{zone.drainage_status || 'Tốt'}</span></div>
                <div style={{ fontSize: '13px' }}>📡 Cảm biến: <span style={{ color: '#2e7d32' }}>{zone.sensor_status || 'Hoạt động'}</span></div>
                <div style={{ fontSize: '13px' }}>📹 Camera: <span>{zone.cctv_coverage || 'Góc rộng 24/7'}</span></div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Revenue Breakdown */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', marginBottom: '20px' }}>
        <div style={{ background: '#fff', padding: '16px', borderRadius: '10px', border: '1px solid #e0e0e0' }}>
          <h4 style={{ margin: '0 0 8px 0' }}>📅 Doanh thu theo chu kỳ</h4>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span>Kỳ đang chọn ({reportPeriod}):</span>
            <strong style={{ color: '#047857' }}>{periodRevenue.toLocaleString('vi-VN')} đ</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span>Hôm nay:</span>
            <strong>{(carMetrics?.carDailyRevenue || 0).toLocaleString('vi-VN')} đ</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}>
            <span>30 ngày gần nhất:</span>
            <strong>{(carMetrics?.carMonthlyRevenue || 0).toLocaleString('vi-VN')} đ</strong>
          </div>
        </div>

        <div style={{ background: '#fff', padding: '16px', borderRadius: '10px', border: '1px solid #e0e0e0' }}>
          <h4 style={{ margin: '0 0 8px 0' }}>📦 Doanh thu theo loại gói ({reportPeriod})</h4>
          {carMetrics?.revenueByPlan && Object.keys(carMetrics.revenueByPlan).length > 0 ? (
            Object.entries(carMetrics.revenueByPlan).map(([name, val]) => (
              <div key={name} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #f0f0f0' }}>
                <span>{name}:</span>
                <strong>{Number(val).toLocaleString('vi-VN')} đ</strong>
              </div>
            ))
          ) : (
            <p style={{ margin: '8px 0 0', fontSize: '13px', color: '#64748b' }}>Chưa có doanh thu phát sinh trong kỳ này.</p>
          )}
        </div>
      </div>

      <div className="report-chart-panel">
        <h3 className="report-chart-title">{chartHeading}</h3>
        <div className="report-chart-container">
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={reportData} margin={{ top: 10, right: 20, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eaeaea" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#666', fontSize: 11.5 }} dy={8} />
              <YAxis
                axisLine={false}
                tickLine={false}
                domain={yAxisDomain}
                allowDecimals={false}
                width={70}
                tick={{ fill: '#666', fontSize: 12 }}
                tickFormatter={formatYAxis}
              />
              <Tooltip
                cursor={{ fill: 'rgba(53, 88, 62, 0.06)' }}
                formatter={(val) => [`${Number(val).toLocaleString('vi-VN')} đ`, 'Doanh thu']}
                labelFormatter={(label) => (periodMode === 'day' ? `Khung giờ ${label}` : `Ngày ${label}`)}
                contentStyle={{
                  backgroundColor: '#fff',
                  borderRadius: '8px',
                  border: '1px solid #e0e0e0',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                  fontSize: '13px'
                }}
              />
              <Bar dataKey="revenue" fill="#35583e" radius={[4, 4, 0, 0]} maxBarSize={48} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="panel" style={{ marginTop: '20px' }}>
        <div style={{ marginBottom: '12px' }}>
          <h3 style={{ margin: 0 }}>Báo cáo thanh toán khách hàng</h3>
          <p style={{ margin: '6px 0 0', color: '#64748b', fontSize: '13px' }}>
            Giao dịch trong {reportPeriod} ({paymentReport.length} giao dịch), bao gồm các yêu cầu đang chờ xác nhận.
          </p>
        </div>
        {paymentReport.length > 0 ? (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Mã giao dịch</th>
                  <th>Khách hàng</th>
                  <th>Gói cước</th>
                  <th>Số tiền</th>
                  <th>Ngày tạo</th>
                  <th>Ngày xác nhận</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {paymentReport.map((payment) => (
                  <tr key={payment.id}>
                    <td>#{String(payment.id).slice(0, 8)}</td>
                    <td>
                      <strong>{payment.customer_name || 'Chưa cập nhật tên'}</strong>
                      <small style={{ display: 'block', color: '#64748b' }}>{payment.customer_email || '—'}</small>
                    </td>
                    <td>{payment.plan_name || '—'}</td>
                    <td>{Number(payment.amount || 0).toLocaleString('vi-VN')} đ</td>
                    <td>{formatDateTime(payment.created_at)}</td>
                    <td>{formatDateTime(payment.confirmed_at)}</td>
                    <td>{payment.status === 'completed' ? 'Đã xác nhận' : payment.status === 'pending' ? 'Chờ xác nhận' : payment.status}</td>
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
