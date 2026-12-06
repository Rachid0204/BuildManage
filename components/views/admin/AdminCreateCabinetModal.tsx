import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import { remoteMutation } from '../../../firebase/services';
import { generateSecureRandomDigits } from '../../../utils/security';
import { PLANS, PLAN_CATALOG } from '../../../utils/subscriptionPolicy';
import type { SubscriptionPlan } from '../../../types';

interface AdminCreateCabinetModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Super-Admin modal to provision a new Syndic cabinet with optional initial residence. */
const AdminCreateCabinetModal: React.FC<AdminCreateCabinetModalProps> = ({ isOpen, onClose }) => {
  const { tr, language } = useI18n();
  const queryClient = useQueryClient();

  const [newCabinetName, setNewCabinetName] = useState('');
  const [newManagerName, setNewManagerName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState(
    () => `SyndicUnion-${generateSecureRandomDigits(6)}!`,
  );
  const [newPhone, setNewPhone] = useState('+212 6 00 00 00 00');
  const [newCity, setNewCity] = useState('Casablanca');
  const [newPlan, setNewPlan] = useState<SubscriptionPlan>('professional');
  const [newBuildingName, setNewBuildingName] = useState('');
  const [newBuildingAddress, setNewBuildingAddress] = useState('');
  const [newApartmentsCount, setNewApartmentsCount] = useState(8);
  const [newMonthlyFees, setNewMonthlyFees] = useState(250);
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    if (isOpen) setCreateError('');
  }, [isOpen]);

  const createSyndicMutation = useMutation({
    mutationFn: async () => {
      if (newPassword.length < 10)
        throw new Error(
          tr(
            'Mot de passe : 10 caractères minimum.',
            'كلمة المرور: عشرة أحرف على الأقل.',
          ),
        );
      if (newBuildingName.trim() && !newBuildingAddress.trim())
        throw new Error(
          tr(
            "L'adresse de l'immeuble initial est obligatoire.",
            'عنوان العمارة الأولية مطلوب.',
          ),
        );
      return remoteMutation('adminCreateCabinet', [
        {
          name: newCabinetName.trim(),
          email: newEmail.trim(),
          managerName: newManagerName.trim(),
          password: newPassword,
          phone: newPhone.trim(),
          city: newCity.trim(),
          plan: newPlan,
          initialBuilding: newBuildingName.trim()
            ? {
                name: newBuildingName.trim(),
                address: newBuildingAddress.trim(),
                apartmentsCount: Number(newApartmentsCount),
                monthlyFees: Number(newMonthlyFees),
              }
            : undefined,
        },
      ]);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['syndics'] });
      onClose();
      setNewCabinetName('');
      setNewManagerName('');
      setNewEmail('');
      setNewBuildingName('');
      setNewBuildingAddress('');
      setCreateError('');
    },
    onError: (err: unknown) => {
      setCreateError(
        err instanceof Error
          ? err.message
          : tr(
              'Erreur lors de la création du cabinet.',
              'حدث خطأ أثناء إنشاء المكتب.',
            ),
      );
    },
  });

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onSubmit={async () => {
        if (
          newCabinetName.trim().length < 2 ||
          !/^\S+@\S+\.\S+$/.test(newEmail.trim())
        )
          throw new Error(
            tr(
              'Renseignez le nom du cabinet et une adresse email valide.',
              'أدخل اسم المكتب وبريداً إلكترونياً صحيحاً.',
            ),
          );
        await createSyndicMutation.mutateAsync();
      }}
      busy={createSyndicMutation.isPending}
      onClose={() => onClose()}
      title={tr(
        'Créer un Nouveau Cabinet Syndic',
        'إنشاء مكتب سنديك جديد',
      )}
      footer={
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() => onClose()}
          >
            {tr('Annuler', 'إلغاء')}
          </Button>
          <Button
            type="submit"
            disabled={createSyndicMutation.isPending}
            className="bg-teal-700 hover:bg-teal-800 text-white font-bold"
          >
            {createSyndicMutation.isPending
              ? tr('Création...', 'جاري الإنشاء...')
              : tr('Créer le Cabinet Syndic', 'إنشاء مكتب السنديك')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3.5 text-xs">
        {createError && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
            {createError}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {tr('Nom du Cabinet Syndic *', 'اسم مكتب السنديك *')}
            </label>
            <input
              type="text"
              value={newCabinetName}
              onChange={(e) => setNewCabinetName(e.target.value)}
              placeholder="Ex: Atlas Copro Gestion"
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {tr('Nom du Gérant / Syndic', 'اسم المسير / السنديك')}
            </label>
            <input
              type="text"
              value={newManagerName}
              onChange={(e) => setNewManagerName(e.target.value)}
              placeholder="Ex: Karim Tazi"
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {tr('Email de connexion *', 'البريد الإلكتروني للدخول *')}
            </label>
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="contact@atlascopro.ma"
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {tr('Mot de passe initial', 'كلمة المرور الأولية')}
            </label>
            <input
              type="text"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {tr('Téléphone', 'الهاتف')}
            </label>
            <input
              type="text"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {tr('Ville', 'المدينة')}
            </label>
            <input
              type="text"
              value={newCity}
              onChange={(e) => setNewCity(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div>
          <label className="block font-bold text-slate-700 mb-1">
            {tr('Forfait SaaS :', 'باقة الاشتراك SaaS :')}
          </label>
          <select
            value={newPlan}
            onChange={(e) => setNewPlan(e.target.value as SubscriptionPlan)}
            className="w-full p-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
          >
            {(['starter', 'professional', 'enterprise'] as const).map(
              (planKey) => {
                const entry = PLAN_CATALOG[planKey];
                return (
                  <option key={planKey} value={planKey}>
                    {language === 'ar'
                      ? `${entry.nameAr} — ${PLANS[planKey].price} درهم/شهر (${entry.limitLabelAr})`
                      : `${entry.nameFr} — ${PLANS[planKey].price} MAD/mois (${entry.limitLabelFr})`}
                  </option>
                );
              },
            )}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
          <div className="sm:col-span-1">
            <label className="block font-bold text-slate-700 mb-1">
              {tr('1ère Résidence', 'الإقامة الأولى')}
            </label>
            <input
              type="text"
              value={newBuildingName}
              onChange={(e) => setNewBuildingName(e.target.value)}
              placeholder="Résidence Al Amal"
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          </div>
          <label className="block text-sm">
            {tr('Adresse réelle de l’immeuble', 'العنوان الفعلي للعمارة')}
            <input
              className="border rounded p-2 w-full"
              value={newBuildingAddress}
              onChange={(e) => setNewBuildingAddress(e.target.value)}
            />
          </label>
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {tr('Nombre de lots', 'عدد الشقق')}
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={newApartmentsCount || ''}
              onChange={(e) =>
                setNewApartmentsCount(
                  e.target.value === ''
                    ? 0
                    : Math.max(0, Number(e.target.value)),
                )
              }
              onBlur={() => {
                if (!newApartmentsCount || newApartmentsCount < 1)
                  setNewApartmentsCount(8);
              }}
              className="w-full p-2.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {tr('Cotisation (MAD)', 'واجب السنديك (درهم)')}
            </label>
            <input
              type="number"
              min={50}
              value={newMonthlyFees || ''}
              onChange={(e) =>
                setNewMonthlyFees(
                  e.target.value === ''
                    ? 0
                    : Math.max(0, Number(e.target.value)),
                )
              }
              onBlur={() => {
                if (!newMonthlyFees || newMonthlyFees < 50)
                  setNewMonthlyFees(250);
              }}
              className="w-full p-2.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default AdminCreateCabinetModal;
