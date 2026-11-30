import type { AnalysisResult } from './analysisSchema';

/** "Umowa 14/2026.pdf" → "Umowa 14_2026-analiza.json" (bez znaków niedozwolonych w nazwach plików). */
export function jsonFileName(pdfFileName: string): string {
  const stem = pdfFileName
    .replace(/\.pdf$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim();
  return `${stem || 'dokument'}-analiza.json`;
}

export function serializeResult(result: AnalysisResult): string {
  return `${JSON.stringify(result, null, 2)}\n`;
}

/** F-05: pobranie wyniku jako plik .json zgodny ze schematem. */
export function downloadJson(result: AnalysisResult): void {
  const blob = new Blob([serializeResult(result)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = jsonFileName(result.document.fileName);
  document.body.append(link);
  link.click();
  link.remove();
  // Opóźnione zwolnienie — Safari potrzebuje chwili na rozpoczęcie pobierania.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
