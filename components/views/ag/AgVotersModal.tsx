import React from 'react';
import type { AGResolution } from '../../../types';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import { getResolutionBallots } from './agHelpers';

interface AgVotersModalProps {
  resolution: AGResolution;
  effectiveTotalTantiemes: number;
  onClose: () => void;
}

/** Read-only scrutin register (who voted what, weighted by tantièmes) for one resolution. */
const AgVotersModal: React.FC<AgVotersModalProps> = ({ resolution, effectiveTotalTantiemes, onClose }) => {
  const { tr, isAr } = useI18n();
  const viewVotersResolution = resolution;

  return (
    <Modal
      isOpen
      onClose={() => onClose()}
      title={tr(
        `Registre du Scrutin · Résolution N° ${viewVotersResolution.number}`,
        `سجل الاقتراع · القرار رقم ${viewVotersResolution.number}`
      )}
      footer={
        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => onClose()}>
            {tr('Fermer', 'إغلاق')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
          <h4 className="font-bold text-slate-900 text-sm">{viewVotersResolution.title}</h4>
          <p className="text-xs text-slate-600 mt-0.5">{viewVotersResolution.description}</p>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold">
              <tr>
                <th className="px-3 py-2 text-start">{tr('Copropriétaire', 'المالك المشترك')}</th>
                <th className="px-3 py-2 text-start">{tr('Lot', 'الوحدة')}</th>
                <th className="px-3 py-2 text-center">{tr('Tantièmes', 'الحصة الشائعة')}</th>
                <th className="px-3 py-2 text-center">{tr('Vote', 'التصويت')}</th>
                <th className="px-3 py-2 text-start">{tr('Date & Observation', 'التاريخ والملاحظة')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {getResolutionBallots(viewVotersResolution).map((v, i) => {
                const choice = v.choice || v.vote || 'abstain';
                return (
                  <tr key={v.apartmentId || `${v.residentId}-${i}`} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-bold text-slate-900">
                      <div>{v.residentName}</div>
                      {v.proxyHolderName && (
                        <div className="text-[10px] font-normal text-amber-700">
                          {tr('Mandataire :', 'الوكيل:')} {v.proxyHolderName}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700">{v.apartmentNumber}</td>
                    <td className="px-3 py-2 text-center font-mono font-bold text-teal-800">
                      {v.tantiemes} / {effectiveTotalTantiemes}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                          choice === 'for'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : choice === 'against'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {choice === 'for' ? tr('POUR', 'موافق') : choice === 'against' ? tr('CONTRE', 'معارض') : tr('ABSTENTION', 'ممتنع')}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-500 font-mono text-[11px]">
                      {(v.castAt || v.votedAt) ? new Date((v.castAt || v.votedAt)!).toLocaleString(isAr ? 'ar-MA' : 'fr-MA') : '—'}
                      {v.castByRole && v.castByRole !== 'resident' && (
                        <span className="ms-1.5 text-[10px] bg-slate-100 text-slate-600 px-1 rounded font-sans">
                          {tr('Saisi en séance', 'مسجل في الجلسة')}
                        </span>
                      )}
                      {v.comment && <div className="text-slate-700 italic font-sans mt-0.5">« {v.comment} »</div>}
                    </td>
                  </tr>
                );
              })}

              {getResolutionBallots(viewVotersResolution).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                    {tr("Aucun vote n'a encore été enregistré sur cette résolution.", 'لم يتم تسجيل أي تصويت على هذا القرار بعد.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};

export default AgVotersModal;
