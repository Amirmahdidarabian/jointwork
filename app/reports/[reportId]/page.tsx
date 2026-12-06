'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { useJointwork } from '@/components/JointworkProvider';
import { ReportDetailView } from '@/components/ReportDetailView';
import { PermissionDenied } from '@/components/ui/JointworkPrimitives';

export default function ReportDetailPage() {
  const params = useParams();
  const reportId = String(params?.reportId || '');
  const { state } = useJointwork();
  if (!state) return null;
  const report = state.reports.find((r) => r.id === reportId);
  if (!report) return <PermissionDenied message="گزارش مورد نظر یافت نشد یا دسترسی ندارید." />;
  return <ReportDetailView existingReport={report} />;
}
