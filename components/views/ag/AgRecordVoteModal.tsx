import React, { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AGResolution, AssembleeGenerale, Building } from '../../../types';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import { useToast } from '../../common/Toast';
import { castResidentAGVote } from '../../../firebase/services';
import { getResolutionBallots, type AgVotingLot } from './agHelpers';

interface AgRecordVoteModalProps {
  activeAG: AssembleeGenerale;
  building: Building;
  resolution: AGResolution;
  votingLots: AgVotingLot[];
  effectiveTotalTantiemes: number;
  onClose: () => void;
}

/** In-session (en séance / procuration) weighted vote entry for one lot on one resolution. */
const AgRecordVoteModal: React.FC<AgRecordVoteModalProps> = ({
  activeAG,
  building,
  resolution,
  votingLots,
  effectiveTotalTantiemes,
  onClose,
}) => {
  const { tr } = useI18n();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const selectedResolutionForVote = resolution;
  const [selectedLotKeyForVote, setSelectedLotKeyForVote] = useState<string>(() => {
    const defaultLot = votingLots.find((l) => l.attendanceStatus !== 'absent') || votingLots[0];
    return defaultLot?.lotKey || '';
  });
  const [inSessionVoteChoice, setInSessionVoteChoice] = useState<'for' | 'against' | 'abstain'>('for');
  const [inSessionVoteComment, setInSessionVoteComment] = useState('');
  const [allowOverrideResidentVote, setAllowOverrideResidentVote] = useState(false);

  const castVoteMutation = useMutation({
    mutationFn: (data: {
      agId: string;
      resolutionId: string;
      residentId: string;
      residentName: string;
      apartmentId: string;
      apartmentNumber: string;
      tantiemes: number;
      vote: 'for' | 'against' | 'abstain';
      comment?: string;
      allowOverrideResidentVote?: boolean;
    }) =>
      castResidentAGVote(
        data.agId,
        data.resolutionId,
        data.residentId,
        data.residentName,
        data.apartmentId,
        data.apartmentNumber,
        data.tantiemes,
        data.vote,
        data.comment,
        data.allowOverrideResidentVote
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ag', building.id] });
      onClose();
    },
    onError: (err: Error) => {
      showToast(err.message || tr("Impossible d'enregistrer le vote.", 'تعذر تسجيل التصويت.'), 'error');
    },
  });

  const selectedVoteLot = useMemo(
    () => votingLots.find((l) => l.lotKey === selectedLotKeyForVote) || null,
    [votingLots, selectedLotKeyForVote]
  );

  const selectedLotExistingVote = useMemo(() => {
    if (!selectedResolutionForVote || !selectedVoteLot) return undefined;
    return getResolutionBallots(selectedResolutionForVote).find((v) =>
      v.apartmentId && selectedVoteLot.apartmentId
        ? v.apartmentId === selectedVoteLot.apartmentId
        : v.residentId === selectedVoteLot.residentId && v.apartmentNumber === selectedVoteLot.apartmentNumber
    );
  }, [selectedResolutionForVote, selectedVoteLot]);

  const handleConfirmInSessionVote = async () => {
    if (!activeAG || !selectedResolutionForVote || !selectedVoteLot) {
      throw new Error(tr('Sélectionnez une résolution et un lot.', 'حدد قراراً ووحدة.'));
    }
    if (selectedVoteLot.attendanceStatus === 'absent') {
      throw new Error(
        tr(
          'Ce copropriétaire est marqué absent. Veuillez d’abord enregistrer sa présence ou sa procuration sur la feuille de présence.',
          'هذا المالك مسجل كغائب. يرجى أولاً تسجيل حضوره أو وكالته في ورقة الحضور.'
        )
      );
    }
    if (selectedLotExistingVote?.castByRole === 'resident' && !allowOverrideResidentVote) {
      throw new Error(
        tr(
          'Cochez la confirmation pour remplacer un vote déjà exprimé par le copropriétaire.',
          'يرجى تأكيد استبدال تصويت سابق صادر عن المالك المشترك.'
        )
      );
    }

    return castVoteMutation.mutateAsync({
      agId: activeAG.id,
      resolutionId: selectedResolutionForVote.id,
      residentId: selectedVoteLot.residentId,
      residentName: selectedVoteLot.residentName,
      apartmentId: selectedVoteLot.apartmentId,
      apartmentNumber: selectedVoteLot.apartmentNumber,
      tantiemes: selectedVoteLot.tantiemes,
      vote: inSessionVoteChoice,
      comment: inSessionVoteComment.trim() || undefined,
      allowOverrideResidentVote: selectedLotExistingVote?.castByRole === 'resident' ? allowOverrideResidentVote : undefined,
    });
  };

  return (
    <Modal
      isOpen
      onSubmit={handleConfirmInSessionVote}
      busy={castVoteMutation.isPending}
      onClose={onClose}
      title={tr(
        `Enregistrer un Vote · Résolution N° ${selectedResolutionForVote.number}`,
        `تسجيل تصويت · القرار رقم ${selectedResolutionForVote.number}`
      )}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => onClose()}>
            {tr('Annuler', 'إلغاء')}
          </Button>
          <Button
            type="submit"
            disabled={
              castVoteMutation.isPending ||
              !selectedVoteLot ||
              selectedVoteLot.attendanceStatus === 'absent' ||
              (selectedLotExistingVote?.castByRole === 'resident' && !allowOverrideResidentVote)
            }
            className="bg-teal-700 hover:bg-teal-800 text-white font-bold"
          >
            {castVoteMutation.isPending
              ? tr('Enregistrement...', 'جاري التسجيل...')
              : tr('Enregistrer le Vote Pondéré', 'تسجيل التصويت المرجح')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-xs sm:text-sm">
        <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
          <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800 bg-teal-50 px-2 py-0.5 rounded">
            {tr('Résolution N°', 'القرار رقم')} {selectedResolutionForVote.number}
          </span>
          <h4 className="font-bold text-slate-900 mt-1">{selectedResolutionForVote.title}</h4>
          <p className="text-xs text-slate-600 mt-0.5">{selectedResolutionForVote.description}</p>
        </div>

        {/* Select Lot / Owner */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr('Lot & Copropriétaire Votant (ou représenté par procuration) :', 'الوحدة والمالك المشترك المصوت (أو الممثل بوكالة):')}
          </label>
          <select
            value={selectedLotKeyForVote}
            onChange={(e) => {
              setSelectedLotKeyForVote(e.target.value);
              setAllowOverrideResidentVote(false);
            }}
            className="w-full px-3 py-2 border border-slate-300 rounded text-xs bg-white text-slate-900"
          >
            {votingLots.map((lot) => {
              const existingVote = getResolutionBallots(selectedResolutionForVote).find((v) =>
                v.apartmentId && lot.apartmentId
                  ? v.apartmentId === lot.apartmentId
                  : v.residentId === lot.residentId && v.apartmentNumber === lot.apartmentNumber
              );
              const statusTag =
                lot.attendanceStatus === 'present'
                  ? tr('Présent', 'حاضر')
                  : lot.attendanceStatus === 'represented'
                  ? `${tr('Représenté', 'ممثل')}${lot.proxyHolderName ? ` (${lot.proxyHolderName})` : ''}`
                  : tr('Absent', 'غائب');
              return (
                <option key={lot.lotKey} value={lot.lotKey}>
                  {lot.residentName} — {tr('Lot', 'شقة')} {lot.apartmentNumber} ({lot.tantiemes}/{effectiveTotalTantiemes} {tr('tantièmes', 'جزء')}) · {statusTag}
                  {existingVote ? ` [${tr('Vote actuel:', 'التصويت الحالي:')} ${(existingVote.choice || existingVote.vote || 'abstain').toUpperCase()}]` : ` [${tr('Non voté', 'لم يصوت')}]`}
                </option>
              );
            })}
          </select>
        </div>

        {selectedVoteLot?.attendanceStatus === 'absent' && (
          <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-900">
            {tr(
              'Ce copropriétaire est actuellement marqué « Absent ». Marquez-le « Présent » ou « Représenté » sur la feuille de présence avant d’enregistrer un vote en séance.',
              'هذا المالك مسجل حالياً كـ «غائب». يرجى تسجيله كـ «حاضر» أو «ممثل» في ورقة الحضور قبل تسجيل التصويت.'
            )}
          </div>
        )}

        {selectedLotExistingVote?.castByRole === 'resident' && (
          <div className="p-3 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-900 space-y-2">
            <p className="font-semibold">
              {tr(
                'Attention : ce copropriétaire a déjà exprimé son vote personnellement depuis son portail.',
                'تنبيه: لقد سبق لهذا المالك أن عبّر عن تصويته شخصياً عبر بوابتـه.'
              )}
            </p>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowOverrideResidentVote}
                onChange={(e) => setAllowOverrideResidentVote(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                {tr(
                  'Je confirme remplacer le vote électronique du copropriétaire suite à une instruction en séance.',
                  'أؤكد استبدال التصويت الإلكتروني للمالك بناءً على تعليمات في الجلسة.'
                )}
              </span>
            </label>
          </div>
        )}

        {/* Resolved Tantièmes Indicator */}
        {selectedVoteLot && (
          <div className="p-3 bg-teal-50 rounded-lg border border-teal-200 flex justify-between items-center text-xs">
            <div>
              <span className="font-bold text-teal-900 block">
                {tr('Pondération Légale Automatique :', 'الترجيح القانوني التلقائي:')}
              </span>
              <span className="text-teal-800">
                {tr(
                  `Ce vote comptera pour exactement ${selectedVoteLot.tantiemes} tantièmes (${((selectedVoteLot.tantiemes / effectiveTotalTantiemes) * 100).toFixed(1)}% des voix de la copropriété).`,
                  `سيُحتسب هذا التصويت بوزن ${selectedVoteLot.tantiemes} جزء (${((selectedVoteLot.tantiemes / effectiveTotalTantiemes) * 100).toFixed(1)}% من مجموع أصوات الملكية المشتركة).`
                )}
              </span>
            </div>
            <span className="font-mono font-bold text-lg text-teal-900 px-3 py-1 bg-white rounded-md border border-teal-300 shrink-0">
              {selectedVoteLot.tantiemes} / {effectiveTotalTantiemes}
            </span>
          </div>
        )}

        {/* 3 Option Choice */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            {tr('Sens du Vote :', 'اتجاه التصويت:')}
          </label>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setInSessionVoteChoice('for')}
              className={`p-2.5 rounded-lg border-2 text-center transition-all ${
                inSessionVoteChoice === 'for'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-bold'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300'
              }`}
            >
              <span className="block text-base">🟢</span>
              <span className="text-xs font-bold block">{tr('POUR', 'موافق (نعم)')}</span>
            </button>

            <button
              type="button"
              onClick={() => setInSessionVoteChoice('against')}
              className={`p-2.5 rounded-lg border-2 text-center transition-all ${
                inSessionVoteChoice === 'against'
                  ? 'border-rose-600 bg-rose-50 text-rose-900 font-bold'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-rose-300'
              }`}
            >
              <span className="block text-base">🔴</span>
              <span className="text-xs font-bold block">{tr('CONTRE', 'معارض (لا)')}</span>
            </button>

            <button
              type="button"
              onClick={() => setInSessionVoteChoice('abstain')}
              className={`p-2.5 rounded-lg border-2 text-center transition-all ${
                inSessionVoteChoice === 'abstain'
                  ? 'border-slate-600 bg-slate-200 text-slate-900 font-bold'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
              }`}
            >
              <span className="block text-base">⚪</span>
              <span className="text-xs font-bold block">{tr('ABSTENTION', 'امتناع')}</span>
            </button>
          </div>
        </div>

        {/* Optional Comment / Proxy */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr('Observation, mandat de procuration ou réserve :', 'ملاحظة، تفويض وكالة أو تحفظ:')}
          </label>
          <input
            type="text"
            value={inSessionVoteComment}
            onChange={(e) => setInSessionVoteComment(e.target.value)}
            placeholder={tr('Ex: Vote exprimé en séance par le mandataire...', 'مثال: تصويت معبر عنه في الجلسة بواسطة الوكيل...')}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:ring-1 focus:ring-teal-500"
          />
        </div>
      </div>
    </Modal>
  );
};

export default AgRecordVoteModal;
