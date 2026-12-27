import type { Request, Response } from 'express';
import { prisma } from '../../db/prisma.js';

export async function healthCheck(_request: Request, response: Response) {
  try {
    await prisma.$runCommandRaw({ ping: 1 });
    response.status(200).json({ status: 'ok', database: 'connected' });
  } catch {
    response.status(503).json({ status: 'error', database: 'disconnected' });
  }
}
