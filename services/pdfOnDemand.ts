import { notifyOperation } from '../utils/formFeedback';

type CsvModule = typeof import('../utils/csvExport');
type AgPdfModule = typeof import('./pdf/agPdf');
type DirectoryPdfModule = typeof import('./pdf/directoryPdf');
type FinancePdfModule = typeof import('./pdf/financePdf');
type SubscriptionPdfModule = typeof import('./pdf/subscriptionPdf');

const failure = () =>
  notifyOperation({
    operation: 'pdf',
    error: 'Document indisponible. Réessayez le téléchargement. / تعذر تحميل المستند. حاول مجدداً.',
  });

function deferredFrom<M, K extends keyof M>(loader: () => Promise<M>, name: K) {
  return async (
    ...args: M[K] extends (...a: infer P) => unknown ? P : never
  ): Promise<boolean> => {
    try {
      const mod = await loader();
      const fn = mod[name] as unknown as (...a: unknown[]) => unknown;
      await Promise.resolve(fn(...args));
      return true;
    } catch {
      failure();
      return false;
    }
  };
}

const loadCsv = () => import('../utils/csvExport');
const loadAgPdf = () => import('./pdf/agPdf');
const loadDirectoryPdf = () => import('./pdf/directoryPdf');
const loadFinancePdf = () => import('./pdf/financePdf');
const loadSubscriptionPdf = () => import('./pdf/subscriptionPdf');

export const exportApartmentsCSV = deferredFrom<CsvModule, 'exportApartmentsCSV'>(
  loadCsv,
  'exportApartmentsCSV',
);
export const exportResidentsCSV = deferredFrom<CsvModule, 'exportResidentsCSV'>(
  loadCsv,
  'exportResidentsCSV',
);

export const generateConvocationAgPDF = deferredFrom<AgPdfModule, 'generateConvocationAgPDF'>(
  loadAgPdf,
  'generateConvocationAgPDF',
);
export const generatePvAgPDF = deferredFrom<AgPdfModule, 'generatePvAgPDF'>(
  loadAgPdf,
  'generatePvAgPDF',
);

export const exportApartmentsPDF = deferredFrom<DirectoryPdfModule, 'exportApartmentsPDF'>(
  loadDirectoryPdf,
  'exportApartmentsPDF',
);
export const exportPrestataireCredentialsPDF = deferredFrom<
  DirectoryPdfModule,
  'exportPrestataireCredentialsPDF'
>(loadDirectoryPdf, 'exportPrestataireCredentialsPDF');
export const exportResidentCredentialsPDF = deferredFrom<
  DirectoryPdfModule,
  'exportResidentCredentialsPDF'
>(loadDirectoryPdf, 'exportResidentCredentialsPDF');
export const exportResidentsPDF = deferredFrom<DirectoryPdfModule, 'exportResidentsPDF'>(
  loadDirectoryPdf,
  'exportResidentsPDF',
);

export const downloadArchiveDocumentPDF = deferredFrom<
  FinancePdfModule,
  'downloadArchiveDocumentPDF'
>(loadFinancePdf, 'downloadArchiveDocumentPDF');
export const exportAnnualRepartitionPDF = deferredFrom<
  FinancePdfModule,
  'exportAnnualRepartitionPDF'
>(loadFinancePdf, 'exportAnnualRepartitionPDF');
export const exportBuildingSummaryReportPDF = deferredFrom<
  FinancePdfModule,
  'exportBuildingSummaryReportPDF'
>(loadFinancePdf, 'exportBuildingSummaryReportPDF');
export const exportMiseEnDemeurePDF = deferredFrom<FinancePdfModule, 'exportMiseEnDemeurePDF'>(
  loadFinancePdf,
  'exportMiseEnDemeurePDF',
);
export const exportResidentStatementPDF = deferredFrom<
  FinancePdfModule,
  'exportResidentStatementPDF'
>(loadFinancePdf, 'exportResidentStatementPDF');
export const generateInvoicePDF = deferredFrom<FinancePdfModule, 'generateInvoicePDF'>(
  loadFinancePdf,
  'generateInvoicePDF',
);
export const generateQuittancePDF = deferredFrom<FinancePdfModule, 'generateQuittancePDF'>(
  loadFinancePdf,
  'generateQuittancePDF',
);
export const generateQuitusPDF = deferredFrom<FinancePdfModule, 'generateQuitusPDF'>(
  loadFinancePdf,
  'generateQuitusPDF',
);
export const generateTransactionVoucherPDF = deferredFrom<
  FinancePdfModule,
  'generateTransactionVoucherPDF'
>(loadFinancePdf, 'generateTransactionVoucherPDF');

export const generateSubscriptionInvoicePDF = deferredFrom<
  SubscriptionPdfModule,
  'generateSubscriptionInvoicePDF'
>(loadSubscriptionPdf, 'generateSubscriptionInvoicePDF');

export async function generateArchiveDocumentPDFBlobUrl(
  ...args: Parameters<FinancePdfModule['generateArchiveDocumentPDFBlobUrl']>
): Promise<string | null> {
  try {
    return (await loadFinancePdf()).generateArchiveDocumentPDFBlobUrl(...args);
  } catch {
    failure();
    return null;
  }
}
