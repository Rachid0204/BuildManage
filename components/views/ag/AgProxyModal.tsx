import React, { useState } from 'react';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import { useLegalFramework } from '../../../hooks/useLegalFramework';

interface AgProxyModalProps {
  attendee: { residentId: string; residentName: string };
  initialProxyName: string;
  busy: boolean;
  onSave: (proxyHolderName: string) => Promise<unknown>;
  onClose: () => void;
}

/** Records the written-proxy holder (mandataire) for a represented copropriétaire. */
const AgProxyModal: React.FC<AgProxyModalProps> = ({ attendee, initialProxyName, busy, onSave, onClose }) => {
  const { tr } = useI18n();
  const { legal } = useLegalFramework();
  const [proxyNameInput, setProxyNameInput] = useState(initialProxyName);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={tr('Mandataire (Procuration écrite · Art. 16-6)', 'الوكيل (تفويض كتابي · المادة 16-6)')}
      maxWidthClass="max-w-md"
      onSubmit={async () => {
        const trimmed = proxyNameInput.trim();
        if (!trimmed) {
          throw new Error(tr('Veuillez saisir le nom complet du mandataire.', 'يرجى إدخال الاسم الكامل للوكيل.'));
        }
        await onSave(trimmed);
    onClose();
  }}
  busy={busy}
    >
      <div className="space-y-4">
        <p className="text-xs text-slate-600">
          {tr(
            `Saisissez le nom complet du mandataire représentant ${attendee.residentName} (${legal.citations.agProxyRefFr} : max ${legal.rules.maxProxiesPerHolder} mandat(s) et ${legal.rules.maxProxyTantiemesSharePercent}% des voix, hors syndic) :`,
            `أدخل الاسم الكامل للوكيل الذي يمثل ${attendee.residentName} (${legal.citations.agProxyRefAr}: حد أقصى ${legal.rules.maxProxiesPerHolder} وكالات و ${legal.rules.maxProxyTantiemesSharePercent}% من الأصوات، باستثناء السنديك):`
          )}
        </p>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr('Nom du mandataire', 'اسم الوكيل')}
          </label>
          <input
            type="text"
            value={proxyNameInput}
            onChange={(e) => setProxyNameInput(e.target.value)}
            placeholder={tr('Ex: Nom et prénom du mandataire', 'مثال: الاسم الكامل للوكيل')}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 outline-none"
            required
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
          >
            {tr('Annuler', 'إلغاء')}
          </Button>
          <Button type="submit" disabled={!proxyNameInput.trim() || busy}>
            {tr('Enregistrer', 'حفظ')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export default AgProxyModal;
