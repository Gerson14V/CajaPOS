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
  avisos?: string[];
}

interface Resumen {
  crear: number;
  actualizar: number;
  sin_cambios: number;
  errores: number;
}

type Asignacion = Record<string, number | null>;

interface Deteccion {
  codificacion: string;
  separador: string;
  encabezado: boolean;
  formato: 'cajapos' | 'panpos' | null;
  total_filas: number;
  columnas: { indice: number; titulo: string; muestra: string[] }[];
  asignacion: Asignacion;
}

interface Tarea {
  accion: 'exportar' | 'analizar' | 'aplicar';
  estado: 'en_proceso' | 'listo' | 'error';
  inicio?: string;
  error?: string;
  resultado?: {
    ruta?: string;
    filas?: FilaAnalisis[];
    departamentos_nuevos?: string[] | number;
    resumen?: Resumen;
    requiere_asignacion?: boolean;
    con_avisos?: number;
    deteccion?: Deteccion;
    crear?: number;
    actualizar?: number;
    omitidos?: number;
    respaldo?: string;
    respaldo_error?: string;
  };
}

// Campos de CajaPOS en el orden del paso "Asignar columnas"; los obligatorios llevan *
const CAMPOS: { id: string; nombre: string; obligatorio?: boolean; siFalta?: string }[] = [
  { id: 'codigo_barras', nombre: 'Código de barras', obligatorio: true },
  { id: 'nombre', nombre: 'Nombre', obligatorio: true },
  { id: 'precio_venta', nombre: 'Precio de venta', obligatorio: true },
  { id: 'precio_compra', nombre: 'Costo', siFalta: '0 (o el que ya tiene)' },
  { id: 'departamento', nombre: 'Departamento', siFalta: 'General (o el que ya tiene)' },
  { id: 'stock_actual', nombre: 'Existencias', siFalta: '0; solo en productos nuevos' },
  { id: 'stock_minimo', nombre: 'Existencia mínima', siFalta: '0' },
  { id: 'controlar_stock', nombre: 'Controlar existencias (sí/no)', siFalta: 'sí, si el archivo trae existencias' },
  { id: 'mostrar_boton_rapido', nombre: 'Botón rápido (sí/no)', siFalta: 'no' },
  { id: 'activo', nombre: 'Activo (sí/no)', siFalta: 'sí' },
];

const FILAS_VISIBLES = 200;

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

/** Paso "Asignar columnas": qué columna del archivo es cada campo de CajaPOS. */
const AsignarColumnas: React.FC<{
  deteccion: Deteccion;
  ocupado: boolean;
  pendiente: boolean;
  alCambiar: () => void;
  alRevisar: (encabezado: boolean, asignacion: Asignacion) => void;
}> = ({ deteccion, ocupado, pendiente, alCambiar, alRevisar }) => {
  const [encabezado, setEncabezado] = useState(deteccion.encabezado);
  const [asignacion, setAsignacion] = useState<Asignacion>(deteccion.asignacion);
  const faltan = CAMPOS.filter((c) => c.obligatorio && asignacion[c.id] == null);
  const usadas = Object.values(asignacion).filter((v): v is number => v != null);
  const repetidas = usadas.length !== new Set(usadas).size;

  const elegir = (campo: string, valor: string) => {
    setAsignacion((a) => ({ ...a, [campo]: valor === '' ? null : Number(valor) }));
    alCambiar();
  };

  return (
    <section className="cajapos-csv-vista mt-3" aria-label="Asignar columnas">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
        <h6 className="fw-bold mb-0 me-2">Asignar columnas</h6>
        {deteccion.formato && (
          <span className="cajapos-pastilla is-abierta">Formato de {deteccion.formato === 'cajapos' ? 'CajaPOS' : 'PanPOS'} reconocido</span>
        )}
      </div>
      <p className="small text-muted mb-2">
        {deteccion.total_filas.toLocaleString('es-CR')} filas · separado por {deteccion.separador} · {deteccion.codificacion}. Elija qué columna del
        archivo corresponde a cada dato; los marcados con * son obligatorios.
      </p>
      <div className="form-check mb-2">
        <input
          className="form-check-input"
          type="checkbox"
          id="csv-encabezado"
          checked={encabezado}
          disabled={ocupado}
          onChange={(e) => {
            setEncabezado(e.target.checked);
            alCambiar();
          }}
        />
        <label className="form-check-label small" htmlFor="csv-encabezado">La primera fila tiene los títulos de las columnas</label>
      </div>
      <div className="cajapos-lista">
        <table className="table table-sm align-middle mb-0">
          <thead>
            <tr>
              <th>Dato de CajaPOS</th>
              <th>Columna del archivo</th>
              <th>Ejemplo</th>
            </tr>
          </thead>
          <tbody>
            {CAMPOS.map((campo) => {
              const columna = asignacion[campo.id] != null ? deteccion.columnas[asignacion[campo.id] as number] : undefined;
              return (
                <tr key={campo.id}>
                  <td className="fw-semibold">
                    <label htmlFor={`csv-col-${campo.id}`}>{campo.nombre}{campo.obligatorio && ' *'}</label>
                  </td>
                  <td>
                    <select
                      id={`csv-col-${campo.id}`}
                      className="form-select form-select-sm"
                      value={asignacion[campo.id] ?? ''}
                      disabled={ocupado}
                      onChange={(e) => elegir(campo.id, e.target.value)}
                    >
                      <option value="">{campo.obligatorio ? 'Elija una columna…' : 'No usar'}</option>
                      {deteccion.columnas.map((c) => (
                        <option key={c.indice} value={c.indice}>{c.titulo}</option>
                      ))}
                    </select>
                  </td>
                  <td className="small text-muted text-break">
                    {columna ? columna.muestra.filter(Boolean).join(' · ') || '(vacía)' : campo.siFalta ? `Si no se usa: ${campo.siFalta}` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="d-flex flex-wrap justify-content-end align-items-center gap-2 mt-2">
        {(faltan.length > 0 || repetidas) && (
          <span className="small text-danger fw-semibold me-auto" role="alert">
            {faltan.length > 0 ? `Falta elegir: ${faltan.map((c) => c.nombre).join(', ')}.` : 'Una misma columna está elegida para dos datos.'}
          </span>
        )}
        <BotonAccion
          type="button"
          className={`btn ${pendiente ? 'btn-primary' : 'btn-outline-primary'}`}
          cargando={ocupado}
          textoCargando="Revisando..."
          disabled={faltan.length > 0 || repetidas}
          onClick={() => alRevisar(encabezado, asignacion)}
        >
          <i className="bi bi-search me-2" />Revisar con estas columnas
        </BotonAccion>
      </div>
    </section>
  );
};

/** Configuración › Productos CSV: exportar el catálogo e importarlo con vista previa. */
export const ProductosCsv: React.FC = () => {
  const { recargarCatalogos } = usePos();
  const [tarea, setTarea] = useState<Tarea | null>(null);
  const [ocupado, setOcupado] = useState<Tarea['accion'] | null>(null);
  const [error, setError] = useState('');
  // La asignación se cambió después del último análisis: hay que revisar de nuevo antes de aplicar
  const [asignacionCambiada, setAsignacionCambiada] = useState(false);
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
      setAsignacionCambiada(false);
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

  const resultado = tarea?.accion === 'analizar' && tarea.estado === 'listo' ? tarea.resultado : undefined;
  const deteccion = resultado?.deteccion;
  const vistaPrevia = resultado && !resultado.requiere_asignacion ? resultado : null;
  const resumen = vistaPrevia?.resumen;
  const departamentosNuevos = Array.isArray(vistaPrevia?.departamentos_nuevos) ? vistaPrevia.departamentos_nuevos : [];
  const filasMostradas = (vistaPrevia?.filas ?? [])
    .filter((f) => f.accion !== 'sin_cambios' || (f.avisos?.length ?? 0) > 0)
    .sort((a, b) => Number(b.accion === 'error') - Number(a.accion === 'error') || a.linea - b.linea);
  const aplicado = tarea?.accion === 'aplicar' && tarea.estado === 'listo' ? tarea.resultado : undefined;

  const revisar = (encabezado: boolean, asignacion: Asignacion) =>
    ejecutar('analizar', () => api.post('/productos-csv/analizar', { encabezado, asignacion }));

  return (
    <div>
      <h5 className="fw-bold mb-1"><i className="bi bi-filetype-csv me-1" />Productos CSV</h5>
      <p className="text-muted small mb-3">
        Sirve el archivo que exporta CajaPOS y también el de otro sistema o una hoja de Excel guardada como CSV (separado por punto y coma,
        coma o tabulación).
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
      {aplicado && (
        <div className="alert alert-success py-2 small fw-semibold" role="status">
          Importación aplicada: {aplicado.crear ?? 0} productos nuevos, {aplicado.actualizar ?? 0} actualizados, {aplicado.omitidos ?? 0} sin
          cambios (omitidos) y {typeof aplicado.departamentos_nuevos === 'number' ? aplicado.departamentos_nuevos : 0} departamentos nuevos.
          {aplicado.respaldo && <span className="d-block fw-normal">Antes se respaldó la base de datos ({aplicado.respaldo}).</span>}
        </div>
      )}
      {aplicado?.respaldo_error && (
        <div className="alert alert-warning py-2 small fw-semibold" role="alert">
          No se pudo respaldar la base antes de importar: {aplicado.respaldo_error}. Haga un respaldo manual en Respaldos.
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
          <p className="small text-muted mb-3">
            Actualiza por código de barras y crea los departamentos que falten. Las existencias del archivo solo se usan en productos nuevos.
            Antes de guardar verá una vista previa y se respalda la base de datos.
          </p>
          <label className={`btn btn-outline-primary mb-0${ocupado !== null ? ' disabled' : ''}`}>
            {ocupado === 'analizar' ? (
              <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Revisando archivo...</>
            ) : (
              <><i className="bi bi-upload me-2" />Elegir archivo CSV</>
            )}
            <input type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={elegirArchivo} disabled={ocupado !== null} />
          </label>
        </section>
      </div>

      {deteccion && (
        <AsignarColumnas
          // Un análisis nuevo (otro archivo u otra asignación) reinicia lo elegido
          key={`${tarea?.inicio ?? ''}`}
          deteccion={deteccion}
          ocupado={ocupado !== null}
          pendiente={!vistaPrevia || asignacionCambiada}
          alCambiar={() => setAsignacionCambiada(true)}
          alRevisar={revisar}
        />
      )}

      {vistaPrevia && resumen && (
        <section className="cajapos-csv-vista mt-3" aria-label="Vista previa de la importación">
          <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
            <h6 className="fw-bold mb-0 me-2">Vista previa</h6>
            <span className="cajapos-pastilla is-abierta">{resumen.crear} nuevos</span>
            <span className="cajapos-pastilla">{resumen.actualizar} cambian</span>
            <span className="cajapos-pastilla">{resumen.sin_cambios} sin cambios</span>
            {resumen.errores > 0 && <span className="cajapos-pastilla is-peligro">{resumen.errores} con errores</span>}
            {(vistaPrevia.con_avisos ?? 0) > 0 && <span className="cajapos-pastilla is-alerta">{vistaPrevia.con_avisos} con avisos</span>}
          </div>
          {departamentosNuevos.length > 0 && (
            <p className="small mb-2">
              Se crearán los departamentos: <b>{departamentosNuevos.join(', ')}</b>
            </p>
          )}

          {filasMostradas.length > 0 ? (
            <div className="cajapos-lista cajapos-csv-tabla">
              <table className="table table-sm align-middle mb-0">
                <thead>
                  <tr>
                    <th className="text-end">Fila</th>
                    <th>Código</th>
                    <th>Nombre</th>
                    <th>Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {filasMostradas.slice(0, FILAS_VISIBLES).map((f) => (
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
                        {f.accion !== 'error' &&
                          f.avisos?.map((aviso) => (
                            <div key={aviso} className="text-muted">
                              <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />{aviso}
                            </div>
                          ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filasMostradas.length > FILAS_VISIBLES && (
                <p className="small text-muted p-2 mb-0">
                  Y {(filasMostradas.length - FILAS_VISIBLES).toLocaleString('es-CR')} filas más{resumen.errores > 0 ? ' (los errores aparecen primero)' : ''}.
                </p>
              )}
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
              textoCargando="Respaldando y aplicando..."
              disabled={resumen.errores > 0 || resumen.crear + resumen.actualizar === 0 || asignacionCambiada || ocupado !== null}
              title={
                asignacionCambiada
                  ? 'Cambió las columnas: revise de nuevo antes de aplicar'
                  : resumen.errores > 0
                  ? 'Corrija las filas con errores y vuelva a elegir el archivo'
                  : undefined
              }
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
