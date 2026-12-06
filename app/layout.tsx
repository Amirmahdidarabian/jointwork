import type { Metadata } from 'next';
import { Vazirmatn } from 'next/font/google';
import './globals.css';
import { JointworkProvider } from '@/components/JointworkProvider';
import { AppShell } from '@/components/AppShell';

const vazirmatn = Vazirmatn({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-vazirmatn',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Jointwork | سامانه مدیریت پروژه‌های ساختمانی',
  description:
    'پلتفرم یکپارچه مدیریت پروژه‌های ساختمانی شامل کنترل خرید و مصالح، نمایشگر BIM/IFC، فهرست‌بها، برآورد هزینه تغییر، نمودار گانت، جلسات، گزارش‌ها و بررسی علت تأخیر.',
  openGraph: {
    title: 'Jointwork | سامانه مدیریت پروژه‌های ساختمانی',
    description:
      'پلتفرم یکپارچه مدیریت پروژه‌های ساختمانی با اتصال جلسات، گزارش‌ها، تصمیم‌ها، تدارکات، BIM و نمودار گانت.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" className={vazirmatn.variable}>
      <body className="font-sans antialiased bg-[#F2F6F8] text-[#0F2537] overflow-x-hidden">
        <JointworkProvider>
          <AppShell>{children}</AppShell>
        </JointworkProvider>
      </body>
    </html>
  );
}
