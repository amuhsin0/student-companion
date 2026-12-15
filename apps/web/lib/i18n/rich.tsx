import { Fragment, type ReactNode } from 'react';

/** Fills a message's {slots} with text or elements (a link, a bold name), for messages that hold more than words. */
export function rich(text: string, slots: Record<string, ReactNode>): ReactNode {
  return text.split(/(\{\w+\})/g).map((piece, i) => {
    const key = /^\{(\w+)\}$/.exec(piece)?.[1];
    return <Fragment key={i}>{key && key in slots ? slots[key] : piece}</Fragment>;
  });
}
