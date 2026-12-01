import React, { useState, useEffect, useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import ArchiveBuildings from './ArchiveBuildings';
import type { Building, Syndic } from '../../types';
import Card from '../common/Card';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { PlusIcon, PencilIcon, TrashIcon } from '../icons/IconComponents';
import { useI18n } from '../../hooks/useI18n';
import { useLegalFramework } from '../../hooks/useLegalFramework';
import { getBuildingReserveRate } from '../../utils/security';
import {
  getChargesForBuilding,
  getMaintenanceRequestsForBuilding,
  getPaymentProofsForBuilding,
} from '../../firebase/services';
import { isChargeEffectivelyOverdue } from '../../shared/moroccoDate';
import {
  PLAN_CATALOG,
  getBuildingCapacity,
  getEffectiveSubscriptionStatus,
  subscriptionCanWrite,
} from '../../utils/subscriptionPolicy';

export type BuildingFormPayload = Omit<
  Building,
  | 'id'
  | 'residents'
  | 'apartments'
  | 'announcements'
  | 'documents'
  | 'financials'
  | 'syndicId'
>;

type BuildingModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onSaveCreate: (
    buildingData: BuildingFormPayload,
    numApartments: number,
    numberingSystem: 'numeric' | 'alphabetic' | 'floor_numeric',
    floorsCount: number
  ) => Promise<unknown> | void;
  onSaveUpdate?: (
    buildingId: string,
    updates: Partial<BuildingFormPayload> & { syncApartmentFees?: boolean }
  ) => Promise<unknown> | void;
  existingBuilding?: Building | null;
  syndicName: string;
};

const BuildingModal: React.FC<BuildingModalProps> = ({
  isOpen,
  onClose,
  onSaveCreate,
  onSaveUpdate,
  existingBuilding,
  syndicName,
}) => {
  const { t, tr } = useI18n();
  const { legal } = useLegalFramework();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [numApartments, setNumApartments] = useState('12');
  const [floorsCount, setFloorsCount] = useState('4');
  const [numberingSystem, setNumberingSystem] = useState<
    'numeric' | 'alphabetic' | 'floor_numeric'
  >('floor_numeric');
  const [monthlyFees, setMonthlyFees] = useState('250');
  const [totalTantiemes, setTotalTantiemes] = useState('1000');
  const [reserveFundRate, setReserveFundRate] = useState(() => String(legal.rules.defaultReserveFundPercent));
  const [bankName, setBankName] = useState('');
  const [bankRib, setBankRib] = useState('');
  const [managerName, setManagerName] = useState('');
  const [managerPhone, setManagerPhone] = useState('');
  const [disableCommunityChat, setDisableCommunityChat] = useState(false);
  const [syncApartmentFees, setSyncApartmentFees] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (existingBuilding) {
      setName(existingBuilding.name || '');
      setAddress(existingBuilding.address || '');
      setCity(existingBuilding.city || '');
      setMonthlyFees(String(existingBuilding.monthlySyndicFees ?? 250));
      setTotalTantiemes(String(existingBuilding.totalTantiemes || 1000));
      setReserveFundRate(String(getBuildingReserveRate(existingBuilding)));
      setBankName(existingBuilding.bankName || '');
      setBankRib(existingBuilding.bankRib || '');
      setManagerName(existingBuilding.managerName || '');
      setManagerPhone(existingBuilding.managerPhone || '');
      setDisableCommunityChat(Boolean(existingBuilding.disableCommunityChat));
      setSyncApartmentFees(false);
    } else {
      setName('');
      setAddress('');
      setCity('');
      setNumApartments('12');
      setFloorsCount('4');
      setNumberingSystem('floor_numeric');
      setMonthlyFees('250');
      setTotalTantiemes('1000');
      setReserveFundRate(String(legal.rules.defaultReserveFundPercent));
      setBankName('');
      setBankRib('');
      setManagerName('');
      setManagerPhone('');
      setDisableCommunityChat(false);
      setSyncApartmentFees(false);
    }
    setErrors({});
  }, [existingBuilding?.id, isOpen]);

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (name.trim().length < 2)
      newErrors.name = t('buildings.modal.validation.nameRequired');
    if (address.trim().length < 3)
      newErrors.address = t('buildings.modal.validation.addressRequired');
    if (city.trim().length < 2)
      newErrors.city = t('buildings.modal.validation.cityRequired');

    if (!existingBuilding) {
      const numApt = Number(numApartments);
      if (!numApartments.trim()) {
        newErrors.numApartments = t(
          'buildings.modal.validation.numApartmentsRequired'
        );
      } else if (!Number.isInteger(numApt) || numApt < 0) {
        newErrors.numApartments = t(
          'buildings.modal.validation.numApartmentsInvalid'
        );
      }
    }

    const fees = parseFloat(monthlyFees);
    if (!monthlyFees.trim()) {
      newErrors.monthlyFees = t(
        'buildings.modal.validation.monthlyFeesRequired'
      );
    } else if (!Number.isFinite(fees) || fees < 0) {
      newErrors.monthlyFees = t(
        'buildings.modal.validation.monthlyFeesInvalid'
      );
    }

    const parsedTantiemes = Number(totalTantiemes);
    if (!totalTantiemes.trim() || !Number.isInteger(parsedTantiemes) || parsedTantiemes < 1 || parsedTantiemes > 1_000_000) {
      newErrors.totalTantiemes = tr(
        'La base des tantièmes doit être un entier positif (ex: 1 000 ou 10 000).',
        'يجب أن يكون مجموع الحصص عدداً صحيحاً موجباً (مثل 1000 أو 10000).'
      );
    }

    if (!Number.isFinite(Number(reserveFundRate)) || !reserveFundRate.trim() || Number(reserveFundRate) < 0 || Number(reserveFundRate) > 100)
      newErrors.reserveFundRate = tr('Le fonds de réserve doit être compris entre 0 et 100 %.', 'نسبة الاحتياطي يجب أن تكون بين 0 و100٪.');
    if (!existingBuilding && (!Number.isInteger(Number(floorsCount)) || Number(floorsCount) < 1))
      newErrors.floorsCount = tr('Indiquez un nombre entier de niveaux supérieur à zéro.', 'أدخل عدداً صحيحاً موجباً للطوابق.');
    if (bankRib.trim() && !/^\d{24}$/.test(bankRib.replace(/\s/g, '')))
      newErrors.bankRib = tr('Le RIB doit contenir exactement 24 chiffres.', 'يجب أن يتكون رقم الحساب البنكي RIB من 24 رقماً بالضبط.');
    setErrors(newErrors);
    if (Object.keys(newErrors).length) throw new Error(Object.values(newErrors).join("\n"));
    return true;
  };

  const handleSave = async () => {
    if (!validate()) return;

    const cleanRib = bankRib.replace(/\s/g, '').trim();
    const parsedTantiemes = parseInt(totalTantiemes, 10) || 1000;
    if (existingBuilding && onSaveUpdate) {
      // Send empty strings for cleared optional fields so the server removes them instead of ignoring omitted keys.
      await onSaveUpdate(existingBuilding.id, {
        name: name.trim(),
        address: address.trim(),
        city: city.trim(),
        monthlySyndicFees: parseFloat(monthlyFees),
        totalTantiemes: parsedTantiemes,
        reserveFundRate: Number(reserveFundRate),
        bankName: bankName.trim(),
        bankRib: cleanRib,
        managerName: managerName.trim(),
        managerPhone: managerPhone.trim(),
        disableCommunityChat,
        syncApartmentFees,
      });
    } else {
      const payload: BuildingFormPayload = {
        name: name.trim(),
        address: address.trim(),
        city: city.trim(),
        monthlySyndicFees: parseFloat(monthlyFees),
        totalTantiemes: parsedTantiemes,
        reserveFundRate: Number(reserveFundRate),
        bankName: bankName.trim() || undefined,
        bankRib: cleanRib || undefined,
        managerName: managerName.trim() || undefined,
        managerPhone: managerPhone.trim() || undefined,
        ...(disableCommunityChat ? { disableCommunityChat: true } : {}),
      };
      await onSaveCreate(
        payload,
        Math.max(0, parseInt(numApartments, 10) || 0),
        numberingSystem,
        Math.max(1, parseInt(floorsCount, 10) || 1)
      );
    }
    onClose();
  };

  const renderError = (field: string) =>
    errors[field] ? (
      <p className="text-xs text-red-600 mt-1">{errors[field]}</p>
    ) : null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={handleSave}
      title={
        existingBuilding
          ? `${tr("Modifier l'immeuble :", 'تعديل العمارة :')} ${existingBuilding.name}`
          : t('buildings.modal.addTitle')
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('buildings.modal.cancel')}
          </Button>
          <Button type="submit" className="ms-3">
            {existingBuilding
              ? tr('Enregistrer les modifications', 'حفظ التعديلات')
              : t('buildings.modal.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label
            htmlFor="bld-name"
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            {t('buildings.modal.name')}
          </label>
          <input
            type="text"
            id="bld-name"
            required
              value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('buildings.modal.namePlaceholder')}
            className={`block w-full px-3 py-2 border rounded-md text-sm ${
              errors.name ? 'border-red-500' : 'border-slate-300'
            }`}
          />
          {renderError('name')}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label
              htmlFor="bld-address"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              {t('buildings.modal.address')}
            </label>
            <input
              type="text"
              id="bld-address"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t('buildings.modal.addressPlaceholder')}
              className={`block w-full px-3 py-2 border rounded-md text-sm ${
                errors.address ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {renderError('address')}
          </div>
          <div>
            <label
              htmlFor="bld-city"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              {t('buildings.modal.city')}
            </label>
            <input
              type="text"
              id="bld-city"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={t('buildings.modal.cityPlaceholder')}
              className={`block w-full px-3 py-2 border rounded-md text-sm ${
                errors.city ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {renderError('city')}
          </div>
        </div>

        {!existingBuilding && (
          <div className="p-3.5 bg-slate-50 rounded-lg border border-slate-200 space-y-3">
            <p className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              {tr('Génération initiale des lots (Optionnel)', 'الإنشاء الأولي للشقق والوحدات (اختياري)')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="bld-num-apartments"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  {tr('Nombre de lots', 'عدد الشقق / الوحدات')}
                </label>
                <input
                  type="number"
                  id="bld-num-apartments"
                  min={0}
                  value={numApartments}
                  onChange={(e) => setNumApartments(e.target.value)}
                  placeholder="Ex: 12"
                  className={`block w-full px-3 py-2 border rounded-md text-sm bg-white ${
                    errors.numApartments ? 'border-red-500' : 'border-slate-300'
                  }`}
                />
                {renderError('numApartments')}
              </div>
              <div>
                <label
                  htmlFor="bld-floors"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  {tr("Nombre d'étages", 'عدد الطوابق')}
                </label>
                <input
                  type="number"
                  id="bld-floors"
                  min={1}
                  value={floorsCount}
                  onChange={(e) => setFloorsCount(e.target.value)}
                  placeholder="Ex: 4"
                  className={`block w-full px-3 py-2 border rounded-md text-sm bg-white ${
                    errors.floorsCount ? 'border-red-500' : 'border-slate-300'
                  }`}
                />
                {renderError('floorsCount')}
              </div>
              <div>
                <label
                  htmlFor="bld-numbering"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  {tr('Format de numérotation', 'صيغة الترقيم')}
                </label>
                <select
                  id="bld-numbering"
                  value={numberingSystem}
                  onChange={(e) =>
                    setNumberingSystem(
                      e.target.value as 'numeric' | 'alphabetic' | 'floor_numeric'
                    )
                  }
                  className="block w-full px-3 py-2 border border-slate-300 bg-white rounded-md text-sm"
                >
                  <option value="floor_numeric">
                    {tr('Par étage (101, 102, 201...)', 'حسب الطابق (101، 102، 201...)')}
                  </option>
                  <option value="numeric">
                    {tr('Numérique (1, 2, 3...)', 'رقمي تسلسلي (1، 2، 3...)')}
                  </option>
                  <option value="alphabetic">
                    {tr('Alphabétique (A, B, C...)', 'أبجدي (A, B, C...)')}
                  </option>
                </select>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              {tr(
                "Vous pourrez aussi générer ou personnaliser des lots par bloc/étage via l'outil de création en masse dans le module Lots & Appartements.",
                'يمكنكم أيضاً إنشاء أو تخصيص الشقق حسب العمارة أو الطابق عبر أداة الإنشاء الجماعي في قسم الشقق والوحدات.'
              )}
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="bld-monthly-fees"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              {t('buildings.modal.monthlyFees')} (MAD)
            </label>
            <input
              type="number"
              id="bld-monthly-fees"
              min={0}
              step="any"
              value={monthlyFees}
              onChange={(e) => setMonthlyFees(e.target.value)}
              placeholder={t('buildings.modal.monthlyFeesPlaceholder')}
              className={`block w-full px-3 py-2 border rounded-md text-sm ${
                errors.monthlyFees ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {renderError('monthlyFees')}
          </div>
          <div>
            <label
              htmlFor="bld-reserve-rate"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              {tr('Fonds de réserve (%)', 'صندوق الاحتياط (%)')}
            </label>
            <input
              type="number"
              id="bld-reserve-rate"
              min={0}
              max={100}
              step="any"
              value={reserveFundRate}
              onChange={(e) => setReserveFundRate(e.target.value)}
              placeholder="Ex: 5"
              className="block w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
            {renderError('reserveFundRate')}
          </div>
        </div>

        {existingBuilding && (
          <label className="flex items-center gap-2 text-xs text-slate-700 bg-amber-50 border border-amber-200 p-2.5 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={syncApartmentFees}
              onChange={(e) => setSyncApartmentFees(e.target.checked)}
              className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
            />
            <span>
              {tr(
                `Appliquer cette nouvelle cotisation mensuelle (${monthlyFees || 0} MAD) à tous les lots existants de l'immeuble`,
                `تطبيق هذه المساهمة الشهرية الجديدة (${monthlyFees || 0} درهم) على جميع الشقق الحالية في العمارة`
              )}
            </span>
          </label>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="bld-bank-name"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              {tr('Banque de la copropriété', 'بنك اتحاد الملاك')}
            </label>
            <input
              type="text"
              id="bld-bank-name"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Ex: Attijariwafa Bank, CIH, BCP..."
              className="block w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="bld-bank-rib"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              {tr('RIB (24 chiffres)', 'رقم الحساب البنكي RIB (24 رقماً)')}
            </label>
            <input
              type="text"
              id="bld-bank-rib"
              value={bankRib}
              onChange={(e) => setBankRib(e.target.value)}
              placeholder="Ex: 007 780 0001234567890123 45"
              className={`block w-full px-3 py-2 border rounded-md text-sm font-mono ${
                errors.bankRib ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {renderError('bankRib')}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="bld-manager-name"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              {t('buildings.modal.managerName')} ({tr('Concierge / Responsable', 'الحارس / المسؤول')})
            </label>
            <input
              type="text"
              id="bld-manager-name"
              value={managerName}
              onChange={(e) => setManagerName(e.target.value)}
              placeholder={t('buildings.modal.managerNamePlaceholder')}
              className="block w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="bld-manager-phone"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              {t('buildings.modal.managerPhone')}
            </label>
            <input
              type="text"
              id="bld-manager-phone"
              value={managerPhone}
              onChange={(e) => setManagerPhone(e.target.value)}
              placeholder={t('buildings.modal.managerPhonePlaceholder')}
              className="block w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
        </div>

        <div className="p-3 bg-indigo-50/60 border border-indigo-200/80 rounded-lg space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="bld-total-tantiemes"
              className="block text-xs font-semibold text-slate-800"
            >
              {tr('Base totale des tantièmes (Règlement de copropriété)', 'مجموع الحصص العقارية (نظام الملكية المشتركة)')}
            </label>
            <div className="flex items-center gap-1.5">
              {['1000', '10000'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTotalTantiemes(preset)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border transition-colors ${
                    totalTantiemes === preset
                      ? 'bg-indigo-700 text-white border-indigo-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {preset === '1000' ? '1 000' : '10 000'}
                </button>
              ))}
            </div>
          </div>
          <input
            type="number"
            id="bld-total-tantiemes"
            min="1"
            max="1000000"
            step="1"
            value={totalTantiemes}
            onChange={(e) => setTotalTantiemes(e.target.value)}
            className="block w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono bg-white"
          />
          <p className="text-[11px] text-slate-500">
            {tr(
              '1 000 millièmes, 10 000 dix-millièmes (ANCFCC) ou total personnalisé inscrit au règlement.',
              '1000 جزء، 10000 جزء (المحافظة العقارية) أو مجموع مخصص حسب نظام الملكية.'
            )}
          </p>
          {renderError('totalTantiemes')}
        </div>

        <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
          <input
            type="checkbox"
            checked={disableCommunityChat}
            onChange={(e) => setDisableCommunityChat(e.target.checked)}
            className="mt-0.5 h-4 w-4 text-teal-600 border-slate-300 rounded focus:ring-teal-500"
          />
          <span className="text-xs text-slate-700">
            <strong className="block text-slate-900">
              {tr('Désactiver les salons de discussion entre voisins', 'تعطيل قنوات الدردشة العامة بين الجيران')}
            </strong>
            {tr(
              'Conserve uniquement le canal officiel « Bureau du Syndic » et les annonces.',
              'يبقي فقط قناة التواصل الرسمية «مكتب السنديك» والإعلانات الرسمية.'
            )}
          </span>
        </label>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {t('buildings.modal.manager')}
          </label>
          <p className="text-xs text-slate-600 bg-slate-100 px-3 py-2 rounded-md">
            {syndicName}
          </p>
        </div>
      </div>
    </Modal>
  );
};

const SubscriptionStatusCard: React.FC<{ syndic: Syndic }> = ({ syndic }) => {
  const { t, tr, language } = useI18n();
  const { active: currentCount, limit: maxCount, canAdd } = getBuildingCapacity(syndic);
  const isUnlimited = maxCount >= 9999 || maxCount === Infinity;
  const usagePercent = isUnlimited
    ? 0
    : Math.min((currentCount / Math.max(1, maxCount)) * 100, 100);

  const effectiveStatus = getEffectiveSubscriptionStatus(syndic);
  const isExpired = effectiveStatus === 'expired';
  const isCancelled = effectiveStatus === 'cancelled';
  const isTrialing = effectiveStatus === 'trialing';
  const canWrite = subscriptionCanWrite(syndic);

  const badgeStyle =
    effectiveStatus === 'active'
      ? 'bg-emerald-100 text-emerald-800'
      : effectiveStatus === 'trialing'
        ? 'bg-sky-100 text-sky-800'
        : effectiveStatus === 'cancelled'
          ? 'bg-slate-200 text-slate-700'
          : 'bg-rose-100 text-rose-800';
  const badgeLabel =
    effectiveStatus === 'active'
      ? tr('Actif', 'نشط')
      : effectiveStatus === 'trialing'
        ? tr('Essai gratuit (30 j)', 'تجربة مجانية (30 يوماً)')
        : effectiveStatus === 'cancelled'
          ? tr('Suspendu', 'معلق')
          : tr('Expiré', 'منتهي الصلاحية');

  const currentPlanMeta = PLAN_CATALOG[syndic.subscriptionPlan];
  const nextPlan =
    syndic.subscriptionPlan === 'starter'
      ? PLAN_CATALOG.professional
      : syndic.subscriptionPlan === 'professional'
        ? PLAN_CATALOG.enterprise
        : null;

  const expiryMs = Date.parse(
    /^\d{4}-\d{2}-\d{2}$/.test((syndic.subscriptionExpiry || '').trim())
      ? `${syndic.subscriptionExpiry.trim()}T23:59:59.999Z`
      : syndic.subscriptionExpiry || '',
  );
  const daysLeft = Number.isFinite(expiryMs)
    ? Math.max(0, Math.ceil((expiryMs - Date.now()) / 86_400_000))
    : 0;
  const isHealthyCompact = canWrite && canAdd && daysLeft > 15;

  if (isHealthyCompact) {
    return (
      <div className="mb-6 px-4 py-3 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm shadow-2xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className={`px-2.5 py-0.5 text-xs font-semibold rounded-full ${badgeStyle}`}>
            {badgeLabel}
          </span>
          <span className="font-semibold text-slate-800">
            {currentPlanMeta
              ? language === 'ar'
                ? currentPlanMeta.nameAr
                : currentPlanMeta.nameFr
              : syndic.subscriptionPlan}
          </span>
          <span className="text-slate-400">•</span>
          <span className="text-slate-600 font-mono text-xs">
            {isUnlimited
              ? t('subscription.usageUnlimited', { current: String(currentCount) })
              : t('subscription.usage', {
                  current: String(currentCount),
                  max: String(maxCount),
                })}
          </span>
          <span className="text-slate-400">•</span>
          <span className="text-slate-500 text-xs">
            {t('subscription.expiresOn', {
              date: new Date(syndic.subscriptionExpiry).toLocaleDateString(
                language === 'ar' ? 'ar-MA' : 'fr-MA',
              ),
            })}
          </span>
        </div>
        {!isCancelled && (
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('syndik-open-renewal'));
              }
            }}
            className="text-xs font-bold text-teal-700 hover:text-teal-900 underline"
          >
            {tr('Mes factures PDF · Renouveler / Payer →', 'الفواتير PDF · تجديد / دفع الاشتراك ←')}
          </button>
        )}
      </div>
    );
  }

  return (
    <Card className="mb-8 border-t-4 border-primary-500">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-lg font-semibold text-gray-800">
            {t('subscription.status')}
          </h3>
          <span className="text-xs font-mono font-semibold text-slate-500">
            {currentPlanMeta
              ? `${language === 'ar' ? currentPlanMeta.nameAr : currentPlanMeta.nameFr} · ${currentPlanMeta.priceMad} MAD/${tr('mois', 'شهر')}`
              : ''}
          </span>
        </div>
        {!isCancelled && (
          <Button
            type="button"
            variant={isExpired ? 'primary' : 'secondary'}
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('syndik-open-renewal'));
              }
            }}
          >
            {isExpired
              ? tr('Renouveler / Payer maintenant', 'تجديد / الدفع الآن')
              : tr('Renouveler ou changer de forfait', 'تجديد أو ترقية الباقة')}
          </Button>
        )}
      </div>
      <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div>
          <p className="text-sm text-gray-500">
            {t('subscription.plan', {
              plan: currentPlanMeta
                ? language === 'ar'
                  ? currentPlanMeta.nameAr
                  : currentPlanMeta.nameFr
                : t(`subscription.plans.${syndic.subscriptionPlan}` as any),
            })}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`px-2.5 py-1 text-xs font-semibold rounded-full ${badgeStyle}`}
            >
              {badgeLabel}
            </span>
          </div>
        </div>
        <div>
          <p className="text-sm text-gray-500">
            {isUnlimited
              ? t('subscription.usageUnlimited', {
                  current: String(currentCount),
                })
              : t('subscription.usage', {
                  current: String(currentCount),
                  max: String(maxCount),
                })}
          </p>
          {!isUnlimited && (
            <div className="w-full bg-gray-200 rounded-full h-2.5 mt-2">
              <div
                className="bg-primary-600 h-2.5 rounded-full"
                style={{ width: `${usagePercent}%` }}
              ></div>
            </div>
          )}
        </div>
        <div>
          <p className="text-sm text-gray-500">
            {t('subscription.expiresOn', {
              date: new Date(syndic.subscriptionExpiry).toLocaleDateString(
                language === 'ar' ? 'ar-MA' : 'fr-MA',
              ),
            })}
          </p>
        </div>
      </div>
      {(!canWrite || isTrialing) && (
        <div
          className={`mt-4 p-3 text-sm rounded-md ${
            isExpired || isCancelled
              ? 'bg-rose-50 text-rose-800 border border-rose-200'
              : 'bg-sky-50 text-sky-900 border border-sky-200'
          }`}
        >
          {isCancelled
            ? tr(
                'Votre abonnement est actuellement suspendu. Contactez l’administration SyndicUnion pour le réactiver.',
                'اشتراككم معلق حالياً. يرجى التواصل مع إدارة المنصة لإعادة تفعيله.',
              )
            : isExpired
              ? t('subscription.expired')
              : tr(
                  `Période d'essai gratuite active jusqu'au ${new Date(syndic.subscriptionExpiry).toLocaleDateString('fr-MA')}. Profitez de toutes les fonctionnalités pour configurer vos résidences.`,
                  `الفترة التجريبية المجانية مفعلة حتى ${new Date(syndic.subscriptionExpiry).toLocaleDateString('ar-MA')}.`,
                )}
        </div>
      )}
      {!canAdd && nextPlan && (
        <div className="mt-3 p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm rounded-md flex flex-wrap items-center justify-between gap-2">
          <span>{t('subscription.limitReached')}</span>
          <span className="font-bold">
            {tr(
              `Forfait supérieur : ${nextPlan.nameFr} (${nextPlan.limitLabelFr} — ${nextPlan.priceMad} MAD/mois)`,
              `الباقة الأعلى: ${nextPlan.nameAr} (${nextPlan.limitLabelAr} — ${nextPlan.priceMad} درهم/شهر)`,
            )}
          </span>
        </div>
      )}
    </Card>
  );
};

const Buildings: React.FC<{
  syndic: Syndic;
  onAddBuilding: (
    buildingData: BuildingFormPayload,
    numApartments: number,
    numberingSystem: 'numeric' | 'alphabetic' | 'floor_numeric',
    floorsCount?: number
  ) => Promise<unknown> | void;
  onUpdateBuilding?: (
    buildingId: string,
    updates: Partial<BuildingFormPayload> & { syncApartmentFees?: boolean }
  ) => Promise<unknown> | void;
  onDeleteBuilding?: (buildingId: string) => Promise<unknown> | void;
  onSelectBuilding: (building: Building) => void;
}> = ({
  syndic,
  onAddBuilding,
  onUpdateBuilding,
  onDeleteBuilding,
  onSelectBuilding,
}) => {
  const { t, tr } = useI18n();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBuilding, setEditingBuilding] = useState<Building | null>(null);
  const [deletingBuilding, setDeletingBuilding] = useState<Building | null>(null);

  const activeBuildings = syndic.buildings.filter(building => !building.archivedAt);
  const limitReached = !getBuildingCapacity(syndic).canAdd;
  const isExpired = !subscriptionCanWrite(syndic);
  const canAdd = !limitReached && !isExpired;

  const triageQueries = useQueries({
    queries: activeBuildings.map((b) => ({
      queryKey: ['buildingTriage', b.id],
      queryFn: async () => {
        const [charges, proofs, maintenance] = await Promise.all([
          getChargesForBuilding(b.id),
          getPaymentProofsForBuilding(b.id),
          getMaintenanceRequestsForBuilding(b.id),
        ]);
        const overdueMad =
          charges
            .filter((c) => c.status !== 'paid' && isChargeEffectivelyOverdue(c))
            .reduce((sum, c) => {
              const remCents = Math.max(
                0,
                Math.round((c.amount || 0) * 100) - Math.round((c.paidAmount || 0) * 100),
              );
              return sum + remCents;
            }, 0) / 100;
        const pendingProofsCount = proofs.filter((p) => p.status === 'pending').length;
        const openMaintenanceCount = maintenance.filter((m) => m.status !== 'completed').length;
        return { overdueMad, pendingProofsCount, openMaintenanceCount };
      },
      staleTime: 30_000,
    })),
  });

  const triageByBuildingId = useMemo(() => {
    const map = new Map<
      string,
      { overdueMad: number; pendingProofsCount: number; openMaintenanceCount: number }
    >();
    activeBuildings.forEach((b, idx) => {
      const data = triageQueries[idx]?.data;
      if (data) map.set(b.id, data);
    });
    return map;
  }, [activeBuildings, triageQueries]);

  const handleOpenCreate = () => {
    setEditingBuilding(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (e: React.MouseEvent, bld: Building) => {
    e.stopPropagation();
    if (isExpired) return;
    setEditingBuilding(bld);
    setIsModalOpen(true);
  };

  const handleOpenDelete = (e: React.MouseEvent, bld: Building) => {
    e.stopPropagation();
    if (isExpired) return;
    setDeletingBuilding(bld);
  };

  const confirmDelete = async () => {
    if (deletingBuilding && onDeleteBuilding) {
      await onDeleteBuilding(deletingBuilding.id);
    }
    setDeletingBuilding(null);
  };

  return (
    <div>
      <ArchiveBuildings />
      <BuildingModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingBuilding(null);
        }}
        onSaveCreate={onAddBuilding}
        onSaveUpdate={onUpdateBuilding}
        existingBuilding={editingBuilding}
        syndicName={syndic.name}
      />

      {/* Delete Building Confirmation Modal */}
      <Modal
        isOpen={!!deletingBuilding}
        onClose={() => setDeletingBuilding(null)}
        onSubmit={confirmDelete}
        title={tr("Archiver l'immeuble", 'أرشفة العمارة')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeletingBuilding(null)}>
              {tr('Annuler', 'إلغاء')}
            </Button>
            <Button variant="danger" type="submit" className="ms-3">
              {tr("Archiver l'immeuble", 'أرشفة العمارة')}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-slate-600">
          <p>
            {tr('Voulez-vous archiver la résidence', 'هل تريد أرشفة الإقامة')}{' '}
            <strong className="text-slate-900">{deletingBuilding?.name}</strong> ?
          </p>
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
            {tr(
              'Les lots, résidents et historiques sont conservés. La résidence sera masquée des listes actives et pourra être restaurée depuis les immeubles archivés.',
              'سيتم الاحتفاظ بالشقق والسكان والسجلات. ستُخفى الإقامة من القوائم النشطة ويمكن استعادتها من العمارات المؤرشفة.'
            )}
          </div>
        </div>
      </Modal>

      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {t('buildings.title')}
          </h1>
          <p className="text-slate-500 text-sm mt-1">{t('buildings.subtitle')}</p>
        </div>
        <div className="flex flex-col sm:items-end">
          <Button
            icon={<PlusIcon />}
            onClick={handleOpenCreate}
            disabled={!canAdd}
            className={!canAdd ? 'opacity-50 cursor-not-allowed' : ''}
            title={
              !canAdd
                ? limitReached
                  ? t('subscription.limitReached')
                  : t('subscription.expired')
                : ''
            }
          >
            {t('buildings.add')}
          </Button>
        </div>
      </div>

      <SubscriptionStatusCard syndic={syndic} />

      {activeBuildings.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {activeBuildings.map((building) => {
            const activeApts = building.apartments.filter((a) => !a.archivedAt);
            const activeResidents = building.residents.filter((r) => !r.archivedAt);
            const occupiedLots = activeApts.filter(
              (a) => a.ownerId || a.tenantId
            ).length;
            const triage = triageByBuildingId.get(building.id);
            return (
              <Card
                key={building.id}
                className="cursor-pointer hover:shadow-lg hover:border-teal-600 border-slate-200 border transition-all flex flex-col justify-between"
                onClick={() => onSelectBuilding(building)}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">
                        {building.name}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">{`${building.address}, ${building.city}`}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isExpired}
                        onClick={(e) => handleOpenEdit(e, building)}
                        className={`p-2 rounded-lg transition-colors ${
                          isExpired
                            ? 'text-slate-300 cursor-not-allowed opacity-50'
                            : 'text-slate-400 hover:text-teal-700 hover:bg-slate-100'
                        }`}
                        title={
                          isExpired
                            ? t('subscription.expired')
                            : tr("Modifier l'immeuble", 'تعديل العمارة')
                        }
                      >
                        <PencilIcon />
                      </button>
                      {onDeleteBuilding && (
                        <button
                          type="button"
                          disabled={isExpired}
                          onClick={(e) => handleOpenDelete(e, building)}
                          className={`p-2 rounded-lg transition-colors ${
                            isExpired
                              ? 'text-slate-300 cursor-not-allowed opacity-50'
                              : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                          }`}
                          title={
                            isExpired
                              ? t('subscription.expired')
                              : tr("Archiver l'immeuble", 'أرشفة العمارة')
                          }
                        >
                          <TrashIcon />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-lg border border-slate-100 text-xs">
                    <div>
                      <span className="text-slate-400 block text-[11px]">
                        {tr('Cotisation Syndic', 'واجب السنديك الشهري')}
                      </span>
                      <span className="font-mono font-bold text-slate-800">
                        {building.monthlySyndicFees} {tr('MAD / mois', 'درهم / شهر')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[11px]">
                        {tr('Fonds Réserve', 'صندوق الاحتياط')}
                      </span>
                      <span className="font-mono font-bold text-teal-700">
                        {getBuildingReserveRate(building)}%
                      </span>
                    </div>
                  </div>

                  {/* Portfolio Triage Strip */}
                  {triage && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {triage.overdueMad > 0 ? (
                        <span className="px-2 py-0.5 rounded-full font-bold bg-rose-50 text-rose-700 border border-rose-200 font-mono">
                          {tr('Impayés :', 'متأخرات:')} {Math.round(triage.overdueMad).toLocaleString('fr-MA')} MAD
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          ✓ {tr('À jour', 'منتظم')}
                        </span>
                      )}
                      {triage.pendingProofsCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          ⏳ {triage.pendingProofsCount} {tr('virement(s)', 'تحويلات')}
                        </span>
                      )}
                      {triage.openMaintenanceCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200">
                          🔧 {triage.openMaintenanceCount} {tr('incident(s)', 'أعطاب')}
                        </span>
                      )}
                    </div>
                  )}

                  {building.managerName && (
                    <p className="text-xs text-slate-600 mt-3">
                      <span className="font-semibold text-slate-700">
                        {tr('Responsable / Gardien :', 'المسؤول / الحارس :')}
                      </span>{' '}
                      {building.managerName} {building.managerPhone ? `(${building.managerPhone})` : ''}
                    </p>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span className="font-medium">
                    <strong className="text-slate-900">{activeApts.length}</strong>{' '}
                    {tr('lots', 'شقق')} ({occupiedLots} {tr('assignés', 'مُعيّنة')})
                  </span>
                  <span className="font-medium">
                    <strong className="text-slate-900">{activeResidents.length}</strong>{' '}
                    {tr('résidents', 'سكان')}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="text-center py-16">
          <h3 className="text-xl font-medium text-gray-800">
            {t('buildings.noBuildings')}
          </h3>
          <Button
            onClick={handleOpenCreate}
            className="mt-4"
            disabled={!canAdd}
          >
            {t('buildings.add')}
          </Button>
        </Card>
      )}
    </div>
  );
};

export default Buildings;
