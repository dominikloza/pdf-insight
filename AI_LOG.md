# AI_LOG — PDF Insight

Dziennik pracy z AI prowadzony na bieżąco (wymóg CLAUDE.md §7).

## Narzędzia i modele AI

| Rola                     | Narzędzie / model                                                       |
| ------------------------ | ----------------------------------------------------------------------- |
| Asystent programistyczny | Claude Code (rozszerzenie VS Code), model Claude Opus 5.5               |
| LLM na backendzie        | Google Gemini Flash (darmowy tier Google AI Studio) — Structured Output |

---

## Etap 1 — Inicjalizacja projektu i decyzja architektoniczna (2026-11-30)

### Prompt

> Przeczytaj CLAUDE.md i potwierdź reguły. Zaproponuj najprostszy w deployu backend proxy oraz darmowy
> model LLM wspierający Structured Outputs / JSON Mode. Zainicjuj Vite + React + TS (strict) + Tailwind +
> Zod + pdfjs-dist + ESLint + Prettier + Vitest, strukturę `src/components|lib|api`, `.env.example`,
> `.gitignore`, `base` pod GitHub Pages i workflow lint → test → build → deploy.

### Decyzja: architektura

```
Przeglądarka (GitHub Pages, statyczny React)
  │  1. pdfjs-dist wyciąga tekst lokalnie (plik PDF nie opuszcza przeglądarki)
  │  2. POST {fileName, pages, text} → VITE_API_URL
  ▼
Cloudflare Worker (proxy)
  │  CORS tylko dla <user>.github.io + localhost, limit długości tekstu, rate limiting,
  │  prompt systemowy z <document_content>…</document_content>, klucz API w `wrangler secret`
  ▼
Gemini API (responseMimeType: application/json + responseJsonSchema)
  ▼
Worker zwraca JSON → frontend waliduje Zod → przy błędzie 1 automatyczny retry → UI + eksport .json
```

**Dlaczego Cloudflare Workers:**

- Deploy jednym poleceniem (`wrangler deploy`), brak zimnego startu, darmowe 100 tys. żądań/dzień — z dużym zapasem na 14 dni demo.
- Sekrety (`wrangler secret put GEMINI_API_KEY`) nigdy nie trafiają do repo ani do bundla frontendu.
- Wbudowane Rate Limiting binding — podstawowy limit żądań bez zewnętrznej bazy.
- Alternatywy odrzucone: Vercel/Netlify Functions (dodatkowe konto i konfiguracja projektu), Supabase Edge Functions (zbędna baza), własny serwer (hosting, utrzymanie).

**Dlaczego Gemini Flash:**

- Darmowy tier bez karty kredytowej, limity wystarczające na demo rekrutacyjne.
- Natywne Structured Output (`responseJsonSchema`) — model jest ograniczany schematem podczas generowania, więc struktura (klucze, typy, enum `type`) jest gwarantowana. Zod na froncie i tak jest ostatnią linią obrony (długość `summary`, formaty dat i walut).
- Duże okno kontekstu — dokumenty kilkudziesięciostronicowe mieszczą się w jednym żądaniu (chunking F-08 dopiero jako SHOULD).
- Szybkie odpowiedzi — realne zmieszczenie się w 30 s z DoD.
- Ryzyko: darmowy tier Google może wykorzystywać dane do ulepszania modeli → stąd obowiązkowa informacja o prywatności w UI (CLAUDE.md §5.6). Nazwa modelu będzie zmienną środowiskową Workera, żeby łatwo przełączyć model przy zmianie limitów.
- Plan B: Groq (`openai/gpt-oss-120b`, `response_format: json_schema` w trybie strict) — bardzo szybki, ale niski limit tokenów/min na darmowym tierze.

### Decyzja: stack frontendu (wersje)

- Vite 8, React 19, Tailwind CSS 4 (plugin `@tailwindcss/vite`, bez `tailwind.config.js`), Zod 4, pdfjs-dist 6, Vitest 5, ESLint 10 (flat config) + typescript-eslint 8 (`strictTypeChecked`), Prettier 3.
- **TypeScript 6.0 zamiast 7.0:** szablon `create-vite` domyślnie daje TS 7 i oxlint, ale typescript-eslint wspiera TS `<6.1`. CLAUDE.md wymaga ESLint, więc TS przypięty do `~6.0.3`.
- Reguły ESLint egzekwują zasady z CLAUDE.md automatycznie: `no-explicit-any`, `no-console` (dozwolone tylko `warn`/`error`), zakaz `dangerouslySetInnerHTML` przez `no-restricted-syntax`.
- `tsconfig.app.json`: `strict: true` + `noUncheckedIndexedAccess` (bezpieczny dostęp do tablic, np. stron PDF).

### Decyzja: GitHub Pages

- `base` w `vite.config.ts` liczony z `GITHUB_REPOSITORY` (zmienna ustawiana automatycznie przez Actions), lokalnie domyślnie `/pdf-insight/`. Zmiana nazwy repo nie psuje deployu.
- Aplikacja jednoekranowa bez routera → brak problemu z History API i `404.html`.
- `VITE_API_URL` w CI pochodzi z **Repository variable** (`vars.VITE_API_URL`) — to publiczny adres Workera, nie sekret.
- Workflow: osobne joby `lint` (ESLint + Prettier + `tsc`) → `test` → `build` → `deploy` połączone `needs`, więc błąd na dowolnym etapie blokuje deploy. Na PR uruchamiają się tylko lint/test/build.
- `.gitattributes` wymusza LF — na Windows `prettier --check` w CI nie wywali się na CRLF.

### Gdzie AI się pomyliło i jak to poprawiliśmy

1. **Podatna wersja pdfjs-dist.** Zainstalowałem `pdfjs-dist@^5` z przyzwyczajenia; `npm audit` zgłosił lukę _high_ (GHSA-hq66-cqwq-w95j — wykonanie dowolnego JS przy otwarciu złośliwego PDF). Dla aplikacji przyjmującej PDF-y od obcych osób to krytyczne → podniesione do `pdfjs-dist@^6.5`, `npm audit`: 0 podatności. Wniosek: `npm audit` po każdej instalacji.
2. **Niekompatybilny domyślny szablon.** `create-vite` 9 generuje TS 7 + oxlint; ślepe przyjęcie szablonu złamałoby wymóg ESLint (typescript-eslint nie obsługuje TS 7). Wykryte przez sprawdzenie `peerDependencies` przed instalacją.

### Tymczasowe ustępstwa (do usunięcia)

- ~~`vitest run --passWithNoTests`~~ — usunięte w Etapie 2.

### Repozytorium i deploy

- Repo: https://github.com/dominikloza/pdf-insight (publiczne — wymóg darmowego GitHub Pages).
- Pierwszy run: lint/test/build zielone, `configure-pages` czerwony, bo Pages nie było włączone (Settings → Pages → Source: GitHub Actions). Po włączeniu demo działa pod https://dominikloza.github.io/pdf-insight/.
- `VITE_API_URL` nie da się ustawić jako pustej Repository variable — i nie trzeba: niezdefiniowane `vars.X` daje pusty string. Zmienną ustawimy po deployu Workera; frontend pokaże czytelny błąd konfiguracji, gdy jej brakuje.

---

## Etap 2 — Schemat Zod i testy (2026-11-30)

### Prompt

> Lecimy z 2 krokiem (schemat Zod w `src/lib/` zgodny z CLAUDE.md §4 + testy Vitest: przypadki poprawne,
> braki danych jako null/[], błędne typy dokumentu, błędne daty i waluty).

### Kluczowe decyzje

- **Dwie warstwy schematu** (`src/lib/analysisSchema.ts`):
  - `aiAnalysisSchema` — to, co generuje LLM, **bez** `fileName` i `pages`. Te wartości zna frontend (plik, pdf.js), więc model ich nie zgaduje — mniej miejsca na halucynacje.
  - `analysisResultSchema` — pełna struktura z §4, eksportowana do `.json`. `buildAnalysisResult()` łączy oba źródła i ustala kolejność kluczy jak w specyfikacji.
- **Brak informacji = jawne `null` / `[]`.** Brakujący klucz to błąd (model zgubił pole), a nie „brak danych”. Pusty string też jest błędem — zamiast `""` ma być `null`.
- **Nieznane klucze są usuwane** (domyślne `z.object`), więc do UI i eksportu trafia wyłącznie to, co opisuje schemat.
- **Daty:** `z.iso.date()` z Zod 4 sprawdza kalendarz (odrzuca `2026-02-30` i `2026-02-29`, akceptuje `2028-02-29`) — bez własnego parsera.
- **Język i waluta: jawne listy kodów** (`src/lib/isoCodes.ts`) zamiast regexów — `"zz"` czy `"ABC"` mają poprawny kształt, ale nie są kodami ISO. Lista walut zawiera kilka niedawno wycofanych (BGN, HRK…), bo dokumenty mogą być starsze; pomija `XXX`/`XTS`.
- **Podsumowanie 3–5 zdań — własny licznik zdań** (`src/lib/sentences.ts`). `Intl.Segmenter` dzieli po każdej kropce, więc „Przykład sp. z o.o.” czy „prof. Nowak” zawyżałyby liczbę zdań i poprawne odpowiedzi szłyby do retry. Heurystyka: granica = znak końca zdania + (koniec tekstu | spacja i wielka litera), z wyjątkiem inicjałów i tytułów. „r.” na końcu zdania (np. „do 31.12.2026 r. Wynagrodzenie…”) celowo **jest** granicą — to bardzo częsty polski wzorzec.
- **Komunikaty błędów walidacji po polsku** (opcja `error` w Zod 4).
- **Testy:** 75 przypadków w `analysisSchema.test.ts` i `sentences.test.ts`; `--passWithNoTests` usunięte z `npm test`.

### Gdzie AI się pomyliło i jak to poprawiliśmy

1. **Vitest na Windows: „Cannot read properties of undefined (reading 'config')”.** Wszystkie testy padały już na `describe`. Przyczyna: terminal startuje z `c:\…` (mała litera dysku), a Vitest rozwiązuje moduły jako `C:/…` — w pulach `forks`/`threads` moduł `vitest` ładował się dwukrotnie. Pierwsza próba (`test.root` z wielką literą) **nie zadziałała**, bo konfiguracja ładuje się po starcie procesu. Diagnoza: uruchomienie z `C:\` → 75/75 zielone. Rozwiązanie: `pool: 'vmThreads'` tylko na `win32`; CI na Linuksie zostaje przy `forks`.
2. **`z.number().finite()` jest w Zod 4 przestarzałe** (wyłapał to ESLint `no-deprecated`) — `z.number()` sam odrzuca `NaN`/`Infinity`, co potwierdzają testy.
