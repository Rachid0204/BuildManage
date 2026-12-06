import { useState } from 'react';
import type React from 'react';
import { notifyOperation } from '../../../utils/formFeedback';
import { useI18n } from '../../../hooks/useI18n';
import { MAX_MAINTENANCE_PHOTOS, readMaintenancePhotos } from './maintenanceMeta';

/** Shared photo-picker upload state for maintenance create/update modals. */
export const useMaintenancePhotoUpload = () => {
  const { tr } = useI18n();
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);

  const handleUploadFiles = async (
    files: FileList | null,
    targetSetter: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    if (!files || files.length === 0) return;
    setIsUploadingPhotos(true);
    try {
      const compressed = await readMaintenancePhotos(files, tr);
      targetSetter((prev) => [...prev, ...compressed].slice(0, MAX_MAINTENANCE_PHOTOS));
    } catch (error) {
      notifyOperation({
        operation: 'upload',
        error: error instanceof Error ? error.message : tr('Impossible de lire les photos.', 'تعذر قراءة الصور.'),
      });
    } finally {
      setIsUploadingPhotos(false);
    }
  };

  return { isUploadingPhotos, handleUploadFiles };
};
