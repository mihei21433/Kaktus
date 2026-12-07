import type { AuthService } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import type { Messenger } from './providers/index.js';
import type { FileStore } from './files.js';
import type { InstagramClient } from './instagram/client.js';
import type { Push } from './push.js';
import type { LookAnalyzer } from './makeover-ai.js';
import type { LookImager } from './makeover-image.js';

export type Deps = { db: Db; cfg: Config; auth: AuthService; messenger: Messenger; push: Push; files: FileStore; ig: InstagramClient; lookAi: LookAnalyzer | null; lookImager: LookImager | null };

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
}
