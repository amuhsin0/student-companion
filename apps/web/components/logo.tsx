import { useId } from 'react';

const CAP = 'M580 44Q598 36 616 44L1050 258Q1072 275 1050 290L846 386C840 330 740 272 575 272C410 272 320 320 305 372L144 295Q122 280 144 264Z';
const Z = 'M250 524C285 440 310 395 340 365C380 330 470 312 575 312C720 312 827 365 827 440C827 480 805 510 780 538L512 818H790Q860 818 924 810L882 886C740 890 640 940 562 1022C480 940 370 892 229 888C232 850 250 825 275 800C300 775 330 755 360 727L617 476H430C350 476 300 493 250 524Z';
const BOOK = 'M48 1060L130 935Q145 912 175 912C340 912 500 970 562 1088C625 970 770 912 950 912Q978 912 990 930L1078 1060C900 1010 690 1030 562 1135C440 1030 240 1015 48 1060Z';
/** The tassel and the star, bolder than on the big logo, so that they still show when the logo is small. */
const GOLD =
  'M850 158C905 158 951 200 951 262V376A53 53 0 0 1 951 464L996 535Q999 572 923 573Q847 572 850 535L895 464A53 53 0 0 1 895 376V262C895 215 890 180 850 158ZM905 575Q925 680 1030 700Q925 720 905 825Q885 720 780 700Q885 680 905 575Z';

/** ZANORA's logo (the Z under a graduation cap, on an open book) in white on the logo's blue: as sharp at 28 px as at 280, and as clear in the dark as in the light. */
export function Logo({ className = '' }: { className?: string }) {
  const id = 'logo' + useId().replace(/[^a-z0-9]/gi, '');
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={`shrink-0 ${className}`}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#3b7bff" />
          <stop offset="1" stopColor="#1130b0" />
        </linearGradient>
      </defs>
      <rect width="100" height="100" rx="27" fill={`url(#${id})`} />
      <rect x=".75" y=".75" width="98.5" height="98.5" rx="26.25" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth="1.5" />
      <g transform="translate(12.5 11.5) scale(.0655)">
        <path d={CAP} fill="#fff" />
        <path d={Z} fill="#fff" />
        <path d={BOOK} fill="#8fd3ff" />
        <path d={GOLD} fill="#ffc92e" />
      </g>
    </svg>
  );
}
