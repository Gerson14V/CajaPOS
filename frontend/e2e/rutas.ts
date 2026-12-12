import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Carpetas de las pruebas punta a punta (todo lo generado queda en e2e/.tmp, fuera de git). */
export const E2E = path.dirname(fileURLToPath(import.meta.url));
export const TMP = path.join(E2E, '.tmp');
export const BASE = path.join(TMP, 'e2e.sqlite');
/** storage de Laravel solo para las pruebas: logs, tareas CSV y logos no tocan los de desarrollo. */
export const STORAGE = path.join(TMP, 'storage');
