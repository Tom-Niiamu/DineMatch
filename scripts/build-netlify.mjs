import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = path.join(projectRoot, 'dist');

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });

for (const file of [
  'index.html',
  'dinematch-live.html',
  'style.css',
  'leaflet.min.css',
  'leaflet.min.js',
  'script.js',
  'image-credits.html'
]) {
  await cp(path.join(projectRoot, file), path.join(outputDirectory, file));
}

for (const directory of ['assets', 'js']) {
  await cp(path.join(projectRoot, directory), path.join(outputDirectory, directory), {
    recursive: true
  });
}

const dataDirectory = path.join(outputDirectory, 'data');
await mkdir(dataDirectory, { recursive: true });

for (const file of [
  'food-categories.json',
  'image-attributions.json',
  'locations.json',
  'restaurants.json'
]) {
  await cp(path.join(projectRoot, 'data', file), path.join(dataDirectory, file));
}
