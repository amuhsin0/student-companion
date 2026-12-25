import { useId } from 'react';

/** The moon, the sun, the cloud and its arrow. Which of them show, and how they move, is in globals.css (.net). */
export function Sky({ className = '' }: { className?: string }) {
  const id = 'net' + useId().replace(/[^a-z0-9]/gi, '');
  return (
    <svg viewBox="0 0 44 32" aria-hidden className={`shrink-0 ${className}`}>
      <defs>
        <radialGradient id={id}>
          <stop stopColor="#ffe08a" stopOpacity=".75" />
          <stop offset="1" stopColor="#ffe08a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="net-stars" fill="#fff">
        <path d="M36 3.2q.4 2.4 2.8 2.8-2.4.4-2.8 2.8Q35.6 6.4 33.2 6q2.4-.4 2.8-2.8Z" />
        <path d="M5 4.4q.3 1.7 2 2-1.7.3-2 2-.3-1.7-2-2 1.7-.3 2-2Z" />
        <circle cx="29" cy="9" r=".9" />
      </g>
      <g className="net-moon">
        <circle cx="17" cy="14" r="14" fill={`url(#${id})`} />
        <path d="M25.7 15.7A9.3 9.3 0 1 1 15.6 5.5a7.3 7.3 0 0 0 10.1 10.2Z" fill="#ffd34a" />
      </g>
      <g className="net-sun">
        <circle cx="17" cy="14" r="14" fill={`url(#${id})`} />
        <g className="net-rays" stroke="#ffc92e" strokeWidth="2.3" strokeLinecap="round">
          <path d="M17 2.5v2M17 23.5v2M5.5 14h2M26.5 14h2M8.9 5.9l1.4 1.4M23.7 20.7l1.4 1.4M8.9 22.1l1.4-1.4M23.7 7.3l1.4-1.4" />
        </g>
        <circle cx="17" cy="14" r="6.3" fill="#ffc92e" />
      </g>
      <g className="net-cloud">
        <path d="M20 28.5a5.6 5.6 0 0 1-.4-11.2 8 8 0 0 1 15-1.3 6.3 6.3 0 0 1 .6 12.5Z" fill="#fff" />
        <path className="net-up" d="M27.5 25.8v-6.6M24.6 21.8l2.9-2.9 2.9 2.9" fill="none" stroke="#1d4ed8" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        <path className="net-down" d="M27.5 18.9v6.6M24.6 22.9l2.9 2.9 2.9-2.9" fill="none" stroke="#1d4ed8" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
