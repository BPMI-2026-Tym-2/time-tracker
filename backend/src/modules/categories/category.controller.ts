import type { Request, Response } from 'express';
import { categorySchema, emptyCategoryName } from '@time-tracker/shared';
import { AppError } from '../../shared/errors/app-error.js';
import { sendData } from '../../shared/http/response.js';
import { createCategory, deleteCategory, listCategories } from './category.service.js';

export async function list(request: Request, response: Response) {
  if (!request.user) throw new AppError('Přihlaste se prosím znovu.', 401);
  sendData(response, await listCategories(request.user.id));
}

export async function create(request: Request, response: Response) {
  if (!request.user) throw new AppError('Přihlaste se prosím znovu.', 401);
  const input = categorySchema.createRequest.safeParse(request.body);
  if (!input.success) {
    const name = request.body?.name;
    if (name == null || (typeof name === 'string' && !name.trim()))
      throw new AppError(emptyCategoryName, 400);
    throw new AppError('Zkontrolujte údaje kategorie.', 400);
  }
  sendData(response, await createCategory(request.user.id, input.data), 201);
}

export async function remove(request: Request, response: Response) {
  if (!request.user) throw new AppError('Přihlaste se prosím znovu.', 401);
  const { categoryId } = categorySchema.detailParams.parse(request.params);
  await deleteCategory(request.user.id, categoryId);
  response.status(204).end();
}
