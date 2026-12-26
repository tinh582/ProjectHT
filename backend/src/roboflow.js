import crypto from 'node:crypto';
import { HttpError } from './http.js';

const ROBOFLOW_API_KEY = process.env.ROBOFLOW_API_KEY || 'UPHbYkgFOUsEMnAi67FN';
const ROBOFLOW_WORKSPACE = process.env.ROBOFLOW_WORKSPACE || 'asdfg-qwerty';
const ROBOFLOW_WORKFLOW_ID = process.env.ROBOFLOW_WORKFLOW_ID || 'custom-workflow-2';
const ROBOFLOW_ENDPOINT = `https://serverless.roboflow.com/${ROBOFLOW_WORKSPACE}/workflows/${ROBOFLOW_WORKFLOW_ID}`;

// 1x1 transparent PNG used exclusively to keep the Roboflow Serverless container warm
const WARMUP_PIXEL_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CACHE_MAX_ENTRIES = 100;
const WARMUP_COOLDOWN_MS = 90 * 1000; // Prevent excessive warmup pings (max 1 per 90s)

const plateCache = new Map();
const inFlightRequests = new Map();
let lastWarmupAt = 0;
let activeWarmupPromise = null;

function hashImageBase64(base64Value) {
  return crypto.createHash('sha256').update(base64Value).digest('hex');
}

function getCachedPlate(hash) {
  const entry = plateCache.get(hash);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    plateCache.delete(hash);
    return null;
  }
  return entry.plate;
}

function setCachedPlate(hash, plate) {
  if (plateCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = plateCache.keys().next().value;
    if (oldestKey) plateCache.delete(oldestKey);
  }
  plateCache.set(hash, { plate, expiresAt: Date.now() + CACHE_TTL_MS });
}

/**
 * Lightweight warmup call that boots/keeps the Roboflow Serverless workflow container hot.
 * Rate-limited with a 90-second cooldown unless force=true.
 */
export async function warmUpRoboflow({ force = false } = {}) {
  const now = Date.now();
  if (!force && lastWarmupAt && now - lastWarmupAt < WARMUP_COOLDOWN_MS) {
    return { warmed: true, skipped: true, elapsedMs: 0 };
  }
  if (activeWarmupPromise) {
    return activeWarmupPromise;
  }

  const startedAt = Date.now();
  activeWarmupPromise = (async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 22000);
    try {
      const response = await fetch(ROBOFLOW_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${ROBOFLOW_API_KEY}`,
        },
        body: JSON.stringify({
          inputs: {
            image: {
              type: 'base64',
              value: WARMUP_PIXEL_BASE64,
            },
          },
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      lastWarmupAt = Date.now();
      return {
        warmed: response.ok,
        status: response.status,
        elapsedMs: Date.now() - startedAt,
      };
    } catch (err) {
      clearTimeout(timeoutId);
      return {
        warmed: false,
        error: err?.name === 'AbortError' ? 'Timeout' : err?.message || 'Warmup failed',
        elapsedMs: Date.now() - startedAt,
      };
    } finally {
      activeWarmupPromise = null;
    }
  })();

  return activeWarmupPromise;
}

/**
 * Extracts license plate text from a base64 encoded image using Roboflow custom-workflow-2.
 * Includes SHA-256 response caching and in-flight request deduplication for rapid demo scans.
 * @param {string} rawImageInput - Base64 image data (with or without data URL prefix).
 * @param {number} maxRetries - Maximum retry attempts for transient failures.
 * @returns {Promise<{ success: boolean, plate?: string, error?: string, cached?: boolean }>}
 */
export async function extractLicensePlate(rawImageInput, maxRetries = 1) {
  if (!rawImageInput || typeof rawImageInput !== 'string') {
    throw new HttpError(400, 'Hình ảnh không hợp lệ.');
  }

  // Strip data URL prefix if present
  let base64Value = rawImageInput;
  if (base64Value.includes('base64,')) {
    base64Value = base64Value.split('base64,')[1];
  }
  base64Value = base64Value.trim();

  if (!base64Value) {
    throw new HttpError(400, 'Dữ liệu hình ảnh trống.');
  }

  const imageHash = hashImageBase64(base64Value);
  const cachedPlate = getCachedPlate(imageHash);
  if (cachedPlate) {
    return {
      success: true,
      plate: cachedPlate,
      cached: true,
    };
  }

  // Deduplicate simultaneous identical scans
  if (inFlightRequests.has(imageHash)) {
    return inFlightRequests.get(imageHash);
  }

  const runExtraction = (async () => {
    const payload = {
      inputs: {
        image: {
          type: 'base64',
          value: base64Value,
        },
      },
    };

    let lastError = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 22000);
      try {
        const response = await fetch(ROBOFLOW_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${ROBOFLOW_API_KEY}`,
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          const errorText = await response.text().catch(() => '');
          // Don't waste time retrying permanent 4xx client/auth errors
          if (response.status >= 400 && response.status < 500) {
            throw Object.assign(
              new Error(`Roboflow returned status ${response.status}: ${errorText}`),
              { noRetry: true }
            );
          }
          throw new Error(`Roboflow returned status ${response.status}: ${errorText}`);
        }

        // Successful call proves container is warm
        lastWarmupAt = Date.now();

        const result = await response.json();
        const outputs = result?.outputs;

        if (!Array.isArray(outputs) || outputs.length === 0) {
          return {
            success: false,
            error: 'Không nhận diện được phản hồi từ hệ thống OCR.',
          };
        }

        const plateData = outputs[0]?.license_plate_number;
        let plateText = '';

        if (Array.isArray(plateData) && plateData.length > 0) {
          plateText = plateData.join(' ').trim().toUpperCase();
        } else if (typeof plateData === 'string' && plateData.trim()) {
          plateText = plateData.trim().toUpperCase();
        }

        if (!plateText) {
          return {
            success: false,
            error: 'Không tìm thấy biển số xe trong ảnh. Vui lòng tải ảnh rõ nét chụp trực diện biển số xe.',
          };
        }

        // Remove any unwanted markdown or tags if leaked
        plateText = plateText.replace(/[`*#]/g, '').trim();

        setCachedPlate(imageHash, plateText);

        return {
          success: true,
          plate: plateText,
          cached: false,
        };
      } catch (err) {
        clearTimeout(timeoutId);
        lastError = err;
        if (err?.noRetry) break;
        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        }
      }
    }

    console.error('Failed Roboflow plate extraction:', lastError);
    return {
      success: false,
      error: 'Không thể kết nối đến máy chủ nhận diện biển số xe. Vui lòng thử lại sau.',
    };
  })();

  inFlightRequests.set(imageHash, runExtraction);
  try {
    return await runExtraction;
  } finally {
    inFlightRequests.delete(imageHash);
  }
}
