<script setup lang="ts">
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type * as GeoJSON from 'geojson'
import type { GeoJSONSource, Map as MlMap, Marker } from 'maplibre-gl'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useAppState } from '@/composables/useAppState'
import { scoreTone, shortName, useCompanies } from '@/composables/useCompanies'

// MapLibre v6 builds its worker URL at runtime, which bundlers can't see; point it at the copied file.
maplibregl.setWorkerUrl(workerUrl)

const props = defineProps<{ leftInset: number }>()

const { isDark, selectedCvr, flyTarget, view, query } = useAppState()
const { result, selectedCompany, selectedScore } = useCompanies()

const el = ref<HTMLDivElement>()
let map: MlMap | undefined
let markers: Marker[] = []

const STYLE = {
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
}
const DK_BOUNDS: [[number, number], [number, number]] = [[8.05, 54.56], [12.7, 57.76]]
const TOP_N = 6

const palette = () => isDark.value
  ? { strong: '#4ade80', possible: '#2dd4bf', low: '#6b7280', sel: '#f59e0b', stroke: '#111418', cluster: '#1a1f26', clusterText: '#e5e5e5' }
  : { strong: '#15803d', possible: '#0d9488', low: '#a1a1aa', sel: '#d97706', stroke: '#ffffff', cluster: '#ffffff', clusterText: '#18181b' }

function pointsGeoJSON(): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: result.value.items.map(({ company: c, score }) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      properties: { cvr: c.cvr, name: c.name, score, tone: scoreTone(score) },
    })),
  }
}

function arcsGeoJSON(): GeoJSON.FeatureCollection {
  const shown = new Set([...result.value.items.slice(0, TOP_N).map(x => x.company.cvr), selectedCvr.value])
  const features: GeoJSON.Feature[] = []
  for (const { company: c } of result.value.items) {
    if (!c.movedFrom || !shown.has(c.cvr)) continue
    const [a, b] = c.movedFrom
    const mx = (a + c.lat) / 2 + 0.12
    const my = (b + c.lon) / 2
    const coords: [number, number][] = []
    for (let t = 0; t <= 1.0001; t += 0.05) {
      coords.push([
        (1 - t) ** 2 * b + 2 * (1 - t) * t * my + t * t * c.lon,
        (1 - t) ** 2 * a + 2 * (1 - t) * t * mx + t * t * c.lat,
      ])
    }
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: { sel: c.cvr === selectedCvr.value } })
  }
  return { type: 'FeatureCollection', features }
}

function addLayers() {
  if (!map) return
  const p = palette()
  const toneColor: maplibregl.ExpressionSpecification = ['match', ['get', 'tone'], 'strong', p.strong, 'possible', p.possible, p.low]

  map.addSource('companies', {
    type: 'geojson',
    data: pointsGeoJSON(),
    cluster: true,
    clusterRadius: 44,
    clusterMaxZoom: 9,
    clusterProperties: { maxScore: ['max', ['get', 'score']] },
  })
  map.addSource('arcs', { type: 'geojson', data: arcsGeoJSON() })

  map.addLayer({
    id: 'arcs',
    type: 'line',
    source: 'arcs',
    paint: {
      'line-color': p.sel,
      'line-width': ['case', ['get', 'sel'], 2.5, 1.5],
      'line-opacity': ['case', ['get', 'sel'], 1, 0.6],
      'line-dasharray': [2, 2],
    },
  })
  map.addLayer({
    id: 'clusters',
    type: 'circle',
    source: 'companies',
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': p.cluster,
      'circle-opacity': 0.95,
      'circle-radius': ['step', ['get', 'point_count'], 13, 10, 17, 40, 22],
      'circle-stroke-width': 3,
      'circle-stroke-color': ['step', ['get', 'maxScore'], p.low, 35, p.possible, 60, p.strong],
    },
  })
  map.addLayer({
    id: 'cluster-count',
    type: 'symbol',
    source: 'companies',
    filter: ['has', 'point_count'],
    layout: {
      'text-field': ['get', 'point_count_abbreviated'],
      'text-font': ['Montserrat SemiBold', 'Open Sans Bold', 'Noto Sans Regular'],
      'text-size': 12,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': p.clusterText },
  })
  map.addLayer({
    id: 'points',
    type: 'circle',
    source: 'companies',
    filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-color': toneColor,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 4, 12, 6, 15, 8],
      'circle-stroke-width': 1.5,
      'circle-stroke-color': p.stroke,
    },
  })
}

function addHandlers() {
  if (!map) return
  map!.on('click', 'clusters', async (e) => {
    const f = e.features?.[0]
    if (!f || !map) return
    const src = map.getSource('companies') as GeoJSONSource
    const zoom = await src.getClusterExpansionZoom(f.properties.cluster_id)
    map.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom })
  })
  map!.on('click', 'points', (e) => {
    const cvr = e.features?.[0]?.properties?.cvr
    if (cvr) selectedCvr.value = String(cvr)
  })
  for (const id of ['clusters', 'points']) {
    map!.on('mouseenter', id, () => { map!.getCanvas().style.cursor = 'pointer' })
    map!.on('mouseleave', id, () => { map!.getCanvas().style.cursor = '' })
  }
}

function renderMarkers() {
  if (!map) return
  for (const m of markers) m.remove()
  markers = []
  const p = palette()
  const top = result.value.items.slice(0, TOP_N)
  // The selected company gets a marker even when it falls outside the current filters.
  const sel = selectedCompany.value && selectedCompany.value.cvr === selectedCvr.value
    ? { company: selectedCompany.value, score: selectedScore.value }
    : undefined
  const list = sel && !top.some(x => x.company.cvr === sel.company.cvr) ? [...top, sel] : top
  for (const { company: c, score } of list) {
    const isSel = c.cvr === selectedCvr.value
    const node = document.createElement('div')
    node.className = `pin${isSel ? ' sel' : ''}`
    node.style.width = node.style.height = '16px'
    node.style.setProperty('--c', isSel ? p.sel : p[scoreTone(score)])
    node.title = `${c.name}, score ${score}`
    node.innerHTML = '<i></i><b></b>'
    node.querySelector('b')!.textContent = shortName(c.name)
    node.addEventListener('click', (e) => {
      e.stopPropagation()
      selectedCvr.value = c.cvr
    })
    markers.push(new maplibregl.Marker({ element: node }).setLngLat([c.lon, c.lat]).addTo(map))
  }
}

function refreshData() {
  if (!map?.isStyleLoaded()) return
  ;(map.getSource('companies') as GeoJSONSource | undefined)?.setData(pointsGeoJSON())
  ;(map.getSource('arcs') as GeoJSONSource | undefined)?.setData(arcsGeoJSON())
  renderMarkers()
}

// Keep Denmark clear of the floating list panel: left of the map on desktop, on top on phones.
function fitPadding() {
  const wide = window.innerWidth > 760
  const h = el.value?.clientHeight ?? 600
  return wide
    ? { top: 20, bottom: 20, right: 20, left: props.leftInset + 20 }
    : { top: Math.round(h * 0.48), bottom: 10, right: 10, left: 10 }
}

function fitDenmark() {
  map?.fitBounds(DK_BOUNDS, { padding: fitPadding(), duration: 0 })
}

onMounted(() => {
  const m = new maplibregl.Map({
    container: el.value!,
    style: isDark.value ? STYLE.dark : STYLE.light,
    bounds: DK_BOUNDS,
    fitBoundsOptions: { padding: fitPadding() },
    minZoom: 5,
    maxZoom: 17,
    attributionControl: { compact: true },
  })
  map = m
  m.on('error', e => console.error('[map]', e.error?.message ?? e))
  m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
  addHandlers()
  // Report the visible area so results are limited to what's on screen.
  let moveTimer: ReturnType<typeof setTimeout> | undefined
  const reportBounds = () => {
    clearTimeout(moveTimer)
    moveTimer = setTimeout(() => {
      const b = m.getBounds()
      const r = (x: number) => Math.round(x * 1e4) / 1e4
      query.bbox = [r(b.getWest()), r(b.getSouth()), r(b.getEast()), r(b.getNorth())]
    }, 250)
  }
  m.on('moveend', reportBounds)
  m.once('load', reportBounds)
  m.on('style.load', () => {
    addLayers()
    renderMarkers()
  })
  m.on('click', (e) => {
    if (!m.getLayer('points')) return
    const hits = m.queryRenderedFeatures(e.point, { layers: ['points', 'clusters'] })
    if (!hits.length) selectedCvr.value = null
  })
})

onBeforeUnmount(() => {
  map?.remove()
  map = undefined
})

watch(result, refreshData)
watch([selectedCvr, selectedCompany], refreshData)
watch(isDark, (d) => {
  map?.setStyle(d ? STYLE.dark : STYLE.light, { diff: false })
})
watch(flyTarget, async (t) => {
  if (!t || !map) return
  // The map may have just been un-hidden (switching from another view); size it first.
  await nextTick()
  map.resize()
  const zoom = Math.max(map.getZoom(), t.zoom)
  // Offset so the target is not hidden behind the list panel or the company card.
  const offset: [number, number] = t.offset && window.innerWidth > 760 ? [props.leftInset / 2 - 100, -110] : [0, -60]
  map.flyTo({ center: [t.lon, t.lat], zoom, offset, duration: 800 })
  flyTarget.value = null
})

watch(view, async (v) => {
  if (v !== 'map') return
  await nextTick()
  map?.resize()
})

defineExpose({ fitDenmark })
</script>

<template>
  <div class="absolute inset-0">
    <div ref="el" class="h-full w-full" aria-label="Map of Denmark with companies" />
  </div>
</template>
