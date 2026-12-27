import express from 'express';
import { errorHandler } from './shared/errors/error-handler.js';
import { corsMiddleware } from './shared/http/cors.js';
import { healthCheck } from './shared/http/health.js';
import organizationRouter from './modules/organizations/organization.routes.js';
import { categoryRouter } from './modules/categories/category.routes.js';
import { userRouter } from './modules/users/user.routes.js';
import { requireAuth } from './shared/auth/require-auth.js';
import { notificationRouter } from './modules/notifications/notification.routes.js';
import authRouter from './modules/auth/auth.routes.js';

const app = express();
const apiRouter = express.Router();

app.set('trust proxy', 1);

// Přidání /api prefixu pro všechny endpointy
app.use('/api', apiRouter);

// Veřejný healthcheck pro Docker a reverse proxy
apiRouter.get('/health', healthCheck);

// Tyto endpoity jsou veřejné a nevyžadují autentizaci
apiRouter.use(corsMiddleware);
apiRouter.use('/auth', authRouter);
apiRouter.use(express.json());

// Od tohoto momentu endpointy vyžadují autentizaci (uživatel musí být přihlášen)
apiRouter.use(requireAuth);
apiRouter.use('/organizations', organizationRouter);
apiRouter.use('/users', userRouter);
apiRouter.use('/categories', categoryRouter);
apiRouter.use('/notifications', notificationRouter);

// Pro přístup k tomuto endpointu je vyžadována role 'admin'
//* apiRouter.get('/admin', requireRole('admin'), asyncHandler(adminController));

apiRouter.use(errorHandler);

export { app };
