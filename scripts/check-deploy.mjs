// Última comprobación antes de publicar `dist`: que lleve el Client ID público
// y que NO lleve ninguna credencial privada.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from 'vite';

const env = loadEnv('production', process.cwd(), '');
const bundle = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => readFileSync(join(entry.parentPath, entry.name), 'utf8'))
  .join('\n');

const problems = [];
const publicId = env.VITE_WCL_PUBLIC_CLIENT_ID?.trim();
if (!publicId) problems.push('Falta VITE_WCL_PUBLIC_CLIENT_ID en .env.production: nadie podría iniciar sesión.');
else if (!bundle.includes(publicId)) problems.push('dist no lleva el Client ID público: vuelve a compilar.');

const secret = env.VITE_WCL_CLIENT_SECRET?.trim();
if (secret && bundle.includes(secret)) problems.push('dist contiene VITE_WCL_CLIENT_SECRET.');

if (problems.length) {
  console.error(`No se publica:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('dist listo para publicar.');
