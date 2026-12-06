import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AGResolution, AssembleeGenerale, Building } from '../../../types';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import { useToast } from '../../common/Toast';
import { recordAGShowOfHands } from '../../../firebase/services';
import type { AgVotingLot } from './agHelpers';

interface AgShowOfHandsModalProps {
  activeAG: AssembleeGenerale;
  building: Building;
  resolution: AGResolution;
  votingLots: AgVotingLot[];
  onClose: () => void;
}

/** 1-click vote à main levée: everyone present/represented votes POUR except flagged exceptions. */
const AgShowOfHandsModal: React.FC<AgShowOfHandsModalProps> = ({
  activeAG,
  building,
  resolution,
  votingLots,
  onClose,
}) => {
  const { tr } = useI18n();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const showOfHandsResolution = resolution;
  const [showOfHandsExceptions, setShowOfHandsExceptions] = useState<Record<string, 'for' | 'against' | 'abstain'>>({});
  const [isSubmittingShowOfHands, setIsSubmittingShowOfHands] = useState(false);

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!isSubmittingShowOfHands) onClose();
      }}
      title={tr(
        `Vote à main levée · Résolution N° ${showOfHandsResolution.number}`,
        `تصويت برفع اليد · القرار رقم ${showOfHandsResolution.number}`,
      )}
      footer={
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() => onClose()}
            disabled={isSubmittingShowOfHands}
          >
            {tr('Annuler', 'إلغاء')}
          </Button>
          <Button
            disabled={
              isSubmittingShowOfHands ||
              votingLots.filter((l) => l.attendanceStatus !== 'absent').length === 0
            }
            onClick={async () => {
              setIsSubmittingShowOfHands(true);
              try {
                await recordAGShowOfHands(activeAG.id, showOfHandsResolution.id, {
                  defaultChoice: 'for',
                  exceptions: showOfHandsExceptions,
                });
                await queryClient.invalidateQueries({ queryKey: ['ag', building.id] });
                showToast(
                  tr(
                    'Vote à main levée enregistré pour tous les présents/représentés.',
                    'تم تسجيل التصويت برفع اليد لجميع الحاضرين والممثلين.',
                  ),
                  'success',
                );
                onClose();
              } catch (err: any) {
                showToast(
                  err?.message || tr("Impossible d'enregistrer le scrutin.", 'تعذر تسجيل التصويت.'),
                  'error',
                );
              } finally {
                setIsSubmittingShowOfHands(false);
              }
            }}
            className="bg-emerald-700 hover:bg-emerald-800 text-white"
          >
            {isSubmittingShowOfHands
              ? tr('Calcul en cours...', 'جاري الاحتساب...')
              : tr('Valider tous les présents (sauf exceptions)', 'تأكيد أصوات الحاضرين (باستثناء المخالفين)')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950">
          <p className="font-bold">{showOfHandsResolution.title}</p>
          <p className="mt-1 text-emerald-800">
            {tr(
              'Par défaut, tous les lots présents ou représentés votent POUR (les votes électroniques déjà émis par les copropriétaires sont préservés). Cliquez uniquement sur les éventuels opposants ou abstentionnistes :',
              'افتراضياً، تصوت جميع الوحدات الحاضرة أو الممثلة بـ «موافق» (مع الحفاظ على الأصوات الإلكترونية المسجلة مسبقاً). حدد فقط المعارضين أو الممتنعين:',
            )}
          </p>
        </div>

        {votingLots.filter((l) => l.attendanceStatus !== 'absent').length === 0 ? (
          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
            {tr(
              "Aucun lot n'est marqué Présent ou Représenté sur la feuille de présence.",
              'لا توجد أي وحدة مسجلة كحاضرة أو ممثلة في ورقة الحضور.',
            )}
          </div>
        ) : (
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {votingLots
              .filter((l) => l.attendanceStatus !== 'absent')
              .map((lot) => {
                const key = lot.apartmentId || lot.residentId;
                const choice = showOfHandsExceptions[key] || 'for';
                return (
                  <div
                    key={lot.lotKey}
                    className="p-2.5 flex items-center justify-between gap-2 bg-white"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{lot.residentName}</span>
                      <span className="ms-1.5 font-mono text-slate-500">
                        ({tr('Lot', 'شقة')} {lot.apartmentNumber} · {lot.tantiemes} t.)
                      </span>
                    </div>
                    <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5">
                      {(
                        [
                          ['for', tr('POUR', 'مع'), 'bg-emerald-600 text-white'],
                          ['against', tr('CONTRE', 'ضد'), 'bg-rose-600 text-white'],
                          ['abstain', tr('ABST.', 'امتناع'), 'bg-slate-600 text-white'],
                        ] as const
                      ).map(([val, label, activeCls]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            setShowOfHandsExceptions((prev) => {
                              const next = { ...prev };
                              if (val === 'for') delete next[key];
                              else next[key] = val;
                              return next;
                            })
                          }
                          className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                            choice === val ? activeCls : 'text-slate-600'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </Modal>
  );
};

export default AgShowOfHandsModal;
