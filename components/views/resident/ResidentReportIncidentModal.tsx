import React, { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, Image as ImageIcon } from 'lucide-react';
import type { Apartment, Building, MaintenanceRequest, Resident, UserProfile } from '../../../types';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import CameraCaptureModal, { compressImageFile } from '../../common/CameraCaptureModal';
import { notifyOperation } from '../../../utils/formFeedback';
import { useI18n } from '../../../hooks/useI18n';
import { addMaintenanceRequest } from '../../../firebase/services';

interface ResidentReportIncidentModalProps {
  isOpen: boolean;
  activeBuilding: Building;
  currentResident: Resident;
  currentApartment?: Apartment;
  myApartments: Apartment[];
  userProfile: UserProfile | null;
  onClose: () => void;
}

/** Resident quick incident/repair report modal with live camera capture and gallery upload. */
const ResidentReportIncidentModal: React.FC<ResidentReportIncidentModalProps> = ({
  isOpen,
  activeBuilding,
  currentResident,
  currentApartment,
  myApartments,
  userProfile,
  onClose,
}) => {
  const { tr } = useI18n();
  const queryClient = useQueryClient();
  const [maintTitle, setMaintTitle] = useState('');
  const [maintLocation, setMaintLocation] = useState('');
  const [maintApartmentId, setMaintApartmentId] = useState<string>('common');
  const [maintCategory, setMaintCategory] = useState<MaintenanceRequest['category']>('plumbing');
  const [maintDesc, setMaintDesc] = useState('');
  const [maintPriority, setMaintPriority] = useState<MaintenanceRequest['priority']>('medium');
  const [maintPhotos, setMaintPhotos] = useState<string[]>([]);
  const [isMaintCameraOpen, setIsMaintCameraOpen] = useState(false);
  const maintPhotoInputRef = useRef<HTMLInputElement | null>(null);

  const reportMutation = useMutation({
    mutationFn: (data: any) => {
      const selectedApt =
        data.apartmentId && data.apartmentId !== 'common'
          ? myApartments.find((a) => a.id === data.apartmentId)
          : undefined;
      const resolvedApartmentId =
        data.apartmentId === 'common'
          ? 'common'
          : selectedApt
          ? selectedApt.id
          : currentApartment?.id || 'common';
      const resolvedApartmentNumber =
        resolvedApartmentId === 'common'
          ? 'Parties Communes'
          : selectedApt
          ? `Lot ${selectedApt.number}`
          : currentApartment?.number
          ? `Lot ${currentApartment.number}`
          : undefined;
      return addMaintenanceRequest({
        ...data,
        buildingId: activeBuilding?.id || userProfile?.buildingId || '',
        residentId: currentResident?.id || userProfile?.uid || '',
        residentName:
          currentResident?.name ||
          userProfile?.displayName ||
          tr('Copropriétaire', 'مالك مشترك'),
        apartmentId: resolvedApartmentId,
        apartmentNumber: resolvedApartmentNumber,
        photos: data.photos && data.photos.length > 0 ? data.photos : undefined,
        photoUrl: data.photos && data.photos.length > 0 ? data.photos[0] : undefined,
        status: 'pending',
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance', currentResident?.id] });
      queryClient.invalidateQueries({ queryKey: ['maintenance', activeBuilding?.id] });
      onClose();
      setMaintTitle('');
      setMaintLocation('');
      setMaintApartmentId(myApartments.length === 1 ? myApartments[0].id : 'common');
      setMaintDesc('');
      setMaintPhotos([]);
    },
  });

  const handleMaintGallerySelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const validFiles = Array.from(files);
      if (validFiles.length + maintPhotos.length > 5 || validFiles.some(f => !['image/jpeg', 'image/png', 'image/webp'].includes(f.type) || f.size > 5 * 1024 * 1024 || !f.size))
        throw new Error(tr('Choisissez au maximum 5 photos JPG, PNG ou WebP de 5 Mo maximum chacune.', 'اختر حتى 5 صور JPG أو PNG أو WebP بحجم أقصى 5 ميغابايت لكل صورة.'));
      const compressed = await Promise.all(validFiles.map((f) => compressImageFile(f)));
      setMaintPhotos((prev) => [...prev, ...compressed]);
    } catch (error) { notifyOperation({ operation: 'upload', error: error instanceof Error ? error.message : tr('Impossible de lire la photo.', 'تعذر قراءة الصورة.') }); }
    finally { e.target.value = ''; }
  };

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={() => onClose()}
      busy={reportMutation.isPending}
      onSubmit={async () => {
        if (!maintTitle.trim() || !maintDesc.trim()) throw new Error(tr('Le titre et la description sont obligatoires.', 'العنوان والوصف مطلوبان.'));
        if (!activeBuilding || !currentResident) throw new Error(tr('Votre logement ne peut pas être identifié. Actualisez la page ou contactez votre syndic.', 'تعذر تحديد شقتك. حدّث الصفحة أو تواصل مع السنديك.'));
        const chosenApt =
          maintApartmentId !== 'common'
            ? myApartments.find((a) => a.id === maintApartmentId)
            : undefined;
        await reportMutation.mutateAsync({
          title: maintTitle.trim(),
          description: maintDesc.trim(),
          category: maintCategory,
          priority: maintPriority,
          apartmentId: maintApartmentId,
          location:
            maintLocation.trim() ||
            (chosenApt ? `Lot ${chosenApt.number}` : tr('Parties communes', 'الأجزاء المشتركة')),
          photos: maintPhotos,
        });
      }}
      title={tr('Signaler un incident ou une réparation', 'التبليغ عن عطب أو طلب إصلاح')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => onClose()}>
            {tr('Annuler', 'إلغاء')}
          </Button>
          <Button type="submit" disabled={reportMutation.isPending}>
            {reportMutation.isPending
              ? tr('Envoi en cours...', 'جاري الإرسال...')
              : tr('Envoyer au syndic', 'إرسال إلى السنديك')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr("Titre court de l'incident", 'عنوان مختصر للعطب')}
          </label>
          <input
            type="text"
            required
            aria-label={tr("Titre court de l’incident", "عنوان مختصر للعطب")}
            value={maintTitle}
            onChange={(e) => setMaintTitle(e.target.value)}
            placeholder={tr(
              "Ex: Fuite d'eau palier / Panne éclairage...",
              'مثال: تسرب مياه في البهو / عطب في الإنارة...'
            )}
            className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tr('Catégorie', 'التصنيف')}
            </label>
            <select
              value={maintCategory}
              onChange={(e) => setMaintCategory(e.target.value as any)}
              className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
            >
              <option value="plumbing">{tr('Plomberie', 'السباكة')}</option>
              <option value="electrical">{tr('Électricité', 'الكهرباء')}</option>
              <option value="elevator">{tr('Ascenseur', 'المصعد')}</option>
              <option value="common_area">{tr('Parties Communes', 'الأجزاء المشتركة')}</option>
              <option value="cleaning">{tr('Propreté / Hygiène', 'النظافة')}</option>
              <option value="security">{tr('Sécurité & Accès', 'الأمن والولوج')}</option>
              <option value="other">{tr('Autre', 'أخرى')}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tr('Urgence', 'درجة الاستعجال')}
            </label>
            <select
              value={maintPriority}
              onChange={(e) => setMaintPriority(e.target.value as any)}
              className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
            >
              <option value="low">{tr('Normale', 'عادية')}</option>
              <option value="medium">{tr('Moyenne', 'متوسطة')}</option>
              <option value="high">{tr('Urgente', 'مستعجلة')}</option>
              <option value="emergency">{tr('Urgence Critique', 'طوارئ قصوى')}</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr('Lot concerné / Parties communes', 'الشقة المعنية / الأجزاء المشتركة')}
          </label>
          <select
            value={maintApartmentId}
            onChange={(e) => setMaintApartmentId(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
          >
            <option value="common">
              {tr('Parties Communes (Hall, Escalier, Parking, Ascenseur...)', 'الأجزاء المشتركة (البهو، الدرج، المرآب، المصعد...)')}
            </option>
            {myApartments.map((apt) => (
              <option key={apt.id} value={apt.id}>
                {tr(`Lot ${apt.number}`, `شقة ${apt.number}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr('Emplacement précis', 'الموقع الدقيق')}
          </label>
          <input
            type="text"
            value={maintLocation}
            onChange={(e) => setMaintLocation(e.target.value)}
            placeholder={tr(
              'Ex: Couloir 2ème étage, Parking sous-sol...',
              'مثال: ممر الطابق الثاني، مرآب السيارات...'
            )}
            className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr('Description détaillée', 'وصف مفصل للعطب')}
          </label>
          <textarea
            rows={3}
            required
            maxLength={3000}
            aria-label={tr("Description détaillée", "وصف مفصل للعطب")}
            value={maintDesc}
            onChange={(e) => setMaintDesc(e.target.value)}
            placeholder={tr(
              "Décrivez l'emplacement précis et la nature de la panne...",
              'اذكروا المكان الدقيق وطبيعة العطب...'
            )}
            className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
          />
        </div>

        {/* Camera & Photo Attachment Section */}
        <div className="space-y-2.5 pt-2 border-t border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label className="block text-xs font-semibold text-slate-700">
              📷 {tr("Photo de l'incident (Caméra ou Galerie)", 'صورة العطب (الكاميرا أو المعرض)')}
            </label>
            <input
              ref={maintPhotoInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleMaintGallerySelect}
            />
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setIsMaintCameraOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{tr('Prendre une photo', 'التقاط صورة بالكاميرا')}</span>
              </button>
              <button
                type="button"
                onClick={() => maintPhotoInputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{tr('Choisir une image', 'اختيار صورة')}</span>
              </button>
            </div>
          </div>

          {maintPhotos.length > 0 && (
            <div className="flex items-center gap-2 pt-1 flex-wrap">
              {maintPhotos.map((photo, idx) => (
                <div
                  key={idx}
                  className="relative w-16 h-16 rounded-lg overflow-hidden border border-teal-400"
                >
                  <img src={photo} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() =>
                      setMaintPhotos((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="absolute top-0.5 end-0.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>

    {/* Camera Live Capture Modal for Resident Overview Maintenance Report */}
    <CameraCaptureModal
      isOpen={isMaintCameraOpen}
      onClose={() => setIsMaintCameraOpen(false)}
      onCapture={(dataUrl) => {
        setMaintPhotos((prev) => [...prev, dataUrl].slice(0, 5));
      }}
    />
    </>
  );
};

export default ResidentReportIncidentModal;
