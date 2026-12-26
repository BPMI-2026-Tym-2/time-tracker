import { Router } from 'express';
import { asyncHandler } from '../../shared/http/async-handler.js';
import { activityController } from '../activities/activity.controller.js';
import { listGroupTags, removePersonalTag, tagController } from '../tags/tag.controller.js';
import userController from './user.controller.js';

export const userRouter = Router();

const tags = tagController('personal');
userRouter.get('/tags', asyncHandler(tags.list));
userRouter.get('/group-tags', asyncHandler(listGroupTags));
userRouter.post('/tags', asyncHandler(tags.create));
userRouter.put('/tags/:tagId', asyncHandler(tags.update));
userRouter.delete('/tags/:tagId', asyncHandler(removePersonalTag));

userRouter.get('/profile', asyncHandler(userController.getProfile));
userRouter.put('/profile', asyncHandler(userController.updateProfile));
userRouter.put('/password', asyncHandler(userController.changePassword));
userRouter.get('/activities', asyncHandler(activityController.listPersonal));
userRouter.post('/activities', asyncHandler(activityController.createPersonal));
userRouter.get('/activities/:activityId', asyncHandler(activityController.getDetail));
userRouter.patch('/activities/:activityId', asyncHandler(activityController.updateDetail));
userRouter.delete('/activities/:activityId', asyncHandler(activityController.deleteDetail));
userRouter.post('/activities/:activityId/share', asyncHandler(activityController.share));
userRouter.delete('/:userId', asyncHandler(userController.deleteUser));
