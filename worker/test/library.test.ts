/**
 * @file library.test.ts
 * @description The seeded catalog, private components, and photo upload checks and caps.
 */

import { describe, expect, it } from 'vitest';
import seed from '../../backend/data/seed_components.json';
import { MAX_IMAGE_BYTES } from '../src/env';
import { cleanJpeg } from '../src/jpeg';
import { Client, bindings, member } from './client';

interface Component {
  id: number;
  canonical_name: string;
  aliases: string[];
  category: string;
  package: string;
  pin_map: unknown;
  sim_model: unknown;
  source: string;
  image_count: number;
}

const segment = (marker: number, body: number[]): number[] => [
  0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body,
];

/** Build the skeleton of a JPEG: header, a GPS-like metadata block, frame size and scan data. */
function jpeg(width: number, height: number, scanBytes = 100): Uint8Array<ArrayBuffer> {
  return new Uint8Array([
    0xff, 0xd8,
    ...segment(0xe1, [...new TextEncoder().encode('Exif GPS 12.97N 77.59E')]),
    ...segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]),
    ...segment(0xda, [1, 1, 0, 0, 0x3f, 0]),
    ...new Array<number>(scanBytes).fill(7),
    0xff, 0xd9,
  ]);
}

const form = (bytes: Uint8Array<ArrayBuffer>, fields: Record<string, string> = {}): FormData => {
  const data = new FormData();
  data.append('image', new File([bytes], 'part.jpg', { type: 'image/jpeg' }));
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
};

const firstComponent = async (client: Client): Promise<Component> => {
  const response = await client.call('GET', '/library/components');
  const { components } = await response.json<{ components: Component[] }>();
  if (!components[0]) throw new Error('empty catalog');
  return components[0];
};

describe('catalog', () => {
  it('matches backend/data/seed_components.json, for guests too', async () => {
    const response = await new Client().call('GET', '/library/components');
    const { components } = await response.json<{ components: Component[] }>();
    expect(components).toHaveLength(seed.components.length);
    for (const entry of seed.components) {
      expect(components.find((c) => c.canonical_name === entry.canonical_name)).toMatchObject({
        aliases: entry.aliases, category: entry.category, package: entry.package,
        pin_map: entry.pin_map, sim_model: entry.sim_model, source: 'seed', verified: true,
      });
    }
  });

  it('finds parts by alias, partial name and typo', async () => {
    const search = async (q: string): Promise<string | undefined> => {
      const response = await new Client().call('GET', `/library/search?q=${encodeURIComponent(q)}`);
      return (await response.json<{ results: Component[] }>()).results[0]?.canonical_name;
    };
    expect(await search('uno')).toBe('Arduino Uno R3');
    expect(await search('arduno uno')).toBe('Arduino Uno R3');
    expect(await search('esp32')).toMatch(/ESP32/);
    expect((await new Client().call('GET', '/library/search?q=')).status).toBe(400);
  });

  it('cannot be edited', async () => {
    const client = await member();
    const { id } = await firstComponent(client);
    expect((await client.call('PUT', `/library/components/${id}/pins`, { pins: [] })).status).toBe(403);
    expect((await new Client().call('PUT', `/library/components/${id}/pins`, { pins: [] })).status).toBe(401);
  });
});

describe('own components', () => {
  it('are visible to and editable by their owner only', async () => {
    const owner = await member();
    const created = await owner.call('POST', '/library/components', { canonical_name: 'Zygote sensor' });
    expect(created.status).toBe(201);
    const { id } = await created.json<Component>();
    const pins = { pins: [{ name: 'VCC', role: 'power', side: 'left' }] };
    expect((await owner.call('PUT', `/library/components/${id}/pins`, pins)).status).toBe(200);

    for (const other of [new Client(), await member()]) {
      expect((await other.call('GET', `/library/components/${id}`)).status).toBe(404);
      const search = await other.call('GET', '/library/search?q=zygote');
      expect(JSON.stringify(await search.json())).not.toContain('Zygote');
      expect(JSON.stringify(await (await other.call('GET', '/library/components')).json())).not.toContain('Zygote');
    }
    const stranger = await member();
    expect((await stranger.call('PUT', `/library/components/${id}/pins`, pins)).status).toBe(404);
    expect((await stranger.call('POST', `/library/components/${id}/images`, form(jpeg(200, 200)))).status).toBe(404);

    // Naming someone else's component in a parts list does not link to it.
    const project = await (await stranger.call('POST', '/projects', { name: 'p' })).json<{ id: number }>();
    const item = await stranger.call('POST', `/projects/${project.id}/inventory`, {
      name: 'x', library_component_id: id,
    });
    expect(await item.json()).toMatchObject({ items: [{ library_component_id: null }] });
  });

  it('checks pins', async () => {
    const client = await member();
    const { id } = await (
      await client.call('POST', '/library/components', { canonical_name: 'Part' })
    ).json<Component>();
    for (const pins of [
      'x',
      [{ name: '' }],
      [{ name: 'A' }, { name: 'a' }],
      [{ name: 'A', role: 'magic' }],
      [{ name: 'A', side: 'middle' }],
      Array.from({ length: 49 }, (_, i) => ({ name: `p${i}` })),
    ]) {
      expect((await client.call('PUT', `/library/components/${id}/pins`, { pins })).status).toBe(400);
    }
  });
});

describe('photos', () => {
  it('stores a photo without its metadata and shows it to its owner only', async () => {
    const owner = await member();
    const { id } = await firstComponent(owner);
    const uploaded = await owner.call(
      'POST',
      `/library/components/${id}/images`,
      form(jpeg(640, 480), { blur_score: '12.3', brightness: '120' })
    );
    expect(uploaded.status).toBe(201);
    const body = await uploaded.json<{ image: { id: number }; warnings: string[] }>();
    expect(body).toMatchObject({
      image: { quality: { width: 640, height: 480, blur_score: 12.3, brightness: 120 }, consent_shared: false },
      warnings: ['blurry'],
    });

    const image = await owner.call('GET', `/library/images/${body.image.id}`);
    expect(image.headers.get('content-type')).toBe('image/jpeg');
    const bytes = new Uint8Array(await image.arrayBuffer());
    expect(cleanJpeg(bytes)).toMatchObject({ width: 640, height: 480 });
    expect(new TextDecoder('latin1').decode(bytes)).not.toContain('GPS');
    expect(await (await owner.call('GET', `/library/components/${id}`)).json()).toMatchObject({
      image_count: 1, images: [{ id: body.image.id }],
    });

    const stranger = await member();
    expect((await stranger.call('GET', `/library/images/${body.image.id}`)).status).toBe(404);
    expect((await stranger.call('DELETE', `/library/images/${body.image.id}`)).status).toBe(404);
    expect((await new Client().call('GET', `/library/images/${body.image.id}`)).status).toBe(401);
    expect(await (await stranger.call('GET', `/library/components/${id}`)).json()).toMatchObject({
      image_count: 0, images: [],
    });

    expect((await owner.call('DELETE', `/library/images/${body.image.id}`)).status).toBe(200);
    expect((await owner.call('GET', `/library/images/${body.image.id}`)).status).toBe(404);
    expect(await bindings.DB.prepare('SELECT COUNT(*) AS n FROM image_blobs').first('n')).toBe(0);
  });

  it('refuses files that are too big, too small or not photos', async () => {
    const client = await member();
    const { id } = await firstComponent(client);
    const upload = async (bytes: Uint8Array<ArrayBuffer>): Promise<number> =>
      (await client.call('POST', `/library/components/${id}/images`, form(bytes))).status;
    expect(await upload(jpeg(640, 480, MAX_IMAGE_BYTES))).toBe(413);
    expect(await upload(jpeg(95, 480))).toBe(400);
    expect(await upload(jpeg(4000, 3000))).toBe(400);
    expect(await upload(new TextEncoder().encode('<svg onload=alert(1)>'))).toBe(400);
    expect(await upload(jpeg(640, 480).slice(0, 40))).toBe(400);
  });

  it('keeps a full-size photo intact and stops at 20 per account', async () => {
    const client = await member();
    const { id } = await firstComponent(client);
    const picture = jpeg(1280, 960, MAX_IMAGE_BYTES - 1_000);
    const statuses: number[] = [];
    let last = 0;
    for (let i = 0; i < 21; i += 1) {
      const response = await client.call(
        'POST',
        `/library/components/${id}/images`,
        form(i === 0 ? picture : jpeg(200, 200))
      );
      statuses.push(response.status);
      if (i === 0) last = (await response.json<{ image: { id: number } }>()).image.id;
    }
    expect(statuses).toEqual([...Array<number>(20).fill(201), 413]);
    const stored = await (await client.call('GET', `/library/images/${last}`)).arrayBuffer();
    expect(new Uint8Array(stored)).toEqual(cleanJpeg(picture)?.bytes);
  });
});
