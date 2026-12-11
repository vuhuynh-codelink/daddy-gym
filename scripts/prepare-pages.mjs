import { access, writeFile } from 'node:fs/promises';

const [url, key] = [process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY];
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url ?? '') ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? '')) {
  process.exitCode = 1;
  console.error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY to the public Supabase project configuration.');
} else {
  const files = ['index.html', 'app.js', 'gym-cloud.mjs', 'model.mjs', 'food-form.mjs', 'style.css'];
  await Promise.all(files.map(file => access(new URL('../dist/'+file, import.meta.url))));
  await writeFile(new URL('../dist/gym-config.mjs', import.meta.url),
    'export const projectUrl = '+JSON.stringify(url)+';\n'+
    'export const publishableKey = '+JSON.stringify(key)+';\n');
}
