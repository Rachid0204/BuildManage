import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

export function bundleAudit(): Plugin {
  return {
    name: 'bundle-audit',
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle)
        .filter((x) => x.type === 'chunk')
        .map((c) => ({
          file: c.fileName,
          entry: c.isEntry,
          dynamic: c.isDynamicEntry,
          imports: c.imports,
          dynamicImports: c.dynamicImports,
          modules: Object.keys(c.modules).map((id) =>
            id.replace(process.cwd(), '').replaceAll('\\\\', '/'),
          ),
        }));
      const cacheDir = path.resolve(process.cwd(), '.cache');
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(
        path.join(cacheDir, 'bundle-audit.json'),
        JSON.stringify(chunks, null, 2),
      );
    },
  };
}
