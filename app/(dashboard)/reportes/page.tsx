import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import ReportesCliente from '@/components/reportes/reportes-cliente'
import type { Perfil } from '@/lib/permisos'
import { tieneAcceso } from '@/lib/permisos'

export const metadata = { title: 'Reportes — Libra' }

export default async function ReportesPage() {
  const supabase = createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: perfilData } = await supabase
    .from('perfiles').select('*').eq('user_id', user.id).single()
  if (!tieneAcceso(perfilData as Perfil | null, 'reportes')) redirect('/ventas/nueva')

  // Traemos el último año de ventas con items y costo de productos
  const fechaDesde = new Date()
  fechaDesde.setFullYear(fechaDesde.getFullYear() - 1)
  fechaDesde.setHours(0, 0, 0, 0)

  // La API de Supabase corta cada respuesta en 1000 filas. Con más de 1000
  // ventas en el último año, una sola consulta se queda corta — y como viene
  // ordenada de más vieja a más nueva, lo que se pierde son las ventas MÁS
  // RECIENTES (justo las que necesita la vista "Este mes", que es la que abre
  // por defecto). Se pagina hasta traerlas todas.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let ventasRaw: any[] = []
  let desde = 0
  const TAMANO_PAGINA = 1000
  while (true) {
    const { data, error } = await supabase
      .from('ventas')
      .select(`
        id, fecha, total, metodo_pago,
        venta_items (
          cantidad, precio_unitario, subtotal,
          productos ( id, nombre, precio_costo )
        )
      `)
      .gte('fecha', fechaDesde.toISOString())
      .order('fecha', { ascending: true })
      .range(desde, desde + TAMANO_PAGINA - 1)

    if (error || !data || data.length === 0) break
    ventasRaw = ventasRaw.concat(data)
    if (data.length < TAMANO_PAGINA) break
    desde += TAMANO_PAGINA
  }

  return <ReportesCliente ventas={ventasRaw} />
}
