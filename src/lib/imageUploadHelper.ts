/**
 * Client-side image upload preparation helper:
 * Validates JPG/PNG/WebP files, preserves transparency where possible,
 * and resizes oversized images on canvas before sending to RIVO upload endpoints.
 */

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 MB pre-resize cap

export async function prepareUploadImageDataUrl(
  file: File,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<string> {
  if (!file) {
    throw new Error('Please choose an image file.');
  }
  if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
    throw new Error('Unsupported format. Please select a PNG, JPG, or WebP image.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Image file is too large (max 10 MB before compression).');
  }

  const maxDim = Math.max(128, Math.min(1080, options.maxDimension ?? 512));
  const quality = Math.max(0.5, Math.min(0.95, options.quality ?? 0.88));

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode the selected image file.'));
      el.src = objectUrl;
    });

    const srcW = Math.max(1, img.naturalWidth || img.width || 256);
    const srcH = Math.max(1, img.naturalHeight || img.height || 256);
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const dstW = Math.max(64, Math.round(srcW * scale));
    const dstH = Math.max(64, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas image processing is not supported in this browser.');
    }
    ctx.clearRect(0, 0, dstW, dstH);
    ctx.drawImage(img, 0, 0, dstW, dstH);

    let dataUrl = canvas.toDataURL('image/webp', quality);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/png');
    }
    if (dataUrl.length > 2_400_000) {
      dataUrl = canvas.toDataURL('image/webp', 0.72);
    }
    if (dataUrl.length > 2_400_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
