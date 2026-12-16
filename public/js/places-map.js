(() => {
  const TILE_URL = "/tiles/{z}/{x}/{y}.png";
  const TILE_SIZE = 512;
  const MIN_ZOOM = 1;
  const MAX_ZOOM = 5;
  const INITIAL_ZOOM = 2;
  const COMPACT_THUMB_LIMIT = 3;

  // Single dot radius is 7px (14px diameter); 16px clusters only when markers crowd/overlap.
  const DOT_RADIUS = 9;
  const CLUSTER_RADIUS = 11;
  const CLUSTER_MIN_POINTS = 2;
  const CLUSTER_MAX_ZOOM = MAX_ZOOM;

  const mapEl = document.getElementById("places-map");
  const metricsEl = document.getElementById("places-map-metrics");
  const latListEl = document.getElementById("places-lat-links");
  const zoomInBtn = document.getElementById("places-zoom-in");
  const zoomOutBtn = document.getElementById("places-zoom-out");
  if (!mapEl || typeof maplibregl === "undefined") return;

  const escapeHtml = (str) =>
    String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const payload = window.PLACES_MAP_DATA || {};
  const placesIndex = payload.placesIndex || {};
  const groupedPages = payload.groupedPages || {};

  const byLower = new Map(
    Object.entries(placesIndex || {}).map(([k, v]) => [String(k).trim().toLowerCase(), v])
  );

  const markers = [];
  const latEntries = [];

  for (const [rawId, pages] of Object.entries(groupedPages || {})) {
    const key = String(rawId || "").trim().toLowerCase();
    const meta = placesIndex[key.toUpperCase()] || byLower.get(key);
    if (!meta || typeof meta.lat !== "number" || typeof meta.lon !== "number") continue;

    const name = meta?.names?.en || meta?.name || key.toUpperCase();
    markers.push({ id: key.toUpperCase(), name, lat: meta.lat, lon: meta.lon, pages: pages || [] });

    for (const p of pages || []) {
      latEntries.push({ lat: meta.lat, name, url: p.url });
    }
  }

  latEntries.sort((a, b) => b.lat - a.lat);
  if (latListEl && latEntries.length) {
    latEntries.forEach((item, i) => {
      if (i > 0) latListEl.append(" ");
      const a = document.createElement("a");
      a.href = item.url;
      a.textContent = `${item.lat} ${item.name}`;
      latListEl.appendChild(a);
    });
  }

  if (!markers.length) {
    if (metricsEl) metricsEl.textContent = "No matching place coordinates.";
    return;
  }

  const avgLat = markers.reduce((s, m) => s + m.lat, 0) / markers.length;
  const avgLon = markers.reduce((s, m) => s + m.lon, 0) / markers.length;

  const map = new maplibregl.Map({
    container: mapEl,
    center: [avgLon, avgLat],
    zoom: INITIAL_ZOOM,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    bearing: 0,
    pitch: 0,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    renderWorldCopies: false,
    style: {
      version: 8,
      sources: {
        "world-raster": {
          type: "raster",
          tiles: [TILE_URL],
          tileSize: TILE_SIZE,
          minzoom: MIN_ZOOM,
          maxzoom: MAX_ZOOM
        }
      },
      layers: [
        {
          id: "world-raster-layer",
          type: "raster",
          source: "world-raster",
          paint: {
            "raster-resampling": "nearest",
            "raster-fade-duration": 0
          }
        }
      ]
    }
  });

  if (map.touchZoomRotate && typeof map.touchZoomRotate.disableRotation === "function") {
    map.touchZoomRotate.disableRotation();
  }

  // popupTarget holds either:
  // - { kind: "single", coords: [lon, lat] }
  // - { kind: "cluster", key: string, coords: [lon, lat], pointCount: number }
  let activePopup = null;
  let popupTarget = null;
  let watchRafId = null;
  const renderedClusterMarkers = new Map();

  const clampInt = (z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(z)));

  const clearActivePopup = () => {
    if (activePopup) {
      const p = activePopup;
      activePopup = null;
      popupTarget = null;
      p.remove();
    }
  };

  const setTrackedPopup = (popup, target = null) => {
    if (activePopup && activePopup !== popup) {
      activePopup.remove();
    }
    activePopup = popup;
    popupTarget = target;
    if (popup) {
      popup.on("close", () => {
        if (activePopup === popup) {
          activePopup = null;
          popupTarget = null;
        }
      });
    }
  };
  //
  //
  //
  //
  const getClusterBadgeStyle = (count) => {
    if (count >= 25) return { bg: "#dc2626", size: 28, fontSize: 11 };
    if (count >= 10) return { bg: "#d97706", size: 24, fontSize: 11 };
    return { bg: "#2563eb", size: 22, fontSize: 11 };
  };


  const buildClusterElement = (count, label) => {
    const style = getClusterBadgeStyle(count);
    const el = document.createElement("button");
    el.type = "button";
    el.setAttribute("aria-label", `${count} places in cluster`);
    el.style.width = `${style.size}px`;
    el.style.height = `${style.size}px`;
    el.style.borderRadius = "9999px";
    el.style.background = style.bg;
    el.style.color = "#ffffff";
    el.style.border = "2px solid #ffffff";
    el.style.boxShadow = "0 2px 6px rgba(15, 23, 42, 0.35)";
    el.style.display = "inline-flex";
    el.style.alignItems = "center";
    el.style.justifyContent = "center";
    el.style.fontWeight = "700";
    el.style.fontSize = `${style.fontSize}px`;
    el.style.lineHeight = "1";
    el.style.padding = "0";
    el.style.cursor = "pointer";
    el.style.userSelect = "none";
    el.textContent = String(label ?? count);
    return el;
  };

  const renderPageRows = (pages, fallbackLabel, { showThumb = true, compact = false } = {}) => {
    if (!pages || !pages.length) {
      return `<div>${escapeHtml(fallbackLabel)}</div>`;
    }
    return pages
      .map((p) => {
        const label = p.title || fallbackLabel || "Page";
        const thumbHtml =
          showThumb && p.thumb
            ? `<a href="${escapeHtml(p.url)}" style="display:inline-flex;flex:0 0 auto;"><img src="${escapeHtml(p.thumb)}" alt="${escapeHtml(label)}" width="60" height="60" loading="lazy" style="width:60px;height:60px;object-fit:cover;border-radius:4px;display:block;" /></a>`
            : "";

        if (compact) {
          return `<div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:0.25rem;"><a href="${escapeHtml(p.url)}" title="${escapeHtml(label)}">${escapeHtml(label)}</a></div>`;
        }

        return `<div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.35rem;">${thumbHtml}<a href="${escapeHtml(p.url)}">${escapeHtml(label)}</a></div>`;
      })
      .join("");
  };

  const fetchClusterLeavesSafe = (src, clusterId, limit) =>
    new Promise((resolve) => {
      if (!src || typeof src.getClusterLeaves !== "function" || clusterId == null) {
        resolve([]);
        return;
      }
      try {
        const maybePromise = src.getClusterLeaves(clusterId, limit, 0, (err, leaves) => {
          if (err) {
            resolve([]);
          } else {
            resolve(Array.isArray(leaves) ? leaves : []);
          }
        });
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then((res) => resolve(Array.isArray(res) ? res : [])).catch(() => resolve([]));
        }
      } catch (_) {
        resolve([]);
      }
    });

  const zoomIntoCluster = (src, clusterId, coords) => {
    clearActivePopup();
    const currentZoom = clampInt(map.getZoom());
    const fallbackZoom = clampInt(currentZoom + 1);

    if (src && typeof src.getClusterExpansionZoom === "function" && !Number.isNaN(clusterId)) {
      src.getClusterExpansionZoom(clusterId, (err, zoom) => {
        if (err) {
          map.easeTo({ center: coords, zoom: fallbackZoom });
          return;
        }
        const targetZoom = clampInt(Math.max(currentZoom + 1, zoom));
        map.easeTo({ center: coords, zoom: targetZoom });
      });
    } else {
      map.easeTo({ center: coords, zoom: fallbackZoom });
    }
  };

  const openClusterPopup = async (src, clusterId, coords, pointCount) => {
    const limit = Math.max(25, Number(pointCount) || 25);
    const leaves = await fetchClusterLeavesSafe(src, clusterId, limit);

    const leafItems = leaves.map((leaf) => {
      const placeName = leaf.properties?.name || "Place";
      let leafPages = [];
      try {
        leafPages = JSON.parse(leaf.properties?.pagesJson || "[]");
      } catch (_) {}
      return { placeName, leafPages };
    });

    const totalPages = leafItems.reduce(
      (sum, item) => sum + (item.leafPages.length ? item.leafPages.length : 1),
      0
    );
    const compactMode = totalPages > COMPACT_THUMB_LIMIT;

    const rowsHtml = leafItems.length
      ? leafItems
          .map(({ placeName, leafPages }) => {
            const pagesHtml = renderPageRows(leafPages, placeName, {
              showThumb: !compactMode,
              compact: compactMode
            });
            if (compactMode) {
              return `<div style="margin-bottom:0.35rem;"><div style="font-weight:700;font-size:0.8rem;margin-bottom:0.15rem;">${escapeHtml(placeName)}</div>${pagesHtml}</div>`;
            }
            return `<div style="margin-bottom:0.45rem;padding-bottom:0.3rem;border-bottom:1px solid rgba(17,24,39,0.12);"><div style="font-weight:700;font-size:0.85rem;margin-bottom:0.2rem;">${escapeHtml(placeName)}</div>${pagesHtml}</div>`;
          })
          .join("")
      : `<div style="font-size:0.82rem;margin-bottom:0.35rem;">${escapeHtml(String(pointCount || "Multiple"))} places in cluster.</div>`;

    const canZoomFurther = clampInt(map.getZoom()) < MAX_ZOOM;
    const zoomBtnHtml = canZoomFurther
      ? `<button type="button" class="places-cluster-zoom-btn" style="margin-top:0.25rem;padding:0.25rem 0.5rem;border:1px solid rgba(17,24,39,0.25);border-radius:4px;background:#f3f4f6;color:#111827;font-size:0.76rem;font-weight:600;cursor:pointer;">Zoom in</button>`
      : "";

    const popup = new maplibregl.Popup({ maxWidth: "280px" })
      .setLngLat(coords)
      .setHTML(
        `<div style="color:#111827;max-height:220px;overflow-y:auto;">${rowsHtml}${zoomBtnHtml}</div>`
      )
      .addTo(map);

    setTrackedPopup(popup, {
      kind: "cluster",
      key: `${Number(coords[0]).toFixed(5)},${Number(coords[1]).toFixed(5)}:${pointCount}`,
      coords,
      pointCount
    });

    const zoomBtn = popup.getElement()?.querySelector(".places-cluster-zoom-btn");
    zoomBtn?.addEventListener("click", (btnEvt) => {
      btnEvt.stopPropagation();
      zoomIntoCluster(src, clusterId, coords);
    });
  };

  const isSingleMarkerStillSeparate = (coords) => {
    if (!map.getLayer("places-dots")) return false;
    const projected = map.project(coords);
    const pad = DOT_RADIUS + 4;
    const dotHits = map.queryRenderedFeatures(
      [
        [projected.x - pad, projected.y - pad],
        [projected.x + pad, projected.y + pad]
      ],
      { layers: ["places-dots"] }
    );
    const exactDotPresent = dotHits.some((f) => {
      const c = f.geometry?.coordinates;
      if (!Array.isArray(c) || c.length < 2) return false;
      return Math.abs(c[0] - coords[0]) < 1e-6 && Math.abs(c[1] - coords[1]) < 1e-6;
    });
    if (!exactDotPresent) return false;

    const overlapsCluster = Array.from(renderedClusterMarkers.values()).some((item) => {
      const p = map.project(item.coords);
      const badgeRadius = (getClusterBadgeStyle(item.pointCount).size || 28) / 2;
      return Math.hypot(p.x - projected.x, p.y - projected.y) < DOT_RADIUS + badgeRadius;
    });
    return !overlapsCluster;
  };

  const syncMarkersAndPopups = () => {
    const src = map.getSource("places");
    const canQueryClusters =
      Boolean(src) &&
      map.getZoom() <= CLUSTER_MAX_ZOOM &&
      typeof map.querySourceFeatures === "function";

    const nextClusterKeys = new Set();
    let activeClusterEntry = null;

    if (canQueryClusters) {
      const rawClusters = map.querySourceFeatures("places", {
        filter: ["has", "point_count"]
      });

      for (const f of rawClusters || []) {
        const coords = f.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        const pointCount = Number(f.properties?.point_count) || 0;
        const clusterId = Number(f.properties?.cluster_id);
        const label = f.properties?.point_count_abbreviated ?? String(pointCount);
        const key = `${lon.toFixed(5)},${lat.toFixed(5)}:${pointCount}`;

        nextClusterKeys.add(key);

        let entry = renderedClusterMarkers.get(key);
        if (entry) {
          entry.marker.setLngLat([lon, lat]);
          entry.coords = [lon, lat];
          entry.clusterId = clusterId;
          entry.pointCount = pointCount;
          entry.marker.getElement().textContent = String(label);
        } else {
          const el = buildClusterElement(pointCount, label);
          const marker = new maplibregl.Marker({ element: el })
            .setLngLat([lon, lat])
            .addTo(map);

          entry = {
            key,
            marker,
            coords: [lon, lat],
            clusterId,
            pointCount
          };
          renderedClusterMarkers.set(key, entry);

          el.addEventListener("click", async (evt) => {
            evt.stopPropagation();
            const currentCoords = entry.marker.getLngLat().toArray();
            const currentCount = entry.pointCount;
            const currentId = entry.clusterId;
            await openClusterPopup(src, currentId, currentCoords, currentCount);
          });
        }

        if (popupTarget?.kind === "cluster" && popupTarget.key === key) {
          activeClusterEntry = entry;
        }
      }
    }

    for (const [key, item] of renderedClusterMarkers.entries()) {
      if (!nextClusterKeys.has(key)) {
        item.marker.remove();
        renderedClusterMarkers.delete(key);
        if (popupTarget?.kind === "cluster" && popupTarget.key === key) {
          clearActivePopup();
        }
      }
    }

    if (popupTarget?.kind === "cluster") {
      if (!activeClusterEntry || activeClusterEntry.pointCount !== popupTarget.pointCount) {
        clearActivePopup();
      } else {
        activePopup?.setLngLat(activeClusterEntry.marker.getLngLat().toArray());
      }
    } else if (popupTarget?.kind === "single") {
      if (!isSingleMarkerStillSeparate(popupTarget.coords)) {
        clearActivePopup();
      }
    }
  };

  const runSyncBurst = (remainingFrames = 8) => {
    syncMarkersAndPopups();
    if (watchRafId !== null) {
      cancelAnimationFrame(watchRafId);
      watchRafId = null;
    }
    if (remainingFrames <= 0) return;
    watchRafId = requestAnimationFrame(() => {
      watchRafId = null;
      runSyncBurst(remainingFrames - 1);
    });
  };

  const geojson = {
    type: "FeatureCollection",
    features: markers.map((m) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [m.lon, m.lat] },
      properties: { name: m.name, pagesJson: JSON.stringify(m.pages) }
    }))
  };

  const updateZoomButtons = () => {
    const z = clampInt(map.getZoom());
    if (zoomInBtn) {
      const atMax = z >= MAX_ZOOM;
      zoomInBtn.disabled = atMax;
      zoomInBtn.style.opacity = atMax ? "0.45" : "1";
      zoomInBtn.style.cursor = atMax ? "default" : "pointer";
    }
    if (zoomOutBtn) {
      const atMin = z <= MIN_ZOOM;
      zoomOutBtn.disabled = atMin;
      zoomOutBtn.style.opacity = atMin ? "0.45" : "1";
      zoomOutBtn.style.cursor = atMin ? "default" : "pointer";
    }
  };

  const updateMetrics = () => {
    if (metricsEl) {
      metricsEl.textContent = `Zoom: ${clampInt(map.getZoom())} (${MIN_ZOOM}-${MAX_ZOOM}) | Places: ${markers.length}`;
    }
  };

  const stepZoom = (delta) => {
    const next = clampInt(Math.round(map.getZoom()) + delta);
    map.stop();
    map.setZoom(next);
    updateZoomButtons();
    updateMetrics();
    runSyncBurst(10);
  };

  zoomInBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    stepZoom(1);
  });

  zoomOutBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    stepZoom(-1);
  });

  mapEl.addEventListener("keydown", (e) => {
    if (e.key === "+" || e.key === "=" || e.key === "ArrowUp") {
      e.preventDefault();
      stepZoom(1);
    } else if (e.key === "-" || e.key === "_" || e.key === "ArrowDown") {
      e.preventDefault();
      stepZoom(-1);
    }
  });

  map.on("load", () => {
    map.resize();

    map.addSource("places", {
      type: "geojson",
      data: geojson,
      cluster: true,
      clusterMaxZoom: CLUSTER_MAX_ZOOM,
      clusterRadius: CLUSTER_RADIUS,
      clusterMinPoints: CLUSTER_MIN_POINTS
    });

    map.addLayer({
      id: "places-dots",
      type: "circle",
      source: "places",
      filter: ["!", ["has", "point_count"]],
      paint: {
        "circle-radius": DOT_RADIUS,
        "circle-color": "#E5853B",
        "circle-stroke-width": 2,
        "circle-stroke-color": "#ffffff"
      }
    });

    map.on("mouseenter", "places-dots", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "places-dots", () => {
      map.getCanvas().style.cursor = "";
    });

    map.on("click", "places-dots", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      const coords = Array.isArray(f.geometry?.coordinates) ? f.geometry.coordinates.slice() : e.lngLat.toArray();
      let pages = [];
      try { pages = JSON.parse(f.properties.pagesJson || "[]"); } catch (_) {}
      const html = renderPageRows(pages, f.properties.name);
      const popup = new maplibregl.Popup({ maxWidth: "280px" })
        .setLngLat(coords)
        .setHTML(`<div style="color:#111827;">${html}</div>`)
        .addTo(map);
      setTrackedPopup(popup, {
        kind: "single",
        coords
      });
    });

    map.on("sourcedata", (e) => {
      if (e?.sourceId === "places") {
        runSyncBurst(8);
      }
    });

    updateZoomButtons();
    updateMetrics();
    runSyncBurst(8);
  });

  map.on("zoomstart", () => {
    runSyncBurst(8);
  });

  map.on("zoom", () => {
    runSyncBurst(8);
  });

  map.on("zoomend", () => {
    updateZoomButtons();
    updateMetrics();
    runSyncBurst(8);
  });

  map.on("move", () => {
    runSyncBurst(6);
  });

  updateZoomButtons();
  updateMetrics();
})();
