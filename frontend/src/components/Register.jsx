import { apiFetch } from '../lib/api';
import React, { useState } from 'react';

export default function Register({ onSwitchToLogin, onSwitchToLanding, onRegisterSuccess }) {
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  const [privacyAgreed, setPrivacyAgreed] = useState(true);
  const [error, setError] = useState(null);

  // Pre-registration Email OTP states
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [otpNotice, setOtpNotice] = useState('');
  const [devOtpHint, setDevOtpHint] = useState('');

  const handleSendOtp = async () => {
    if (!email.trim()) {
      setError('Vui lòng nhập địa chỉ Email thật trước khi bấm Gửi mã OTP.');
      return;
    }
    setError(null);
    setOtpNotice('');
    setOtpLoading(true);
    try {
      const res = await apiFetch('/api/components/Register/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Không thể gửi mã OTP tới email này.');
      }
      setOtpSent(true);
      setEmailVerified(false);
      if (data.devOtpPreview) {
        setDevOtpHint(data.devOtpPreview);
        setOtpCode(data.devOtpPreview);
      } else {
        setDevOtpHint('');
      }
      setOtpNotice(data.message || `Đã gửi mã OTP 6 số tới ${email.trim()}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!otpCode.trim()) {
      setError('Vui lòng nhập mã OTP 6 chữ số.');
      return;
    }
    setError(null);
    setOtpLoading(true);
    try {
      const res = await apiFetch('/api/components/Register/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), otp: otpCode.trim() })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Mã OTP không chính xác.');
      }
      setEmailVerified(true);
      setOtpNotice(data.message || '✓ Xác thực Email thật thành công!');
    } catch (err) {
      setError(err.message);
    } finally {
      setOtpLoading(false);
    }
  };

    const handleRegister = async (e) => {
      e.preventDefault();
      if (!privacyAgreed) {
        setError('Vui lòng đồng ý với Điều khoản Bảo mật Dữ liệu & Zero-Data Retention.');
        return;
      }
      if (!phone.trim() || !/^\d{10}$/.test(phone.trim())) {
        const len = phone.trim().length;
        setError(
          len > 0 && len < 10
            ? `Số điện thoại mới có ${len}/10 chữ số (còn thiếu ${10 - len} số). Vui lòng nhập đủ đúng 10 chữ số (ví dụ: 0901234567).`
            : 'Số điện thoại phải gồm đúng 10 chữ số (từ 0-9, ví dụ: 0901234567).'
        );
        return;
      }
      if (!emailVerified && !otpCode.trim()) {
        setError('Bắt buộc xác thực Email thật: Vui lòng bấm "Gửi mã OTP" và nhập mã xác thực 6 số trước khi tạo tài khoản.');
        return;
      }
      setLoading(true);
      setError(null);

      try {
        const response = await apiFetch('/api/components/Register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email.trim(),
            password,
            full_name: name,
            phone,
            address,
            otp: otpCode.trim(),
            requireOtp: true
          })
        });

        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Đăng ký thất bại');

        if (data.session) {
          localStorage.setItem('token', data.session.access_token);
          localStorage.setItem('refresh_token', data.session.refresh_token);
          localStorage.setItem('user', JSON.stringify(data.user));
          if (onRegisterSuccess) {
            onRegisterSuccess(data);
          } else {
            window.location.reload();
          }
        } else {
          alert('Đăng ký thành công! Vui lòng kiểm tra email để xác nhận hoặc đăng nhập.');
          onSwitchToLogin();
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    return (
      <div id="auth" className="auth-layout">
        <section className="intro">
          <div>
            <button className="text-button auth-back-button" onClick={onSwitchToLanding}>
              ← Quay lại trang chủ
            </button>
            <a
              className="logo"
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onSwitchToLanding();
              }}
            >
              HT<span> PARKING</span>
            </a>
          </div>
          <div>
            <p className="eyebrow">BÃI ĐỖ DÀI HẠN · AN TÂM MỖI NGÀY</p>
            <h1>
              Một chỗ đỗ.
              <br />
              Trọn an tâm.
            </h1>
            <p>Đăng ký nhanh bằng email, quản lý phương tiện và chọn chỗ đỗ cố định.</p>
          </div>
        </section>
        <section className="auth-panel">
            <div className="auth-box" style={{ maxWidth: '450px' }}>
              <h2 id="auth-title">Tạo tài khoản của bạn</h2>

              <div className="tabs">
                <button onClick={onSwitchToLogin}>Đăng nhập</button>
                <button className="active">Đăng ký</button>
              </div>

              <form id="auth-form" onSubmit={handleRegister}>
                <label>
                  Họ và tên
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    placeholder="Nguyễn Văn An"
                  />
                </label>

                {/* Real Email + Mandatory Pre-Registration OTP Verification */}
                <div style={{ marginBottom: '12px' }}>
                  <label style={{ marginBottom: '6px' }}>
                    Email thật (Bắt buộc xác thực OTP){' '}
                    {emailVerified && (
                      <span style={{ color: '#059669', fontWeight: 700, fontSize: '12px' }}>
                        ✓ Đã xác thực OTP
                      </span>
                    )}
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setEmailVerified(false);
                      }}
                      required
                      placeholder="tenban@gmail.com"
                      style={{ flex: 1, margin: 0 }}
                    />
                    <button
                      type="button"
                      onClick={handleSendOtp}
                      disabled={otpLoading}
                      style={{
                        background: emailVerified ? '#ecfdf5' : '#059669',
                        color: emailVerified ? '#065f46' : '#ffffff',
                        border: '1px solid #059669',
                        borderRadius: '8px',
                        padding: '0 12px',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {otpLoading ? 'Đang gửi...' : otpSent ? '↻ Gửi lại OTP' : '📨 Gửi mã OTP'}
                    </button>
                  </div>

                  {otpSent && !emailVerified && (
                    <div
                      style={{
                        marginTop: '8px',
                        padding: '10px',
                        background: '#f0fdf4',
                        border: '1px solid #a7f3d0',
                        borderRadius: '8px'
                      }}
                    >
                      <div style={{ fontSize: '12px', color: '#065f46', marginBottom: '6px' }}>
                        {otpNotice}
                        <div style={{ fontSize: '11px', color: '#047857', marginTop: '4px', lineHeight: 1.4 }}>
                          🛡️ <strong>Chuẩn chống Thư rác (Anti-Spam Multipart/SPF):</strong> Thư được định tuyến ưu tiên vào <em>Hộp thư đến</em>. Nếu dịch vụ mail lọc nhầm vào <em>Thư rác (Spam)</em>, vui lòng nhấn <strong>"Không phải thư rác" (Not Spam)</strong>.
                        </div>
                        {devOtpHint && (
                          <span style={{ display: 'block', marginTop: '4px', fontWeight: 700 }}>
                            🔑 Mã OTP xác thực: <code style={{ fontSize: '14px' }}>{devOtpHint}</code>
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input
                          type="text"
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value)}
                          placeholder="Nhập 6 chữ số OTP"
                          maxLength={6}
                          style={{ flex: 1, margin: 0, padding: '8px 10px', fontWeight: 700, letterSpacing: '2px' }}
                        />
                        <button
                          type="button"
                          onClick={handleVerifyOtp}
                          disabled={otpLoading}
                          style={{
                            background: '#059669',
                            color: '#fff',
                            border: 'none',
                            borderRadius: '6px',
                            padding: '0 14px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          ✓ Xác nhận OTP
                        </button>
                      </div>
                    </div>
                  )}

                  {emailVerified && (
                    <div
                      style={{
                        marginTop: '6px',
                        padding: '6px 10px',
                        background: '#ecfdf5',
                        border: '1px solid #6ee7b7',
                        borderRadius: '6px',
                        fontSize: '12px',
                        color: '#065f46',
                        fontWeight: 600
                      }}
                    >
                      {otpNotice}
                    </div>
                  )}
                </div>

                <label>
                  Mật khẩu
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={8}
                    placeholder="Ít nhất 8 ký tự"
                  />
                </label>

                <div className="mobile-stack-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <label>
                    Số điện thoại (Đúng 10 số)
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="0901234567 (Đúng 10 số)"
                      style={
                        phone.length > 0 && phone.length < 10
                          ? { borderColor: '#dc2626', background: '#fef2f2' }
                          : phone.length === 10
                          ? { borderColor: '#059669' }
                          : undefined
                      }
                    />
                    {phone.length > 0 && phone.length < 10 && (
                      <span style={{ display: 'block', fontSize: '11px', color: '#dc2626', fontWeight: 600, marginTop: '3px' }}>
                        ⚠️ Mới nhập {phone.length}/10 số (thiếu {10 - phone.length} chữ số)
                      </span>
                    )}
                    {phone.length === 10 && (
                      <span style={{ display: 'block', fontSize: '11px', color: '#059669', fontWeight: 600, marginTop: '3px' }}>
                        ✓ Đã đủ 10/10 chữ số hợp lệ
                      </span>
                    )}
                  </label>
                  <label>
                    Địa chỉ cư trú
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Quận/Huyện, TP"
                    />
                  </label>
                </div>

                {/* ============================================================== */}
                
            <div style={{ margin: '12px 0', fontSize: '12px', color: '#555' }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={privacyAgreed}
                  onChange={(e) => setPrivacyAgreed(e.target.checked)}
                  style={{ marginTop: '2px' }}
                />
                <span>
                  Tôi cam kết thông tin là chính chủ và đồng ý với{' '}
                  <strong>Chính sách Bảo mật Dữ liệu & Zero-Data Retention</strong> (Dữ liệu không sử dụng trái mục
                  đích, được xóa sạch hoàn toàn khi đóng tài khoản).
                </span>
              </label>
            </div>

            {error && <p className="error">{error}</p>}

                      <button className="primary full" disabled={loading}>
                        {loading ? 'Đang xử lý...' : 'Tạo tài khoản →'}
                      </button>
                    </form>
                  </div>
                </section>
            </div>
            );
}
