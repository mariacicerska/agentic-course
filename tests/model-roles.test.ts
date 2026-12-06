import { describe, expect, it } from 'vitest';
import { GET } from '../app/api/model-roles/route';
import { ModelRolesResponse } from '../src/model-roles';
import { MODEL_ROLES } from '../src/models';

describe('GET /api/model-roles', () => {
  it('повертає 200 і JSON за схемою ModelRolesResponse', async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(ModelRolesResponse.safeParse(await response.json()).success).toBe(true);
  });

  it('повертає точно MODEL_ROLES у тому самому порядку', async () => {
    const body = ModelRolesResponse.parse(await (await GET()).json());

    expect(body.roles).toEqual([...MODEL_ROLES]);
  });

  it('повертає всі оголошені ролі моделей', async () => {
    const body = ModelRolesResponse.parse(await (await GET()).json());

    expect(body.roles).toEqual(['cheap', 'balanced', 'frontier', 'local', 'embed']);
  });

  it('схема відхиляє некоректні дані', () => {
    expect(ModelRolesResponse.safeParse({}).success).toBe(false);
    expect(ModelRolesResponse.safeParse({ roles: [] }).success).toBe(true);
    expect(ModelRolesResponse.safeParse({ roles: ['nope'] }).success).toBe(false);
    expect(ModelRolesResponse.safeParse({ roles: ['cheap', 'nope'] }).success).toBe(false);
    expect(ModelRolesResponse.safeParse({ roles: 'cheap' }).success).toBe(false);
  });
});
