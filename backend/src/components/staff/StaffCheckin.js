import express from 'express';
import { HttpError, requireText } from '../../http.js';
import { extractLicensePlate } from '../../roboflow.js';
import { runSql, sqlVal } from '../../nativeSql.js';
const router = express.Router();

router.post('/extract-plate', async (req, res) => {
  const image = req.body?.image;
  if (!image) {
    throw new HttpError(400, 'Vui lòng cung cấp hình ảnh để nhận diện biển số xe.');
  }
  const t0 = Date.now();
  const result = await extractLicensePlate(image);
  const elapsedMs = Date.now() - t0;
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error, elapsedMs });
  }
  res.json({ success: true, plate: result.plate, elapsedMs });
});

// Copy-pasteable Supabase SQL Editor query:
// SELECT public.transition_parking_session('30G-688.86', NULL);
router.post('/', async (req, res) => {
  let plate = req.body.plateInput;

  if (!plate && req.body.image) {
    const scanResult = await extractLicensePlate(req.body.image);
    if (!scanResult.success || !scanResult.plate) {
      throw new HttpError(400, scanResult.error || 'Không nhận diện được biển số từ ảnh.');
    }
    plate = scanResult.plate;
  }

  const cleanPlate = requireText(plate, 'License plate', 30).toUpperCase();
  const { data: result } = await runSql(
    req.db,
    `SELECT public.transition_parking_session(${sqlVal(cleanPlate)}, NULL);`
  );

  // Persist captured plate image on the latest parking session (entry_image on check-in, exit_image on check-out)
  const capturedImage = typeof req.body.capturedImage === 'string' && req.body.capturedImage.trim()
    ? req.body.capturedImage.trim()
    : (typeof req.body.image === 'string' && req.body.image.trim() ? req.body.image.trim() : null);

  if (capturedImage && capturedImage.length <= 2_500_000) {
    try {
      const { data: latestSession } = await runSql(
        req.db,
        `SELECT ps.id, ps.status
         FROM public.parking_sessions ps
         INNER JOIN public.vehicles v ON v.id = ps.vehicle_id
         WHERE UPPER(v.plate) = ${sqlVal(cleanPlate)}
         ORDER BY ps.created_at DESC, ps.entry_time DESC
         LIMIT 1;`,
        { maybeSingle: true }
      );
      if (latestSession?.id) {
        const col = latestSession.status === 'active' ? 'entry_image' : 'exit_image';
        await runSql(
          req.db,
          `UPDATE public.parking_sessions
           SET ${col} = ${sqlVal(capturedImage)}
           WHERE id = ${sqlVal(latestSession.id)};`
        );
      }
    } catch {
      // Graceful fallback if entry_image / exit_image columns have not been migrated yet
    }
  }

  res.json({ logMessage: result.message, plate: cleanPlate });
});
export default router;
