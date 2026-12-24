'use client';

import { useEffect } from 'react';
import { readAppNote } from '@/lib/alarm';

/** Takes what the Android app wrote in the address when it opened the site (see lib/alarm). On every page: it may open signed out. */
export function AppNote() {
  useEffect(() => {
    readAppNote();
    // A page that is open gets a note too, when a sound was picked in the app. Going back takes the note's own entry out of the history.
    const added = () => {
      if (readAppNote()) window.history.back();
    };
    window.addEventListener('hashchange', added);
    return () => window.removeEventListener('hashchange', added);
  }, []);
  return null;
}
