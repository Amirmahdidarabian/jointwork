'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Check } from 'lucide-react';
import { toPersianDigits } from '@/lib/jalali';

export interface ErpProcessStep {
  id: string;
  label: string;
  subtitle?: string;
  status: 'completed' | 'current' | 'upcoming';
  count?: number;
  href?: string;
}

interface ErpProcessStepperProps {
  title?: string;
  steps: ErpProcessStep[];
  onSelectStep?: (stepId: string) => void;
  nextAction?: {
    label: string;
    description?: string;
    href?: string;
    onClick?: () => void;
  };
}

/**
 * Odoo/Procore-inspired guided ERP stage ribbon.
 * Gives construction managers immediate orientation on where a workflow stands and the single next action.
 */
export function ErpProcessStepper({
  title,
  steps,
  onSelectStep,
  nextAction,
}: ErpProcessStepperProps) {
  return (
    <section
      aria-label={title || 'مراحل فرایند'}
      data-testid="erp-process-stepper"
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
    >
      {(title || nextAction) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {title && <h2 className="text-xs font-bold text-[#0F2537]">{title}</h2>}
            {nextAction?.description && (
              <p className="text-[11px] text-slate-500 mt-0.5">{nextAction.description}</p>
            )}
          </div>
          {nextAction &&
            (nextAction.href ? (
              <Link
                href={nextAction.href}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261] transition-colors shrink-0"
              >
                <span>{nextAction.label}</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={nextAction.onClick}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261] transition-colors shrink-0"
              >
                <span>{nextAction.label}</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            ))}
        </div>
      )}

      <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-2">
        {steps.map((step, idx) => {
          const isCompleted = step.status === 'completed';
          const isCurrent = step.status === 'current';
          const interactive = Boolean(onSelectStep || step.href);

          const body = (
            <div
              className={`h-full rounded-lg border px-3 py-2.5 flex items-start gap-2.5 text-right transition-colors ${
                isCurrent
                  ? 'border-[#0E7C7B] bg-[#E6F6F3]/65 text-[#0F2537]'
                  : isCompleted
                    ? 'border-emerald-200 bg-emerald-50/40 text-[#0F2537]'
                    : 'border-slate-200 bg-slate-50/60 text-slate-600'
              } ${interactive ? 'hover:border-[#0E7C7B] cursor-pointer' : ''}`}
            >
              <span
                className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums ${
                  isCurrent
                    ? 'bg-[#0E7C7B] text-white'
                    : isCompleted
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-600'
                }`}
              >
                {isCompleted ? <Check className="w-3.5 h-3.5" /> : toPersianDigits(idx + 1)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className={`text-xs font-bold truncate ${isCurrent ? 'text-[#0B5D56]' : ''}`}>
                    {step.label}
                  </span>
                  {typeof step.count === 'number' && (
                    <span className="text-[11px] font-semibold tabular-nums text-slate-500 shrink-0">
                      {toPersianDigits(step.count)}
                    </span>
                  )}
                </div>
                {step.subtitle && (
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate">{step.subtitle}</div>
                )}
                <div className="mt-1">
                  <span
                    className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                      isCompleted
                        ? 'bg-emerald-100 text-emerald-700'
                        : isCurrent
                          ? 'bg-[#CCF0EB] text-[#0B5D56]'
                          : 'bg-slate-200/70 text-slate-500'
                    }`}
                  >
                    {isCompleted ? 'انجام‌شده' : isCurrent ? 'مرحلهٔ فعلی' : 'در انتظار'}
                  </span>
                </div>
              </div>
            </div>
          );

          if (step.href) {
            return (
              <li key={step.id}>
                <Link href={step.href} className="block h-full">
                  {body}
                </Link>
              </li>
            );
          }

          if (onSelectStep) {
            return (
              <li key={step.id}>
                <button
                  type="button"
                  onClick={() => onSelectStep(step.id)}
                  className="block w-full h-full text-right"
                >
                  {body}
                </button>
              </li>
            );
          }

          return <li key={step.id}>{body}</li>;
        })}
      </ol>
    </section>
  );
}
