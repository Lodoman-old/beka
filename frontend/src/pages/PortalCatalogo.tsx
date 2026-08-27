import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, ShoppingCart, Package, X, Plus, Minus, Trash2 } from 'lucide-react';
import { obtenerBaseUrl } from '../api/client';
import { Producto, ItemCatalog } from '../api/types';

const TOKEN_CLIENTE = 'beka_token_cliente';
const PAGE_SIZE = 60;

export interface CarritoItem {
  producto: Producto;
  cantidad: number;
}

interface Props {
  carrito: CarritoItem[];
  setCarrito: React.Dispatch<React.SetStateAction<CarritoItem[]>>;
}

function moneda(c: number): string {
  return `$${c.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function portalFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = localStorage.getItem(TOKEN_CLIENTE);
  const r = await fetch(`${obtenerBaseUrl()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init?.headers,
    },
  });
  if (!r.ok) {
    const err = await r.json().catch(() => ({})) as { error?: string };
    throw new Error(err.error ?? `Error ${r.status}`);
  }
  return r.json() as Promise<T>;
}

export default function PortalCatalogo({ carrito, setCarrito }: Props) {
  const [busqueda, setBusqueda] = useState('');
  const [productos, setProductos] = useState<Producto[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offsetRef = useRef(0);
  const hayMas = productos.length < total;

  const [carritoAbierto, setCarritoAbierto] = useState(false);
  const [imagenZoom, setImagenZoom] = useState<Producto | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [exito, setExito] = useState<string | null>(null);

  const cargar = useCallback(
    async (reset: boolean) => {
      if (reset) {
        offsetRef.current = 0;
        setCargando(true);
        setError(null);
      } else {
        setCargandoMas(true);
      }
      try {
        const off = reset ? 0 : offsetRef.current;
        const params = new URLSearchParams({ limite: String(PAGE_SIZE), offset: String(off) });
        if (busqueda) params.set('busqueda', busqueda);
        const res = await portalFetch<ItemCatalog>(`/api/portal/catalogo?${params}`);
        setProductos((prev) => (reset ? res.filas : [...prev, ...res.filas]));
        setTotal(res.total);
        offsetRef.current = off + res.filas.length;
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Error de conexion');
      } finally {
        setCargando(false);
        setCargandoMas(false);
      }
    },
    [busqueda],
  );

  useEffect(() => {
    void cargar(true);
  }, [cargar]);

  useEffect(() => {
    const onScroll = () => {
      if (cargando || cargandoMas || !hayMas) return;
      const el = document.scrollingElement || document.documentElement;
      const scrolled = el.clientHeight + el.scrollTop;
      if (scrolled >= el.scrollHeight - 500) void cargar(false);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [cargar, cargando, cargandoMas, hayMas]);

  function agregarAlCarrito(producto: Producto) {
    setCarrito((prev) => {
      const existente = prev.find((i) => i.producto.id === producto.id);
      if (existente) {
        return prev.map((i) => (i.producto.id === producto.id ? { ...i, cantidad: i.cantidad + 1 } : i));
      }
      return [...prev, { producto, cantidad: 1 }];
    });
  }

  function cantidadEnCarrito(productoId: number): number {
    return carrito.find((i) => i.producto.id === productoId)?.cantidad ?? 0;
  }

  function actualizarCantidad(productoId: number, delta: number) {
    setCarrito((prev) => {
      return prev
        .map((i) => (i.producto.id === productoId ? { ...i, cantidad: i.cantidad + delta } : i))
        .filter((i) => i.cantidad > 0);
    });
  }

  function eliminarDelCarrito(productoId: number) {
    setCarrito((prev) => prev.filter((i) => i.producto.id !== productoId));
  }

  function limpiarCarrito() {
    setCarrito([]);
    setCarritoAbierto(false);
  }

  const totalCarrito = carrito.reduce((s, i) => s + i.producto.precio_publico * i.cantidad, 0);
  const totalItems = carrito.reduce((s, i) => s + i.cantidad, 0);

  async function confirmarPedido() {
    if (carrito.length === 0 || confirmando) return;
    setConfirmando(true);
    try {
      await portalFetch('/api/portal/pedidos', {
        method: 'POST',
        body: JSON.stringify({
          items: carrito.map((i) => ({ producto_id: i.producto.id, cantidad: i.cantidad })),
        }),
      });
      setCarrito([]);
      setCarritoAbierto(false);
      setExito('Pedido levantado correctamente. El admin lo vera en su panel.');
      setTimeout(() => setExito(null), 5000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al crear pedido');
    } finally {
      setConfirmando(false);
    }
  }

  return (
    <div>
      <div className="sticky top-0 z-[45] flex gap-2 mb-4 bg-slate-100 py-2 -mx-1 px-1">
        <div className="relative flex-1">
          <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="w-full pl-10 pr-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-marca-500 bg-white"
            placeholder="Buscar producto..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
        </div>
        <button
          onClick={() => setCarritoAbierto(true)}
          className="relative shrink-0 w-11 h-11 bg-marca-600 hover:bg-marca-700 text-white rounded-xl flex items-center justify-center shadow-md"
        >
          <ShoppingCart size={20} />
          <span className="absolute -top-1.5 -right-1.5 bg-red-500 text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center">
            {totalItems}
          </span>
        </button>
      </div>

      {exito && (
        <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-700 font-medium">
          {exito}
        </div>
      )}

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
          {error}
        </div>
      )}

      {cargando ? (
        <div className="py-12 text-center text-slate-400 text-sm">Cargando productos...</div>
      ) : !productos.length ? (
        <div className="py-12 text-center text-slate-400 text-sm">No se encontraron productos</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {productos.map((p) => {
              const enCarrito = cantidadEnCarrito(p.id);
              return (
                <div key={p.id} className="bg-white rounded-2xl shadow-sm overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setImagenZoom(p)}
                    className="block w-full h-28 bg-slate-100 overflow-hidden cursor-zoom-in"
                  >
                    {p.imagen ? (
                      <img src={p.imagen} referrerPolicy="no-referrer" alt={p.nombre} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-300">
                        <Package size={28} />
                      </div>
                    )}
                  </button>
                  <div className="p-2.5">
                    <p className="text-[10px] font-semibold text-marca-600 truncate">{p.sku}</p>
                    <p className="text-xs font-medium text-slate-700 line-clamp-2 min-h-[2rem]">{p.nombre}</p>
                    {(p.talla || p.color) && (
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        {[p.talla, p.color].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-sm font-bold text-emerald-600">{moneda(p.precio_publico)}</span>
                      {enCarrito > 0 ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => actualizarCantidad(p.id, -1)}
                            className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 hover:bg-slate-200"
                          >
                            <Minus size={12} />
                          </button>
                          <span className="text-xs font-semibold text-slate-800 w-4 text-center">{enCarrito}</span>
                          <button
                            onClick={() => actualizarCantidad(p.id, 1)}
                            className="w-6 h-6 rounded-full bg-marca-600 flex items-center justify-center text-white hover:bg-marca-700"
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => agregarAlCarrito(p)}
                          className="w-7 h-7 rounded-full bg-marca-600 flex items-center justify-center text-white hover:bg-marca-700"
                        >
                          <Plus size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {cargandoMas && <div className="py-4 text-center text-slate-400 text-xs">Cargando mas...</div>}
          {!hayMas && productos.length > 0 && (
            <p className="text-center text-[11px] text-slate-400 py-3">
              {productos.length} de {total} productos
            </p>
          )}
        </>
      )}

      {imagenZoom && (
        <div className="fixed inset-0 z-[60] bg-black/90 flex flex-col items-center justify-center p-6" onClick={() => setImagenZoom(null)}>
          <button onClick={() => setImagenZoom(null)} className="absolute top-4 right-4 p-2.5 rounded-full bg-white/10 text-white hover:bg-white/20">
            <X size={24} />
          </button>
          <img src={imagenZoom.imagen || undefined} referrerPolicy="no-referrer" alt={imagenZoom.nombre} className="max-w-full max-h-[75vh] rounded-2xl object-contain" />
          <p className="mt-4 text-center text-white">
            <span className="block font-semibold">{imagenZoom.nombre}</span>
            <span className="text-sm text-white/70">SKU {imagenZoom.sku} · {moneda(imagenZoom.precio_publico)}</span>
          </p>
        </div>
      )}

      {carritoAbierto && (
        <div className="fixed inset-0 z-[55] bg-black/50 flex items-center justify-center p-4" onClick={() => setCarritoAbierto(false)}>
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[80vh] flex flex-col shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h3 className="font-bold text-slate-900">Mi pedido ({totalItems} items)</h3>
              <div className="flex items-center gap-2">
                {totalItems > 0 && (
                  <button
                    type="button"
                    onClick={limpiarCarrito}
                    className="flex items-center gap-1 text-[11px] font-semibold text-red-500 hover:text-red-600 px-2 py-1 rounded-lg hover:bg-red-50 transition"
                  >
                    <Trash2 size={14} /> Limpiar
                  </button>
                )}
                <button onClick={() => setCarritoAbierto(false)} className="p-1 text-slate-400 hover:text-slate-600">
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-3 space-y-3">
              {carrito.length === 0 ? (
                <p className="text-center text-slate-400 text-sm py-8">Tu carrito esta vacio</p>
              ) : (
                carrito.map((item) => (
                  <div key={item.producto.id} className="flex items-center gap-3">
                    <img
                      src={item.producto.imagen || undefined}
                      referrerPolicy="no-referrer"
                      alt=""
                      className="w-12 h-12 rounded-xl object-cover bg-slate-100 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-slate-800 truncate">{item.producto.nombre}</p>
                      <p className="text-[10px] text-slate-400">{moneda(item.producto.precio_publico)} c/u</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => actualizarCantidad(item.producto.id, -1)}
                        className="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center text-slate-600"
                      >
                        <Minus size={12} />
                      </button>
                      <span className="text-sm font-semibold w-5 text-center">{item.cantidad}</span>
                      <button
                        onClick={() => actualizarCantidad(item.producto.id, 1)}
                        className="w-7 h-7 rounded-full bg-marca-600 flex items-center justify-center text-white"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    <button onClick={() => eliminarDelCarrito(item.producto.id)} className="p-1 text-slate-300 hover:text-red-500">
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
            {carrito.length > 0 && (
              <div className="px-5 py-4 border-t border-slate-100">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm text-slate-500">Total</span>
                  <span className="text-lg font-black text-slate-900">{moneda(totalCarrito)}</span>
                </div>
                <button
                  onClick={() => void confirmarPedido()}
                  disabled={confirmando}
                  className="w-full bg-marca-600 hover:bg-marca-700 text-white font-semibold py-3 rounded-xl transition disabled:opacity-60"
                >
                  {confirmando ? 'Enviando...' : 'Hacer pedido'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
