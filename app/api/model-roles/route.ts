import { ModelRolesResponse } from '../../../src/model-roles';
import { MODEL_ROLES } from '../../../src/models';

export async function GET(): Promise<Response> {
  const body = ModelRolesResponse.parse({
    roles: [...MODEL_ROLES],
  });

  return Response.json(body, { status: 200 });
}
