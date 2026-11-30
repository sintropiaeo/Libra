-- El dashboard calculaba "stock bajo" trayendo TODOS los productos activos y
-- comparando stock_actual < stock_minimo en JavaScript. Con ~32.000 productos,
-- la API de Supabase corta en 1000 filas por defecto (sin orden garantizado) —
-- cualquier producto fuera de esas primeras 1000 nunca se llegaba a comparar,
-- sin importar su stock real. Por eso avisos de stock bajo no aparecían.
--
-- Fix: columna calculada por Postgres. El filtro ahora lo hace la base
-- (WHERE stock_bajo = true), devuelve solo las filas que de verdad están
-- bajas — nunca se corta por el límite de filas.

ALTER TABLE productos
  ADD COLUMN stock_bajo boolean GENERATED ALWAYS AS (stock_actual < stock_minimo) STORED;

-- Índice parcial: la inmensa mayoría de las filas tiene stock_bajo = false,
-- así que el índice solo guarda las pocas que están en true.
CREATE INDEX idx_productos_stock_bajo ON productos (stock_bajo) WHERE stock_bajo = true;
