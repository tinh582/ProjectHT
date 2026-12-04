import React, { useState, useEffect, useMemo } from 'react';
import { apiFetch } from '../../lib/api';
import Pagination from '../shared/Pagination';
import { readPage } from '../../lib/pagination';

export default function AdminPayments() {
  const [transactions, setTransactions] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [previewProof, setPreviewProof] = useState(null);
  const pageSize = 25;

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [verifyFilter, setVerifyFilter] = useState('all');

  const [editingTx, setEditingTx] = useState(null);
  const [editTxForm, setEditTxForm] = useState({
    status: 'completed',
    cycle_start: '',
    cycle_end: '',
    confirmed_at: '',
    payment_proof: ''
  });
  const [savingTx, setSavingTx] = useState(false);

  useEffect(() => {
    fetchTransactions();
  }, [page]);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 4500);
  };

  const fetchTransactions = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiFetch(`/api/components/staff/StaffSupport?page=${page}&pageSize=${pageSize}`);
      if (response.ok) {
        const data = readPage(await response.json(), page, pageSize);
        setTransactions(data.items);
        setTotal(data.total);
        if (page > 1 && data.items.length === 0) setPage(page - 1);
      } else {
        const errData = await response.json().catch(() => ({}));
        setError(errData.error || 'Không thể tải danh sách giao dịch thanh toán.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const filteredTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (verifyFilter === 'ai' && !t.auto_verified) return false;
      if (verifyFilter === 'manual' && t.auto_verified) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          String(t.id || '').toLowerCase().includes(q) ||
          (t.profiles?.name || '').toLowerCase().includes(q) ||
          (t.profiles?.email || '').toLowerCase().includes(q) ||
          (t.plan_name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [transactions, statusFilter, verifyFilter, searchQuery]);

  const summary = useMemo(() => {
    const pending = transactions.filter((t) => t.status === 'pending').length;
    const completed = transactions.filter((t) => t.status === 'completed').length;
    const completedAmount = transactions
      .filter((t) => t.status === 'completed')
      .reduce((sum, t) => sum + Number(t.amount || 0), 0);
    return { pending, completed, completedAmount };
  }, [transactions]);

    const handleUpdateStatus = async (tx, status) => {
      const id = typeof tx === 'object' ? tx.id : tx;
      const amountLabel =
        typeof tx === 'object' && tx.amount !== undefined
          ? `${Number(tx.amount || 0).toLocaleString('vi-VN')} đ`
          : '';
      let reason = '';
      if (status === 'rejected') {
        const input = window.prompt(
          'Nhập lý do từ chối giao dịch thanh toán (sẽ gửi thông báo tới khách hàng):',
        'Số tiền chuyển khoản không khớp hoặc chưa nhận được tiền.'
        );
        if (input === null) return;
        reason = input.trim();
      } else if (
        !window.confirm(
          status === 'completed'
              ? `Xác nhận ĐÚNG SỐ TIỀN ${amountLabel} đã thực nhận và kích hoạt chu kỳ gói thuê cho khách hàng?`
              : `Xác nhận hoàn tiền giao dịch (${amountLabel}) này?`
        )
      ) {
        return;
      }

      const response = await apiFetch(`/api/components/staff/StaffSupport/${id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, reason })
      });
      if (response.ok) {
        showToast(
          status === 'completed'
              ? '✓ Quản trị viên đã xác nhận ĐÚNG SỐ TIỀN và kích hoạt gói cước thành công!'
              : status === 'rejected'
                ? '✕ Đã từ chối giao dịch và thông báo lý do cho khách hàng.'
                : '↩ Đã chuyển trạng thái giao dịch sang Hoàn tiền.'
      );
        fetchTransactions();
      } else {
        const errData = await response.json().catch(() => ({}));
        setError(errData.error || 'Không thể cập nhật trạng thái giao dịch.');
      }
    };

    const toDateInputVal = (isoStr) => {
      if (!isoStr) return '';
      try {
        return new Date(isoStr).toISOString().slice(0, 16);
      } catch {
        return '';
      }
    };

    const openEditTxModal = (t) => {
      const now = new Date();
      const plus30 = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
      setEditingTx(t);
      setEditTxForm({
        status: t.status || 'completed',
        cycle_start: toDateInputVal(t.cycle_start || now.toISOString()),
        cycle_end: toDateInputVal(t.cycle_end || plus30.toISOString()),
        confirmed_at: toDateInputVal(t.confirmed_at || now.toISOString()),
        payment_proof: t.payment_proof || ''
      });
    };

    const handleSaveTxDetails = async (e) => {
      e.preventDefault();
      if (!editingTx) return;
      setSavingTx(true);
      try {
        const response = await apiFetch(`/api/components/staff/StaffSupport/${editingTx.id}/details`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: editTxForm.status,
            cycle_start: editTxForm.cycle_start ? new Date(editTxForm.cycle_start).toISOString() : null,
            cycle_end: editTxForm.cycle_end ? new Date(editTxForm.cycle_end).toISOString() : null,
            confirmed_at: editTxForm.confirmed_at ? new Date(editTxForm.confirmed_at).toISOString() : null,
            payment_proof: editTxForm.payment_proof || null
          })
        });
        if (response.ok) {
          setEditingTx(null);
          showToast('✓ Đã cập nhật thông tin chu kỳ thuê và chứng từ giao dịch!');
          fetchTransactions();
        }
      } finally {
        setSavingTx(false);
      }
    };

    return (
      <div>
        <div className="page-heading">
          <div>
            <p className="eyebrow">ADMINISTRATION • AMOUNT VERIFICATION & FINAL APPROVAL</p>
            <h1>Đối soát Số tiền & Duyệt Thanh toán (Admin)<span>.</span></h1>
          </div>
          <button className="secondary" onClick={fetchTransactions} disabled={loading}>
            {loading ? 'Đang tải...' : '↻ Làm mới giao dịch'}
          </button>
        </div>

        {/* KPI Summary Cards */}
        <div className="users-kpi-grid">
          <div className="panel users-kpi-card">
            <div className="users-kpi-label">TỔNG GIAO DỊCH</div>
            <div className="users-kpi-val">{total}</div>
            <div className="users-kpi-desc">Toàn bộ yêu cầu thanh toán của khách hàng</div>
          </div>
          <div className="panel users-kpi-card">
            <div className="users-kpi-label">CHỜ ADMIN ĐỐI SOÁT SỐ TIỀN</div>
            <div className="users-kpi-val is-warning">{summary.pending}</div>
            <div className="users-kpi-desc">Nhân viên duyệt sơ bộ → Admin kiểm tra đúng số tiền & kích hoạt</div>
          </div>
          <div className="panel users-kpi-card">
            <div className="users-kpi-label">ĐÃ XÁC NHẬN THÀNH CÔNG</div>
            <div className="users-kpi-val is-success">{summary.completed}</div>
            <div className="users-kpi-desc">Đã kích hoạt chu kỳ đỗ cố định</div>
          </div>
          <div className="panel users-kpi-card">
            <div className="users-kpi-label">TỔNG TIỀN ĐÃ DUYỆT (TRANG NÀY)</div>
            <div className="users-kpi-val is-info">{summary.completedAmount.toLocaleString('vi-VN')} đ</div>
            <div className="users-kpi-desc">Đồng bộ tức thì với Báo cáo doanh thu</div>
          </div>
        </div>

        <div className="records-panel">
          {error && <p className="error" role="alert">{error}</p>}
          {toastMsg && <div className="users-toast">{toastMsg}</div>}

          <div className="support-filter-bar">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="🔍 Tìm kiếm theo Tên khách hàng, Email, Mã giao dịch, Gói cước..."
              className="support-filter-input"
            />
            <div className="support-filter-selects">
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">Tất cả trạng thái</option>
                <option value="pending">⏳ Chờ kiểm tra (Pending)</option>
                <option value="completed">✓ Thành công (Completed)</option>
                <option value="rejected">✕ Đã từ chối (Rejected)</option>
                <option value="refunded">↩ Đã hoàn tiền (Refunded)</option>
              </select>
              <select value={verifyFilter} onChange={(e) => setVerifyFilter(e.target.value)}>
                <option value="all">Tất cả hình thức duyệt</option>
                <option value="manual">👤 Kiểm tra thủ công</option>
                <option value="ai">✓ Đối soát nhanh theo quy tắc</option>
              </select>
            </div>
          </div>

          <div className="support-table-scroll">
            <table className="records-table">
              <thead>
                <tr className="records-heading">
                  <th className="records-cell">STT</th>
                  <th className="records-cell">Mã giao dịch</th>
                  <th className="records-cell">Khách hàng</th>
                  <th className="records-cell">Gói cước</th>
                  <th className="records-cell">Số tiền</th>
                  <th className="records-cell">Thời gian tạo</th>
                  <th className="records-cell">Chu kỳ thuê & Ngày duyệt</th>
                  <th className="records-cell">Chứng từ</th>
                  <th className="records-cell">Trạng thái</th>
                  <th className="support-actions-heading">Kiểm tra Thủ công (Admin)</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan="10" className="records-empty">
                      Không có giao dịch nào khớp với bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((t, idx) => (
                    <tr key={t.id} className="records-row">
                      <td className="records-cell support-col-stt">{(page - 1) * pageSize + idx + 1}</td>
                      <td className="records-cell">
                        <code className="support-tx-code">#{String(t.id).slice(0, 8)}</code>
                      </td>
                      <td className="records-cell">
                        <div className="support-customer-name">{t.profiles?.name || 'Khách hàng'}</div>
                        <div className="support-customer-email">{t.profiles?.email || '—'}</div>
                      </td>
                      <td className="records-cell support-plan-cell">{t.plan_name}</td>
                      <td className="support-amount support-amount-highlight">
                        {Number(t.amount || 0).toLocaleString('vi-VN')} đ
                      </td>
                      <td className="records-cell support-date-cell">
                        {t.created_at ? new Date(t.created_at).toLocaleString('vi-VN') : '—'}
                      </td>
                      <td className="records-cell support-cycle-cell">
                        {t.cycle_start ? (
                          <div>
                            <div><b>Bắt đầu:</b> {new Date(t.cycle_start).toLocaleDateString('vi-VN')}</div>
                            <div><b>Kết thúc:</b> {t.cycle_end ? new Date(t.cycle_end).toLocaleDateString('vi-VN') : '—'}</div>
                            {t.confirmed_at && (
                              <div className="support-cycle-confirmed">
                                ✓ Duyệt: {new Date(t.confirmed_at).toLocaleString('vi-VN')}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="support-cycle-empty">Chờ duyệt kích hoạt</span>
                        )}
                      </td>
                      <td className="records-cell">
                        {t.payment_proof ? (
                          <button
                            type="button"
                            onClick={() => setPreviewProof(t.payment_proof)}
                            className="support-proof-btn"
                            title="Nhấn để xem ảnh biên lai chuyển khoản"
                          >
                            <img src={t.payment_proof} alt="Biên lai" className="support-proof-thumb" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="text-button support-proof-attach-btn"
                            onClick={() => openEditTxModal(t)}
                          >
                            ＋ Đính kèm ảnh
                          </button>
                        )}
                      </td>
                      <td className="records-cell">
                        <span
                          className={`support-status ${t.status === 'completed'
                              ? 'is-completed'
                              : t.status === 'refunded'
                                ? 'is-refunded'
                                : t.status === 'rejected'
                                  ? 'is-rejected'
                                  : 'is-pending'
                            }`}
                        >
                          {t.status === 'completed'
                              ? 'Đã duyệt đúng tiền'
                              : t.status === 'rejected'
                                ? 'Đã từ chối'
                                : t.status === 'refunded'
                                  ? 'Đã hoàn tiền'
                          : String(t.verified_by || '').startsWith('STAFF_REVIEWED:')
                          ? '✓ NV đã duyệt sơ bộ (Chờ Admin duyệt tiền)'
                          : 'Chờ Admin đối soát tiền'}
                        </span>
                        {String(t.verified_by || '').startsWith('STAFF_REVIEWED:') && (
                          <div style={{ fontSize: '11px', color: '#0369a1', marginTop: '3px', fontWeight: 600 }}>
                            NV kiểm tra: {String(t.verified_by).replace('STAFF_REVIEWED:', '')}
                          </div>
                        )}
                      </td>
                      <td className="support-actions">
                        <div className="support-action-btns">
                          {t.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                className="primary support-confirm-button"
                                onClick={() => handleUpdateStatus(t, 'completed')}
                              >
                                💰 Duyệt đúng số tiền
                              </button>
                              <button
                                type="button"
                                className="secondary support-btn-reject"
                                onClick={() => handleUpdateStatus(t, 'rejected')}
                              >
                                ✕ Từ chối
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className="secondary support-btn-cycle"
                            onClick={() => openEditTxModal(t)}
                          >
                            ✏️ Chu kỳ / Ảnh
                          </button>
                          {t.status === 'completed' && (
                            <button
                              type="button"
                              className="secondary support-refund-button"
                              onClick={() => handleUpdateStatus(t, 'refunded')}
                            >
                              ↩ Hoàn tiền
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={pageSize} total={total} onChange={setPage} />
        </div>

        {/* Edit Transaction Cycle & Proof Modal */}
        {editingTx && (
          <div className="dialog-overlay" onClick={() => !savingTx && setEditingTx(null)}>
            <div className="dialog-content" style={{ maxWidth: '520px', width: '95%' }} onClick={(e) => e.stopPropagation()}>
              <div className="users-dialog-header">
                <h3 className="users-dialog-title">✏️ Điều chỉnh Chu kỳ & Chứng từ #{String(editingTx.id).slice(0, 8)}</h3>
                <button className="slot-info-close" onClick={() => setEditingTx(null)}>✕</button>
              </div>
              <form onSubmit={handleSaveTxDetails} style={{ display: 'grid', gap: '10px' }}>
                <label>
                  Trạng thái giao dịch
                  <select
                    value={editTxForm.status}
                    onChange={(e) => setEditTxForm((f) => ({ ...f, status: e.target.value }))}
                  >
                    <option value="pending">Chờ kiểm tra (Pending)</option>
                    <option value="completed">Thành công (Completed)</option>
                    <option value="rejected">Đã từ chối (Rejected)</option>
                    <option value="refunded">Đã hoàn tiền (Refunded)</option>
                  </select>
                </label>
                <div className="mobile-stack-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <label>
                    Ngày bắt đầu chu kỳ
                    <input
                      type="datetime-local"
                      value={editTxForm.cycle_start}
                      onChange={(e) => setEditTxForm((f) => ({ ...f, cycle_start: e.target.value }))}
                    />
                  </label>
                  <label>
                    Ngày kết thúc chu kỳ
                    <input
                      type="datetime-local"
                      value={editTxForm.cycle_end}
                      onChange={(e) => setEditTxForm((f) => ({ ...f, cycle_end: e.target.value }))}
                    />
                  </label>
                </div>
                <div className="users-dialog-actions" style={{ marginTop: '8px' }}>
                  <button type="button" className="secondary" onClick={() => setEditingTx(null)}>Hủy</button>
                  <button type="submit" className="primary" disabled={savingTx}>
                    {savingTx ? 'Đang lưu...' : '💾 Lưu thay đổi'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Proof Image Lightbox */}
        {previewProof && (
          <div className="dialog-overlay" onClick={() => setPreviewProof(null)}>
            <div className="dialog-content" style={{ maxWidth: '520px', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
              <h3 className="users-dialog-title">🧾 Ảnh biên lai chuyển khoản</h3>
              <img src={previewProof} alt="Biên lai thanh toán" style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: '8px' }} />
              <div className="users-dialog-actions" style={{ marginTop: '12px' }}>
                <button type="button" className="primary" onClick={() => setPreviewProof(null)}>Đóng</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
