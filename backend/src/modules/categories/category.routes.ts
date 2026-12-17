import { Router } from 'express';
import { asyncHandler } from '../../shared/http/async-handler.js';
import { create, list, update } from './category.controller.js';

export const categoryRouter = Router();
categoryRouter.get('/', asyncHandler(list));
categoryRouter.post('/', asyncHandler(create));
categoryRouter.patch('/:categoryId', asyncHandler(update));
