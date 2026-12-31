import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const HOPPSCOTCH_IMAGE_REPO = 'hoppscotch/hoppscotch-frontend';
export const DEFAULT_HOPPSCOTCH_TAG = process.env.HOPPSCOTCH_IMAGE_TAG || '2026.11.1';
const MAX_CF_ASSET_BYTES = 25 * 1024 * 1024;

interface ImageHistoryEntry {
  empty_layer?: boolean;
  created_by?: string;
}

interface ImageConfig {
  history?: ImageHistoryEntry[];
}

interface ManifestDescriptor {
  digest: string;
  mediaType: string;
  platform?: { os?: string; architecture?: string };
}

interface RegistryManifest {
  manifests?: ManifestDescriptor[];
  config?: { digest: string };
  layers?: Array<{ digest: string }>;
}

async function fetchJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return (await res.json()) as T;
}

export function findSelfhostWebLayerIndex(imageConfig: ImageConfig): number {
  const nonEmpty = (imageConfig.history ?? []).filter((h) => !h.empty_layer);
  const idx = nonEmpty.findIndex((h) => {
    const cmd = String(h.created_by ?? '');
    return /hoppscotch-selfhost-web\/dist/i.test(cmd) && /\/site\/selfhost-web/i.test(cmd);
  });
  if (idx === -1) {
    throw new Error('Could not locate /site/selfhost-web static layer in Hoppscotch image');
  }
  return idx;
}

export function assertCloudflareAssetLimits(dir: string): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      assertCloudflareAssetLimits(full);
    } else if (entry.isFile()) {
      const size = fs.statSync(full).size;
      if (size >= MAX_CF_ASSET_BYTES) {
        throw new Error(
          `Asset ${full} (${(size / 1024 / 1024).toFixed(2)} MiB) exceeds Cloudflare 25 MiB limit`,
        );
      }
    }
  }
}

export async function ensureHoppscotchStaticUi(
  cacheRoot: string,
  tag = DEFAULT_HOPPSCOTCH_TAG,
): Promise<string> {
  const cacheDir = path.join(cacheRoot, tag);
  if (fs.existsSync(path.join(cacheDir, 'index.html'))) {
    return cacheDir;
  }

  const tokenData = await fetchJson<{ token: string }>(
    `https://auth.docker.io/token?service=registry.docker.io&scope=repository:${HOPPSCOTCH_IMAGE_REPO}:pull`,
  );
  const authHeaders = { Authorization: `Bearer ${tokenData.token}` };

  const indexManifest = await fetchJson<RegistryManifest>(
    `https://registry-1.docker.io/v2/${HOPPSCOTCH_IMAGE_REPO}/manifests/${encodeURIComponent(tag)}`,
    {
      ...authHeaders,
      Accept: [
        'application/vnd.oci.image.index.v1+json',
        'application/vnd.docker.distribution.manifest.list.v2+json',
        'application/vnd.docker.distribution.manifest.v2+json',
      ].join(', '),
    },
  );

  let platformManifest = indexManifest;
  if (Array.isArray(indexManifest.manifests) && indexManifest.manifests.length > 0) {
    const chosen =
      indexManifest.manifests.find(
        (m) => m.platform?.os === 'linux' && m.platform?.architecture === 'amd64',
      ) ?? indexManifest.manifests[0];
    platformManifest = await fetchJson<RegistryManifest>(
      `https://registry-1.docker.io/v2/${HOPPSCOTCH_IMAGE_REPO}/manifests/${chosen.digest}`,
      { ...authHeaders, Accept: chosen.mediaType },
    );
  }

  const configDigest = platformManifest.config?.digest;
  if (!configDigest) throw new Error('Missing config digest in Hoppscotch manifest');

  const imageConfig = await fetchJson<ImageConfig>(
    `https://registry-1.docker.io/v2/${HOPPSCOTCH_IMAGE_REPO}/blobs/${configDigest}`,
    authHeaders,
  );
  const layerIdx = findSelfhostWebLayerIndex(imageConfig);
  const layer = platformManifest.layers?.[layerIdx];
  if (!layer?.digest) throw new Error(`Missing layer ${layerIdx} in Hoppscotch manifest`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prizlo-hopp-'));
  const tarPath = path.join(tmpDir, 'layer.tar.gz');
  const extractDir = path.join(tmpDir, 'extract');
  fs.mkdirSync(extractDir, { recursive: true });

  try {
    const blobRes = await fetch(
      `https://registry-1.docker.io/v2/${HOPPSCOTCH_IMAGE_REPO}/blobs/${layer.digest}`,
      { headers: authHeaders },
    );
    if (!blobRes.ok || !blobRes.body) {
      throw new Error(`HTTP ${blobRes.status} downloading Hoppscotch layer`);
    }
    await pipeline(
      Readable.fromWeb(blobRes.body as Parameters<typeof Readable.fromWeb>[0]),
      fs.createWriteStream(tarPath),
    );
    execFileSync('tar', ['-xzf', tarPath, '-C', extractDir], { stdio: 'inherit' });

    const extractedSite = path.join(extractDir, 'site', 'selfhost-web');
    if (!fs.existsSync(path.join(extractedSite, 'index.html'))) {
      throw new Error('Extracted Hoppscotch layer missing site/selfhost-web/index.html');
    }
    fs.rmSync(cacheDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(cacheDir), { recursive: true });
    fs.cpSync(extractedSite, cacheDir, {
      recursive: true,
      filter: (src) => {
        const base = path.basename(src);
        return !base.endsWith('.map') && base !== 'CNAME';
      },
    });
    assertCloudflareAssetLimits(cacheDir);
    return cacheDir;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
