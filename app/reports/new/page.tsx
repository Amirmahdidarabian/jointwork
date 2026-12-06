'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ReportDetailView } from '@/components/ReportDetailView';

function NewReportContent() {
  const searchParams = useSearchParams();
  const defaultProjectId = searchParams.get('projectId') || undefined;
  return <ReportDetailView defaultProjectId={defaultProjectId} />;
}

export default function NewReportPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">در حال بارگذاری...</div>}>
      <NewReportContent />
    </Suspense>
  );
}
