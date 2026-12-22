const tileUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(value, maximum));
const latLng = ([longitude, latitude]) => [latitude, longitude];

function boundsOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function placePopup(popup, anchor, size, labelWidth) {
  const margin = 8;
  const gap = labelWidth / 2 + 15;
  const safeX = clamp(anchor.x, 0, size.x);
  const safeY = clamp(anchor.y, 0, size.y);
  const width = popup.offsetWidth;
  const height = popup.offsetHeight;
  let left = clamp(safeX - width / 2, margin, size.x - width - margin);
  let top = clamp(safeY - height / 2, margin, size.y - height - margin);
  if (safeX + gap + width <= size.x - margin) left = safeX + gap;
  else if (safeX - gap - width >= margin) left = safeX - gap - width;
  else if (safeY - height - 20 >= margin) top = safeY - height - 20;
  else if (safeY + height + 20 <= size.y - margin) top = safeY + 20;
  else top = safeY < size.y / 2 ? size.y - height - margin : margin;
  popup.style.left = left + 'px';
  popup.style.top = top + 'px';
  return { left, top, right: left + width, bottom: top + height };
}

export function mountMapCamera(canvas, controls, popup, { boundaries, regions, counts, zoom, selectedRegion, selectRegion }) {
  const L = window.L;
  const map = L.map(canvas, {
    zoomControl: false, minZoom: 2, maxZoom: 13, zoomSnap: .25,
    maxBounds: [[16, 68], [82, 179]], maxBoundsViscosity: .7,
  });
  const atlasPane = map.createPane('atlasFallback');
  atlasPane.style.zIndex = '150';
  const land = { type: 'GeometryCollection', geometries: boundaries.land };
  // Wide views can cross the antimeridian. Keep the local coastlines aligned with the wrapped tiles.
  for (const longitudeOffset of [-360, 0, 360]) {
    L.geoJSON(land, {
      pane: 'atlasFallback', interactive: false,
      coordsToLatLng: ([longitude, latitude]) => L.latLng(latitude, longitude + longitudeOffset),
      style: { fillColor: '#e2dcd0', fillOpacity: 1, color: '#bbb3a4', weight: 1 },
    }).addTo(map);
  }

  const tiles = L.tileLayer(tileUrl, {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });
  let receivedTiles = false;
  const status = canvas.parentElement.querySelector('.map-tile-status');
  tiles.on('tileload', () => { receivedTiles = true; status.hidden = true; });
  tiles.on('tileerror', () => { if (!receivedTiles) status.hidden = false; });
  tiles.addTo(map);
  map.attributionControl.setPrefix(false);

  const koreaBounds = [[33.1, 125.1], [38.8, 130.7]];
  map.fitBounds(zoom === 'korea' ? koreaBounds : [[31.8, 86], [75, 160]], { padding: [18, 18], animate: false });

  const labelLayer = document.createElement('div');
  labelLayer.className = 'map-label-layer';
  canvas.append(labelLayer);
  const labels = regions.map((area) => {
    const shape = area.area ? { type: 'Polygon', coordinates: [[...area.area, area.area[0]]] } : boundaries.provinces[area.id];
    const layer = L.geoJSON(shape, { style: { className: 'map-region' + (area.area ? ' approximate' : '') } }).addTo(map);
    const paths = [];
    layer.eachLayer((part) => {
      const path = part.getElement();
      paths.push(path);
      path.dataset.mapArea = area.id;
      path.setAttribute('tabindex', '0');
      path.setAttribute('role', 'button');
      path.setAttribute('aria-controls', 'map-selection');
      part.on('click', () => selectRegion(area.id, false));
    });
    const element = document.createElement('span');
    element.className = 'map-label';
    element.dataset.mapLabel = area.id;
    element.setAttribute('aria-hidden', 'true');
    labelLayer.append(element);
    return { element, paths, id: area.id, name: area.name, location: latLng(area.label), detail: !area.area };
  });

  const overview = document.createElement('span');
  overview.className = 'map-label map-overview-label';
  labelLayer.append(overview);
  labels.push({ element: overview, location: [35.3, 119.1], overview: true });

  const zoomIn = controls.querySelector('[data-map-zoom="in"]');
  const zoomOut = controls.querySelector('[data-map-zoom="out"]');
  let frame;
  function draw() {
    frame = undefined;
    const selected = selectedRegion();
    const area = labels.find((label) => label.id && label.id === selected);
    const size = map.getSize();
    const occupied = area && !popup.hidden
      ? [placePopup(popup, map.latLngToContainerPoint(area.location), size, area.element.offsetWidth)]
      : [];

    const ordered = area ? [area, ...labels.filter((label) => label !== area)] : labels;
    for (const label of ordered) {
      const position = map.latLngToContainerPoint(label.location);
      const { element } = label;
      const show = position.x >= 0 && position.x <= size.x && position.y >= 0 && position.y <= size.y &&
        (!label.detail || map.getZoom() >= 5.25 || label === area) && (!label.overview || map.getZoom() < 5.25);
      element.style.visibility = 'hidden';
      if (!show) continue;
      const width = element.offsetWidth + 6;
      const height = element.offsetHeight + 5;
      const centerX = clamp(position.x, width / 2 + 4, size.x - width / 2 - 4);
      for (const offset of [0, -1, 1, -2, 2]) {
        const centerY = clamp(position.y + offset * height, height / 2 + 4, size.y - height / 2 - 20);
        const box = {
          left: centerX - width / 2, right: centerX + width / 2,
          top: centerY - height / 2, bottom: centerY + height / 2,
        };
        if (occupied.some((other) => boundsOverlap(box, other))) continue;
        occupied.push(box);
        element.style.left = centerX + 'px';
        element.style.top = centerY + 'px';
        element.style.visibility = 'visible';
        break;
      }
    }
    zoomIn.disabled = map.getZoom() >= map.getMaxZoom();
    zoomOut.disabled = map.getZoom() <= map.getMinZoom();
  }
  function update() {
    frame ??= requestAnimationFrame(draw);
  }

  function updateCounts(regionCounts) {
    let domesticCount = 0;
    for (const label of labels) {
      if (label.overview) continue;
      const count = regionCounts.get(label.id);
      if (label.detail) domesticCount += count;
      label.element.textContent = label.name + ' ' + count;
      for (const path of label.paths) {
        path.dataset.count = String(Math.min(count, 5));
        path.setAttribute('aria-label', label.name + ' ' + count + '편');
      }
    }
    overview.textContent = '국내 채록 지역 ' + domesticCount + '편';
    update();
  }

  map.on('move zoom moveend zoomend resize', update);
  const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
  resize.observe(canvas);
  zoomIn.addEventListener('click', () => map.zoomIn());
  zoomOut.addEventListener('click', () => map.zoomOut());
  controls.hidden = false;
  updateCounts(counts);
  document.fonts.ready.then(() => { if (canvas.isConnected) update(); });

  return {
    update,
    updateCounts,
    destroy() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      map.remove();
    },
  };
}
