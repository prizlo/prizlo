import type { PrizloEndpoint, PrizloManifest } from '@prizlo/core';

export type ContractChangeRule =
  | 'ROUTE_REMOVED'
  | 'AUTH_DROPPED'
  | 'REQUIRED_FIELD_ADDED'
  | 'FIELD_REMOVED'
  | 'CONSTRAINT_TIGHTENED'
  | 'ROUTE_ADDED'
  | 'OPTIONAL_FIELD_ADDED';

export interface PrizloContractChange {
  severity: 'BREAKING' | 'NON_BREAKING';
  endpointId: string;
  rule: ContractChangeRule;
  message: string;
}

export interface PrizloContractDiff {
  baseSha256: string;
  headSha256: string;
  breakingCount: number;
  nonBreakingCount: number;
  changes: PrizloContractChange[];
}

function getBodyProps(ep: PrizloEndpoint): Record<string, Record<string, unknown>> {
  const props = ep.bodySchema?.properties;
  return props && typeof props === 'object'
    ? (props as Record<string, Record<string, unknown>>)
    : {};
}

function getBodyRequired(ep: PrizloEndpoint): Set<string> {
  const req = ep.bodySchema?.required;
  return new Set(Array.isArray(req) ? (req as string[]) : []);
}

export function diffContracts(base: PrizloManifest, head: PrizloManifest): PrizloContractDiff {
  const changes: PrizloContractChange[] = [];
  const baseMap = new Map(base.endpoints.map((ep) => [ep.id, ep]));
  const headMap = new Map(head.endpoints.map((ep) => [ep.id, ep]));

  for (const [id, baseEp] of baseMap.entries()) {
    const headEp = headMap.get(id);
    if (!headEp) {
      changes.push({
        severity: 'BREAKING',
        endpointId: id,
        rule: 'ROUTE_REMOVED',
        message: `Removed endpoint ${baseEp.method} ${baseEp.path}`,
      });
      continue;
    }

    if (baseEp.requiresAuth && !headEp.requiresAuth) {
      changes.push({
        severity: 'BREAKING',
        endpointId: id,
        rule: 'AUTH_DROPPED',
        message: `Auth guard removed on ${baseEp.method} ${baseEp.path}`,
      });
    }

    const baseProps = getBodyProps(baseEp);
    const headProps = getBodyProps(headEp);
    const baseReq = getBodyRequired(baseEp);
    const headReq = getBodyRequired(headEp);

    for (const field of Object.keys(baseProps)) {
      if (!(field in headProps)) {
        changes.push({
          severity: 'BREAKING',
          endpointId: id,
          rule: 'FIELD_REMOVED',
          message: `Removed request body field "${field}"`,
        });
        continue;
      }

      const bField = baseProps[field];
      const hField = headProps[field];

      if (!baseReq.has(field) && headReq.has(field)) {
        changes.push({
          severity: 'BREAKING',
          endpointId: id,
          rule: 'CONSTRAINT_TIGHTENED',
          message: `Optional body field "${field}" became required`,
        });
      }

      if (
        typeof hField.minLength === 'number' &&
        (typeof bField.minLength !== 'number' || hField.minLength > bField.minLength)
      ) {
        changes.push({
          severity: 'BREAKING',
          endpointId: id,
          rule: 'CONSTRAINT_TIGHTENED',
          message: `Field "${field}" minLength tightened to ${hField.minLength}`,
        });
      }

      if (
        typeof hField.maxLength === 'number' &&
        typeof bField.maxLength === 'number' &&
        hField.maxLength < bField.maxLength
      ) {
        changes.push({
          severity: 'BREAKING',
          endpointId: id,
          rule: 'CONSTRAINT_TIGHTENED',
          message: `Field "${field}" maxLength tightened from ${bField.maxLength} to ${hField.maxLength}`,
        });
      }

      if (Array.isArray(bField.enum) && Array.isArray(hField.enum)) {
        const nextSet = new Set(hField.enum.map(String));
        const dropped = bField.enum.map(String).filter((v) => !nextSet.has(v));
        if (dropped.length > 0) {
          changes.push({
            severity: 'BREAKING',
            endpointId: id,
            rule: 'CONSTRAINT_TIGHTENED',
            message: `Field "${field}" removed enum value(s): ${dropped.join(', ')}`,
          });
        }
      }
    }

    for (const field of Object.keys(headProps)) {
      if (field in baseProps) continue;
      if (headReq.has(field)) {
        changes.push({
          severity: 'BREAKING',
          endpointId: id,
          rule: 'REQUIRED_FIELD_ADDED',
          message: `Added required request body field "${field}"`,
        });
      } else {
        changes.push({
          severity: 'NON_BREAKING',
          endpointId: id,
          rule: 'OPTIONAL_FIELD_ADDED',
          message: `Added optional request body field "${field}"`,
        });
      }
    }
  }

  for (const [id, headEp] of headMap.entries()) {
    if (!baseMap.has(id)) {
      changes.push({
        severity: 'NON_BREAKING',
        endpointId: id,
        rule: 'ROUTE_ADDED',
        message: `Added endpoint ${headEp.method} ${headEp.path}`,
      });
    }
  }

  const breakingCount = changes.filter((c) => c.severity === 'BREAKING').length;
  return {
    baseSha256: base.manifestSha256,
    headSha256: head.manifestSha256,
    breakingCount,
    nonBreakingCount: changes.length - breakingCount,
    changes,
  };
}

export function formatDiffMarkdown(diff: PrizloContractDiff): string {
  const header =
    diff.breakingCount > 0
      ? `### Prizlo Contract Check: ${diff.breakingCount} BREAKING change(s)`
      : `### Prizlo Contract Check: Passed (${diff.nonBreakingCount} non-breaking change(s))`;

  if (diff.changes.length === 0) {
    return `${header}\n\nNo API contract changes detected.`;
  }

  const rows = diff.changes.map(
    (c) => `| ${c.severity} | \`${c.rule}\` | \`${c.endpointId}\` | ${c.message} |`,
  );

  return [
    header,
    '',
    '| Severity | Rule | Endpoint | Detail |',
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}
