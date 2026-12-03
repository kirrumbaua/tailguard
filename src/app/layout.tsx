import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'TailGuard | Solana Long-Tail Liquidity, Sizing & CLMM Risk Terminal',
  description:
    'Institutional risk sizing, slippage-cap enforcement, CLMM impermanent loss backtesting, and Solana wallet stress testing powered by CoinGecko API.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#090B0E] text-[#E6EDF3]">
        {children}
      </body>
    </html>
  );
}
