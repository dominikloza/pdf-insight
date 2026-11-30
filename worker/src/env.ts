/**
 * Środowisko Workera. Własny typ zamiast wygenerowanego `Env`, bo:
 *  - `wrangler types` typuje `vars` jako literały (utrudnia testy z innymi wartościami),
 *  - sekret GEMINI_API_KEY nie występuje w wrangler.jsonc, więc generator go nie zna.
 */
export interface WorkerEnv {
  /** Sekret: `wrangler secret put GEMINI_API_KEY` lub worker/.dev.vars. */
  GEMINI_API_KEY?: string;
  /** Lista originów rozdzielona przecinkami, np. "https://user.github.io,http://localhost:5173". */
  ALLOWED_ORIGINS: string;
  /** Modele Gemini w kolejności priorytetu, rozdzielone przecinkami. */
  GEMINI_MODELS: string;
  /** Maksymalna długość tekstu dokumentu w znakach. */
  MAX_TEXT_CHARS: string;
  /** Opcjonalnie: MINIMAL | LOW | MEDIUM | HIGH — poziom „myślenia” Gemini (jakość kosztem czasu). */
  GEMINI_THINKING_LEVEL?: string;
  RATE_LIMITER: RateLimit;
}
