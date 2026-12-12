import React from 'react';
import { dejadoInvalido } from '../utils/dejadoCaja';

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

/** Al cerrar: cuánto queda en la gaveta para el próximo turno; el resto va a la caja fuerte. Vacío = todo lo contado. */
export const DejarEnCaja: React.FC<{
  contado: number | null;
  dejar: string;
  alCambiar: (valor: string) => void;
}> = ({ contado, dejar, alCambiar }) => {
  const invalido = dejadoInvalido(contado, dejar);
  const aCajaFuerte = dejar !== '' && contado !== null && !invalido ? contado - Number(dejar) : 0;

  return (
    <div className="cajapos-cuadre">
      <label className="cajapos-cuadre-caja is-entrada">
        <span>Dejar en caja para el próximo turno</span>
        <input
          type="number"
          min="0"
          step="any"
          className="num"
          value={dejar}
          onChange={(e) => alCambiar(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
          }}
          placeholder={contado === null ? 'Todo lo contado' : `₡${contado.toLocaleString('es-CR')}`}
          aria-describedby="cajapos-a-caja-fuerte"
        />
      </label>
      <div id="cajapos-a-caja-fuerte" className={`cajapos-cuadre-caja${invalido ? ' is-error' : ''}`} role="status">
        <span>{invalido ? 'Es más de lo contado' : 'A caja fuerte'}</span>
        <b className="num">₡{aCajaFuerte.toLocaleString('es-CR')}</b>
      </div>
    </div>
  );
};
