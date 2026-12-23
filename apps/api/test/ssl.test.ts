import { strictSsl } from '@sc/db';
import { describe, expect, it } from 'vitest';

describe('the database address', () => {
  it('keeps checking the server once pg 9 makes require weaker', () => {
    expect(strictSsl('postgresql://u:p@ep-x.neon.tech/companion?sslmode=require')).toBe('postgresql://u:p@ep-x.neon.tech/companion?sslmode=verify-full');
    expect(strictSsl('postgresql://u:p@h/db?channel_binding=require&sslmode=prefer&x=1')).toBe('postgresql://u:p@h/db?channel_binding=require&sslmode=verify-full&x=1');
    expect(strictSsl('postgresql://u:p@h/db?sslmode=verify-ca')).toBe('postgresql://u:p@h/db?sslmode=verify-full');
  });

  it('leaves other addresses alone', () => {
    for (const url of [
      'postgresql://u:p@localhost:5432/companion',
      'postgresql://u:p@h/db?sslmode=disable',
      'postgresql://u:p@h/db?sslmode=verify-full',
      'postgresql://u:p@h/db?uselibpqcompat=true&sslmode=require',
      'postgresql://u:p@h/db?gssencmode=require',
    ]) {
      expect(strictSsl(url)).toBe(url);
    }
  });
});
