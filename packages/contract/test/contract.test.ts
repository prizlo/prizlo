import type { PrizloManifest } from '@prizlo/core';
import { describe, expect, it } from 'vitest';
import {
  diffContracts,
  formatDiffMarkdown,
  generateLlmsApiTxt,
  parseContractLock,
  serializeContractLock,
} from '../src/index.js';

const baseManifest: PrizloManifest = {
  schemaVersion: '1.0.0',
  generatedAt: '2026-12-26T00:00:00.000Z',
  framework: 'express',
  manifestSha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  stageBasePath: '/stage',
  endpoints: [
    {
      id: 'GET:/groups/{id}',
      module: 'groups',
      summary: 'Get group',
      method: 'GET',
      path: '/groups/{id}',
      requiresAuth: true,
      allowMcpMutation: false,
      sourceFile: 'routes/groups.ts',
      params: [{ name: 'id', location: 'path', required: true, type: 'string', format: 'uuid' }],
    },
    {
      id: 'POST:/groups',
      module: 'groups',
      summary: 'Create group',
      method: 'POST',
      path: '/groups',
      requiresAuth: true,
      allowMcpMutation: false,
      sourceFile: 'routes/groups.ts',
      params: [],
      bodySchema: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 3, maxLength: 30 },
          role: { type: 'string', enum: ['admin', 'member'] },
        },
      },
    },
  ],
};

describe('@prizlo/contract', () => {
  it('generates compact llms-api.txt and round-trips canonical lockfile', () => {
    const txt = generateLlmsApiTxt(baseManifest);
    expect(txt).toContain('# Prizlo API Contract (sha256: aaaaaaaaaaaa)');
    expect(txt).toContain('GET /groups/{id} [auth]');
    expect(txt).toContain('name: string(3..30)*');

    const lock = serializeContractLock(baseManifest);
    const parsed = parseContractLock(lock);
    expect(parsed.endpoints).toHaveLength(2);
    expect(parsed.manifestSha256).toBe(baseManifest.manifestSha256);
  });

  it('detects all breaking and non-breaking contract changes accurately', () => {
    const headManifest: PrizloManifest = {
      ...baseManifest,
      manifestSha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      endpoints: [
        {
          id: 'POST:/groups',
          module: 'groups',
          summary: 'Create group',
          method: 'POST',
          path: '/groups',
          requiresAuth: false, // AUTH_DROPPED
          allowMcpMutation: false,
          sourceFile: 'routes/groups.ts',
          params: [],
          bodySchema: {
            type: 'object',
            required: ['name', 'communityId'],
            properties: {
              name: { type: 'string', minLength: 5, maxLength: 20 }, // tightened both
              role: { type: 'string', enum: ['admin'] }, // enum narrowed
              communityId: { type: 'string' }, // REQUIRED_FIELD_ADDED
              tag: { type: 'string' }, // OPTIONAL_FIELD_ADDED
            },
          },
        },
        {
          id: 'GET:/ping',
          module: 'health',
          summary: 'Ping',
          method: 'GET',
          path: '/ping',
          requiresAuth: false,
          allowMcpMutation: false,
          sourceFile: 'routes/health.ts',
          params: [],
        },
      ],
    };

    const diff = diffContracts(baseManifest, headManifest);
    const rules = diff.changes.map((c) => c.rule);
    expect(rules).toContain('ROUTE_REMOVED');
    expect(rules).toContain('AUTH_DROPPED');
    expect(rules).toContain('REQUIRED_FIELD_ADDED');
    expect(rules).toContain('CONSTRAINT_TIGHTENED');
    expect(rules).toContain('OPTIONAL_FIELD_ADDED');
    expect(rules).toContain('ROUTE_ADDED');
    expect(diff.breakingCount).toBe(6);
    expect(diff.nonBreakingCount).toBe(2);

    const md = formatDiffMarkdown(diff);
    expect(md).toContain('6 BREAKING change(s)');
  });
});
