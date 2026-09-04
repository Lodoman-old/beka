import { Router } from 'express';
import { pool } from '../db/pool';
import { AppError, envolver, paginacion } from '../utils/http';
import { firmarToken, necesitaAuth, necesitaRol, ROL_CLIENTE, verificarPassword } from '../services/auth.service';
import { buscarProductos } from '../services/catalogo.service';
import { crearPedido } from '../services/pedidos.service';
import { notificarAdminPedido } from '../services/whatsapp.service';
import { estadoDeCuentaCliente, nuevoTokenVenta, nuevoTokenAbono } from '../services/recibos.service';
import { historialClienteMeses } from '../services/sistema.service';

const router = Router();

interface ClientePortal {
  id: number;
  nombre: string;
  telefono: string | null;
  pass_hash_portal: string | null;
}

router.post(
  '/login',
  envolver(async (req, res) => {
    const { usuario, password, cliente_id } = req.body as {
      usuario?: string;
      password?: string;
      cliente_id?: number;
    };
    if (!usuario || !password) throw new AppError(400, 'Usuario y contraseña son obligatorios');
    const telefono = String(usuario).replace(/\D/g, '');
    if (!telefono) throw new AppError(400, 'Escribe tu número de teléfono como usuario');

    const coincide = async (id: number) => {
      const { rows } = await pool.query(
        `SELECT id, nombre, telefono, pass_hash_portal
           FROM clientes
          WHERE id = $1 AND activo = TRUE
            AND telefono IS NOT NULL AND REGEXP_REPLACE(telefono, $3, '', 'g') = $2`,
        [id, telefono, '\\D']
      );
      const candidato = rows[0] as ClientePortal | undefined;
      if (!candidato?.pass_hash_portal) return null;
      if (!(await verificarPassword(password, candidato.pass_hash_portal))) return null;
      return candidato;
    };

    if (cliente_id) {
      const elegido = await coincide(Number(cliente_id));
      if (!elegido) throw new AppError(401, 'Usuario o contraseña incorrectos');
      const token = firmarToken({ rol: ROL_CLIENTE, id: elegido.id, usuario: telefono });
      res.json({ token, rol: ROL_CLIENTE, nombre: elegido.nombre });
      return;
    }

    const { rows } = await pool.query(
      `SELECT id, nombre, telefono, pass_hash_portal
         FROM clientes
        WHERE activo = TRUE AND telefono IS NOT NULL
          AND REGEXP_REPLACE(telefono, $2, '', 'g') = $1
        ORDER BY nombre ASC`,
      [telefono, '\\D']
    );
    const candidatos = rows as ClientePortal[];

    let coincidencia: ClientePortal | null = null;
    for (const candidato of candidatos) {
      if (
        candidato.pass_hash_portal &&
        (await verificarPassword(password, candidato.pass_hash_portal))
      ) {
        coincidencia = candidato;
        break;
      }
    }
    if (!coincidencia) throw new AppError(401, 'Usuario o contraseña incorrectos');

    if (candidatos.length > 1) {
      res.json({
        requiere_seleccion: true,
        clientes: candidatos.map((c) => ({ id: c.id, nombre: c.nombre })),
      });
      return;
    }

    const token = firmarToken({ rol: ROL_CLIENTE, id: coincidencia.id, usuario: telefono });
    res.json({ token, rol: ROL_CLIENTE, nombre: coincidencia.nombre });
  })
);

router.get(
  '/mi-cuenta',
  necesitaAuth,
  necesitaRol(ROL_CLIENTE),
  envolver(async (_req, res) => {
    const claim = (res.locals as { claim: { id: number } }).claim;
    const { rows: clientes } = await pool.query(
      'SELECT id, nombre, telefono FROM clientes WHERE id = $1 AND activo = TRUE',
      [claim.id]
    );
    if (!clientes.length) throw new AppError(401, 'Cliente no encontrado');
    const cliente = clientes[0];

    const pendientes = await pool.query(
      `SELECT 'venta' AS tipo, v.id, v.total, v.saldo_pendiente, v.fecha, v.recargo_pct,
              COALESCE(json_agg(
                json_build_object('id', a.id, 'monto', a.monto, 'metodo', a.metodo, 'fecha', a.created_at)
                ORDER BY a.id
              ) FILTER (WHERE a.id IS NOT NULL), '[]') AS abonos
         FROM ventas v
         LEFT JOIN abonos a ON a.venta_id = v.id
        WHERE v.cliente_id = $1 AND v.saldo_pendiente > 0
        GROUP BY v.id
        UNION ALL
       SELECT 'viaje' AS tipo, j.id, j.total, j.saldo_pendiente, j.fecha_salida::TIMESTAMPTZ, NULL AS recargo_pct,
              COALESCE(json_agg(
                json_build_object('id', a.id, 'monto', a.monto, 'metodo', a.metodo, 'fecha', a.created_at)
                ORDER BY a.id
              ) FILTER (WHERE a.id IS NOT NULL), '[]') AS abonos
         FROM viajes j
         LEFT JOIN abonos a ON a.viaje_id = j.id
        WHERE j.cliente_id = $1 AND j.saldo_pendiente > 0
        GROUP BY j.id
        ORDER BY tipo, id`,
      [claim.id]
    );

    const cualquiera = pendientes.rows as { tipo: string; total: number; saldo_pendiente: number }[];
    const totalAdeudado = cualquiera.reduce((s, c) => s + Number(c.saldo_pendiente), 0);

    res.json({ cliente, cuentas: pendientes.rows, total_adeudado: Math.round(totalAdeudado * 100) / 100 });
  })
);

router.get(
  '/catalogo',
  necesitaAuth,
  necesitaRol(ROL_CLIENTE),
  envolver(async (req, res) => {
    const { limite, offset } = paginacion(req.query);
    const resultado = await buscarProductos({
      busqueda: typeof req.query.busqueda === 'string' ? req.query.busqueda : undefined,
      incluirInactivos: false,
      limite,
      offset,
    });
    res.json(resultado);
  })
);

router.post(
  '/pedidos',
  necesitaAuth,
  necesitaRol(ROL_CLIENTE),
  envolver(async (req, res) => {
    const claim = (res.locals as { claim: { id: number } }).claim;
    const items = req.body?.items as { producto_id?: number; cantidad?: number }[] | undefined;
    if (!Array.isArray(items) || items.length === 0) {
      throw new AppError(400, 'El pedido necesita al menos un articulo');
    }
    const normalizados = items.map((item) => ({
      producto_id: Number(item.producto_id),
      cantidad: Number(item.cantidad),
    }));
    const notas = typeof req.body?.notas === 'string' ? req.body.notas.trim() || null : null;
    const pedido = await crearPedido(claim.id, normalizados, notas, 'PORTAL') as {
      id: number; cliente_nombre: string; total?: number;
      detalles?: { producto_nombre: string; cantidad: number; precio_unitario: number }[];
    };

    let total = 0;
    const { rows: detalles } = await pool.query(
      `SELECT d.cantidad, d.precio_unitario, p.nombre AS producto_nombre
         FROM pedido_detalles d JOIN catalogo_productos p ON p.id = d.producto_id
        WHERE d.pedido_id = $1`,
      [pedido.id],
    );
    const itemsNotif = (detalles as { producto_nombre: string; cantidad: number; precio_unitario: number }[]).map((d) => {
      total += Number(d.precio_unitario) * d.cantidad;
      return d;
    });

    void notificarAdminPedido(pedido.id, pedido.cliente_nombre, itemsNotif, total);
    res.status(201).json(pedido);
  })
);

router.get(
  '/mis-pedidos',
  necesitaAuth,
  necesitaRol(ROL_CLIENTE),
  envolver(async (req, res) => {
    const claim = (res.locals as { claim: { id: number } }).claim;
    const { limite, offset } = paginacion(req.query);

    const [{ rows: totalRows }, { rows: pedidos }] = await Promise.all([
      pool.query('SELECT count(*)::int AS total FROM pedidos WHERE cliente_id = $1', [claim.id]),
      pool.query(
        `SELECT p.id, p.estado, p.notas, p.fecha,
                (SELECT COALESCE(SUM(d.cantidad * d.precio_unitario), 0)
                   FROM pedido_detalles d WHERE d.pedido_id = p.id) AS total_pedido,
                (SELECT count(*)::int FROM pedido_detalles d WHERE d.pedido_id = p.id) AS articulos_count
           FROM pedidos p
          WHERE p.cliente_id = $1
          ORDER BY p.fecha DESC
          LIMIT $2 OFFSET $3`,
        [claim.id, limite, offset],
      ),
    ]);

    const ids = pedidos.map((p: { id: number }) => p.id);
    let detallesMap: Record<number, { producto_nombre: string; cantidad: number; precio_unitario: number; imagen: string | null }[]> = {};
    if (ids.length) {
      const { rows: detalles } = await pool.query(
        `SELECT d.pedido_id, d.cantidad, d.precio_unitario, p.nombre AS producto_nombre, p.imagen
           FROM pedido_detalles d JOIN catalogo_productos p ON p.id = d.producto_id
          WHERE d.pedido_id = ANY($1)`,
        [ids],
      );
      for (const d of detalles as { pedido_id: number; producto_nombre: string; cantidad: number; precio_unitario: number; imagen: string | null }[]) {
        if (!detallesMap[d.pedido_id]) detallesMap[d.pedido_id] = [];
        detallesMap[d.pedido_id].push(d);
      }
    }

    const resultado = pedidos.map((p: Record<string, unknown>) => ({
      ...p,
      detalles: detallesMap[p.id as number] ?? [],
    }));

    res.json({ total: totalRows[0]?.total ?? 0, filas: resultado });
  })
);

router.get(
  '/mis-compras',
  necesitaAuth,
  necesitaRol(ROL_CLIENTE),
  envolver(async (req, res) => {
    const claim = (res.locals as { claim: { id: number } }).claim;
    const filtro = await historialClienteMeses();
    const cuenta = await estadoDeCuentaCliente(claim.id);
    res.json({ filtro, ...cuenta });
  })
);

router.post(
  '/comprobante',
  necesitaAuth,
  necesitaRol(ROL_CLIENTE),
  envolver(async (req, res) => {
    const claim = (res.locals as { claim: { id: number } }).claim;
    const { tipo, id } = req.body as { tipo?: string; id?: number };
    const entidad = Number(id);
    if (!Number.isInteger(entidad) || entidad <= 0 || (tipo !== 'venta' && tipo !== 'abono')) {
      throw new AppError(400, 'Tipo o id invalido');
    }

    // Verificar que el recurso pertenece al cliente y es visible
    if (tipo === 'venta') {
      const { rows } = await pool.query(
        `SELECT estado, fecha FROM ventas WHERE id = $1 AND cliente_id = $2`,
        [entidad, claim.id]
      );
      if (!rows.length) throw new AppError(404, 'Venta no encontrada');
      const venta = rows[0] as { estado: string; fecha: string };
      if (venta.estado !== 'PENDIENTE') {
        const filtro = await historialClienteMeses();
        if (filtro.tipo === 'MESES') {
          const corte = new Date(Date.now() - filtro.meses * 30 * 24 * 60 * 60 * 1000);
          if (new Date(venta.fecha) < corte) {
            throw new AppError(403, 'Este recibo ya no está disponible. Solicítalo al negocio.');
          }
        }
      }
      const t = nuevoTokenVenta(entidad);
      res.json({ tipo: 'venta', id: entidad, token: t.token, expira: t.expira });
      return;
    }

    // abono
    const { rows } = await pool.query(
      `SELECT a.id
         FROM abonos a
        WHERE a.id = $1
          AND (a.venta_id IN (SELECT id FROM ventas WHERE cliente_id = $2)
               OR a.viaje_id IN (SELECT id FROM viajes WHERE cliente_id = $2))`,
      [entidad, claim.id]
    );
    if (!rows.length) throw new AppError(404, 'Abono no encontrado');
    const t = nuevoTokenAbono(entidad);
    res.json({ tipo: 'abono', id: entidad, token: t.token, expira: t.expira });
  })
);

export default router;

