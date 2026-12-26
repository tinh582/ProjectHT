import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef, useCallback } from 'react';

/**
 * Reusable real-time WebRTC webcam capture component for License Plate OCR.
 * Captures an un-mirrored JPEG Base64 frame (<= 1280px wide, < 1.5MB) directly from the user's real camera.
 */
const CameraCapture = forwardRef(function CameraCapture(
  {
    onCapture,
    isScanning = false,
    disabled = false,
    autoStart = false,
    laneLabel = 'CAMERA TRỰC TIẾP',
    captureButtonLabel = '📸 Chụp & Quét biển số AI',
    compact = false,
    onActiveChange,
  },
  ref
) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const [isActive, setIsActive] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState('');
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [mirrorPreview, setMirrorPreview] = useState(false);
  const [videoMeta, setVideoMeta] = useState({ width: 0, height: 0 });
  const [flashEffect, setFlashEffect] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsActive(false);
    setVideoMeta({ width: 0, height: 0 });
    onActiveChange?.(false);
  }, [onActiveChange]);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const cams = list.filter((d) => d.kind === 'videoinput');
      setDevices(cams);
    } catch {
      // ignore enumeration failure
    }
  }, []);

  const startCamera = useCallback(
    async (deviceIdOverride = null) => {
      setError('');

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError(
          'Trình duyệt không hỗ trợ truy cập Camera trực tiếp (yêu cầu HTTPS hoặc http://localhost). Hãy kiểm tra quyền truy cập trình duyệt.'
        );
        return;
      }

      stopCamera();
      setIsStarting(true);

      const targetDeviceId = deviceIdOverride ?? selectedDeviceId;
      const videoConstraints = targetDeviceId
        ? {
            deviceId: { exact: targetDeviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          }
        : {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          };

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: false,
          });
        } catch (primaryErr) {
          // Fallback to generic video constraint if specific device/facingMode fails
          if (primaryErr?.name === 'OverconstrainedError' || primaryErr?.name === 'NotFoundError') {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          } else {
            throw primaryErr;
          }
        }

        streamRef.current = stream;

        const activeTrack = stream.getVideoTracks()[0];
        const settings = activeTrack?.getSettings?.() || {};
        if (settings.deviceId) {
          setSelectedDeviceId(settings.deviceId);
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        setIsActive(true);
        onActiveChange?.(true);
        await refreshDevices();
      } catch (err) {
        stopCamera();
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          setError('Bạn đã từ chối quyền Camera. Vui lòng bấm biểu tượng ổ khóa trên thanh địa chỉ trình duyệt để cho phép Camera.');
        } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
          setError('Không tìm thấy thiết bị Camera nào được kết nối với máy tính/điện thoại này.');
        } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
          setError('Camera đang được sử dụng bởi ứng dụng khác (Zoom, Meet, OBS...). Hãy đóng ứng dụng đó rồi thử lại.');
        } else {
          setError(`Không thể khởi động Camera: ${err?.message || 'Lỗi không xác định'}`);
        }
      } finally {
        setIsStarting(false);
      }
    },
    [selectedDeviceId, stopCamera, refreshDevices, onActiveChange]
  );

  const captureFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current || video.readyState < 2) {
      return null;
    }

    const srcW = video.videoWidth || 1280;
    const srcH = video.videoHeight || 720;
    const maxW = 800;
    const scale = srcW > maxW ? maxW / srcW : 1;
    const outW = Math.round(srcW * scale);
    const outH = Math.round(srcH * scale);

    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    // Always capture un-mirrored frame so OCR reads license plate text accurately
    ctx.drawImage(video, 0, 0, outW, outH);

    // 800px JPEG 0.78 keeps plate characters razor-sharp for YOLOv8+OCR while ~3x smaller & faster
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);

    setFlashEffect(true);
    setTimeout(() => setFlashEffect(false), 180);

    return dataUrl;
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      captureFrame,
      startCamera,
      stopCamera,
      isActive: () => Boolean(streamRef.current),
    }),
    [captureFrame, startCamera, stopCamera]
  );

  useEffect(() => {
    if (autoStart) {
      startCamera();
    }
    return () => {
      stopCamera();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleManualCapture = () => {
    const dataUrl = captureFrame();
    if (dataUrl && onCapture) {
      onCapture(dataUrl);
    }
  };

  const handleDeviceChange = (e) => {
    const nextId = e.target.value;
    setSelectedDeviceId(nextId);
    if (isActive) {
      startCamera(nextId);
    }
  };

  return (
    <div className={`live-cam-card ${compact ? 'is-compact' : ''}`}>
      <div className="live-cam-toolbar">
        <div className="live-cam-badge-group">
          <span className={`live-cam-dot ${isActive ? 'is-live' : ''}`} />
          <span className="live-cam-title">{laneLabel}</span>
          {isActive && videoMeta.width > 0 && (
            <span className="live-cam-res">
              {videoMeta.width}×{videoMeta.height}
            </span>
          )}
        </div>

        <div className="live-cam-toolbar-actions">
          {devices.length > 1 && (
            <select
              className="live-cam-select"
              value={selectedDeviceId}
              onChange={handleDeviceChange}
              disabled={isStarting || disabled}
              title="Chọn thiết bị Camera"
            >
              {devices.map((d, idx) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Camera ${idx + 1}`}
                </option>
              ))}
            </select>
          )}

          {isActive && (
            <button
              type="button"
              className={`live-cam-mini-btn ${mirrorPreview ? 'is-on' : ''}`}
              onClick={() => setMirrorPreview((v) => !v)}
              title="Lật gương màn hình xem trước (ảnh chụp OCR luôn giữ đúng chiều chữ)"
            >
              🪞 {mirrorPreview ? 'Đang lật' : 'Lật gương'}
            </button>
          )}

          {!isActive ? (
            <button
              type="button"
              className="live-cam-start-btn"
              onClick={() => startCamera()}
              disabled={isStarting || disabled}
            >
              {isStarting ? '⏳ Đang mở...' : '▶ Bật Camera'}
            </button>
          ) : (
            <button
              type="button"
              className="live-cam-stop-btn"
              onClick={stopCamera}
              disabled={disabled}
            >
              ⏹ Tắt Camera
            </button>
          )}
        </div>
      </div>

      <div className={`live-cam-viewport ${compact ? 'is-compact' : ''}`}>
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={(e) => {
            setVideoMeta({
              width: e.currentTarget.videoWidth || 0,
              height: e.currentTarget.videoHeight || 0,
            });
          }}
          className={`live-cam-video ${mirrorPreview ? 'is-mirrored' : ''} ${isActive ? 'is-visible' : ''}`}
        />

        {flashEffect && <div className="live-cam-flash" />}

        {isActive && (
          <div className="live-cam-reticle" aria-hidden="true">
            <div className="live-cam-reticle-box">
              <span className="corner tl" />
              <span className="corner tr" />
              <span className="corner bl" />
              <span className="corner br" />
              <span className="live-cam-reticle-hint">
                {isScanning ? '⏳ Đang quét AI OCR...' : 'Đưa biển số xe vào khung'}
              </span>
            </div>
          </div>
        )}

        {!isActive && (
          <div className="live-cam-standby">
            <span className="live-cam-standby-icon">📹</span>
            <p className="live-cam-standby-text">
              {isStarting
                ? 'Đang kết nối tới Camera thiết bị...'
                : 'Bấm "▶ Bật Camera" để mở Webcam thật và quét biển số trực tiếp bằng AI OCR'}
            </p>
          </div>
        )}

        <canvas ref={canvasRef} style={{ display: 'none' }} />
      </div>

      {error && (
        <div className="plate-scan-status error" style={{ marginTop: '10px' }}>
          ⚠️ {error}
        </div>
      )}

      {isActive && onCapture && (
        <div className="live-cam-footer">
          <button
            type="button"
            className="primary live-cam-capture-btn"
            onClick={handleManualCapture}
            disabled={isScanning || disabled}
          >
            {isScanning ? '⏳ Đang phân tích biển số qua Roboflow AI...' : captureButtonLabel}
          </button>
        </div>
      )}
    </div>
  );
});

export default CameraCapture;
