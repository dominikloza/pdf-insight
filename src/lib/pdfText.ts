import { AppError } from './errors';

export interface ExtractedPdf {
  /** Tekst każdej strony, w kolejności. */
  pages: string[];
  pageCount: number;
}

const PDF_HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
/** Specyfikacja PDF dopuszcza śmieci przed nagłówkiem — szukamy go w pierwszym 1 KB. */
const HEADER_SEARCH_BYTES = 1024;

export function hasPdfHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length - PDF_HEADER.length, HEADER_SEARCH_BYTES);
  for (let offset = 0; offset <= limit; offset += 1) {
    if (PDF_HEADER.every((byte, index) => bytes[offset + index] === byte)) return true;
  }
  return false;
}

/**
 * F-02: odczyt tekstu w przeglądarce (plik PDF nie opuszcza urządzenia — do API idzie tylko tekst).
 *
 * pdf.js ładujemy dynamicznie: ~400 KB nie spowalnia pierwszego wyświetlenia strony.
 * Worker importujemy przez `?url` — Vite kopiuje go do `dist/assets` z hashem i poprawnym prefiksem
 * `base` (/pdf-insight/), więc działa pod podścieżką GitHub Pages (CLAUDE.md §3, pułapka 4).
 */
export async function extractPdfText(data: ArrayBuffer): Promise<ExtractedPdf> {
  const bytes = new Uint8Array(data);
  if (!hasPdfHeader(bytes)) {
    throw new AppError('PDF_INVALID', 'Plik nie jest prawidłowym dokumentem PDF.', false);
  }

  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  // pdf.js 6 nie używa już eval (opcja isEvalSupported zniknęła); XFA wyłączamy — potrzebujemy tylko tekstu.
  const loadingTask = pdfjs.getDocument({ data: bytes, enableXfa: false });

  let document: Awaited<typeof loadingTask.promise>;
  try {
    document = await loadingTask.promise;
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'PasswordException') {
      throw new AppError(
        'PDF_PASSWORD',
        'Ten PDF jest zabezpieczony hasłem. Usuń hasło i wgraj plik ponownie.',
        false,
      );
    }
    throw new AppError(
      'PDF_INVALID',
      'Nie udało się odczytać pliku PDF — może być uszkodzony.',
      false,
    );
  }

  try {
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(
        content.items
          .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
          .join(''),
      );
      page.cleanup();
    }
    return { pages, pageCount: document.numPages };
  } finally {
    // Zwalnia dokument i workera pdf.js (w v6 destroy() jest na zadaniu ładowania).
    await loadingTask.destroy();
  }
}
