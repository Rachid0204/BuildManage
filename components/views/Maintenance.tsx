import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getMaintenanceRequestsForBuilding,
  getPrestatairesForBuilding,
} from '../../firebase/services';
import type { Building, MaintenanceRequest } from '../../types';
import Card from '../common/Card';
import Button from '../common/Button';
import Modal from '../common/Modal';
import Loading from '../common/Loading';
import { WrenchIcon, PlusIcon } from '../icons/IconComponents';
import { useI18n } from '../../hooks/useI18n';
import { currencyFormatter } from './maintenance/maintenanceMeta';
import MaintenanceTicketCard from './maintenance/MaintenanceTicketCard';
import MaintenanceUpdateModal from './maintenance/MaintenanceUpdateModal';
import MaintenanceCreateModal from './maintenance/MaintenanceCreateModal';
import MaintenanceExpenseModal from './maintenance/MaintenanceExpenseModal';

interface MaintenanceProps {
  building: Building;
  isResidentPortal?: boolean;
  currentResidentId?: string;
  currentResidentName?: string;
  currentApartmentNumber?: string;
}

const Maintenance: React.FC<MaintenanceProps> = ({
  building,
  isResidentPortal = false,
  currentResidentId = '',
  currentResidentName = '',
  currentApartmentNumber = '',
}) => {
  const { tr } = useI18n();

  // Filters
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'in_progress' | 'completed'>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'emergency' | 'high' | 'medium' | 'low'>('all');
  const [residentScope] = useState<'all_building' | 'mine'>('all_building');
  const [searchQuery, setSearchQuery] = useState('');

  // Expanded timeline view on cards
  const [expandedTicketIds, setExpandedTicketIds] = useState<Record<string, boolean>>({
    'maint-1': true,
  });

  // Lightbox photo preview
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);

  // Update / Transparency Note Modal (Syndic or Resident follow-up)
  const [selectedRequest, setSelectedRequest] = useState<MaintenanceRequest | null>(null);

  // Create New Maintenance Ticket Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // Banner Feedback
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  // 1-Click Maintenance -> Expense Accounting Modal
  const [expenseRequest, setExpenseRequest] = useState<MaintenanceRequest | null>(null);

  const showBanner = (message: string) => {
    setBannerMessage(message);
    setTimeout(() => setBannerMessage(null), 4000);
  };

  const myResidentApartments = useMemo(() => {
    if (!isResidentPortal || !currentResidentId) return [];
    return (building.apartments || []).filter(
      (a) =>
        !a.archivedAt &&
        (a.ownerId === currentResidentId || a.tenantId === currentResidentId)
    );
  }, [building.apartments, isResidentPortal, currentResidentId]);

  const { data: requests = [], isLoading } = useQuery({
    queryKey: ['maintenance', building.id],
    queryFn: () => getMaintenanceRequestsForBuilding(building.id),
    enabled: !!building.id,
  });

  const { data: prestataires = [] } = useQuery({
    queryKey: ['prestataires', building.id],
    queryFn: () => getPrestatairesForBuilding(building.id),
    enabled: !!building.id,
  });

  const providerName = (id?: string) => {
    if (!id) return '';
    const found = prestataires.find((p) => p.id === id);
    if (found) {
      return found.archivedAt || found.active === false
        ? `${found.name} (${tr('archivé', 'مؤرشف')})`
        : found.name;
    }
    if (/^prest-/i.test(id)) {
      return tr('Prestataire archivé', 'مقدم خدمة مؤرشف');
    }
    return id;
  };

  const residentMap = useMemo(
    () => new Map((building.residents || []).map((r) => [r.id, r])),
    [building.residents]
  );

  const apartmentMap = useMemo(
    () => new Map((building.apartments || []).map((a) => [a.id, a])),
    [building.apartments]
  );

  const findResidentForRequest = (req: MaintenanceRequest) => {
    if (!req) return undefined;
    const direct =
      residentMap.get(req.residentId) ||
      (req.residentId?.startsWith('res-res-')
        ? residentMap.get(req.residentId.replace(/^res-res-/, 'res-'))
        : undefined);
    if (direct) return direct;

    if (req.residentName) {
      const targetName = req.residentName.trim().toLowerCase();
      return (building.residents || []).find(
        (r) => r.name.trim().toLowerCase() === targetName
      );
    }
    return undefined;
  };

  const resolveApartmentNumberFromId = (rawAptId?: string): string | undefined => {
    if (!rawAptId) return undefined;
    const exactApt = apartmentMap.get(rawAptId);
    if (exactApt?.number && !exactApt.number.startsWith('apt-')) {
      return exactApt.number.replace(/^(Lot|شقة)\s+/i, '').trim();
    }
    const indexMatch = rawAptId.match(/apt-\d+-(\d+)/);
    if (indexMatch) {
      const idx = parseInt(indexMatch[1], 10);
      const indexedApt = (building.apartments || [])[idx];
      if (indexedApt?.number && !indexedApt.number.startsWith('apt-')) {
        return indexedApt.number.replace(/^(Lot|شقة)\s+/i, '').trim();
      }
      return String(idx + 1);
    }
    return undefined;
  };

  const resolveDisplayLot = (
    req: MaintenanceRequest,
    resObj?: (typeof building.residents)[number]
  ): string => {
    // 1. Check apartment linked to the resident in building.apartments
    const linkedApt =
      (resObj?.apartmentId && apartmentMap.get(resObj.apartmentId)) ||
      (building.apartments || []).find(
        (a) =>
          a.ownerId === req.residentId ||
          a.tenantId === req.residentId ||
          (resObj && (a.ownerId === resObj.id || a.tenantId === resObj.id))
      );

    if (linkedApt?.number && !linkedApt.number.startsWith('apt-')) {
      const cleanNum = linkedApt.number.replace(/^(Lot|شقة)\s+/i, '').trim();
      return `${tr('Lot', 'شقة')} ${cleanNum}`;
    }

    // 2. Check if req.apartmentNumber contains an internal 'apt-...' identifier
    if (req.apartmentNumber) {
      const idMatch = req.apartmentNumber.match(/apt-[\w-]+/);
      if (idMatch) {
        const resolvedNum =
          resolveApartmentNumberFromId(idMatch[0]) ||
          resolveApartmentNumberFromId(resObj?.apartmentId);
        if (resolvedNum) {
          return `${tr('Lot', 'شقة')} ${resolvedNum}`;
        }
      } else {
        return req.apartmentNumber;
      }
    }

    // 3. Fallback to resolving resObj.apartmentId (including index-based lookup in building.apartments)
    if (resObj?.apartmentId) {
      const resolvedNum = resolveApartmentNumberFromId(resObj.apartmentId);
      if (resolvedNum) {
        return `${tr('Lot', 'شقة')} ${resolvedNum}`;
      }
    }

    return tr('Parties Communes', 'الأجزاء المشتركة');
  };

  const formatUpdatedBy = (
    rawUpdatedBy: string | undefined,
    displayResident: string,
    displayLot: string
  ): string => {
    if (!rawUpdatedBy || rawUpdatedBy === 'Copropriétaire') {
      return `${displayResident} (${displayLot})`;
    }
    const idMatch = rawUpdatedBy.match(/apt-[\w-]+/);
    if (idMatch) {
      const resolvedNum = resolveApartmentNumberFromId(idMatch[0]);
      if (resolvedNum) {
        return rawUpdatedBy.replace(idMatch[0], resolvedNum);
      }
      return `${displayResident} (${displayLot})`;
    }
    return rawUpdatedBy;
  };

  const filteredRequests = useMemo(() => {
    return requests.filter((req) => {
      if (isResidentPortal && residentScope === 'mine' && req.residentId !== currentResidentId) {
        return false;
      }
      if (statusFilter !== 'all' && req.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && req.priority !== priorityFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchDesc = req.description.toLowerCase().includes(q);
        const matchTitle = (req.title || '').toLowerCase().includes(q);
        const matchLoc = (req.location || '').toLowerCase().includes(q);
        const matchProvider = providerName(req.prestataireId || req.assignedTo).toLowerCase().includes(q);
        if (!matchDesc && !matchTitle && !matchLoc && !matchProvider) return false;
      }
      return true;
    });
  }, [requests, isResidentPortal, residentScope, currentResidentId, statusFilter, priorityFilter, searchQuery]);

  // KPI Metrics
  const stats = useMemo(() => {
    const total = requests.length;
    const pending = requests.filter((r) => r.status === 'pending').length;
    const inProgress = requests.filter((r) => r.status === 'in_progress').length;
    const completed = requests.filter((r) => r.status === 'completed').length;
    const totalCost = requests.reduce((sum, r) => sum + (r.cost || 0), 0);
    return { total, pending, inProgress, completed, totalCost };
  }, [requests]);

  if (isLoading) return <Loading message={tr('Chargement du suivi des interventions...', 'جاري تحميل تتبع التدخلات والأشغال...')} />;

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <span className="p-1.5 bg-teal-100 text-teal-800 rounded-lg">
                <WrenchIcon />
              </span>
              <span>{tr('Suivi des Incidents & Travaux de Maintenance', 'تتبع الأعطاب وأشغال الصيانة')}</span>
            </h1>
            <span className="text-xs bg-teal-50 text-teal-800 border border-teal-200 font-semibold px-2.5 py-0.5 rounded-full">
              {tr('Transparence Syndic & Copropriétaires', 'شفافية بين السنديك والملاك المشتركين')}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {tr(
              `Suivez chaque réclamation étape par étape avec notes techniques du Syndic, prestataires mandatés et photos d'intervention (${building.name}).`,
              `تتبع كل شكاية خطوة بخطوة مع الملاحظات التقنية للسنديك، المهنيين المكلفين وصور التدخل (${building.name}).`
            )}
          </p>
        </div>

        <Button
          onClick={() => setIsCreateModalOpen(true)}
          className="text-xs sm:text-sm font-bold flex items-center gap-1.5 bg-teal-700 hover:bg-teal-800 text-white shrink-0 shadow-xs"
        >
          <PlusIcon />
          <span>{isResidentPortal ? tr('Signaler un incident', 'التبليغ عن عطب') : tr('Nouveau ticket travaux', 'طلب أشغال جديد')}</span>
        </Button>
      </div>

      {/* Confirmation Banner */}
      {bannerMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-semibold flex items-center justify-between">
          <span>✅ {bannerMessage}</span>
          <button onClick={() => setBannerMessage(null)} className="text-emerald-700 hover:text-emerald-950">
            ✕
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Card className="p-3.5 border border-slate-200 bg-white">
          <div className="text-[11px] font-semibold uppercase text-slate-500">{tr('Total Dossiers', 'مجموع الملفات')}</div>
          <div className="text-2xl font-bold font-mono text-slate-900 mt-1">{stats.total}</div>
          <div className="text-[10px] text-slate-400">{tr('Parties communes & lots', 'الأجزاء المشتركة والشقق')}</div>
        </Card>
        <Card className="p-3.5 border border-amber-200 bg-amber-50/40">
          <div className="text-[11px] font-semibold uppercase text-amber-800">{tr('En Attente', 'قيد الانتظار')}</div>
          <div className="text-2xl font-bold font-mono text-amber-900 mt-1">{stats.pending}</div>
          <div className="text-[10px] text-amber-700">{tr('À assigner au prestataire', 'في انتظار تعيين المهني')}</div>
        </Card>
        <Card className="p-3.5 border border-blue-200 bg-blue-50/40">
          <div className="text-[11px] font-semibold uppercase text-blue-800">{tr('En Cours', 'قيد الإنجاز')}</div>
          <div className="text-2xl font-bold font-mono text-blue-900 mt-1">{stats.inProgress}</div>
          <div className="text-[10px] text-blue-700">{tr('Artisan sur site', 'المهني في عين المكان')}</div>
        </Card>
        <Card className="p-3.5 border border-emerald-200 bg-emerald-50/40">
          <div className="text-[11px] font-semibold uppercase text-emerald-800">{tr('Résolus & Vérifiés', 'تم الحل والتحقق')}</div>
          <div className="text-2xl font-bold font-mono text-emerald-900 mt-1">{stats.completed}</div>
          <div className="text-[10px] text-emerald-700">{tr('Clôturés avec preuves', 'مغلقة مع الإثباتات')}</div>
        </Card>
        <Card className="p-3.5 border border-slate-200 bg-slate-900 text-white col-span-2 sm:col-span-1">
          <div className="text-[11px] font-semibold uppercase text-slate-300">{tr('Coût Engagé', 'التكلفة الملتزم بها')}</div>
          <div className="text-xl font-bold font-mono text-amber-400 mt-1">
            {currencyFormatter.format(stats.totalCost)}
          </div>
          <div className="text-[10px] text-slate-400">{tr('Factures & devis validés', 'الفواتير وعروض الأسعار المصادق عليها')}</div>
        </Card>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: 'all', label: tr('Tous les statuts', 'جميع الحالات') },
            { id: 'pending', label: tr('⏳ Reçus / En attente', '⏳ مستلمة / في الانتظار') },
            { id: 'in_progress', label: tr("🔧 En cours d'intervention", '🔧 قيد التدخل') },
            { id: 'completed', label: tr('✅ Résolus & Clôturés', '✅ تم الحل والإغلاق') },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                statusFilter === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as any)}
            className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium"
          >
            <option value="all">{tr('Toutes urgences', 'جميع الأولويات')}</option>
            <option value="emergency">{tr('🚨 Urgence Critique', '🚨 طوارئ قصوى')}</option>
            <option value="high">{tr('🔴 Urgence Haute', '🔴 مستعجل جداً')}</option>
            <option value="medium">{tr('🟠 Urgence Moyenne', '🟠 متوسط الأهمية')}</option>
            <option value="low">{tr('🟢 Normale', '🟢 عادي')}</option>
          </select>

          <div className="relative flex-1 sm:w-56">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tr('Rechercher ascenseur, fuite, artisan...', 'بحث: مصعد، تسرب، مهني...')}
              className="w-full text-xs ps-7 pe-3 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <span className="absolute start-2.5 top-2 text-slate-400 text-xs">🔍</span>
          </div>
        </div>
      </div>

      {/* Maintenance Tracker Cards List */}
      <div className="space-y-4">
        {filteredRequests.map((req) => {
          const resObj = findResidentForRequest(req);
          const displayResident = req.residentName || resObj?.name || tr('Copropriétaire', 'مالك مشترك');
          const displayLot = resolveDisplayLot(req, resObj);
          return (
            <MaintenanceTicketCard
              key={req.id}
              req={req}
              building={building}
              isResidentPortal={isResidentPortal}
              prestataires={prestataires}
              displayResident={displayResident}
              displayLot={displayLot}
              isExpanded={!!expandedTicketIds[req.id]}
              providerName={providerName}
              formatUpdatedBy={formatUpdatedBy}
              onToggleExpand={() => setExpandedTicketIds((prev) => ({ ...prev, [req.id]: !prev[req.id] }))}
              onOpenUpdate={setSelectedRequest}
              onRecordExpense={setExpenseRequest}
              onOpenPhoto={setLightboxPhoto}
            />
          );
        })}

        {filteredRequests.length === 0 && (
          <Card className="p-12 text-center border border-dashed border-slate-300">
            <span className="text-3xl block mb-2">🔧</span>
            <h3 className="font-bold text-slate-800 text-sm">
              {tr('Aucun ticket de maintenance ne correspond à ces critères', 'لا يوجد أي طلب صيانة يطابق هذه المعايير')}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              {tr('Signalez un nouvel incident ou modifiez les filtres ci-dessus.', 'قم بالتبليغ عن عطب جديد أو قم بتعديل الفلاتر أعلاه.')}
            </p>
          </Card>
        )}
      </div>

      {/* MODAL 1: UPDATE STATUS & ATTACH TRANSPARENCY NOTES / PHOTOS */}
      {selectedRequest && (
        <MaintenanceUpdateModal
          key={selectedRequest.id}
          request={selectedRequest}
          isResidentPortal={isResidentPortal}
          currentResidentName={currentResidentName}
          currentApartmentNumber={currentApartmentNumber}
          prestataires={prestataires}
          providerName={providerName}
          onClose={() => setSelectedRequest(null)}
          onSaved={(id) => {
            setSelectedRequest(null);
            setExpandedTicketIds((prev) => ({ ...prev, [id]: true }));
            showBanner(
              tr(
                'Le suivi du ticket de maintenance a été mis à jour avec succès.',
                'تم تحديث تتبع طلب الصيانة بنجاح.'
              )
            );
          }}
        />
      )}

      {/* MODAL 2: CREATE NEW MAINTENANCE REQUEST WITH PHOTOS */}
      {isCreateModalOpen && (
        <MaintenanceCreateModal
          building={building}
          isResidentPortal={isResidentPortal}
          currentResidentId={currentResidentId}
          currentResidentName={currentResidentName}
          currentApartmentNumber={currentApartmentNumber}
          myResidentApartments={myResidentApartments}
          onClose={() => setIsCreateModalOpen(false)}
          onCreated={(created) => {
            setIsCreateModalOpen(false);
            setExpandedTicketIds((prev) => ({ ...prev, [created.id]: true }));
            showBanner(
              tr(
                'Votre signalement a été enregistré et transmis au Syndic avec suivi en direct.',
                'تم تسجيل بلاغكم وإرساله إلى وكيل الاتحاد (السنديك) مع التتبع المباشر.'
              )
            );
          }}
        />
      )}

      {/* MODAL 3: PHOTO LIGHTBOX */}
      {lightboxPhoto && (
        <Modal
          isOpen={!!lightboxPhoto}
          onClose={() => setLightboxPhoto(null)}
          title={tr("Justificatif Photographique d'Intervention", 'الإثبات المصور للتدخل')}
          footer={
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => setLightboxPhoto(null)}>
                {tr('Fermer', 'إغلاق')}
              </Button>
            </div>
          }
        >
          <div className="bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center max-h-[70vh]">
            <img
              src={lightboxPhoto}
              alt={tr("Preuve d'intervention", 'صورة التدخل')}
              className="max-w-full max-h-[65vh] object-contain"
            />
          </div>
        </Modal>
      )}

      {/* MODAL 4: 1-CLICK RECORD MAINTENANCE EXPENSE */}
      {expenseRequest && !isResidentPortal && (
        <MaintenanceExpenseModal
          key={expenseRequest.id}
          building={building}
          request={expenseRequest}
          providerName={providerName}
          onClose={() => setExpenseRequest(null)}
        />
      )}
    </div>
  );
};

export default Maintenance;
