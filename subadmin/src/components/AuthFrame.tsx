import { Logo } from './Logo';

export function AuthFrame({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-500 via-brand-600 to-brand-800 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-7 shadow-2xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo full size={148} className="mb-4" />
          <h1 className="text-xl font-semibold text-ink-900">{title}</h1>
          {sub && <p className="text-sm text-ink-500">{sub}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}
