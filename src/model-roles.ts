import { z } from 'zod';

import { MODEL_ROLES } from './models';

/** Контракт відповіді GET /api/model-roles. */
export const ModelRolesResponse = z.object({
  roles: z.array(z.enum(MODEL_ROLES)),
});

export type ModelRolesResponse = z.infer<typeof ModelRolesResponse>;
