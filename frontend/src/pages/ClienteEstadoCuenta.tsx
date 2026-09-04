import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bus, FileText, Tag, Loader2 } from 'lucide-react';
import { api } from '../api/client';
import { useApi, useAccion } from '../hooks/useApi';
import { useState } from 'react';

interface AbonoFila {
  id: number;
  monto: number;
  metodo: string;
  fecha: string;
}

interface CuentaFila {
  tipo: 'venta' | 'viaje';
  id: number;
  folio: string;
  estado: string;
  total: number;
  saldo_pendiente: number;
  fecha: string;
  destino?: string;
  abonos: AbonoFila[];
}

interface EstadoDeCuenta {
  cliente: { id: number; nombre: string; telefono: string | null };
  ventas: CuentaFila[];
  viajes: CuentaFila[];
  total_adeudado: number;
}

function moneda(cantidad: number): string {
  return `$${cantidad.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ClienteEstadoCuenta() {
  const { id } = useParams();
  const navigate = useNavigate();
  const accion = useAccion();
  const [mensaje, setMensaje] = useState('');

  const { datos, cargando, error, recargar } = useApi<EstadoDeCuenta>(
    () => api.get(`/estado-cuenta/${id}/estado-cuenta`),
    [id]
  );

  async function descargarRecibo(ventaId: number) {
    setMensaje('Generando recibo...');
    try {
      await accion.ejecutar(async () => {
        const r = await api.post<{ token: string }>(`/estado-cuenta/${id}/comprobante`, {
          tipo: 'venta',
          ventaId,
        });
        const base = window.location.origin;
        window.open(`${base}/api/doc/${r.token}`, '_blank');
        setMensaje('Listo');
        setTimeout(() => setMensaje(''), 2500);
      });
    } catch {
      setMensaje('No se pudo generar el recibo');
      setTimeout(() => setMensaje(''), 4000);
    }
  }

  const items: CuentaFila[] = [...(datos?.ventas ?? []), ...(datos?.viajes ?? [])];

  return (
    <div className="max-w-4xl mx-auto">
      <button
        onClick={() => navigate('/clientes')}
        className="flex items-center gap-1 text-sm font-medium text-marca-700 hover:text-marca-900 mb-3"
      >
        <ArrowLeft size={16} /> Volver a clientes
      </button>

      <h1 className="text-xl font-black text-slate-900 mb-1">
        Estado de cuenta de {datos?.cliente?.nombre ?? id}
      </h1>
      {datos?.cliente?.telefono && (
        <p className="text-sm text-slate-500 mb-4">Teléfono: {datos.cliente.telefono}</p>
      )}

      {mensaje && (
        <div className="mb-4 p-3 bg-slate-100 border border-slate-200 rounded-xl text-sm text-center text-slate-700">
          {mensaje}
        </div>
      )}

      {cargando && <p className="py-8 text-center text-slate-400 text-sm">Cargando estado de cuenta...</p>}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl text-sm mb-4">{error}</div>
      )}

      {datos && (
        <>
          <div className="bg-slate-900 text-white rounded-2xl p-5 mb-6 flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-300">Total por cobrar a este cliente</p>
              <p className="text-3xl font-black mt-1">{moneda(datos.total_adeudado)}</p>
            </div>
            <Tag size={36} className="text-marca-400" />
          </div>

          <div className="flex justify-end mb-3">
            <button
              onClick={() => void recargar()}
              className="text-sm font-semibold text-marca-700 hover:text-marca-900"
            >
              Recargar
            </button>
          </div>

          {items.length === 0 ? (
            <div className="bg-white rounded-2xl p-8 text-center text-slate-500">
              Este cliente no tiene ventas ni viajes
            </div>
          ) : (
            <div className="space-y-4">
              {items.map((c) => (
                <div key={`${c.tipo}-${c.id}`} className="bg-white rounded-2xl shadow-sm p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      {c.tipo === 'venta' ? (
                        <Tag size={18} className="text-marca-600" />
                      ) : (
                        <Bus size={18} className="text-marca-600" />
                      )}
                      <div>
                        <p className="font-semibold text-slate-900">
                          {c.tipo === 'venta'
                            ? c.folio || `Venta #${c.id}`
                            : `${c.destino ?? `Viaje #${c.id}`}`}
                        </p>
                        <p className="text-xs text-slate-400">
                          {new Date(c.fecha).toLocaleDateString('es-MX')}
                          {' · '}
                          <span
                            className={
                              c.estado === 'LIQUIDADO'
                                ? 'text-emerald-600 font-semibold'
                                : 'text-amber-600 font-semibold'
                            }
                          >
                            {c.estado === 'LIQUIDADO' ? 'Pagada' : 'En deuda'}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs text-slate-400">
                        {c.estado === 'LIQUIDADO' ? 'Pagado' : 'Saldo pendiente'}
                      </p>
                      <p
                        className={`font-black ${
                          c.estado === 'LIQUIDADO' ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {moneda(c.estado === 'LIQUIDADO' ? c.total : c.saldo_pendiente)}
                      </p>
                    </div>
                  </div>

                  {c.abonos.length > 0 && (
                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">
                        Abonos
                      </p>
                      <div className="space-y-1">
                        {c.abonos.map((a) => (
                          <div key={a.id} className="flex items-center justify-between text-sm">
                            <span className="text-slate-600">
                              {new Date(a.fecha).toLocaleDateString('es-MX')} · {a.metodo}
                            </span>
                            <span className="font-semibold text-emerald-600">{moneda(a.monto)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {c.tipo === 'venta' && (
                    <div className="mt-4 border-t border-slate-100 pt-3 flex items-center justify-end gap-2">
                      <button
                        onClick={() => void descargarRecibo(c.id)}
                        className="flex items-center gap-1.5 text-xs font-semibold text-marca-700 hover:text-marca-900 bg-marca-50 hover:bg-marca-100 px-3 py-2 rounded-lg transition"
                      >
                        {accion.ocupado ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <FileText size={14} />
                        )}{' '}
                        Regenerar recibo
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
