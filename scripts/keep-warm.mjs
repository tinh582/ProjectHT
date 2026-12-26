#!/usr/bin/env node
/**
 * HT Parking Keep-Warm Script
 * Periodically wakes up BOTH:
 *  1) Render Backend (https://projectht.onrender.com/api/health?warm=ai)
 *  2) Roboflow Serverless AI workflow container (triggered server-side via ?warm=ai)
 *  3) Vercel Frontend (https://project-ht-nine.vercel.app)
 *
 * Usage:
 *   node scripts/keep-warm.mjs                 # Ping every 180s (3 min) until Ctrl+C
 *   node scripts/keep-warm.mjs --interval=120  # Ping every 120s (2 min)
 *   node scripts/keep-warm.mjs --once          # Run a single warmup pass and exit
 */

const BACKEND_URL = (process.env.KEEP_WARM_BACKEND || 'https://projectht.onrender.com').replace(/\/$/, '');
const FRONTEND_URL = (process.env.KEEP_WARM_FRONTEND || 'https://project-ht-nine.vercel.app').replace(/\/$/, '');

const args = process.argv.slice(2);
const runOnce = args.includes('--once');
const intervalArg = args.find((a) => a.startsWith('--interval='));
const intervalSec = Math.max(95, Number(intervalArg ? intervalArg.split('=')[1] : 180) || 180);

function nowStr() {
  return new Date().toLocaleTimeString('vi-VN', { hour12: false });
}

async function fetchWithTimeout(url, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const res = await fetch(url, { signal: controller.signal });
    const elapsedMs = Date.now() - t0;
    const text = await res.text().catch(() => '');
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Non-JSON (e.g. HTML from Vercel)
    }
    return { ok: res.ok, status: res.status, elapsedMs, json };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      elapsedMs: Date.now() - t0,
      error: err?.name === 'AbortError' ? 'Timeout' : err?.message || 'Network error',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runWarmupCycle(cycleNum) {
  const ts = nowStr();
  const [frontendRes, backendRes] = await Promise.all([
    fetchWithTimeout(FRONTEND_URL, 15000),
    fetchWithTimeout(`${BACKEND_URL}/api/health?warm=ai`, 60000),
  ]);

  const feSummary = frontendRes.ok
    ? `OK (${frontendRes.elapsedMs}ms)`
    : `ERR ${frontendRes.status || frontendRes.error}`;

  let beSummary;
  let aiSummary = 'not reported';
  if (backendRes.ok) {
    beSummary = `OK (${backendRes.elapsedMs}ms)`;
    const ai = backendRes.json?.aiWarmup;
    if (ai) {
      if (ai.skipped) {
        aiSummary = 'HOT (cached cooldown)';
      } else if (ai.warmed) {
        aiSummary = `WARMED (${ai.elapsedMs}ms)`;
      } else {
        aiSummary = `WARN (${ai.error || ai.status || 'failed'})`;
      }
    }
  } else {
    beSummary = `ERR ${backendRes.status || backendRes.error}`;
    aiSummary = 'skipped (backend unavailable)';
  }

  console.log(`[${ts}] #${cycleNum} | Vercel: ${feSummary} | Render: ${beSummary} | Roboflow AI: ${aiSummary}`);
}

async function main() {
  console.log('===============================================================');
  console.log(' HT Parking Keep-Warm (Render Backend + Roboflow AI + Vercel)  ');
  console.log(` Backend : ${BACKEND_URL}/api/health?warm=ai`);
  console.log(` Frontend: ${FRONTEND_URL}`);
  console.log(runOnce ? ' Mode    : Single warmup (--once)' : ` Mode    : Loop every ${intervalSec}s (Press Ctrl+C to stop)`);
  console.log('===============================================================');

  let cycle = 1;
  await runWarmupCycle(cycle);
  if (runOnce) return;

  setInterval(async () => {
    cycle += 1;
    await runWarmupCycle(cycle);
  }, intervalSec * 1000);
}

main();
