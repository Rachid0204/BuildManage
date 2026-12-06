import React from 'react';
import type { MaintenanceRequest } from '../../../types';
import { useI18n } from '../../../hooks/useI18n';

// Visual 4-Stage Progress Stepper
const MaintenanceProgressStepper: React.FC<{ request: MaintenanceRequest; providerLabel?: string }> = ({ request, providerLabel }) => {
  const { tr, isAr } = useI18n();

  let activeStage = 1;
  if (request.status === 'completed') {
    activeStage = 4;
  } else if (request.status === 'in_progress') {
    activeStage = request.updates && request.updates.length >= 2 ? 3 : 2;
  } else if (request.assignedTo) {
    activeStage = 2;
  }

  const stages = [
    {
      step: 1,
      label: tr('1. Signalé & Reçu', '1. تم التبليغ والاستلام'),
      sub: new Date(request.createdAt).toLocaleDateString(isAr ? 'ar-MA' : 'fr-MA'),
    },
    {
      step: 2,
      label: tr('2. Artisan Assigné', '2. تعيين المهني'),
      sub: providerLabel || request.assignedTo || tr('En attente syndic', 'في انتظار السنديك'),
    },
    {
      step: 3,
      label: tr('3. Travaux en cours', '3. الأشغال جارية'),
      sub:
        activeStage >= 3
          ? tr(`${request.updates?.length || 1} note(s) de suivi`, `${request.updates?.length || 1} ملاحظات تتبع`)
          : tr('Intervention sur site', 'تدخل ميداني'),
    },
    {
      step: 4,
      label: tr('4. Résolu & Vérifié', '4. تم الحل والتحقق'),
      sub: request.completedAt
        ? new Date(request.completedAt).toLocaleDateString(isAr ? 'ar-MA' : 'fr-MA')
        : tr('Clôture finale', 'إغلاق نهائي'),
    },
  ];

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
          {tr("Suivi d'avancement en temps réel", 'تتبع تقدم الأشغال في الوقت الفعلي')}
        </span>
        <span className="text-[11px] font-mono font-bold text-teal-800">
          {tr(`Étape ${activeStage} / 4`, `المرحلة ${activeStage} / 4`)} ({Math.round((activeStage / 4) * 100)}%)
        </span>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden mb-3">
        <div
          className={`h-full transition-all duration-500 rounded-full ${
            request.status === 'completed'
              ? 'bg-emerald-600'
              : request.status === 'in_progress'
              ? 'bg-teal-600'
              : 'bg-amber-500'
          }`}
          style={{ width: `${(activeStage / 4) * 100}%` }}
        />
      </div>

      {/* 4 Stage Nodes */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {stages.map((st) => {
          const isDone = activeStage >= st.step;
          const isCurrent = activeStage === st.step;
          return (
            <div
              key={st.step}
              className={`p-2 rounded-lg border text-xs transition-all ${
                isCurrent
                  ? 'bg-white border-teal-500 ring-1 ring-teal-500 shadow-xs'
                  : isDone
                  ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                  : 'bg-white/60 border-slate-200 text-slate-400'
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold">
                <span
                  className={`w-4 h-4 rounded-full text-[10px] flex items-center justify-center shrink-0 ${
                    isDone
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {isDone ? '✓' : st.step}
                </span>
                <span className="truncate text-[11px]">{st.label}</span>
              </div>
              <div className="text-[10px] truncate mt-0.5 ps-5 font-mono opacity-80">
                {st.sub}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default MaintenanceProgressStepper;
