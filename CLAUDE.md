# Riff Rush

## Nomes de variáveis

Use nomes completos e descritivos, em inglês. Não abrevie nomes de variáveis, parâmetros, propriedades, funções, classes ou constantes.

- `duration`, não `len` / `dur`
- `intensity` / `amplitude`, não `amp` / `a`
- `degrees`, não `deg`
- `rotate` / `rotation`, não `rot`
- `translate`, não `tr`
- `elapsed`, não `e`
- `envelope`, não `env`
- `elements` / `element`, não `els` / `el`
- `shake`, não `s`
- `animationFrame`, não `raf`
- `startTime`, não `t0`

Ao mexer em código que já usa abreviações, renomeie os nomes do trecho alterado.

Exceções aceitas: `x`, `y`, `i`/`j` como índice de laço e unidades em strings CSS (`'px'`, `'deg'`).

## Commits, pull requests e issues

Não coloque o Claude como coautor nem adicione atribuição ao Claude:

- sem a linha `Co-Authored-By: Claude …` nas mensagens de commit
- sem "🤖 Generated with Claude Code" (ou parecido) em descrições de PR, issues e comentários
