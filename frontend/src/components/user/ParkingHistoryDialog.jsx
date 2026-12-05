import React, { useState } from 'react';

export default function ParkingHistoryDialog({ vehicle, sessions, onClose }) {
  const [zoomImage, setZoomImage] = useState(null);

  const formatTime = (ts) => {
    if (!ts) return '-';
    try {
      const d = new Date(ts);
      return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch {
      return ts;
    }
  };

  const calculateDuration = (entry, exit) => {
    if (!entry) return '-';
    const start = new Date(entry).getTime();
    const end = exit ? new Date(exit).getTime() : Date.now();
    const diffMs = Math.max(0, end - start);
    const totalMinutes = Math.floor(diffMs / (1000 * 60));
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    const minutes = totalMinutes % 60;

    const parts = [];
    if (days > 0) parts.push(`${days} ngày`);
    if (hours > 0) parts.push(`${hours} giờ`);
    if (minutes > 0 || parts.length === 0) parts.push(`${minutes} phút`);

    return parts.join(' ');
  };

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="dialog-content lg parking-history-modal" onClick={e => e.stopPropagation()}>
        <div className="parking-history-header">
          <div>
            <p className="eyebrow">NHẬT KÝ RA VÀO BÃI ĐỖ</p>
            <h3 className="users-dialog-title" style={{ margin: 0 }}>
              {vehicle.brand} {vehicle.model} <span className="plate" style={{ marginLeft: '8px' }}>{vehicle.plate}</span>
            </h3>
          </div>
          <button type="button" className="slot-info-close" onClick={onClose}>✕</button>
        </div>

        <p className="users-dialog-desc" style={{ marginTop: '8px', marginBottom: '16px' }}>
          Chi tiết các lần xe bắt đầu vào đỗ, rời khỏi bãi xe kèm ảnh chụp biển số tại cổng kiểm soát AI.
          {sessions && sessions.length > 0 && (
            <span style={{ display: 'inline-block', marginLeft: '8px', fontWeight: 600, color: '#0f172a' }}>
              • Tổng số lần sử dụng vị trí: {sessions.length} lần
            </span>
          )}
        </p>

        {(!sessions || sessions.length === 0) ? (
          <div className="parking-history-empty">
            <span style={{ fontSize: '32px', display: 'block', marginBottom: '8px' }}>📭</span>
            Chưa có lịch sử đỗ xe nào được ghi nhận cho phương tiện này.
          </div>
        ) : (
          <div className="parking-history-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Trạng thái</th>
                  <th>Thời gian vào</th>
                  <th>Thời gian ra</th>
                  <th>Thời lượng đỗ</th>
                  <th>Ảnh biển số (Vào / Ra)</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map(s => {
                  const isActive = s.status === 'active';
                  return (
                    <tr key={s.id}>
                      <td>
                        {isActive ? (
                          <span className="history-badge-active">
                            <span className="parked-pulse-dot"></span> Đang đỗ
                          </span>
                        ) : (
                          <span className="history-badge-completed">Đã rời bãi</span>
                        )}
                      </td>
                      <td>
                        <strong className="history-time-text">{formatTime(s.entry_time)}</strong>
                      </td>
                      <td>
                        {isActive ? (
                          <span className="history-ongoing">Chưa ra bãi</span>
                        ) : (
                          <strong className="history-time-text">{formatTime(s.exit_time)}</strong>
                        )}
                      </td>
                      <td>
                        <span className="history-duration">{calculateDuration(s.entry_time, s.exit_time)}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                          {s.entry_image ? (
                            <button
                              type="button"
                              onClick={() => setZoomImage({ src: s.entry_image, label: `Ảnh vào bãi • ${vehicle.plate} (${formatTime(s.entry_time)})` })}
                              title="Bấm để phóng to ảnh biển số khi vào bãi"
                              style={{ padding: 0, background: 'transparent', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden', cursor: 'pointer', display: 'inline-flex', flexDirection: 'column', alignItems: 'center' }}
                            >
                              <img src={s.entry_image} alt="Ảnh vào" style={{ width: '58px', height: '38px', objectFit: 'cover', display: 'block' }} />
                              <span style={{ fontSize: '9.5px', fontWeight: 700, color: '#047857', background: '#ecfdf5', width: '100%', textAlign: 'center', padding: '1px 2px' }}>Vào</span>
                            </button>
                          ) : null}
                          {s.exit_image ? (
                            <button
                              type="button"
                              onClick={() => setZoomImage({ src: s.exit_image, label: `Ảnh ra bãi • ${vehicle.plate} (${formatTime(s.exit_time)})` })}
                              title="Bấm để phóng to ảnh biển số khi ra bãi"
                              style={{ padding: 0, background: 'transparent', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden', cursor: 'pointer', display: 'inline-flex', flexDirection: 'column', alignItems: 'center' }}
                            >
                              <img src={s.exit_image} alt="Ảnh ra" style={{ width: '58px', height: '38px', objectFit: 'cover', display: 'block' }} />
                              <span style={{ fontSize: '9.5px', fontWeight: 700, color: '#1d4ed8', background: '#eff6ff', width: '100%', textAlign: 'center', padding: '1px 2px' }}>Ra</span>
                            </button>
                          ) : null}
                          {!s.entry_image && !s.exit_image && (
                            <span style={{ fontSize: '11.5px', color: '#94a3b8' }}>Nhập tay</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="users-dialog-actions" style={{ marginTop: '20px' }}>
          <button type="button" className="secondary" onClick={onClose}>Đóng</button>
        </div>

        {zoomImage && (
          <div
            className="dialog-overlay"
            style={{ zIndex: 1400 }}
            onClick={() => setZoomImage(null)}
          >
            <div
              className="dialog-content sm"
              style={{ maxWidth: '520px', textAlign: 'center' }}
              onClick={e => e.stopPropagation()}
            >
              <p style={{ margin: '0 0 10px', fontWeight: 700, fontSize: '13.5px', color: '#0f172a' }}>
                📸 {zoomImage.label}
              </p>
              <img
                src={zoomImage.src}
                alt={zoomImage.label}
                style={{ width: '100%', maxHeight: '360px', objectFit: 'contain', borderRadius: '8px', border: '1px solid #e2e8f0' }}
              />
              <div style={{ marginTop: '12px' }}>
                <button type="button" className="secondary" onClick={() => setZoomImage(null)}>Đóng ảnh</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
