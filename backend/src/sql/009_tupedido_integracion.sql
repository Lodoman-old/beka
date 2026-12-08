-- Integracion BEKA <-> TuPedidoJR
-- 1) Estado de venta del catalogo (independiente del scraper de NICE)
ALTER TABLE catalogo_productos
  ADD COLUMN IF NOT EXISTS estado_venta TEXT NOT NULL DEFAULT 'AUTO';

ALTER TABLE catalogo_productos
  ADD COLUMN IF NOT EXISTS faltante_desde TIMESTAMPTZ;

ALTER TABLE catalogo_productos
  ADD COLUMN IF NOT EXISTS faltas_consecutivas INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_catalogo_estado_venta'
  ) THEN
    ALTER TABLE catalogo_productos
      ADD CONSTRAINT ck_catalogo_estado_venta
      CHECK (estado_venta IN ('AUTO', 'EN_EXISTENCIA', 'BAJO_PEDIDO', 'AGOTADO', 'OCULTO'));
  END IF;
END $$;

-- 2) Mapeo producto BEKA <-> articulo (menu_item) en TuPedido
CREATE TABLE IF NOT EXISTS tupedido_items (
  producto_id      INTEGER PRIMARY KEY REFERENCES catalogo_productos(id) ON DELETE CASCADE,
  menu_item_id     TEXT,
  publicado        BOOLEAN NOT NULL DEFAULT FALSE,
  disponibilidad   TEXT,
  actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3) Pedidos recibidos de TuPedido (idempotencia por order_id externo)
CREATE TABLE IF NOT EXISTS tupedido_pedidos (
  order_id      TEXT PRIMARY KEY,
  venta_id      INTEGER REFERENCES ventas(id) ON DELETE SET NULL,
  estado        TEXT,
  total         NUMERIC(12,2),
  pagado        BOOLEAN NOT NULL DEFAULT FALSE,
  payload       JSONB,
  recibido_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_tupedido_pedidos_venta ON tupedido_pedidos (venta_id);

-- 4) Cargos por uso de la plataforma (se liquidan despues contra el negocio)
CREATE TABLE IF NOT EXISTS tupedido_cargos (
  id          SERIAL PRIMARY KEY,
  venta_id    INTEGER REFERENCES ventas(id) ON DELETE SET NULL,
  concepto    TEXT NOT NULL,
  monto       NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (monto >= 0),
  estado      TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'LIQUIDADO')),
  referencia  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_tupedido_cargos_venta ON tupedido_cargos (venta_id);
CREATE INDEX IF NOT EXISTS ix_tupedido_cargos_estado ON tupedido_cargos (estado);
