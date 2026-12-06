import type { MaintenanceRequest } from '../../../types';

export const CATEGORY_META: Record<
  MaintenanceRequest['category'],
  { labelFr: string; labelAr: string; icon: string; badgeClass: string }
> = {
  elevator: {
    labelFr: 'Ascenseur & Monte-charge',
    labelAr: 'المصعد والآليات',
    icon: '🛗',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  plumbing: {
    labelFr: 'Plomberie & Canalisation',
    labelAr: 'السباكة وقنوات المياه',
    icon: '🚰',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  electrical: {
    labelFr: 'Électricité & Éclairage',
    labelAr: 'الكهرباء والإنارة',
    icon: '⚡',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  common_area: {
    labelFr: 'Parties Communes & Hall',
    labelAr: 'الأجزاء المشتركة والبهو',
    icon: '🏢',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  cleaning: {
    labelFr: 'Propreté & Hygiène',
    labelAr: 'النظافة والصحة',
    icon: '🧹',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  security: {
    labelFr: 'Sécurité, Portail & Accès',
    labelAr: 'الأمن، البوابة والولوج',
    icon: '🛡️',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  other: {
    labelFr: 'Autre Intervention',
    labelAr: 'تدخل آخر',
    icon: '🔧',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-200',
  },
};

export const currencyFormatter = new Intl.NumberFormat('fr-MA', {
  style: 'currency',
  currency: 'MAD',
  maximumFractionDigits: 0,
});

// Compress uploaded image files via HTML5 Canvas
export const compressPhotoFile = (file: File, maxWidth = 1100, maxHeight = 1100, quality = 0.8): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxWidth || height > maxHeight) {
          if (width / height > maxWidth / maxHeight) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(event.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

export const MAX_MAINTENANCE_PHOTOS = 5;
const ACCEPTED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Validates (max 5 JPG/PNG/WebP files, 5 MB each) and compresses picked maintenance photos. */
export const readMaintenancePhotos = async (
  files: FileList,
  tr: (fr: string, ar: string) => string,
): Promise<string[]> => {
  const validFiles = Array.from(files);
  if (
    validFiles.length > MAX_MAINTENANCE_PHOTOS ||
    validFiles.some((f) => !ACCEPTED_PHOTO_TYPES.includes(f.type) || f.size > 5 * 1024 * 1024 || !f.size)
  )
    throw new Error(
      tr(
        'Choisissez au maximum 5 photos JPG, PNG ou WebP de 5 Mo maximum chacune.',
        'اختر حتى 5 صور JPG أو PNG أو WebP بحجم أقصى 5 ميغابايت لكل صورة.',
      ),
    );
  return Promise.all(validFiles.map((f) => compressPhotoFile(f)));
};
