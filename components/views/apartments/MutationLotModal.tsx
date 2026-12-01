import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Apartment, Building, Resident, Syndic } from '../../../types';
import Modal from '../../common/Modal';
import Button from '../../common/Button';
import { DocumentsIcon } from '../../icons/IconComponents';
import { useI18n } from '../../../hooks/useI18n';
import { useToast } from '../../common/Toast';
import {
  addResident,
  assignApartmentOwner,
  getChargesForBuilding,
  getQuittancesForBuilding,
} from '../../../firebase/services';
import {
  exportResidentStatementPDF,
  generateQuitusPDF,
} from '../../../services/pdfOnDemand';

interface MutationLotModalProps {
  isOpen: boolean;
  onClose: () => void;
  building: Building;
  syndic?: Syndic;
  apartment: Apartment | null;
  residents: Resident[];
}

const currencyFormatter = new Intl.NumberFormat('fr-MA', {
  style: 'currency',
  currency: 'MAD',
  minimumFractionDigits: 2,
});

const MutationLotModal: React.FC<MutationLotModalProps> = ({
  isOpen,
  onClose,
  building,
  syndic,
  apartment,
  residents,
}) => {
  const { tr } = useI18n();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [buyerMode, setBuyerMode] = useState<'new' | 'existing'>('new');
  const [existingBuyerId, setExistingBuyerId] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerCin, setBuyerCin] = useState('');
  const [generateCredentials, setGenerateCredentials] = useState(false);
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && apartment) {
      const today = new Date().toISOString().slice(0, 10);
      setBuyerMode('new');
      setExistingBuyerId('');
      setBuyerName('');
      setBuyerPhone('');
      setBuyerEmail('');
      setBuyerCin('');
      setGenerateCredentials(false);
      setReason(`Acte de vente / Mutation notariale du ${today}`);
    }
  }, [isOpen, apartment?.id]);

  const { data: charges = [] } = useQuery({
    queryKey: ['charges', building.id],
    queryFn: () => getChargesForBuilding(building.id),
    enabled: isOpen && Boolean(building.id),
  });

  const { data: quittances = [] } = useQuery({
    queryKey: ['quittances', building.id],
    queryFn: () => getQuittancesForBuilding(building.id),
    enabled: isOpen && Boolean(building.id),
  });

  const currentSeller = useMemo(
    () =>
      apartment?.ownerId
        ? residents.find((r) => r.id === apartment.ownerId && !r.archivedAt) || null
        : null,
    [apartment?.ownerId, residents],
  );

  const eligibleExistingOwners = useMemo(
    () =>
      residents.filter(
        (r) => !r.archivedAt && r.isOwner && r.id !== apartment?.ownerId,
      ),
    [residents, apartment?.ownerId],
  );

  const lotUnpaidSummary = useMemo(() => {
    if (!apartment) return { unpaidCents: 0, unpaidCount: 0 };
    const unpaidCharges = charges.filter(
      (c) => c.apartmentId === apartment.id && c.status !== 'paid',
    );
    const unpaidCents = unpaidCharges.reduce((sum, c) => {
      const amt = Math.round((c.amount || 0) * 100);
      const paid = Math.round((c.paidAmount || 0) * 100);
      return sum + Math.max(0, amt - paid);
    }, 0);
    return {
      unpaidCents,
      unpaidCount: unpaidCharges.filter(
        (c) => Math.round((c.amount || 0) * 100) > Math.round((c.paidAmount || 0) * 100),
      ).length,
    };
  }, [charges, apartment]);

  if (!apartment) return null;

  const isClearForQuitus = lotUnpaidSummary.unpaidCents === 0;
  const unpaidMad = lotUnpaidSummary.unpaidCents / 100;

  const handleDownloadQuitus = () => {
    const sellerObj = currentSeller || {
      name: tr('Propriétaire cédant', 'المالك البائع'),
    };
    const declaredBuyer =
      buyerMode === 'new'
        ? buyerName.trim() || undefined
        : eligibleExistingOwners.find((o) => o.id === existingBuyerId)?.name;
    void generateQuitusPDF(building, apartment, sellerObj, syndic, {
      buyerName: declaredBuyer,
    });
  };

  const handleDownloadStatement = () => {
    if (!currentSeller) return;
    const sellerApts = building.apartments.filter(
      (a) => !a.archivedAt && a.ownerId === currentSeller.id,
    );
    void exportResidentStatementPDF(
      building,
      syndic,
      currentSeller,
      sellerApts.length ? sellerApts : [apartment],
      charges,
      quittances,
    );
  };

  const handleExecuteMutation = async () => {
    if (isSubmitting) return;
    if (reason.trim().length < 3) {
      showToast(
        tr(
          'Veuillez préciser la référence ou le motif de mutation (min. 3 caractères).',
          'يرجى تحديد مرجع أو سبب نقل الملكية (3 أحرف على الأقل).',
        ),
        'error',
      );
      return;
    }

    let targetOwnerId = existingBuyerId;
    if (buyerMode === 'new') {
      if (buyerName.trim().length < 2) {
        showToast(
          tr(
            "Veuillez saisir le nom complet de l'acquéreur.",
            'يرجى إدخال الاسم الكامل للمشتري.',
          ),
          'error',
        );
        return;
      }
      if (buyerPhone.trim().length < 6) {
        showToast(
          tr(
            "Veuillez saisir le numéro de téléphone de l'acquéreur.",
            'يرجى إدخال رقم هاتف المشتري.',
          ),
          'error',
        );
        return;
      }
      if (generateCredentials && !buyerEmail.trim()) {
        showToast(
          tr(
            "Une adresse email est requise pour générer l'accès portail de l'acquéreur.",
            'البريد الإلكتروني مطلوب لتوليد حساب ولوج للمشتري.',
          ),
          'error',
        );
        return;
      }
    } else if (!targetOwnerId) {
      showToast(
        tr(
          'Sélectionnez le copropriétaire acquéreur dans la liste.',
          'يرجى اختيار المالك المشتري من القائمة.',
        ),
        'error',
      );
      return;
    }

    setIsSubmitting(true);
    try {
      if (buyerMode === 'new') {
        const createdBuyer = await addResident(
          {
            buildingId: building.id,
            syndicId: building.syndicId,
            name: buyerName.trim(),
            phone: buyerPhone.trim(),
            email: buyerEmail.trim(),
            ...(buyerCin.trim() ? { cin: buyerCin.trim() } : {}),
            isOwner: true,
          },
          generateCredentials,
        );
        targetOwnerId = createdBuyer.id;
      }

      await assignApartmentOwner({
        buildingId: building.id,
        apartmentId: apartment.id,
        residentId: targetOwnerId,
        expectedOwnerId: apartment.ownerId || null,
        reason: reason.trim(),
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['syndics'] }),
        queryClient.invalidateQueries({ queryKey: ['charges', building.id] }),
        queryClient.invalidateQueries({ queryKey: ['financialReport', building.id] }),
      ]);

      showToast(
        tr(
          `Mutation enregistrée pour le lot ${apartment.number}.`,
          `تم تسجيل نقل ملكية الوحدة ${apartment.number} بنجاح.`,
        ),
        'success',
      );
      onClose();
    } catch (err: any) {
      showToast(
        err?.message ||
          tr('Erreur lors du transfert de propriété.', 'حدث خطأ أثناء نقل الملكية.'),
        'error',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={tr(
        `Vente / Mutation & Quitus — Lot ${apartment.number}`,
        `البيع / نقل الملكية وإبراء الذمة — شقة ${apartment.number}`,
      )}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            {tr('Fermer', 'إغلاق')}
          </Button>
          <Button onClick={() => void handleExecuteMutation()} disabled={isSubmitting}>
            {isSubmitting
              ? tr('Transfert en cours...', 'جاري نقل الملكية...')
              : tr('Valider la mutation du lot', 'تأكيد نقل ملكية الوحدة')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Step 1: Financial Clearance / Quitus */}
        <div
          className={`p-4 rounded-xl border ${
            isClearForQuitus
              ? 'bg-emerald-50/80 border-emerald-200'
              : 'bg-amber-50 border-amber-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span
                className={`inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                  isClearForQuitus
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-200/70 text-amber-900'
                }`}
              >
                {isClearForQuitus
                  ? tr('✓ Libre de toute dette (0,00 MAD)', '✓ بريء الذمة (0,00 درهم)')
                  : tr('⚠ Arriérés non soldés sur ce lot', '⚠ توجد متأخرات غير مؤداة على هذه الوحدة')}
              </span>
              <p className="text-sm font-bold text-slate-900 mt-1.5">
                {tr('Cédant (Vendeur) :', 'المالك البائع :')}{' '}
                {currentSeller?.name || tr('Non assigné', 'غير معين')}
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                {isClearForQuitus
                  ? tr(
                      "Toutes les cotisations appelées sur ce lot sont réglées. Vous pouvez délivrer l'Attestation de Quitus officielle pour le Notaire / Adoul.",
                      'جميع المساهمات المطلوبة على هذه الوحدة مسواة. يمكنكم تسليم شهادة إبراء الذمة الرسمية للموثق أو العدول.',
                    )
                  : tr(
                      `Reste dû sur le lot : ${currencyFormatter.format(unpaidMad)} (${lotUnpaidSummary.unpaidCount} échéance(s)). Émettez un relevé / état daté pour retenue chez le notaire avant de délivrer le quitus.`,
                      `المبلغ المتبقي على الوحدة: ${currencyFormatter.format(unpaidMad)} (${lotUnpaidSummary.unpaidCount} استحقاقات). أصدروا كشف حساب للموثق قبل تسليم إبراء الذمة.`,
                    )}
              </p>
            </div>

            <div className="shrink-0">
              {isClearForQuitus ? (
                <Button
                  type="button"
                  onClick={handleDownloadQuitus}
                  className="bg-emerald-700 hover:bg-emerald-800 text-xs flex items-center gap-1.5"
                >
                  <DocumentsIcon />
                  <span>{tr('Attestation Quitus PDF', 'شهادة إبراء الذمة PDF')}</span>
                </Button>
              ) : (
                currentSeller && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleDownloadStatement}
                    className="border-amber-300 text-amber-950 hover:bg-amber-100 text-xs flex items-center gap-1.5"
                  >
                    <DocumentsIcon />
                    <span>{tr('État Daté / Relevé PDF', 'بيان الوضعية PDF')}</span>
                  </Button>
                )
              )}
            </div>
          </div>
        </div>

        {/* Step 2: Buyer Registration & Ownership Assignment */}
        <div className="border-t border-slate-200 pt-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              {tr('2. Enregistrer le nouvel acquéreur', '2. تسجيل المالك الجديد (المشتري)')}
            </h4>
            {eligibleExistingOwners.length > 0 && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setBuyerMode('new')}
                  className={`px-2.5 py-1 rounded-md font-semibold ${
                    buyerMode === 'new' ? 'bg-teal-700 text-white' : 'text-slate-600'
                  }`}
                >
                  {tr('Nouvel acquéreur', 'مشتري جديد')}
                </button>
                <button
                  type="button"
                  onClick={() => setBuyerMode('existing')}
                  className={`px-2.5 py-1 rounded-md font-semibold ${
                    buyerMode === 'existing' ? 'bg-teal-700 text-white' : 'text-slate-600'
                  }`}
                >
                  {tr('Déjà copropriétaire', 'مالك موجود')}
                </button>
              </div>
            )}
          </div>

          {buyerMode === 'new' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {tr("Nom complet de l'acquéreur *", 'الاسم الكامل للمشتري *')}
                  </label>
                  <input
                    type="text"
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder={tr('Ex: Mme Salma Berrada', 'مثال: السيدة سلمى برادة')}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {tr('Téléphone / WhatsApp *', 'الهاتف / واتساب *')}
                  </label>
                  <input
                    type="tel"
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    placeholder="06 61 00 00 00"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {tr('Email (optionnel)', 'البريد الإلكتروني (اختياري)')}
                  </label>
                  <input
                    type="email"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    placeholder="acquereur@email.ma"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {tr('N° CIN (optionnel)', 'رقم ب.ت.و (اختياري)')}
                  </label>
                  <input
                    type="text"
                    value={buyerCin}
                    onChange={(e) => setBuyerCin(e.target.value)}
                    placeholder="BK123456"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateCredentials}
                  onChange={(e) => setGenerateCredentials(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span>
                  {tr(
                    "Créer immédiatement l'accès portail copropriétaire pour l'acquéreur",
                    'إنشاء حساب ولوج لبوابة الملاك للمشتري فوراً',
                  )}
                </span>
              </label>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {tr('Sélectionner le copropriétaire acquéreur *', 'اختر المالك المشتري *')}
              </label>
              <select
                value={existingBuyerId}
                onChange={(e) => setExistingBuyerId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="">
                  {tr('-- Choisir un copropriétaire --', '-- اختر مالكاً مشتركاً --')}
                </option>
                {eligibleExistingOwners.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name} ({owner.phone})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tr('Référence notariale / Motif de mutation *', 'المرجع التوثيقي / سبب نقل الملكية *')}
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default MutationLotModal;
