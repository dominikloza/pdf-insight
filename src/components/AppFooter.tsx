export function AppFooter() {
  return (
    <footer className="border-t border-line pt-6 text-sm text-muted">
      <p className="max-w-[65ch]">
        Tekst dokumentu jest analizowany przez Google Gemini za pośrednictwem serwera Cloudflare.
        Wyniki generuje AI — sprawdź kluczowe dane w oryginale.
      </p>
      <p className="mt-2">
        <a
          href="https://github.com/dominikloza/pdf-insight"
          className="rounded font-medium text-accent underline decoration-accent/40 underline-offset-4 transition-colors hover:decoration-accent"
        >
          Kod źródłowy na GitHubie
        </a>
      </p>
    </footer>
  );
}
