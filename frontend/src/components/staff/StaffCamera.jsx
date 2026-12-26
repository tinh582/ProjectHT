import React, { useState, useRef, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import CameraCapture from '../shared/CameraCapture';

export default function StaffCamera() {
  const camRef = useRef(null);
  const lastAutoPlateRef = useRef({ plate: '', time: 0 });
  const scanningRef = useRef(false);

  const [activeLane, setActiveLane] = useState('IN'); // 'IN' (CAM 1) or 'OUT' (CAM 2)
  const [cameraActive, setCameraActive] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [autoScan, setAutoScan] = useState(false);
  const [autoScanIntervalSec, setAutoScanIntervalSec] = useState(4);
  const [autoBarrier, setAutoBarrier] = useState(false);

  const [lastCapture, setLastCapture] = useState(null); // { image, plate, error, elapsedMs, time, lane }
  const [barrierStatus, setBarrierStatus] = useState(null); // { type, text }
  const [isBarrierBusy, setIsBarrierBusy] = useState(false);
  const [cameraEvents, setCameraEvents] = useState([]);

  // Pre-warm Roboflow Serverless container as soon as Staff opens Camera screen
  useEffect(() => {
    apiFetch('/api/health?warm=ai', { timeoutMs: 25000, maxRetries: 0 }).catch(() => {});
  }, []);

  const triggerBarrier = useCallback(async (plate, eventId = null, capturedImage = null) => {
    if (!plate) return;
    setIsBarrierBusy(true);
    setBarrierStatus(null);
    try {
      const response = await apiFetch('/api/components/staff/StaffCheckin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plateInput: plate,
          capturedImage: capturedImage || null
        }),
      });
      const data = await response.json();
      if (response.ok) {
        const msg = data.logMessage || `Đã xác nhận barie cho biển số ${plate}.`;
        setBarrierStatus({ type: 'success', text: msg });
        if (eventId) {
          setCameraEvents((prev) =>
            prev.map((ev) => (ev.id === eventId ? { ...ev, barrierResult: msg, barrierOk: true } : ev))
          );
        }
      } else {
        const errMsg = data.error || 'Không thể cập nhật phiên đỗ xe.';
        setBarrierStatus({ type: 'error', text: errMsg });
        if (eventId) {
          setCameraEvents((prev) =>
            prev.map((ev) => (ev.id === eventId ? { ...ev, barrierResult: errMsg, barrierOk: false } : ev))
          );
        }
      }
    } catch (err) {
      setBarrierStatus({ type: 'error', text: 'Lỗi kết nối server: ' + err.message });
    } finally {
      setIsBarrierBusy(false);
    }
  }, []);

  const runOcrOnFrame = useCallback(
    async (base64Image, isAuto = false) => {
      if (!base64Image || scanningRef.current) return;
      scanningRef.current = true;
      setIsScanning(true);
      if (!isAuto) setBarrierStatus(null);

      const startedAt = performance.now();
      const timeLabel = new Date().toLocaleTimeString('vi-VN', { hour12: false });

      try {
        const response = await apiFetch('/api/components/staff/StaffCheckin/extract-plate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: base64Image }),
          timeoutMs: 30000,
          maxRetries: 0,
        });
        const data = await response.json();
        const elapsedMs = data.elapsedMs || Math.round(performance.now() - startedAt);

        if (response.ok && data.success && data.plate) {
          const detectedPlate = data.plate;
          setLastCapture({
            image: base64Image,
            plate: detectedPlate,
            error: '',
            elapsedMs,
            time: timeLabel,
            lane: activeLane,
          });

          const now = Date.now();
          const isDuplicateRecent =
            isAuto &&
            lastAutoPlateRef.current.plate === detectedPlate &&
            now - lastAutoPlateRef.current.time < 10000;

          if (!isDuplicateRecent) {
            if (isAuto) {
              lastAutoPlateRef.current = { plate: detectedPlate, time: now };
            }
            const evId = `${now}-${Math.random().toString(36).slice(2, 6)}`;
            const newEvent = {
              id: evId,
              plate: detectedPlate,
              type: activeLane,
              time: timeLabel,
              elapsedMs,
              thumbnail: base64Image,
              source: isAuto ? 'Auto-Scan' : 'Chụp tay',
              barrierResult: '',
              barrierOk: null,
            };
            setCameraEvents((prev) => [newEvent, ...prev].slice(0, 20));

            if (autoBarrier) {
              await triggerBarrier(detectedPlate, evId, base64Image);
            }
          }
        } else {
          setLastCapture({
            image: base64Image,
            plate: '',
            error:
              data.error ||
              'Chưa nhận diện được biển số trong khung hình. Hãy đưa biển số gần hơn, đủ sáng và giữ thẳng góc.',
            elapsedMs,
            time: timeLabel,
            lane: activeLane,
          });
        }
      } catch (err) {
        setLastCapture({
          image: base64Image,
          plate: '',
          error: 'Lỗi gọi API OCR: ' + err.message,
          elapsedMs: Math.round(performance.now() - startedAt),
          time: timeLabel,
          lane: activeLane,
        });
      } finally {
        scanningRef.current = false;
        setIsScanning(false);
      }
    },
    [activeLane, autoBarrier, triggerBarrier]
  );

  // Periodic auto-scan loop when enabled and camera is live
  useEffect(() => {
    if (!autoScan || !cameraActive) return undefined;
    const timer = setInterval(() => {
      if (scanningRef.current) return;
      const frame = camRef.current?.captureFrame?.();
      if (frame) {
        runOcrOnFrame(frame, true);
      }
    }, Math.max(2, autoScanIntervalSec) * 1000);
    return () => clearInterval(timer);
  }, [autoScan, cameraActive, autoScanIntervalSec, runOcrOnFrame]);

  // Turn off auto-scan automatically if camera stops
  useEffect(() => {
    if (!cameraActive && autoScan) {
      setAutoScan(false);
    }
  }, [cameraActive, autoScan]);

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">LIVE AI CAMERA OCR</p>
          <h1>Giám sát Camera & Nhận diện biển số trực tiếp<span>.</span></h1>
        </div>
        <div className="live-cam-lane-switcher">
          <button
            type="button"
            className={`checkin-mode-btn ${activeLane === 'IN' ? 'active' : ''}`}
            onClick={() => setActiveLane('IN')}
          >
            🟢 LÀN VÀO — CAM 1
          </button>
          <button
            type="button"
            className={`checkin-mode-btn ${activeLane === 'OUT' ? 'active' : ''}`}
            onClick={() => setActiveLane('OUT')}
          >
            🟠 LÀN RA — CAM 2
          </button>
        </div>
      </div>

      <div className="live-cam-workspace">
        {/* Left: Real Live Webcam Feed */}
        <div className="live-cam-main-col">
          <CameraCapture
            ref={camRef}
            laneLabel={activeLane === 'IN' ? 'LÀN VÀO - CAM 1 (TRỰC TIẾP)' : 'LÀN RA - CAM 2 (TRỰC TIẾP)'}
            captureButtonLabel="📸 Chụp khung hình & Nhận diện AI OCR"
            isScanning={isScanning}
            onCapture={(img) => runOcrOnFrame(img, false)}
            onActiveChange={setCameraActive}
          />

          {/* Auto-Scan & Auto-Barrier Controls */}
          <div className="live-cam-options-bar">
            <label className="live-cam-toggle">
              <input
                type="checkbox"
                checked={autoScan}
                onChange={(e) => setAutoScan(e.target.checked)}
                disabled={!cameraActive}
              />
              <span>🔄 Quét tự động liên tục mỗi</span>
              <select
                value={autoScanIntervalSec}
                onChange={(e) => setAutoScanIntervalSec(Number(e.target.value))}
                disabled={!cameraActive}
                className="live-cam-inline-select"
              >
                <option value={3}>3 giây</option>
                <option value={4}>4 giây</option>
                <option value={6}>6 giây</option>
              </select>
            </label>

            <label className="live-cam-toggle">
              <input
                type="checkbox"
                checked={autoBarrier}
                onChange={(e) => setAutoBarrier(e.target.checked)}
              />
              <span>⚡ Tự động gửi Check-in/Check-out ngay khi đọc được biển số</span>
            </label>
          </div>
        </div>

        {/* Right: Latest Captured Snapshot + OCR Result + Barrier Trigger */}
        <div className="live-cam-result-col panel">
          <h3 style={{ marginTop: 0, marginBottom: '12px' }}>Kết quả OCR gần nhất</h3>

          {!lastCapture ? (
            <div className="live-cam-empty-result">
              <span style={{ fontSize: '36px' }}>🎯</span>
              <p>
                Bật Camera thật, đưa ảnh biển số xe (hoặc màn hình điện thoại hiển thị biển số) vào khung ngắm rồi nhấn{' '}
                <b>"Chụp khung hình & Nhận diện AI OCR"</b> để kiểm thử.
              </p>
            </div>
          ) : (
            <div>
              <div className="live-cam-snapshot-wrap">
                <img src={lastCapture.image} alt="Khung hình vừa chụp" className="live-cam-snapshot" />
                <span className="live-cam-snapshot-meta">
                  {lastCapture.lane === 'IN' ? 'CAM 1 (VÀO)' : 'CAM 2 (RA)'} • {lastCapture.time} • {lastCapture.elapsedMs} ms
                </span>
              </div>

              {lastCapture.plate ? (
                <div className="live-cam-detected-box">
                  <div className="live-cam-detected-label">BIỂN SỐ NHẬN DIỆN ĐƯỢC</div>
                  <div className="live-cam-detected-plate">{lastCapture.plate}</div>
                  <button
                    type="button"
                    className="primary"
                    style={{ width: '100%', marginTop: '10px' }}
                    onClick={() => triggerBarrier(lastCapture.plate, cameraEvents[0]?.id, lastCapture.image)}
                    disabled={isBarrierBusy}
                  >
                    {isBarrierBusy ? '⏳ Đang gửi lệnh barie...' : `🚧 Xác nhận Barie (${lastCapture.plate})`}
                  </button>
                </div>
              ) : (
                <div className="plate-scan-status error" style={{ marginTop: '12px' }}>
                  ⚠️ {lastCapture.error}
                </div>
              )}

              {barrierStatus && (
                <div
                  className={`checkin-message ${barrierStatus.type === 'error' ? 'is-error' : 'is-success'}`}
                  style={{ marginTop: '12px' }}
                >
                  <span>{barrierStatus.type === 'error' ? '⚠️' : '✅'}</span>
                  <span>{barrierStatus.text}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Live AI Detection History */}
      <div className="camera-events-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 className="camera-events-title" style={{ marginBottom: 0 }}>
            Nhật ký AI Nhận diện trực tiếp ({cameraEvents.length})
          </h3>
          {cameraEvents.length > 0 && (
            <button type="button" className="text-button" onClick={() => setCameraEvents([])}>
              Xóa nhật ký
            </button>
          )}
        </div>

        {cameraEvents.length === 0 ? (
          <p style={{ color: '#64748b', fontSize: '13px', marginTop: '12px', marginBottom: 0 }}>
            Chưa có lượt nhận diện nào trong phiên này. Hãy bật Camera và chụp thử một biển số xe.
          </p>
        ) : (
          <div className="camera-events-list">
            {cameraEvents.map((ev) => (
              <div key={ev.id} className="camera-event">
                <div className="camera-event-vehicle">
                  {ev.thumbnail && (
                    <img src={ev.thumbnail} alt={ev.plate} className="live-cam-log-thumb" />
                  )}
                  <span className={`camera-event-direction ${ev.type === 'IN' ? 'is-in' : 'is-out'}`}>
                    {ev.type}
                  </span>
                  <div>
                    <div className="plate">{ev.plate}</div>
                    {ev.barrierResult && (
                      <div
                        style={{
                          fontSize: '12px',
                          marginTop: '2px',
                          color: ev.barrierOk ? '#047857' : '#b91c1c',
                        }}
                      >
                        {ev.barrierOk ? '✅ ' : '⚠️ '}
                        {ev.barrierResult}
                      </div>
                    )}
                  </div>
                </div>
                <div className="camera-event-details" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span>
                    <b>{ev.elapsedMs} ms</b> ({ev.source})
                  </span>
                  <span>{ev.time}</span>
                  {ev.barrierOk === null && (
                    <button
                      type="button"
                      className="secondary"
                      style={{ padding: '4px 10px', fontSize: '12px' }}
                      onClick={() => triggerBarrier(ev.plate, ev.id)}
                      disabled={isBarrierBusy}
                    >
                      Mở Barie
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
