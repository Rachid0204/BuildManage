import React from 'react';
import type { Building, Syndic } from '../../../types';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import { useLegalFramework } from '../../../hooks/useLegalFramework';
import { getAssembleesGeneralesForBuilding, openAuthenticatedUpload } from '../../../firebase/services';
import { generatePvAgPDF } from '../../../services/pdfOnDemand';

interface ResidentDocumentPreviewModalProps {
  previewDocId: string;
  activeBuilding: Building;
  activeSyndic?: Syndic;
  onClose: () => void;
}

/** Official co-ownership document consultation and authenticated/PV download modal for residents. */
const ResidentDocumentPreviewModal: React.FC<ResidentDocumentPreviewModalProps> = ({
  previewDocId,
  activeBuilding,
  activeSyndic,
  onClose,
}) => {
  const { tr } = useI18n();
  const { legal } = useLegalFramework();
    const previewDoc = (activeBuilding?.documents || []).find((d) => d.id === previewDocId);
    if (!previewDoc) return null;
    const lowerName = (previewDoc.name || '').toLowerCase();
    const isImg =
      /\.(png|jpe?g|webp)$/i.test(lowerName) ||
      Boolean(previewDoc.mimeType?.startsWith('image/')) ||
      Boolean(previewDoc.url?.startsWith('data:image/'));
    const hasInlineUrl = Boolean(
      previewDoc.url && /^(\/api\/uploads\/|data:|blob:|https?:)/.test(previewDoc.url)
    );
    return (
      <Modal
        isOpen
        onClose={() => onClose()}
        maxWidthClass="max-w-3xl"
        title={`${tr('Consultation Document Officiel', 'معاينة وثيقة رسمية')} — ${previewDoc.name}`}
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {previewDoc.url && previewDoc.url !== '#' && (
              <button
                type="button"
                onClick={async () => {
                  if (previewDoc.url.startsWith('#pv-ag:') && activeBuilding) {
                    const targetAgId = previewDoc.url.slice('#pv-ag:'.length);
                    const ags = await getAssembleesGeneralesForBuilding(activeBuilding.id);
                    const found = ags.find((a) => a.id === targetAgId);
                    if (found) {
                      await generatePvAgPDF(found, activeBuilding, activeSyndic || undefined);
                      return;
                    }
                  }
                  if (previewDoc.url.startsWith('/api/uploads/')) {
                    await openAuthenticatedUpload(previewDoc.url, previewDoc.name);
                  } else {
                    const link = document.createElement('a');
                    link.href = previewDoc.url;
                    link.download = previewDoc.name;
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold transition-colors"
              >
                {tr('Ouvrir / Télécharger le document', 'فتح / تحميل الوثيقة')}
              </button>
            )}
            <Button variant="secondary" onClick={() => onClose()}>
              {tr('Fermer', 'إغلاق')}
            </Button>
          </div>
        }
      >
        <div className="p-5 bg-slate-50 rounded-xl border border-slate-200 space-y-3 text-xs text-slate-700">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <div className="font-bold text-slate-900 text-sm">{previewDoc.name}</div>
              <div className="text-[11px] text-slate-500">
                {activeBuilding?.name} ·{' '}
                {tr(
                  `Archive officielle certifiée par ${activeSyndic?.name}`,
                  `أرشيف رسمي معتمد من طرف ${activeSyndic?.name}`
                )}
              </div>
            </div>
            <span className="px-2.5 py-1 rounded bg-teal-100 text-teal-800 font-mono font-bold text-[11px]">
              {tr(legal.citations.statuteShortFr, legal.citations.statuteShortAr)}
            </span>
          </div>
          {hasInlineUrl && (
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              {isImg ? (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.name}
                  className="max-h-[420px] w-full object-contain bg-slate-100"
                />
              ) : (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.name}
                  className="w-full h-[420px] border-0"
                />
              )}
            </div>
          )}
          <p className="leading-relaxed">
            {tr(
              `Ce document fait partie intégrante du registre légal de la copropriété ${activeBuilding?.name} (${activeBuilding?.address}, ${activeBuilding?.city}). Il est mis à la disposition de l'ensemble des copropriétaires conformément aux dispositions de la ${legal.citations.statuteFullTitleFr}.`,
              `تعتبر هذه الوثيقة جزءاً لا يتجزأ من السجل القانوني للملكية المشتركة ${activeBuilding?.name} (${activeBuilding?.address}، ${activeBuilding?.city}). وهي موضوعة رهن إشارة جميع الملاك المشتركين طبقا لمقتضيات ${legal.citations.statuteFullTitleAr}.`
            )}
          </p>
          <div className="p-3 bg-white rounded-lg border border-slate-200 font-mono text-[11px] text-slate-600 space-y-1">
            <div>
              • {tr('Syndic Gestionnaire :', 'السنديك المسير :')} {activeSyndic?.name}
            </div>
            <div>• ICE : {activeSyndic?.ice || tr('Non renseigné', 'غير محدد')}</div>
            <div>
              •{' '}
              {tr(
                'Statut : Document vérifié et archivé numériquement',
                'الحالة : وثيقة محققة ومؤرشفة رقمياً'
              )}
            </div>
          </div>
        </div>
      </Modal>
    );
};

export default ResidentDocumentPreviewModal;
