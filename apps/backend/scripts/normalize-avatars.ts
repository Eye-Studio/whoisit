import { readdir, rename, stat, unlink } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
const sharp = require('sharp') as typeof import('sharp').default;

async function main() {
  const avatarDirectory = resolve(process.env.PUBLIC_UPLOAD_DIR || resolve(process.cwd(), '../../pub'), 'avatars');
  const files = await readdir(avatarDirectory).catch(() => [] as string[]);
  let normalized = 0;

  for (const filename of files) {
    const extension = extname(filename).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(extension)) continue;
    const source = resolve(avatarDirectory, filename);
    if (!(await stat(source)).isFile()) continue;
    const metadata = await sharp(source).metadata().catch(() => null);
    if (!metadata?.width || !metadata.height || (metadata.width <= 256 && metadata.height <= 256)) continue;

    const temporary = `${source}.normalized-${process.pid}`;
    let pipeline = sharp(source).rotate().resize(256, 256, { fit: 'inside', withoutEnlargement: true });
    if (extension === '.png') pipeline = pipeline.png({ compressionLevel: 9 });
    else if (extension === '.webp') pipeline = pipeline.webp({ quality: 84, effort: 4 });
    else pipeline = pipeline.jpeg({ quality: 84, mozjpeg: true });
    await pipeline.toFile(temporary);
    await rename(temporary, source).catch(async (error) => {
      await unlink(temporary).catch(() => undefined);
      throw error;
    });
    normalized += 1;
  }

  console.log(`Normalized ${normalized} avatar(s) in ${avatarDirectory}`);
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
