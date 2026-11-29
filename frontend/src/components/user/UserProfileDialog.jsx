import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';

export default function UserProfileDialog({ session, onClose }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [purging, setPurging] = useState(false);
  const [message, setMessage] = useState(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [devOtpHint, setDevOtpHint] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);

  const fetchProfile = async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/api/components/user/Dashboard/profile/${session.user.id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải hồ sơ.');
      setProfile(data);
      setName(data.name || '');
      setPhone(data.phone || '');
      setAddress(data.address || '');
    } catch (error) {
      console.error('Error fetching profile:', error);
      setMessage({ type: 'error', text: error.message || 'Lỗi kết nối máy chủ.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, []);

  const handleSendEmailOtp = async () => {
    setOtpLoading(true);
    setMessage(null);
    try {
      const res = await apiFetch(`/api/components/user/Dashboard/profile/${session.user.id}/send-email-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: profile?.email || session.user.email })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể gửi mã OTP.');
      setOtpSent(true);
      if (data.devOtpPreview) {
        setDevOtpHint(data.devOtpPreview);
        setOtpCode(data.devOtpPreview);
      }
      setMessage({
        type: 'success',
        text: `${data.message}${data.devOtpPreview ? ` (Mã OTP: ${data.devOtpPreview})` : ''}`
      });
    } catch (error) {
      setMessage({ type: 'error', text: error.message || 'Lỗi kết nối khi gửi mã OTP.' });
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    if (!otpCode.trim()) return;
    setOtpLoading(true);
    setMessage(null);
    try {
      const res = await apiFetch(`/api/components/user/Dashboard/profile/${session.user.id}/verify-email-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otp: otpCode.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Mã OTP không hợp lệ.');
      setOtpSent(false);
      setOtpCode('');
      setDevOtpHint('');
      setMessage({ type: 'success', text: 'Xác thực email thành công.' });
      await fetchProfile();
    } catch (error) {
      setMessage({ type: 'error', text: error.message || 'Lỗi kết nối khi xác thực OTP.' });
    } finally {
      setOtpLoading(false);
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (phone.trim() && !/^\d{10}$/.test(phone.trim())) {
      setMessage({ type: 'error', text: 'Số điện thoại phải gồm đúng 10 chữ số.' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const res = await apiFetch(`/api/components/user/Dashboard/profile/${session.user.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, address })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể cập nhật hồ sơ.');
      if (data.profile) setProfile(data.profile);
      setMessage({ type: 'success', text: 'Cập nhật hồ sơ thành công.' });
    } catch (error) {
      setMessage({ type: 'error', text: error.message || 'Lỗi kết nối máy chủ.' });
    } finally {
      setSaving(false);
    }
  };

  const handlePurgeData = async () => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa số điện thoại, địa chỉ và dữ liệu cá nhân đã lưu? Thao tác này không thể hoàn tác.')) {
      return;
    }
    setPurging(true);
    setMessage(null);
    try {
      const res = await apiFetch(`/api/components/user/Dashboard/profile/${session.user.id}/purge-data`, {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể xóa dữ liệu cá nhân.');
      setPhone('');
      setAddress('');
      setMessage({ type: 'success', text: data.message || 'Dữ liệu cá nhân đã được xóa.' });
      await fetchProfile();
    } catch (error) {
      setMessage({ type: 'error', text: error.message || 'Lỗi khi xóa dữ liệu cá nhân.' });
    } finally {
      setPurging(false);
    }
  };

  return (
    <div className="slot-picker-overlay" style={{ zIndex: 1200 }}>
      <div
        className="slot-picker-dialog"
        style={{ maxWidth: '680px', width: '95%', maxHeight: '92vh', overflowY: 'auto' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 className="slot-picker-title">Hồ sơ cá nhân</h2>
            <p className="slot-picker-description">
              Cập nhật thông tin liên hệ và xác thực địa chỉ email bằng mã OTP.
            </p>
          </div>
          <button className="slot-info-close" onClick={onClose}>✕</button>
        </div>

        {message && (
          <div
            role="status"
            style={{
              padding: '10px 14px',
              borderRadius: '6px',
              marginBottom: '12px',
              background: message.type === 'success' ? '#e8f5e9' : '#ffebee',
              color: message.type === 'success' ? '#2e7d32' : '#c62828',
              fontSize: '13px'
            }}
          >
            {message.text}
          </div>
        )}

        {loading ? (
          <div style={{ padding: '30px', textAlign: 'center' }}>Đang tải thông tin...</div>
        ) : (
          <form onSubmit={handleSave}>
            <div className="mobile-stack-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
              <label>
                Họ và tên
                <input type="text" value={name} onChange={(event) => setName(event.target.value)} required />
              </label>
              <div>
                <label>
                  Email
                  <input
                    type="email"
                    value={profile?.email || session.user.email}
                    disabled
                    style={{ background: '#f5f5f5' }}
                  />
                </label>
                <div style={{ marginTop: '5px', color: profile?.email_verified ? '#059669' : '#d97706', fontSize: '12px' }}>
                  {profile?.email_verified ? 'Email đã xác thực' : 'Email chưa xác thực'}
                </div>
                {!profile?.email_verified && (
                  <div style={{ marginTop: '8px', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                    {!otpSent ? (
                      <button type="button" onClick={handleSendEmailOtp} disabled={otpLoading}>
                        {otpLoading ? 'Đang gửi mã...' : 'Gửi mã OTP'}
                      </button>
                    ) : (
                      <>
                        <input
                          type="text"
                          value={otpCode}
                          onChange={(event) => setOtpCode(event.target.value)}
                          placeholder="Nhập mã OTP"
                          maxLength={6}
                          style={{ width: '120px', padding: '5px 8px', fontSize: '12px', margin: 0 }}
                        />
                        <button type="button" onClick={handleVerifyEmailOtp} disabled={otpLoading}>
                          Xác nhận OTP
                        </button>
                        {devOtpHint && <span style={{ fontSize: '11px', color: '#059669' }}>Mã thử nghiệm: {devOtpHint}</span>}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="mobile-stack-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
              <label>
                Số điện thoại
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={phone}
                  onChange={(event) => setPhone(event.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10 chữ số"
                />
              </label>
              <label>
                Địa chỉ
                <input
                  type="text"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="Quận/Huyện, Tỉnh/Thành phố"
                />
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
              <button type="button" onClick={handlePurgeData} disabled={purging}>
                {purging ? 'Đang xóa...' : 'Xóa dữ liệu cá nhân'}
              </button>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button type="button" className="secondary" onClick={onClose}>Đóng</button>
                <button type="submit" className="primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : 'Lưu hồ sơ'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
