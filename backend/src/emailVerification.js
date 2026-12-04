import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import nodemailer from 'nodemailer';
import { HttpError } from './http.js';

// In-memory store for 6-digit OTPs & pre-verified emails
// Key: normalized email -> { otp, expiresAt, verified, verifiedUntil }
const otpStore = new Map();

// Cache DNS MX validation results for 1 hour to avoid repeated multi-second DNS stalls
const mxDomainCache = new Map();
const MX_CACHE_TTL_MS = 60 * 60 * 1000;

// Reuse a pooled SMTP transporter across requests so TCP/TLS/AUTH handshakes happen once
let cachedSmtpKey = '';
let cachedSmtpTransporter = null;

const BLOCKED_DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'tempmail.com',
  '10minutemail.com',
  'guerrillamail.com',
  'yopmail.com',
  'trashmail.com',
  'fakeinbox.com',
  'sharklasers.com',
  'getnada.com',
  'fake.com',
  'test.invalid'
]);

const KNOWN_VALID_DOMAINS = new Set([
  'gmail.com',
  'gmail.com.vn',
  'outlook.com',
  'hotmail.com',
  'yahoo.com',
  'yahoo.com.vn',
  'icloud.com',
  'live.com',
  'msn.com',
  'proton.me',
  'protonmail.com',
  'zoho.com',
  'fpt.edu.vn',
  'udn.vn',
  'vku.udn.vn',
  'hust.edu.vn',
  'htparking.vn',
  'example.com'
]);

export function getBackendOrigin() {
  const raw =
    process.env.BACKEND_ORIGIN ||
    process.env.RENDER_EXTERNAL_URL ||
    `http://localhost:${process.env.PORT || 5000}`;
  return String(raw).trim().replace(/\/+$/, '');
}

export function getFrontendOrigin() {
  const raw = (process.env.FRONTEND_ORIGIN || 'http://localhost:5173')
    .split(',')[0]
    .trim();
  return String(raw || 'http://localhost:5173').replace(/\/+$/, '');
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates a cryptographically strong, easy-to-read temporary password for Staff accounts
 * (minimum 12 chars containing uppercase, lowercase, digits, and a symbol, avoiding ambiguous chars).
 */
export function generateSecureStaffPassword(length = 12) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%';
  const all = upper + lower + digits + symbols;
  const targetLen = Math.max(10, Number(length) || 12);

  const chars = [
    upper[crypto.randomInt(0, upper.length)],
    lower[crypto.randomInt(0, lower.length)],
    digits[crypto.randomInt(0, digits.length)],
    symbols[crypto.randomInt(0, symbols.length)]
  ];

  while (chars.length < targetLen) {
    chars.push(all[crypto.randomInt(0, all.length)]);
  }

  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

export function normalizeEmail(rawEmail) {
  return String(rawEmail || '').trim().toLowerCase();
}

/**
 * Strictly validates that a phone number consists of exactly 10 numeric digits (e.g. 0901234567).
 * Returns null if rawPhone is null, undefined, or empty string.
 */
export function validatePhone10Digits(rawPhone) {
  if (rawPhone === null || rawPhone === undefined) return null;
  const trimmed = String(rawPhone).trim();
  if (!trimmed) return null;
  if (!/^\d{10}$/.test(trimmed)) {
    throw new HttpError(
      400,
      'Số điện thoại phải gồm đúng 10 chữ số (từ 0-9, ví dụ: 0901234567).'
    );
  }
  return trimmed;
}

/**
 * Builds anti-spam compliant mail options (Multipart Text + HTML, SPF/Return-Path envelope
 * alignment, Domain-aligned Message-ID, Transactional Security Headers, List-Unsubscribe)
 * to prevent confirmation/OTP emails from landing in Spam/Junk folders.
 */
export function buildAntiSpamMailOptions({
  smtpUser,
  fromName = 'HT Parking',
  to,
  subject,
  text,
  html,
  category = 'transactional-otp'
}) {
  const cleanSender = normalizeEmail(smtpUser) || 'support@htparking.vn';
  const senderDomain = cleanSender.split('@')[1] || 'htparking.vn';
  const cleanRecipient = normalizeEmail(to);
  const uniqueRefId = `htp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const messageId = `<${uniqueRefId}@${senderDomain}>`;

  return {
    from: {
      name: fromName,
      address: cleanSender
    },
    sender: cleanSender,
    replyTo: {
      name: fromName,
      address: cleanSender
    },
    to: cleanRecipient,
    // Strictly align SMTP Return-Path envelope with From address for SPF & DMARC alignment
    envelope: {
      from: cleanSender,
      to: cleanRecipient
    },
    messageId,
    subject,
    // Always include both plain-text and HTML (multipart/alternative) to avoid MIME_HTML_ONLY spam penalty
    text,
    html,
    priority: 'high',
    headers: {
      'X-Priority': '1 (Highest)',
      'X-MSMail-Priority': 'High',
      Importance: 'High',
      'Auto-Submitted': 'auto-generated',
      'X-Auto-Response-Suppress': 'OOF, AutoReply',
      'X-Entity-Ref-ID': uniqueRefId,
      'Feedback-ID': `${category}:htparking:transactional`,
      'List-Unsubscribe': `<mailto:${cleanSender}?subject=unsubscribe-${uniqueRefId}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
    }
  };
}

function buildSmtpTransportConfig({ smtpHost, smtpPort, smtpUser, smtpPass, pooled = true }) {
  const senderDomain = (normalizeEmail(smtpUser).split('@')[1]) || 'htparking.vn';
  const connectionTimeout = Number(process.env.SMTP_CONNECTION_TIMEOUT_MS || 15000);
  const greetingTimeout = Number(process.env.SMTP_GREETING_TIMEOUT_MS || 15000);
  const socketTimeout = Number(process.env.SMTP_SOCKET_TIMEOUT_MS || 25000);

  const transportConfig = {
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    pool: pooled,
    ...(pooled ? { maxConnections: 3, maxMessages: 100 } : {}),
    family: 4, // Force IPv4 to avoid IPv6 connect hangs on deployed servers
    connectionTimeout,
    greetingTimeout,
    socketTimeout,
    name: senderDomain, // Proper EHLO/HELO domain identification
    auth: {
      user: smtpUser,
      pass: smtpPass
    },
    tls: {
      minVersion: 'TLSv1.2'
    }
  };

  if (process.env.DKIM_DOMAIN && process.env.DKIM_KEY_SELECTOR && process.env.DKIM_PRIVATE_KEY) {
    transportConfig.dkim = {
      domainName: process.env.DKIM_DOMAIN,
      keySelector: process.env.DKIM_KEY_SELECTOR,
      privateKey: process.env.DKIM_PRIVATE_KEY.replace(/\\n/g, '\n')
    };
  }

  return transportConfig;
}

function getPooledSmtpTransporter({ smtpHost, smtpPort, smtpUser, smtpPass }) {
  const key = `${smtpHost}|${smtpPort}|${smtpUser}|${smtpPass}|${process.env.DKIM_DOMAIN || ''}|${process.env.DKIM_KEY_SELECTOR || ''}`;
  if (cachedSmtpTransporter && cachedSmtpKey === key) {
    return cachedSmtpTransporter;
  }

  if (cachedSmtpTransporter) {
    try {
      cachedSmtpTransporter.close();
    } catch {
      // Ignore cleanup errors
    }
  }

  cachedSmtpTransporter = nodemailer.createTransport(
    buildSmtpTransportConfig({ smtpHost, smtpPort, smtpUser, smtpPass, pooled: true })
  );
  cachedSmtpKey = key;
  return cachedSmtpTransporter;
}

function isRetryableSmtpError(err) {
  const code = String(err?.code || '');
  return (
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === 'ESOCKET' ||
    code === 'ECONNECTION' ||
    code === 'ECONNREFUSED' ||
    code === 'EPIPE'
  );
}

async function sendViaSmtpWithFallback({ smtpHost, smtpPort, smtpUser, smtpPass, mailOptions }) {
  const transporter = getPooledSmtpTransporter({ smtpHost, smtpPort, smtpUser, smtpPass });
  try {
    return await transporter.sendMail(mailOptions);
  } catch (primaryErr) {
    if (!isRetryableSmtpError(primaryErr)) {
      throw primaryErr;
    }

    // Reset stale pooled transporter
    try {
      cachedSmtpTransporter?.close();
    } catch {
      // Ignore cleanup error
    }
    cachedSmtpTransporter = null;
    cachedSmtpKey = '';

    // Retry once on a fresh non-pooled connection using the alternate port (465 <-> 587)
    const fallbackPort = smtpPort === 465 ? 587 : 465;
    console.warn(
      `[SMTP-RETRY] ${smtpHost}:${smtpPort} failed (${primaryErr.code || primaryErr.message}). Retrying via port ${fallbackPort}...`
    );
    const fallbackTransporter = nodemailer.createTransport(
      buildSmtpTransportConfig({
        smtpHost,
        smtpPort: fallbackPort,
        smtpUser,
        smtpPass,
        pooled: false
      })
    );
    return await fallbackTransporter.sendMail(mailOptions);
  }
}

/**
 * Sends email through the user's own Google Apps Script Web App over HTTPS (port 443),
 * bypassing outbound SMTP port blocks (25/465/587) on free cloud hosts like Render.
 */
export async function sendViaGmailScript({ scriptUrl, secret = '', mailOptions, timeoutMs = 10000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('GMAIL_SCRIPT_TIMEOUT')), timeoutMs);
  timer.unref?.();

  try {
    const response = await fetch(scriptUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      redirect: 'follow',
      body: JSON.stringify({
        secret,
        to: mailOptions.to,
        subject: mailOptions.subject,
        text: mailOptions.text || '',
        html: mailOptions.html || mailOptions.text || '',
        name: mailOptions.from?.name || 'HT Parking',
        replyTo: mailOptions.replyTo?.address || mailOptions.from?.address || ''
      }),
      signal: controller.signal
    });

    const rawText = await response.text().catch(() => '');
    if (!response.ok) {
      throw new Error(`Gmail Script HTTP ${response.status}: ${rawText.slice(0, 160)}`);
    }

    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error(
        'Gmail Script did not return JSON (verify the Web App is deployed with "Execute as: Me" and "Who has access: Anyone").'
      );
    }

    if (!parsed || parsed.ok !== true) {
      throw new Error(`Gmail Script rejected request: ${parsed?.error || 'unknown error'}`);
    }

    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Optionally pre-warms the pooled SMTP connection on server startup (non-blocking)
 * so the first email doesn't wait for a cold TLS + SMTP AUTH handshake.
 * Skipped when GMAIL_SCRIPT_URL is configured (HTTPS mode).
 */
export function warmUpSmtpConnection() {
  if (isAutomatedTestRuntime()) return;
  if ((process.env.GMAIL_SCRIPT_URL || '').trim()) {
    console.log('[EMAIL-BRIDGE] Using Google Apps Script HTTPS bridge (GMAIL_SCRIPT_URL) — skipping direct SMTP warmup.');
    return;
  }
  const smtpUser = (process.env.SMTP_USER || process.env.EMAIL_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || process.env.EMAIL_PASS || '').trim();
  if (!smtpUser || !smtpPass) return;

  const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const transporter = getPooledSmtpTransporter({ smtpHost, smtpPort, smtpUser, smtpPass });
  const t0 = Date.now();
  transporter
    .verify()
    .then(() => {
      console.log(`[SMTP-WARMUP] Connected to ${smtpHost}:${smtpPort} in ${Date.now() - t0}ms`);
    })
    .catch((err) => {
      console.warn(`[SMTP-WARMUP] Initial verify on ${smtpHost}:${smtpPort} failed (${err?.code || err?.message})`);
    });
}

/**
 * Dispatches email using Google Apps Script HTTPS bridge (if GMAIL_SCRIPT_URL is set)
 * or Pooled IPv4 SMTP (with generous timeouts + 465<->587 fallback), with a fast-ack wait window.
 */
export async function dispatchEmailWithFastAck({
  mailOptions,
  logTag = 'EMAIL',
  localLogMessage = '',
  syncWaitMs = Number(process.env.EMAIL_SYNC_WAIT_MS ?? 2500),
  transportOverride = null
}) {
  const isTest = isAutomatedTestRuntime();
  const gmailScriptUrl = isTest && !transportOverride ? '' : (process.env.GMAIL_SCRIPT_URL || '').trim();
  const gmailScriptSecret = isTest && !transportOverride ? '' : (process.env.GMAIL_SCRIPT_SECRET || '').trim();
  const smtpUser = isTest && !transportOverride ? '' : (process.env.SMTP_USER || process.env.EMAIL_USER || '').trim();
  const smtpPass = isTest && !transportOverride ? '' : (process.env.SMTP_PASS || process.env.EMAIL_PASS || '').trim();
  const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
  const smtpPort = Number(process.env.SMTP_PORT || 465);

  let provider = 'local';
  let sendFn = null;

  if (typeof transportOverride === 'function') {
    provider = 'custom';
    sendFn = () => transportOverride(mailOptions);
  } else if (gmailScriptUrl) {
    provider = 'gmail-script';
    sendFn = () =>
      sendViaGmailScript({
        scriptUrl: gmailScriptUrl,
        secret: gmailScriptSecret,
        mailOptions
      });
  } else if (smtpUser && smtpPass) {
    provider = 'smtp';
    sendFn = () =>
      sendViaSmtpWithFallback({
        smtpHost,
        smtpPort,
        smtpUser,
        smtpPass,
        mailOptions
      });
  }

  if (!sendFn) {
    if (localLogMessage) console.log(localLogMessage);
    return {
      sentViaSmtp: false,
      deliveryStatus: 'local',
      provider: 'local',
      deliveryMs: 0
    };
  }

  const startedAt = Date.now();
  const waitBudgetMs = Number.isFinite(syncWaitMs) && syncWaitMs >= 0 ? syncWaitMs : 2000;

  let settled = false;
  const deliveryPromise = Promise.resolve()
    .then(() => sendFn())
    .then(() => {
      const elapsed = Date.now() - startedAt;
      console.log(`[${logTag}-${provider.toUpperCase()}] Đã gửi email tới ${mailOptions.to} trong ${elapsed}ms`);
      return {
        sentViaSmtp: true,
        deliveryStatus: 'sent',
        provider,
        deliveryMs: elapsed
      };
    })
    .catch((err) => {
      const elapsed = Date.now() - startedAt;
      console.warn(`[${logTag}-${provider.toUpperCase()}-FAIL] Lỗi gửi tới ${mailOptions.to} sau ${elapsed}ms: ${err?.code || ''} ${err?.message || err}`);
      return {
        sentViaSmtp: false,
        deliveryStatus: 'fallback',
        provider,
        deliveryMs: elapsed,
        deliveryError: err?.message || String(err)
      };
    });

  if (waitBudgetMs === 0) {
    return {
      sentViaSmtp: true,
      deliveryStatus: 'queued',
      provider,
      deliveryMs: 0
    };
  }

  let timeoutId = null;
  const timeoutPromise = new Promise((resolve) => {
    timeoutId = setTimeout(() => {
      if (!settled) {
        console.log(`[${logTag}-${provider.toUpperCase()}-QUEUED] Phản hồi nhanh sau ${waitBudgetMs}ms, tiếp tục gửi nền tới ${mailOptions.to}...`);
        resolve({
          sentViaSmtp: true,
          deliveryStatus: 'queued',
          provider,
          deliveryMs: Date.now() - startedAt
        });
      }
    }, waitBudgetMs);
    timeoutId.unref?.();
  });

  const outcome = await Promise.race([
    deliveryPromise.then((res) => {
      settled = true;
      clearTimeout(timeoutId);
      return res;
    }),
    timeoutPromise
  ]);

  return outcome;
}

export async function validateRealEmailAddress(rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new HttpError(400, 'Địa chỉ email không đúng định dạng (ví dụ: tenban@gmail.com).');
  }

  const domain = email.split('@')[1];
  if (!domain || BLOCKED_DISPOSABLE_DOMAINS.has(domain)) {
    throw new HttpError(
      400,
      'Hệ thống yêu cầu sử dụng Email thật, không chấp nhận email ảo hoặc dịch vụ email tạm thời.'
    );
  }

  // Check DNS MX records if not in KNOWN_VALID_DOMAINS (cached for 1 hour, 1.5s cap)
  if (!KNOWN_VALID_DOMAINS.has(domain)) {
    const cached = mxDomainCache.get(domain);
    if (cached && Date.now() < cached.expiresAt) {
      if (!cached.valid) {
        throw new HttpError(
          400,
          `Tên miền email "@${domain}" không tồn tại hoặc không có máy chủ nhận thư (MX). Vui lòng sử dụng Email thật.`
        );
      }
      return email;
    }

    let dnsTimer = null;
    try {
      const mxRecords = await Promise.race([
        dns.resolveMx(domain),
        new Promise((_, reject) => {
          dnsTimer = setTimeout(() => reject(new Error('DNS_TIMEOUT')), 1500);
          dnsTimer.unref?.();
        })
      ]);
      clearTimeout(dnsTimer);
      if (!Array.isArray(mxRecords) || mxRecords.length === 0) {
        mxDomainCache.set(domain, { valid: false, expiresAt: Date.now() + 5 * 60 * 1000 });
        throw new HttpError(
          400,
          `Tên miền "@${domain}" không có máy chủ nhận thư (MX record). Vui lòng nhập Email thật.`
        );
      }
      mxDomainCache.set(domain, { valid: true, expiresAt: Date.now() + MX_CACHE_TTL_MS });
    } catch (err) {
      clearTimeout(dnsTimer);
      if (err instanceof HttpError) throw err;
      if (err?.code === 'ENOTFOUND' || err?.code === 'ENODATA') {
        mxDomainCache.set(domain, { valid: false, expiresAt: Date.now() + 5 * 60 * 1000 });
        throw new HttpError(
          400,
          `Tên miền email "@${domain}" không tồn tại. Vui lòng sử dụng Email thật (Gmail, Outlook, email công ty...).`
        );
      }
      // If DNS lookup timed out due to network/firewall, allow valid syntax through without stalling
    }
  }

  return email;
}

function isAutomatedTestRuntime() {
  return (
    process.env.NODE_ENV === 'test' ||
    process.env.DISABLE_SMTP === 'true' ||
    Boolean(process.env.NODE_TEST_CONTEXT) ||
    process.execArgv.some((arg) => arg === '--test' || arg.startsWith('--test-')) ||
    process.argv.some((arg) => arg === '--test' || arg.endsWith('.test.js'))
  );
}

export async function issueAndSendEmailOtp(rawEmail) {
  const email = await validateRealEmailAddress(rawEmail);
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

  otpStore.set(email, {
    otp,
    expiresAt,
    verified: false,
    verifiedUntil: 0
  });

  const isTest = isAutomatedTestRuntime();
  const smtpUser = isTest ? '' : (process.env.SMTP_USER || process.env.EMAIL_USER || '');
  const senderEmail = smtpUser || 'support@htparking.vn';

  const plainTextBody = [
    'HT PARKING - Xac thuc tai khoan cua ban',
    '',
    `Xin chao ${email},`,
    'Ban vua yeu cau ma xac thuc email tai he thong bai do xe thong minh HT Parking.',
    '',
    `Ma xac thuc (OTP 6 so) cua ban la: ${otp}`,
    '',
    'Ma nay co hieu luc trong vong 10 phut. Vui long khong chia se ma nay cho bat ky ai.',
    'Neu thu nay nam trong muc Thu rac (Spam), vui long nhan "Khong phai thu rac" (Report Not Spam) de nhan thong bao vao Hop thu den.',
    '',
    'Tran trong,',
    'Ban quan ly HT Parking System'
  ].join('\n');

  const htmlBody = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Mã xác thực tài khoản HT Parking</title>
</head>
<body style="margin: 0; padding: 16px; background-color: #f8fafc; font-family: Arial, Helvetica, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 520px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px;">
    <tr>
      <td>
        <h2 style="color: #059669; margin: 0 0 12px 0; font-size: 20px;">HT Parking - Mã xác thực Email</h2>
        <p style="color: #334155; font-size: 14px; line-height: 1.6; margin: 0 0 12px 0;">
          Xin chào <strong>${email}</strong>, cảm ơn bạn đã đăng ký sử dụng hệ thống bãi đỗ xe thông minh <strong>HT Parking</strong>.
          Vui lòng nhập mã xác thực gồm 6 chữ số dưới đây để hoàn tất xác minh địa chỉ email của bạn:
        </p>
        <div style="background-color: #ecfdf5; border: 1px solid #6ee7b7; border-radius: 10px; padding: 16px; text-align: center; margin: 20px 0;">
          <div style="font-size: 12px; color: #047857; margin-bottom: 4px; font-weight: bold;">MÃ XÁC THỰC (6 CHỮ SỐ)</div>
          <span style="font-size: 30px; font-weight: 700; letter-spacing: 6px; color: #065f46;">${otp}</span>
        </div>
        <p style="color: #475569; font-size: 12.5px; line-height: 1.5; margin: 0 0 12px 0;">
          Mã xác thực này có hiệu lực trong vòng <strong>10 phút</strong>. Nếu thư vô tình rơi vào mục <em>Thư rác (Spam)</em> hoặc <em>Quảng cáo</em>, vui lòng nhấn <strong>"Không phải thư rác" (Not Spam)</strong> để luôn nhận thông báo tại Hộp thư đến.
        </p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 16px 0;" />
        <p style="color: #94a3b8; font-size: 11px; margin: 0;">
          Email giao dịch bảo mật được gửi tự động theo yêu cầu của ${email} tại hệ thống HT Parking Tower.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const mailOptions = buildAntiSpamMailOptions({
    smtpUser: senderEmail,
    fromName: 'HT Parking System',
    to: email,
    subject: `Ma xac thuc tai khoan HT Parking: ${otp}`,
    text: plainTextBody,
    html: htmlBody,
    category: 'transactional-otp'
  });

  const delivery = await dispatchEmailWithFastAck({
    mailOptions,
    logTag: 'EMAIL-OTP',
    localLogMessage: `[EMAIL-OTP-LOCAL] Mã OTP xác thực cho ${email} là: ${otp} (Cấu hình SMTP_USER & SMTP_PASS trong backend/.env để gửi qua Gmail thật)`
  });

  return {
    email,
    sentViaSmtp: delivery.sentViaSmtp,
    deliveryStatus: delivery.deliveryStatus,
    deliveryProvider: delivery.provider,
    deliveryMs: delivery.deliveryMs,
    senderEmail,
    expiresInSeconds: 600,
    antiSpamProtection: {
      enabled: true,
      multipartAlternative: true,
      spfEnvelopeAligned: true,
      messageIdDomainAligned: true,
      transactionalHeaders: true,
      messageId: mailOptions.messageId
    },
    // Always provide backupOtpCode / devOtpPreview so users/admins are never blocked if their email provider delays or filters the email into Spam
    backupOtpCode: otp,
    devOtpPreview: otp
  };
}

export function verifyEmailOtpCode(rawEmail, rawOtp) {
  const email = normalizeEmail(rawEmail);
  const submittedOtp = String(rawOtp || '').trim();

  if (!email || !submittedOtp) {
    throw new HttpError(400, 'Vui lòng nhập đầy đủ Email và mã OTP 6 chữ số.');
  }

  const record = otpStore.get(email);
  if (!record) {
    throw new HttpError(400, 'Chưa có mã OTP cho email này hoặc mã đã hết hạn. Vui lòng bấm "Gửi mã OTP".');
  }

  if (Date.now() > record.expiresAt) {
    otpStore.delete(email);
    throw new HttpError(400, 'Mã OTP đã hết hạn (quá 10 phút). Vui lòng bấm gửi lại mã OTP mới.');
  }

  if (record.otp !== submittedOtp) {
    throw new HttpError(400, 'Mã OTP không chính xác. Vui lòng kiểm tra lại.');
  }

  record.verified = true;
  record.verifiedUntil = Date.now() + 30 * 60 * 1000; // Valid for 30 minutes to complete registration
  otpStore.set(email, record);

  return { verified: true, email };
}

export function isEmailOtpVerified(rawEmail, rawOtpOptional) {
  const email = normalizeEmail(rawEmail);
  const record = otpStore.get(email);
  if (!record) return false;
  if (record.verified && Date.now() <= record.verifiedUntil) {
    return true;
  }
  if (rawOtpOptional && String(rawOtpOptional).trim() === record.otp && Date.now() <= record.expiresAt) {
    record.verified = true;
    record.verifiedUntil = Date.now() + 30 * 60 * 1000;
    otpStore.set(email, record);
    return true;
  }
  return false;
}

export function consumeVerifiedEmail(rawEmail) {
  const email = normalizeEmail(rawEmail);
  otpStore.delete(email);
}

// ============================================================================
// STAFF ACCOUNT EMAIL CONFIRMATION STORE & WORKFLOW
// When Admin creates a Staff account, the Staff member must confirm via their
// real email (using the confirmation link or 6-digit OTP code) before the
// account is marked as confirmed/in-use. Admin can view the live status.
// ============================================================================
const staffConfirmationStore = new Map();

export function buildStaffConfirmationEmailContent({
  name = 'Nhân viên',
  email,
  password = null,
  passwordWasReset = false,
  otp,
  confirmUrl,
  frontendUrl = getFrontendOrigin()
}) {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safePassword = password ? escapeHtml(password) : '';
  const safeConfirmUrl = escapeHtml(confirmUrl);
  const safeFrontendUrl = escapeHtml(frontendUrl);
  const safeOtp = escapeHtml(otp);
  const hasPassword = Boolean(password && String(password).trim());

  const subject = hasPassword
    ? `Thong tin dang nhap & Xac thuc tai khoan Nhan vien HT Parking - OTP: ${otp}`
    : `Xac nhan tai khoan Nhan vien HT Parking - Ma OTP: ${otp}`;

  const plainTextLines = [
    `Xin chao ${name},`,
    '',
    passwordWasReset
      ? `Quan tri vien (Admin) HT Parking vua gui cho ban email rieng chua thong tin dang nhap va xac thuc tai khoan Nhan vien van hanh (STAFF).`
      : `Quan tri vien HT Parking vua khoi tao tai khoan Nhan vien van hanh (STAFF) cho ban voi email: ${email}.`
  ];

  if (hasPassword) {
    plainTextLines.push(
      '',
      '=== THONG TIN DANG NHAP RIENG CUA BAN ===',
      `Email su dung (tai khoan dang nhap): ${email}`,
      `Mat khau dang nhap: ${password}`,
      `Cong dang nhap HT Parking: ${frontendUrl}`,
      'Luu y bao mat: Khong chia se mat khau nay cho bat ky ai.'
    );
  }

  plainTextLines.push(
    '',
    `Ma xac nhan kich hoat (OTP 6 so): ${otp}`,
    `Duong dan xac nhan truc tiep: ${confirmUrl}`,
    '',
    'Neu thu nay nam trong muc Thu rac (Spam), vui long chon "Khong phai thu rac" (Report Not Spam) de dam bao nhan day du thong bao van hanh.',
    '',
    'Tran trong,',
    'Ban quan tri HT Parking System'
  );

  const credentialsHtmlBlock = hasPassword
    ? `
        <div style="background-color: #eff6ff; border: 1px solid #93c5fd; border-radius: 10px; padding: 16px; margin: 18px 0;">
          <div style="font-size: 12px; color: #1d4ed8; margin-bottom: 10px; font-weight: bold; text-transform: uppercase;">
            Thông tin đăng nhập tài khoản Nhân viên (Gửi riêng)
          </div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="6" border="0" style="font-size: 14px; color: #1e293b;">
            <tr>
              <td style="width: 150px; color: #475569; font-weight: bold;">Email đăng nhập:</td>
              <td style="font-family: Consolas, Monaco, monospace; font-weight: 700; color: #0f172a;">${safeEmail}</td>
            </tr>
            <tr>
              <td style="width: 150px; color: #475569; font-weight: bold;">Mật khẩu:</td>
              <td>
                <span style="display: inline-block; background-color: #ffffff; border: 1px dashed #3b82f6; border-radius: 6px; padding: 4px 10px; font-family: Consolas, Monaco, monospace; font-size: 16px; font-weight: 700; color: #1e3a8a; letter-spacing: 1px;">${safePassword}</span>
              </td>
            </tr>
            <tr>
              <td style="width: 150px; color: #475569; font-weight: bold;">Cổng đăng nhập:</td>
              <td><a href="${safeFrontendUrl}" style="color: #2563eb; font-weight: 600; text-decoration: underline;">${safeFrontendUrl}</a></td>
            </tr>
          </table>
          <p style="color: #1e40af; font-size: 12px; line-height: 1.5; margin: 10px 0 0 0;">
            🔒 Email này được gửi riêng cho tài khoản của bạn. Vui lòng bảo mật mật khẩu và không chia sẻ cho người khác.
          </p>
        </div>`
    : '';

  const htmlBody = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Xác nhận tài khoản Nhân viên HT Parking</title>
</head>
<body style="margin: 0; padding: 16px; background-color: #f8fafc; font-family: Arial, Helvetica, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 560px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px;">
    <tr>
      <td>
        <h2 style="color: #059669; margin: 0 0 12px 0; font-size: 20px;">HT Parking - Xác thực Tài khoản Nhân viên</h2>
        <p style="color: #334155; font-size: 14px; line-height: 1.6; margin: 0 0 12px 0;">
          Xin chào <strong>${safeName}</strong>,<br/>
          ${
            passwordWasReset
              ? `Quản trị viên (Admin) vừa gửi thư riêng chứa <strong>thông tin đăng nhập (Email &amp; Mật khẩu)</strong> và liên kết xác thực cho tài khoản <strong>Nhân viên vận hành (STAFF)</strong> sử dụng email <strong>${safeEmail}</strong>.`
              : `Quản trị viên (Admin) vừa khởi tạo tài khoản <strong>Nhân viên vận hành (STAFF)</strong> cho bạn bằng địa chỉ email <strong>${safeEmail}</strong>.`
          }
        </p>
        ${credentialsHtmlBlock}
        <p style="color: #334155; font-size: 14px; line-height: 1.6; margin: 0 0 16px 0;">
          Để xác nhận email này đang hoạt động và kích hoạt tài khoản đưa vào sử dụng, vui lòng nhấn vào nút xác nhận dưới đây hoặc nhập mã OTP 6 chữ số:
        </p>
        <div style="text-align: center; margin: 20px 0;">
          <a href="${safeConfirmUrl}" style="display: inline-block; background-color: #059669; color: #ffffff; text-decoration: none; font-weight: bold; padding: 12px 24px; border-radius: 8px; font-size: 14px;">
            Xác nhận kích hoạt tài khoản Nhân viên
          </a>
        </div>
        <div style="background-color: #ecfdf5; border: 1px solid #6ee7b7; border-radius: 10px; padding: 14px; text-align: center; margin: 18px 0;">
          <div style="font-size: 12px; color: #047857; margin-bottom: 4px; font-weight: bold;">MÃ XÁC NHẬN EMAIL NHÂN VIÊN (6 CHỮ SỐ)</div>
          <span style="font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #065f46;">${safeOtp}</span>
        </div>
        <p style="color: #475569; font-size: 12px; line-height: 1.5; margin: 0;">
          Lưu ý: Nếu thư nằm trong mục <em>Thư rác (Spam)</em>, vui lòng chọn <strong>"Không phải thư rác" (Not Spam)</strong>. Sau khi xác nhận, trạng thái tài khoản sẽ chuyển sang <strong>"Đã xác nhận Email &amp; Đang sử dụng"</strong>.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject,
    text: plainTextLines.join('\n'),
    html: htmlBody
  };
}

export async function issueAndSendStaffConfirmationEmail({
  userId,
  email: rawEmail,
  name = 'Nhân viên',
  password = null,
  passwordWasReset = false
}) {
  const email = await validateRealEmailAddress(rawEmail);
  const otp = String(crypto.randomInt(100000, 1000000));
  const token = `stf_${Date.now()}_${crypto.randomBytes(12).toString('hex')}`;
  const sentAt = new Date().toISOString();
  const credentialsIncluded = Boolean(password && String(password).trim());

  const record = {
    userId: userId || null,
    email,
    name,
    status: 'pending',
    otp,
    token,
    sentAt,
    confirmedAt: null,
    credentialsIncluded
  };

  staffConfirmationStore.set(email, record);
  if (userId) {
    staffConfirmationStore.set(String(userId), record);
  }

  // Also store in otpStore so standard OTP check works seamlessly
  otpStore.set(email, {
    otp,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000, // 24 hours for staff activation
    verified: false,
    verifiedUntil: 0
  });

  const backendBase = getBackendOrigin();
  const frontendBase = getFrontendOrigin();
  const confirmUrl = `${backendBase}/api/components/Register/confirm-staff?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`;

  const isTest = isAutomatedTestRuntime();
  const smtpUser = isTest ? '' : (process.env.SMTP_USER || process.env.EMAIL_USER || '');
  const senderEmail = smtpUser || 'support@htparking.vn';

  const emailContent = buildStaffConfirmationEmailContent({
    name,
    email,
    password: credentialsIncluded ? String(password) : null,
    passwordWasReset,
    otp,
    confirmUrl,
    frontendUrl: frontendBase
  });

  const mailOptions = buildAntiSpamMailOptions({
    smtpUser: senderEmail,
    fromName: 'HT Parking Admin',
    to: email,
    subject: emailContent.subject,
    text: emailContent.text,
    html: emailContent.html,
    category: 'transactional-staff-confirm'
  });

  const delivery = await dispatchEmailWithFastAck({
    mailOptions,
    logTag: 'STAFF-CONFIRM',
    localLogMessage: `[STAFF-CONFIRM-LOCAL] Nhân viên ${name} (${email}) - Mã xác nhận: ${otp}${
      credentialsIncluded ? ' | Đã đính kèm thông tin đăng nhập (Email & Mật khẩu)' : ''
    } | Link: ${confirmUrl}`
  });

  return {
    email,
    status: 'pending',
    sentAt,
    sentViaSmtp: delivery.sentViaSmtp,
    deliveryStatus: delivery.deliveryStatus,
    deliveryProvider: delivery.provider,
    deliveryMs: delivery.deliveryMs,
    confirmUrl,
    credentialsIncluded,
    antiSpamProtection: {
      enabled: true,
      multipartAlternative: true,
      spfEnvelopeAligned: true,
      messageIdDomainAligned: true,
      transactionalHeaders: true,
      messageId: mailOptions.messageId
    },
    backupOtpCode: otp,
    devOtpPreview: otp
  };
}

export function confirmStaffAccountByTokenOrOtp({ email: rawEmail, userId, token, otp }) {
  const email = normalizeEmail(rawEmail);
  const record =
    (email && staffConfirmationStore.get(email)) ||
    (userId && staffConfirmationStore.get(String(userId)));

  if (!record) {
    // Check if otp matches otpStore as a fallback
    if (email && otp && isEmailOtpVerified(email, otp)) {
      const confirmedAt = new Date().toISOString();
      const fallbackRecord = {
        userId: userId || null,
        email,
        status: 'confirmed',
        confirmedAt,
        sentAt: confirmedAt
      };
      staffConfirmationStore.set(email, fallbackRecord);
      if (userId) staffConfirmationStore.set(String(userId), fallbackRecord);
      return fallbackRecord;
    }
    throw new HttpError(400, 'Không tìm thấy yêu cầu xác nhận cho tài khoản nhân viên này hoặc mã không hợp lệ.');
  }

  const cleanOtp = String(otp || '').trim();
  const cleanToken = String(token || '').trim();

  if (cleanToken && record.token === cleanToken) {
    record.status = 'confirmed';
    record.confirmedAt = new Date().toISOString();
  } else if (cleanOtp && record.otp === cleanOtp) {
    record.status = 'confirmed';
    record.confirmedAt = new Date().toISOString();
  } else {
    throw new HttpError(400, 'Mã xác nhận Email nhân viên (OTP) không chính xác. Vui lòng kiểm tra lại hộp thư.');
  }

  staffConfirmationStore.set(record.email, record);
  if (record.userId) {
    staffConfirmationStore.set(String(record.userId), record);
  }
  if (userId) {
    record.userId = userId;
    staffConfirmationStore.set(String(userId), record);
  }

  return record;
}

export function markStaffConfirmedByAdmin({ userId, email: rawEmail, confirmed = true }) {
  const email = normalizeEmail(rawEmail);
  const existing =
    (email && staffConfirmationStore.get(email)) ||
    (userId && staffConfirmationStore.get(String(userId)));

  const now = new Date().toISOString();
  const updated = {
    ...(existing || {}),
    userId: userId || existing?.userId || null,
    email: email || existing?.email || '',
    status: confirmed ? 'confirmed' : 'pending',
    confirmedAt: confirmed ? (existing?.confirmedAt || now) : null,
    sentAt: existing?.sentAt || now,
    otp: existing?.otp || String(Math.floor(100000 + Math.random() * 900000)),
    token: existing?.token || `stf_${Date.now()}`
  };

  if (updated.email) staffConfirmationStore.set(updated.email, updated);
  if (updated.userId) staffConfirmationStore.set(String(updated.userId), updated);
  return updated;
}

export function getStaffConfirmationStatus(profile) {
  if (!profile) return null;
  const email = normalizeEmail(profile.email);
  const record =
    (email && staffConfirmationStore.get(email)) ||
    (profile.id && staffConfirmationStore.get(String(profile.id)));

  if (record) {
    const isConfirmed = record.status === 'confirmed';
    return {
      email_verified: isConfirmed,
      staff_confirmation_status: record.status,
      staff_confirmed_at: record.confirmedAt || null,
      staff_sent_at: record.sentAt || null,
      dev_otp_preview: !isConfirmed ? record.otp : undefined,
      confirm_url: !isConfirmed
        ? `${getBackendOrigin()}/api/components/Register/confirm-staff?email=${encodeURIComponent(record.email)}&token=${encodeURIComponent(record.token)}`
        : undefined
    };
  }

  // If no explicit record in memory store, check profile.email_verified
  const verifiedInDb = profile.email_verified !== false;
  return {
    email_verified: verifiedInDb,
    staff_confirmation_status: verifiedInDb ? 'confirmed' : 'pending',
    staff_confirmed_at: null,
    staff_sent_at: profile.created_at || null
  };
}
