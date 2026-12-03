import React, { useState, useMemo, useEffect } from 'react';
import { usePos } from '../context/PosContext';
import { api, mensajeError } from '../api/client';
import { MovimientoInventario, Producto } from '../types/models';

export const ModuloProductosInventario: React.FC = () => {
  const { productos, departamentos, usuario, configuracion, recargarCatalogos } = usePos();
  // El catálogo trae solo departamento_id (más liviano): el nombre se busca aquí
  const nombreDepartamento = useMemo(() => new Map(departamentos.map((d) => [d.id, d.nombre])), [departamentos]);
  const [busqueda, setBusqueda] = useState('');
  const [filtroProveedor, setFiltroProveedor] = useState<string>('');
  const [filtroExistencia, setFiltroExistencia] = useState<'todos' | 'por_agotarse' | 'agotados'>('todos');
  const [formAbierto, setFormAbierto] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: 'success' | 'danger'; texto: string } | null>(null);

  const [editandoId, setEditandoId] = useState<number | null>(null);
  const [codigoBarras, setCodigoBarras] = useState('');
  const [nombre, setNombre] = useState('');
  const [departamentoId, setDepartamentoId] = useState<string>('');
  const [precioCompra, setPrecioCompra] = useState('0');
  const [precioVenta, setPrecioVenta] = useState('');
  const [controlarStock, setControlarStock] = useState(false);
  const [stockActual, setStockActual] = useState('0');
  const [botonRapido, setBotonRapido] = useState(false);
  const [guardandoProducto, setGuardandoProducto] = useState(false);

  const [prodAjuste, setProdAjuste] = useState<Producto | null>(null);
  const [tipoMov, setTipoMov] = useState<'entrada' | 'ajuste' | 'merma'>('entrada');
  const [cantMov, setCantMov] = useState('');
  const [motivoMov, setMotivoMov] = useState('');
  const [errorStockModal, setErrorStockModal] = useState<string | null>(null);
  const [guardandoStock, setGuardandoStock] = useState(false);

  const [modalKardex, setModalKardex] = useState(false);
  const [kardex, setKardex] = useState<MovimientoInventario[]>([]);
  const kardexHabilitado = (configuracion['habilitar_bitacora_kardex'] ?? '0') === '1';

  useEffect(() => {
    if (!prodAjuste && !modalKardex) return;
    const alPresionar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (prodAjuste && !guardandoStock) setProdAjuste(null);
      else if (modalKardex) setModalKardex(false);
    };
    window.addEventListener('keydown', alPresionar);
    return () => window.removeEventListener('keydown', alPresionar);
  }, [prodAjuste, modalKardex, guardandoStock]);

  const departamentoSeleccionado =
    departamentoId || (departamentos.length > 0 ? String(departamentos[0].id) : '');

  const pedirCodigoCorto = async () => {
    try {
      const res = await api.get('/productos/sugerir-codigo-corto');
      if (res.data.codigo_sugerido) {
        setCodigoBarras(res.data.codigo_sugerido);
        setControlarStock(false);
        setBotonRapido(true);
      } else {
        setMensaje({ tipo: 'danger', texto: 'Ya se utilizaron todos los códigos cortos del 01 al 99.' });
      }
    } catch {
      setMensaje({ tipo: 'danger', texto: 'No se pudo obtener un código corto del servidor.' });
    }
  };

  const guardarProducto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardandoProducto) return;
    if (!departamentoSeleccionado) {
      setMensaje({ tipo: 'danger', texto: 'Debe seleccionar un proveedor existente.' });
      return;
    }

    const payload = {
      departamento_id: Number(departamentoSeleccionado),
      codigo_barras: codigoBarras.trim(),
      nombre: nombre.trim(),
      precio_compra: Math.max(0, Number(precioCompra) || 0),
      precio_venta: Math.max(0, Number(precioVenta) || 0),
      controlar_stock: controlarStock,
      stock_actual: Math.max(0, Number(stockActual) || 0),
      mostrar_boton_rapido: botonRapido,
      usuario_id: usuario?.id,
      // El formulario no tiene mínimo: al editar se conserva el que ya tenía (p. ej. del CSV)
      ...(editandoId ? {} : { stock_minimo: 0 }),
    };

    setGuardandoProducto(true);
    try {
      if (editandoId) {
        await api.put(`/productos/${editandoId}`, payload);
        setMensaje({ tipo: 'success', texto: 'Producto actualizado correctamente.' });
      } else {
        await api.post('/productos', payload);
        setMensaje({ tipo: 'success', texto: 'Producto creado y asociado al proveedor.' });
      }
      limpiarFormulario();
      await recargarCatalogos();
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'Error al guardar el producto.') });
    } finally {
      setGuardandoProducto(false);
    }
  };

  const eliminarProducto = async (p: Producto) => {
    if (!window.confirm(`¿Está seguro de que desea eliminar el producto "${p.nombre}"?`)) return;
    try {
      await api.delete(`/productos/${p.id}`);
      if (editandoId === p.id) limpiarFormulario();
      await recargarCatalogos();
      setMensaje({ tipo: 'success', texto: `Producto "${p.nombre}" eliminado del catálogo.` });
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudo eliminar el producto.') });
    }
  };

  const cargarParaEditar = (p: Producto) => {
    setFormAbierto(true);
    setEditandoId(p.id);
    setCodigoBarras(p.codigo_barras);
    setNombre(p.nombre);
    setDepartamentoId(String(p.departamento_id));
    setPrecioCompra(String(Number(p.precio_compra)));
    setPrecioVenta(String(Number(p.precio_venta)));
    setControlarStock(p.controlar_stock);
    setStockActual(String(p.stock_actual));
    setBotonRapido(p.mostrar_boton_rapido);
  };

  const limpiarFormulario = () => {
    setFormAbierto(false);
    setEditandoId(null);
    setCodigoBarras('');
    setNombre('');
    setPrecioCompra('0');
    setPrecioVenta('');
    setControlarStock(false);
    setStockActual('0');
    setBotonRapido(false);
  };

  const registrarMovimientoStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardandoStock || !prodAjuste || !usuario) return;
    const cantidadNum = parseInt(cantMov, 10);
    if (isNaN(cantidadNum) || cantidadNum === 0) {
      setErrorStockModal('Digite una cantidad entera distinta de cero.');
      return;
    }
    setErrorStockModal(null);
    setGuardandoStock(true);
    try {
      await api.post(`/productos/${prodAjuste.id}/stock`, {
        usuario_id: usuario.id,
        tipo: tipoMov,
        cantidad: cantidadNum,
        motivo: motivoMov || 'Actualización de inventario',
      });
      setProdAjuste(null);
      setCantMov('');
      setMotivoMov('');
      setErrorStockModal(null);
      await recargarCatalogos();
      setMensaje({ tipo: 'success', texto: 'Existencia de inventario actualizada.' });
    } catch (err) {
      setErrorStockModal(mensajeError(err, 'No se pudo actualizar el inventario.'));
    } finally {
      setGuardandoStock(false);
    }
  };

  const abrirModalKardex = async () => {
    try {
      const res = await api.get('/inventario/movimientos');
      setKardex(res.data);
      setModalKardex(true);
    } catch {
      setMensaje({ tipo: 'danger', texto: 'No se pudo cargar la auditoría de stock.' });
    }
  };

  const abrirNuevo = () => {
    limpiarFormulario();
    setFormAbierto(true);
  };

  // Misma regla que los botones rápidos de Ventas: quedan 5 o menos (o el mínimo, si es mayor)
  const porAgotarse = (p: Producto) => p.controlar_stock && p.stock_actual > 0 && p.stock_actual <= Math.max(5, p.stock_minimo);
  const agotado = (p: Producto) => p.controlar_stock && p.stock_actual <= 0;
  const cantidadPorAgotarse = productos.filter(porAgotarse).length;
  const cantidadAgotados = productos.filter(agotado).length;

  const listaFiltrada = useMemo(() => {
    const q = busqueda.toLowerCase();
    return productos.filter((p) => {
      if (filtroExistencia === 'agotados' && !agotado(p)) return false;
      if (filtroExistencia === 'por_agotarse' && !porAgotarse(p)) return false;
      if (filtroProveedor && String(p.departamento_id) !== filtroProveedor) return false;
      return p.nombre.toLowerCase().includes(q) || p.codigo_barras.toLowerCase().includes(q);
    });
  }, [productos, filtroExistencia, filtroProveedor, busqueda]);

  const gananciaUnidad = (Number(precioVenta) || 0) - (Number(precioCompra) || 0);
  const colones = (n: number | string) => `₡${Number(n).toLocaleString('es-CR')}`;

  return (
    <div className="cajapos-pagina">
      <div className="cajapos-pagina-barra">
        <h1>Productos</h1>
        <div className="cajapos-campo is-compacto cajapos-pagina-buscar">
          <i className="bi bi-search" aria-hidden="true" />
          <input
            type="text"
            placeholder="Buscar por nombre o código"
            aria-label="Buscar producto"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
        </div>
        <select
          className="form-select cajapos-pagina-select"
          aria-label="Filtrar por proveedor"
          value={filtroProveedor}
          onChange={(e) => setFiltroProveedor(e.target.value)}
        >
          <option value="">Todos los proveedores</option>
          {departamentos.map((d) => (
            <option key={d.id} value={d.id}>{d.nombre}</option>
          ))}
        </select>
        <div className="cajapos-segmento" role="group" aria-label="Filtrar por existencia">
          {([
            ['todos', 'Todos'],
            ['por_agotarse', `Por agotarse (${cantidadPorAgotarse})`],
            ['agotados', `Agotados (${cantidadAgotados})`],
          ] as const).map(([id, texto]) => (
            <button key={id} type="button" className={filtroExistencia === id ? 'is-activo' : ''} aria-pressed={filtroExistencia === id} onClick={() => setFiltroExistencia(id)}>
              {texto}
            </button>
          ))}
        </div>
        {kardexHabilitado && usuario?.rol === 'admin' && (
          <button type="button" className="cajapos-funcion" onClick={abrirModalKardex}>
            <i className="bi bi-clock-history" aria-hidden="true" />Historial
          </button>
        )}
        <button type="button" className="btn btn-primary fw-bold ms-auto" onClick={abrirNuevo}>
          <i className="bi bi-plus-lg me-2" />Nuevo producto
        </button>
      </div>

      <div className={`cajapos-pagina-cuerpo${formAbierto ? '' : ' is-sin-panel'}`}>
        <div className="cajapos-pagina-centro">
          {mensaje && (
            <div className={`alert alert-${mensaje.tipo} alert-dismissible py-2 mb-0`}>
              {mensaje.texto}
              <button type="button" className="btn-close py-2" onClick={() => setMensaje(null)} aria-label="Cerrar aviso" />
            </div>
          )}
          <div className="cajapos-lista">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-dark">
                <tr>
                  <th>Producto</th>
                  <th>Proveedor</th>
                  <th className="text-end">Costo</th>
                  <th className="text-end">Venta</th>
                  <th className="text-center">Existencia</th>
                  <th className="text-end">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {listaFiltrada.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center text-muted py-5">
                      {productos.length === 0 ? 'Agregue su primer producto con Nuevo producto.' : 'Ningún producto coincide con los filtros.'}
                    </td>
                  </tr>
                ) : (
                  listaFiltrada.map((p) => (
                    <tr key={p.id} className={editandoId === p.id ? 'cajapos-fila-elegible is-elegida' : ''}>
                      <td>
                        <div className="fw-bold">{p.nombre}</div>
                        <div className="cajapos-linea-detalle">
                          <span>Código {p.codigo_barras}</span>
                          {p.mostrar_boton_rapido && <span>Botón rápido</span>}
                        </div>
                      </td>
                      <td>{nombreDepartamento.get(p.departamento_id)}</td>
                      <td className="text-end text-muted">{colones(p.precio_compra)}</td>
                      <td className="text-end fw-bold">{colones(p.precio_venta)}</td>
                      <td className="text-center">
                        {!p.controlar_stock ? (
                          <span className="cajapos-pastilla">Ilimitada</span>
                        ) : agotado(p) ? (
                          <span className="cajapos-pastilla is-peligro">Agotado</span>
                        ) : porAgotarse(p) ? (
                          <span className="cajapos-pastilla is-alerta">{p.stock_actual}, por agotarse</span>
                        ) : (
                          <span className="cajapos-pastilla is-abierta">{p.stock_actual}</span>
                        )}
                      </td>
                      <td className="text-end text-nowrap">
                        {p.controlar_stock && (
                          <button
                            type="button"
                            className="cajapos-quitar"
                            title="Ajustar existencia"
                            aria-label={`Ajustar existencia de ${p.nombre}`}
                            onClick={() => {
                              setErrorStockModal(null);
                              setTipoMov('entrada');
                              setCantMov('');
                              setMotivoMov('');
                              setProdAjuste(p);
                            }}
                          >
                            <i className="bi bi-plus-slash-minus" />
                          </button>
                        )}
                        <button type="button" className="cajapos-quitar" title="Editar" aria-label={`Editar ${p.nombre}`} onClick={() => cargarParaEditar(p)}>
                          <i className="bi bi-pencil" />
                        </button>
                        <button type="button" className="cajapos-quitar" title="Eliminar" aria-label={`Eliminar ${p.nombre}`} onClick={() => eliminarProducto(p)}>
                          <i className="bi bi-trash" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {formAbierto && (
          <aside className="cajapos-panel" aria-label={editandoId ? 'Editar producto' : 'Nuevo producto'}>
            <form
              className="d-flex flex-column gap-3 h-100"
              onSubmit={guardarProducto}
              onKeyDown={(e) => {
                if (e.key === 'Escape') limpiarFormulario();
              }}
            >
              <div className="d-flex justify-content-between align-items-center">
                <h2 className="cajapos-panel-titulo">{editandoId ? 'Editar producto' : 'Nuevo producto'}</h2>
                <button type="button" className="cajapos-modal-cerrar" onClick={limpiarFormulario} aria-label="Cerrar formulario">
                  <kbd>Esc</kbd>
                </button>
              </div>

              <div>
                <label className="form-label fw-bold" htmlFor="prod-codigo">Código de barras o código corto</label>
                <div className="input-group">
                  <input
                    id="prod-codigo"
                    className="form-control"
                    value={codigoBarras}
                    onChange={(e) => setCodigoBarras(e.target.value)}
                    placeholder="Escanee o use un código del 01 al 99"
                    autoFocus
                    required
                  />
                  <button type="button" className="btn btn-outline-secondary" onClick={pedirCodigoCorto}>
                    Sugerir 01-99
                  </button>
                </div>
              </div>

              <div>
                <label className="form-label fw-bold" htmlFor="prod-nombre">Nombre</label>
                <input id="prod-nombre" className="form-control" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
              </div>

              <div>
                <label className="form-label fw-bold" htmlFor="prod-proveedor">Proveedor</label>
                <select id="prod-proveedor" className="form-select" value={departamentoSeleccionado} onChange={(e) => setDepartamentoId(e.target.value)} required>
                  {departamentos.map((d) => (
                    <option key={d.id} value={d.id}>{d.nombre}</option>
                  ))}
                </select>
              </div>

              <div className="cajapos-panel-dos">
                <div>
                  <label className="form-label fw-bold" htmlFor="prod-costo">Costo</label>
                  <input id="prod-costo" type="number" min="0" step="any" className="form-control" value={precioCompra} onChange={(e) => setPrecioCompra(e.target.value)} required />
                </div>
                <div>
                  <label className="form-label fw-bold" htmlFor="prod-venta">Precio de venta</label>
                  <input id="prod-venta" type="number" min="1" step="any" className="form-control fw-bold" value={precioVenta} onChange={(e) => setPrecioVenta(e.target.value)} required />
                </div>
              </div>

              {Number(precioVenta) > 0 && (
                <div className={`cajapos-diferencia mb-0 ${gananciaUnidad < 0 ? 'is-falta' : 'is-cuadra'}`} role="status">
                  <span>{gananciaUnidad < 0 ? 'Pérdida por unidad' : 'Ganancia por unidad'}</span>
                  <b className="num fs-6">
                    {colones(Math.abs(gananciaUnidad))} ({Math.round((gananciaUnidad / Number(precioVenta)) * 100)} %)
                  </b>
                </div>
              )}

              <div className="form-check form-switch">
                <input className="form-check-input" type="checkbox" id="switchStock" checked={controlarStock} onChange={(e) => setControlarStock(e.target.checked)} />
                <label className="form-check-label" htmlFor="switchStock">Controlar existencia</label>
              </div>

              {controlarStock && !editandoId && (
                <div>
                  <label className="form-label fw-bold" htmlFor="prod-stock">Existencia inicial</label>
                  <input
                    id="prod-stock"
                    type="number"
                    min="0"
                    className="form-control"
                    value={stockActual}
                    onKeyDown={(e) => {
                      if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
                    }}
                    onChange={(e) => setStockActual(e.target.value)}
                  />
                </div>
              )}

              <div className="form-check form-switch">
                <input className="form-check-input" type="checkbox" id="switchRapido" checked={botonRapido} onChange={(e) => setBotonRapido(e.target.checked)} />
                <label className="form-check-label" htmlFor="switchRapido">Mostrar como botón rápido en Ventas</label>
              </div>

              <div className="cajapos-hoja-botones mt-auto">
                <button type="button" className="btn btn-outline-secondary" onClick={limpiarFormulario}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary fw-bold" disabled={guardandoProducto}>
                  {guardandoProducto ? 'Guardando...' : editandoId ? 'Guardar cambios' : 'Guardar producto'}
                </button>
              </div>
            </form>
          </aside>
        )}
      </div>

      {prodAjuste && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <form className="modal-content" onSubmit={registrarMovimientoStock}>
              <div className="modal-header">
                <h5 className="modal-title fw-bold">Actualizar Stock — {prodAjuste.nombre}</h5>
                <button type="button" className="btn-close" onClick={() => setProdAjuste(null)} />
              </div>
              <div className="modal-body">
                {errorStockModal && <div className="alert alert-danger py-2 fw-semibold">{errorStockModal}</div>}
                <p className="mb-2">Existencia actual: <strong>{prodAjuste.stock_actual} unidades</strong></p>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Operación</label>
                  <select className="form-select" value={tipoMov} onChange={(e) => setTipoMov(e.target.value as typeof tipoMov)}>
                    <option value="entrada">Entrada de Proveedor (Suma al inventario)</option>
                    <option value="merma">Merma / Producto Dañado (Resta al inventario)</option>
                    <option value="ajuste">Ajuste Manual (+/-)</option>
                  </select>
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Cantidad de Unidades</label>
                  <input
                    type="number"
                    min={tipoMov === 'ajuste' ? undefined : '1'}
                    className="form-control form-control-lg fw-bold"
                    value={cantMov}
                    onChange={(e) => setCantMov(e.target.value)}
                    autoFocus
                    required
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Observación (Opcional)</label>
                  <input className="form-control" value={motivoMov} onChange={(e) => setMotivoMov(e.target.value)} placeholder="Ej: Pedido entregado por camión repartidor" />
                </div>
              </div>
              <div className="modal-footer">
                <button type="submit" className="btn btn-success w-100 fw-bold" disabled={guardandoStock}>
                  {guardandoStock ? 'Guardando...' : 'Guardar Existencia'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalKardex && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-xl modal-dialog-centered">
            <div className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title fw-bold">Auditoría Interna de Cambios de Stock</h5>
                <button type="button" className="btn-close" onClick={() => setModalKardex(false)} />
              </div>
              <div className="modal-body p-0" style={{ maxHeight: '65vh', overflowY: 'auto' }}>
                <table className="table table-sm table-hover mb-0">
                  <thead className="table-dark">
                    <tr>
                      <th>Fecha</th>
                      <th>Producto</th>
                      <th>Usuario</th>
                      <th>Tipo</th>
                      <th>Anterior</th>
                      <th>Cambio</th>
                      <th>Nuevo</th>
                      <th>Nota</th>
                    </tr>
                  </thead>
                  <tbody>
                    {kardex.map((k) => (
                      <tr key={k.id}>
                        <td>{new Date(k.created_at).toLocaleString('es-CR')}</td>
                        <td className="fw-semibold">{k.producto?.nombre}</td>
                        <td>{k.usuario?.nombre}</td>
                        <td><span className="badge bg-secondary">{k.tipo}</span></td>
                        <td>{k.stock_anterior}</td>
                        <td className={k.cantidad >= 0 ? 'text-success fw-bold' : 'text-danger fw-bold'}>
                          {k.cantidad > 0 ? `+${k.cantidad}` : k.cantidad}
                        </td>
                        <td className="fw-bold">{k.stock_nuevo}</td>
                        <td className="small text-muted">{k.motivo}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
