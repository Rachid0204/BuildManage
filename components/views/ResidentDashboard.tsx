import ResidentPaymentModal from './ResidentPaymentModal';
import React, { Suspense, useState, useMemo, useEffect } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Card from '../common/Card';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { useAuth, getHomeRouteForRole } from '../../contexts/AuthContext';
import { useI18n } from '../../hooks/useI18n';
import {
  getMaintenanceRequestsForResident,
  getChargesForResident,
  getQuittancesForResident,
  getPaymentProofsForResident,
  getAssembleesGeneralesForBuilding,
  getPrestatairesForBuilding,
  getSyndics,
} from '../../firebase/services';
import type {
  Quittance,
  Syndic,
  Building,
  Resident,
} from '../../types';
import Loading from '../common/Loading';
import QuittancePreviewModal from './finance/modals/QuittancePreviewModal';
import ResidentHeaderNav from './resident/ResidentHeaderNav';
import ResidentMobileNav from './resident/ResidentMobileNav';
import ResidentOverviewSummary from './resident/ResidentOverviewSummary';
import ResidentOverviewActivity from './resident/ResidentOverviewActivity';
import ResidentDocumentPreviewModal from './resident/ResidentDocumentPreviewModal';
import ResidentReportIncidentModal from './resident/ResidentReportIncidentModal';
import ResidentPasswordModal from './resident/ResidentPasswordModal';
import type { ResidentTab } from './resident/residentTypes';

const CommunityChat = React.lazy(() => import('./CommunityChat'));
const ServiceProvidersDirectory = React.lazy(() => import('./ServiceProvidersDirectory'));
const ResidentAGVoting = React.lazy(() => import('./ResidentAGVoting'));
const Maintenance = React.lazy(() => import('./Maintenance'));
const ResidentHelpDrawer = React.lazy(() => import('../help/HelpDrawer'));


const ResidentDashboard: React.FC = () => {
  const { userProfile, logout, changePassword } = useAuth();
  const { tr, language } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [isHelpOpen, setIsHelpOpen] = useState(false);

  const currencyFormatter = useMemo(
    () =>
      new Intl.NumberFormat(language === 'ar' ? 'ar-MA' : 'fr-MA', {
        style: 'currency',
        currency: 'MAD',
        minimumFractionDigits: 2,
      }),
    [language]
  );

  const [activeTab, setActiveTab] = useState<ResidentTab>('overview');
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isProofModalOpen, setIsProofModalOpen] = useState(false);
  const [selectedChargeId, setSelectedChargeId] = useState<string>('');
  const [selectedResidentQuittanceForPreview, setSelectedResidentQuittanceForPreview] =
    useState<Quittance | null>(null);
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [selectedResidentBuildingId, setSelectedResidentBuildingId] = useState<string | null>(null);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [residentLightboxPhoto, setResidentLightboxPhoto] = useState<string | null>(null);
  const [paymentNotice, setPaymentNotice] = useState('');

  useEffect(() => {
    const handleNav = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tab === 'maintenance') setActiveTab('maintenance');
      else if (tab === 'ag' || tab === 'voting') setActiveTab('voting');
      else if (tab === 'chat') setActiveTab('chat');
      else if (tab === 'providers') setActiveTab('providers');
      else setActiveTab('overview');
    };
    window.addEventListener('syndik-resident-navigate', handleNav);
    return () => window.removeEventListener('syndik-resident-navigate', handleNav);
  }, []);


  // Fetch Syndic and Building Data
  const { data: syndics = [], isLoading: loadingResidence } = useQuery({
    queryKey: ['syndics'],
    queryFn: getSyndics,
  });

  // Dynamically resolve all active resident memberships and prefer selected/profile non-archived building
  const {
    residentMemberships,
    activeSyndic,
    activeBuilding,
    currentResident,
    currentApartment,
    myApartments,
  } = useMemo(() => {
    const memberships: Array<{ syndic: Syndic; building: Building; resident: Resident }> = [];

    const targetUid = userProfile?.uid;
    const targetResidentId = userProfile?.residentId || targetUid?.replace(/^(user-res-|res-)/, '');
    const targetEmail = userProfile?.email?.trim().toLowerCase();
    const targetCin = userProfile?.cin?.trim().toLowerCase();

    // 1. Collect all active non-archived building memberships for the logged-in resident
    for (const s of syndics) {
      if (s.archivedAt) continue;
      for (const b of s.buildings || []) {
        if (b.archivedAt) continue;
        const match = (b.residents || []).find(
          (r) =>
            !r.archivedAt &&
            ((targetResidentId && r.id === targetResidentId) ||
              (targetUid && r.id === targetUid) ||
              (targetEmail && r.email?.trim().toLowerCase() === targetEmail) ||
              (targetCin && r.cin && r.cin.trim().toLowerCase() === targetCin))
        );
        if (match) {
          memberships.push({ syndic: s, building: b, resident: match });
        }
      }
    }

    const preferred =
      (selectedResidentBuildingId &&
        memberships.find((m) => m.building.id === selectedResidentBuildingId)) ||
      (userProfile?.buildingId &&
        memberships.find((m) => m.building.id === userProfile.buildingId)) ||
      memberships[0];

    let foundSyndic: Syndic | undefined = preferred?.syndic;
    let foundBuilding: Building | undefined = preferred?.building;
    const foundResident: Resident | undefined = preferred?.resident;

    // 2. Fallback strictly by userProfile.syndicId & active userProfile.buildingId (no cross-tenant fallback)
    if (!foundSyndic && userProfile?.syndicId) {
      foundSyndic = syndics.find((s) => !s.archivedAt && s.id === userProfile.syndicId);
    }
    if (!foundBuilding && foundSyndic && userProfile?.buildingId) {
      foundBuilding = foundSyndic.buildings.find(
        (b) => !b.archivedAt && b.id === userProfile.buildingId
      );
    }
    const foundApts = (foundBuilding?.apartments || []).filter((a) => {
      if (a.archivedAt) return false;
      if (foundResident) {
        if (a.ownerId === foundResident.id || a.tenantId === foundResident.id) return true;
        if (foundResident.apartmentId && a.id === foundResident.apartmentId) {
          return foundResident.isOwner ? !a.ownerId : !a.tenantId;
        }
        return false;
      }
      return Boolean(userProfile?.apartmentId && a.id === userProfile.apartmentId);
    });
    const foundApt = foundApts[0];

    return {
      residentMemberships: memberships,
      activeSyndic: foundSyndic,
      activeBuilding: foundBuilding,
      currentResident: foundResident,
      currentApartment: foundApt,
      myApartments: foundApts,
    };
  }, [syndics, userProfile, selectedResidentBuildingId]);

  const isOwnerResident = currentResident ? currentResident.isOwner : userProfile?.isOwner ?? false;

  // Fetch Charges for Resident
  const { data: myCharges = [], isLoading: loadingCharges } = useQuery({
    queryKey: ['charges', currentResident?.id],
    queryFn: () => (currentResident ? getChargesForResident(currentResident.id) : []),
    enabled: !!currentResident,
  });

  // Fetch Payment Proofs for Resident
  const { data: myProofs = [] } = useQuery({
    queryKey: ['proofs', currentResident?.id],
    queryFn: () => (currentResident ? getPaymentProofsForResident(currentResident.id) : []),
    enabled: !!currentResident,
  });

  // Fetch Quittances for Resident
  const { data: myQuittances = [] } = useQuery({
    queryKey: ['quittances', currentResident?.id],
    queryFn: () => (currentResident ? getQuittancesForResident(currentResident.id) : []),
    enabled: !!currentResident,
  });

  // Fetch Maintenance
  const { data: myRequests = [] } = useQuery({
    queryKey: ['maintenance', currentResident?.id],
    queryFn: () => (currentResident ? getMaintenanceRequestsForResident(currentResident.id) : []),
    enabled: !!currentResident,
  });

  // Fetch Building Prestataires to resolve human-readable provider names (never raw UUIDs)
  const { data: buildingPrestataires = [] } = useQuery({
    queryKey: ['prestataires', activeBuilding?.id],
    queryFn: () => (activeBuilding ? getPrestatairesForBuilding(activeBuilding.id) : []),
    enabled: !!activeBuilding,
  });

  const resolveProviderName = (assignedId?: string) => {
    if (!assignedId) return '';
    const match = buildingPrestataires.find((p) => p.id === assignedId);
    if (match) {
      return match.archivedAt || match.active === false
        ? `${match.name} (${tr('archivé', 'مؤرشف')})`
        : match.name;
    }
    if (/^prest-/i.test(assignedId)) {
      return tr('Prestataire assigné', 'مقدم خدمة معين');
    }
    return assignedId;
  };

  const ownedApartments = useMemo(
    () =>
      myApartments.filter(
        (a) =>
          !a.archivedAt &&
          isOwnerResident &&
          (!currentResident || a.ownerId === currentResident.id || a.id === currentResident.apartmentId)
      ),
    [myApartments, isOwnerResident, currentResident]
  );

  const totalOwnedTantiemes = useMemo(
    () => ownedApartments.reduce((sum, a) => sum + (a.tantiemes || 0), 0),
    [ownedApartments]
  );

  // Fetch Assemblées Générales & Digital Voting Sessions (owners only)
  const { data: agSessions = [] } = useQuery({
    queryKey: ['ag', activeBuilding?.id],
    queryFn: () => (activeBuilding ? getAssembleesGeneralesForBuilding(activeBuilding.id) : []),
    enabled: !!activeBuilding && isOwnerResident,
  });

  const activeAGSession =
    agSessions.find((ag) => ag.isVotingOpen === true && !['completed', 'closed'].includes(ag.status)) ||
    agSessions[0];
  const isActiveAGVotingOpen = Boolean(
    activeAGSession &&
      activeAGSession.isVotingOpen === true &&
      !['completed', 'closed'].includes(activeAGSession.status)
  );
  const unvotedResolutionsCount =
    isOwnerResident && isActiveAGVotingOpen && activeAGSession
      ? activeAGSession.resolutions.filter((r) => {
          const ballots = r.voterChoices ?? r.voters ?? [];
          if (!ownedApartments.length) {
            return !ballots.some((v) => v.residentId === currentResident?.id);
          }
          return ownedApartments.some(
            (apt) =>
              !ballots.some(
                (v) =>
                  v.residentId === currentResident?.id &&
                  (v.apartmentId ? v.apartmentId === apt.id : v.apartmentNumber === apt.number)
              )
          );
        }).length
      : 0;


  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };


  const getPendingProofCents = (chargeId: string) =>
    myProofs
      .filter((p) => p.chargeId === chargeId && p.status === 'pending')
      .reduce((sum, p) => sum + Math.max(0, Math.round((p.amount || 0) * 100)), 0);
  const getChargeRemainingCents = (charge: { amount: number; paidAmount?: number; status?: string }) =>
    charge.status === 'paid'
      ? 0
      : Math.max(0, Math.round((charge.amount || 0) * 100) - Math.round((charge.paidAmount || 0) * 100));
  const pendingCharges = myCharges.filter((c) => getChargeRemainingCents(c) > 0);
  const payableCharges = pendingCharges.filter(
    (c) => getChargeRemainingCents(c) - getPendingProofCents(c.id) > 0
  );
  const selectedPaymentCharge = myCharges.find(c => c.id === selectedChargeId);
  const selectedChargePendingAmount = selectedPaymentCharge
    ? getPendingProofCents(selectedPaymentCharge.id) / 100
    : 0;
  const totalPendingAmount =
    pendingCharges.reduce((sum, c) => sum + getChargeRemainingCents(c), 0) / 100;

  if (userProfile && userProfile.role !== 'resident') {
    return <Navigate to={getHomeRouteForRole(userProfile.role)} replace />;
  }

  if (loadingResidence || loadingCharges)
    return (
      <Loading
        message={tr('Chargement de votre espace résident...', 'جاري تحميل فضاء الساكن الخاص بكم...')}
      />
    );

  if (!activeBuilding || !currentResident) return (
    <div role="alert" className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
      <Card className="max-w-md space-y-4">
        <h1 className="text-lg font-bold">{tr('Logement indisponible', 'الشقة غير متاحة')}</h1>
        <p>{tr('Votre résidence est archivée ou votre logement ne peut pas être identifié. Contactez votre syndic pour rétablir votre accès.', 'تمت أرشفة الإقامة أو تعذر تحديد شقتك. تواصل مع السنديك لاستعادة الوصول.')}</p>
        <Button onClick={() => window.location.reload()}>{tr('Actualiser', 'تحديث')}</Button>
        <Button variant="secondary" onClick={logout}>{tr('Déconnexion', 'تسجيل الخروج')}</Button>
      </Card>
    </div>
  );

  const dateLocale = language === 'ar' ? 'ar-MA' : 'fr-MA';

  return (
    <div className="min-h-screen bg-slate-100" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <ResidentHeaderNav
        userProfile={userProfile}
        currentResident={currentResident}
        currentApartment={currentApartment}
        activeBuilding={activeBuilding}
        residentMemberships={residentMemberships}
        isOwnerResident={isOwnerResident}
        activeTab={activeTab}
        unvotedResolutionsCount={unvotedResolutionsCount}
        requestsCount={myRequests.length}
        onSelectBuilding={setSelectedResidentBuildingId}
        onSelectTab={setActiveTab}
        onOpenPasswordModal={() => setIsPasswordModalOpen(true)}
        onOpenHelp={() => setIsHelpOpen(true)}
        onLogout={handleLogout}
      />

      {/* Main Container */}
      <main className="max-w-7xl mx-auto py-4 sm:py-8 px-3 sm:px-6 lg:px-8 pb-24 md:pb-10 space-y-6">
        <Suspense fallback={<Loading />}>
          {activeTab === 'chat' && activeBuilding && (
            <CommunityChat
              building={activeBuilding}
              isResidentPortal={true}
              currentResidentId={currentResident?.id}
              currentResidentName={currentResident?.name}
              currentApartmentNumber={
                currentApartment?.number
                  ? `${tr('Lot', 'شقة')} ${currentApartment.number}`
                  : tr('Copropriétaire', 'مالك مشترك')
              }
            />
          )}

          {activeTab === 'providers' && activeBuilding && (
            <ServiceProvidersDirectory
              building={activeBuilding}
              residentId={currentResident?.id}
              residentName={currentResident?.name}
              apartmentNumber={
                currentApartment?.number
                  ? `${tr('Lot', 'شقة')} ${currentApartment.number}`
                  : tr('Copropriétaire', 'مالك مشترك')
              }
              isResidentPortal={true}
            />
          )}

          {activeTab === 'voting' && activeBuilding && isOwnerResident && (
            <ResidentAGVoting
              building={activeBuilding}
              currentResident={currentResident}
              currentApartment={ownedApartments[0] || currentApartment}
              myApartments={ownedApartments}
              syndic={activeSyndic}
            />
          )}

          {activeTab === 'maintenance' && activeBuilding && (
            <Maintenance
              building={activeBuilding}
              isResidentPortal={true}
              currentResidentId={currentResident?.id}
              currentResidentName={currentResident?.name}
              currentApartmentNumber={
                currentApartment?.number
                  ? `${tr('Lot', 'شقة')} ${currentApartment.number}`
                  : tr('Parties Communes', 'الأجزاء المشتركة')
              }
            />
          )}
        </Suspense>

        {activeTab === 'overview' && (
          <>
            <ResidentOverviewSummary
              activeBuilding={activeBuilding}
              activeSyndic={activeSyndic}
              currentResident={currentResident}
              currentApartment={currentApartment}
              myApartments={myApartments}
              myCharges={myCharges}
              pendingCharges={pendingCharges}
              payableCharges={payableCharges}
              myQuittances={myQuittances}
              totalPendingAmount={totalPendingAmount}
              isOwnerResident={isOwnerResident}
              isActiveAGVotingOpen={isActiveAGVotingOpen}
              activeAGSession={activeAGSession}
              totalOwnedTantiemes={totalOwnedTantiemes}
              unvotedResolutionsCount={unvotedResolutionsCount}
              currencyFormatter={currencyFormatter}
              onSelectTab={setActiveTab}
              onOpenPaymentProof={(chargeId) => {
                setPaymentNotice('');
                setSelectedChargeId(chargeId);
                setIsProofModalOpen(true);
              }}
            />

            <ResidentOverviewActivity
              activeBuilding={activeBuilding}
              activeSyndic={activeSyndic}
              currentResident={currentResident}
              currentApartment={currentApartment}
              myApartments={myApartments}
              myCharges={myCharges}
              myProofs={myProofs}
              myQuittances={myQuittances}
              myRequests={myRequests}
              paymentNotice={paymentNotice}
              currencyFormatter={currencyFormatter}
              dateLocale={dateLocale}
              getChargeRemainingCents={getChargeRemainingCents}
              resolveProviderName={resolveProviderName}
              onSelectTab={setActiveTab}
              onOpenPaymentProof={(chargeId) => {
                setPaymentNotice('');
                setSelectedChargeId(chargeId);
                setIsProofModalOpen(true);
              }}
              onOpenReportModal={() => setIsReportModalOpen(true)}
              onOpenLightboxPhoto={setResidentLightboxPhoto}
              onPreviewQuittance={setSelectedResidentQuittanceForPreview}
              onPreviewDocument={setPreviewDocId}
            />
          </>
        )}
        <footer className="mt-8 pt-4 pb-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-slate-500 border-t border-slate-200">
          <button
            type="button"
            onClick={() => navigate('/privacy')}
            className="hover:text-teal-700 underline"
          >
            {tr('Confidentialité', 'سياسة الخصوصية')}
          </button>
          <button
            type="button"
            onClick={() => navigate('/terms')}
            className="hover:text-teal-700 underline"
          >
            {tr('Conditions (CGU)', 'شروط الاستخدام')}
          </button>
          <button
            type="button"
            onClick={() => navigate('/account-deletion')}
            className="hover:text-rose-700 underline"
          >
            {tr('Supprimer mon compte', 'حذف حسابي')}
          </button>
        </footer>
      </main>


      {/* Modal: Official Document Preview for Resident */}
      {previewDocId && (
        <ResidentDocumentPreviewModal
          previewDocId={previewDocId}
          activeBuilding={activeBuilding}
          activeSyndic={activeSyndic}
          onClose={() => setPreviewDocId(null)}
        />
      )}

      <ResidentPaymentModal
        isOpen={isProofModalOpen}
        onClose={() => setIsProofModalOpen(false)}
        charge={selectedPaymentCharge}
        pendingProofAmount={selectedChargePendingAmount}
        availableCharges={myCharges}
        allProofs={myProofs}
        building={activeBuilding}
        resident={currentResident}
        apartment={activeBuilding?.apartments.find(a => a.id === selectedPaymentCharge?.apartmentId)}
        onSubmitted={() => {
          queryClient.invalidateQueries({ queryKey: ['proofs', currentResident?.id] });
          queryClient.invalidateQueries({ queryKey: ['charges', currentResident?.id] });
          setPaymentNotice(tr('Justificatif envoyé. Votre paiement est en attente de validation par le syndic.', 'تم إرسال الإثبات. أداؤك في انتظار مصادقة السنديك.'));
        }}
      />


      <ResidentReportIncidentModal
        isOpen={isReportModalOpen}
        activeBuilding={activeBuilding}
        currentResident={currentResident}
        currentApartment={currentApartment}
        myApartments={myApartments}
        userProfile={userProfile}
        onClose={() => setIsReportModalOpen(false)}
      />

      {/* Lightbox for Resident Overview Maintenance Photos */}
      {residentLightboxPhoto && (
        <Modal
          isOpen={!!residentLightboxPhoto}
          onClose={() => setResidentLightboxPhoto(null)}
          title={tr("Photo de l'incident", 'صورة العطب')}
          footer={
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => setResidentLightboxPhoto(null)}>
                {tr('Fermer', 'إغلاق')}
              </Button>
            </div>
          }
        >
          <div className="bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center max-h-[70vh]">
            <img
              src={residentLightboxPhoto}
              alt={tr("Photo de l'incident", 'صورة العطب')}
              className="max-w-full max-h-[65vh] object-contain"
            />
          </div>
        </Modal>
      )}

      {/* Official Certificate Preview Modal for Resident */}
      {selectedResidentQuittanceForPreview && activeBuilding && (
        <QuittancePreviewModal
          building={activeBuilding}
          syndic={activeSyndic}
          quittance={selectedResidentQuittanceForPreview}
          onClose={() => setSelectedResidentQuittanceForPreview(null)}
        />
      )}


      <ResidentPasswordModal
        isOpen={isPasswordModalOpen}
        currentResident={currentResident}
        userProfile={userProfile}
        isOwnerResident={isOwnerResident}
        changePassword={changePassword}
        onClose={() => setIsPasswordModalOpen(false)}
      />

      <ResidentMobileNav
        isOwnerResident={isOwnerResident}
        activeTab={activeTab}
        unvotedResolutionsCount={unvotedResolutionsCount}
        onSelectTab={setActiveTab}
      />
      {isHelpOpen && (
        <Suspense fallback={null}>
          <ResidentHelpDrawer
            isOpen={isHelpOpen}
            onClose={() => setIsHelpOpen(false)}
            role="resident"
            contextKey={activeTab}
            onOpenFullCenter={(articleId) =>
              navigate(
                articleId
                  ? `/guide?role=resident&article=${encodeURIComponent(articleId)}`
                  : '/guide?role=resident',
              )
            }
          />
        </Suspense>
      )}
    </div>
  );
};

export default ResidentDashboard;
