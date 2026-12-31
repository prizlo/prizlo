export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export type FrameworkKind = 'express' | 'nextjs' | 'fastapi' | 'mixed';

export type VirtualFileMap = Record<string, string>;

export interface PrizloParam {
  name: string;
  location: 'path' | 'query' | 'header';
  required: boolean;
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  enumValues?: string[];
  min?: number;
  max?: number;
  format?: 'uuid' | 'email' | 'date-time' | 'uri';
  example?: string | number | boolean;
}

export interface PrizloEndpoint {
  id: string;
  module: string;
  summary: string;
  method: HttpMethod;
  path: string;
  requiresAuth: boolean;
  allowMcpMutation: boolean;
  sourceFile: string;
  params: PrizloParam[];
  bodySchema?: Record<string, unknown>;
  bodyExample?: Record<string, unknown>;
  xorBodyGroups?: string[][];
}

export interface PrizloManifest {
  schemaVersion: '1.0.0';
  generatedAt: string;
  framework: FrameworkKind;
  manifestSha256: string;
  stageBasePath: string;
  endpoints: PrizloEndpoint[];
}

export interface PrizloScanner {
  id: string;
  detect(files: VirtualFileMap): boolean;
  scan(files: VirtualFileMap): PrizloEndpoint[];
}

export interface ScanOptions {
  framework?: 'auto' | 'express' | 'nextjs' | 'fastapi' | 'mixed';
  stageBasePath?: string;
  generatedAt?: string;
  extraScanners?: PrizloScanner[];
}

export interface PrizloOverrideEntry {
  ignore?: boolean;
  summary?: string;
  module?: string;
  requiresAuth?: boolean;
  allowMcpMutation?: boolean;
}

export type PrizloOverridesFile = Record<string, PrizloOverrideEntry>;
