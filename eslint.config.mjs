import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

function readGitignorePatterns() {
  const gitignorePath = join(dirname(fileURLToPath(import.meta.url)), '.gitignore');
  if (!existsSync(gitignorePath)) return [];
  const patterns = [];
  for (const rawLine of readFileSync(gitignorePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const anchored = line.startsWith('/');
    const trimmed = anchored ? line.slice(1) : line;
    const isDir = trimmed.endsWith('/');
    const clean = isDir ? trimmed.slice(0, -1) : trimmed;
    const base = anchored || clean.includes('/') ? clean : `**/${clean}`;
    patterns.push(isDir ? `${base}/**` : base);
    if (!isDir && !clean.endsWith('*')) {
      patterns.push(`${base}/**`);
    }
  }
  return patterns;
}

export default defineConfig(
  globalIgnores([
    ...readGitignorePatterns(),
    '**/node_modules/**',
    '**/dist/**',
    '**/.next/**',
    '**/generated/**',
    '**/out/**',
    '**/build/**',
    '**/coverage/**',
    '**/next-env.d.ts',
  ]),
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['frontend/**/*.{js,mjs,cjs,ts,tsx}'],
    extends: [...nextVitals, ...nextTs],
    rules: {
      '@next/next/no-html-link-for-pages': 'off',
    },
  },
  {
    files: ['backend/scripts/**/*.cjs'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  prettier,
);
