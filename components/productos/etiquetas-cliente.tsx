'use client'

import { useState, useEffect, useRef, useTransition, useCallback } from 'react'
import Link from 'next/link'
import { ArrowLeft, Search, Plus, Trash2, Printer, Tag } from 'lucide-react'
import {
  buscarProductosParaEtiquetas,
  guardarCodigoGenerado,
  guardarNombreEtiqueta,
  type ProductoEtiqueta,
} from '@/app/(dashboard)/productos/etiquetas/actions'
import { getTextoEtiqueta, fontSizeEtiqueta, LIMITE_ETIQUETA } from '@/lib/etiquetas'

// ─── Tipos ────────────────────────────────────────────────────────────────────

type ItemEtiqueta = {
  producto:  ProductoEtiqueta
  cantidad:  number
  codigoEfectivo: string  // codigo_barras | codigo_interno | generado
  generado:  boolean      // true si fue generado (hay que guardarlo)
  texto:     string       // texto que va debajo del código (editable por tanda)
}

// Texto de etiqueta por defecto para un resultado de búsqueda.
function textoDefault(p: ProductoEtiqueta): string {
  return getTextoEtiqueta(
    { nombre: p.nombre, nombre_etiqueta: p.nombre_etiqueta },
    p.tipo === 'presentacion'
      ? { nombre: p.presentacion_nombre, cantidad_base: p.presentacion_cantidad_base }
      : null
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function generarCodigo(id: string, tipo: 'producto' | 'presentacion'): string {
  const num = parseInt(id.replace(/-/g, '').slice(-6), 16) % 100000
  // Prefijo distinto para presentaciones (LIP) así nunca choca con el código
  // interno de un producto (LIB) al escanear.
  const prefijo = tipo === 'presentacion' ? 'LIP' : 'LIB'
  return `${prefijo}${String(num).padStart(5, '0')}`
}

function resolverCodigo(p: ProductoEtiqueta): { codigo: string; generado: boolean } {
  if (p.codigo_barras)  return { codigo: p.codigo_barras,  generado: false }
  if (p.codigo_interno) return { codigo: p.codigo_interno,  generado: false }
  return { codigo: generarCodigo(p.id, p.tipo), generado: true }
}

const ARS = (v: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency', currency: 'ARS', maximumFractionDigits: 0,
  }).format(v)

// ─── BarcodeLabel: renderiza un SVG con JsBarcode ─────────────────────────────

function BarcodeLabel({ item }: { item: ItemEtiqueta }) {
  const svgRef = useRef<SVGSVGElement>(null)

  useEffect(() => {
    if (!svgRef.current) return
    import('jsbarcode').then(({ default: JsBarcode }) => {
      try {
        JsBarcode(svgRef.current!, item.codigoEfectivo, {
          format:       'CODE128',
          displayValue: true,
          fontSize:     9,
          textMargin:   2,
          height:       38,
          margin:       4,
          width:        1.4,
        })
      } catch {
        // código inválido para CODE128 — no renderiza barras pero no rompe
      }
    })
  }, [item.codigoEfectivo])

  return (
    <div
      className="etiqueta flex flex-col items-center justify-between px-1 py-1 border border-dashed border-slate-400 bg-white"
      style={{ width: '50mm', minHeight: '30mm', pageBreakInside: 'avoid', breakInside: 'avoid' }}
    >
      <svg ref={svgRef} className="w-full" />
      <p
        className="text-center font-semibold leading-tight mt-0.5"
        style={{ fontSize: `${fontSizeEtiqueta(item.texto, 8, 6)}pt`, maxWidth: '100%', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}
      >
        {item.texto}
      </p>
      <p className="font-bold mt-0.5" style={{ fontSize: '9pt' }}>
        {ARS(item.producto.precio_venta)}
      </p>
    </div>
  )
}

// ─── Componente principal ─────────────────────────────────────────────────────

export default function EtiquetasCliente() {
  // Sección 1 — Búsqueda
  const [query,        setQuery]        = useState('')
  const [resultados,   setResultados]   = useState<ProductoEtiqueta[]>([])
  const [buscando,     setBuscando]     = useState(false)
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set())
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [, startTransition] = useTransition()

  // Sección 2 — Lista
  const [lista, setLista] = useState<ItemEtiqueta[]>([])
  // Ítems (por producto.id) marcados para guardar su texto como predeterminado
  const [guardarPred, setGuardarPred] = useState<Set<string>>(new Set())

  // Sección 3 — Preview
  const [preview,    setPreview]    = useState(false)
  const [guardando,  setGuardando]  = useState(false)
  const [errorGuard, setErrorGuard] = useState<string | null>(null)

  // ─── Búsqueda con debounce ──────────────────────────────────────────────────

  const buscar = useCallback((q: string) => {
    if (!q.trim()) { setResultados([]); return }
    setBuscando(true)
    startTransition(async () => {
      const res = await buscarProductosParaEtiquetas(q)
      setResultados(res)
      setBuscando(false)
    })
  }, [])

  function handleQuery(e: React.ChangeEvent<HTMLInputElement>) {
    const v = e.target.value
    setQuery(v)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => buscar(v), 300)
  }

  // ─── Toggle selección ───────────────────────────────────────────────────────

  function toggleSeleccion(id: string) {
    setSeleccionados(prev => {
      const next = new Set(prev)
      if (next.has(id)) { next.delete(id) } else { next.add(id) }
      return next
    })
  }

  // ─── Agregar seleccionados a la lista ──────────────────────────────────────

  function agregarSeleccionados() {
    const nuevos = resultados
      .filter(p => seleccionados.has(p.id))
      .filter(p => !lista.some(i => i.producto.id === p.id))

    const items: ItemEtiqueta[] = nuevos.map(p => {
      const { codigo, generado } = resolverCodigo(p)
      return { producto: p, cantidad: 1, codigoEfectivo: codigo, generado, texto: textoDefault(p) }
    })

    setLista(prev => [...prev, ...items])
    setSeleccionados(new Set())
    setPreview(false)
  }

  // ─── Editar cantidad ────────────────────────────────────────────────────────

  function setCantidad(id: string, v: number) {
    setLista(prev =>
      prev.map(i => i.producto.id === id ? { ...i, cantidad: Math.min(50, Math.max(1, v)) } : i)
    )
    setPreview(false)
  }

  function eliminarDeLista(id: string) {
    setLista(prev => prev.filter(i => i.producto.id !== id))
    setGuardarPred(prev => { const n = new Set(prev); n.delete(id); return n })
    setPreview(false)
  }

  // ─── Editar el texto de la etiqueta (solo esta tanda) ───────────────────────

  function setTextoItem(id: string, valor: string) {
    setLista(prev => prev.map(i => i.producto.id === id ? { ...i, texto: valor } : i))
    setPreview(false)
  }

  function toggleGuardarPred(id: string) {
    setGuardarPred(prev => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id); else n.add(id)
      return n
    })
  }

  // ─── Generar etiquetas ──────────────────────────────────────────────────────

  async function generarEtiquetas() {
    setErrorGuard(null)
    setGuardando(true)

    // Guardar códigos generados en Supabase
    const generados = lista.filter(i => i.generado)
    for (const item of generados) {
      const { error } = await guardarCodigoGenerado(item.producto.id, item.codigoEfectivo, item.producto.tipo)
      if (error) {
        setErrorGuard(`Error al guardar código de ${item.producto.nombre}: ${error}`)
        setGuardando(false)
        return
      }
    }

    // Guardar nombres de etiqueta marcados como predeterminados (solo líneas base)
    const aGuardar = lista.filter(i => i.producto.tipo === 'producto' && guardarPred.has(i.producto.id))
    for (const item of aGuardar) {
      const { error } = await guardarNombreEtiqueta(item.producto.producto_id, item.texto)
      if (error) {
        setErrorGuard(`Error al guardar nombre de etiqueta de ${item.producto.nombre}: ${error}`)
        setGuardando(false)
        return
      }
    }

    setGuardando(false)
    setPreview(true)
  }

  // ─── Expandir items por cantidad ────────────────────────────────────────────

  const etiquetasExpandidas = lista.flatMap(i =>
    Array.from({ length: i.cantidad }, (_, idx) => ({ ...i, key: `${i.producto.id}-${idx}` }))
  )

  // ─── Imprimir via iframe (mismo patrón que ticket) ──────────────────────────

  async function handlePrint() {
    const { default: JsBarcode } = await import('jsbarcode')

    const labelsHTML = etiquetasExpandidas.map(item => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      try {
        JsBarcode(svg, item.codigoEfectivo, {
          format: 'CODE128', displayValue: true,
          fontSize: 9, textMargin: 2, height: 38, margin: 4, width: 1.4,
        })
      } catch { /* código inválido — etiqueta sin barras */ }
      const fs = fontSizeEtiqueta(item.texto, 7.5, 5.5)
      return `<div class="label">
        ${svg.outerHTML}
        <p class="nombre" style="font-size:${fs}pt">${item.texto}</p>
        <p class="precio">$${item.producto.precio_venta.toLocaleString('es-AR')}</p>
      </div>`
    }).join('')

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Etiquetas</title><style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:Arial,sans-serif}
.grid{display:flex;flex-wrap:wrap;gap:3mm}
.label{width:50mm;min-height:30mm;border:1px dashed #999;padding:2mm;break-inside:avoid;page-break-inside:avoid;display:flex;flex-direction:column;align-items:center;justify-content:space-between}
.label svg{width:100%}
.nombre{font-size:7.5pt;font-weight:600;text-align:center;margin-top:1mm;line-height:1.2;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.precio{font-size:9pt;font-weight:700;text-align:center;margin-top:1mm}
@media print{@page{size:A4;margin:10mm}}
</style></head><body><div class="grid">${labelsHTML}</div></body></html>`

    const iframe = document.createElement('iframe')
    iframe.style.cssText = 'position:fixed;visibility:hidden;width:0;height:0;border:0'
    document.body.appendChild(iframe)
    iframe.contentDocument!.open()
    iframe.contentDocument!.write(html)
    iframe.contentDocument!.close()
    iframe.contentWindow!.focus()
    setTimeout(() => {
      iframe.contentWindow!.print()
      setTimeout(() => document.body.removeChild(iframe), 2000)
    }, 300)
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  const inputCls = 'w-full px-3 py-2 text-sm rounded-lg border border-slate-200 text-slate-900 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

  return (
    <>
      {/* UI principal */}
      <div className="p-8 max-w-4xl mx-auto">

        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <Link
            href="/productos"
            className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Productos
          </Link>
          <span className="text-slate-300">/</span>
          <div className="flex items-center gap-2">
            <Tag className="w-5 h-5 text-slate-600" />
            <h1 className="text-xl font-bold text-slate-900">Imprimir etiquetas</h1>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* ─── Sección 1: Buscador ─────────────────────────────────────── */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">
              1. Buscar productos
            </h2>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                type="search"
                placeholder="Buscar por nombre, código interno o barras..."
                value={query}
                onChange={handleQuery}
                className={`${inputCls} pl-9`}
              />
            </div>

            {buscando && (
              <p className="text-xs text-slate-400 text-center py-4">Buscando...</p>
            )}

            {!buscando && resultados.length > 0 && (
              <div className="border border-slate-100 rounded-lg overflow-hidden">
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-50">
                  {resultados.map(p => {
                    const enLista = lista.some(i => i.producto.id === p.id)
                    return (
                      <label
                        key={p.id}
                        className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer transition-colors ${
                          enLista ? 'bg-slate-50 opacity-50 cursor-not-allowed' : 'hover:bg-blue-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={enLista}
                          checked={seleccionados.has(p.id)}
                          onChange={() => !enLista && toggleSeleccion(p.id)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-slate-800 truncate flex items-center gap-1.5">
                            <span className="truncate">{textoDefault(p)}</span>
                            {p.tipo === 'presentacion' && (
                              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-violet-700 bg-violet-100 rounded px-1.5 py-0.5">
                                presentación
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-500">
                            {p.codigo_barras ?? p.codigo_interno ?? 'Sin código'} · {ARS(p.precio_venta)}
                          </p>
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}

            {!buscando && query.trim() && resultados.length === 0 && (
              <p className="text-xs text-slate-400 text-center py-4">Sin resultados</p>
            )}

            <button
              onClick={agregarSeleccionados}
              disabled={seleccionados.size === 0}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4" />
              Agregar seleccionados ({seleccionados.size})
            </button>
          </div>

          {/* ─── Sección 2: Lista ────────────────────────────────────────── */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">
              2. Etiquetas a imprimir
            </h2>

            {lista.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center text-slate-400">
                <Tag className="w-8 h-8 mb-2 opacity-30" />
                <p className="text-sm">Aún no agregaste productos</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {lista.map(item => {
                  const largo    = item.texto.trim().length
                  const excede   = largo > LIMITE_ETIQUETA
                  const esBase   = item.producto.tipo === 'producto'
                  return (
                  <div key={item.producto.id} className="py-3 space-y-2">
                    {/* Fila 1: texto editable + cantidad + borrar */}
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={item.texto}
                            onChange={e => setTextoItem(item.producto.id, e.target.value)}
                            placeholder="Texto de la etiqueta"
                            className={`flex-1 min-w-0 px-2 py-1 text-sm text-slate-900 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${excede ? 'border-amber-300 bg-amber-50' : 'border-slate-200'}`}
                          />
                          {!esBase && (
                            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-violet-700 bg-violet-100 rounded px-1.5 py-0.5">
                              presentación
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <p className="text-xs text-slate-500 truncate">
                            {item.codigoEfectivo}
                            {item.generado && (
                              <span className="ml-1 text-amber-600 font-medium">(generado)</span>
                            )}
                          </p>
                          <span className={`text-[11px] shrink-0 ${excede ? 'text-amber-600 font-semibold' : 'text-slate-400'}`}>
                            {largo}/{LIMITE_ETIQUETA}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <label className="text-xs text-slate-500 mr-1">Cant.</label>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={item.cantidad}
                          onChange={e => setCantidad(item.producto.id, Number(e.target.value))}
                          className="w-14 px-2 py-1 text-sm text-center border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <button
                        onClick={() => eliminarDeLista(item.producto.id)}
                        className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Fila 2: guardar predeterminado (solo producto base) */}
                    {esBase ? (
                      <label className="flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer w-fit">
                        <input
                          type="checkbox"
                          checked={guardarPred.has(item.producto.id)}
                          onChange={() => toggleGuardarPred(item.producto.id)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        Guardar como nombre de etiqueta predeterminado
                      </label>
                    ) : (
                      <p className="text-[11px] text-slate-400">
                        Para fijar el nombre corto, editá el producto base o su presentación.
                      </p>
                    )}

                    {excede && (
                      <p className="text-[11px] text-amber-600">
                        Texto largo: al imprimir se achica la fuente para que entre (no se corta con “…”).
                      </p>
                    )}
                  </div>
                  )
                })}
              </div>
            )}

            {lista.length > 0 && (
              <div className="space-y-2 pt-1">
                <p className="text-xs text-slate-400 text-right">
                  {etiquetasExpandidas.length} etiqueta{etiquetasExpandidas.length !== 1 ? 's' : ''} en total
                </p>
                {errorGuard && (
                  <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {errorGuard}
                  </p>
                )}
                <button
                  onClick={generarEtiquetas}
                  disabled={guardando}
                  className="w-full px-4 py-2.5 text-sm font-semibold bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-lg transition-colors"
                >
                  {guardando ? 'Guardando...' : 'Generar etiquetas para imprimir'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* ─── Sección 3: Preview ────────────────────────────────────────── */}
        {preview && (
          <div className="mt-6 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">
                3. Vista previa — {etiquetasExpandidas.length} etiqueta{etiquetasExpandidas.length !== 1 ? 's' : ''}
              </h2>
              <button
                onClick={handlePrint}
                className="flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
              >
                <Printer className="w-4 h-4" />
                Imprimir
              </button>
            </div>

            <div className="flex flex-wrap gap-3 p-3 bg-slate-50 rounded-lg border border-slate-100">
              {etiquetasExpandidas.map(item => (
                <BarcodeLabel key={item.key} item={item} />
              ))}
            </div>

            <p className="text-xs text-slate-400 text-center">
              Se abrirá el diálogo de impresión con las etiquetas listas · Layout A4
            </p>
          </div>
        )}
      </div>
    </>
  )
}
