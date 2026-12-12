import { mergeConfig } from 'vite';
import base from '../vite.config.ts';

// Pruebas punta a punta: el build real (como en la caja) servido por `vite preview`,
// con /api enviado al backend de prueba (misma forma que en producción: mismo origen).
export default mergeConfig(base, {
  preview: {
    port: 4181,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8181' },
  },
});
