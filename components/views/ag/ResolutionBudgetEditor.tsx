import React, { useState } from 'react';
import type { AGResolution } from '../../../types';
import Button from '../../common/Button';
import { useI18n } from '../../../hooks/useI18n';
import { useToast } from '../../common/Toast';

/** Pre-vote budget / call-for-funds settings for a single planned AG resolution. */
export default function ResolutionBudgetEditor({ resolution, onSave }: {
  resolution: AGResolution;
  onSave: (
    enabled: boolean,
    budget?: number,
    worksFundTarget?: AGResolution['worksFundTarget'],
    budgetKind?: AGResolution['budgetKind'],
    installmentsCount?: number,
  ) => Promise<void>;
}) {
  const { tr } = useI18n();
  const { showToast } = useToast();
  const [enabled, setEnabled] = useState(resolution.generatesCharges === true || resolution.budgetAmount !== undefined);
  const [budget, setBudget] = useState(String(resolution.budgetAmount ?? ''));
  const [budgetKind, setBudgetKind] = useState<NonNullable<AGResolution['budgetKind']>>(
    resolution.budgetKind ?? 'exceptional_works',
  );
  const [installmentsCount, setInstallmentsCount] = useState<number>(
    resolution.installmentsCount ?? 1,
  );
  const [worksFundTarget, setWorksFundTarget] = useState<NonNullable<AGResolution['worksFundTarget']>>(
    resolution.worksFundTarget ?? 'default'
  );
  const [saving, setSaving] = useState(false);
  return <div className="text-xs space-y-2 border rounded p-2">
    <label><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> {tr('Génère des appels de fonds (Budget / Travaux)', 'يُصدر طلبات مساهمة (ميزانية / أشغال)')}</label>
    {enabled && (
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1">
          <span>{tr('Nature', 'الطبيعة')}</span>
          <select
            value={budgetKind}
            onChange={(e) => setBudgetKind(e.target.value as NonNullable<AGResolution['budgetKind']>)}
            className="border rounded p-1 bg-white"
          >
            <option value="exceptional_works">{tr('Travaux exceptionnels', 'أشغال استثنائية')}</option>
            <option value="annual_operating">{tr('Budget annuel prévisionnel', 'الميزانية السنوية التوقعية')}</option>
          </select>
        </label>
        <label>{tr('Budget voté (MAD)', 'الميزانية للتصويت (درهم)')}<input type="number" min="0.01" step="0.01" value={budget} onChange={e => setBudget(e.target.value)} className="border rounded p-1 mx-1.5 w-28" /></label>
        <label className="inline-flex items-center gap-1">
          <span>{tr('Échéances', 'الدفعات')}</span>
          <select
            value={installmentsCount}
            onChange={(e) => setInstallmentsCount(Number(e.target.value) || 1)}
            className="border rounded p-1 bg-white"
          >
            <option value={1}>1× ({tr('Unique', 'دفعة واحدة')})</option>
            <option value={2}>2× ({tr('Semestriel', 'نصف سنوي')})</option>
            <option value={4}>4× ({tr('Trimestriel', 'فصلي')})</option>
            <option value={6}>6× ({tr('6 mensualités', '6 أشهر')})</option>
            <option value={12}>12× ({tr('Mensuel', 'شهري')})</option>
          </select>
        </label>
        <label className="inline-flex items-center gap-1.5">
          <span>{tr('Affectation', 'التخصيص')}</span>
          <select
            value={worksFundTarget}
            onChange={e => setWorksFundTarget(e.target.value as NonNullable<AGResolution['worksFundTarget']>)}
            className="border rounded p-1 bg-white"
          >
            <option value="default">{tr('Taux de l’immeuble (défaut)', 'نسبة العمارة (افتراضي)')}</option>
            <option value="courant">{tr('Compte Courant (100%)', 'الحساب الجاري (100%)')}</option>
            <option value="reserve">{tr('Fonds de Réserve (100%)', 'صندوق الاحتياط (100%)')}</option>
          </select>
        </label>
      </div>
    )}
    <Button disabled={saving || (enabled && (!Number.isFinite(Number(budget)) || Number(budget) <= 0))} onClick={async () => {
      setSaving(true);
      try {
        await onSave(
          enabled,
          enabled ? Number(budget) : undefined,
          enabled ? worksFundTarget : undefined,
          enabled ? budgetKind : undefined,
          enabled ? installmentsCount : undefined,
        );
      }
      catch (error: any) { showToast(error.message, 'error'); }
      finally { setSaving(false); }
    }}>{tr('Enregistrer le budget avant vote', 'حفظ الميزانية قبل التصويت')}</Button>
  </div>;
}
