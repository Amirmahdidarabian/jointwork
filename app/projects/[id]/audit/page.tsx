'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { AuditHistoryView } from '@/components/AuditHistoryView';

export default function ProjectAuditPage() {
  const params = useParams();
  return <AuditHistoryView scopedProjectId={String(params?.id || '')} />;
}
