import React, { useState } from 'react';
import type { Resident, UserProfile } from '../../../types';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { notifyOperation } from '../../../utils/formFeedback';
import { useI18n } from '../../../hooks/useI18n';

interface ResidentPasswordModalProps {
  isOpen: boolean;
  currentResident: Resident;
  userProfile: UserProfile | null;
  isOwnerResident: boolean;
  changePassword: (newPassword: string) => Promise<void>;
  onClose: () => void;
}

/** Personal password customization modal for Resident Portal accounts. */
const ResidentPasswordModal: React.FC<ResidentPasswordModalProps> = ({
  isOpen,
  currentResident,
  userProfile,
  isOwnerResident,
  changePassword,
  onClose,
}) => {
  const { tr } = useI18n();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handlePasswordSubmit = async () => {
    setPasswordMsg(null);
    if (newPassword.length < 10) {
      setPasswordMsg({
        type: 'error',
        text: tr(
          'Le nouveau mot de passe doit comporter au moins 10 caractères.',
          'يجب أن تتكون كلمة المرور الجديدة من 10 أحرف على الأقل.'
        ),
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMsg({
        type: 'error',
        text: tr('Les deux mots de passe ne correspondent pas.', 'كلمتا المرور غير متطابقتين.'),
      });
      return;
    }
    try {
      await changePassword(newPassword);
      notifyOperation({ operation: 'changePassword' });
      setPasswordMsg({
        type: 'success',
        text: tr(
          'Votre mot de passe personnel a été enregistré avec succès.',
          'تم حفظ كلمة المرور الشخصية الخاصة بكم بنجاح.'
        ),
      });
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => {
        onClose();
        setPasswordMsg(null);
      }, 1500);
    } catch (e: any) {
      setPasswordMsg({
        type: 'error',
        text:
          e?.message ||
          tr(
            'Erreur lors de la mise à jour du mot de passe.',
            'حدث خطأ أثناء تحديث كلمة المرور.'
          ),
      });
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onSubmit={handlePasswordSubmit}
      onClose={() => onClose()}
      title={tr(
        'Sécurité du compte & Mot de passe personnel',
        'أمان الحساب وكلمة المرور الشخصية'
      )}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => onClose()}>
            {tr('Annuler', 'إلغاء')}
          </Button>
          <Button type="submit">
            {tr('Enregistrer le mot de passe', 'حفظ كلمة المرور')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
          <div>
            {tr('Compte :', 'الحساب :')}{' '}
            <strong>{currentResident?.name || userProfile?.displayName}</strong> (
            {isOwnerResident ? tr('Copropriétaire', 'مالك مشترك') : tr('Locataire', 'مكتري')})
          </div>
          <div className="font-mono text-slate-500 mt-0.5">
            {tr('Identifiant :', 'المعرف :')} {currentResident?.email || userProfile?.email}
            {currentResident?.cin ? ` • CIN : ${currentResident.cin}` : ''}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr(
              'Nouveau mot de passe (min. 10 caractères)',
              'كلمة المرور الجديدة (10 أحرف على الأقل)'
            )}
          </label>
          <input
            type="password"
            required
            minLength={10}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr('Confirmer le nouveau mot de passe', 'تأكيد كلمة المرور الجديدة')}
          </label>
          <input
            type="password"
            required
            minLength={10}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
          />
        </div>

        {passwordMsg && (
          <div
            className={`p-3 rounded-lg text-xs font-medium border ${
              passwordMsg.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {passwordMsg.text}
          </div>
        )}
      </div>
    </Modal>
  );
};

export default ResidentPasswordModal;
