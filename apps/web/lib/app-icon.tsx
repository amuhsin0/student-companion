import { ImageResponse } from 'next/og';

/**
 * The app's icon, drawn in code so every size is sharp: an open book on a blue gradient.
 * maskable: Android crops icons to circles or squircles, so the book is kept inside the middle 60% and the colour fills the edges.
 */
export function appIcon(size: number, { maskable = false, rounded = true } = {}) {
  const book = Math.round(size * (maskable ? 0.42 : 0.56));
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(135deg, #172554 0%, #1e40af 45%, #2563eb 100%)',
          borderRadius: maskable || !rounded ? 0 : size * 0.22,
        }}
      >
        <svg width={book} height={book} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 7v14" />
          <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
