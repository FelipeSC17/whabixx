# Política de segurança

## Como relatar uma vulnerabilidade

Se você encontrar uma falha de segurança neste projeto, **não abra uma issue pública**.
Use a aba **Security → Report a vulnerability** deste repositório (relato privado do GitHub).

Inclua, se possível:
- descrição do problema e impacto;
- passos para reproduzir;
- versão ou commit afetado.

A resposta inicial costuma sair em até 7 dias.

## Boas práticas já adotadas

- Segredos ficam em `.env`, que não é versionado (há um `.env.example` de referência).
- Senhas são armazenadas com hash e as chaves de integrações são criptografadas no banco.
- Toda entrada da API é validada no servidor.
