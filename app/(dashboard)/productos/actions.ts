'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { puedeEditarProductos, esAdmin } from '@/lib/permisos'
import type { Perfil } from '@/lib/permisos'
import { redondearPrecio } from '@/lib/utils'

type ActionResult = { error?: string; success?: boolean; bloqueadoPorHistorial?: boolean }

async function verificarEditorProductos() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from('perfiles').select('*').eq('user_id', user.id).single()
  const perfil = data as Perfil | null
  if (!puedeEditarProductos(perfil)) return null
  return { supabase, negocioId: perfil!.negocio_id }
}

// Presentaciones: gestión limitada a admin (RLS también lo exige)
async function verificarAdminProductos() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from('perfiles').select('*').eq('user_id', user.id).single()
  const perfil = data as Perfil | null
  if (!esAdmin(perfil)) return null
  return { supabase, negocioId: perfil!.negocio_id }
}

export async function crearProducto(formData: FormData): Promise<ActionResult> {
  const ctx = await verificarEditorProductos()
  if (!ctx) return { error: 'Sin permisos.' }
  const { supabase, negocioId } = ctx

  const { error } = await supabase.from('productos').insert({
    nombre:                   (formData.get('nombre') as string).trim(),
    nombre_etiqueta:          (formData.get('nombre_etiqueta') as string)?.trim() || null,
    descripcion:              (formData.get('descripcion') as string)?.trim() || null,
    categoria_id:             (formData.get('categoria_id') as string) || null,
    precio_costo:             Number(formData.get('precio_costo')),
    precio_venta:             Number(formData.get('precio_venta')),
    stock_actual:             Number(formData.get('stock_actual')),
    stock_minimo:             Number(formData.get('stock_minimo')),
    codigo_barras:            (formData.get('codigo_barras') as string)?.trim() || null,
    codigo_interno:           (formData.get('codigo_interno') as string)?.trim() || null,
    unidad:                   formData.get('unidad') as string,
    tipo:                     (formData.get('tipo') === 'servicio' ? 'servicio' : 'producto'),
    permitir_venta_sin_stock: formData.get('permitir_venta_sin_stock') === 'true',
    negocio_id:               negocioId,
  })

  if (error) return { error: error.message }
  revalidatePath('/productos')
  return { success: true }
}

export async function actualizarProducto(
  id: string,
  formData: FormData
): Promise<ActionResult> {
  const ctx = await verificarEditorProductos()
  if (!ctx) return { error: 'Sin permisos.' }
  const { supabase } = ctx

  const { error } = await supabase
    .from('productos')
    .update({
      nombre:                   (formData.get('nombre') as string).trim(),
      nombre_etiqueta:          (formData.get('nombre_etiqueta') as string)?.trim() || null,
      descripcion:              (formData.get('descripcion') as string)?.trim() || null,
      categoria_id:             (formData.get('categoria_id') as string) || null,
      precio_costo:             Number(formData.get('precio_costo')),
      precio_venta:             Number(formData.get('precio_venta')),
      stock_actual:             Number(formData.get('stock_actual')),
      stock_minimo:             Number(formData.get('stock_minimo')),
      codigo_barras:            (formData.get('codigo_barras') as string)?.trim() || null,
      codigo_interno:           (formData.get('codigo_interno') as string)?.trim() || null,
      unidad:                   formData.get('unidad') as string,
      tipo:                     (formData.get('tipo') === 'servicio' ? 'servicio' : 'producto'),
      permitir_venta_sin_stock: formData.get('permitir_venta_sin_stock') === 'true',
    })
    .eq('id', id)

  if (error) return { error: error.message }
  revalidatePath('/productos')
  return { success: true }
}

export async function toggleActivoProducto(
  id: string,
  activo: boolean
): Promise<ActionResult> {
  const ctx = await verificarEditorProductos()
  if (!ctx) return { error: 'Sin permisos.' }
  const { supabase } = ctx
  const { error } = await supabase
    .from('productos')
    .update({ activo })
    .eq('id', id)

  if (error) return { error: error.message }
  revalidatePath('/productos')
  return { success: true }
}

export async function toggleFavoritoProducto(
  id: string,
  esFavorito: boolean
): Promise<ActionResult> {
  const ctx = await verificarEditorProductos()
  if (!ctx) return { error: 'Sin permisos.' }
  const { supabase } = ctx
  const { error } = await supabase
    .from('productos')
    .update({ es_favorito: esFavorito })
    .eq('id', id)

  if (error) return { error: error.message }
  revalidatePath('/productos')
  revalidatePath('/ventas/nueva')
  return { success: true }
}

export async function eliminarProducto(id: string): Promise<ActionResult> {
  const ctx = await verificarEditorProductos()
  if (!ctx) return { error: 'Sin permisos.' }
  const { supabase } = ctx
  const { error } = await supabase.from('productos').delete().eq('id', id)
  if (error) {
    // 23503 = foreign_key_violation — el producto está en ventas/compras pasadas.
    // No se puede borrar sin perder ese historial; se ofrece desactivarlo en su lugar.
    if (error.code === '23503') {
      return {
        bloqueadoPorHistorial: true,
        error: 'Este producto tiene ventas o compras registradas — no se puede eliminar sin perder ese historial. Podés desactivarlo en su lugar: no va a aparecer más en la lista ni se va a poder vender, pero se conserva el historial y se puede reactivar cuando quieras.',
      }
    }
    return { error: error.message }
  }
  revalidatePath('/productos')
  revalidatePath('/ventas/nueva')
  return { success: true }
}

// ─── Presentaciones de producto (solo admin) ──────────────────────────────────

export type PresentacionInput = {
  nombre:        string
  cantidad_base: number
  precio_venta:  number
  codigo_barras: string | null
  activo:        boolean
}

export async function crearPresentacion(
  productoId: string,
  input: PresentacionInput
): Promise<{ error?: string; id?: string }> {
  const ctx = await verificarAdminProductos()
  if (!ctx) return { error: 'Solo un administrador puede gestionar presentaciones.' }
  const { supabase, negocioId } = ctx

  if (!input.nombre?.trim()) return { error: 'El nombre es obligatorio.' }
  if (!Number.isFinite(input.cantidad_base) || input.cantidad_base < 1) {
    return { error: 'La cantidad base debe ser 1 o más.' }
  }

  // Validar que el producto pertenece al negocio del usuario (regla 5)
  const { data: prod } = await supabase
    .from('productos').select('id').eq('id', productoId).eq('negocio_id', negocioId).maybeSingle()
  if (!prod) return { error: 'El producto no existe o no pertenece a este negocio.' }

  const { data, error } = await supabase
    .from('producto_presentaciones')
    .insert({
      producto_id:   productoId,
      nombre:        input.nombre.trim(),
      cantidad_base: Math.floor(input.cantidad_base),
      precio_venta:  redondearPrecio(input.precio_venta ?? 0),
      codigo_barras: input.codigo_barras?.trim() || null,
      activo:        input.activo ?? true,
      negocio_id:    negocioId,
    })
    .select('id')
    .single()

  if (error) return { error: error.message }
  revalidatePath('/productos')
  revalidatePath('/ventas/nueva')
  return { id: data.id }
}

export async function actualizarPresentacion(
  id: string,
  input: PresentacionInput
): Promise<ActionResult> {
  const ctx = await verificarAdminProductos()
  if (!ctx) return { error: 'Solo un administrador puede gestionar presentaciones.' }
  const { supabase, negocioId } = ctx

  if (!input.nombre?.trim()) return { error: 'El nombre es obligatorio.' }
  if (!Number.isFinite(input.cantidad_base) || input.cantidad_base < 1) {
    return { error: 'La cantidad base debe ser 1 o más.' }
  }

  const { error } = await supabase
    .from('producto_presentaciones')
    .update({
      nombre:        input.nombre.trim(),
      cantidad_base: Math.floor(input.cantidad_base),
      precio_venta:  redondearPrecio(input.precio_venta ?? 0),
      codigo_barras: input.codigo_barras?.trim() || null,
      activo:        input.activo ?? true,
    })
    .eq('id', id)
    .eq('negocio_id', negocioId)

  if (error) return { error: error.message }
  revalidatePath('/productos')
  revalidatePath('/ventas/nueva')
  return { success: true }
}

export async function eliminarPresentacion(id: string): Promise<ActionResult> {
  const ctx = await verificarAdminProductos()
  if (!ctx) return { error: 'Solo un administrador puede gestionar presentaciones.' }
  const { supabase, negocioId } = ctx

  const { error } = await supabase
    .from('producto_presentaciones')
    .delete()
    .eq('id', id)
    .eq('negocio_id', negocioId)

  if (error) {
    // FK ON DELETE RESTRICT: si la presentación ya fue usada en ventas/compras
    if (error.code === '23503') {
      return { error: 'No se puede eliminar: esta presentación ya se usó en ventas o compras. Desactivala en su lugar.' }
    }
    return { error: error.message }
  }
  revalidatePath('/productos')
  revalidatePath('/ventas/nueva')
  return { success: true }
}

// ─── Importación masiva ───────────────────────────────────────────────────────

export type ProductoImport = {
  nombre: string
  descripcion?: string | null
  precio_costo?: number
  precio_venta?: number
  stock_actual?: number
  stock_minimo?: number
  codigo_barras?: string | null
  codigo_interno?: string | null
  unidad?: string
  categoria_nombre?: string | null
}

export type ImportLoteResult = {
  insertados: number
  actualizados: number
  saltados: number
  error?: string
}

export async function importarLoteProductos(
  batch: ProductoImport[],
  onDuplicate: 'actualizar' | 'saltar'
): Promise<ImportLoteResult> {
  const ctx = await verificarEditorProductos()
  if (!ctx) return { insertados: 0, actualizados: 0, saltados: 0, error: 'Sin permisos.' }
  const { supabase, negocioId } = ctx

  // Resolver categorías únicas en este lote
  const setNombres = new Set(batch.map((p) => p.categoria_nombre).filter(Boolean) as string[])
  const nombresCategoria = Array.from(setNombres)
  const categoriaMap: Record<string, string> = {}
  if (nombresCategoria.length > 0) {
    const { data: cats } = await supabase
      .from('categorias')
      .select('id, nombre')
      .in('nombre', nombresCategoria)
    for (const c of cats ?? []) categoriaMap[c.nombre] = c.id
  }

  // Deduplicar el propio lote por código de barras (keep last occurrence)
  const batchDedup: ProductoImport[] = []
  const seenInBatch = new Set<string>()
  for (let i = batch.length - 1; i >= 0; i--) {
    const key = batch[i].codigo_barras?.trim() || null
    if (key) {
      if (seenInBatch.has(key)) continue
      seenInBatch.add(key)
    }
    batchDedup.unshift(batch[i])
  }

  // Detectar duplicados por código de barras contra la DB
  const codigosEnBatch = batchDedup
    .map((p) => p.codigo_barras?.trim())
    .filter((c): c is string => !!c)

  const existingMap: Record<string, string> = {}  // codigo_barras → id
  if (codigosEnBatch.length > 0) {
    const { data: existing } = await supabase
      .from('productos')
      .select('id, codigo_barras')
      .in('codigo_barras', codigosEnBatch)
    for (const p of existing ?? []) {
      if (p.codigo_barras) existingMap[p.codigo_barras] = p.id
    }
  }

  let insertados  = 0
  let actualizados = 0
  let saltados    = 0

  const toInsert: object[] = []
  const toUpdate: { id: string; data: object }[] = []

  for (const p of batchDedup) {
    const row = {
      nombre:                   p.nombre.trim(),
      descripcion:              p.descripcion?.trim()   || null,
      categoria_id:             (p.categoria_nombre && categoriaMap[p.categoria_nombre]) || null,
      precio_costo:             p.precio_costo  ?? 0,
      precio_venta:             p.precio_venta  ?? 0,
      stock_actual:             p.stock_actual  ?? 0,
      stock_minimo:             p.stock_minimo  ?? 5,
      codigo_barras:            p.codigo_barras?.trim() || null,
      codigo_interno:           p.codigo_interno?.trim() || null,
      unidad:                   p.unidad        || 'unidad',
      activo:                   true,
      permitir_venta_sin_stock: false,
      negocio_id:               negocioId,
    }

    const existingId = p.codigo_barras ? existingMap[p.codigo_barras] : undefined

    if (existingId) {
      if (onDuplicate === 'actualizar') {
        toUpdate.push({ id: existingId, data: row })
      } else {
        saltados++
      }
    } else {
      toInsert.push(row)
    }
  }

  // Insertar nuevos
  if (toInsert.length > 0) {
    const { error } = await supabase.from('productos').insert(toInsert)
    if (error) return { insertados, actualizados, saltados, error: error.message }
    insertados += toInsert.length
  }

  // Actualizar duplicados
  for (const { id, data } of toUpdate) {
    const { error } = await supabase.from('productos').update(data).eq('id', id)
    if (!error) actualizados++
  }

  if (insertados + actualizados + saltados === batch.length) {
    revalidatePath('/productos')
  }

  return { insertados, actualizados, saltados }
}
