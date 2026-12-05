import React, { useState } from 'react';
import { apiFetch } from '../lib/api';

export default function ChangePasswordModal({ onClose }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (newPassword.length < 8) {
      setError('Mật khẩu mới phải có ít nhất 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch('/api/components/Login/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      setSuccess(res.message || '✓ Đổi mật khẩu thành công!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err.message || 'Không thể đổi mật khẩu.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="dialog-content" style={{ maxWidth: '420px' }} onClick={(e) => e.stopPropagation()}>
        <div className="parking-history-header" style={{ marginBottom: '12px' }}>
          <h3 className="users-dialog-title" style={{ margin: 0 }}>Đổi mật khẩu</h3>
          <button type="button" className="slot-info-close" onClick={onClose}>✕</button>
        </div>

        <form onSubmit={handleSubmit} className="stack">
          <label className="field">
            <span>Mật khẩu hiện tại</span>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Nhập mật khẩu hiện tại"
              required
            />
          </label>
          <label className="field">
            <span>Mật khẩu mới (tối thiểu 8 ký tự)</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Nhập mật khẩu mới"
              required
            />
          </label>
          <label className="field">
            <span>Xác nhận mật khẩu mới</span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              required
            />
          </label>

          {error && <p className="error-text" style={{ margin: 0 }}>{error}</p>}
          {success && <p style={{ margin: 0, color: '#15803d', fontWeight: 600 }}>{success}</p>}

          <div className="dialog-actions" style={{ marginTop: '8px' }}>
            <button type="button" className="secondary-button" onClick={onClose}>Đóng</button>
            <button type="submit" className="primary-button" disabled={loading}>
              {loading ? 'Đang lưu...' : 'Cập nhật mật khẩu'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
