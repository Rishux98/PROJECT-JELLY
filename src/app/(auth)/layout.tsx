import { Logo } from "@/app/Logo";

// Split layout: form on the left, a small flow illustration on the right.
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex min-h-screen">
      <section className="flex flex-1 flex-col items-center justify-center gap-8 p-6">
        <div className="flex items-center gap-2 text-2xl font-bold text-primary"><Logo size={32} />JellyFlow</div>
        <div className="w-full max-w-md">{children}</div>
      </section>
      <aside className="hidden flex-1 flex-col items-center justify-center gap-6 bg-primary/10 p-10 lg:flex">
        <svg viewBox="0 0 420 300" className="w-full max-w-lg" aria-hidden="true">
          <defs>
            <marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" fill="#6D28D9" />
            </marker>
          </defs>
          <g stroke="#6D28D9" strokeWidth="2.5" fill="none" markerEnd="url(#a)">
            <path d="M150 70 H205" /><path d="M265 100 V145" /><path d="M235 190 H160" /><path d="M265 235 V250 H330" />
          </g>
          <rect x="30" y="40" width="120" height="60" rx="12" fill="#C4B5FD" />
          <rect x="205" y="40" width="120" height="60" rx="30" fill="#F0ABFC" />
          <polygon points="265,145 320,190 265,235 210,190" fill="#A78BFA" />
          <rect x="40" y="160" width="120" height="60" rx="4" fill="#FDE68A" />
          <circle cx="365" cy="250" r="32" fill="#86EFAC" />
        </svg>
        <p className="max-w-sm text-center text-lg text-neutral-600">Brainstorm, sketch and organize ideas together on one wobbly-smooth canvas.</p>
      </aside>
    </main>
  );
}
