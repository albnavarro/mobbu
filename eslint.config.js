// https://github.com/sverweij/dependency-cruiser
// npx depcruise src

import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import js from '@eslint/js';
import eslintPluginUnicorn from 'eslint-plugin-unicorn';
import eslintConfigPrettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';
import tsParser from '@typescript-eslint/parser';
import { importX } from 'eslint-plugin-import-x';

export default defineConfig([
    {
        files: ['**/*.js', '**/*.d.ts'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            parser: tsParser,
            globals: globals.browser,
        },
        plugins: {
            js,
            eslintPluginUnicorn,
            'import-x': importX,
        },
        extends: [
            'js/recommended',
            eslintPluginUnicorn.configs.recommended,
            eslintConfigPrettier,
            importX.flatConfigs.recommended,
            // importPlugin.flatConfigs.recommended,
            tseslint.configs.recommended,
            tseslint.configs.stylistic,
        ],
        rules: {
            'unicorn/consistent-boolean-name': [
                'error',
                {
                    ignore: [
                        'Default$',
                        '^check',
                        // Boolean-returning helpers that follow the project naming convention.
                        '^get',
                        '^compare',
                        '^validate',
                        '^exactMatch',
                        'IsValid$',
                        'Validate$',
                        // Predicate functions typed as `(...) => boolean`.
                        '^callback$',
                    ],
                },
            ],
            // `x ?? fallback` -> destructuring default is not equivalent (null is no longer handled).
            'unicorn/prefer-default-parameters': [
                'error',
                { checkFallbackExpressions: false },
            ],
            'unicorn/no-asterisk-prefix-in-documentation-comments': 'off',
            'unicorn/no-top-level-assignment-in-function': 'off',
            'unicorn/no-break-in-nested-loop': 'off',
            'unicorn/no-unreadable-array-destructuring': 'off',
            'unicorn/prefer-minimal-ternary': 'off',
            'unicorn/no-unnecessary-global-this': 'off',
            'no-useless-assignment': 'off',
            'unicorn/template-indent': 'off',
            'unicorn/name-replacements': 'off',
            'unicorn/no-array-reduce': 'off',
            'unicorn/no-null': 'off',
            'import-x/no-unresolved': 'off',
            'import-x/no-cycle': 'error',
            'import-x/no-mutable-exports': 'error',
            '@typescript-eslint/no-explicit-any': 'off',
            '@typescript-eslint/ban-ts-comment': 'off',
            '@typescript-eslint/no-empty-function': 'off',
            'prefer-const': [
                'error',
                {
                    destructuring: 'any',
                    ignoreReadBeforeAssign: false,
                },
            ],
        },
    },
    globalIgnores(['docs/snippets/**/*'], 'Ignore build directory'),
    // Test: niente lint né typecheck, la verifica è eseguirli (src/js/todo/test-concept/STRUTTURA.md §1).
    globalIgnores(['test/**'], 'Ignore tests'),
]);
