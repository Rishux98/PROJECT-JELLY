import { Logo } from "@/app/Logo";
import { ThemeToggle } from "@/app/ThemeToggle";
import HowItWorks, { Steps } from "./HowItWorks";

// Split layout: on wide screens a looping demo of how JellyFlow works on the left, the form on
// the right. Narrow screens get the form alone, with the same three steps under it.
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex min-h-screen">
      {/* Lavender in the light theme, deep purple in the dark one (the --panel colours in globals.css). */}
      <aside className="relative hidden flex-1 flex-col overflow-hidden bg-panel p-10 lg:flex">
        <div aria-hidden="true" className="absolute inset-0"
          style={{ background: "radial-gradient(60% 50% at 20% 10%, var(--panel-glow-a), transparent 70%), radial-gradient(50% 45% at 95% 100%, var(--panel-glow-b), transparent 70%)" }} />
        <div aria-hidden="true" className="absolute inset-0 opacity-40"
          style={{ backgroundImage: "radial-gradient(var(--panel-dots) 1px, transparent 1px)", backgroundSize: "22px 22px" }} />
        <div className="relative z-10 flex items-center gap-2 text-xl font-bold text-neutral-900"><Logo size={28} />JellyFlow</div>
        <div className="flex flex-1 items-center justify-center pt-8"><HowItWorks /></div>
      </aside>
      <section className="flex flex-1 flex-col px-6 py-6 sm:px-10">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 text-xl font-bold text-primary lg:hidden"><Logo size={28} />JellyFlow</div>
          <ThemeToggle className="ml-auto" tip="bottom-end" />
        </div>
        <div className="flex flex-1 flex-col items-center justify-center py-10">
          <div className="w-full max-w-sm">{children}</div>
          <div className="mt-12 w-full max-w-sm border-t border-tab-border pt-8 lg:hidden">
            <p className="mb-4 text-xs font-semibold tracking-[0.2em] text-neutral-400 uppercase">How JellyFlow works</p>
            <Steps />
          </div>
        </div>
      </section>
    </main>
  );
}
