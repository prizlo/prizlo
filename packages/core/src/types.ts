export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export type FrameworkKind = 'express' | 'nextjs' | 'fastapi' | 'mixed';

export type VirtualFileMap = Record<string, string>;

export interface PeekoParam {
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

export interface PeekoEndpoint {
  id: string;
  module: string;
  summary: string;
  method: HttpMethod;
  path: string;
  requiresAuth: boolean;
  allowMcpMutation: boolean;
  sourceFile: string;
  params: PeekoParam[];
  bodySchema?: Record<string, unknown>;
  bodyExample?: Record<string, unknown>;
  xorBodyGroups?: string[][];
}

export interface PeekoManifest {
  schemaVersion: '1.0.0';
  generatedAt: string;
  framework: FrameworkKind;
  manifestSha256: string;
  stageBasePath: string;
  endpoints: PeekoEndpoint[];
}

export interface PeekoScanner {
  id: string;
  detect(files: VirtualFileMap): boolean;
  scan(files: VirtualFileMap): PeekoEndpoint[];
}

export interface ScanOptions {
  framework?: 'auto' | 'express' | 'nextjs' | 'fastapi' | 'mixed';
  stageBasePath?: string;
  generatedAt?: string;
  extraScanners?: PeekoScanner[];
}

export interface PeekoOverrideEntry {
  ignore?: boolean;
  summary?: string;
  module?: string;
  requiresAuth?: boolean;
  allowMcpMutation?: boolean;
}

export type PeekoOverridesFile = Record<string, PeekoOverrideEntry>;
