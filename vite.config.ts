import { bundleAudit } from './scripts/bundleAudit';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * jsPDF contains optional dynamic `import('html2canvas')`, `import('canvg')`, and `import('dompurify')`
 * inside its `.html()` / `.svg()` methods, which SyndicUnion never calls (all PDFs use programmatic
 * vector primitives). Stubbing these unused optional peers saves ~392 KiB of dead output chunks.
 */
function stripUnusedJsPdfOptionalDeps(): Plugin {
  const STUB_ID = '\0jspdf-optional-stub';
  const OPTIONAL_PEERS = new Set(['html2canvas', 'canvg', 'dompurify']);
  return {
    name: 'strip-unused-jspdf-optional-deps',
    enforce: 'pre',
    resolveId(id) {
      const base = id.split('/')[0];
      if (OPTIONAL_PEERS.has(base)) return STUB_ID;
      return null;
    },
    load(id) {
      if (id === STUB_ID) return 'export default null;\n';
      return null;
    },
  };
}

export default defineConfig({
  plugins: [stripUnusedJsPdfOptionalDeps(), react(), tailwindcss(), bundleAudit()],
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) return 'vendor';
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler|@tanstack)\//.test(id)) return 'vendor';
          if (/node_modules\/(@firebase|firebase)\//.test(id) && !/\/(firestore|functions|storage)/.test(id)) return 'firebase';
          if (id.includes('/node_modules/jspdf/')) return 'pdf';
          if (id.includes('/node_modules/lucide-react/')) return 'icons';
        },
      },
    },
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
});
