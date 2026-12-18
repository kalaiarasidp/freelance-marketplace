import type { ReactNode } from 'react';
import { Briefcase } from 'lucide-react';

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-screen bg-[#f3f4fb] px-4 py-6 sm:px-8 lg:place-items-center">
      <div className="mx-auto grid w-full max-w-5xl self-center overflow-hidden rounded-3xl bg-white shadow-xl shadow-indigo-950/10 lg:grid-cols-2">
        <section className="relative isolate flex flex-col overflow-hidden bg-[#252260] p-6 text-white sm:p-10 lg:min-h-[600px] lg:p-12">
          <div className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
            <span className="rounded-xl bg-white/15 p-2"><Briefcase size={22} aria-hidden /></span>
            SkillBridge
          </div>
          <div className="mt-5 lg:mt-14">
            <p className="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl lg:text-5xl lg:leading-[1.1]">
              Let’s make something <span className="font-serif italic text-[#ffcf96]">together.</span>
            </p>
            <p className="mt-5 hidden max-w-sm leading-relaxed text-indigo-100 lg:block">
              A cover for your first book. A website for your new café. Find a freelancer or share what you do best.
            </p>
          </div>
          <svg viewBox="0 0 500 212" aria-hidden="true" className="absolute inset-x-0 bottom-0 -z-10 hidden w-full lg:block">
            <circle cx="340" cy="88" r="65" fill="#ffcf96" />
            <path d="M0 66Q116 70 212 129T500 72V212H0Z" fill="#625bd7" />
            <path d="M0 109Q78 150 205 129T500 94V212H0Z" fill="#4943ae" />
            <path d="M0 148H500V212H0Z" fill="#171846" />
            <path d="M0 150H12Q119 14 241 150H259Q380 14 488 150H500V66H0Z" fill="#b4b4ff" />
            <path d="M0 56H500M0 66H500" stroke="#f6f3ff" strokeWidth="4" />
            <path d="M288 163H406M316 175H373M340 187H364M68 175H179M105 188H155" stroke="#9088ef" strokeWidth="3" strokeLinecap="round" />
            <path d="M145 13q8 -5 15 3q6 -8 15 -4M186 28q6 -5 12 1q4 -5 10 -4" fill="none" stroke="#f6f3ff" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
        </section>
        <div className="my-auto w-full px-6 py-8 sm:px-12 sm:py-10 lg:px-16">{children}</div>
      </div>
    </main>
  );
}
