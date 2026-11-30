/**
 * CORS ograniczony do jawnej listy originów (CLAUDE.md §5.2).
 * Porównujemy cały origin (schemat + host + port), bez dopasowań wildcard/prefiksowych —
 * „https://dominikloza.github.io.evil.com” nie przejdzie.
 */

export function parseAllowedOrigins(value: string): ReadonlySet<string> {
  return new Set(
    value
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter((origin) => origin.length > 0),
  );
}

export function isOriginAllowed(
  origin: string | null,
  allowedOrigins: ReadonlySet<string>,
): origin is string {
  return origin !== null && allowedOrigins.has(origin);
}

export function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
