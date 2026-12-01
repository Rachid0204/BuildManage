import Form from '../common/Form';
import React, { useState, useEffect, useReducer, useRef } from 'react';
import type { Syndic } from '../../types';
import Card from '../common/Card';
import Button from '../common/Button';
import { useI18n } from '../../hooks/useI18n';
import { useToast } from '../common/Toast';
import { SETTINGS_FIELDS, settingsValues, createSettingsDraft, settingsDraftReducer, type SettingsField } from './settingsDraft';

interface SettingsProps {
  syndic: Syndic;
  onUpdate: (updatedSyndic: Syndic) => Promise<unknown> | void;
}

const SettingsForm: React.FC<SettingsProps> = ({ syndic, onUpdate }) => {
  const { t, tr } = useI18n();
  const { showToast } = useToast();
  const [draft, dispatch] = useReducer(settingsDraftReducer, syndic, createSettingsDraft);
  const { name, logoUrl, phone, email, address, city, bankName, rib, ice, taxId, rc, patente } = draft.values;
  const remote = settingsValues(syndic);
  const isLoading = !!draft.pending;
  const dirty = SETTINGS_FIELDS.some(field => draft.values[field] !== draft.remote[field]);
  const mounted = useRef(true);
  const logoFileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [logoErrorUrl, setLogoErrorUrl] = useState<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // Only Settings scalars trigger hydration. Unrelated SSE object replacements do not.
  useEffect(() => { dispatch({ type: 'remote', values: remote }); },
    [remote.name, remote.logoUrl, remote.phone, remote.email, remote.address, remote.city, remote.bankName, remote.rib, remote.ice, remote.taxId, remote.rc, remote.patente]);
  const edit = (field: SettingsField, value: string) => dispatch({ type: 'edit', field, value });
  const labels: Record<SettingsField, string> = {
    name: t('settings.companyName'),
    logoUrl: t('settings.logoUrl'),
    phone: tr('Téléphone du cabinet', 'هاتف المكتب'),
    email: tr('Email de contact', 'البريد الإلكتروني للتواصل'),
    address: tr('Adresse du cabinet', 'عنوان المكتب'),
    city: tr('Ville', 'المدينة'),
    bankName: tr('Banque du cabinet', 'بنك المكتب'),
    rib: tr('RIB du cabinet (24 chiffres)', 'الحساب البنكي للمكتب (24 رقماً)'),
    ice: t('settings.ice'),
    taxId: t('settings.taxId'),
    rc: t('settings.rc'),
    patente: t('settings.patente'),
  };

  const handleLogoFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      const msg = tr('Formats acceptés : PNG, JPG ou WebP.', 'الصيغ المقبولة: PNG أو JPG أو WebP.');
      setMessage({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      const msg = tr('Logo trop volumineux (max 4 Mo).', 'حجم الشعار كبير جداً (الحد الأقصى 4 ميغابايت).');
      setMessage({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) return;
      const img = new Image();
      img.onload = () => {
        const maxW = 320;
        const maxH = 160;
        const scale = Math.min(1, maxW / Math.max(1, img.width), maxH / Math.max(1, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          const compressed = canvas.toDataURL(outMime, 0.85);
          setLogoErrorUrl(null);
          edit('logoUrl', compressed);
        } else {
          edit('logoUrl', rawDataUrl);
        }
      };
      img.onerror = () => edit('logoUrl', rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setMessage(null);

    const safeName = (name ?? '').trim();
    const safeLogoUrl = (logoUrl ?? '').trim();
    const safePhone = (phone ?? '').trim();
    const safeEmail = (email ?? '').trim();
    const safeAddress = (address ?? '').trim();
    const safeCity = (city ?? '').trim();
    const safeBankName = (bankName ?? '').trim();
    const safeRib = (rib ?? '').replace(/\s/g, '').trim();
    const safeIce = (ice ?? '').replace(/\s/g, '').trim();
    const safeTaxId = (taxId ?? '').trim();
    const safeRc = (rc ?? '').trim();
    const safePatente = (patente ?? '').trim();

    const failValidation = (text: string) => {
      setMessage({ type: 'error', text });
      showToast(text, 'error');
    };

    if (safeName.length < 2) {
      failValidation(t('settings.validation.nameRequired'));
      return;
    }

    if (safeLogoUrl) {
      const isDataImage = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(safeLogoUrl) && safeLogoUrl.length <= 250_000;
      let validUrl = isDataImage;
      if (!validUrl) {
        try {
          const parsed = new URL(safeLogoUrl);
          validUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
        } catch {
          validUrl = false;
        }
      }
      if (!validUrl) {
        failValidation(
          tr(
            "Le logo doit être une image téléversée (PNG/JPG/WebP) ou une adresse HTTP(S) valide.",
            'يجب أن يكون الشعار صورة مرفوعة (PNG/JPG/WebP) أو رابط HTTP(S) صالحاً.'
          )
        );
        return;
      }
    }

    if (safeEmail && !/^\S+@\S+\.\S+$/.test(safeEmail)) {
      failValidation(
        tr('Veuillez saisir une adresse email de contact valide.', 'يرجى إدخال بريد إلكتروني صحيح للتواصل.')
      );
      return;
    }

    if (safeRib && !/^\d{24}$/.test(safeRib)) {
      failValidation(
        tr('Le RIB du cabinet doit comporter exactement 24 chiffres.', 'يجب أن يتكون رقم الحساب البنكي RIB من 24 رقماً بالضبط.')
      );
      return;
    }

    if (safeIce && !/^\d{15}$/.test(safeIce)) {
      failValidation(
        tr(
          "L'identifiant Commun de l'Entreprise (ICE) doit comporter exactement 15 chiffres.",
          'يجب أن يتكون التعريف الموحد للمقاولة (ICE) من 15 رقماً بالضبط.'
        )
      );
      return;
    }

    const submitted: Record<SettingsField, string> = {
      name: safeName,
      logoUrl: safeLogoUrl,
      phone: safePhone,
      email: safeEmail,
      address: safeAddress,
      city: safeCity,
      bankName: safeBankName,
      rib: safeRib,
      ice: safeIce,
      taxId: safeTaxId,
      rc: safeRc,
      patente: safePatente,
    };
    // Never include protected subscription/ownership fields in Settings payloads to avoid spurious 403s
    // when subscription metadata changes concurrently on the server.
    const updatePayload = { id: syndic.id, ...submitted } as Syndic;
    dispatch({ type: 'saveStarted', values: submitted });
    try {
      const saved = await Promise.resolve(onUpdate(updatePayload));
      if (!mounted.current) return;
      const accepted = saved && typeof saved === 'object' && (saved as Partial<Syndic>).id === syndic.id
        ? { ...syndic, ...submitted, ...(saved as Partial<Syndic>) } : { ...syndic, ...submitted };
      dispatch({ type: 'saved', values: settingsValues(accepted) });
      setMessage({ type: 'success', text: t('settings.success') });
      showToast(t('settings.success'), 'success');
    } catch (err: unknown) {
      if (!mounted.current) return;
      dispatch({ type: 'saveFailed' });
      const errorText =
        err instanceof Error
          ? err.message
          : tr(
              "Échec de l'enregistrement des paramètres du cabinet.",
              'فشل حفظ إعدادات مكتب السنديك.'
            );
      setMessage({ type: 'error', text: errorText });
      showToast(errorText, 'error');
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{t('settings.title')}</h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          {tr(
            'Identité légale, coordonnées et références bancaires figurant sur vos documents officiels',
            'الهوية القانونية وبيانات الاتصال والحساب البنكي التي تظهر على وثائقكم الرسمية'
          )}
        </p>
      </div>

      <Card className="border border-slate-200">
        <h2 className="text-base font-bold text-slate-900 mb-4 border-b border-slate-200 pb-3">
          {t('settings.profile')}
        </h2>

        <Form onSubmit={handleSubmit} className="space-y-6">
          {dirty && <p className="text-sm text-amber-800">{tr('Modifications non enregistrées', 'تعديلات غير محفوظة')}</p>}
          {draft.conflicts.length > 0 && (
            <div role="status" aria-live="polite" className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-sm text-amber-950">
              <p>{tr('Des champs modifiés localement ont aussi changé à distance. Votre saisie est conservée. Enregistrer appliquera votre saisie.', 'تغيّرت بعض الحقول التي عدلتها أيضاً عن بُعد. تم الاحتفاظ بتعديلاتك. سيطبّق الحفظ تعديلاتك.')}</p>
              {draft.conflicts.map(field => <div key={field} className="flex flex-wrap items-center gap-2">
                <span className="break-all">{labels[field]} : {draft.remote[field] || tr('(vide)', '(فارغ)')}</span>
                <button type="button" className="underline font-semibold" onClick={() => dispatch({ type: 'useRemote', field })}
                  aria-label={`${tr('Utiliser la valeur distante', 'استخدام القيمة المحفوظة')} — ${labels[field]}`}>
                  {tr('Utiliser la valeur distante', 'استخدام القيمة المحفوظة')}
                </button>
                <button type="button" className="underline font-semibold" onClick={() => dispatch({ type: 'keepLocal', field })}
                  aria-label={`${tr('Conserver ma version', 'الاحتفاظ بتعديلي')} — ${labels[field]}`}>
                  {tr('Conserver ma version', 'الاحتفاظ بتعديلي')}
                </button>
              </div>)}
            </div>
          )}
          {message && (
            <div
              className={`p-3.5 rounded-lg text-xs font-semibold border ${
                message.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
            >
              {message.text}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="companyName" className="block text-xs font-bold text-slate-700 mb-1">
                {t('settings.companyName')}
              </label>
              <input
                type="text"
                id="companyName"
                value={name}
                onChange={(e) => edit('name', e.target.value)}
                placeholder={t('settings.companyNamePlaceholder')}
                className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="logoUrl" className="block text-xs font-bold text-slate-700">
                  {t('settings.logoUrl')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={logoFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoFileSelect}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => logoFileRef.current?.click()}
                    className="text-xs font-bold text-teal-700 hover:text-teal-900 underline"
                  >
                    {tr('Téléverser une image', 'رفع صورة شعار')}
                  </button>
                  {logoUrl.trim() && (
                    <button
                      type="button"
                      onClick={() => edit('logoUrl', '')}
                      className="text-xs font-semibold text-rose-600 hover:text-rose-800"
                    >
                      {tr('Retirer', 'إزالة')}
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                id="logoUrl"
                value={logoUrl.startsWith('data:image/') && logoUrl.includes(';base64,') ? '' : logoUrl}
                onChange={(e) => edit('logoUrl', e.target.value)}
                placeholder={
                  logoUrl.startsWith('data:image/') && logoUrl.includes(';base64,')
                    ? tr('Image téléversée prête à enregistrer', 'تم رفع صورة الشعار وجاهزة للحفظ')
                    : t('settings.logoUrlPlaceholder')
                }
                className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              {logoUrl.trim() && logoErrorUrl !== logoUrl.trim() && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-xs text-slate-500">{tr('Aperçu :', 'معاينة :')}</span>
                  <img
                    key={logoUrl.trim()}
                    src={logoUrl.trim()}
                    alt="Logo Preview"
                    className="h-10 object-contain border border-slate-200 rounded p-1 bg-white"
                    onError={() => setLogoErrorUrl(logoUrl.trim())}
                  />
                </div>
              )}
              {logoUrl.trim() && logoErrorUrl === logoUrl.trim() && (
                <p className="mt-1 text-xs text-amber-700">
                  {tr("Impossible de charger l'aperçu du logo.", 'تعذر تحميل معاينة الشعار.')}
                </p>
              )}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5">
            <h3 className="text-sm font-bold text-slate-900 mb-4">
              {tr('Coordonnées & Références Bancaires du Cabinet', 'بيانات الاتصال والحساب البنكي للمكتب')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label htmlFor="cab-phone" className="block text-xs font-bold text-slate-700 mb-1">
                  {labels.phone}
                </label>
                <input
                  type="tel"
                  id="cab-phone"
                  value={phone}
                  onChange={(e) => edit('phone', e.target.value)}
                  placeholder="Ex: 05 22 00 00 00 / 06 61 00 00 00"
                  className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label htmlFor="cab-email" className="block text-xs font-bold text-slate-700 mb-1">
                  {labels.email}
                </label>
                <input
                  type="email"
                  id="cab-email"
                  value={email}
                  onChange={(e) => edit('email', e.target.value)}
                  placeholder="contact@cabinet-syndic.ma"
                  className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label htmlFor="cab-address" className="block text-xs font-bold text-slate-700 mb-1">
                  {labels.address}
                </label>
                <input
                  type="text"
                  id="cab-address"
                  value={address}
                  onChange={(e) => edit('address', e.target.value)}
                  placeholder="Ex: Bd Zerktouni, N° 45"
                  className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label htmlFor="cab-city" className="block text-xs font-bold text-slate-700 mb-1">
                  {labels.city}
                </label>
                <input
                  type="text"
                  id="cab-city"
                  value={city}
                  onChange={(e) => edit('city', e.target.value)}
                  placeholder="Ex: Casablanca"
                  className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label htmlFor="cab-bank" className="block text-xs font-bold text-slate-700 mb-1">
                  {labels.bankName}
                </label>
                <input
                  type="text"
                  id="cab-bank"
                  value={bankName}
                  onChange={(e) => edit('bankName', e.target.value)}
                  placeholder="Ex: Attijariwafa Bank / CIH / BCP"
                  className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label htmlFor="cab-rib" className="block text-xs font-bold text-slate-700 mb-1">
                  {labels.rib}
                </label>
                <input
                  type="text"
                  id="cab-rib"
                  maxLength={30}
                  value={rib}
                  onChange={(e) => edit('rib', e.target.value)}
                  placeholder="24 chiffres"
                  className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5">
            <h3 className="text-sm font-bold text-slate-900 mb-4">{t('settings.legal')}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label htmlFor="ice" className="block text-xs font-bold text-slate-700 mb-1">
                  {t('settings.ice')}
                </label>
                <input
                  type="text"
                  id="ice"
                  maxLength={15}
                  value={ice}
                  onChange={(e) => edit('ice', e.target.value)}
                  placeholder="001234567000089 (15 chiffres)"
                  className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label htmlFor="rc" className="block text-xs font-bold text-slate-700 mb-1">
                  {t('settings.rc')}
                </label>
                <input
                  type="text"
                  id="rc"
                  value={rc}
                  onChange={(e) => edit('rc', e.target.value)}
                  placeholder="Ex: 145890 - Casablanca"
                  className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label htmlFor="taxId" className="block text-xs font-bold text-slate-700 mb-1">
                  {t('settings.taxId')}
                </label>
                <input
                  type="text"
                  id="taxId"
                  value={taxId}
                  onChange={(e) => edit('taxId', e.target.value)}
                  placeholder="Ex: 45891230"
                  className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label htmlFor="patente" className="block text-xs font-bold text-slate-700 mb-1">
                  {t('settings.patente')}
                </label>
                <input
                  type="text"
                  id="patente"
                  value={patente}
                  onChange={(e) => edit('patente', e.target.value)}
                  placeholder="Ex: 34291021"
                  className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={isLoading}>
              {isLoading ? tr('Enregistrement...', 'جاري الحفظ...') : t('settings.save')}
            </Button>
          </div>
        </Form>
      </Card>

      <Card className="border border-slate-200 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            {tr(
              "Gouvernance & Habilitations d'Accès (Cabinet & Conseil Syndical)",
              'الحكامة وصلاحيات الولوج (المكتب ومجلس الاتحاد)',
            )}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {tr(
              'Séparation des habilitations entre la gestion opérationnelle du cabinet et le contrôle consultatif des copropriétaires.',
              'فصل الصلاحيات بين التسيير اليومي للمكتب والرقابة الاستشارية للملاك المشتركين.',
            )}
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-teal-50/70 border border-teal-200 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-teal-950">
                {tr('Syndic / Gestionnaire', 'السنديك / المسير الرئيسي')}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-700 text-white">
                {tr('Actif', 'مفعل')}
              </span>
            </div>
            <p className="text-teal-800">
              {syndic.name} ·{' '}
              {tr('Écriture complète, AG, clôtures et quitus.', 'صلاحية كاملة للتسيير والجموع وإبراء الذمة.')}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">
                {tr('Comptabilité & Co-Gestion', 'المحاسبة والتسيير المشترك')}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
                {tr('Cabinet', 'المكتب')}
              </span>
            </div>
            <p className="text-slate-600">
              {tr(
                'Saisie des encaissements, rapprochement bancaire CSV et suivi des pièces comptables.',
                'تسجيل التحصيلات والتقارب البنكي وتتبع الوثائق المحاسبية.',
              )}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-200 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-indigo-950">
                {tr('Conseil Syndical (Lecture)', 'مجلس الاتحاد (قراءة فقط)')}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                {tr('Transparence', 'شفافية')}
              </span>
            </div>
            <p className="text-indigo-900/80">
              {tr(
                'Consultation en temps réel de la trésorerie collective, du fonds de réserve et des PV archivés sur le Portail Copropriétaire.',
                'اطلاع فوري على الرصيد الجماعي وصندوق الاحتياط والمحاضر المؤرشفة عبر بوابة الملاك.',
              )}
            </p>
          </div>
        </div>
      </Card>

      <Card className="border border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {tr('Confidentialité, Conformité & Compte', 'الخصوصية والامتثال وإدارة الحساب')}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {tr(
                'Consultez la politique de confidentialité, les CGU ou gérez la suppression de votre compte.',
                'اطلع على سياسة الخصوصية وشروط الاستخدام أو اطلب حذف حسابك.',
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
            <a href="/privacy" className="text-teal-700 hover:text-teal-900 underline">
              {tr('Confidentialité', 'سياسة الخصوصية')}
            </a>
            <a href="/terms" className="text-slate-600 hover:text-slate-900 underline">
              {tr('CGU', 'الشروط')}
            </a>
            <a href="/account-deletion" className="text-rose-700 hover:text-rose-900 underline">
              {tr('Supprimer mon compte', 'حذف حسابي')}
            </a>
          </div>
        </div>
      </Card>
    </div>
  );
};

const Settings: React.FC<SettingsProps> = props => <SettingsForm key={props.syndic.id} {...props} />;
export default Settings;
