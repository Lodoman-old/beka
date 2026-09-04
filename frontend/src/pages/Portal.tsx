import { FormEvent, useEffect, useState } from 'react';
import { Bus, LogOut, Tag, Wallet, ShoppingBag, ClipboardList, UserCircle, FileText } from 'lucide-react';
import { obtenerBaseUrl } from '../api/client';
import Logo from '../components/Logo';
import PortalCatalogo, { type CarritoItem } from './PortalCatalogo';
import PortalPedidos from './PortalPedidos';

const TOKEN_CLIENTE = 'beka_token_cliente';

interface AbonoPortal {
  id: number;
  monto: number;
  metodo: string;
  fecha: string;
}

interface Cuenta {
  tipo: 'venta' | 'viaje';
  id: number;
  folio: string;
  estado: 'PENDIENTE' | 'LIQUIDADO';
  total: number;
  saldo_pendiente: number;
  fecha: string;
  destino?: string;
  abonos: AbonoPortal[];
}

interface MisCompras {
  filtro: { tipo: 'TODO' } | { tipo: 'MESES'; meses: number };
  total_adeudado: number;
  ventas: Cuenta[];
  viajes: Cuenta[];
}

interface MiCuenta {
  cliente: { id: number; nombre: string; telefono: string | null };
  cuentas: Cuenta[];
  total_adeudado: number;
}

function moneda(cantidad: number): string {
  return `$${cantidad.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const CLAVE_CARRITO = 'beka_carrito_cliente';

function leerCarrito(clienteId: number): CarritoItem[] {
  try {
    const guardado = localStorage.getItem(`${CLAVE_CARRITO}_${clienteId}`);
    if (!guardado) return [];
    const parsed = JSON.parse(guardado) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed as CarritoItem[];
  } catch {
    return [];
  }
}

function ListadoCompras({
  compras,
  moneda: fmt,
  onRecibo,
}: {
  compras: MisCompras | null;
  moneda: (n: number) => string;
  onRecibo: (tipo: 'venta' | 'abono', id: number) => void;
}) {
  const items: Cuenta[] = [
    ...(compras?.ventas ?? []),
    ...(compras?.viajes ?? []),
  ];

  if (!compras || items.length === 0) {
    return (
      <div className="bg-white rounded-2xl p-8 text-center text-slate-500">
        No tienes movimientos en tu estado de cuenta
      </div>
    );
  }

  return (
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
                      c.estado === 'LIQUIDADO' ? 'text-emerald-600 font-semibold' : 'text-amber-600 font-semibold'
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
              <p className={`font-black ${c.estado === 'LIQUIDADO' ? 'text-emerald-600' : 'text-red-600'}`}>
                {fmt(c.estado === 'LIQUIDADO' ? c.total : c.saldo_pendiente)}
              </p>
            </div>
          </div>

          {c.abonos.length > 0 && (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">
                Tus abonos
              </p>
              <div className="space-y-1">
                {c.abonos.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-sm">
                    <span className="text-slate-600">
                      {new Date(a.fecha).toLocaleDateString('es-MX')} · {a.metodo}
                    </span>
                    <span className="font-semibold text-emerald-600">{fmt(a.monto)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 border-t border-slate-100 pt-3 flex items-center justify-end gap-2">
            {c.tipo === 'venta' && (
              <button
                onClick={() => onRecibo('venta', c.id)}
                className="flex items-center gap-1.5 text-xs font-semibold text-marca-700 hover:text-marca-900 bg-marca-50 hover:bg-marca-100 px-3 py-2 rounded-lg transition"
              >
                <FileText size={14} /> Recibo
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Portal() {
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [datos, setDatos] = useState<MiCuenta | null>(null);
  const [compras, setCompras] = useState<MisCompras | null>(null);
  const [descarReg, setDescarReg] = useState('');
  const [sesion, setSesion] = useState<{ nombre: string } | null>(null);
  const [candidatos, setCandidatos] = useState<{ id: number; nombre: string }[] | null>(null);
  const [vista, setVista] = useState<'cuenta' | 'catalogo' | 'pedidos'>('cuenta');
  const [carrito, setCarrito] = useState<CarritoItem[]>([]);

  const clienteId = datos?.cliente.id ?? null;

  useEffect(() => {
    setCarrito(clienteId ? leerCarrito(clienteId) : []);
  }, [clienteId]);

  useEffect(() => {
    if (!clienteId) return;
    try {
      localStorage.setItem(`${CLAVE_CARRITO}_${clienteId}`, JSON.stringify(carrito));
    } catch {
      // sin espacio para persistir el carrito
    }
  }, [carrito, clienteId]);

  const base = obtenerBaseUrl();

  function leerSesion() {
    const t = localStorage.getItem(TOKEN_CLIENTE);
    if (t) {
      cargarCuenta(t).catch(() => {
        localStorage.removeItem(TOKEN_CLIENTE);
        setSesion(null);
      });
    }
  }

  useEffect(() => {
    leerSesion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function cargarCuenta(token: string): Promise<void> {
    const [r1, r2] = await Promise.all([
      fetch(`${base}/api/portal/mi-cuenta`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${base}/api/portal/mis-compras`, { headers: { Authorization: `Bearer ${token}` } }),
    ]);
    if (!r1.ok || !r2.ok) throw new Error('Sesión expirada');
    const [cuerpo1, cuerpo2] = (await Promise.all([r1.json(), r2.json()])) as [MiCuenta, MisCompras];
    setDatos(cuerpo1);
    setCompras(cuerpo2);
    setSesion({ nombre: cuerpo1.cliente.nombre });
  }

  async function obtenerRecibo(tipo: 'venta' | 'abono', id: number) {
    const t = localStorage.getItem(TOKEN_CLIENTE);
    if (!t) return;
    setDescarReg(`Generando...`);
    try {
      const r = await fetch(`${base}/api/portal/comprobante`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ tipo, id }),
      });
      const cuerpo = (await r.json()) as { error?: string; token?: string; expira?: string };
      if (!r.ok || !cuerpo.token) throw new Error(cuerpo.error ?? 'No se pudo generar el recibo');
      const url = `${base}/api/doc/${cuerpo.token}`;
      setDescarReg('Listo');
      setTimeout(() => setDescarReg(''), 2500);
      window.open(url, '_blank');
    } catch (e) {
      setDescarReg((e as Error).message);
      setTimeout(() => setDescarReg(''), 4000);
    }
  }

  async function alEnviar(e: FormEvent) {
    e.preventDefault();
    setCargando(true);
    setError('');
    try {
      const r = await fetch(`${base}/api/portal/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario, password }),
      });
      const cuerpo = await r.json();
      if (!r.ok) throw new Error((cuerpo as { error?: string }).error ?? 'Error al entrar');
      const respuesta = cuerpo as {
        token?: string;
        nombre?: string;
        requiere_seleccion?: boolean;
        clientes?: { id: number; nombre: string }[];
      };
      if (respuesta.requiere_seleccion) {
        setCandidatos(respuesta.clientes ?? []);
        return;
      }
      if (!respuesta.token) throw new Error('Respuesta inválida del servidor');
      localStorage.setItem(TOKEN_CLIENTE, respuesta.token);
      setSesion({ nombre: respuesta.nombre ?? '' });
      await cargarCuenta(respuesta.token);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCargando(false);
    }
  }

  async function elegirCliente(id: number) {
    setCargando(true);
    setError('');
    try {
      const r = await fetch(`${base}/api/portal/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario, password, cliente_id: id }),
      });
      const cuerpo = (await r.json()) as { error?: string; token?: string; nombre?: string };
      if (!r.ok || !cuerpo.token) throw new Error(cuerpo.error ?? 'Error al entrar');
      localStorage.setItem(TOKEN_CLIENTE, cuerpo.token);
      setSesion({ nombre: cuerpo.nombre ?? '' });
      await cargarCuenta(cuerpo.token);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCargando(false);
    }
  }

  function salir() {
    localStorage.removeItem(TOKEN_CLIENTE);
    setSesion(null);
    setDatos(null);
  }

  if (sesion && datos) {
    return (
      <div className="min-h-screen bg-slate-100 pb-20">
        <div className="bg-gradient-to-r from-[#0d2b58] via-[#0a2140] to-[#06152a] text-white px-4 py-6">
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Logo alto="h-20" />
              <div>
                <p className="font-black text-white text-lg leading-tight">Accesorios y Joyeria</p>
                <p className="text-xs text-sky-200">Portal de clientes</p>
              </div>
            </div>
            <button
              onClick={salir}
              className="flex items-center gap-2 bg-white/10 hover:bg-white/20 border border-white/20 text-white px-3 py-2 rounded-xl text-sm font-medium transition"
            >
              <LogOut size={16} /> Salir
            </button>
          </div>
        </div>

        {vista === 'cuenta' && (
          <div className="max-w-2xl mx-auto px-4 pt-6">
            <h1 className="text-2xl font-black text-slate-900 mb-1">Hola, {datos.cliente.nombre}</h1>
            <p className="text-sm text-slate-500 mb-4">
              Tu estado de cuenta. Las deudas pendientes siempre se muestran.
            </p>

            {descarReg && (
              <div className="mb-4 p-3 bg-slate-100 border border-slate-200 rounded-xl text-sm text-center text-slate-700">
                {descarReg}
              </div>
            )}

            <div className="bg-slate-900 text-white rounded-2xl p-5 mb-6 flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-300">Total que te falta por pagar</p>
                <p className="text-3xl font-black mt-1">{moneda(compras?.total_adeudado ?? 0)}</p>
              </div>
              <Wallet size={40} className="text-marca-400" />
            </div>

            <ListadoCompras
              compras={compras}
              moneda={moneda}
              onRecibo={(tipo, id) => void obtenerRecibo(tipo, id)}
            />
          </div>
        )}

        {vista === 'catalogo' && (
          <div className="max-w-2xl mx-auto px-4 pt-4">
            <h1 className="text-lg font-black text-slate-900 mb-3">Catalogo de productos</h1>
            <PortalCatalogo carrito={carrito} setCarrito={setCarrito} />
          </div>
        )}

        {vista === 'pedidos' && (
          <div className="max-w-2xl mx-auto px-4 pt-4">
            <h1 className="text-lg font-black text-slate-900 mb-3">Mis pedidos</h1>
            <PortalPedidos />
          </div>
        )}

        <nav className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 z-50">
          <div className="max-w-2xl mx-auto flex">
            {([
              { key: 'cuenta' as const, icon: UserCircle, label: 'Mi cuenta' },
              { key: 'catalogo' as const, icon: ShoppingBag, label: 'Catalogo' },
              { key: 'pedidos' as const, icon: ClipboardList, label: 'Mis pedidos' },
            ]).map((tab) => (
              <button
                key={tab.key}
                onClick={() => setVista(tab.key)}
                className={`flex-1 flex flex-col items-center py-2.5 text-[10px] font-semibold transition ${
                  vista === tab.key ? 'text-marca-600' : 'text-slate-400'
                }`}
              >
                <tab.icon size={20} />
                <span className="mt-0.5">{tab.label}</span>
              </button>
            ))}
          </div>
        </nav>

        <p className="text-center text-[11px] text-slate-400 mt-6">
          {datos.cliente.telefono ? `Contacto: ${datos.cliente.telefono} · ` : ''}Sistema BEKA
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <div className="flex items-center justify-center mb-4">
            <Logo alto="h-14" />
          </div>
          <h1 className="text-2xl font-black text-white">Consulta tus cuentas</h1>
          <p className="text-slate-400 text-sm mt-1">
            Entra con <span className="text-slate-200 font-medium">tu número de teléfono</span> y la contraseña
            que te enviaron por WhatsApp
          </p>
        </div>
        {candidatos ? (
          <div className="bg-white rounded-2xl shadow-2xl p-6">
            <p className="text-sm font-semibold text-slate-800 mb-1">
              Este número está registrado para varios clientes
            </p>
            <p className="text-sm text-slate-500 mb-4">¿Cuál eres?</p>
            <div className="space-y-2">
              {candidatos.map((c) => (
                <button
                  key={c.id}
                  onClick={() => void elegirCliente(c.id)}
                  disabled={cargando}
                  className="w-full text-left bg-slate-50 hover:bg-marca-50 border border-slate-200 hover:border-marca-300 rounded-xl px-4 py-3 text-sm font-semibold text-slate-700 transition disabled:opacity-60"
                >
                  {c.nombre}
                </button>
              ))}
            </div>
            <button
              onClick={() => setCandidatos(null)}
              className="w-full text-center text-sm text-slate-400 hover:text-slate-600 mt-4"
            >
              ← Volver
            </button>
          </div>
        ) : (
          <form onSubmit={alEnviar} className="bg-white rounded-2xl shadow-2xl p-6 space-y-4">
            <label className="block">
              <span className="text-sm font-medium text-slate-700 mb-1 block">Tu número de teléfono</span>
              <input
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-marca-500"
                inputMode="tel"
                autoCapitalize="none"
                autoComplete="username"
                placeholder="412 134 0765"
                required
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium text-slate-700 mb-1 block">Contraseña</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-marca-500"
                autoComplete="current-password"
                required
              />
            </label>
            {error && <p className="text-red-600 text-sm">{error}</p>}
            <button
              type="submit"
              disabled={cargando}
              className="w-full bg-marca-600 hover:bg-marca-700 text-white font-semibold py-2.5 rounded-xl transition disabled:opacity-60"
            >
              {cargando ? 'Entrando...' : 'Ver mis cuentas'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}