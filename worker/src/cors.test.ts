import { describe, expect, it } from 'vitest';
import { corsHeaders, isOriginAllowed, parseAllowedOrigins } from './cors';

const allowed = parseAllowedOrigins(' https://dominikloza.github.io/ , http://localhost:5173,, ');

describe('parseAllowedOrigins', () => {
  it('przycina spacje, końcowe ukośniki i pomija puste wpisy', () => {
    expect([...allowed]).toEqual(['https://dominikloza.github.io', 'http://localhost:5173']);
  });
});

describe('isOriginAllowed', () => {
  it.each(['https://dominikloza.github.io', 'http://localhost:5173'])('akceptuje %s', (origin) => {
    expect(isOriginAllowed(origin, allowed)).toBe(true);
  });

  it.each([
    null,
    'null',
    'https://evil.github.io',
    'https://dominikloza.github.io.evil.com',
    'http://dominikloza.github.io',
    'http://localhost:3000',
  ])('odrzuca %j', (origin) => {
    expect(isOriginAllowed(origin, allowed)).toBe(false);
  });
});

describe('corsHeaders', () => {
  it('zwraca konkretny origin (nigdy „*”) i Vary: Origin', () => {
    const headers = corsHeaders('http://localhost:5173');
    expect(headers['Access-Control-Allow-Origin']).toBe('http://localhost:5173');
    expect(headers.Vary).toBe('Origin');
  });
});
