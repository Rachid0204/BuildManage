import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { Apartment, Building, CoproprieteImportRow } from '../../../types';
import Modal from '../../common/Modal';
import Button from '../../common/Button';
import { useI18n } from '../../../hooks/useI18n';
import { useToast } from '../../common/Toast';
import { importCoproprieteBatch } from '../../../firebase/services';
import { saveOrShareBlob } from '../../../utils/nativeBridge';
import { buildingNeedsOpeningBalances } from '../../../utils/portfolioOverview';

interface ImportCoproprieteModalProps {
  isOpen: boolean;
  onClose: () => void;
  building: Building;
  existingApartments: Apartment[];
}

interface ParsedPreviewRow extends CoproprieteImportRow {
  rowIndex: number;
  conflictReason?: string;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  if (tabCount >= semiCount && tabCount >= commaCount && tabCount > 0) return '\t';
  if (semiCount >= commaCount && semiCount > 0) return ';';
  return ',';
}

function normalizeHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseNumber(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const cleaned = raw.replace(/\s/g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const SAMPLE_ROWS_CSV = [
  'Lot;Etage;Surface;Tantiemes;Cotisation;Nom_Coproprietaire;Tel_Coproprietaire;Email_Coproprietaire;CIN;Arrieres_MAD;Periode_Arrieres',
  'A1;1;85;100;300;Karim Bennani;0661122334;karim.bennani@example.ma;BK123456;0;',
  'A2;1;95;110;330;Nadia El Fassi;0662987654;nadia.elfassi@example.ma;BE654321;660;Solde antérieur 2025',
  'B1;2;110;130;390;Youssef Tazi;0670445566;;BJ998877;0;',
].join('\n');

const ImportCoproprieteModal: React.FC<ImportCoproprieteModalProps> = ({
  isOpen,
  onClose,
  building,
  existingApartments,
}) => {
  const { tr } = useI18n();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [rawInput, setRawInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completedImport, setCompletedImport] = useState<{
    createdLotsCount: number;
    createdResidentsCount: number;
    createdArrearsCount: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setCompletedImport(null);
    }
  }, [isOpen, building.id]);

  const existingLotNumbers = useMemo(
    () =>
      new Set(
        existingApartments
          .filter((a) => !a.archivedAt)
          .map((a) => a.number.trim().toLowerCase()),
      ),
    [existingApartments],
  );

  const parsedRows = useMemo<ParsedPreviewRow[]>(() => {
    const trimmed = rawInput.trim();
    if (!trimmed) return [];
    const delimiter = detectDelimiter(trimmed);
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) return [];

    const firstCells = splitDelimitedLine(lines[0], delimiter);
    const normalizedFirst = firstCells.map(normalizeHeader);
    const looksLikeHeader = normalizedFirst.some((h) =>
      [
        'lot',
        'numero',
        'nlot',
        'appartement',
        'etage',
        'floor',
        'surface',
        'tantiemes',
        'proprietaire',
        'nomcoproprietaire',
      ].includes(h),
    );

    const colIndex = (candidates: string[], defaultIdx: number): number => {
      if (!looksLikeHeader) return defaultIdx;
      const found = normalizedFirst.findIndex((h) => candidates.some((c) => h.includes(c)));
      return found >= 0 ? found : -1;
    };

    const idxNumber = colIndex(['lot', 'numero', 'appartement', 'unit', 'apt'], 0);
    const idxFloor = colIndex(['etage', 'floor', 'niveau'], 1);
    const idxArea = colIndex(['surface', 'superficie', 'area', 'm2'], 2);
    const idxTantiemes = colIndex(['tantieme', 'quotepart', 'millieme'], 3);
    const idxFees = colIndex(['cotisation', 'frais', 'mensualite', 'fee'], 4);
    const idxOwnerName = colIndex(['coproprietaire', 'proprietaire', 'owner', 'nom'], 5);
    const idxOwnerPhone = colIndex(['tel', 'phone', 'gsm', 'mobile', 'whatsapp'], 6);
    const idxOwnerEmail = colIndex(['email', 'mail', 'courriel'], 7);
    const idxOwnerCin = colIndex(['cin', 'cnie', 'identite'], 8);
    const idxArrears = colIndex(['arriere', 'impaye', 'solde', 'arrears'], 9);
    const idxArrearsPeriod = colIndex(['periode', 'motif', 'period'], 10);
    const idxTenantName = colIndex(['locataire', 'tenant', 'occupant'], 11);
    const idxTenantPhone = colIndex(['tellocataire', 'tenantphone'], 12);

    const dataLines = looksLikeHeader ? lines.slice(1) : lines;
    const seenInBatch = new Set<string>();

    return dataLines.map((line, idx) => {
      const cells = splitDelimitedLine(line, delimiter);
      const get = (col: number) => (col >= 0 && col < cells.length ? cells[col].trim() : '');

      const number = get(idxNumber);
      const floor = Math.round(parseNumber(get(idxFloor), 0));
      const area = Math.max(1, parseNumber(get(idxArea), 80));
      const tantiemes = Math.max(0, Math.round(parseNumber(get(idxTantiemes), 100)));
      const monthlyFees = Math.max(
        0,
        parseNumber(get(idxFees), building.monthlySyndicFees || 250),
      );
      const ownerName = get(idxOwnerName) || undefined;
      const ownerPhone = get(idxOwnerPhone) || undefined;
      const ownerEmail = get(idxOwnerEmail) || undefined;
      const ownerCin = get(idxOwnerCin) || undefined;
      const openingArrearsAmount = Math.max(0, parseNumber(get(idxArrears), 0));
      const openingArrearsPeriod = get(idxArrearsPeriod) || undefined;
      const tenantName = get(idxTenantName) || undefined;
      const tenantPhone = get(idxTenantPhone) || undefined;

      let conflictReason: string | undefined;
      const normNum = number.toLowerCase();
      if (!number) {
        conflictReason = tr('N° de lot manquant', 'رقم الوحدة مفقود');
      } else if (existingLotNumbers.has(normNum)) {
        conflictReason = tr('Lot déjà existant', 'الوحدة موجودة مسبقاً');
      } else if (seenInBatch.has(normNum)) {
        conflictReason = tr('Doublon dans le fichier', 'مكرر في الملف');
      } else if (openingArrearsAmount > 0 && !ownerName) {
        conflictReason = tr('Propriétaire requis pour un arriéré', 'اسم المالك مطلوب للمتأخرات');
      }
      if (normNum) seenInBatch.add(normNum);

      return {
        rowIndex: idx + 1,
        number,
        floor,
        area,
        tantiemes,
        monthlyFees,
        coproType: 'apartment',
        ownerName,
        ownerPhone,
        ownerEmail,
        ownerCin,
        tenantName,
        tenantPhone,
        ...(openingArrearsAmount > 0 ? { openingArrearsAmount } : {}),
        ...(openingArrearsPeriod ? { openingArrearsPeriod } : {}),
        conflictReason,
      };
    });
  }, [rawInput, existingLotNumbers, building.monthlySyndicFees, tr]);

  const validRows = useMemo(
    () => parsedRows.filter((r) => !r.conflictReason),
    [parsedRows],
  );

  const summary = useMemo(() => {
    const tantiemesTotal = validRows.reduce((s, r) => s + (r.tantiemes || 0), 0);
    const arrearsTotal = validRows.reduce((s, r) => s + (r.openingArrearsAmount || 0), 0);
    const ownersSet = new Set(
      validRows
        .filter((r) => r.ownerName)
        .map((r) => (r.ownerEmail || r.ownerCin || r.ownerName || '').trim().toLowerCase()),
    );
    return {
      tantiemesTotal,
      arrearsTotal,
      uniqueOwners: ownersSet.size,
    };
  }, [validRows]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawInput(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([`\uFEFF${SAMPLE_ROWS_CSV}`], {
      type: 'text/csv;charset=utf-8;',
    });
    void saveOrShareBlob(blob, `Modele_Import_Copropriete_${building.name.replace(/\s+/g, '_')}.csv`);
  };

  const handleCloseModal = () => {
    setCompletedImport(null);
    onClose();
  };

  const handleGoToOpeningBalances = () => {
    setCompletedImport(null);
    onClose();
    navigate('/financials');
  };

  const handleConfirmImport = async () => {
    if (validRows.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const payloadRows: CoproprieteImportRow[] = validRows.map(
        ({ rowIndex: _idx, conflictReason: _err, ...clean }) => clean,
      );
      const res = await importCoproprieteBatch({
        buildingId: building.id,
        rows: payloadRows,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['syndics'] }),
        queryClient.invalidateQueries({ queryKey: ['charges', building.id] }),
        queryClient.invalidateQueries({ queryKey: ['financialReport', building.id] }),
      ]);
      showToast(
        tr(
          `Import réussi : ${res.createdLotsCount} lot(s), ${res.createdResidentsCount} résident(s) et ${res.createdArrearsCount} arriéré(s) créés.`,
          `تم الاستيراد بنجاح: ${res.createdLotsCount} شقق، ${res.createdResidentsCount} سكان و${res.createdArrearsCount} متأخرات.`,
        ),
        'success',
      );
      setRawInput('');
      if (buildingNeedsOpeningBalances(building)) {
        setCompletedImport({
          createdLotsCount: res.createdLotsCount,
          createdResidentsCount: res.createdResidentsCount,
          createdArrearsCount: res.createdArrearsCount,
        });
      } else {
        handleCloseModal();
      }
    } catch (err: any) {
      showToast(
        err?.message || tr("Échec de l'importation.", 'فشل الاستيراد.'),
        'error',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isSubmitting) handleCloseModal();
      }}
      title={tr(
        'Assistant Import Excel / CSV (Lots + Copropriétaires + Arriérés)',
        'معالج استيراد Excel / CSV (الشقق + الملاك + المتأخرات)',
      )}
      maxWidthClass="max-w-4xl"
      footer={
        completedImport ? (
          <div className="flex flex-wrap items-center justify-end w-full gap-2">
            <Button variant="secondary" onClick={handleCloseModal}>
              {tr('Terminer ici', 'إنهاء هنا')}
            </Button>
            <Button onClick={handleGoToOpeningBalances}>
              {tr(
                'Étape suivante : Confirmer les soldes bancaires de départ →',
                'الخطوة التالية: تأكيد الأرصدة البنكية الافتتاحية ←',
              )}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between w-full gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="text-xs font-semibold text-teal-700 hover:text-teal-900 underline"
            >
              {tr('⬇ Télécharger le modèle Excel / CSV', '⬇ تحميل نموذج Excel / CSV')}
            </button>
            <div className="flex items-center gap-2 ms-auto">
              <Button variant="secondary" onClick={handleCloseModal} disabled={isSubmitting}>
                {tr('Annuler', 'إلغاء')}
              </Button>
              <Button
                onClick={() => void handleConfirmImport()}
                disabled={validRows.length === 0 || isSubmitting}
              >
                {isSubmitting
                  ? tr('Importation...', 'جاري الاستيراد...')
                  : tr(
                      `Importer ${validRows.length} lot(s) valide(s)`,
                      `استيراد ${validRows.length} وحدة صالحة`,
                    )}
              </Button>
            </div>
          </div>
        )
      }
    >
      {completedImport ? (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-2">
            <p className="text-sm font-extrabold">
              ✓{' '}
              {tr(
                `Reprise de la copropriété « ${building.name} » enregistrée avec succès`,
                `تم تسجيل بيانات الملكية المشتركة « ${building.name} » بنجاح`,
              )}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="p-2.5 rounded-lg bg-white border border-emerald-200">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  {tr('Lots créés', 'الوحدات المحدثة')}
                </span>
                <span className="font-mono font-extrabold text-base text-teal-900">
                  {completedImport.createdLotsCount}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-white border border-emerald-200">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  {tr('Copropriétaires', 'الملاك المشتركون')}
                </span>
                <span className="font-mono font-extrabold text-base text-slate-900">
                  {completedImport.createdResidentsCount}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-white border border-emerald-200">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  {tr('Arriérés d’ouverture', 'متأخرات الافتتاح')}
                </span>
                <span className="font-mono font-extrabold text-base text-amber-800">
                  {completedImport.createdArrearsCount}
                </span>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1.5">
            <p className="font-bold text-sm">
              {tr(
                'Dernière étape de reprise comptable : confirmez vos soldes bancaires de départ',
                'الخطوة الأخيرة للانطلاق المحاسبي: تأكيد الأرصدة البنكية الافتتاحية',
              )}
            </p>
            <p className="leading-relaxed text-amber-900">
              {tr(
                'Les arriérés importés représentent des créances dues par les copropriétaires (et non de la trésorerie déjà encaissée). Renseignez maintenant le solde réel figurant sur votre relevé bancaire (Fonds de roulement & Fonds de réserve) dans Comptabilité & Quittances pour démarrer avec une trésorerie exacte au centime.',
                'تمثل المتأخرات المستوردة ديوناً مستحقة على الملاك وليست سيولة محصلة في البنك. يرجى الآن إدخال الرصيد البنكي الفعلي (صندوق التسيير وصندوق الاحتياط) في قسم المحاسبة والوصولات لضمان مطابقة الخزينة لكشف الحساب البنكي.',
              )}
            </p>
          </div>
        </div>
      ) : (
      <div className="space-y-4">
        <div className="p-3.5 rounded-xl bg-teal-50/80 border border-teal-200 text-xs text-teal-950 space-y-1.5">
          <p className="font-bold">
            {tr(
              'Importez toute une résidence en une seule opération atomique',
              'استورد بيانات الإقامة بالكامل في عملية واحدة فورية',
            )}
          </p>
          <p className="text-teal-800">
            {tr(
              'Copiez-collez directement vos colonnes depuis Excel / Google Sheets ou chargez un fichier .csv. Les copropriétaires multi-lots (même email ou CIN) sont automatiquement regroupés.',
              'انسخ الأعمدة مباشرة من Excel أو Google Sheets أو ارفع ملف CSV. يتم تجميع الملاك متعددي الشقق تلقائياً.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
            <span>📂 {tr('Charger un fichier .CSV / .TSV', 'رفع ملف CSV / TSV')}</span>
            <input
              type="file"
              accept=".csv,.tsv,.txt"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={() => setRawInput(SAMPLE_ROWS_CSV)}
            className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 underline"
          >
            {tr('Insérer un exemple prêt à tester', 'إدراج مثال جاهز للتجربة')}
          </button>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            {tr(
              'Zone de collage Excel / CSV (Colonnes : Lot ; Étage ; Surface ; Tantièmes ; Cotisation ; Nom Copropriétaire ; Tél ; Email ; CIN ; Arriérés MAD ; Période)',
              'منطقة لصق البيانات (الأعمدة: الشقة ؛ الطابق ؛ المساحة ؛ الحصص ؛ المساهمة ؛ اسم المالك ؛ الهاتف ؛ البريد ؛ ب.ت.و ؛ المتأخرات ؛ الفترة)',
            )}
          </label>
          <textarea
            rows={5}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder={SAMPLE_ROWS_CSV}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-teal-500"
          />
        </div>

        {parsedRows.length > 0 && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  {tr('Lots valides', 'شقق صالحة')}
                </span>
                <span className="font-mono font-bold text-sm text-teal-800">
                  {validRows.length} / {parsedRows.length}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  {tr('Copropriétaires', 'الملاك المشتركون')}
                </span>
                <span className="font-mono font-bold text-sm text-slate-900">
                  {summary.uniqueOwners}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  {tr('Tantièmes lot', 'مجموع الحصص')}
                </span>
                <span className="font-mono font-bold text-sm text-indigo-800">
                  +{summary.tantiemesTotal} / {building.totalTantiemes || 1000}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  {tr('Arriérés reprise', 'متأخرات الافتتاح')}
                </span>
                <span className="font-mono font-bold text-sm text-amber-800">
                  {summary.arrearsTotal.toLocaleString('fr-MA')} MAD
                </span>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-lg">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-100 sticky top-0 text-slate-600">
                  <tr>
                    <th className="px-2.5 py-1.5 text-start">{tr('Lot', 'الشقة')}</th>
                    <th className="px-2.5 py-1.5 text-start">{tr('Étage / m²', 'الطابق / م²')}</th>
                    <th className="px-2.5 py-1.5 text-end">{tr('Tantièmes', 'الحصص')}</th>
                    <th className="px-2.5 py-1.5 text-start">{tr('Copropriétaire', 'المالك')}</th>
                    <th className="px-2.5 py-1.5 text-end">{tr('Arriéré', 'المتأخرات')}</th>
                    <th className="px-2.5 py-1.5 text-start">{tr('Statut', 'الحالة')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {parsedRows.map((row) => (
                    <tr
                      key={`imp-${row.rowIndex}`}
                      className={row.conflictReason ? 'bg-rose-50/70' : 'hover:bg-slate-50'}
                    >
                      <td className="px-2.5 py-1.5 font-mono font-bold text-teal-900">
                        {row.number || '—'}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-600">
                        Ét. {row.floor} · {row.area}m²
                      </td>
                      <td className="px-2.5 py-1.5 text-end font-mono font-semibold text-indigo-800">
                        {row.tantiemes}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-800">
                        {row.ownerName ? (
                          <div>
                            <span className="font-semibold">{row.ownerName}</span>
                            {row.ownerPhone && (
                              <span className="text-[10px] text-slate-500 ms-1.5 font-mono">
                                ({row.ownerPhone})
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">
                            {tr('Lot vacant', 'شقة بدون مالك')}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 text-end font-mono">
                        {row.openingArrearsAmount ? (
                          <span className="text-amber-800 font-semibold">
                            {row.openingArrearsAmount} MAD
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5">
                        {row.conflictReason ? (
                          <span className="text-[11px] font-semibold text-rose-700">
                            ⚠ {row.conflictReason}
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-emerald-700">
                            ✓ {tr('Prêt', 'جاهز')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      )}
    </Modal>
  );
};

export default ImportCoproprieteModal;
