import type { ButtonHTMLAttributes } from 'react';
import { cx } from '../lib/cx';

type Variant = 'primary' | 'secondary' | 'ghost';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

/*
 * emil-design-eng: przycisk musi reagować na wciśnięcie — scale(0.97) na :active, 160 ms, ease-out.
 * Animujemy tylko transform i kolory (nigdy `transition: all`). Hover w Tailwind v4 jest już
 * ograniczony do urządzeń z hoverem, więc na telefonie nie „zawiesza się” po tapnięciu.
 * Wysokość 44 px = minimalny cel dotykowy.
 */
const BASE =
  'inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-medium whitespace-nowrap ' +
  'transition-[transform,background-color,border-color,color] duration-160 ease-out-strong ' +
  'active:scale-[0.97] motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-50';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-subtle',
  ghost: 'text-muted hover:bg-subtle hover:text-ink',
};

export function Button({ variant = 'primary', className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cx(BASE, VARIANTS[variant], className)} {...props} />;
}
