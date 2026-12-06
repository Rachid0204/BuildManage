import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AssembleeGenerale, Building, Resident, Syndic } from '../../../types';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import { useToast } from '../../common/Toast';
import { saveAssembleeGenerale } from '../../../firebase/services';

interface AgBureauModalProps {
  activeAG: AssembleeGenerale;
  building: Building;
  syndic?: Syndic;
  eligibleOwners: Resident[];
  onClose: () => void;
}

/** Bureau de séance (président, secrétaire, scrutateur) and PV debate notes. */
const AgBureauModal: React.FC<AgBureauModalProps> = ({ activeAG, building, syndic, eligibleOwners, onClose }) => {
  const { tr } = useI18n();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [bureauPresident, setBureauPresident] = useState(activeAG.presidentName || '');
  const [bureauSecretary, setBureauSecretary] = useState(activeAG.secretaryName || syndic?.name || '');
  const [bureauScrutineer, setBureauScrutineer] = useState(activeAG.scrutineerName || '');
  const [bureauPvSummary, setBureauPvSummary] = useState(activeAG.pvSummary || '');
  const [isSavingBureau, setIsSavingBureau] = useState(false);

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!isSavingBureau) onClose();
      }}
      title={tr('Bureau de séance & Notes du Procès-Verbal', 'مكتب الجلسة وملاحظات المحضر')}
      footer={
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() => onClose()}
            disabled={isSavingBureau}
          >
            {tr('Annuler', 'إلغاء')}
          </Button>
          <Button
            disabled={isSavingBureau}
            onClick={async () => {
              setIsSavingBureau(true);
              try {
                await saveAssembleeGenerale({
                  ...activeAG,
                  presidentName: bureauPresident.trim(),
                  secretaryName: bureauSecretary.trim(),
                  scrutineerName: bureauScrutineer.trim(),
                  pvSummary: bureauPvSummary.trim(),
                });
                await queryClient.invalidateQueries({ queryKey: ['ag', building.id] });
                showToast(
                  tr('Bureau de séance et notes PV enregistrés.', 'تم حفظ مكتب الجلسة وملاحظات المحضر.'),
                  'success',
                );
                onClose();
              } catch (err: any) {
                showToast(
                  err?.message || tr("Impossible d'enregistrer.", 'تعذر الحفظ.'),
                  'error',
                );
              } finally {
                setIsSavingBureau(false);
              }
            }}
          >
            {isSavingBureau ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer', 'حفظ')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-xs sm:text-sm">
        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
          {tr(
            'Le Président de séance est élu parmi les copropriétaires présents (et non pré-rempli avec le gestionnaire). Ces mentions figureront sur le PV officiel.',
            'يُنتخب رئيس الجلسة من بين الملاك المشتركين الحاضرين، وتُدرج هذه البيانات في المحضر الرسمي.',
          )}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tr('Président de séance', 'رئيس الجلسة')}
            </label>
            <input
              type="text"
              list="ag-eligible-owners"
              value={bureauPresident}
              onChange={(e) => setBureauPresident(e.target.value)}
              placeholder={tr('Copropriétaire élu', 'المالك المنتخب')}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
            <datalist id="ag-eligible-owners">
              {eligibleOwners.map((o) => (
                <option key={o.id} value={o.name} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tr('Secrétaire de séance', 'كاتب الجلسة')}
            </label>
            <input
              type="text"
              value={bureauSecretary}
              onChange={(e) => setBureauSecretary(e.target.value)}
              placeholder={syndic?.name || 'Le Syndic'}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tr('Scrutateur / Assesseur', 'الفاحص / المساعد')}
            </label>
            <input
              type="text"
              list="ag-eligible-owners"
              value={bureauScrutineer}
              onChange={(e) => setBureauScrutineer(e.target.value)}
              placeholder={tr('Optionnel', 'اختياري')}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr('Synthèse des débats / Observations PV', 'ملخص المناقشات / ملاحظات المحضر')}
          </label>
          <textarea
            rows={4}
            value={bureauPvSummary}
            onChange={(e) => setBureauPvSummary(e.target.value)}
            placeholder={tr(
              'Points débattus, réserves éventuelles exprimées en séance...',
              'النقاط المناقشة، التحفظات المسجلة خلال الجلسة...',
            )}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
          />
        </div>
      </div>
    </Modal>
  );
};

export default AgBureauModal;
