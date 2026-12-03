import { runSql, sqlVal } from './nativeSql.js';

/**
 * Helper utilities to determine subscription and customer account activation status.
 */
export async function getSubscriptionStatus(db, userId) {
  if (!db || !userId) {
    return { isActive: false, expiryDate: null, hasPending: false, latestTransaction: null };
  }

  let rows = [];
  let error = null;

  try {
    // Copy-pasteable Supabase SQL Editor query:
    // SELECT id, plan_name, amount, created_at, confirmed_at, cycle_start, cycle_end, verified_by, status FROM public.transactions WHERE user_id = '<USER_UUID>' AND status = 'completed' ORDER BY confirmed_at DESC LIMIT 20;
    const res = await runSql(
      db,
      `SELECT id, plan_name, amount, created_at, confirmed_at, cycle_start, cycle_end, verified_by, status
       FROM public.transactions
       WHERE user_id = ${sqlVal(userId)} AND status = 'completed'
       ORDER BY confirmed_at DESC
       LIMIT 20;`
    );
    rows = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
    error = res.error;
  } catch (e) {
    error = e;
  }

  if (error && error.code === '42703') {
    try {
      const fallback = await runSql(
        db,
        `SELECT id, plan_name, amount, created_at, status
         FROM public.transactions
         WHERE user_id = ${sqlVal(userId)} AND status = 'completed'
         ORDER BY created_at DESC
         LIMIT 20;`
      );
      rows = Array.isArray(fallback.data) ? fallback.data : (fallback.data ? [fallback.data] : []);
    } catch (_) {}
  }

  const completedRows = rows.filter((r) => !r.status || r.status === 'completed');

  const computeExpiry = (tx) => {
    if (tx?.cycle_end) {
      const d = new Date(tx.cycle_end);
      if (!isNaN(d.getTime())) return d;
    }
    const base = new Date(tx?.confirmed_at || tx?.created_at);
    if (isNaN(base.getTime())) return null;
    const d = new Date(base);
    d.setDate(d.getDate() + 30);
    return d;
  };

  // Pick the transaction that grants the furthest expiry date (or most recent confirmed_at)
  let data = null;
  let bestExpiry = null;
  for (const tx of completedRows) {
    const exp = computeExpiry(tx);
    if (!data) {
      data = tx;
      bestExpiry = exp;
    } else if (exp && (!bestExpiry || exp.getTime() > bestExpiry.getTime())) {
      data = tx;
      bestExpiry = exp;
    }
  }

  let hasPending = false;
  try {
    const { data: pendingRows } = await runSql(
      db,
      `SELECT id, plan_name, amount, created_at, status
       FROM public.transactions
       WHERE user_id = ${sqlVal(userId)} AND status = 'pending'
       ORDER BY created_at DESC
       LIMIT 5;`
    );
    const list = Array.isArray(pendingRows) ? pendingRows : (pendingRows ? [pendingRows] : []);
    if (list.some((r) => !r.status || r.status === 'pending')) {
      hasPending = true;
    }
  } catch (_) {}

  let isActive = false;
  let expiryDate = null;

  if (data && bestExpiry) {
    expiryDate = bestExpiry.toISOString();
    isActive = new Date() <= bestExpiry;
  }

  return {
    isActive,
    expiryDate,
    hasPending,
    latestTransaction: data || null
  };
}

export async function hasActiveSubscription(db, userId) {
  const status = await getSubscriptionStatus(db, userId);
  return status.isActive;
}
