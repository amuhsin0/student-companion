'use client';

import { useEffect } from 'react';
import { MARKS } from '@/lib/i18n/marks';

/** The piece of text that changes font as a whole, so one word or sentence never mixes two fonts: a whole AI answer (data-text), else the paragraph or heading, else just the element around the words. */
const pieceOf = (node: Node) => node.parentElement?.closest('[data-text]') ?? node.parentElement?.closest('p, h1, h2, h3, h4, td, th, dt, dd, blockquote') ?? node.parentElement;

const isField = (el: Element): el is HTMLInputElement | HTMLTextAreaElement => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;

function setMarked(el: Element, marked: boolean) {
  if (marked !== el.hasAttribute('data-marks')) el.toggleAttribute('data-marks', marked);
}

/**
 * Text from people and the AI Tutor (answers, notes, course names) can carry Arabic vowel marks, which Speda cannot draw
 * (see lib/i18n/marks). Such a piece of text is marked data-marks, and globals.css shows all of it in Noto Kufi Arabic.
 */
export function ArabicMarks() {
  useEffect(() => {
    const checkText = (node: Node) => {
      const piece = pieceOf(node);
      if (!piece) return;
      if (MARKS.test(node.nodeValue ?? '')) setMarked(piece, true);
      else if (piece.hasAttribute('data-marks')) setMarked(piece, MARKS.test(piece.textContent ?? ''));
    };
    const checkTree = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) return checkText(root);
      if (!(root instanceof Element)) return;
      if (MARKS.test(root.textContent ?? '')) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) checkText(walker.currentNode);
      } else {
        // New words without marks may have replaced the marked ones.
        const piece = root.closest('[data-marks]');
        if (piece && !isField(piece)) setMarked(piece, MARKS.test(piece.textContent ?? ''));
      }
      if (isField(root)) setMarked(root, MARKS.test(root.value));
      else root.querySelectorAll('input, textarea').forEach((f) => isField(f) && setMarked(f, MARKS.test(f.value)));
    };
    const typed = (e: Event) => {
      if (e.target instanceof Element && isField(e.target)) setMarked(e.target, MARKS.test(e.target.value));
    };
    checkTree(document.body);
    const watcher = new MutationObserver((changes) => {
      for (const c of changes) {
        if (c.type === 'characterData') checkText(c.target);
        else c.addedNodes.forEach(checkTree);
      }
    });
    watcher.observe(document.body, { childList: true, characterData: true, subtree: true });
    document.addEventListener('input', typed);
    document.addEventListener('focusin', typed);
    return () => {
      watcher.disconnect();
      document.removeEventListener('input', typed);
      document.removeEventListener('focusin', typed);
    };
  }, []);
  return null;
}
