// Tema de color (global, se elige en Configuración) y modo claro/oscuro (de cada usuario).
// Los colores de cada tema viven en theme.css; aquí solo se elige cuál aplicar.

export const TEMAS = [
  { id: 'azul', nombre: 'Azul neutro' },
  { id: 'verde', nombre: 'Verde bosque' },
  { id: 'turquesa', nombre: 'Turquesa' },
  { id: 'morado', nombre: 'Morado' },
  { id: 'vino', nombre: 'Vino' },
  { id: 'terracota', nombre: 'Terracota' },
  { id: 'cafe', nombre: 'Café' },
  { id: 'grafito', nombre: 'Grafito' },
] as const;

export const TEMA_POR_DEFECTO = 'azul';
const CLAVE_TEMA = 'cajapos_tema';

/** Aplica el tema en <html> y lo recuerda para pintar el próximo arranque sin parpadeo. */
export const aplicarTema = (tema?: string | null): void => {
  const valido = TEMAS.some((t) => t.id === tema) ? (tema as string) : TEMA_POR_DEFECTO;
  document.documentElement.dataset.tema = valido;
  try {
    localStorage.setItem(CLAVE_TEMA, valido);
  } catch {
    // Sin localStorage el tema se aplica igual cuando llega la configuración
  }
};

/** Al iniciar, antes de consultar al servidor: usa el último tema aplicado. */
export const aplicarTemaGuardado = (): void => {
  let guardado: string | null = null;
  try {
    guardado = localStorage.getItem(CLAVE_TEMA);
  } catch {
    // Se usa el tema por defecto
  }
  aplicarTema(guardado);
};

export const aplicarModo = (modo?: 'light' | 'dark' | null): void => {
  document.documentElement.setAttribute('data-bs-theme', modo === 'dark' ? 'dark' : 'light');
};
