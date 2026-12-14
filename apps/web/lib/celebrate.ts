'use client';

const COLORS = ['#2563eb', '#172554', '#f59e0b', '#fbbf24', '#22c55e', '#a78bfa', '#38bdf8'];

/**
 * A small burst of confetti and stars from an element (or the middle of the screen), for things worth a moment:
 * a session done, a review finished, a perfect quiz. Nothing happens for people who ask their device for less motion.
 */
export function celebrate(from?: Element | null, { count = 26, power = 1 }: { count?: number; power?: number } = {}) {
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = from?.getBoundingClientRect();
  const x = box ? box.left + box.width / 2 : window.innerWidth / 2;
  const y = box ? box.top + box.height / 2 : window.innerHeight / 3;
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:70;overflow:hidden';
  document.body.appendChild(layer);
  const done: Promise<unknown>[] = [];
  for (let i = 0; i < count; i++) {
    const bit = document.createElement('span');
    const size = 5 + Math.random() * 6;
    const star = i % 6 === 0;
    const round = i % 3 === 0;
    bit.style.cssText = [
      'position:absolute', `left:${x}px`, `top:${y}px`, `width:${star ? size * 1.6 : size}px`,
      `height:${star ? size * 1.6 : round ? size : size * 0.45}px`, `background:${COLORS[i % COLORS.length]}`,
      `border-radius:${round ? '50%' : '2px'}`,
      star ? 'clip-path:polygon(50% 0,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0 50%,38% 38%)' : '',
    ].join(';');
    layer.appendChild(bit);
    const angle = Math.random() * Math.PI * 2;
    const reach = (50 + Math.random() * 110) * power;
    const dx = Math.cos(angle) * reach;
    const dy = Math.sin(angle) * reach - 50 * power;
    const spin = (Math.random() - 0.5) * 720;
    const animation = bit.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.4) rotate(0deg)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(calc(-50% + ${dx * 1.15}px), calc(-50% + ${dy + 110 * power}px)) scale(0.8) rotate(${spin}deg)`, opacity: 0 },
      ],
      { duration: 900 + Math.random() * 700, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'forwards' },
    );
    done.push(animation.finished.catch(() => undefined));
  }
  void Promise.all(done).finally(() => layer.remove());
}
