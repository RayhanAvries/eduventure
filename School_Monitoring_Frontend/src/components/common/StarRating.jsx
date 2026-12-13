import React, { useState } from 'react';

/**
 * StarRating - bintang 1-5 (SVG, tanpa emoji).
 *   - Tampilan saja: <StarRating value={4} />
 *   - Pilihan:       <StarRating value={v} onChange={setV} labels={...} />
 */

export const STAR_LABELS = {
  1: 'Mulai Mengenal',
  2: 'Mulai Berkembang',
  3: 'Berkembang Sesuai Harapan',
  4: 'Berkembang Baik',
  5: 'Sangat Baik',
};

function Star({ filled, size }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className={`star-svg ${filled ? 'is-filled' : ''}`}>
      <path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z" />
    </svg>
  );
}

export default function StarRating({ value = 0, onChange = null, size = 20, labels = STAR_LABELS, name = 'Bintang' }) {
  const [hover, setHover] = useState(0);
  const current = Number(value) || 0;
  if (!onChange) {
    return (
      <span className="star-rating is-static" role="img" aria-label={`${current} dari 5 bintang`}>
        {[1, 2, 3, 4, 5].map((n) => <Star key={n} filled={n <= current} size={size} />)}
      </span>
    );
  }
  const shown = hover || current;
  return (
    <span className="star-rating" role="radiogroup" aria-label={name} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={current === n}
          aria-label={`${n} bintang: ${labels[n] || ''}`}
          title={`${n} bintang: ${labels[n] || ''}`}
          className="star-btn"
          onMouseEnter={() => setHover(n)}
          onFocus={() => setHover(n)}
          onBlur={() => setHover(0)}
          onClick={() => onChange(n)}
        >
          <Star filled={n <= shown} size={size} />
        </button>
      ))}
    </span>
  );
}
