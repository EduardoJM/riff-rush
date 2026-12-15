import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'public'] },

  // regras base para JS e TS
  js.configs.recommended,
  ...tseslint.configs.recommended,

  // código do jogo (navegador)
  {
    files: ['src/**/*.{js,ts}'],
    languageOptions: { globals: globals.browser },
  },

  // configs que rodam no Node
  {
    files: ['*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
  },

  // arquivos TypeScript: regras que usam a informação de tipos
  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.json', './tsconfig.node.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  {
    plugins: { '@stylistic': stylistic },
    rules: {
      // sempre usar chaves em if/else/for/while, mesmo com uma linha só...
      curly: ['error', 'all'],
      // ...e com o corpo em linhas próprias (o --fix do curly sozinho deixaria `if (x) {y;}`)
      '@stylistic/curly-newline': ['error', {
        consistent: true, // demais blocos (funções, métodos): livre, mas sem `{x;` / `y}` misturados
        IfStatementConsequent: 'always',
        IfStatementAlternative: 'always',
        ForStatement: 'always',
        ForInStatement: 'always',
        ForOfStatement: 'always',
        WhileStatement: 'always',
        DoWhileStatement: 'always',
      }],
      // o --fix das regras acima precisa destas para o resultado sair indentado
      '@stylistic/brace-style': ['error', '1tbs', { allowSingleLine: true }],
      '@stylistic/indent': ['error', 2, { flatTernaryExpressions: true }],
      '@stylistic/no-trailing-spaces': 'error',
      // ternário dentro de ternário: usar if/else ou uma função com returns
      'no-nested-ternary': 'error',
      // parâmetros/variáveis começando com _ podem ficar sem uso
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
);
