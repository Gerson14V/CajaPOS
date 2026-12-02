import React from 'react';

/** Cuadre de gaveta al cerrar turno: esperado contra contado y la diferencia al momento. */
export const CuadreCaja: React.FC<{
  esperado: number | null;
  contado: string;
  alCambiar: (valor: string) => void;
}> = ({ esperado, contado, alCambiar }) => {
  const diferencia = contado !== '' && esperado !== null ? Number(contado) - esperado : null;

  return (
    <>
      <div className="cajapos-cuadre">
        <div className="cajapos-cuadre-caja">
          <span>Debería haber en la gaveta</span>
          <b className="num">{esperado === null ? 'Consultando...' : `₡${esperado.toLocaleString('es-CR')}`}</b>
        </div>
        <label className="cajapos-cuadre-caja is-entrada">
          <span>Efectivo contado</span>
          <input
            type="number"
            min="0"
            step="any"
            className="num"
            value={contado}
            onChange={(e) => alCambiar(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
            }}
            placeholder="₡0"
            autoFocus
            required
          />
        </label>
      </div>
      {diferencia !== null && (
        <div
          className={`cajapos-diferencia ${diferencia === 0 ? 'is-cuadra' : diferencia > 0 ? 'is-sobra' : 'is-falta'}`}
          role="status"
        >
          <span>
            <i className={`bi ${diferencia === 0 ? 'bi-check-circle' : 'bi-exclamation-triangle'} me-2`} aria-hidden="true" />
            {diferencia === 0 ? 'La caja cuadra' : diferencia > 0 ? 'Sobran' : 'Faltan'}
          </span>
          {diferencia !== 0 && <b className="num">₡{Math.abs(diferencia).toLocaleString('es-CR')}</b>}
        </div>
      )}
    </>
  );
};
