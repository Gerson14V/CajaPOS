import React, { useState, useEffect, useRef, useCallback } from 'react';
import { usePos } from '../context/PosContext';
import { api, mensajeError } from '../api/client';
import { fechaLocalISO } from '../utils/fechaLocal';
import { Departamento } from '../types/models';
import type { ReportePeriodo } from '../types/reportes';

export const ModuloProveedores: React.FC = () => {
  const { departamentos, productos, usuario, recargarCatalogos } = usePos();
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [editando, setEditando] = useState<Departamento | null>(null);
  const [mensaje, setMensaje] = useState<{ tipo: 'success' | 'danger'; texto: string } | null>(null);
  const [guardandoProveedor, setGuardandoProveedor] = useState(false);

  const [desde, setDesde] = useState(() => fechaLocalISO());
  const [hasta, setHasta] = useState(() => fechaLocalISO());
  const [reporte, setReporte] = useState<ReportePeriodo | null>(null);
  const [proveedorSeleccionadoId, setProveedorSeleccionadoId] = useState<number | null>(null);
  const [rango, setRango] = useState<'hoy' | 'semana' | 'mes' | 'otro'>('hoy');
  const [administrando, setAdministrando] = useState(false);
  const consultaRef = useRef(0);

  const consultarVentasProveedores = useCallback(async (fechaDesde: string, fechaHasta: string) => {
    const idConsulta = ++consultaRef.current;
    try {
      const res = await api.get<ReportePeriodo>(`/reportes/ventas-periodo?desde=${fechaDesde}&hasta=${fechaHasta}`);
      if (idConsulta !== consultaRef.current) return;
      setReporte(res.data);
      const ranking = res.data.ranking_proveedores || [];
      if (ranking.length > 0) {
        setProveedorSeleccionadoId((prev) =>
          prev !== null && ranking.some((r) => r.id === prev) ? prev : ranking[0].id
        );
      }
    } catch (err) {
      if (idConsulta === consultaRef.current) {
        setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudo consultar el reporte de proveedores.') });
      }
    }
  }, []);

  useEffect(() => {
    const hoy = fechaLocalISO();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial del reporte desde el servidor
    void consultarVentasProveedores(hoy, hoy);
  }, [consultarVentasProveedores]);

  const aplicarRangoRapido = (tipo: 'hoy' | 'semana' | 'mes') => {
    const ahora = new Date();
    const fin = fechaLocalISO(ahora);
    let inicio = fin;

    if (tipo === 'semana') {
      const d = new Date(ahora);
      d.setDate(d.getDate() - 6);
      inicio = fechaLocalISO(d);
    } else if (tipo === 'mes') {
      const d = new Date(ahora.getFullYear(), ahora.getMonth(), 1);
      inicio = fechaLocalISO(d);
    }

    setRango(tipo);
    setDesde(inicio);
    setHasta(fin);
    consultarVentasProveedores(inicio, fin);
  };

  const eliminarProveedor = async (dep: Departamento) => {
    if (!window.confirm(`¿Está seguro de eliminar el proveedor "${dep.nombre}"?`)) return;
    try {
      await api.delete(`/departamentos/${dep.id}`);
      if (editando?.id === dep.id) {
        setEditando(null);
        setNombreNuevo('');
      }
      await recargarCatalogos();
      await consultarVentasProveedores(desde, hasta);
      setMensaje({ tipo: 'success', texto: `Proveedor "${dep.nombre}" eliminado correctamente.` });
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudo eliminar el proveedor.') });
    }
  };

  const guardarProveedor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardandoProveedor || !nombreNuevo.trim()) return;
    setGuardandoProveedor(true);
    try {
      if (editando) {
        await api.put(`/departamentos/${editando.id}`, { nombre: nombreNuevo.trim() });
        setMensaje({ tipo: 'success', texto: 'Proveedor actualizado correctamente.' });
      } else {
        await api.post('/departamentos', { nombre: nombreNuevo.trim() });
        setMensaje({ tipo: 'success', texto: 'Nuevo proveedor creado y disponible para asociar a productos.' });
      }
      setNombreNuevo('');
      setEditando(null);
      await recargarCatalogos();
      await consultarVentasProveedores(desde, hasta);
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'Ya existe un proveedor con ese nombre.') });
    } finally {
      setGuardandoProveedor(false);
    }
  };

  const rankingProveedores = reporte?.ranking_proveedores ?? [];
  const proveedorLider = rankingProveedores.length > 0 && rankingProveedores[0].unidades_vendidas > 0 ? rankingProveedores[0] : null;
  const proveedorDetalle = rankingProveedores.find((p) => p.id === proveedorSeleccionadoId) || rankingProveedores[0] || null;

  // La ganancia (costos del negocio) solo la ve el administrador
  const verGanancia = usuario?.rol === 'admin';
  const colones = (n: number) => `₡${n.toLocaleString('es-CR')}`;
  const totales = rankingProveedores.reduce(
    (acc, p) => ({ vendido: acc.vendido + p.total_ventas, ganancia: acc.ganancia + p.ganancia, unidades: acc.unidades + p.unidades_vendidas }),
    { vendido: 0, ganancia: 0, unidades: 0 }
  );

  return (
    <div className="cajapos-pagina">
      <div className="cajapos-pagina-barra">
        <h1>Proveedores</h1>
        <div className="cajapos-segmento" role="group" aria-label="Período">
          {([
            ['hoy', 'Hoy'],
            ['semana', '7 días'],
            ['mes', 'Este mes'],
          ] as const).map(([id, texto]) => (
            <button key={id} type="button" className={rango === id ? 'is-activo' : ''} aria-pressed={rango === id} onClick={() => aplicarRangoRapido(id)}>
              {texto}
            </button>
          ))}
        </div>
        <input
          type="date"
          className="form-control cajapos-pagina-fecha"
          aria-label="Desde"
          value={desde}
          onChange={(e) => {
            setDesde(e.target.value);
            setRango('otro');
          }}
        />
        <span className="text-muted">al</span>
        <input
          type="date"
          className="form-control cajapos-pagina-fecha"
          aria-label="Hasta"
          value={hasta}
          onChange={(e) => {
            setHasta(e.target.value);
            setRango('otro');
          }}
        />
        <button type="button" className="cajapos-funcion" onClick={() => consultarVentasProveedores(desde, hasta)}>
          <i className="bi bi-arrow-clockwise" aria-hidden="true" />Consultar
        </button>
        <button
          type="button"
          className={`cajapos-funcion ms-auto${administrando ? ' is-activo' : ''}`}
          aria-pressed={administrando}
          onClick={() => setAdministrando(!administrando)}
        >
          <i className="bi bi-gear" aria-hidden="true" />Administrar proveedores
        </button>
      </div>

      <div className="cajapos-pagina-cuerpo">
        <div className="cajapos-pagina-centro">
          {mensaje && (
            <div className={`alert alert-${mensaje.tipo} alert-dismissible py-2 mb-0`}>
              {mensaje.texto}
              <button type="button" className="btn-close py-2" onClick={() => setMensaje(null)} aria-label="Cerrar aviso" />
            </div>
          )}
          <div className={`cajapos-kpis${verGanancia ? '' : ' is-tres'}`}>
            <div><span>Vendido</span><b className="num">{colones(totales.vendido)}</b></div>
            {verGanancia && <div><span>Ganancia</span><b className="num">{colones(totales.ganancia)}</b></div>}
            <div><span>Unidades</span><b className="num">{totales.unidades.toLocaleString('es-CR')}</b></div>
            <div><span>Proveedor que más vende</span><b className="text-truncate">{proveedorLider?.departamento ?? 'Sin ventas'}</b></div>
          </div>
          <div className="cajapos-lista">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-dark">
                <tr>
                  <th style={{ width: '44px' }} />
                  <th>Proveedor</th>
                  <th className="text-end">Unidades</th>
                  <th className="text-end">Vendido</th>
                  {verGanancia && <th className="text-end">Ganancia</th>}
                  <th>Parte de las ventas</th>
                </tr>
              </thead>
              <tbody>
                {rankingProveedores.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center text-muted py-5">No hay ventas en este período.</td>
                  </tr>
                ) : (
                  rankingProveedores.map((d, idx) => (
                    <tr
                      key={d.id}
                      className={`cajapos-fila-elegible${!administrando && proveedorDetalle?.id === d.id ? ' is-elegida' : ''}`}
                      tabIndex={0}
                      onClick={() => {
                        setProveedorSeleccionadoId(d.id);
                        setAdministrando(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          setProveedorSeleccionadoId(d.id);
                          setAdministrando(false);
                        }
                      }}
                    >
                      <td className="text-muted fw-bold">{idx + 1}</td>
                      <td>
                        <div className="fw-bold">{d.departamento}</div>
                        <div className="cajapos-linea-detalle">{d.total_productos_catalogo} productos</div>
                      </td>
                      <td className="text-end">{d.unidades_vendidas.toLocaleString('es-CR')}</td>
                      <td className="text-end fw-bold">{colones(d.total_ventas)}</td>
                      {verGanancia && <td className="text-end">{colones(d.ganancia)}</td>}
                      <td>
                        <div className="cajapos-barrita" style={{ width: '160px' }}>
                          <i style={{ width: `${totales.vendido > 0 ? (d.total_ventas / totales.vendido) * 100 : 0}%` }} />
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <aside className="cajapos-panel" aria-label={administrando ? 'Administrar proveedores' : 'Productos del proveedor'}>
          {administrando ? (
            <>
              <div className="d-flex justify-content-between align-items-center">
                <h2 className="cajapos-panel-titulo">Administrar proveedores</h2>
                <button type="button" className="cajapos-quitar" onClick={() => setAdministrando(false)} aria-label="Cerrar">
                  <i className="bi bi-x-lg" />
                </button>
              </div>
              <form onSubmit={guardarProveedor} className="d-flex gap-2">
                <input
                  className="form-control"
                  placeholder={editando ? `Nuevo nombre para ${editando.nombre}` : 'Ej: Distribuidora Central'}
                  aria-label={editando ? 'Nuevo nombre del proveedor' : 'Nombre del proveedor nuevo'}
                  value={nombreNuevo}
                  onChange={(e) => setNombreNuevo(e.target.value)}
                  required
                />
                <button type="submit" className="btn btn-primary fw-bold text-nowrap" disabled={guardandoProveedor}>
                  {editando ? 'Renombrar' : 'Agregar'}
                </button>
                {editando && (
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    onClick={() => {
                      setEditando(null);
                      setNombreNuevo('');
                    }}
                  >
                    Cancelar
                  </button>
                )}
              </form>
              <div className="cajapos-movimientos">
                {departamentos.map((d) => (
                  <div key={d.id} className="cajapos-movimiento align-items-center">
                    <div>
                      <div className="fw-bold">{d.nombre}</div>
                      <div className="cajapos-linea-detalle">{productos.filter((p) => p.departamento_id === d.id).length} productos</div>
                    </div>
                    <div className="text-nowrap">
                      <button
                        type="button"
                        className="cajapos-quitar"
                        title="Renombrar"
                        aria-label={`Renombrar ${d.nombre}`}
                        onClick={() => {
                          setEditando(d);
                          setNombreNuevo(d.nombre);
                        }}
                      >
                        <i className="bi bi-pencil" />
                      </button>
                      <button type="button" className="cajapos-quitar" title="Eliminar" aria-label={`Eliminar ${d.nombre}`} onClick={() => eliminarProveedor(d)}>
                        <i className="bi bi-trash" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : !proveedorDetalle ? (
            <p className="text-muted m-auto text-center px-3">Elija un proveedor para ver sus productos más vendidos en el período.</p>
          ) : (
            <>
              <div>
                <h2 className="cajapos-panel-titulo">{proveedorDetalle.departamento}</h2>
                <div className="text-muted small">Productos del período, del más vendido al menos vendido</div>
              </div>
              <div className="cajapos-movimientos">
                {proveedorDetalle.productos.length === 0 ? (
                  <p className="text-muted small py-2">Este proveedor no tiene productos.</p>
                ) : (
                  proveedorDetalle.productos.map((prod) => (
                    <div key={prod.id} className="cajapos-movimiento">
                      <div className="min-w-0">
                        <div className="fw-bold text-truncate">{prod.nombre}</div>
                        <div className="cajapos-linea-detalle">
                          {prod.unidades_vendidas > 0 ? `${prod.unidades_vendidas.toLocaleString('es-CR')} unidades` : 'Sin ventas'}
                          {verGanancia && prod.unidades_vendidas > 0 && <span>Ganancia {colones(prod.ganancia)}</span>}
                        </div>
                      </div>
                      <b className={`num ${prod.unidades_vendidas > 0 ? '' : 'text-muted fw-normal'}`}>{colones(prod.total_ventas)}</b>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
};
