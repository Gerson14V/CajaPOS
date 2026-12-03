import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, mensajeError } from '../api/client';
import { usePos } from '../context/PosContext';
import { BotonAccion } from './BotonAccion';

type Valor = string | number | boolean;

interface FilaAnalisis {
  linea: number;
  codigo_barras: string;
  nombre: string;
  accion: 'crear' | 'actualizar' | 'sin_cambios' | 'error';
  cambios: Record<string, { antes: Valor; despues: Valor }>;
  errores: string[];
}

interface Resumen {
  crear: number;
  actualizar: number;
  sin_cambios: number;
  errores: number;
}

interface Tarea {
  accion: 'exportar' | 'analizar' | 'aplicar';
  estado: 'en_proceso' | 'listo' | 'error';
  error?: string;
  resultado?: {
    ruta?: string;
    filas?: FilaAnalisis[];
    departamentos_nuevos?: string[];
    resumen?: Resumen;
    crear?: number;
    actualizar?: number;
  };
}

const formatear = (v: Valor) => (typeof v === 'boolean' ? (v ? 'sí' : 'no') : typeof v === 'number' ? v.toLocaleString('es-CR') : v || '—');

// Las tareas corren en un proceso aparte del servidor: se consulta su estado hasta que terminen
const esperarTarea = async (estaActivo: () => boolean): Promise<Tarea | null> => {
  for (let intento = 0; intento < 120; intento++) {
    if (!estaActivo()) return null;
    const res = await api.get('/productos-csv/tarea');
    if (!estaActivo()) return null;
    const tarea: Tarea | null = res.data.tarea;
    if (!tarea || tarea.estado !== 'en_proceso') return tarea;
    await new Promise((r) => window.setTimeout(r, 700));
  }
  throw new Error('La tarea está tardando demasiado. Revise más tarde.');
};

/** Configuración › Productos CSV: exportar el catálogo e importarlo con vista previa. */
export const ProductosCsv: React.FC = () => {
  const { recargarCatalogos } = usePos();
  const [tarea, setTarea] = useState<Tarea | null>(null);
  const [ocupado, setOcupado] = useState<Tarea['accion'] | null>(null);
  const [error, setError] = useState('');
  const montadoRef = useRef(true);

  useEffect(() => {
    montadoRef.current = true;
    return () => {
      montadoRef.current = false;
    };
  }, []);

  const ejecutar = useCallback(
    async (accion: Tarea['accion'], peticion: () => Promise<unknown>) => {
      setError('');
      setOcupado(accion);
      try {
        await peticion();
        const final = await esperarTarea(() => montadoRef.current);
        if (!montadoRef.current) return;
        setTarea(final);
        if (final?.accion === 'aplicar' && final.estado === 'listo') {
          await recargarCatalogos(); // la caja usa el catálogo en memoria
        }
      } catch (err) {
        if (montadoRef.current) {
          setError(mensajeError(err, 'No se pudo completar la tarea.'));
        }
      } finally {
        if (montadoRef.current) {
          setOcupado(null);
        }
      }
    },
    [recargarCatalogos]
  );

  // Al entrar: retomar una tarea que siga en curso (p. ej. si se cambió de sección mientras corría)
  useEffect(() => {
    let activo = true;
    api
      .get('/productos-csv/tarea')
      .then(async (res) => {
        const t: Tarea | null = res.data.tarea;
        if (!activo || !t) return;
        if (t.estado === 'en_proceso') {
          setOcupado(t.accion);
          const final = await esperarTarea(() => activo);
          if (!activo) return;
          setTarea(final);
          if (final?.accion === 'aplicar' && final.estado === 'listo') {
            await recargarCatalogos();
          }
          if (activo) setOcupado(null);
        }
      })
      .catch(() => {
        if (activo) setOcupado(null);
      });
    return () => {
      activo = false;
    };
  }, [recargarCatalogos]);

  const elegirArchivo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo) return;
    const datos = new FormData();
    datos.append('archivo', archivo);
    // Sin este encabezado axios convertiría el FormData a JSON y el archivo no llegaría
    ejecutar('analizar', () => api.post('/productos-csv/subir', datos, { headers: { 'Content-Type': 'multipart/form-data' } }));
  };

  const vistaPrevia = tarea?.accion === 'analizar' && tarea.estado === 'listo' ? tarea.resultado : null;
  const resumen = vistaPrevia?.resumen;
  const filasMostradas = (vistaPrevia?.filas ?? [])
    .filter((f) => f.accion !== 'sin_cambios')
    .sort((a, b) => Number(b.accion === 'error') - Number(a.accion === 'error') || a.linea - b.linea);

  return (
    <div>
      <h5 className="fw-bold mb-1"><i className="bi bi-filetype-csv me-1" />Productos CSV</h5>
      <p className="text-muted small mb-3">
        Formato: UTF-8, separado por punto y coma, con las columnas del archivo exportado. Ábralo y guárdelo en Excel como “CSV UTF-8”.
      </p>

      {error && <div className="alert alert-danger py-2 small fw-semibold" role="alert">{error}</div>}
      {tarea?.estado === 'error' && (
        <div className="alert alert-danger py-2 small fw-semibold" role="alert">{tarea.error}</div>
      )}
      {tarea?.accion === 'exportar' && tarea.estado === 'listo' && (
        <div className="alert alert-success py-2 small fw-semibold" role="status">
          Catálogo guardado en <span className="text-break">{tarea.resultado?.ruta}</span>
        </div>
      )}
      {tarea?.accion === 'aplicar' && tarea.estado === 'listo' && (
        <div className="alert alert-success py-2 small fw-semibold" role="status">
          Importación aplicada: {tarea.resultado?.crear ?? 0} productos nuevos y {tarea.resultado?.actualizar ?? 0} actualizados.
        </div>
      )}

      <div className="cajapos-csv-tarjetas">
        <section className="cajapos-csv-tarjeta">
          <h6 className="fw-bold mb-1">Exportar catálogo</h6>
          <p className="small text-muted mb-3">Todos los productos con precios y existencias, en la carpeta de reportes.</p>
          <BotonAccion
            type="button"
            className="btn btn-outline-primary"
            cargando={ocupado === 'exportar'}
            textoCargando="Exportando..."
            disabled={ocupado !== null}
            onClick={() => ejecutar('exportar', () => api.post('/productos-csv/exportar'))}
          >
            <i className="bi bi-download me-2" />Exportar productos
          </BotonAccion>
        </section>

        <section className="cajapos-csv-tarjeta">
          <h6 className="fw-bold mb-1">Importar</h6>
          <p className="small text-muted mb-3">Actualiza por código de barras y crea los departamentos que falten. Las existencias del archivo solo se usan en productos nuevos. Antes de guardar verá una vista previa.</p>
          <label className={`btn btn-outline-primary mb-0${ocupado !== null ? ' disabled' : ''}`}>
            {ocupado === 'analizar' ? (
              <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Revisando archivo...</>
            ) : (
              <><i className="bi bi-upload me-2" />Elegir archivo CSV</>
            )}
            <input type="file" accept=".csv,text/csv" hidden onChange={elegirArchivo} disabled={ocupado !== null} />
          </label>
        </section>
      </div>

      {vistaPrevia && resumen && (
        <section className="cajapos-csv-vista mt-3" aria-label="Vista previa de la importación">
          <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
            <h6 className="fw-bold mb-0 me-2">Vista previa</h6>
            <span className="cajapos-pastilla is-abierta">{resumen.crear} nuevos</span>
            <span className="cajapos-pastilla">{resumen.actualizar} cambian</span>
            <span className="cajapos-pastilla">{resumen.sin_cambios} sin cambios</span>
            {resumen.errores > 0 && <span className="cajapos-pastilla is-peligro">{resumen.errores} con errores</span>}
          </div>
          {(vistaPrevia.departamentos_nuevos?.length ?? 0) > 0 && (
            <p className="small mb-2">
              Se crearán los departamentos: <b>{vistaPrevia.departamentos_nuevos?.join(', ')}</b>
            </p>
          )}

          {filasMostradas.length > 0 ? (
            <div className="cajapos-lista cajapos-csv-tabla">
              <table className="table table-sm align-middle mb-0">
                <thead>
                  <tr>
                    <th className="text-end">Línea</th>
                    <th>Código</th>
                    <th>Nombre</th>
                    <th>Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {filasMostradas.map((f) => (
                    <tr key={f.linea}>
                      <td className="text-end num">{f.linea}</td>
                      <td className="num">{f.codigo_barras || '—'}</td>
                      <td>{f.nombre || '—'}</td>
                      <td className="small">
                        {f.accion === 'error' ? (
                          <span className="text-danger fw-semibold">{f.errores.join(' ')}</span>
                        ) : f.accion === 'crear' ? (
                          <span className="cajapos-pastilla is-abierta">Nuevo</span>
                        ) : (
                          Object.entries(f.cambios).map(([campo, c]) => (
                            <div key={campo}>
                              {campo}: {formatear(c.antes)} → <b>{formatear(c.despues)}</b>
                            </div>
                          ))
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="small text-muted">El archivo no trae cambios respecto al catálogo actual.</p>
          )}

          <div className="d-flex justify-content-end gap-2 mt-3">
            <button type="button" className="btn btn-outline-secondary" onClick={() => setTarea(null)} disabled={ocupado !== null}>
              Cancelar
            </button>
            <BotonAccion
              type="button"
              className="btn btn-primary"
              cargando={ocupado === 'aplicar'}
              textoCargando="Aplicando..."
              disabled={resumen.errores > 0 || resumen.crear + resumen.actualizar === 0 || ocupado !== null}
              title={resumen.errores > 0 ? 'Corrija las filas con errores y vuelva a elegir el archivo' : undefined}
              onClick={() => ejecutar('aplicar', () => api.post('/productos-csv/aplicar'))}
            >
              Aplicar cambios
            </BotonAccion>
          </div>
        </section>
      )}
    </div>
  );
};
