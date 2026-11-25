export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} não encontrado`);
export const forbidden = (msg = 'Acesso não permitido') => new AppError(403, 'FORBIDDEN', msg);
export const badRequest = (code: string, msg: string) => new AppError(400, code, msg);
export const unauthorized = (msg = 'Não autenticado') => new AppError(401, 'UNAUTHORIZED', msg);
