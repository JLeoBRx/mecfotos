// Netlify Function: atende todas as rotas /api/* com o mesmo código usado no servidor local.
import { handle } from '../../server/app.mjs';

export default (req, context) => handle(req, { ip: context.ip });

export const config = { path: '/api/*' };
