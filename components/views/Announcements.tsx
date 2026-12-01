import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Announcement, Building } from '../../types';
import Card from '../common/Card';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { PlusIcon, PencilIcon, TrashIcon } from '../icons/IconComponents';
import {
  addAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
} from '../../firebase/services';
import { useI18n } from '../../hooks/useI18n';
import { useToast } from '../common/Toast';

interface AnnouncementsProps {
  building: Building;
  announcements?: Building['announcements'];
  onAddAnnouncement?: (data: { title: string; content: string }) => void;
}

const Announcements: React.FC<AnnouncementsProps> = ({ building }) => {
  const { t, tr, language } = useI18n();
  const { showToast, confirmAction } = useToast();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState<Announcement | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newPriority, setNewPriority] = useState<'normal' | 'urgent'>('normal');
  const [newCategory, setNewCategory] = useState<NonNullable<Announcement['category']>>('general');
  const [categoryFilter, setCategoryFilter] = useState<'all' | NonNullable<Announcement['category']>>('all');
  const [saveError, setSaveError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const categoryLabels: Record<NonNullable<Announcement['category']>, { fr: string; ar: string; cls: string }> = {
    general: { fr: 'Information générale', ar: 'إخبار عام', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
    travaux: { fr: 'Travaux & entretien', ar: 'أشغال وصيانة', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    coupure_eau_elec: { fr: 'Coupure eau / électricité', ar: 'انقطاع الماء / الكهرباء', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
    ag: { fr: 'Assemblée Générale', ar: 'الجمع العام', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
    securite: { fr: 'Sécurité & accès', ar: 'الأمن والولوج', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  };

  const resetModal = () => {
    setEditingAnnouncement(null);
    setNewTitle('');
    setNewContent('');
    setNewPriority('normal');
    setNewCategory('general');
    setSaveError(null);
    setIsModalOpen(false);
  };

  const openCreateModal = () => {
    setEditingAnnouncement(null);
    setNewTitle('');
    setNewContent('');
    setNewPriority('normal');
    setNewCategory('general');
    setSaveError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (ann: Announcement) => {
    setEditingAnnouncement(ann);
    setNewTitle(ann.title);
    setNewContent(ann.content);
    setNewPriority(ann.priority === 'urgent' ? 'urgent' : 'normal');
    setNewCategory(ann.category || 'general');
    setSaveError(null);
    setIsModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: (data: {
      title: string;
      content: string;
      priority: 'normal' | 'urgent';
      category: NonNullable<Announcement['category']>;
    }) =>
      editingAnnouncement
        ? updateAnnouncement(building.id, editingAnnouncement.id, data)
        : addAnnouncement(building.id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['syndics'] });
      showToast(
        editingAnnouncement
          ? tr('Annonce mise à jour.', 'تم تحديث الإعلان.')
          : tr('Annonce publiée aux résidents.', 'تم نشر الإعلان للسكان.'),
        'success'
      );
      resetModal();
    },
    onError: (err: any) => {
      setSaveError(
        err?.message ||
          tr(
            "Échec de l'enregistrement de l'annonce. Vos modifications ont été conservées.",
            'فشل حفظ الإعلان. تم الاحتفاظ بمسودتك.'
          )
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (announcementId: string) => deleteAnnouncement(building.id, announcementId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['syndics'] });
      showToast(tr('Annonce supprimée.', 'تم حذف الإعلان.'), 'info');
    },
  });

  const handleSaveAnnouncement = async () => {
    if (!newTitle.trim() || !newContent.trim()) {
      throw new Error(tr('Le titre et le contenu sont obligatoires.', 'العنوان والمحتوى مطلوبان.'));
    }
    setSaveError(null);
    return saveMutation.mutateAsync({
      title: newTitle.trim(),
      content: newContent.trim(),
      priority: newPriority,
      category: newCategory,
    });
  };

  const handleDeleteAnnouncement = async (ann: Announcement) => {
    const ok = await confirmAction({
      title: tr("Supprimer l'annonce", 'حذف الإعلان'),
      message: tr(
        `Supprimer définitivement l'annonce « ${ann.title} » ?`,
        `هل تريد حذف الإعلان « ${ann.title} » نهائياً؟`
      ),
      confirmLabel: tr('Supprimer', 'حذف'),
      cancelLabel: tr('Annuler', 'إلغاء'),
      variant: 'danger',
    });
    if (ok) deleteMutation.mutate(ann.id);
  };

  const allAnnouncements = building.announcements || [];
  const filteredAnnouncements =
    categoryFilter === 'all'
      ? allAnnouncements
      : allAnnouncements.filter((a) => (a.category || 'general') === categoryFilter);
  const dateLocale = language === 'ar' ? 'ar-MA' : 'fr-FR';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">
            {t('announcements.title', { buildingName: building.name })}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {tr(
              'Avis officiels diffusés aux résidents avec notification immédiate.',
              'البلاغات والإعلانات الرسمية الموجهة للسكان مع إشعار فوري.'
            )}
          </p>
        </div>
        <Button onClick={openCreateModal} icon={<PlusIcon />}>
          {t('announcements.add')}
        </Button>
      </div>

      {allAnnouncements.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
              categoryFilter === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {tr('Toutes', 'الكل')} ({allAnnouncements.length})
          </button>
          {(Object.keys(categoryLabels) as Array<NonNullable<Announcement['category']>>).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                categoryFilter === cat
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tr(categoryLabels[cat].fr, categoryLabels[cat].ar)}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-4">
        {filteredAnnouncements.length > 0 ? (
          filteredAnnouncements.map((ann) => {
            const catMeta = categoryLabels[ann.category || 'general'] || categoryLabels.general;
            return (
              <Card
                key={ann.id}
                className={`p-6 ${ann.priority === 'urgent' ? 'border-s-4 border-s-rose-500' : ''}`}
              >
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900">{ann.title}</h3>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${catMeta.cls}`}
                      >
                        {tr(catMeta.fr, catMeta.ar)}
                      </span>
                      {ann.priority === 'urgent' && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                          {tr('Urgent', 'عاجل')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400">
                      {new Date(ann.date).toLocaleDateString(dateLocale, {
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                      })}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(ann)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                      title={tr('Modifier', 'تعديل')}
                    >
                      <PencilIcon />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteAnnouncement(ann)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                      title={tr('Supprimer', 'حذف')}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-slate-600 whitespace-pre-wrap">{ann.content}</p>
              </Card>
            );
          })
        ) : (
          <Card className="p-8 text-center text-slate-500 text-sm">
            {tr(
              'Aucune annonce publiée pour cette résidence.',
              'لا توجد أي إعلانات منشورة لهذه الإقامة.'
            )}
          </Card>
        )}
      </div>

      <Modal
        isOpen={isModalOpen}
        onSubmit={handleSaveAnnouncement}
        busy={saveMutation.isPending}
        onClose={resetModal}
        title={
          editingAnnouncement
            ? tr("Modifier l'annonce", 'تعديل الإعلان')
            : t('announcements.modal.title')
        }
        footer={
          <>
            <Button variant="secondary" onClick={resetModal}>
              {t('announcements.modal.cancel')}
            </Button>
            <Button type="submit" disabled={saveMutation.isPending} className="ms-2">
              {saveMutation.isPending
                ? tr('Enregistrement...', 'جاري الحفظ...')
                : editingAnnouncement
                  ? tr('Enregistrer', 'حفظ التعديلات')
                  : t('announcements.modal.post')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {saveError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {saveError}
            </div>
          )}

          <div>
            <label htmlFor="title" className="block text-sm font-medium text-slate-700">
              {t('announcements.modal.announcementTitle')}
            </label>
            <input
              type="text"
              id="title"
              required
              maxLength={200}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="mt-1 block w-full px-3 py-2 bg-white border border-slate-300 rounded-md shadow-xs focus:outline-hidden focus:ring-primary focus:border-primary sm:text-sm"
              placeholder={t('announcements.modal.titlePlaceholder')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="ann-category" className="block text-sm font-medium text-slate-700">
                {tr('Catégorie', 'الفئة')}
              </label>
              <select
                id="ann-category"
                value={newCategory}
                onChange={(e) =>
                  setNewCategory(e.target.value as NonNullable<Announcement['category']>)
                }
                className="mt-1 block w-full px-3 py-2 bg-white border border-slate-300 rounded-md shadow-xs focus:outline-hidden focus:ring-primary focus:border-primary sm:text-sm"
              >
                {(Object.keys(categoryLabels) as Array<NonNullable<Announcement['category']>>).map(
                  (cat) => (
                    <option key={cat} value={cat}>
                      {tr(categoryLabels[cat].fr, categoryLabels[cat].ar)}
                    </option>
                  )
                )}
              </select>
            </div>

            <div>
              <label htmlFor="priority" className="block text-sm font-medium text-slate-700">
                {tr('Priorité', 'الأولوية')}
              </label>
              <select
                id="priority"
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as 'normal' | 'urgent')}
                className="mt-1 block w-full px-3 py-2 bg-white border border-slate-300 rounded-md shadow-xs focus:outline-hidden focus:ring-primary focus:border-primary sm:text-sm"
              >
                <option value="normal">{tr('Normale', 'عادية')}</option>
                <option value="urgent">{tr('Urgente (alerte résidents)', 'عاجلة (تنبيه للسكان)')}</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="content" className="block text-sm font-medium text-slate-700">
              {t('announcements.modal.content')}
            </label>
            <textarea
              id="content"
              required
              maxLength={10000}
              rows={8}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              className="mt-1 block w-full px-3 py-2 bg-white border border-slate-300 rounded-md shadow-xs focus:outline-hidden focus:ring-primary focus:border-primary sm:text-sm"
              placeholder={tr('Rédigez le message destiné aux résidents...', 'اكتب الرسالة الموجهة للسكان...')}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default Announcements;
