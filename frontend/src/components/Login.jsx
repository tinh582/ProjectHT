import { apiFetch } from '../lib/api';
import React, { useState } from 'react';

export default function Login({ onSwitchToRegister, onSwitchToLanding, onLoginSuccess }) {
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [successNotice, setSuccessNotice] = useState('');

  // Forgot Password flow state
  const [mode, setMode] = useState('login'); // 'login' | 'forgot'
  const [resetStep, setResetStep] = useState(1); // 1: enter email, 2: enter OTP + new password
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetMessage, setResetMessage] = useState('');
  const [devResetOtp, setDevResetOtp] = useState('');

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccessNotice('');

    try {
      const response = await apiFetch('/api/components/Login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.session) {
        throw new Error(data.error || 'Kết nối tạm thời gián đoạn, vui lòng thử lại.');
      }
      localStorage.setItem('token', data.session.access_token);
      localStorage.setItem('refresh_token', data.session.refresh_token);
      localStorage.setItem('user', JSON.stringify(data.user));

      if (onLoginSuccess) {
        onLoginSuccess(data);
      } else {
        window.location.reload();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const openForgotMode = () => {
    setMode('forgot');
    setResetStep(1);
    setResetEmail(email.trim());
    setResetOtp('');
    setNewPassword('');
    setConfirmPassword('');
    setResetMessage('');
    setDevResetOtp('');
    setError(null);
    setSuccessNotice('');
  };

  const backToLogin = () => {
    setMode('login');
    setError(null);
    setResetMessage('');
  };

  const handleSendResetOtp = async (e) => {
    e?.preventDefault?.();
    if (!resetEmail.trim()) {
      setError('Vui lòng nhập địa chỉ email đã đăng ký.');
      return;
    }
    setResetLoading(true);
    setError(null);
    setResetMessage('');
    try {
      const res = await apiFetch('/api/components/Login/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Không thể gửi mã OTP đặt lại mật khẩu.');
      }
      setResetStep(2);
      setResetMessage(data.message || `Đã gửi mã OTP 6 chữ số tới ${resetEmail.trim()}.`);
      if (data.devOtpPreview) {
        setDevResetOtp(data.devOtpPreview);
        setResetOtp(data.devOtpPreview);
      } else {
        setDevResetOtp('');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setResetLoading(false);
    }
  };

  const handleConfirmResetPassword = async (e) => {
    e.preventDefault();
    setError(null);
    if (!resetOtp.trim()) {
      setError('Vui lòng nhập mã OTP 6 chữ số từ hộp thư của bạn.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Mật khẩu mới phải có ít nhất 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp với mật khẩu mới.');
      return;
    }

    setResetLoading(true);
    try {
      const res = await apiFetch('/api/components/Login/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: resetEmail.trim(),
          otp: resetOtp.trim(),
          newPassword
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Không thể đặt lại mật khẩu.');
      }
      setEmail(resetEmail.trim());
      setPassword('');
      setMode('login');
      setSuccessNotice(data.message || '✓ Đặt lại mật khẩu thành công! Vui lòng đăng nhập bằng mật khẩu mới.');
    } catch (err) {
      setError(err.message);
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div id="auth" className="auth-layout">
      <section className="intro">
        <div>
          <button className="text-button auth-back-button" onClick={onSwitchToLanding}>
            ← Quay lại trang chủ
          </button>
          <a className="logo" href="/" onClick={(e) => { e.preventDefault(); onSwitchToLanding(); }}>HT<span> PARKING</span></a>
        </div>
        <div>
          <p className="eyebrow">BÃI ĐỖ DÀI HẠN · AN TÂM MỖI NGÀY</p>
          <h1>Một chỗ đỗ.<br />Trọn an tâm.</h1>
          <p>Quản lý phương tiện của bạn tại bãi đỗ HT.</p>
        </div>
      </section>
      <section className="auth-panel">
        <div className="auth-box">
          {mode === 'login' ? (
            <>
              <h2 id="auth-title">Đăng nhập tài khoản</h2>

              <div className="tabs">
                <button className="active">Đăng nhập</button>
                <button onClick={onSwitchToRegister}>Đăng ký</button>
              </div>

                {successNotice && (
                  <div
                    style={{
                      marginBottom: '12px',
                      padding: '10px 12px',
                      background: '#ecfdf5',
                      border: '1px solid #6ee7b7',
                      borderRadius: '8px',
                      color: '#065f46',
                      fontSize: '13px',
                      fontWeight: 600
                    }}
                  >
                    {successNotice}
                  </div>
                )}

                <form id="auth-form" onSubmit={handleLogin}>
                  <label>
                    Email
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="ban@example.com" />
                  </label>
                  <label>
                    Mật khẩu
                    <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required placeholder="Ít nhất 8 ký tự" />
                  </label>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '-6px', marginBottom: '12px' }}>
                  <button
                    type="button"
                    className="text-button"
                    onClick={openForgotMode}
                    style={{ fontSize: '12.5px', color: '#059669', fontWeight: 600, padding: '2px 0' }}
                  >
                    Quên mật khẩu?
                  </button>
                </div>

                {error && <p className="error">{error}</p>}

                <button className="primary full" disabled={loading}>
                  {loading ? 'Đang xử lý...' : 'Đăng nhập →'}
                </button>
              </form>
            </>
          ) : (
            <>
              <h2 id="auth-title">Khôi phục mật khẩu</h2>
              <p style={{ fontSize: '13px', color: '#64748b', marginTop: '-6px', marginBottom: '14px' }}>
                Nhập email đã đăng ký để nhận mã OTP 6 chữ số đặt lại mật khẩu mới.
              </p>

              {resetStep === 1 ? (
                <form onSubmit={handleSendResetOtp}>
                  <label>
                    Email đã đăng ký
                    <input
                      type="email"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      required
                      placeholder="ban@example.com"
                      autoFocus
                    />
                  </label>

                  {error && <p className="error">{error}</p>}

                  <button className="primary full" disabled={resetLoading}>
                    {resetLoading ? 'Đang gửi mã OTP...' : '📨 Gửi mã OTP đặt lại mật khẩu'}
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={backToLogin}
                    style={{ width: '100%', marginTop: '10px', textAlign: 'center' }}
                  >
                    ← Quay lại đăng nhập
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmResetPassword}>
                  {resetMessage && (
                    <div
                      style={{
                        marginBottom: '12px',
                        padding: '10px 12px',
                        background: '#f0fdf4',
                        border: '1px solid #a7f3d0',
                        borderRadius: '8px',
                        color: '#065f46',
                        fontSize: '12.5px'
                      }}
                    >
                      {resetMessage}
                      {devResetOtp && (
                        <div style={{ marginTop: '4px', fontWeight: 700 }}>
                          🔑 Mã OTP cục bộ: <code>{devResetOtp}</code>
                        </div>
                      )}
                    </div>
                  )}

                  <label>
                    Mã OTP 6 chữ số (gửi tới {resetEmail})
                    <input
                      type="text"
                      value={resetOtp}
                      onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                      maxLength={6}
                      placeholder="Nhập 6 chữ số OTP"
                      style={{ letterSpacing: '3px', fontWeight: 700 }}
                    />
                  </label>

                  <label>
                    Mật khẩu mới (tối thiểu 8 ký tự)
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      minLength={8}
                      placeholder="Nhập mật khẩu mới"
                    />
                  </label>

                  <label>
                    Xác nhận mật khẩu mới
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      minLength={8}
                      placeholder="Nhập lại mật khẩu mới"
                    />
                  </label>

                  {error && <p className="error">{error}</p>}

                  <button className="primary full" disabled={resetLoading}>
                    {resetLoading ? 'Đang cập nhật...' : '🔑 Xác nhận đặt lại mật khẩu'}
                  </button>

                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '10px' }}>
                    <button
                      type="button"
                      className="text-button"
                      onClick={handleSendResetOtp}
                      disabled={resetLoading}
                      style={{ fontSize: '12.5px', color: '#059669' }}
                    >
                      ↻ Gửi lại mã OTP
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={backToLogin}
                      style={{ fontSize: '12.5px' }}
                    >
                      ← Quay lại đăng nhập
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
