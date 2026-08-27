import { useCallback, useEffect, useState } from 'react';
import { Package, ChevronDown, ChevronUp } from 'lucide-react';
import { obtenerBaseUrl } from '../api/client';

const TOKEN_CLIENTE = 'beka_token_cliente';

interface PedidoDetalle {
  producto_nombre: string;
  cantidad: number;
  precio_unitario: number;
  imagen: string | null;
}

interface Pedido {
  id: number;
  estado: string;
  notas: string | null;
  fecha: string;
  total_pedido: number;
  articulos_count: number;
  detalles: PedidoDetalle[];
}

interface Resultado {
  total: number;
  filas: Pedido[];
}

const COLORES: Record<string, string> = {
  PENDIENTE: 'bg-amber-100 text-amber-700',
  ENTREGADO: 'bg-sky-100 text-sky-700',
  CONVERTIDO: 'bg-emerald-100 text-emerald-700',
};

const ETIQUETAS: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  ENTREGADO: 'Entregado',
  CONVERTIDO: 'Convertido',
};

function moneda(c: number): string {
  return `$${c.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function portalFetch<T>(path: string): Promise<T> {
  const token = localStorage.getItem(TOKEN_CLIENTE);
  const r = await fetch(`${obtenerBaseUrl()}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) throw new Error('Error al cargar');
  return r.json() as Promise<T>;
}

export default function PortalPedidos() {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [expandido, setExpandido] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await portalFetch<Resultado>('/api/portal/mis-pedidos?limite=50&offset=0');
      setPedidos(res.filas);
      setTotal(res.total);
    } catch {
      // silent
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (cargando) {
    return <div className="py-12 text-center text-slate-400 text-sm">Cargando tus pedidos...</div>;
  }

  if (!pedidos.length) {
    return (
      <div className="py-12 text-center">
        <Package size={40} className="mx-auto text-slate-300 mb-3" />
        <p className="text-slate-500 text-sm">Aun no tienes pedidos</p>
        <p className="text-slate-400 text-xs mt-1">Ve al catalogo y agrega productos para hacer tu primer pedido</p>
      </div>
    );
  }

  return (
    <div>
      <p className="text-xs text-slate-400 mb-3">{total} pedido{total !== 1 ? 's' : ''} en total</p>
      <div className="space-y-3">
        {pedidos.map((p) => (
          <div key={p.id} className="bg-white rounded-2xl shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setExpandido(expandido === p.id ? null : p.id)}
              className="w-full flex items-center justify-between px-4 py-3 text-left"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-800">Pedido #{p.id}</span>
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${COLORES[p.estado] ?? 'bg-slate-100 text-slate-600'}`}>
                    {ETIQUETAS[p.estado] ?? p.estado}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {new Date(p.fecha).toLocaleDateString('es-MX')} · {p.articulos_count} articulo{p.articulos_count !== 1 ? 's' : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900">{moneda(p.total_pedido)}</span>
                {expandido === p.id ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
              </div>
            </button>
            {expandido === p.id && (
              <div className="border-t border-slate-100 px-4 py-3 space-y-2">
                {p.detalles.map((d, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <img
                      src={d.imagen || undefined}
                      referrerPolicy="no-referrer"
                      alt=""
                      className="w-9 h-9 rounded-lg object-cover bg-slate-100 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-slate-700 truncate">{d.producto_nombre}</p>
                      <p className="text-[10px] text-slate-400">
                        {d.cantidad} × {moneda(d.precio_unitario)}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-slate-800">
                      {moneda(d.cantidad * d.precio_unitario)}
                    </span>
                  </div>
                ))}
                {p.notas && (
                  <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-50">Nota: {p.notas}</p>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
