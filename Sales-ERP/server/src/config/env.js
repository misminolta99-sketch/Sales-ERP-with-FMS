// Reads and checks environment variables once, at start-up.
// If something required is missing the server refuses to start with a clear
// message, instead of failing later in a confusing way.
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(20, 'JWT_SECRET must be at least 20 characters'),
  // Only needed when the website runs on a DIFFERENT address than the API (e.g. local
  // development). On Render both are on the same address, so it can be left empty.
  CLIENT_URL: z.string().default('http://localhost:5173'),
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('\n❌ Invalid environment variables (check server/.env):');
  for (const issue of parsed.error.issues)
    console.error(`   - ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  // CLIENT_URL may hold several origins separated by commas
  // (e.g. "https://minolta.netlify.app,http://localhost:5173").
  clientOrigins: parsed.data.CLIENT_URL.split(',').map((s) => s.trim().replace(/\/$/, '')),
};
