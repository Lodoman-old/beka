import jwt from 'jsonwebtoken';
import { pool } from '../db/pool';
import { AppError } from '../utils/http';
import { historialClienteMeses, folioVenta, FiltroHistorial } from './sistema.service';
import { pdfVenta, pdfAbono } from './comprobantes.service';

const SECRETO = process.env.AUTH_SECRET || 'beka-clave-local-desarrollo-2026';
const VIDA_TOKEN_MESES = 30; // días

interface TokenDoc {
  tipo: 'venta' | 'abono';
  id: number;
}

function expiraEnMs(): number {
  return VIDA_TOKEN_MESES * 24 * 60 * 60 * 1000;
}

export function nuevoTokenVenta(idVenta: number): { token: string; expira: string } {
  const expira = new Date(Date.now() + expiraEnMs());
  return { token: jwt.sign({ tipo: 'venta', id: idVenta } satisfies TokenDoc, SECRETO, { expiresIn: expiraEnMs() / 1000 }), expira: expira.toISOString() };
}

export function nuevoTokenAbono(idAbono: number): { token: string; expira: string } {
  const expira = new Date(Date.now() + expiraEnMs());
  return { token: jwt.sign({ tipo: 'abono', id: idAbono } satisfies TokenDoc, SECRETO, { expiresIn: expiraEnMs() / 1000 }), expira: expira.toISOString() };
}

export function leerTokenDoc(token: string): TokenDoc {
  try {
    const payload = jwt.verify(token, SECRETO) as TokenDoc;
    if ((payload?.tipo !== 'venta' && payload?.tipo !== 'abono') || !Number.isInteger(payload?.id) || (payload?.id as number) <= 0) {
      throw new Error('Invalido');
    }
    return payload;
  } catch {
    throw new AppError(404, 'Enlace expirado o invalido');
  }
}

export async function bufferPdfVenta(idVenta: number): Promise<{ buffer: Buffer; nombre: string }> {
  return pdfVenta(idVenta);
}

export async function bufferPdfAbono(idAbono: number): Promise<{ buffer: Buffer; nombre: string }> {
  return pdfAbono(idAbono);
}

function condicionHistorial(filtro: FiltroHistorial, columna: string): string {
  return filtro.tipo === 'TODO' ? 'TRUE' : `${columna} >= now() - interval '${filtro.meses} months'`;
}

export interface FilaEstadoDeCuenta {
  tipo: 'venta' | 'viaje';
  id: number;
  folio: string;
  estado: string;
  total: number;
  saldo_pendiente: number;
  fecha: string;
  abonos: { id: number; monto: number; metodo: string; fecha: string }[];
}

export async function estadoDeCuentaCliente(clienteId: number): Promise<{
  total_adeudado: number;
  ventas: FilaEstadoDeCuenta[];
  viajes: FilaEstadoDeCuenta[];
}> {
  const filtro = await historialClienteMeses();
  const condVenta = condicionHistorial(filtro, 'v.fecha');
  const condViaje = condicionHistorial(filtro, 'j.fecha_salida');

  const [ventasRes, viajesRes] = await Promise.all([
    pool.query(
      `SELECT v.id, v.estado, v.total, v.saldo_pendiente, v.fecha, v.a_credito, v.recargo_pct, v.recargo_monto,
              COALESCE(json_agg(
                json_build_object('id', a.id, 'monto', a.monto, 'metodo', a.metodo, 'fecha', a.created_at)
                ORDER BY a.id
              ) FILTER (WHERE a.id IS NOT NULL), '[]') AS abonos
         FROM ventas v
         LEFT JOIN abonos a ON a.venta_id = v.id
        WHERE v.cliente_id = $1 AND (v.estado = 'PENDIENTE' OR (${condVenta}))
        GROUP BY v.id ORDER BY v.fecha DESC`,
      [clienteId]
    ),
    pool.query(
      `SELECT j.id, j.estado, j.total, j.saldo_pendiente, j.fecha_salida AS fecha, j.destino,
              COALESCE(json_agg(
                json_build_object('id', a.id, 'monto', a.monto, 'metodo', a.metodo, 'fecha', a.created_at)
                ORDER BY a.id
              ) FILTER (WHERE a.id IS NOT NULL), '[]') AS abonos
         FROM viajes j
         LEFT JOIN abonos a ON a.viaje_id = j.id
        WHERE j.cliente_id = $1 AND (j.estado = 'PENDIENTE' OR (${condViaje}))
        GROUP BY j.id ORDER BY j.fecha_salida DESC`,
      [clienteId]
    ),
  ]);

  const ventas = await Promise.all(
    (ventasRes.rows as { id: number; estado: string; total: number; saldo_pendiente: number; fecha: string; abonos: FilaEstadoDeCuenta['abonos'] }[]).map(async (v) => ({
      tipo: 'venta' as const,
      id: v.id,
      folio: await folioVenta(v.id, v.fecha),
      estado: v.estado,
      total: Number(v.total),
      saldo_pendiente: Number(v.saldo_pendiente),
      fecha: v.fecha,
      abonos: v.abonos,
    }))
  );

  const viajes = (viajesRes.rows as { id: number; estado: string; total: number; saldo_pendiente: number; fecha: string; destino: string; abonos: FilaEstadoDeCuenta['abonos'] }[]).map((v) => ({
    tipo: 'viaje' as const,
    id: v.id,
    folio: `VIAJ-${v.id}`,
    estado: v.estado,
    total: Number(v.total),
    saldo_pendiente: Number(v.saldo_pendiente),
    fecha: v.fecha,
    destino: v.destino,
    abonos: v.abonos,
  }));

  const adeudado = [...ventas, ...viajes].reduce((s, c) => s + (c.estado === 'PENDIENTE' ? Number(c.saldo_pendiente) : 0), 0);

  return { total_adeudado: adeudado, ventas, viajes };
}
