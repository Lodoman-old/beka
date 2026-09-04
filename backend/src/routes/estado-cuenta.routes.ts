import { Router } from 'express';
import { pool } from '../db/pool';
import { AppError, envolver } from '../utils/http';
import { folioVenta } from '../services/sistema.service';
import { nuevoTokenVenta } from '../services/recibos.service';

const router = Router();

interface FilaCuenta {
  id: number;
  estado: string;
  total: number;
  saldo_pendiente: number;
  fecha: string;
  destino?: string;
  abonos: { id: number; monto: number; metodo: string; fecha: string }[];
}

router.get(
  '/:id/estado-cuenta',
  envolver(async (req, res) => {
    const clienteId = Number(req.params.id);
    if (!Number.isInteger(clienteId) || clienteId <= 0) throw new AppError(400, 'Cliente invalido');

    const { rows: clientes } = await pool.query(
      'SELECT id, nombre, telefono FROM clientes WHERE id = $1',
      [clienteId]
    );
    if (!clientes.length) throw new AppError(404, 'Cliente no encontrado');

    const [ventasRes, viajesRes] = await Promise.all([
      pool.query(
        `SELECT v.id, v.estado, v.total, v.saldo_pendiente, v.fecha,
                COALESCE(json_agg(
                  json_build_object('id', a.id, 'monto', a.monto, 'metodo', a.metodo, 'fecha', a.created_at)
                  ORDER BY a.id
                ) FILTER (WHERE a.id IS NOT NULL), '[]') AS abonos
           FROM ventas v
           LEFT JOIN abonos a ON a.venta_id = v.id
          WHERE v.cliente_id = $1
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
          WHERE j.cliente_id = $1
          GROUP BY j.id ORDER BY j.fecha_salida DESC`,
        [clienteId]
      ),
    ]);

    const ventas = await Promise.all(
      (ventasRes.rows as FilaCuenta[]).map(async (v) => ({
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
    const viajes = (viajesRes.rows as FilaCuenta[]).map((v) => ({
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

    const totalAdeudado = [...ventas, ...viajes].reduce(
      (s, c) => s + (c.estado === 'PENDIENTE' ? Number(c.saldo_pendiente) : 0),
      0
    );

    res.json({ cliente: clientes[0], ventas, viajes, total_adeudado: totalAdeudado });
  })
);

router.post(
  '/:id/comprobante',
  envolver(async (req, res) => {
    const clienteId = Number(req.params.id);
    const { tipo, ventaId } = req.body as { tipo?: string; ventaId?: number };
    if (!Number.isInteger(clienteId) || clienteId <= 0 || tipo !== 'venta' || !Number.isInteger(ventaId) || (ventaId as number) <= 0) {
      throw new AppError(400, 'Datos invalidos');
    }
    const { rows } = await pool.query('SELECT id FROM ventas WHERE id = $1 AND cliente_id = $2', [ventaId, clienteId]);
    if (!rows.length) throw new AppError(404, 'Venta no encontrada');
    const t = nuevoTokenVenta(ventaId as number);
    res.json({ tipo: 'venta', id: ventaId, token: t.token, expira: t.expira });
  })
);

export default router;
