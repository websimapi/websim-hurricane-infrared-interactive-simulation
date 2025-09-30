// Simple hurricane infrared simulation with realtime fetch and AI enhancement.
// Uses RainViewer public API for tiles and the websim global object (if present) for AI analysis.

// ...existing code... (none; new file contents below)

const canvas = document.getElementById('ir-canvas');
const ctx = canvas.getContext('2d', { alpha: false });
const btn = document.getElementById('btn-realtime');
const status = document.getElementById('status');
const aiOutput = document.getElementById('ai-output');
const intensityInput = document.getElementById('intensity');

let tileImg = new Image();
let animId = null;
let simulationParams = {
  center: { x: 0.5, y: 0.45 }, // normalized canvas coordinates
  eyewallRadius: 0.12,
  rotationSpeed: 0.02, // radians/sec
  coldCoreShift: 0.0,
  intensity: 1.0,
  mapCenter: null, // {lat, lng}
  mapZoom: null
};

// helper: draw color-mapped tile into canvas with simple IR colormap
function drawFrame(image, t) {
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0,0,w,h);

  // draw the image centered and scaled to canvas
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.drawImage(image, 0, 0, w, h);
  ctx.restore();

  // get image data and apply simple color mapping (grayscale -> infrared palette)
  let imgData = ctx.getImageData(0,0,w,h);
  let d = imgData.data;
  for (let i=0;i<d.length;i+=4){
    // compute perceived brightness
    const r = d[i], g = d[i+1], b = d[i+2];
    // convert to luminance (0..255)
    const lum = 0.299*r + 0.587*g + 0.114*b;
    // map luminance to palette (cooler -> brighter = colder cloud tops)
    const v = Math.pow(lum/255, 0.5) * simulationParams.intensity;
    // simple palette: black->blue->purple->white
    const col = irPalette(v);
    d[i]=col[0]; d[i+1]=col[1]; d[i+2]=col[2];
  }
  ctx.putImageData(imgData,0,0);

  // overlay dynamic eyewall ring and swirl particles to simulate rotation and wind
  drawEyewallAndSwirl(t);
}

function irPalette(v){
  // v in 0..1 -> return [r,g,b]
  // subtle, no gaudy colors
  if (v < 0.25) return [10,20,60];
  if (v < 0.5) return [30,60,130];
  if (v < 0.75) return [120,40,140];
  return [240,240,255];
}

function drawEyewallAndSwirl(t){
  const w = canvas.width, h = canvas.height;
  const cx = simulationParams.center.x * w;
  const cy = simulationParams.center.y * h;
  const r = simulationParams.eyewallRadius * Math.min(w,h);

  // soft glowing eyewall
  const grad = ctx.createRadialGradient(cx,cy,r*0.6,cx,cy,r*2);
  grad.addColorStop(0, 'rgba(255,255,255,0.035)');
  grad.addColorStop(0.6, 'rgba(255,80,120,0.02)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx,cy,r*1.6,0,Math.PI*2);
  ctx.fill();

  // ring
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = Math.max(1, Math.min(6, r*0.02));
  ctx.arc(cx,cy,r,0,Math.PI*2);
  ctx.stroke();

  // swirling particles: a few arcs based on rotationSpeed
  const count = 80;
  for (let i=0;i<count;i++){
    const a = (i / count) * Math.PI*2 + t * simulationParams.rotationSpeed * (1 + (i%5)*0.02);
    const dist = r * (0.6 + 0.8 * Math.sin(i*3 + t*0.3 + simulationParams.coldCoreShift));
    const x = cx + Math.cos(a) * dist;
    const y = cy + Math.sin(a) * dist * 0.9;
    const alpha = 0.07 + 0.08 * Math.abs(Math.sin(t*0.6 + i));
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.beginPath();
    ctx.ellipse(x,y,2,1, Math.sin(a)*0.5,0,Math.PI*2);
    ctx.fill();
  }
}

let lastTime = performance.now();
function animate(now){
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  const t = now / 1000;

  if (tileImg.complete && tileImg.naturalWidth !== 0){
    drawFrame(tileImg, t);
  } else {
    // placeholder: gradient background if tile not loaded
    const g = ctx.createLinearGradient(0,0,0,canvas.height);
    g.addColorStop(0, '#001020');
    g.addColorStop(1, '#002030');
    ctx.fillStyle = g;
    ctx.fillRect(0,0,canvas.width,canvas.height);
  }

  animId = requestAnimationFrame(animate);
}

// start animation
animId = requestAnimationFrame(animate);

// responsive canvas sizing
function resizeCanvas(){
  // compute a stable square CSS size based on parent width (fallback to window)
  const parentW = (canvas.parentElement && canvas.parentElement.clientWidth) || Math.min(window.innerWidth - 48, 800);
  const cssSize = Math.max(120, Math.min(800, parentW));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.style.width = cssSize + 'px';
  canvas.style.height = cssSize + 'px';
  // backing buffer in device pixels
  canvas.width = Math.floor(cssSize * dpr);
  canvas.height = Math.floor(cssSize * dpr);
  // use identity transform so canvas.width/height are actual drawing pixels
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// add: CORS-aware fetch helper available to all loaders
async function fetchWithCors(url, opts = {}) {
  try {
    const resp = await fetch(url, opts);
    if (!resp.ok) throw new Error('Network response not ok');
    return resp;
  } catch (err) {
    const proxy = 'https://api.allorigins.win/raw?url=';
    const proxied = proxy + encodeURIComponent(url);
    const resp2 = await fetch(proxied, opts);
    if (!resp2.ok) throw new Error('Proxy fetch failed');
    return resp2;
  }
}

// replace loadDefaultTile with CORS-safe attempt to choose a real frame or fallback to a simple generated pattern
function loadDefaultTile(){
  (async () => {
    try {
      // try to get metadata and pick a recent frame
      const metaResp = await fetchWithCors('https://api.rainviewer.com/public/weather-maps.json');
      const meta = await metaResp.json();
      const radar = (meta.radar && meta.radar[0]) || null;
      let tileUrl = 'https://tilecache.rainviewer.com/v2/radar/0/0/0/0/0.png';
      if (radar && (radar.past || []).length){
        const frames = radar.past;
        const latest = frames[frames.length - 1];
        tileUrl = `https://tilecache.rainviewer.com/v2/radar/${latest.time}/0/0/0/1/1.png`;
      }
      // fetch via CORS helper, convert to blob URL for image
      const imgResp = await fetchWithCors(tileUrl, { mode: 'cors' });
      const blob = await imgResp.blob();
      const objUrl = URL.createObjectURL(blob);
      tileImg = new Image();
      tileImg.crossOrigin = 'anonymous';
      await new Promise((res, rej) => {
        tileImg.onload = () => { URL.revokeObjectURL(objUrl); res(); };
        tileImg.onerror = (e) => { URL.revokeObjectURL(objUrl); rej(e); };
        tileImg.src = objUrl;
      });
    } catch (err) {
      // fallback: draw a procedural pattern into an offscreen canvas to use as the tile image
      const s = 512;
      const off = document.createElement('canvas');
      off.width = off.height = s;
      const octx = off.getContext('2d');
      // simple procedural cold-core look
      const g = octx.createLinearGradient(0,0,s,s);
      g.addColorStop(0, '#081428'); g.addColorStop(0.6, '#002042'); g.addColorStop(1, '#001028');
      octx.fillStyle = g; octx.fillRect(0,0,s,s);
      octx.fillStyle = 'rgba(255,255,255,0.03)';
      for (let i=0;i<60;i++){
        octx.beginPath();
        octx.arc(s/2 + Math.cos(i)*s*0.2, s/2 + Math.sin(i)*s*0.18, 6 + (i%6), 0, Math.PI*2);
        octx.fill();
      }
      tileImg = new Image();
      tileImg.src = off.toDataURL();
    }
  })();
}
loadDefaultTile();

// bind intensity control
intensityInput.addEventListener('input', (e) => {
  simulationParams.intensity = parseFloat(e.target.value);
});

// initialize Leaflet map when script runs (Leaflet loaded via script tag)
let mapReady = false;
function initMap(){
  try {
    const mapEl = document.getElementById('map');
    const map = L.map(mapEl, { center: [20, -60], zoom: 4, zoomControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    // add RainViewer overlay (infrared/radar) using latest available frames if possible
    (async () => {
      try {
        const metaResp = await fetchWithCors('https://api.rainviewer.com/public/weather-maps.json');
        const meta = await metaResp.json();
        const radar = (meta.radar && meta.radar[0]) || null;
        if (radar && radar.past && radar.past.length){
          const latest = radar.past[radar.past.length - 1];
          const baseTemplate = `https://tilecache.rainviewer.com/v2/radar/${latest.time}/{z}/{x}/{y}/2/1.png`;
          // create a TileLayer that proxies each tile request through AllOrigins to avoid CORS issues
          const ProxyTile = L.TileLayer.extend({
            getTileUrl: function(coords){
              const url = baseTemplate.replace('{z}', coords.z).replace('{x}', coords.x).replace('{y}', coords.y);
              return 'https://api.allorigins.win/raw?url=' + encodeURIComponent(url);
            }
          });
          new ProxyTile({ opacity: 0.55, pane: 'overlayPane' }).addTo(map);
        }
      } catch(e){ /* ignore overlay failures */ }
    })();
    
    // show a crosshair marker for the simulation center
    const cross = L.circleMarker(map.getCenter(), { radius: 6, color: '#ff6666', weight: 2, fillOpacity: 0.4 });
    cross.addTo(map);
    
    function updateCrossAt(latlng){
      cross.setLatLng(latlng);
      simulationParams.mapCenter = { lat: latlng.lat, lng: latlng.lng };
      simulationParams.mapZoom = map.getZoom();
      // normalize: x = (lng - sw.lng)/(ne.lng - sw.lng), y = (ne.lat - lat)/(ne.lat - sw.lat)
      const bounds = map.getBounds();
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      const nx = (latlng.lng - sw.lng) / (ne.lng - sw.lng || 1);
      const ny = (ne.lat - latlng.lat) / (ne.lat - sw.lat || 1);
      simulationParams.center.x = clamp(nx, 0.0, 1.0);
      simulationParams.center.y = clamp(ny, 0.0, 1.0);
      aiOutput.textContent = `Map center set: ${latlng.lat.toFixed(3)}, ${latlng.lng.toFixed(3)}\nSimulation center (normalized): ${simulationParams.center.x.toFixed(3)}, ${simulationParams.center.y.toFixed(3)}\n\n` + aiOutput.textContent;
      // fetch close-up tile for this latlng to use as canvas source
      fetchCloseupTile(latlng.lat, latlng.lng, Math.max(3, Math.min(6, map.getZoom()+1)));
    }
    
    // click to set center
    map.on('click', (ev) => {
      updateCrossAt(ev.latlng);
    });
    
    // keep crosshair in sync when map moves to reflect current map center
    map.on('moveend', () => {
      const c = map.getCenter();
      updateCrossAt(c);
    });
    
    // initialize cross at initial center
    updateCrossAt(map.getCenter());
    mapReady = true;
  } catch (err){
    console.warn('Leaflet init failed', err);
  }
}
initMap();

// helper: convert lat/lng to tile x,y at zoom
function latLngToTile(lat, lon, z){
  const latRad = lat * Math.PI / 180;
  const n = Math.pow(2, z);
  const x = Math.floor((lon + 180) / 360 * n);
  const y = Math.floor((1 - Math.log(Math.tan(latRad) + 1/Math.cos(latRad)) / Math.PI) / 2 * n);
  return { x, y, z };
}

// fetch a single RainViewer tile for the given lat/lng and set it as the canvas source
async function fetchCloseupTile(lat, lon, zoomLevel = 5){
  try {
    status.textContent = 'Fetching close-up tile...';
    // use metadata to pick latest frame if available
    let frameTime = null;
    try {
      const metaResp = await fetchWithCors('https://api.rainviewer.com/public/weather-maps.json');
      const meta = await metaResp.json();
      const radar = (meta.radar && meta.radar[0]) || null;
      if (radar && radar.past && radar.past.length) frameTime = radar.past[radar.past.length-1].time;
    } catch(e){ /* ignore */ }
    const t = latLngToTile(lat, lon, zoomLevel);
    // if frameTime not available, fall back to RainViewer static radar 0 (may show nothing)
    const timeSegment = frameTime ? frameTime : 0;
    const tileUrl = `https://tilecache.rainviewer.com/v2/radar/${timeSegment}/${t.z}/${t.x}/${t.y}/2/1.png`;
    // fetch with CORS helper and set tileImg
    try {
      const resp = await fetchWithCors(tileUrl);
      const blob = await resp.blob();
      const obj = URL.createObjectURL(blob);
      tileImg = new Image();
      tileImg.crossOrigin = 'anonymous';
      await new Promise((res, rej) => {
        tileImg.onload = () => { URL.revokeObjectURL(obj); res(); };
        tileImg.onerror = () => { URL.revokeObjectURL(obj); rej(); };
        tileImg.src = obj;
      });
      status.textContent = 'Close-up loaded';
    } catch (err){
      // fallback to procedural if tile fetch fails
      console.warn('close-up tile failed', err);
      status.textContent = 'Close-up fallback';
      const s = 512;
      const off = document.createElement('canvas');
      off.width = off.height = s;
      const octx = off.getContext('2d');
      const g = octx.createLinearGradient(0,0,s,s);
      g.addColorStop(0, '#081428'); g.addColorStop(0.6, '#002042'); g.addColorStop(1, '#001028');
      octx.fillStyle = g; octx.fillRect(0,0,s,s);
      tileImg = new Image();
      tileImg.src = off.toDataURL();
    }
  } catch(e){
    console.error(e);
    status.textContent = 'Error fetching close-up';
  }
}

// MAIN: fetch realtime frames and ask AI to analyze them to refine simulation params
btn.addEventListener('click', async () => {
  status.textContent = 'Fetching data...';
  try {
    // helper to attempt direct fetch, then retry through AllOrigins proxy if CORS error
    async function fetchWithCors(url, opts = {}) {
      try {
        const resp = await fetch(url, opts);
        if (!resp.ok) throw new Error('Network response not ok');
        return resp;
      } catch (err) {
        // fallback to proxy
        const proxy = 'https://api.allorigins.win/raw?url=';
        const proxied = proxy + encodeURIComponent(url);
        const resp2 = await fetch(proxied, opts);
        if (!resp2.ok) throw new Error('Proxy fetch failed');
        return resp2;
      }
    }
    
    // 1) Get RainViewer map metadata (with CORS-safe helper)
    const metaResp = await fetchWithCors('https://api.rainviewer.com/public/weather-maps.json');
    const meta = await metaResp.json();

    // find first radar layer with frames
    const radar = (meta.radar && meta.radar[0]) || null;
    if (!radar) throw new Error('No radar data in response');

    // pick the latest infrared/radar frame (last)
    const frames = radar.past || [];
    if (frames.length === 0) throw new Error('No frames available');

    const latest = frames[frames.length - 1];
    const time = latest.time;

    // form tile URL for a large tile we can stretch
    const tileUrl = `https://tilecache.rainviewer.com/v2/radar/${time}/0/0/0/1/1.png`;

    status.textContent = 'Loading latest tile...';

    // 2) load the tile image (fetch blob, fallback via proxy on CORS)
    try {
      const imgResp = await fetchWithCors(tileUrl, { mode: 'cors' });
      const blob = await imgResp.blob();
      const objUrl = URL.createObjectURL(blob);
      tileImg = new Image();
      tileImg.crossOrigin = 'anonymous';
      await new Promise((res, rej) => {
        tileImg.onload = () => { URL.revokeObjectURL(objUrl); res(); };
        tileImg.onerror = (e) => { URL.revokeObjectURL(objUrl); rej(e); };
        tileImg.src = objUrl;
      });
    } catch (imgErr) {
      // final fallback: attempt direct image src (may still fail on strict CORS)
      tileImg = new Image();
      tileImg.crossOrigin = "anonymous";
      tileImg.src = tileUrl;
      await new Promise((res) => {
        tileImg.onload = res;
        setTimeout(res, 1500); // don't hang forever
      });
    }

    status.textContent = 'Analyzing with AI...';

    // 3) Use the websim AI chat (if available) to analyze metadata and suggest parameters.
    // Provide the model with a short summary and ask for center, eyewall radius, rotation speed estimate.
    let aiText = 'AI not available in environment.';
    if (typeof websim !== 'undefined' && websim.chat && typeof websim.chat.completions.create === 'function'){
      try {
        // prepare a concise description for the model
        const mapInfo = simulationParams.mapCenter ? `Map center: ${simulationParams.mapCenter.lat.toFixed(4)}, ${simulationParams.mapCenter.lng.toFixed(4)} at zoom ${simulationParams.mapZoom}` : 'No map center selected';
        const userPrompt = `
Analyze RainViewer radar metadata and produce a JSON with:
{
  "center": {"x": number (0..1), "y": number (0..1)},
  "eyewallRadius": number (0..0.5), // fraction of canvas min dimension
  "rotationSpeed": number (radians_per_second),
  "coldCoreShift": number (0..1), // small bias for particle motion
  "notes": string
}
Context: Frames available: ${frames.length}. Latest frame timestamp: ${time}.
Map context: ${mapInfo}
Constraints: Respond only with valid JSON.
`;

        const conv = [
          { role: 'user', content: userPrompt }
        ];

        const completion = await websim.chat.completions.create({
          messages: conv,
        });

        aiText = completion.content;

        // parse JSON (guarded)
        let parsed = null;
        try {
          parsed = JSON.parse(aiText);
        } catch (err){
          // fallback: simple heuristics if AI output not JSON
        }

        if (parsed){
          // apply to simulation. Clamp sensible ranges
          if (parsed.center){
            simulationParams.center.x = clamp(parsed.center.x, 0.2, 0.8);
            simulationParams.center.y = clamp(parsed.center.y, 0.2, 0.8);
          }
          if (typeof parsed.eyewallRadius === 'number'){
            simulationParams.eyewallRadius = clamp(parsed.eyewallRadius, 0.04, 0.35);
          }
          if (typeof parsed.rotationSpeed === 'number'){
            simulationParams.rotationSpeed = clamp(parsed.rotationSpeed, 0.002, 0.6);
          }
          if (typeof parsed.coldCoreShift === 'number'){
            simulationParams.coldCoreShift = clamp(parsed.coldCoreShift, -2, 2);
          }
        } else {
          // simple fallback heuristics
          simulationParams.center.x = 0.5;
          simulationParams.center.y = 0.45;
          simulationParams.eyewallRadius = 0.12 + Math.min(0.12, frames.length * 0.002);
          simulationParams.rotationSpeed = 0.02 + Math.min(0.06, frames.length * 0.0005);
          simulationParams.coldCoreShift = 0.0;
        }

      } catch (aiErr){
        aiText = `AI call failed: ${aiErr.message}`;
        // fallback heuristics
        simulationParams.center.x = 0.5;
        simulationParams.center.y = 0.45;
        simulationParams.eyewallRadius = 0.12;
        simulationParams.rotationSpeed = 0.02;
        simulationParams.coldCoreShift = 0.0;
      }
    } else {
      aiText = 'websim AI not present — using local heuristics.';
      // local heuristic based on available frames count and timestamp
      simulationParams.center.x = 0.5;
      simulationParams.center.y = 0.45;
      simulationParams.eyewallRadius = 0.12 + Math.min(0.12, frames.length * 0.002);
      simulationParams.rotationSpeed = 0.02 + Math.min(0.06, frames.length * 0.0005);
      simulationParams.coldCoreShift = 0.0;
    }

    aiOutput.textContent = `Suggested parameters:\n${JSON.stringify(simulationParams, null, 2)}\n\nAI output:\n${aiText}`;

    status.textContent = 'Simulation updated';
  } catch (err){
    console.error(err);
    status.textContent = `Error: ${err.message}`;
    aiOutput.textContent = String(err);
  }
});

function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }