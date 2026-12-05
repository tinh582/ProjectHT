import express from 'express';
import { authenticate } from '../auth.js';
import { HttpError, isTransientSupabaseError, requireText, withSupabaseRetry } from '../http.js';
import { runSql, sqlVal } from '../nativeSql.js';
import {
  normalizeEmail,
  issueAndSendPasswordResetOtp,
  verifyAndConsumePasswordResetOtp
} from '../emailVerification.js';
const router = express.Router();

router.post('/forgot-password', async (req, res) => {
  const rawEmail = requireText(req.body.email, 'Email');
  const email = normalizeEmail(rawEmail);

  const { data: profile, error: profileErr } = await runSql(
    req.db,
    `SELECT id, name, email, role
     FROM public.profiles
     WHERE email = ${ sqlVal(email) }
     LIMIT 1; `,
    { maybeSingle: true }
  );
  if (profileErr) throw profileErr;
  if (!profile) {
    throw new HttpError(404, 'Không tìm thấy tài khoản nào đăng ký với địa chỉ email này.');
  }
  if (profile.role === 'staff') {
    throw new HttpError(
      403,
      'Tài khoản Nhân viên không hỗ trợ tự đặt lại mật khẩu. Vui lòng liên hệ Quản trị viên để được cấp lại Email và mật khẩu mới.'
    );
  }

  const result = await issueAndSendPasswordResetOtp(profile.email || email, {
    name: profile.name || ''
  });

  res.json({
    success: true,
    ...result,
    message: result.sentViaSmtp
      ? `Đã gửi mã OTP 6 chữ số đặt lại mật khẩu tới hộp thư ${ result.email }.`
      : `Đã tạo mã OTP đặt lại mật khẩu cho ${ result.email } (chế độ cục bộ).`
  });
});

router.post('/reset-password', async (req, res) => {
  const rawEmail = requireText(req.body.email, 'Email');
  const email = normalizeEmail(rawEmail);
  const otp = requireText(req.body.otp, 'Mã OTP', 16);
  const newPassword = requireText(req.body.newPassword, 'Mật khẩu mới', 1024);

  if (newPassword.length < 8) {
    throw new HttpError(400, 'Mật khẩu mới phải có ít nhất 8 ký tự.');
  }

  verifyAndConsumePasswordResetOtp(email, otp);

  const { data: profile, error: profileErr } = await runSql(
    req.db,
  `SELECT id, email, role
     FROM public.profiles
     WHERE email = ${sqlVal(email)}
     LIMIT 1;`,
  { maybeSingle: true }
  );
if (profileErr) throw profileErr;
if (!profile?.id) {
  throw new HttpError(404, 'Không tìm thấy tài khoản cần đặt lại mật khẩu.');
}
if (profile.role === 'staff') {
  throw new HttpError(
    403,
    'Tài khoản Nhân viên không hỗ trợ tự đặt lại mật khẩu. Vui lòng liên hệ Quản trị viên để được cấp lại Email và mật khẩu mới.'
  );
}

if (req.db.auth?.admin?.updateUserById) {
  const { error: pwErr } = await withSupabaseRetry(() =>
    req.db.auth.admin.updateUserById(profile.id, {
      password: newPassword
    })
  );
  if (pwErr) {
    throw new HttpError(400, `Không thể cập nhật mật khẩu mới: ${pwErr.message}`);
  }
}

res.json({
  success: true,
  message: '✓ Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới ngay bây giờ.'
});
});

router.post('/change-password', (req, res, next) => authenticate({ db: req.db, createAuthClient: req.createAuthClient })(req, res, next), async (req, res) => {
  const currentPassword = requireText(req.body.currentPassword, 'Mật khẩu hiện tại', 1024);
  const newPassword = requireText(req.body.newPassword, 'Mật khẩu mới', 1024);

  if (newPassword.length < 8) {
    throw new HttpError(400, 'Mật khẩu mới phải có ít nhất 8 ký tự.');
  }
  if (newPassword === currentPassword) {
    throw new HttpError(400, 'Mật khẩu mới phải khác mật khẩu hiện tại.');
  }

  const email = normalizeEmail(req.user?.email || '');
  if (!email) {
    throw new HttpError(400, 'Không xác định được email tài khoản.');
  }

  const authClient = req.createAuthClient();
  const { error: signInErr } = await withSupabaseRetry(() =>
    authClient.auth.signInWithPassword({ email, password: currentPassword })
  );
  if (signInErr) {
    throw new HttpError(400, 'Mật khẩu hiện tại không chính xác.');
  }

  if (req.db.auth?.admin?.updateUserById) {
    const { error: pwErr } = await withSupabaseRetry(() =>
      req.db.auth.admin.updateUserById(req.user.id, { password: newPassword })
    );
    if (pwErr) {
      throw new HttpError(400, `Không thể đổi mật khẩu: ${pwErr.message}`);
    }
  }

  res.json({
    success: true,
    message: '✓ Đổi mật khẩu thành công!'
  });
});

router.post('/refresh', async (req, res) => {
  const refresh_token = requireText(req.body.refreshToken, 'Refresh token', 4096);
  const authClient = req.createAuthClient();
  const { data, error } = await withSupabaseRetry(() =>
    authClient.auth.refreshSession({ refresh_token })
  );
  if (error && (error.status >= 500 || isTransientSupabaseError(error))) {
    throw new HttpError(503, 'Authentication is temporarily unavailable.');
  }
  if (error || !data?.session) throw new HttpError(401, 'Please sign in again.');
  res.json({ session: data.session });
});

router.post('/', async (req, res) => {
  const email = requireText(req.body.email, 'Email');
  requireText(req.body.password, 'Password', 1024);
  const password = req.body.password;
  const authClient = req.createAuthClient();
  const { data, error } = await withSupabaseRetry(() =>
    authClient.auth.signInWithPassword({ email, password })
  );
  if (error && (error.status >= 500 || isTransientSupabaseError(error))) {
    throw new HttpError(503, 'Kết nối tới máy chủ xác thực đang tạm thời gián đoạn. Vui lòng thử lại.');
  }
  if (error) throw new HttpError(401, 'Invalid email or password.');
  res.json({ session: data.session, user: data.user });
});
export default router;
