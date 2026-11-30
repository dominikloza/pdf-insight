import { LogoMark } from './icons';

export function AppHeader() {
  return (
    <header className="space-y-3">
      <div className="flex items-center gap-2.5">
        <LogoMark className="size-8" />
        <span className="text-[15px] font-semibold tracking-tight">PDF Insight</span>
      </div>
      <h1 className="text-3xl font-semibold sm:text-4xl">
        Podsumowanie i dane z PDF w kilka sekund
      </h1>
      <p className="max-w-[60ch] text-[17px] text-muted">
        Wgraj umowę, fakturę, ofertę lub raport. Otrzymasz krótkie podsumowanie, kluczowe punkty,
        kwoty, daty i strony dokumentu — oraz plik JSON do pobrania.
      </p>
    </header>
  );
}
