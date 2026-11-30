import type { ScanImage } from './analysisSchema';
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
 * pdf.js ładujemy dynamicznie: ~400 KB nie spowalnia pierwszego wyświetlenia strony.
 * Worker importujemy przez `?url` — Vite kopiuje go do `dist/assets` z hashem i poprawnym prefiksem
 * `base` (/pdf-insight/), więc działa pod podścieżką GitHub Pages (CLAUDE.md §3, pułapka 4).
 */
async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

/** F-02: odczyt tekstu w przeglądarce (plik PDF nie opuszcza urządzenia — do API idzie tylko tekst). */
export async function extractPdfText(data: ArrayBuffer): Promise<ExtractedPdf> {
  const bytes = new Uint8Array(data);
  if (!hasPdfHeader(bytes)) {
    throw new AppError('PDF_INVALID', 'Plik nie jest prawidłowym dokumentem PDF.', false);
  }

  const pdfjs = await loadPdfjs();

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

export interface RenderedScan {
  images: ScanImage[];
  /** Liczba wszystkich stron dokumentu (renderujemy najwyżej `maxPages` pierwszych). */
  pageCount: number;
}

/** ~150 DPI dla A4 — czytelne dla modelu, a JPEG strony ma zwykle 150–350 KB. */
const SCAN_TARGET_WIDTH = 1240;
const SCAN_JPEG_QUALITY = 0.72;

function canvasToBase64Jpeg(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new AppError('PDF_INVALID', 'Nie udało się przygotować obrazu strony.', false));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          // readAsDataURL zwraca "data:image/jpeg;base64,<dane>" — bierzemy samą część base64.
          const result = typeof reader.result === 'string' ? reader.result : '';
          resolve(result.split(',')[1] ?? '');
        };
        reader.onerror = () => {
          reject(new AppError('PDF_INVALID', 'Nie udało się przygotować obrazu strony.', false));
        };
        reader.readAsDataURL(blob);
      },
      'image/jpeg',
      SCAN_JPEG_QUALITY,
    );
  });
}

/**
 * F-10: dla skanu bez warstwy tekstowej renderuje pierwsze `maxPages` stron do JPEG (base64),
 * które Worker przekazuje modelowi do odczytu (OCR). Renderowanie odbywa się w przeglądarce.
 */
export async function renderPdfPages(data: ArrayBuffer, maxPages: number): Promise<RenderedScan> {
  const pdfjs = await loadPdfjs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(data), enableXfa: false });
  try {
    const pdf = await loadingTask.promise;
    const count = Math.min(pdf.numPages, maxPages);
    const images: ScanImage[] = [];
    for (let pageNumber = 1; pageNumber <= count; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, SCAN_TARGET_WIDTH / base.width) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
      images.push({ mimeType: 'image/jpeg', data: await canvasToBase64Jpeg(canvas) });
      page.cleanup();
      // Zwolnienie pamięci bitmapy (duże canvasy na telefonach szybko ją wyczerpują).
      canvas.width = 0;
      canvas.height = 0;
    }
    return { images, pageCount: pdf.numPages };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('PDF_INVALID', 'Nie udało się przygotować obrazów stron skanu.', false);
  } finally {
    await loadingTask.destroy();
  }
}
