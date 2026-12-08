import { pool } from '../db/pool';
import { AppError } from '../utils/http';
import { guardarValor, obtenerValor, apiUrl, tupedidoConfig, type EstadoVenta } from './sistema.service';

export type Disponibilidad = 'in_stock' | 'preorder' | 'out_of_stock';

export interface ItemCatalogo {
  sku: string;
  nombre: string;
  descripcion?: string | null;
  precio: number;
  imagen?: string | null;
  availability_status: Disponibilidad;
  lead_time_days?: number;
}

export interface PedidoExternoItem {
  sku?: string | null;
  nombre?: string | null;
  cantidad?: number;
  precio_unitario?: number;
}

export interface PedidoExterno {
  order_id: string;
  cliente?: {
    nombre?: string | null;
    telefono?: string | null;
    direccion?: string | null;
  };
  items?: PedidoExternoItem[];
  subtotal?: number;
  envio?: number;
  descuento?: number;
  total?: number;
  pagado?: boolean;
  estado?: string | null;
  metodo_pago?: string | null;
  comision_plataforma?: number;
  fecha?: string | null;
}

export function disponibilidadDe(estadoVenta: string, activo: boolean): Disponibilidad | null {
  switch (estadoVenta as EstadoVenta) {
    case 'OCULTO':
      return null;
    case 'AGOTADO':
      return 'out_of_stock';
    case 'BAJO_PEDIDO':
      return 'preorder';
    case 'EN_EXISTENCIA':
      return 'in_stock';
    case 'AUTO':
    default:
      return activo ? 'in_stock' : 'out_of_stock';
  }
}

const CLOUDINARY_IMG_TRANSFORM = 'w_600,h_600,c_fill,g_auto,q_auto,f_auto';

function estandarizarImagen(url: string): string {
  if (!/res\.cloudinary\.com\//i.test(url)) return url;
  const marcador = '/image/upload/';
  const indice = url.indexOf(marcador);
  if (indice === -1) return url;
  const resto = url.slice(indice + marcador.length);
  const primerSegmento = resto.split('/')[0] ?? '';
  const yaTransformada =
    /^[a-z]{1,4}_[^/]*/i.test(primerSegmento) || primerSegmento.includes(',');
  if (yaTransformada) return url;
  return `${url.slice(0, indice + marcador.length)}${CLOUDINARY_IMG_TRANSFORM}/${resto}`;
}

function normalizarImagen(imagen: string | null, base: string): string | null {
  if (!imagen) return null;
  const valor = imagen.trim();
  if (!valor) return null;
  let absoluta: string;
  if (/^https?:\/\//i.test(valor)) absoluta = valor;
  else if (valor.startsWith('//')) absoluta = `https:${valor}`;
  else if (valor.startsWith('/') && base) absoluta = `${base}${valor}`;
  else absoluta = valor;
  return estandarizarImagen(absoluta);
}

async function pedirTuPedido<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const cfg = await tupedidoConfig();
  if (!cfg.habilitado) throw new AppError(400, 'La integracion con TuPedido esta deshabilitada');
  if (!cfg.url) throw new AppError(400, 'Falta configurar TUPEDIDO_URL');
  if (!cfg.apiKey) throw new AppError(400, 'Falta configurar TUPEDIDO_API_KEY');

  const url = `${cfg.url}${ruta}`;
  const control = new AbortController();
  const temporizador = setTimeout(() => control.abort(), 20_000);
  try {
    const res = await fetch(url, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': cfg.apiKey,
      },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      signal: control.signal,
    });
    const texto = await res.text();
    if (!res.ok) {
      throw new AppError(502, `TuPedido respondio ${res.status}: ${texto.slice(0, 300)}`);
    }
    return (texto ? JSON.parse(texto) : {}) as T;
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(502, `No se pudo contactar a TuPedido: ${(e as Error).message}`);
  } finally {
    clearTimeout(temporizador);
  }
}

export async function publicarCatalogo(): Promise<{
  publicados: number;
  en_existencia: number;
  bajo_pedido: number;
  agotados: number;
  mapeados: number;
}> {
  const cfg = await tupedidoConfig();
  if (!cfg.negocioId) throw new AppError(400, 'Falta configurar TUPEDIDO_NEGOCIO_ID');

  const { rows } = await pool.query(
    `SELECT id, sku, nombre, talla, color, precio_publico, imagen, activo, estado_venta
       FROM catalogo_productos
      WHERE estado_venta <> 'OCULTO'
        AND (
          activo = TRUE
          OR estado_venta IN ('EN_EXISTENCIA', 'BAJO_PEDIDO', 'AGOTADO')
        )
      ORDER BY id`
  );

  const leadTime = Number(await obtenerValor('TUPEDIDO_DIAS_BAJO_PEDIDO')) || 5;
  const baseApi = await apiUrl();
  const items: ItemCatalogo[] = [];
  const porProducto = new Map<number, ItemCatalogo>();
  let enExistencia = 0;
  let bajoPedido = 0;
  let agotados = 0;

  for (const fila of rows) {
    const disponibilidad = disponibilidadDe(String(fila.estado_venta), Boolean(fila.activo));
    if (!disponibilidad) continue;
    const nombre = `${fila.nombre}${fila.talla ? ` · ${fila.talla}` : ''}${fila.color ? ` · ${fila.color}` : ''}`;
    const item: ItemCatalogo = {
      sku: String(fila.sku),
      nombre,
      precio: Number(fila.precio_publico),
      imagen: normalizarImagen(fila.imagen ? String(fila.imagen) : null, baseApi),
      availability_status: disponibilidad,
      lead_time_days: disponibilidad === 'preorder' ? leadTime : 0,
    };
    items.push(item);
    porProducto.set(Number(fila.id), item);
    if (disponibilidad === 'in_stock') enExistencia += 1;
    else if (disponibilidad === 'preorder') bajoPedido += 1;
    else agotados += 1;
  }

  if (!items.length) {
    return { publicados: 0, en_existencia: 0, bajo_pedido: 0, agotados: 0, mapeados: 0 };
  }

  const respuesta = await pedirTuPedido<{
    items?: { sku: string; menu_item_id?: string; availability_status?: string }[];
  }>('PUT', '/api/integracion/catalogo', {
    negocio_id: cfg.negocioId,
    reemplazar: true,
    items,
  });

  const porSku = new Map<string, string>();
  for (const it of respuesta.items ?? []) {
    if (it?.sku && it.menu_item_id) porSku.set(String(it.sku), String(it.menu_item_id));
  }

  for (const [productoId, item] of porProducto) {
    await pool.query(
      `INSERT INTO tupedido_items (producto_id, menu_item_id, publicado, disponibilidad, actualizado_en)
       VALUES ($1, $2, TRUE, $3, now())
       ON CONFLICT (producto_id) DO UPDATE
         SET menu_item_id = COALESCE(EXCLUDED.menu_item_id, tupedido_items.menu_item_id),
             publicado = TRUE,
             disponibilidad = EXCLUDED.disponibilidad,
             actualizado_en = now()`,
      [productoId, porSku.get(item.sku) ?? null, item.availability_status]
    );
  }

  await guardarValor('TUPEDIDO_ULTIMA_PUBLICACION', new Date().toISOString());

  return {
    publicados: items.length,
    en_existencia: enExistencia,
    bajo_pedido: bajoPedido,
    agotados,
    mapeados: porSku.size,
  };
}

export async function crearEnvio(
  ventaId: number,
  datos?: { telefono?: string; direccion?: string; notas?: string }
): Promise<Record<string, unknown>> {
  const cfg = await tupedidoConfig();
  if (!cfg.negocioId) throw new AppError(400, 'Falta configurar TUPEDIDO_NEGOCIO_ID');

  const { rows } = await pool.query(
    `SELECT v.id, v.total, v.fecha, c.nombre, c.telefono, c.direccion
       FROM ventas v JOIN clientes c ON c.id = v.cliente_id
      WHERE v.id = $1`,
    [ventaId]
  );
  if (!rows.length) throw new AppError(404, 'Venta no encontrada');
  const venta = rows[0];

  const telefono = (datos?.telefono ?? venta.telefono ?? '') as string;
  const direccion = (datos?.direccion ?? venta.direccion ?? '') as string;
  if (!direccion.trim()) {
    throw new AppError(400, 'La venta no tiene direccion de entrega; captura una para el envio');
  }

  const respuesta = await pedirTuPedido<Record<string, unknown>>('POST', '/api/integracion/envios', {
    negocio_id: cfg.negocioId,
    referencia: `BEKA-VENTA-${ventaId}`,
    cliente: {
      nombre: venta.nombre ? String(venta.nombre) : 'Cliente BEKA',
      telefono,
      direccion,
    },
    subtotal_producto: Number(venta.total),
    cobrar_envio: true,
    notas: datos?.notas ?? `Entrega de venta BEKA #${ventaId}`,
  });

  const comision = Number(respuesta?.comision_plataforma ?? 0);
  if (Number.isFinite(comision) && comision > 0) {
    await pool.query(
      `INSERT INTO tupedido_cargos (venta_id, concepto, monto, referencia)
       VALUES ($1, 'COMISION_PLATAFORMA', $2, $3)`,
      [ventaId, comision, `BEKA-VENTA-${ventaId}`]
    );
  }

  return respuesta;
}

async function obtenerProductoParaItem(
  client: import('pg').PoolClient,
  item: PedidoExternoItem,
  orderId: string,
  indice: number
): Promise<{ productoId: number; precioCosto: number }> {
  const sku = String(item.sku ?? '').trim();
  const precioUnitario = Number(item.precio_unitario) || 0;

  if (sku) {
    const existente = await client.query(
      'SELECT id, precio_costo FROM catalogo_productos WHERE sku = $1',
      [sku]
    );
    if (existente.rowCount) {
      return {
        productoId: existente.rows[0].id as number,
        precioCosto: Number(existente.rows[0].precio_costo) || 0,
      };
    }
  }

  const skuFinal = sku || `TUPEDIDO-${orderId}-${indice}`;
  const nuevo = await client.query(
    `INSERT INTO catalogo_productos
       (sku, nombre, precio_costo, precio_publico, margen_aplicado, origen, activo, estado_venta)
     VALUES ($1, $2, 0, $3, 0, 'TUPEDIDO', TRUE, 'AUTO')
     RETURNING id`,
    [skuFinal, item.nombre || skuFinal, precioUnitario]
  );
  return { productoId: nuevo.rows[0].id as number, precioCosto: 0 };
}

export async function registrarPedidoExterno(payload: PedidoExterno): Promise<{
  venta_id: number | null;
  duplicado: boolean;
}> {
  const orderId = String(payload?.order_id ?? '').trim();
  if (!orderId) throw new AppError(400, 'El pedido externo no trae order_id');
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) throw new AppError(400, 'El pedido externo no trae items');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const previo = await client.query(
      'SELECT venta_id FROM tupedido_pedidos WHERE order_id = $1',
      [orderId]
    );
    if (previo.rowCount) {
      await client.query('ROLLBACK');
      return { venta_id: previo.rows[0].venta_id as number | null, duplicado: true };
    }

    const telefono = String(payload.cliente?.telefono ?? '').trim();
    const direccion = String(payload.cliente?.direccion ?? '').trim();

    let clienteId: number | null = null;
    if (telefono) {
      const encontrado = await client.query('SELECT id FROM clientes WHERE telefono = $1', [telefono]);
      if (encontrado.rowCount) clienteId = encontrado.rows[0].id as number;
    }
    if (!clienteId) {
      const creado = await client.query(
        `INSERT INTO clientes (nombre, telefono, direccion)
         VALUES ($1, $2, $3) RETURNING id`,
        [
          String(payload.cliente?.nombre ?? '').trim() || 'Cliente TuPedido',
          telefono || null,
          direccion || null,
        ]
      );
      clienteId = creado.rows[0].id as number;
    }

    const detalles: { productoId: number; cantidad: number; precioUnitario: number; precioCosto: number }[] = [];
    let subtotal = 0;
    let costoTotal = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const cantidad = Math.max(1, Math.trunc(Number(item.cantidad) || 1));
      const precioUnitario = Number(item.precio_unitario) || 0;
      const producto = await obtenerProductoParaItem(client, item, orderId, i);
      detalles.push({ productoId: producto.productoId, cantidad, precioUnitario, precioCosto: producto.precioCosto });
      subtotal += precioUnitario * cantidad;
      costoTotal += producto.precioCosto * cantidad;
    }

    const totalDeclarado = Number(payload.total);
    const total = Number.isFinite(totalDeclarado) && totalDeclarado > 0 ? totalDeclarado : subtotal;
    const pagado = Boolean(payload.pagado);
    const estado = pagado ? 'LIQUIDADO' : 'PENDIENTE';
    const saldo = pagado ? 0 : total;

    const fecha = payload.fecha && !Number.isNaN(Date.parse(payload.fecha))
      ? new Date(payload.fecha)
      : new Date();

    const venta = await client.query(
      `INSERT INTO ventas
         (cliente_id, estado, total, costo_total, saldo_pendiente, notas, registrado_por, fecha)
       VALUES ($1, $2, $3, $4, $5, $6, 'TUPEDIDO', $7)
       RETURNING id`,
      [clienteId, estado, total, costoTotal, saldo, `TuPedidoJR ${orderId}`, fecha]
    );
    const ventaId = venta.rows[0].id as number;

    for (const detalle of detalles) {
      await client.query(
        `INSERT INTO venta_detalles
           (venta_id, producto_id, cantidad, precio_unitario, precio_costo_unitario)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (venta_id, producto_id) DO UPDATE
           SET cantidad = venta_detalles.cantidad + EXCLUDED.cantidad`,
        [ventaId, detalle.productoId, detalle.cantidad, detalle.precioUnitario, detalle.precioCosto]
      );
    }

    await client.query(
      `INSERT INTO tupedido_pedidos (order_id, venta_id, estado, total, pagado, payload)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [orderId, ventaId, payload.estado ?? estado, total, pagado, payload]
    );

    const comision = Number(payload.comision_plataforma ?? 0);
    if (Number.isFinite(comision) && comision > 0) {
      await client.query(
        `INSERT INTO tupedido_cargos (venta_id, concepto, monto, referencia)
         VALUES ($1, 'COMISION_PLATAFORMA', $2, $3)`,
        [ventaId, comision, orderId]
      );
    }

    await client.query('COMMIT');
    return { venta_id: ventaId, duplicado: false };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

export async function sincronizarPedidos(): Promise<{
  revisados: number;
  nuevos: number;
  duplicados: number;
  desde: string;
}> {
  const cfg = await tupedidoConfig();
  if (!cfg.negocioId) throw new AppError(400, 'Falta configurar TUPEDIDO_NEGOCIO_ID');

  const desde = (await obtenerValor('TUPEDIDO_ULTIMA_SYNC')) || '1970-01-01T00:00:00.000Z';
  const ruta = `/api/integracion/pedidos?negocio_id=${encodeURIComponent(cfg.negocioId)}&desde=${encodeURIComponent(desde)}`;
  const respuesta = await pedirTuPedido<{ pedidos?: PedidoExterno[] } | PedidoExterno[]>('GET', ruta);
  const pedidos = Array.isArray(respuesta) ? respuesta : (respuesta.pedidos ?? []);

  let nuevos = 0;
  let duplicados = 0;
  for (const pedido of pedidos) {
    const resultado = await registrarPedidoExterno(pedido);
    if (resultado.duplicado) duplicados += 1;
    else nuevos += 1;
  }

  await guardarValor('TUPEDIDO_ULTIMA_SYNC', new Date().toISOString());
  return { revisados: pedidos.length, nuevos, duplicados, desde };
}

export async function estadoIntegracion(): Promise<Record<string, unknown>> {
  const cfg = await tupedidoConfig();
  const [items, pedidos, cargos, ultimaPublicacion, ultimaSync] = await Promise.all([
    pool.query('SELECT count(*)::int AS n FROM tupedido_items WHERE publicado'),
    pool.query('SELECT count(*)::int AS n FROM tupedido_pedidos'),
    pool.query(
      `SELECT COALESCE(SUM(monto), 0)::numeric(12,2) AS total
         FROM tupedido_cargos WHERE estado = 'PENDIENTE'`
    ),
    obtenerValor('TUPEDIDO_ULTIMA_PUBLICACION'),
    obtenerValor('TUPEDIDO_ULTIMA_SYNC'),
  ]);

  return {
    habilitado: cfg.habilitado,
    url: cfg.url,
    negocio_id: cfg.negocioId,
    tiene_api_key: Boolean(cfg.apiKey),
    tiene_webhook_secret: Boolean(cfg.webhookSecret),
    items_publicados: items.rows[0]?.n ?? 0,
    pedidos_recibidos: pedidos.rows[0]?.n ?? 0,
    cargos_pendientes: Number(cargos.rows[0]?.total ?? 0),
    ultima_publicacion: ultimaPublicacion,
    ultima_sincronizacion: ultimaSync,
  };
}
