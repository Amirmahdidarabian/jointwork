'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { ReportsListView } from '@/components/ReportsListView';

export default function ProjectReportsPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  return <ReportsListView projectId={projectId} />;
}
