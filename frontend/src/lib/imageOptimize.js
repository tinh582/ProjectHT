/**
 * Resizes and compresses a license plate image client-side before sending to Roboflow AI.
 * Shrinks typical 1-2MB photos down to ~50-90KB (max 800px wide, JPEG 0.78) so upload
 * and inference are significantly faster while preserving sharp OCR characters.
 */
export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Không thể đọc file hình ảnh.'));
    reader.readAsDataURL(file);
  });
}

export async function optimizePlateImage(fileOrDataUrl, { maxWidth = 800, quality = 0.78 } = {}) {
  const dataUrl =
    typeof fileOrDataUrl === 'string'
      ? fileOrDataUrl
      : await readFileAsDataUrl(fileOrDataUrl);

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        if (!srcW || !srcH) {
          resolve(dataUrl);
          return;
        }
        const scale = srcW > maxWidth ? maxWidth / srcW : 1;
        const outW = Math.round(srcW * scale);
        const outH = Math.round(srcH * scale);

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, outW, outH);
        const optimized = canvas.toDataURL('image/jpeg', quality);
        // Only use optimized version if it actually reduced size or resized dimensions
        resolve(optimized && optimized.length < dataUrl.length ? optimized : (scale < 1 ? optimized : dataUrl));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
