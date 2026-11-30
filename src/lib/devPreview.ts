import type { AnalysisResult } from './analysisSchema';
import type { AnalysisProgress, AnalysisStage } from './analyzeDocument';
import { AppError } from './errors';
import type { AnalysisState } from './useAnalysis';

/**
 * TYLKO DEV (break-ui): podgląd stanów UI bez API, przez `?preview=<stan>`.
 * Ładowane dynamicznie w gałęzi `import.meta.env.DEV`, więc nie trafia do produkcyjnego bundla.
 */

export const PREVIEW_STATES = [
  'demo',
  'worst',
  'empty',
  'saved',
  'long',
  'scan',
  'ocr',
  'processing',
  'retrying',
  'parts',
  'merging',
  'error',
  'no-text',
] as const;
export type PreviewState = (typeof PREVIEW_STATES)[number];

/** Wynik z prawdziwego wywołania Gemini dla fixtures/Test_PDF_Insight_umowa_14-2026.pdf (skrócony). */
const DEMO: AnalysisResult = {
  document: {
    fileName: 'przyklad-umowa.pdf',
    pages: 12,
    language: 'pl',
    type: 'umowa',
    title: 'Umowa ramowa nr 14/2026 o wdrożenie i utrzymanie systemu CRM',
    date: '2026-03-12',
  },
  summary:
    'Umowa ramowa nr 14/2026 o wdrożenie i utrzymanie systemu CRM została zawarta w Gdańsku w dniu 12.03.2026 r. pomiędzy Nordwave Logistics sp. z o.o. a Kwadrat Software S.A. Wynagrodzenie ryczałtowe za realizację wdrożenia wynosi 184 500,00 zł netto, powiększone o podatek VAT w stawce 23%. Okres obowiązywania umowy ustalono od 1 kwietnia 2026 r. do 31 marca 2028 r. z możliwością automatycznego przedłużenia. Planowany termin uruchomienia produkcyjnego systemu przypada na 12 października 2026 r.',
  keyPoints: [
    'Wynagrodzenie ryczałtowe za wdrożenie wynosi 184 500,00 zł netto.',
    'Okres obowiązywania umowy od 1 kwietnia 2026 r. do 31 marca 2028 r.',
    'Planowany termin uruchomienia Go-live systemu to 12 października 2026 r.',
    'Abonament miesięczny za usługi utrzymania wynosi 12 300,00 PLN netto.',
  ],
  entities: {
    organizations: ['Nordwave Logistics sp. z o.o.', 'Kwadrat Software S.A.'],
    people: ['Anna Kowalczyk', 'Marek Zieliński', 'Paweł Dąbrowski'],
    amounts: [
      { value: 184500, currency: 'PLN', context: 'wynagrodzenie za wdrożenie netto' },
      { value: 12300, currency: 'PLN', context: 'abonament miesięczny netto' },
      { value: 8600, currency: 'EUR', context: 'opłaty licencyjne rocznie' },
      { value: 890, currency: 'USD', context: 'infrastruktura chmurowa miesięcznie' },
    ],
    dates: [
      { date: '2026-03-12', context: 'zawarcie umowy' },
      { date: '2026-10-12', context: 'planowany Go-live' },
      { date: '2028-03-31', context: 'koniec okresu obowiązywania' },
    ],
  },
  keywords: ['umowa ramowa', 'CRM', 'wdrożenie', 'SLA', 'SaaS'],
};

/** Realistyczne skrajne dane (break-ui CATALOG): długie, nierozdzielne, nieobecne, ekstremalne. */
const WORST: AnalysisResult = {
  document: {
    fileName:
      'Q3 Board Deck — FINAL (revised) v12 [approved by legal] Aleksandra Wiśniewska-Kowalczyk.pdf',
    pages: 1,
    language: 'de',
    type: 'inne',
    title:
      'Vereinbarung über Benachrichtigungseinstellungen und Datenschutzbestimmungen zwischen der Northwind Industries Holdings GmbH und Aleksandra Wiśniewska-Kowalczyk',
    date: null,
  },
  summary:
    'Die Vereinbarung regelt die Zusammenarbeit zwischen der Northwind Industries Holdings GmbH und Frau Aleksandra Wiśniewska-Kowalczyk. Kontakt: bartholomew.fitzgerald@northwind-industries-holdings.example.com. Die Vergütung beträgt 12.345.678,90 EUR. Weitere Details sind unter https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved abrufbar. Eine Gutschrift über 42,50 EUR wird verrechnet.',
  keyPoints: [
    'Benachrichtigungseinstellungen',
    'Vergütung 12.345.678,90 EUR für die gesamte Vertragslaufzeit einschließlich aller Nebenleistungen, Reisekosten und sonstigen Auslagen gemäß Anlage 7',
    'Gutschrift −42,50 EUR',
    'Kontakt: bartholomew.fitzgerald@northwind-industries-holdings.example.com',
    'Ja',
    'Laufzeit unbestimmt',
    'Gerichtsstand: Đặng Thị Ngọc Hân, 王秀英, نور الهدى عبد الرحمن',
  ],
  entities: {
    organizations: [
      'Northwind Industries Holdings GmbH & Co. KGaA (vormals Northwind Logistics Beteiligungsgesellschaft mbH)',
      'X',
      'Paramètres de confidentialité et de sécurité SAS',
    ],
    people: [
      'Aleksandra Wiśniewska-Kowalczyk',
      'Christopher Alexander Montgomery III',
      'Jo',
      'Đặng Thị Ngọc Hân',
      '王秀英',
      'نور الهدى عبد الرحمن',
      '👩🏽‍💻 Priya',
    ],
    amounts: [
      { value: 12345678.9, currency: 'EUR', context: 'Vergütung' },
      { value: -42.5, currency: 'EUR', context: 'Gutschrift' },
      { value: 0, currency: 'USD', context: 'Einrichtungsgebühr' },
      {
        value: 1.15,
        currency: 'PLN',
        context:
          'https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved',
      },
      { value: 999999999.99, currency: 'JPY', context: 'x' },
    ],
    dates: [
      { date: null, context: 'Inkrafttreten nach Unterzeichnung durch beide Parteien' },
      { date: '2028-02-29', context: 'Schaltjahr' },
      {
        date: '1970-01-01',
        context: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
      },
    ],
  },
  keywords: [
    'Benachrichtigungseinstellungen',
    'customer-feedback-from-enterprise-onboarding',
    'SLA',
    'Q3',
    'Datenschutz',
    'Vergütung',
    'Gutschrift',
    'GmbH',
    'Laufzeit',
    'Ja',
  ],
};

const EMPTY: AnalysisResult = {
  document: {
    fileName: 'notatka.pdf',
    pages: 2,
    language: 'en',
    type: 'inne',
    title: null,
    date: null,
  },
  summary:
    'The document contains a short internal note. It lists three topics for discussion. No dates or amounts are mentioned.',
  keyPoints: ['Internal note', 'Three discussion topics', 'No decisions recorded'],
  entities: { organizations: [], people: [], amounts: [], dates: [] },
  keywords: [],
};

function previewFile(name: string, size: number): File {
  const file = new File(['%PDF-1.7'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

function success(
  result: AnalysisResult,
  {
    truncated = false,
    savedAt = null,
    parts = 1,
    ocr = false,
  }: {
    truncated?: boolean;
    savedAt?: string | null;
    parts?: number;
    ocr?: boolean;
  } = {},
): AnalysisState {
  return {
    status: 'success',
    outcome: {
      result,
      model: 'preview',
      truncated,
      analyzedPages: truncated ? (ocr ? 5 : 0) : result.document.pages,
      parts,
      ocr,
    },
    durationMs: 4021,
    savedAt,
  };
}

function processing(
  file: File,
  stage: AnalysisStage,
  progress: AnalysisProgress | null = null,
  ocr = false,
): AnalysisState {
  return { status: 'processing', file, stage, progress, ocr, startedAt: performance.now() };
}

export function getPreviewState(search: string): AnalysisState | undefined {
  const preview = new URLSearchParams(search).get('preview');
  const file = previewFile(WORST.document.fileName, 13_000_000);
  switch (preview) {
    case 'demo':
      return success(DEMO);
    case 'worst':
      return success(WORST, { truncated: true, parts: 4 });
    case 'empty':
      return success(EMPTY);
    case 'saved':
      return success(DEMO, { savedAt: '2026-11-28T09:15:00.000Z' });
    case 'long':
      return success(DEMO, { parts: 3 });
    case 'scan':
      return success(
        { ...DEMO, document: { ...DEMO.document, pages: 8 } },
        { ocr: true, truncated: true },
      );
    case 'ocr':
      return processing(file, 'analyzing', null, true);
    case 'processing':
      return processing(file, 'analyzing');
    case 'retrying':
      return processing(file, 'retrying');
    case 'parts':
      return processing(file, 'analyzing', { completed: 1, total: 3 });
    case 'merging':
      return processing(file, 'merging', { completed: 3, total: 3 });
    case 'error':
      return {
        status: 'error',
        file,
        error: new AppError(
          'AI_QUOTA',
          'Wyczerpano limit darmowego API AI. Spróbuj ponownie później.',
          true,
        ),
      };
    case 'no-text':
      return {
        status: 'error',
        file,
        error: new AppError(
          'PDF_NO_TEXT',
          'Ten PDF nie zawiera warstwy tekstowej (to prawdopodobnie skan). Wgraj dokument z tekstem, który da się zaznaczyć.',
          false,
        ),
      };
    default:
      return undefined;
  }
}
