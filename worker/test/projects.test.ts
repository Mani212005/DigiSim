/**
 * @file projects.test.ts
 * @description Projects and parts lists: ownership, conflicting saves and size limits.
 */

import { MAX_STATE_BYTES } from '../src/env';
import { describe, expect, it } from 'vitest';
import { member, bindings } from './client';
import type { Client } from './client';

const WRITER_A = 'page-a-0000000000';
const WRITER_B = 'page-b-0000000000';
const circuit = (label: string) => ({ nodes: [{ id: '1', data: { label } }], edges: [] });

interface Project {
  id: number;
  revision: number;
  name: string;
  state: unknown;
}

const create = async (client: Client, body: object = {}): Promise<Project> =>
  (await client.call('POST', '/projects', { name: 'Adder', ...body })).json();
const read = async (client: Client, id: number): Promise<Project> =>
  (await client.call('GET', `/projects/${id}`)).json();

describe('projects', () => {
  it('creates, lists, opens, renames and deletes', async () => {
    const client = await member();
    const project = await create(client, { description: ' half ', state: circuit('A') });
    expect(project).toMatchObject({ name: 'Adder', description: 'half', revision: 1 });
    expect(project).not.toHaveProperty('state');
    expect((await read(client, project.id)).state).toEqual(circuit('A'));

    const renamed = await client.call('PUT', `/projects/${project.id}`, { name: 'Full adder' });
    expect(await renamed.json()).toMatchObject({ name: 'Full adder', revision: 1 });

    const list = await (await client.call('GET', '/projects')).json<{ projects: Project[] }>();
    expect(list.projects.map(({ name }) => name)).toEqual(['Full adder']);

    expect((await client.call('DELETE', `/projects/${project.id}`)).status).toBe(200);
    expect((await client.call('GET', `/projects/${project.id}`)).status).toBe(404);
  });

  it('starts empty when no circuit is sent', async () => {
    const client = await member();
    expect((await read(client, (await create(client)).id)).state).toEqual({ nodes: [], edges: [] });
  });

  it('needs an account', async () => {
    const { Client: Visitor } = await import('./client');
    expect((await new Visitor().call('GET', '/projects')).status).toBe(401);
    expect((await new Visitor().call('GET', '/projects/1/inventory')).status).toBe(401);
  });
});

describe('ownership', () => {
  it('hides a project and its parts from everyone else', async () => {
    const owner = await member();
    const stranger = await member();
    const { id } = await create(owner, { state: circuit('mine') });
    const added = await owner.call('POST', `/projects/${id}/inventory`, { name: 'Resistor' });
    const { items } = await added.json<{ items: { id: number }[] }>();
    const item = items[0]?.id;

    const attempts: [string, string, unknown?][] = [
      ['GET', `/projects/${id}`],
      ['PUT', `/projects/${id}`, { name: 'stolen' }],
      ['PUT', `/projects/${id}`, { state: circuit('stolen'), revision: 1, writer: WRITER_B }],
      ['DELETE', `/projects/${id}`],
      ['GET', `/projects/${id}/inventory`],
      ['POST', `/projects/${id}/inventory`, { name: 'stolen' }],
      ['PUT', `/projects/${id}/inventory/${item}`, { name: 'stolen' }],
      ['DELETE', `/projects/${id}/inventory/${item}`],
    ];
    for (const [method, path, body] of attempts) {
      expect([method, path, (await stranger.call(method, path, body)).status]).toEqual([method, path, 404]);
    }
    // A stranger's own project cannot be used to reach the item either.
    const own = await create(stranger);
    expect((await stranger.call('DELETE', `/projects/${own.id}/inventory/${item}`)).status).toBe(404);

    expect(await read(owner, id)).toMatchObject({ name: 'Adder', state: circuit('mine'), revision: 1 });
    const list = await owner.call('GET', `/projects/${id}/inventory`);
    expect(await list.json()).toMatchObject({ items: [{ id: item, name_raw: 'Resistor' }] });
    expect(await (await stranger.call('GET', '/projects')).json()).toMatchObject({
      projects: [{ id: own.id }],
    });
  });

  it('deletes the parts list with its project', async () => {
    const client = await member();
    const { id } = await create(client);
    await client.call('POST', `/projects/${id}/inventory`, { name: 'LED' });
    await client.call('DELETE', `/projects/${id}`);
    const left = await bindings.DB.prepare('SELECT COUNT(*) AS n FROM project_inventory WHERE folder_id = ?')
      .bind(id)
      .first<number>('n');
    expect(left).toBe(0);
  });
});

describe('conflicting saves', () => {
  const save = (client: Client, id: number, label: string, revision: unknown, writer: unknown) =>
    client.call('PUT', `/projects/${id}`, { state: circuit(label), revision, writer });

  it('refuses the second editor and keeps the first save', async () => {
    const client = await member();
    const { id, revision } = await create(client, { state: circuit('start') });
    expect(await (await save(client, id, 'from A', revision, WRITER_A)).json()).toMatchObject({ revision: 2 });

    const late = await save(client, id, 'from B', revision, WRITER_B);
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({
      error: 'This project was changed somewhere else',
      project: { id, revision: 2 },
    });
    expect(await read(client, id)).toMatchObject({ state: circuit('from A'), revision: 2 });
  });

  it('lets exactly one of two simultaneous saves through', async () => {
    const client = await member();
    const { id, revision } = await create(client);
    const statuses = await Promise.all([
      save(client, id, 'A', revision, WRITER_A).then((r) => r.status),
      save(client, id, 'B', revision, WRITER_B).then((r) => r.status),
    ]);
    expect(statuses.sort()).toEqual([200, 409]);
  });

  it('accepts a page whose last reply was lost, until someone else saves', async () => {
    const client = await member();
    const { id, revision } = await create(client);
    await save(client, id, 'first', revision, WRITER_A);
    // The page never heard back, so it still names the old revision.
    expect((await save(client, id, 'second', revision, WRITER_A)).status).toBe(200);
    expect((await save(client, id, 'other', 3, WRITER_B)).status).toBe(200);
    expect((await save(client, id, 'third', revision, WRITER_A)).status).toBe(409);
    expect((await read(client, id)).state).toEqual(circuit('other'));
  });

  it('refuses a save that does not say what it was based on', async () => {
    const client = await member();
    const { id } = await create(client);
    expect((await save(client, id, 'x', undefined, WRITER_A)).status).toBe(400);
    expect((await save(client, id, 'x', 1, undefined)).status).toBe(400);
  });
});

describe('limits', () => {
  const big = (bytes: number) => ({ nodes: ['x'.repeat(bytes)], edges: [] });

  it('refuses circuits over the size limit and things that are not circuits', async () => {
    const client = await member();
    const { id } = await create(client);
    const send = (state: unknown) =>
      client.call('PUT', `/projects/${id}`, { state, revision: 1, writer: WRITER_A });
    expect((await send(big(MAX_STATE_BYTES + 1))).status).toBe(413);
    expect((await send(big(3_000_000))).status).toBe(413);
    expect((await send([])).status).toBe(400);
    expect((await send({ nodes: 1, edges: [] })).status).toBe(400);
    expect((await send(big(MAX_STATE_BYTES - 1_000))).status).toBe(200);
  });

  it('caps the circuits one account can store, and says why', async () => {
    const client = await member();
    const { id } = await create(client);
    await bindings.DB.prepare('UPDATE folders SET state_bytes = 19990000 WHERE id = ?').bind(id).run();
    const second = await create(client);
    const response = await client.call('PUT', `/projects/${second.id}`, {
      state: big(20_000),
      revision: 1,
      writer: WRITER_A,
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('account is full') });
  });

  it('caps the number of projects', async () => {
    const client = await member();
    const { id } = await create(client);
    await bindings.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 99)
       INSERT INTO folders (user_id, name, state, state_bytes, created_at, updated_at)
       SELECT user_id, 'p' || i, state, state_bytes, created_at, updated_at FROM n, folders WHERE id = ?`
    )
      .bind(id)
      .run();
    expect((await client.call('POST', '/projects', { name: 'one more' })).status).toBe(413);
  });

  it('checks names and parts', async () => {
    const client = await member();
    expect((await client.call('POST', '/projects', { name: '  ' })).status).toBe(400);
    expect((await client.call('POST', '/projects', { name: 'x'.repeat(121) })).status).toBe(400);
    const { id } = await create(client);
    for (const bad of [{}, { name: 'R', qty: 0 }, { name: 'R', qty: 1.5 }, { items: [] }]) {
      expect((await client.call('POST', `/projects/${id}/inventory`, bad)).status).toBe(400);
    }
  });

  it('edits one part and keeps the other fields', async () => {
    const client = await member();
    const { id } = await create(client);
    const added = await client.call('POST', `/projects/${id}/inventory`, {
      items: [{ name: 'Resistor', designator: 'R1', qty: 4, value: '220' }],
    });
    const { items } = await added.json<{ items: { id: number }[] }>();
    const updated = await client.call('PUT', `/projects/${id}/inventory/${items[0]?.id}`, {
      library_component_id: 1,
    });
    expect(await updated.json()).toMatchObject({
      name_raw: 'Resistor', designator: 'R1', qty: 4, value: '220', library_component_id: 1,
    });
  });
});
