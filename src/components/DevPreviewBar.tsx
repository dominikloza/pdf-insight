import { PREVIEW_STATES } from '../lib/devPreview';

/**
 * TYLKO DEV (break-ui): przełącznik stanów na dole ekranu. Celowo neutralny i bez animacji —
 * to narzędzie, nie część projektu. Wybór trzyma się w URL, więc przeładowanie go nie gubi.
 */
export function DevPreviewBar() {
  const current = new URLSearchParams(window.location.search).get('preview');
  const links = ['live', ...PREVIEW_STATES];

  return (
    // Zewnętrzny kontener ma szerokość ekranu (inset-x-3), wewnętrzny przewija się w poziomie —
    // pasek nigdy nie rozpycha strony (wcześniej w-max wychodził poza 360 px).
    <nav
      aria-label="Podgląd stanów (tylko dev)"
      className="pointer-events-none fixed inset-x-3 bottom-3 z-50 flex justify-center"
    >
      <div className="pointer-events-auto flex max-w-full gap-1 overflow-x-auto rounded-full bg-neutral-800/90 p-1 font-sans text-xs text-white shadow-lg">
        {links.map((state) => {
          const active = (current ?? 'live') === state;
          return (
            <a
              key={state}
              href={state === 'live' ? '?' : `?preview=${state}`}
              aria-current={active ? 'page' : undefined}
              className={`rounded-full px-3 py-1.5 whitespace-nowrap ${active ? 'bg-white text-neutral-900' : 'hover:bg-white/15'}`}
            >
              {state}
            </a>
          );
        })}
      </div>
    </nav>
  );
}
