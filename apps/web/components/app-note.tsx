'use client';

import { useEffect } from 'react';
import { readAppNote } from '@/lib/alarm';

/** Takes what the Android app wrote in the address when it opened the site (see lib/alarm). On every page: it may open signed out. */
export function AppNote() {
  useEffect(readAppNote, []);
  return null;
}
