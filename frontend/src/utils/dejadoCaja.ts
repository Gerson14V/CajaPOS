/** Dejar más de lo contado (o un monto negativo) no se puede enviar. */
export const dejadoInvalido = (contado: number | null, dejar: string): boolean =>
  dejar !== '' && (contado === null || Number(dejar) < 0 || Number(dejar) > contado);

/** Campos del cierre para el servidor: sin "dejar en caja" se deja todo lo contado. */
export const datosDejado = (dejar: string): { efectivo_dejado_caja?: number } =>
  dejar === '' ? {} : { efectivo_dejado_caja: Number(dejar) };
