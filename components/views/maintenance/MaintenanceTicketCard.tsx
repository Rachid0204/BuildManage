import React from 'react';
import type { Building, MaintenanceRequest, Prestataire } from '../../../types';
import Card from '../../common/Card';
import { PencilIcon, WhatsAppIcon, FinancialsIcon } from '../../icons/IconComponents';
import { useI18n } from '../../../hooks/useI18n';
import {
  buildMaintenanceOrderWhatsApp,
  normalizeMoroccanWhatsAppNumber,
  openWhatsAppChat,
} from '../../../utils/whatsapp';
import { CATEGORY_META, currencyFormatter } from './maintenanceMeta';
import MaintenanceProgressStepper from './MaintenanceProgressStepper';

interface MaintenanceTicketCardProps {
  req: MaintenanceRequest;
  building: Building;
  isResidentPortal: boolean;
  prestataires: Prestataire[];
  displayResident: string;
  displayLot: string;
  isExpanded: boolean;
  providerName: (id?: string) => string;
  formatUpdatedBy: (rawUpdatedBy: string | undefined, displayResident: string, displayLot: string) => string;
  onToggleExpand: () => void;
  onOpenUpdate: (req: MaintenanceRequest) => void;
  onRecordExpense: (req: MaintenanceRequest) => void;
  onOpenPhoto: (photo: string) => void;
}

/** One maintenance ticket: badges, actions, description, provider/cost box, photos, stepper and audit journal. */
const MaintenanceTicketCard: React.FC<MaintenanceTicketCardProps> = ({
  req,
  building,
  isResidentPortal,
  prestataires,
  displayResident,
  displayLot,
  isExpanded,
  providerName,
  formatUpdatedBy,
  onToggleExpand,
  onOpenUpdate,
  onRecordExpense,
  onOpenPhoto,
}) => {
  const { tr, isAr } = useI18n();
  const catMeta = CATEGORY_META[req.category] || CATEGORY_META.other;
  const catLabel = isAr ? catMeta.labelAr : catMeta.labelFr;
  const allPhotos = req.photos && req.photos.length > 0 ? req.photos : req.photoUrl ? [req.photoUrl] : [];
  const updatesList = req.updates || [];

  return (
    <Card
      className="p-5 border border-slate-200 hover:border-slate-300 transition-all bg-white space-y-4"
    >
      {/* Top Row: Badges, Title, Actions */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-[11px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded">
              #{req.id.toUpperCase()}
            </span>
            <span
              className={`text-xs font-bold px-2.5 py-0.5 rounded-full border flex items-center gap-1 ${catMeta.badgeClass}`}
            >
              <span>{catMeta.icon}</span>
              <span>{catLabel}</span>
            </span>
            <span
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full uppercase ${
                req.priority === 'emergency'
                  ? 'bg-rose-600 text-white border border-rose-700'
                  : req.priority === 'high'
                  ? 'bg-rose-100 text-rose-800 border border-rose-200'
                  : req.priority === 'medium'
                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                  : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              }`}
            >
              {req.priority === 'emergency'
                ? tr('🚨 Urgence Critique', '🚨 طوارئ قصوى')
                : req.priority === 'high'
                ? tr('🔴 Urgente', '🔴 مستعجل')
                : req.priority === 'medium'
                ? tr('🟠 Moyenne', '🟠 متوسط')
                : tr('🟢 Normale', '🟢 عادي')}
            </span>
            <span
              className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                req.status === 'completed'
                  ? 'bg-emerald-600 text-white'
                  : req.completionPending
                  ? 'bg-indigo-600 text-white'
                  : req.status === 'in_progress'
                  ? 'bg-blue-600 text-white'
                  : 'bg-amber-500 text-white'
              }`}
            >
              {req.status === 'completed'
                ? tr('✓ Résolu & Vérifié', '✓ تم الحل والتحقق')
                : req.completionPending
                ? tr('🔔 À valider (intervention terminée)', '🔔 في انتظار التأكيد')
                : req.status === 'in_progress'
                ? tr("🔧 En cours d'intervention", '🔧 قيد التدخل')
                : tr('⏳ Reçu / En attente', '⏳ قيد الانتظار')}
            </span>
          </div>

          <h3 className="text-base font-bold text-slate-900">
            {req.title || req.description}
          </h3>

          <div className="flex items-center gap-3 flex-wrap text-xs text-slate-500">
            <span>
              📍 <strong>{tr('Localisation :', 'الموقع:')}</strong> {req.location || tr('Parties communes', 'الأجزاء المشتركة')}
            </span>
            <span>·</span>
            <span>
              👤 <strong>{tr('Signalé par :', 'مُبلّغ من طرف:')}</strong> {displayResident} ({displayLot})
            </span>
            <span>·</span>
            <span className="font-mono">
              📅 {new Date(req.createdAt).toLocaleDateString(isAr ? 'ar-MA' : 'fr-MA')}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isResidentPortal &&
            (() => {
              const assignedProv = prestataires.find(
                (p) => p.id === req.prestataireId || p.id === req.assignedTo || p.name === req.assignedTo,
              );
              const provPhone = assignedProv?.whatsapp || assignedProv?.phone;
              if (!assignedProv || !normalizeMoroccanWhatsAppNumber(provPhone)) return null;
              return (
                <button
                  type="button"
                  onClick={() => {
                    const msg = buildMaintenanceOrderWhatsApp({
                      providerName: assignedProv.contactPerson || assignedProv.name,
                      buildingName: building.name,
                      buildingAddress: `${building.address || ''}${building.city ? `, ${building.city}` : ''}`,
                      ticketTitle: req.title || catLabel,
                      locationLabel: req.location || tr('Parties communes', 'الأجزاء المشتركة'),
                      priorityLabel:
                        req.priority === 'emergency'
                          ? 'URGENCE CRITIQUE'
                          : req.priority === 'high'
                          ? 'Urgente'
                          : 'Normale',
                      description: req.description,
                      isAr,
                    });
                    openWhatsAppChat(provPhone, msg);
                  }}
                  className="px-2.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs transition-colors"
                  title={tr("Envoyer l'ordre de mission sur WhatsApp (+212)", 'إرسال أمر التدخل عبر واتساب (+212)')}
                >
                  <WhatsAppIcon />
                  <span>{tr('Ordre WhatsApp', 'أمر واتساب')}</span>
                </button>
              );
            })()}

          {!isResidentPortal &&
            (req.expenseTransactionId ? (
              <span className="px-2.5 py-2 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-xs flex items-center gap-1">
                ✓ {tr('Comptabilisé', 'مسجل محاسبياً')}
              </span>
            ) : (req.cost ?? req.providerProposedCost ?? 0) > 0 || req.status === 'completed' ? (
              <button
                type="button"
                onClick={() => onRecordExpense(req)}
                className="px-2.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs flex items-center gap-1.5 transition-colors"
              >
                <FinancialsIcon />
                <span>{tr('Comptabiliser en dépense', 'تسجيل كمصروف')}</span>
              </button>
            ) : null)}

          <button
            type="button"
            onClick={() => onOpenUpdate(req)}
            className="px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs transition-colors"
          >
            <PencilIcon />
            <span>
              {isResidentPortal
                ? tr('Ajouter note / photo', 'إضافة ملاحظة / صورة')
                : tr('Mettre à jour statut & suivi', 'تحديث الحالة والتتبع')}
            </span>
          </button>
        </div>
      </div>

      {/* Description & Syndic Transparency Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-2">
          <div className="text-[11px] font-bold uppercase text-slate-400">
            {tr("Description de l'incident", 'وصف العطب أو الأشغال')}
          </div>
          <p className="text-xs text-slate-700 leading-relaxed">{req.description}</p>

          {req.syndicNotes && (
            <div className="mt-2 pt-2 border-t border-slate-200">
              <div className="text-[11px] font-bold text-teal-800 flex items-center gap-1">
                <span>🏢</span>
                <span>{tr('Dernière note officielle du Syndic :', 'آخر ملاحظة رسمية من السنديك:')}</span>
              </div>
              <p className="text-xs text-slate-800 mt-0.5 italic">« {req.syndicNotes} »</p>
            </div>
          )}
        </div>

        {/* Provider & Cost Transparency Box */}
        <div className="lg:col-span-5 bg-teal-50/50 p-3.5 rounded-xl border border-teal-200/80 flex flex-col justify-between gap-2 text-xs">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">{tr('Prestataire mandaté :', 'المهني المكلف:')}</span>
              <span className="font-bold text-slate-900">
                {providerName(req.prestataireId || req.assignedTo) || tr('En attente de désignation', 'في انتظار التعيين')}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">{tr('Coût / Devis TTC :', 'التكلفة / عرض السعر:')}</span>
              <span className="font-mono font-bold text-teal-900">
                {req.cost
                  ? currencyFormatter.format(req.cost)
                  : req.providerProposedCost
                  ? `${currencyFormatter.format(req.providerProposedCost)} (${tr('devis artisan', 'عرض المهني')})`
                  : tr('Non chiffré', 'غير محدد')}
              </span>
            </div>
            {(req.invoiceRef || req.providerInvoiceRef) && (
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">{tr('Réf. Pièce / Facture :', 'مرجع الفاتورة:')}</span>
                <span className="font-mono text-[11px] bg-white px-2 py-0.5 rounded border border-teal-200 text-teal-900">
                  {req.invoiceRef || req.providerInvoiceRef}
                </span>
              </div>
            )}
          </div>

          {/* Attached Photos Strip */}
          {allPhotos.length > 0 && (
            <div className="pt-2 border-t border-teal-200/60">
              <div className="text-[10px] font-bold uppercase text-teal-900 mb-1.5">
                📷 {tr('Photos jointes au dossier', 'الصور المرفقة بالملف')} ({allPhotos.length}) :
              </div>
              <div className="flex items-center gap-2 overflow-x-auto">
                {allPhotos.map((photo, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onOpenPhoto(photo)}
                    className="relative w-14 h-14 rounded-lg overflow-hidden border border-teal-300 shrink-0 group hover:scale-95 transition-transform"
                    title={tr('Agrandir la photo', 'تكبير الصورة')}
                  >
                    <img
                      src={photo}
                      alt={`Preuve ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-bold">
                      🔍
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 4-Stage Visual Progress Stepper */}
      <MaintenanceProgressStepper request={req} providerLabel={providerName(req.prestataireId || req.assignedTo)} />

      {/* Collapsible Detailed Audit Timeline */}
      <div className="pt-1">
        <button
          type="button"
          onClick={onToggleExpand}
          className="text-xs font-bold text-teal-800 hover:text-teal-950 flex items-center gap-1.5"
        >
          <span>{isExpanded ? '▼' : '▶'}</span>
          <span>
            {tr(
              `Journal complet des interventions & preuves (${updatesList.length} étape${updatesList.length > 1 ? 's' : ''})`,
              `السجل الكامل للتدخلات والإثباتات (${updatesList.length} مراحل)`
            )}
          </span>
        </button>

        {isExpanded && (
          <div className="mt-3 ps-3 border-s-2 border-teal-500 space-y-3">
            {updatesList.map((upd, idx) => (
              <div
                key={upd.id || idx}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                        upd.updatedByRole === 'syndic'
                          ? 'bg-blue-900 text-amber-300'
                          : upd.updatedByRole === 'provider'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-teal-100 text-teal-900'
                      }`}
                    >
                      {upd.updatedByRole === 'syndic'
                        ? tr('🏢 Syndic', '🏢 السنديك')
                        : upd.updatedByRole === 'provider'
                        ? tr('🛠️ Prestataire', '🛠️ مقدم الخدمة')
                        : tr('👤 Copropriétaire', '👤 مالك مشترك')}
                    </span>
                    <span className="font-bold text-slate-900">{upd.title}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {new Date(upd.timestamp).toLocaleString(isAr ? 'ar-MA' : 'fr-MA', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                <p className="text-slate-700 leading-relaxed">{upd.note}</p>

                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                  <span>
                    {tr('Par :', 'بواسطة:')}{' '}
                    {formatUpdatedBy(upd.updatedBy, displayResident, displayLot)}
                  </span>
                  {upd.assignedTo && (
                    <span className="font-semibold text-teal-800">
                      {tr('Artisan :', 'المهني:')} {providerName(upd.assignedTo)}
                      {upd.cost ? ` · ${currencyFormatter.format(upd.cost)}` : ''}
                    </span>
                  )}
                </div>

                {upd.photos && upd.photos.length > 0 && (
                  <div className="flex items-center gap-2 pt-1.5">
                    {upd.photos.map((p, pIdx) => (
                      <button
                        key={pIdx}
                        type="button"
                        onClick={() => onOpenPhoto(p)}
                        className="w-16 h-16 rounded-lg overflow-hidden border border-slate-300 hover:opacity-90"
                      >
                        <img
                          src={p}
                          alt={tr("Photo d'étape", 'صورة المرحلة')}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
};

export default MaintenanceTicketCard;
