import { describe, expect, it } from 'vitest';
import { AppError } from './errors';
import { MAX_FILE_BYTES, pickSingleFile, validatePdfFile } from './fileValidation';

const pdf = (overrides: Partial<{ name: string; size: number; type: string }> = {}) => ({
  name: 'umowa.pdf',
  size: 1024,
  type: 'application/pdf',
  ...overrides,
});

describe('validatePdfFile', () => {
  it('akceptuje PDF do 10 MB włącznie', () => {
    expect(validatePdfFile(pdf())).toBeNull();
    expect(validatePdfFile(pdf({ size: MAX_FILE_BYTES }))).toBeNull();
  });

  it('akceptuje wielkie litery w rozszerzeniu i pusty typ MIME (niektóre systemy go nie podają)', () => {
    expect(validatePdfFile(pdf({ name: 'SKAN.PDF', type: '' }))).toBeNull();
  });

  it('odrzuca plik większy niż 10 MB z rozmiarem w komunikacie', () => {
    const error = validatePdfFile(pdf({ size: MAX_FILE_BYTES + 1 }));
    expect(error?.code).toBe('FILE_TOO_LARGE');
    expect(error?.message).toContain('10 MB');
  });

  it.each([
    { name: 'zdjecie.png', type: 'image/png' },
    { name: 'umowa.docx', type: 'application/msword' },
    { name: 'umowa.pdf.exe', type: '' },
    { name: 'zdjecie.pdf', type: 'image/png' },
  ])('odrzuca $name ($type)', (file) => {
    expect(validatePdfFile(pdf(file))?.code).toBe('FILE_TYPE');
  });

  it('odrzuca pusty plik', () => {
    expect(validatePdfFile(pdf({ size: 0 }))?.code).toBe('FILE_EMPTY');
  });
});

describe('pickSingleFile', () => {
  const file = (name: string) => new File(['%PDF-1.7'], name, { type: 'application/pdf' });

  it('zwraca jedyny poprawny plik', () => {
    const picked = pickSingleFile([file('a.pdf')]);
    expect(picked).toBeInstanceOf(File);
  });

  it('odrzuca kilka plików naraz', () => {
    const picked = pickSingleFile([file('a.pdf'), file('b.pdf')]);
    expect(picked).toBeInstanceOf(AppError);
    expect((picked as AppError).code).toBe('FILE_MULTIPLE');
  });
});
