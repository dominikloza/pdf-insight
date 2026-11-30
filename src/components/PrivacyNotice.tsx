import { ShieldIcon } from './icons';

/** CLAUDE.md §5.6: czytelna informacja, że treść pliku trafia do zewnętrznego API AI. */
export function PrivacyNotice() {
  return (
    <aside
      aria-labelledby="privacy-heading"
      className="flex gap-3 rounded-2xl border border-line bg-surface p-4 text-sm text-muted"
    >
      <ShieldIcon className="mt-0.5 size-5 shrink-0 text-accent" />
      <div className="min-w-0 space-y-1">
        <h2 id="privacy-heading" className="font-medium text-ink">
          Treść dokumentu trafia do zewnętrznego API AI
        </h2>
        <p className="max-w-[65ch]">
          Plik PDF jest odczytywany w Twojej przeglądarce, ale wyciągnięty z niego tekst — a w
          przypadku skanu bez warstwy tekstowej obrazy pierwszych stron — jest wysyłany przez nasz
          serwer pośredniczący do Google Gemini. Na darmowym planie Google może wykorzystywać
          przesłane treści do ulepszania swoich usług — nie wgrywaj dokumentów poufnych ani
          zawierających dane osobowe.
        </p>
        <p className="max-w-[65ch]">
          Wyniki ostatnich analiz zapisujemy wyłącznie lokalnie, w tej przeglądarce — możesz je
          usunąć w każdej chwili.
        </p>
      </div>
    </aside>
  );
}
