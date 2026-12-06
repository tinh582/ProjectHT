import VehicleCard from './VehicleCard';
import NotificationMenu from './NotificationMenu';
import { apiFetch, clearSession } from '../../lib/api';
import React, { useState, useEffect, useMemo } from 'react';
import ChangePasswordModal from '../ChangePasswordModal';
import VehicleDialog from './VehicleDialog';
import UserPayment from './UserPayment';
import UserSlotPicker from './UserSlotPicker';
import ParkingHistoryDialog from './ParkingHistoryDialog';
import UserProfileDialog from './UserProfileDialog';
import ActivationPricing from './ActivationPricing';
import UserSupportCenter from './UserSupportCenter';
import {
  classifyUserNotificationTab,
  computeUserTabBadges,
  getTicketReplyKey,
  loadSeenSet,
  saveSeenSet
} from '../../lib/tabNotifications';

export default function Dashboard({ session, onBackToLanding }) {
  const [vehicles, setVehicles] = useState([]);
  const [activeVehicleIds, setActiveVehicleIds] = useState([]);
  const [sessionsByVehicle, setSessionsByVehicle] = useState({});
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [vehicleToEdit, setVehicleToEdit] = useState(null);
  const [slotPickerVehicle, setSlotPickerVehicle] = useState(null);
  const [historyVehicle, setHistoryVehicle] = useState(null);
  const [showProfileDialog, setShowProfileDialog] = useState(false);
  const [supportPrefill, setSupportPrefill] = useState(null);

  // All user parking history
  const [allSessions, setAllSessions] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyZoomImg, setHistoryZoomImg] = useState(null);

  const notifStorageKey = `ht_seen_notifs_${session?.user?.id || 'guest'}`;
  const replyStorageKey = `ht_seen_replies_${session?.user?.id || 'guest'}`;
  const tabStorageKey = `ht_tab_user_${session?.user?.id || 'guest'}`;
  const allowedTabs = ['vehicles', 'history', 'payment', 'support'];
  const [notifications, setNotifications] = useState([]);
  const [supportTickets, setSupportTickets] = useState([]);
  const [seenNotifIds, setSeenNotifIds] = useState(() => loadSeenSet(notifStorageKey));
  const [seenTicketReplies, setSeenTicketReplies] = useState(() => loadSeenSet(replyStorageKey));
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const saved = sessionStorage.getItem(tabStorageKey);
      return saved && allowedTabs.includes(saved) ? saved : 'vehicles';
    } catch {
      return 'vehicles';
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(tabStorageKey, activeTab);
    } catch {
      // Ignore storage access errors
    }
  }, [activeTab, tabStorageKey]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [hasActivePlan, setHasActivePlan] = useState(false);
  const [checkingSub, setCheckingSub] = useState(true);
  const [lockNotice, setLockNotice] = useState(null);

  const parkedVehicleIds = new Set(activeVehicleIds);

  const markNotificationsRead = async (idsToMark = null) => {
    const targetIds = Array.isArray(idsToMark)
      ? idsToMark.filter(Boolean).map(String)
      : notifications.filter((n) => n?.id && !n.is_read).map((n) => String(n.id));

    if (targetIds.length === 0) return;

    setSeenNotifIds((prev) => {
      const next = new Set(prev);
      targetIds.forEach((id) => next.add(id));
      saveSeenSet(notifStorageKey, next);
      return next;
    });

    const idSet = new Set(targetIds);
    setNotifications((prev) =>
      prev.map((n) => (idSet.has(String(n?.id)) ? { ...n, is_read: true } : n))
    );

    if (session?.user?.id) {
      try {
        await apiFetch(`/api/components/user/Dashboard/notifications/${session.user.id}/read-all`, {
          method: 'PUT',
          body: JSON.stringify(Array.isArray(idsToMark) ? { ids: targetIds } : {})
        });
      } catch {
        // Ignore network failure since localStorage already persisted seen state
      }
    }
  };

  useEffect(() => {
    checkSubscription();
    fetchNotifications();
    fetchSupportTickets();
    const timer = setInterval(() => {
      fetchNotifications();
      fetchSupportTickets();
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  // Automatically mark notifications belonging to the currently active tab as seen
  useEffect(() => {
    const unreadInActiveTab = notifications
      .filter((n) => n?.id && !n.is_read && !seenNotifIds.has(String(n.id)) && classifyUserNotificationTab(n) === activeTab)
      .map((n) => String(n.id));

    if (unreadInActiveTab.length > 0) {
      markNotificationsRead(unreadInActiveTab);
    }

    if (activeTab === 'support' && supportTickets.length > 0) {
      const newReplyKeys = supportTickets
        .map((t) => getTicketReplyKey(t))
        .filter((k) => k && !seenTicketReplies.has(k));
      if (newReplyKeys.length > 0) {
        setSeenTicketReplies((prev) => {
          const next = new Set(prev);
          newReplyKeys.forEach((k) => next.add(k));
          saveSeenSet(replyStorageKey, next);
          return next;
        });
      }
    }
  }, [activeTab, notifications, supportTickets]);

  const fetchSupportTickets = async () => {
    try {
      const res = await apiFetch(`/api/components/user/Dashboard/support-tickets/${session.user.id}`);
      if (res.ok) {
        const data = await res.json();
        setSupportTickets(Array.isArray(data) ? data : []);
      }
    } catch {
      // Optional support tickets check
    }
  };

  const tabBadges = useMemo(
    () =>
      computeUserTabBadges({
        notifications,
        supportTickets,
        seenNotifIds,
        seenTicketReplies
      }),
    [notifications, supportTickets, seenNotifIds, seenTicketReplies]
  );

  const checkSubscription = async () => {
    try {
      const response = await apiFetch(`/api/components/user/UserPayment/subscription/${session.user.id}`);
      if (response.ok) {
        const data = await response.json();
        const active = Boolean(data?.isActive);
        setHasActivePlan(active);
        setCheckingSub(false);
        if (active) {
          fetchVehicles();
        } else {
          setActiveTab('payment');
        }
      } else {
        setHasActivePlan(false);
        setCheckingSub(false);
        setActiveTab('payment');
      }
    } catch (err) {
      console.error('Failed checking subscription:', err);
      setCheckingSub(false);
      setHasActivePlan(false);
      setActiveTab('payment');
    }
  };

  const fetchNotifications = async () => {
    const response = await apiFetch(`/api/components/user/Dashboard/notifications/${session.user.id}`);
    if (response.ok) {
      const data = await response.json();
      setNotifications(data);
    }
  };

  const fetchVehicles = async () => {
    const response = await apiFetch(`/api/components/user/Dashboard/vehicles/${session.user.id}?withSessions=true`);
    if (response.ok) {
      const data = await response.json();
      setVehicles(data.vehicles || []);
      setActiveVehicleIds(data.activeVehicleIds || []);
      setSessionsByVehicle(data.sessionsByVehicle || {});
    }
  };

  const fetchAllSessions = async () => {
    setLoadingHistory(true);
    try {
      const response = await apiFetch(`/api/components/user/Dashboard/sessions/${session.user.id}`);
      if (response.ok) {
        const data = await response.json();
        setAllSessions(data || []);
      }
    } catch (err) {
      console.error('Failed fetching parking history:', err);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleLogout = async () => {
    clearSession();
    try {
      sessionStorage.removeItem(tabStorageKey);
    } catch {
      // Ignore storage access errors
    }
    window.location.reload();
  };

  const handleDelete = async (id) => {
    if (!hasActivePlan) {
      alert('Bạn cần có gói cước còn hiệu lực để thực hiện thao tác này.');
      return;
    }
    if (window.confirm('Bạn có chắc chắn muốn xóa phương tiện này?')) {
      const response = await apiFetch(`/api/components/user/Dashboard/vehicles/${id}`, { method: 'DELETE' });
      if (response.ok) {
        fetchVehicles();
      } else {
        alert('Lỗi khi xóa phương tiện');
      }
    }
  };

  const openAddDialog = () => {
    if (!hasActivePlan) {
      setLockNotice('Bạn cần mua gói cước đỗ xe trước khi có thể thêm phương tiện.');
      setActiveTab('payment');
      return;
    }
    setVehicleToEdit(null);
    setIsDialogOpen(true);
  };

  const openEditDialog = (vehicle) => {
    if (!hasActivePlan) {
      setLockNotice('Gói cước của bạn đã hết hạn. Vui lòng thanh toán gia hạn trước khi chỉnh sửa phương tiện.');
      setActiveTab('payment');
      return;
    }
    setVehicleToEdit(vehicle);
    setIsDialogOpen(true);
  };

  const handleOpenSupportWithPrefill = (context) => {
    setSupportPrefill(context);
    setActiveTab('support');
  };

  const handleTabClick = (tab) => {
    setMobileNavOpen(false);
    if ((tab === 'vehicles' || tab === 'history') && !hasActivePlan) {
      setLockNotice('Khách hàng mới cần thanh toán gói cước trước khi truy cập vào dịch vụ phương tiện và lịch sử đỗ xe.');
      setActiveTab('payment');
      setTimeout(() => setLockNotice(null), 6000);
      return;
    }
    setLockNotice(null);
    setActiveTab(tab);

    // Mark notifications routed to this tab as read & persist in localStorage + DB
    const tabNotifIds = notifications
      .filter((n) => n?.id && classifyUserNotificationTab(n) === tab)
      .map((n) => String(n.id));
    if (tabNotifIds.length > 0) {
      markNotificationsRead(tabNotifIds);
    }

    if (tab === 'support') {
      setSeenTicketReplies((prev) => {
        const next = new Set(prev);
        supportTickets.forEach((t) => {
          const replyKey = getTicketReplyKey(t);
          if (replyKey) next.add(replyKey);
        });
        saveSeenSet(replyStorageKey, next);
        return next;
      });
    }

    if (tab === 'history') {
      fetchAllSessions();
    }
  };

  const formatDateTime = (ts) => {
    if (!ts) return '-';
    try {
      const d = new Date(ts);
      return (
        d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) +
        ' ' +
        d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
      );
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

  return checkingSub ? (
    <div className="app-loading">Đang kiểm tra trạng thái kích hoạt gói cước...</div>
  ) : !hasActivePlan ? (
    <ActivationPricing
      session={session}
      onBackToLanding={onBackToLanding}
      onUnlocked={() => {
        setHasActivePlan(true);
        fetchVehicles();
        setActiveTab('vehicles');
      }}
      onLogout={handleLogout}
    />
  ) : (
    <div id="workspace" className="has-mobile-bottom-nav">
      {mobileNavOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside className={mobileNavOpen ? 'is-mobile-open' : ''}>
        <div className="sidebar-brand-row">
          <a
            className="logo"
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setMobileNavOpen(false);
              onBackToLanding?.();
            }}
          >
            HT<span> PARKING</span>
          </a>
          <button
            type="button"
            className="mobile-drawer-close"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Đóng menu"
          >
            ✕
          </button>
        </div>
        <p className="nav-label">KHÔNG GIAN CỦA BẠN</p>
        <div
          className={`nav-item ${activeTab === 'vehicles' ? 'active' : ''} ${!hasActivePlan ? 'is-nav-locked' : ''}`}
          onClick={() => handleTabClick('vehicles')}
          title={!hasActivePlan ? 'Yêu cầu thanh toán gói cước để mở khóa' : ''}
        >
          <span>{hasActivePlan ? '▣' : '🔒'}</span>
          <span>Phương tiện của tôi</span>
          {!hasActivePlan ? (
            <span className="nav-lock-badge">Khóa</span>
          ) : (
            tabBadges.vehicles > 0 && <span className="nav-tab-badge">{tabBadges.vehicles}</span>
          )}
        </div>
        <div
          className={`nav-item ${activeTab === 'history' ? 'active' : ''} ${!hasActivePlan ? 'is-nav-locked' : ''}`}
          onClick={() => handleTabClick('history')}
          title={!hasActivePlan ? 'Yêu cầu thanh toán gói cước để mở khóa' : ''}
        >
          <span>{hasActivePlan ? '🕒' : '🔒'}</span>
          <span>Lịch sử ra / vào</span>
          {!hasActivePlan ? (
            <span className="nav-lock-badge">Khóa</span>
          ) : (
            tabBadges.history > 0 && <span className="nav-tab-badge">{tabBadges.history}</span>
          )}
        </div>
        <div
          className={`nav-item ${activeTab === 'payment' ? 'active' : ''}`}
          onClick={() => handleTabClick('payment')}
        >
          <span>💳</span> <span>Gia hạn & Ưu đãi cố định</span>
          {tabBadges.payment > 0 && <span className="nav-tab-badge">{tabBadges.payment}</span>}
        </div>
        <div
          className={`nav-item ${activeTab === 'support' ? 'active' : ''}`}
          onClick={() => handleTabClick('support')}
        >
          <span>💬</span> <span>Ý kiến phản hồi & Góp ý</span>
          {tabBadges.support > 0 && <span className="nav-tab-badge">{tabBadges.support}</span>}
        </div>

        <div style={{ marginTop: 'auto', paddingTop: '16px', borderTop: '1px solid #e2e8f0' }}>
          <div
            className="nav-item"
            onClick={onBackToLanding}
            style={{ cursor: 'pointer', color: '#10b981', fontWeight: 600 }}
          >
            <span>🏠</span> <span>Về Trang chủ</span>
          </div>
        </div>
      </aside>

      <div className="main">
        <header>
          <div className="header-left-mobile">
            <button
              type="button"
              className="mobile-menu-toggle"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Mở menu điều hướng"
            >
              ☰
            </button>
            <span className="header-breadcrumb">
              <span className="header-portal-label">Cổng khách hàng </span>
              <b>
                /{' '}
                {activeTab === 'vehicles'
                  ? 'Phương tiện'
                  : activeTab === 'history'
                    ? 'Lịch sử ra/vào'
                    : activeTab === 'support'
                      ? 'Hỗ trợ'
                      : 'Gia hạn gói'}
              </b>
            </span>
          </div>
          <div className="header-actions-bar">
            <button
              className="text-button header-profile-btn"
              onClick={() => setShowProfileDialog(true)}
              style={{ fontWeight: 600, color: '#10b981', display: 'flex', alignItems: 'center', gap: '4px' }}
              title="Cập nhật thông tin hồ sơ cá nhân"
            >
              <span>👤</span>
              <span className="header-btn-label">Hồ sơ cá nhân</span>
            </button>
            <button
              className="text-button header-home-btn"
              onClick={onBackToLanding}
              style={{ fontWeight: 600, color: '#0f172a' }}
              title="Quay lại Trang chủ"
            >
              <span>🏠</span>
              <span className="header-btn-label"> Về Trang chủ</span>
            </button>
            <NotificationMenu
              notifications={notifications}
              seenNotifIds={seenNotifIds}
              onMarkAllRead={() => markNotificationsRead(null)}
              onReplyNotification={handleOpenSupportWithPrefill}
            />
            <span id="user-name">{session.user.email}</span>
            <button type="button" className="text-button" onClick={() => setShowChangePassword(true)}>
              Đổi mật khẩu
            </button>
            <button id="logout" className="text-button" onClick={handleLogout}>
              Đăng xuất
            </button>
          </div>
        </header>

        <main>
          {lockNotice && (
            <div className="dashboard-gate-alert">
              <span>🔒</span>
              <p>{lockNotice}</p>
              <button type="button" onClick={() => setLockNotice(null)}>
                ✕
              </button>
            </div>
          )}

          {activeTab === 'vehicles' &&
            (hasActivePlan ? (
              <div>
                <div className="page-heading">
                  <div>
                    <p className="eyebrow">QUẢN LÝ PHƯƠNG TIỆN</p>
                    <h1>
                      Phương tiện của tôi<span>.</span>
                    </h1>
                  </div>
                  <button className="primary" onClick={openAddDialog}>
                    ＋ Thêm phương tiện
                  </button>
                </div>

                <div className="vehicle-grid">
                  {vehicles.map((vehicle) => {
                    const vehicleSessions = sessionsByVehicle[vehicle.id] || [];
                    const activeSession = vehicleSessions.find((s) => s.status === 'active') || null;
                    const latestSession = vehicleSessions[0] || null;

                    return (
                      <VehicleCard
                        key={vehicle.id}
                        vehicle={vehicle}
                        isParked={parkedVehicleIds.has(vehicle.id)}
                        sessionInfo={{ active: activeSession, latest: latestSession, totalCount: vehicleSessions.length }}
                        onSelectSlot={setSlotPickerVehicle}
                        onEdit={openEditDialog}
                        onDelete={handleDelete}
                        onViewHistory={() => setHistoryVehicle(vehicle)}
                        onReportIssue={handleOpenSupportWithPrefill}
                      />
                    );
                  })}
                </div>

                {isDialogOpen && (
                  <VehicleDialog
                    userId={session.user.id}
                    onClose={() => setIsDialogOpen(false)}
                    onSaved={fetchVehicles}
                    vehicleToEdit={vehicleToEdit}
                  />
                )}

                {slotPickerVehicle && (
                  <UserSlotPicker
                    vehicle={slotPickerVehicle}
                    onClose={() => setSlotPickerVehicle(null)}
                    onSaved={fetchVehicles}
                  />
                )}

                {historyVehicle && (
                  <ParkingHistoryDialog
                    vehicle={historyVehicle}
                    sessions={sessionsByVehicle[historyVehicle.id] || []}
                    onClose={() => setHistoryVehicle(null)}
                  />
                )}
              </div>
            ) : (
              <div className="gated-service-box">
                <span className="gated-lock-icon">🔒</span>
                <h2>Dịch vụ chưa được kích hoạt</h2>
                <p>
                  Khách hàng cần thanh toán một gói cước đỗ xe để kích hoạt tài khoản trước khi có thể quản lý phương
                  tiện hoặc chọn vị trí đỗ.
                </p>
                <button className="primary" onClick={() => setActiveTab('payment')}>
                  Đi đến Gia hạn & Đổi gói
                </button>
              </div>
            ))}

          {activeTab === 'history' &&
            (hasActivePlan ? (
              <div>
                <div className="page-heading">
                  <div>
                    <p className="eyebrow">NHẬT KÝ BÃI ĐỖ</p>
                    <h1>
                      Lịch sử xe ra & vào bãi<span>.</span>
                    </h1>
                  </div>
                  <button className="secondary" onClick={fetchAllSessions} disabled={loadingHistory}>
                    {loadingHistory ? 'Đang tải...' : '🔄 Làm mới'}
                  </button>
                </div>

                <div className="panel">
                  <p className="users-description">
                    Theo dõi thời gian bắt đầu vào đỗ và rời khỏi bãi xe của tất cả các phương tiện thuộc sở hữu của
                    bạn.
                  </p>

                  {loadingHistory ? (
                    <div style={{ padding: '30px', textAlign: 'center', color: '#64748b' }}>Đang tải lịch sử...</div>
                  ) : allSessions.length === 0 ? (
                    <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>
                      <span style={{ fontSize: '32px', display: 'block', marginBottom: '8px' }}>🚗</span>
                      Chưa có phiên ra/vào nào được ghi nhận cho các xe của bạn.
                    </div>
                  ) : (
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Phương tiện</th>
                          <th>Biển số</th>
                          <th>Loại xe</th>
                          <th>Thời gian vào bãi</th>
                          <th>Thời gian ra bãi</th>
                          <th>Thời lượng đỗ</th>
                          <th>Ảnh biển số (Vào / Ra)</th>
                          <th>Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody>
                        {allSessions.map((s) => {
                          const isActive = s.status === 'active';
                          return (
                            <tr key={s.id}>
                              <td>
                                <strong>
                                  {s.vehicle?.brand} {s.vehicle?.model}
                                </strong>
                              </td>
                              <td>
                                <span className="plate">{s.vehicle?.plate || '-'}</span>
                              </td>
                              <td>{s.vehicle?.type || '-'}</td>
                              <td>
                                <strong className="history-time-text">{formatDateTime(s.entry_time)}</strong>
                              </td>
                              <td>
                                {isActive ? (
                                  <span className="history-ongoing">Đang trong bãi</span>
                                ) : (
                                  <strong className="history-time-text">{formatDateTime(s.exit_time)}</strong>
                                )}
                              </td>
                              <td>
                                <span className="history-duration">{calculateDuration(s.entry_time, s.exit_time)}</span>
                              </td>
                              <td>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                  {s.entry_image && (
                                    <button
                                      type="button"
                                      onClick={() => setHistoryZoomImg({ src: s.entry_image, label: `Ảnh vào bãi • ${s.vehicle?.plate || ''}` })}
                                      style={{ padding: 0, background: 'transparent', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden', cursor: 'pointer' }}
                                      title="Phóng to ảnh vào bãi"
                                    >
                                      <img src={s.entry_image} alt="Ảnh vào" style={{ width: '50px', height: '32px', objectFit: 'cover', display: 'block' }} />
                                    </button>
                                  )}
                                  {s.exit_image && (
                                    <button
                                      type="button"
                                      onClick={() => setHistoryZoomImg({ src: s.exit_image, label: `Ảnh ra bãi • ${s.vehicle?.plate || ''}` })}
                                      style={{ padding: 0, background: 'transparent', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden', cursor: 'pointer' }}
                                      title="Phóng to ảnh ra bãi"
                                    >
                                      <img src={s.exit_image} alt="Ảnh ra" style={{ width: '50px', height: '32px', objectFit: 'cover', display: 'block' }} />
                                    </button>
                                  )}
                                  {!s.entry_image && !s.exit_image && (
                                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>—</span>
                                  )}
                                </div>
                              </td>
                              <td>
                                {isActive ? (
                                  <span className="history-badge-active">
                                    <span className="parked-pulse-dot"></span> Đang đỗ
                                  </span>
                                ) : (
                                  <span className="history-badge-completed">Đã rời bãi</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            ) : (
              <div className="gated-service-box">
                <span className="gated-lock-icon">🔒</span>
                <h2>Dịch vụ chưa được kích hoạt</h2>
                <p>
                  Khách hàng cần thanh toán một gói cước đỗ xe để kích hoạt tài khoản trước khi có thể xem lịch sử đỗ
                  xe.
                </p>
                <button className="primary" onClick={() => setActiveTab('payment')}>
                  Đi đến Gia hạn & Đổi gói
                </button>
              </div>
            ))}

          {activeTab === 'payment' && (
            <UserPayment
              session={session}
              fetchNotifications={fetchNotifications}
              onSubscriptionChange={(data) => {
                const active = Boolean(data?.isActive);
                if (active !== hasActivePlan) {
                  setHasActivePlan(active);
                  setCheckingSub(false);
                  if (active) fetchVehicles();
                }
              }}
            />
          )}

          {activeTab === 'support' && (
            <UserSupportCenter
              session={session}
              vehicles={vehicles}
              prefill={supportPrefill}
            />
          )}

          {showProfileDialog && <UserProfileDialog session={session} onClose={() => setShowProfileDialog(false)} />}
          {historyZoomImg && (
            <div className="dialog-overlay" style={{ zIndex: 1400 }} onClick={() => setHistoryZoomImg(null)}>
              <div className="dialog-content sm" style={{ maxWidth: '520px', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                <p style={{ margin: '0 0 10px', fontWeight: 700, fontSize: '13.5px', color: '#0f172a' }}>
                  📸 {historyZoomImg.label}
                </p>
                <img
                  src={historyZoomImg.src}
                  alt={historyZoomImg.label}
                  style={{ width: '100%', maxHeight: '360px', objectFit: 'contain', borderRadius: '8px', border: '1px solid #e2e8f0' }}
                />
                <div style={{ marginTop: '12px' }}>
                  <button type="button" className="secondary" onClick={() => setHistoryZoomImg(null)}>Đóng ảnh</button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Điều hướng nhanh Khách hàng">
        <button
          type="button"
          className={`mobile-bottom-nav-item ${activeTab === 'vehicles' ? 'active' : ''}`}
          onClick={() => handleTabClick('vehicles')}
        >
          <span className="mbn-icon">{hasActivePlan ? '🚗' : '🔒'}</span>
          <span className="mbn-label">Xe của tôi</span>
          {tabBadges.vehicles > 0 && <span className="mbn-badge">{tabBadges.vehicles}</span>}
        </button>
        <button
          type="button"
          className={`mobile-bottom-nav-item ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => handleTabClick('history')}
        >
          <span className="mbn-icon">🕒</span>
          <span className="mbn-label">Lịch sử</span>
          {tabBadges.history > 0 && <span className="mbn-badge">{tabBadges.history}</span>}
        </button>
        <button
          type="button"
          className={`mobile-bottom-nav-item ${activeTab === 'payment' ? 'active' : ''}`}
          onClick={() => handleTabClick('payment')}
        >
          <span className="mbn-icon">💳</span>
          <span className="mbn-label">Gia hạn</span>
          {tabBadges.payment > 0 && <span className="mbn-badge">{tabBadges.payment}</span>}
        </button>
        <button
          type="button"
          className={`mobile-bottom-nav-item ${activeTab === 'support' ? 'active' : ''}`}
          onClick={() => handleTabClick('support')}
        >
          <span className="mbn-icon">💬</span>
          <span className="mbn-label">Hỗ trợ</span>
          {tabBadges.support > 0 && <span className="mbn-badge">{tabBadges.support}</span>}
        </button>
      </nav>
      {showChangePassword && (
        <ChangePasswordModal onClose={() => setShowChangePassword(false)} />
      )}
    </div>
  );
}
