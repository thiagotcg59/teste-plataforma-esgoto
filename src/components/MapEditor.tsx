import { useEffect, useRef } from 'react'
import L from 'leaflet'
import { useApp } from '../store'
import type { NetNode } from '../types'

/**
 * Leaflet-based network editor. Tools:
 *  - select: click to select, drag nodes to move
 *  - addNode: click map to add a node
 *  - drawSegment: click a node (or empty map = create node) to chain segments
 *  - delete: click node/segment to remove
 */
export default function MapEditor() {
  const mapRef = useRef<L.Map | null>(null)
  const nodesLayer = useRef<L.LayerGroup | null>(null)
  const segsLayer = useRef<L.LayerGroup | null>(null)

  const project = useApp(s => s.project)
  const calc = useApp(s => s.calc)
  const tool = useApp(s => s.tool)
  const selectedNodeId = useApp(s => s.selectedNodeId)
  const selectedSegId = useApp(s => s.selectedSegId)
  const drawFromNodeId = useApp(s => s.drawFromNodeId)

  // refs so leaflet handlers always see current state without re-binding
  const stateRef = useRef({ tool, drawFromNodeId })
  stateRef.current = { tool, drawFromNodeId }

  useEffect(() => {
    const map = L.map('map', {
      center: [-15.7801, -47.9292],
      zoom: 18,
      maxZoom: 22,
      zoomControl: true,
      doubleClickZoom: false,
    })
    const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 22,
      maxNativeZoom: 19,
      attribution: '© OpenStreetMap',
    }).addTo(map)
    const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 22,
      maxNativeZoom: 19,
      attribution: '© Esri',
    })
    L.control.layers({ 'Mapa (OSM)': osm, 'Satélite (Esri)': sat }, {}, { position: 'topright' }).addTo(map)

    nodesLayer.current = L.layerGroup().addTo(map)
    segsLayer.current = L.layerGroup().addTo(map)
    mapRef.current = map

    map.on('click', (e: L.LeafletMouseEvent) => {
      const st = useApp.getState()
      const { tool, drawFromNodeId } = stateRef.current
      if (tool === 'addNode') {
        const n = st.addNode(e.latlng.lat, e.latlng.lng)
        st.select(n.id, null)
      } else if (tool === 'drawSegment') {
        // clicking empty map creates a node and (if chaining) connects it
        const n = st.addNode(e.latlng.lat, e.latlng.lng)
        if (drawFromNodeId) st.addSegment(drawFromNodeId, n.id)
        st.setDrawFrom(n.id)
        st.select(n.id, null)
      } else if (tool === 'select') {
        st.select(null, null)
      }
    })

    // center on saved project if any
    const p = useApp.getState().project
    if (p.nodes.length > 0) {
      const b = L.latLngBounds(p.nodes.map(n => [n.lat, n.lng] as [number, number]))
      map.fitBounds(b.pad(0.3))
    }

    // keep tiles aligned when the dock is resized/collapsed
    const container = document.getElementById('map')!
    const ro = new ResizeObserver(() => map.invalidateSize())
    ro.observe(container)

    return () => { ro.disconnect(); map.remove(); mapRef.current = null }
  }, [])

  // re-center when a different project is loaded (demo, import, open)
  useEffect(() => {
    const map = mapRef.current
    if (!map || project.nodes.length === 0) return
    const b = L.latLngBounds(project.nodes.map(n => [n.lat, n.lng] as [number, number]))
    map.fitBounds(b.pad(0.3))
  }, [project.id])

  // redraw layers when data changes
  useEffect(() => {
    const map = mapRef.current
    if (!map || !nodesLayer.current || !segsLayer.current) return
    nodesLayer.current.clearLayers()
    segsLayer.current.clearLayers()

    const nodeById = new Map(project.nodes.map(n => [n.id, n]))
    const incoming = new Set(project.segments.map(s => s.toNode))
    const outgoing = new Set(project.segments.map(s => s.fromNode))

    // ---- segments ----
    for (const s of project.segments) {
      const a = nodeById.get(s.fromNode)
      const b = nodeById.get(s.toNode)
      if (!a || !b) continue
      const r = calc?.results.get(s.id)
      let color = '#64748b'
      if (r) {
        color = r.errors.length ? '#ef4444' : r.warnings.length ? '#f59e0b' : '#22c55e'
      }
      const isSel = selectedSegId === s.id
      const line = L.polyline([[a.lat, a.lng], [b.lat, b.lng]], {
        color: isSel ? '#fde047' : color,
        weight: isSel ? 6 : 4,
        opacity: 0.9,
      })
      line.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev as any)
        const st = useApp.getState()
        if (stateRef.current.tool === 'delete') st.deleteSegment(s.id)
        else st.select(null, s.id)
      })
      // direction arrow at midpoint
      const midLat = (a.lat + b.lat) / 2
      const midLng = (a.lng + b.lng) / 2
      const angle = (Math.atan2(b.lng - a.lng, b.lat - a.lat) * 180) / Math.PI
      const arrow = L.marker([midLat, midLng], {
        interactive: false,
        icon: L.divIcon({
          className: '',
          html: `<div style="transform: rotate(${angle}deg); font-size: 16px; color: ${color}; text-shadow: 0 0 3px #000;">▲</div>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        }),
      })
      const label = r ? `${r.colSeg} · DN${r.adoptedDiameter}` : ''
      if (label) {
        line.bindTooltip(label, { permanent: true, direction: 'center', className: 'seg-label', offset: [0, -10] })
      }
      // demand details on hover
      line.bindPopup(popupSegment(s.id), { autoPan: false, closeButton: false })
      line.on('mouseover', () => line.openPopup())
      line.on('mouseout', () => line.closePopup())
      segsLayer.current.addLayer(line)
      segsLayer.current.addLayer(arrow)
    }

    // ---- nodes ----
    for (const n of project.nodes) {
      const isOutfall = incoming.has(n.id) && !outgoing.has(n.id)
      const isSel = selectedNodeId === n.id
      const isFrom = drawFromNodeId === n.id
      const cls = `node-marker${isOutfall ? ' outfall' : ''}${isSel ? ' selected' : ''}${isFrom ? ' drawfrom' : ''}`
      const m = L.marker([n.lat, n.lng], {
        draggable: tool === 'select',
        icon: L.divIcon({ className: cls, iconSize: [12, 12], iconAnchor: [6, 6] }),
      })
      m.bindTooltip(`${n.name} · ${n.groundElev.toFixed(2)}m`, {
        permanent: true, direction: 'top', className: 'node-label', offset: [0, -8],
      })
      m.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev as any)
        const st = useApp.getState()
        const { tool, drawFromNodeId } = stateRef.current
        if (tool === 'delete') { st.deleteNode(n.id); return }
        if (tool === 'drawSegment') {
          if (drawFromNodeId && drawFromNodeId !== n.id) {
            st.addSegment(drawFromNodeId, n.id)
          }
          st.setDrawFrom(n.id)
          st.select(n.id, null)
          return
        }
        st.select(n.id, null)
      })
      m.on('dragend', () => {
        const ll = m.getLatLng()
        useApp.getState().moveNode(n.id, ll.lat, ll.lng)
      })
      nodesLayer.current.addLayer(m)
    }
  }, [project.nodes, project.segments, calc, selectedNodeId, selectedSegId, drawFromNodeId, tool])

  // keyboard: Esc ends the drawing chain
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        useApp.getState().setDrawFrom(null)
        useApp.getState().select(null, null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const setTool = useApp(s => s.setTool)
  const hint =
    tool === 'addNode' ? <>Clique no mapa para adicionar um nó — informe a <b>cota do terreno</b> no painel de propriedades</>
    : tool === 'drawSegment' ? (drawFromNodeId
        ? <>Clique no próximo nó (ou no mapa) para continuar o coletor · <b>Esc</b> encerra</>
        : <>Clique em um nó ou no mapa para iniciar o coletor — sentido <b>montante → jusante</b></>)
    : tool === 'delete' ? <>Clique em um nó ou trecho para <b>excluí-lo</b></>
    : <>Clique para selecionar · arraste os nós para mover</>

  const tools: { id: typeof tool; ic: string; lb: string; tip: string }[] = [
    { id: 'select', ic: '⬚', lb: 'Selec.', tip: 'Selecionar e mover (arraste os nós)' },
    { id: 'addNode', ic: '●', lb: 'Nó', tip: 'Adicionar nó (PV/CI)' },
    { id: 'drawSegment', ic: '↘', lb: 'Coletor', tip: 'Desenhar coletor em cadeia (montante → jusante)' },
    { id: 'delete', ic: '✕', lb: 'Excluir', tip: 'Excluir nó ou trecho' },
  ]

  return (
    <>
      <div id="map" />
      <div className="map-toolbar">
        {tools.map(t => (
          <button key={t.id} className={`tool ${tool === t.id ? 'active' : ''}`} onClick={() => setTool(t.id)} title={t.tip}>
            <span className="ic">{t.ic}</span>
            <span className="lb">{t.lb}</span>
          </button>
        ))}
      </div>
      <div className="map-hint">{hint}</div>
    </>
  )
}

function popupSegment(segId: string): () => HTMLElement {
  return () => {
    const el = document.createElement('div')
    const st = useApp.getState()
    const seg = st.project.segments.find(s => s.id === segId)
    const r = st.calc?.results.get(segId)
    if (!seg) { el.textContent = 'Trecho removido'; return el }
    if (!r) {
      el.innerHTML = `<b>Trecho</b> (não calculado)<br/>
        L = ${(seg.lengthOverride ?? seg.length).toFixed(2)} m<br/>
        <u>Demanda</u>: QE ${seg.qeStart} → ${seg.qeEnd} econ · Qc,f = ${seg.qcEnd.toFixed(2)} l/s`
      return el
    }
    el.innerHTML = `
      <b>Trecho ${r.colSeg}</b> · L = ${r.extension.toFixed(2)} m · DN ${r.adoptedDiameter}<br/>
      <u>Demanda</u>: QE ${seg.qeStart} → ${seg.qeEnd} econ${seg.qcEnd > 0 || seg.qcStart > 0 ? ` · Qc ${seg.qcStart.toFixed(2)} → ${seg.qcEnd.toFixed(2)} l/s` : ''}<br/>
      Qmed ${r.avgFlowStart.toFixed(3)} → ${r.avgFlowEnd.toFixed(3)} l/s · <b>Qproj ${r.initialFlowRateQi.toFixed(2)} → ${r.prjFlowRateQmax.toFixed(2)} l/s</b><br/>
      S = ${r.slopeAdopted.toFixed(5)} m/m · y/D = ${r.waterLevelRel.toFixed(1)}%<br/>
      τ = ${r.tractiveForce.toFixed(2)} Pa · V = ${r.velocity.toFixed(2)} m/s<br/>
      <i style="opacity:.7">clique no trecho para editar a demanda no painel</i>
    `
    return el
  }
}
