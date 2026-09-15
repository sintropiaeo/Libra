import { createClient } from '@/lib/supabase/server'
import ProductosCliente from '@/components/productos/productos-cliente'
import type { Perfil } from '@/lib/permisos'
import { puedeEditarProductos, esAdmin } from '@/lib/permisos'

export const metadata = { title: 'Productos — Libra' }

const PAGE_SIZE = 50

type SortField =
  | 'nombre' | 'codigo_interno' | 'precio_venta'
  | 'stock_actual' | 'unidad' | 'updated_at' | 'activo'
type SortDir   = 'asc' | 'desc'

const SORT_FIELDS: SortField[] = [
  'nombre', 'codigo_interno', 'precio_venta', 'stock_actual', 'unidad', 'updated_at', 'activo',
]

type Estado = 'activos' | 'inactivos' | 'todos'

export default async function ProductosPage({
  searchParams,
}: {
  searchParams: { q?: string; cat?: string; p?: string; sort?: string; dir?: string; estado?: string }
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const q       = searchParams.q?.trim()   ?? ''
  const cat     = searchParams.cat?.trim() ?? ''
  const estado  = (['activos', 'inactivos', 'todos'].includes(searchParams.estado ?? '')
    ? searchParams.estado : 'activos') as Estado
  const page    = Math.max(1, Number(searchParams.p ?? '1'))
  const sort    = (SORT_FIELDS.includes(searchParams.sort as SortField) ? searchParams.sort : 'nombre') as SortField
  const dir     = (searchParams.dir === 'desc' ? 'desc' : 'asc') as SortDir
  const from    = (page - 1) * PAGE_SIZE
  const to      = from + PAGE_SIZE - 1

  let query = supabase
    .from('productos')
    .select(`
      id, nombre, nombre_etiqueta, descripcion,
      categoria_id, precio_costo, precio_venta,
      stock_actual, stock_minimo,
      codigo_barras, codigo_interno, unidad, tipo, activo, permitir_venta_sin_stock,
      es_favorito, updated_at,
      categorias ( nombre ),
      presentaciones:producto_presentaciones ( count )
    `, { count: 'exact' })
    // nullsFirst:false → vacíos (ej. codigo_interno) siempre al final en asc y desc
    .order(sort, { ascending: dir === 'asc', nullsFirst: false })
    // desempate estable por id: evita filas duplicadas/salteadas entre páginas
    .order('id', { ascending: true })
    .range(from, to)

  if (q)   query = query.or(`nombre.ilike.%${q}%,codigo_barras.eq.${q},codigo_interno.ilike.%${q}%`)
  if (cat) query = query.eq('categoria_id', cat)
  if (estado === 'activos')   query = query.eq('activo', true)
  if (estado === 'inactivos') query = query.eq('activo', false)

  const [{ data: productosRaw, count }, { data: categorias }, { data: perfilData }] = await Promise.all([
    query,
    supabase.from('categorias').select('id, nombre').order('nombre'),
    supabase.from('perfiles').select('*').eq('user_id', user!.id).single(),
  ])

  return (
    <ProductosCliente
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      productos={(productosRaw as any) ?? []}
      total={count ?? 0}
      page={page}
      pageSize={PAGE_SIZE}
      categorias={categorias ?? []}
      puedeEditar={puedeEditarProductos(perfilData as Perfil | null)}
      esAdmin={esAdmin(perfilData as Perfil | null)}
      q={q}
      cat={cat}
      estado={estado}
      sort={sort}
      dir={dir}
    />
  )
}
