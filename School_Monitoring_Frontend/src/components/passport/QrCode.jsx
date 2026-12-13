import React, { useMemo } from 'react';
import { qrMatrix, qrSvgPath } from '../../utils/qrcode.js';

/** QR Code asli (bisa dipindai kamera) dalam bentuk SVG. */
export default function QrCode({ value, size = 120, dark = '#1e1b2e', quiet = 2, title = 'QR Code', className = '' }) {
  const matrix = useMemo(() => {
    if (!value) return null;
    try { return qrMatrix(String(value), 'M'); } catch (err) { return null; }
  }, [value]);
  if (!matrix) return null;
  const s = matrix.size + quiet * 2;
  return (
    <svg
      className={className}
      viewBox={`0 0 ${s} ${s}`}
      width={size}
      height={size}
      role="img"
      aria-label={title}
      shapeRendering="crispEdges"
    >
      <rect width={s} height={s} fill="#fff" />
      <path transform={`translate(${quiet} ${quiet})`} d={qrSvgPath(matrix)} fill={dark} />
    </svg>
  );
}
