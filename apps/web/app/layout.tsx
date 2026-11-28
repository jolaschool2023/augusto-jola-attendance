import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'JOLA SCHOOL Attendance',
  description:
    'Attendance management with a permanent manual fallback and optional, consent-gated facial recognition.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
