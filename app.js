const sites = {
  charlife: {
    sariakandi: {
      label: 'Sariakandi · Jamuna', breadcrumb: 'Sariakandi', mapTitle: 'Jamuna River · Sariakandi', district: 'Bogura District',
      name: 'Sariakandi char belt', location: 'Sariakandi Upazila, Bogura',
    },
    kazipur: {
      label: 'Kazipur · Jamuna', breadcrumb: 'Kazipur', mapTitle: 'Jamuna River · Kazipur', district: 'Sirajganj District',
      name: 'Kazipur char belt', location: 'Kazipur Upazila, Sirajganj',
    }
  },
  canalwatch: {
    ramchandrapur: {
      label: 'Ramchandrapur · Dhaka', breadcrumb: 'Dhaka', mapTitle: 'Ramchandrapur Khal · Mohammadpur', district: 'Dhaka North City Corporation',
      name: 'Ramchandrapur Khal', location: 'Mohammadpur, Dhaka',
    },
    chaktai: {
      label: 'Chaktai Khal · Chattogram', breadcrumb: 'Chattogram', mapTitle: 'Chaktai Khal · Chattogram', district: 'Chattogram City Corporation',
      name: 'Chaktai Khal', location: 'Chawkbazar, Chattogram',
    },
    arial_beel: {
      label: 'Arial Beel · Shyamsiddhi sample', breadcrumb: 'Arial Beel', mapTitle: 'Arial Beel · Shyamsiddhi sample', district: 'Munshiganj District',
      name: 'Arial Beel · sample window', location: 'Shyamsiddhi, Sreenagar Upazila, Munshiganj',
      mapLabels: { town: 'SHYAMSIDDHI', sub: 'MUNSHIGANJ DISTRICT', water: 'A R I A L  B E E L', farTown: 'SREENAGAR', farSub: 'UPAZILA', char: 'WETLAND SAMPLE WINDOW', region: 'ARIAL BEEL', regionSub: 'OSM MAPPED OUTLINE', grid1: 'AB-01', grid2: 'AB-02' }
    }
  }
};

const modules = {
  charlife: {
    kicker: 'CHARLIFE FIELD ATLAS', title: 'Read the river’s next move.',
    description: 'Track bank change, char stability, and the safe window for planting along the Jamuna.',
    options: [['sariakandi', 'Sariakandi · Jamuna'], ['kazipur', 'Kazipur · Jamuna']], defaultSite: 'sariakandi',
    mapStatus: 'SAR + optical composite', timelineTitle: 'Change through time', evidence: 'Bankline movement'
  },
  canalwatch: {
    kicker: 'CANALWATCH FIELD ATLAS', title: 'Follow the waterways that remain.',
    description: 'Review possible canal filling and blockages across urban waterways and wetlands.',
    options: [['ramchandrapur', 'Ramchandrapur · Dhaka'], ['chaktai', 'Chaktai Khal · Chattogram'], ['arial_beel', 'Arial Beel · Shyamsiddhi sample']], defaultSite: 'ramchandrapur',
    mapStatus: 'Optical + SAR review', timelineTitle: 'Change through time', evidence: 'Canal change'
  }
};

let activeModule = 'charlife';
let activeSiteId = 'sariakandi';
let timelineTimer = null;
let zoomLevel = 1;
let apiMode = false;
let apiRuntimeCurrent = null;
let liveRegions = new Map();
let liveMap = null;
let bangladeshBasemapLoaded = false;
let mapViewMode = 'bangladesh'; // starts on full Bangladesh overview by default
let bankTransectLayer = null;
let bankTransectDrawing = false;
let bankTransectStart = null;
let bankTransectCoordinates = null;
let bankTransectResult = null;
let bankProfileLayer = null;
let bankProfileDrawing = false;
let bankProfileStart = null;
let bankProfileCoordinates = null;
let bankProfileResult = null;
let osmScenarioLayer = null;
let osmScenarioDrawing = false;
let osmScenarioCoordinate = null;
let osmScenarioResult = null;
let microzoneDrawLayer = null;
let hotspotBadgeLayer = null;
let microzoneDrawing = false;
let microzoneVertices = [];
let liveTimelineOrdered = [];
let liveTimelineTimer = null;
let liveRegionRequestVersion = 0;
let aoiLayer = null;
let analysisLayer = null;
let newWaterLayer = null;
let analysisDetailLayer = null;
let radarProxyLayer = null;
let baselineLayer = null;
let microzoneLayer = null;
let osmWaterwayLayer = null;
let osmWetlandLayer = null;
let hydroRiversLayer = null;
let hydroBasinsLayer = null;
let adminBoundaryLayer = null;
let liveSceneItems = [];
let liveRadarItems = [];
let latestLiveAnalysis = null;
let liveAnalysisItems = [];
let selectedAnalysisId = null;
let nisarContextRequestId = 0;
let spectralHistoryRequestId = 0;
let currentSpectralHistory = null;
let currentSpectralHistoryRegionId = null;
let eventSpectralHistoryRequestId = 0;
let currentEventSpectralHistory = null;
let nisarExtractionAvailable = false;
let observationAdminToken = '';
let microzoneLookupRequestId = 0;
let chirpsSelectedRange = null;
let chirpsActionMessage = '';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const regionSelect = $('#region-select');
const infoDialog = $('#info-dialog');
const ivrDialog = $('#ivr-dialog');
const reportDialog = $('#report-dialog');
const dossierDialog = $('#dossier-dialog');

function selectedSite() { return sites[activeModule][activeSiteId]; }

function updateFieldLabelTemplateLink() {
  const link = $('#download-field-label-template');
  if (!link) return;
  const role = $('#field-validation-role')?.value || 'holdout';
  link.href = `/api/v1/observations/field-label-template/${encodeURIComponent(activeSiteId)}?validation_role=${encodeURIComponent(role)}`;
}

function updateFieldMeasurementTemplateLink() {
  const link = $('#download-field-measurements-template');
  if (link) link.href = `/api/v1/measurements/template/${encodeURIComponent(activeSiteId)}`;
  const exportLink = $('#download-verified-measurements');
  if (exportLink) exportLink.href = `/api/v1/measurements/geojson?region_id=${encodeURIComponent(activeSiteId)}`;
}

function updateMicrozoneTemplateLink() {
  const link = $('#download-microzone-template');
  if (link) link.href = `/api/v1/regions/${encodeURIComponent(activeSiteId)}/microzones/template`;
}

function currentDhakaDateTimeInput() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

function dhakaIsoDate(value, fallback = '') {
  if (!value) return fallback;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return fallback;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function openObservationForm() {
  const timeInput = $('#observation-time');
  if (timeInput && !timeInput.value) timeInput.value = currentDhakaDateTimeInput();
  $('#observation-submit-status').textContent = '';
  $('#observation-zone-status').textContent = 'Zone lookup sends coordinates to this local API and checks only operator-supplied polygons; no zone is inferred from the approximate pilot area.';
  reportDialog.showModal();
}

async function lookupObservationZone() {
  const status = $('#observation-zone-status');
  const latitude = Number($('#observation-latitude').value);
  const longitude = Number($('#observation-longitude').value);
  if (!$('#observation-latitude').value || !$('#observation-longitude').value || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    status.textContent = 'Enter both latitude and longitude before looking up a local zone.';
    return;
  }
  if (!apiMode) {
    status.textContent = 'Connect the local API to look up operator-defined zones.';
    return;
  }
  const requestId = ++microzoneLookupRequestId;
  status.textContent = 'Checking the supplied coordinate against local zone polygons…';
  try {
    const response = await fetch(`/api/v1/regions/${encodeURIComponent(activeSiteId)}/microzones/locate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ longitude, latitude })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'Local zone lookup failed.');
    if (requestId !== microzoneLookupRequestId || activeSiteId !== result.region_id) return;
    if (result.status === 'matched') {
      const match = result.matches[0];
      const landmark = match.landmark ? ` · ${match.landmark}` : '';
      status.textContent = `${match.zone_code} · ${match.label}${landmark} · operator-supplied reference; verify locally.`;
    } else if (result.status === 'overlapping_zones') {
      status.textContent = 'This coordinate falls in overlapping zone polygons; no zone is assigned. Ask the local reviewer to resolve the boundaries.';
    } else if (result.status === 'no_zones_loaded') {
      status.textContent = 'No operator-defined zones are loaded for this pilot. No zone was inferred.';
    } else {
      status.textContent = 'No operator-defined zone covers this coordinate. No zone was inferred.';
    }
  } catch (error) {
    if (requestId === microzoneLookupRequestId) status.textContent = error.message;
  }
}

function updateDossierPreview() {
  if (apiMode) {
    const region = liveRegions.get(activeSiteId);
    if (!region) return;
    $('#dossier-title').textContent = 'Review a preliminary satellite screen';
    $('#dossier-label').textContent = 'PRELIMINARY SCREENING REPORT';
    $('#dossier-description').textContent = 'This report summarizes paired public catalog scenes and transparent screening rules. Field and legal review are still required.';
    $('#dossier-caveat').textContent = 'This report is not a signed or court-ready legal dossier. No authoritative cadastral baseline, calibrated model, or field verification is attached.';
    $('#dossier-brand').textContent = 'CanalWatchAI';
    $('#dossier-subtitle').textContent = latestLiveAnalysis ? 'Live paired-scene review' : 'Local API · awaiting a completed screen';
    $('.review-stamp').textContent = latestLiveAnalysis ? 'FIELD REVIEW' : 'AWAITING SCREEN';
    $('#dossier-area').textContent = region.label;
    $('#dossier-class').textContent = latestLiveAnalysis ? 'Preliminary, not verified' : 'No paired screen yet';
    const beforeDate = latestLiveAnalysis?.result?.before?.datetime;
    const afterDate = latestLiveAnalysis?.result?.after?.datetime;
    const formatAcquisitionDate = value => value ? dhakaIsoDate(value) : null;
    $('#dossier-window').textContent = latestLiveAnalysis
      ? [formatAcquisitionDate(beforeDate), formatAcquisitionDate(afterDate)].filter(Boolean).join(' → ') || 'Acquisition dates unavailable'
      : 'No image pair selected';
    $('#dossier-size').textContent = latestLiveAnalysis ? 'See area table in report' : 'No paired screen yet';
    $('#dossier-reference').textContent = 'OSM + HydroRIVERS context only · no parcel layer';
    return;
  }
  const site = selectedSite();
  const canalMode = activeModule === 'canalwatch';
  $('#dossier-title').textContent = canalMode ? 'Illustrative canal review' : 'Illustrative riverbank review';
  $('#dossier-description').textContent = 'Demonstration interface only. No satellite analysis, forecast, measurement, or verified evidence is loaded.';
  $('#dossier-brand').textContent = `DeltaField · ${canalMode ? 'CanalWatch' : 'CharLife'}`;
  $('#dossier-subtitle').textContent = 'Illustrative interface preview';
  $('#dossier-area').textContent = `${site.name} · illustrative area only`;
  $('#dossier-class').textContent = 'No analysis loaded';
  $('#dossier-window').textContent = 'Illustrative timeline only';
  $('#dossier-size').textContent = 'No measurement available';
  $('#dossier-reference').textContent = 'No parcel layer connected';
}

function renderDemoUnavailableState() {
  if (apiMode) return;
  const canalMode = activeModule === 'canalwatch';
  $('#page-title').textContent = 'Demonstration dashboard';
  $('#page-description').textContent = 'Illustrative layout only. Start the local API to load public source data and run a preliminary screen.';
  $('#map-status').textContent = 'Illustrative diagram · no live layers';
  $('#map-subtitle').innerHTML = 'Demonstration layout <span class="subtle-divider">/</span> not a georeferenced map';
  $('#layer-main-label').textContent = 'Illustrative waterway linework';
  $('#layer-detail-label').textContent = 'No measured transects';
  $('#layer-zone-label').textContent = 'No boundary data';
  $('.map-legend .legend-title').textContent = 'Illustrative key';
  $$('.map-legend > span:not(.legend-title)').forEach((item, index) => {
    if (index === 0) item.innerHTML = '<i class="legend-current"></i>Diagram line';
    if (index === 1) item.innerHTML = '<i class="legend-prior"></i>Example line';
    if (index === 2) item.innerHTML = '<i class="legend-char"></i>Not a boundary';
  });
  $('.scale-mark text').textContent = 'not to scale';
  $('#site-coordinates').textContent = 'No live monitoring boundary loaded';
  $('#confidence-tag').textContent = 'No analysis loaded';
  $('.risk-indicator').style.backgroundColor = '#9aa79f';
  $('#confidence-tag').style.background = '#eef2ec';
  $('#confidence-tag').style.color = '#607267';
  $$('.nav-count').forEach(item => { item.textContent = ''; item.hidden = true; });
  $('#risk-status').textContent = 'No live screening result';
  $('#risk-value').textContent = '—';
  $('#risk-change').textContent = 'No forecast or risk score available';
  $('#risk-period-label').textContent = 'No calibrated model';
  $('#risk-meter-fill').style.width = '0%';
  $('#retreat-rate').textContent = 'No measurement available';
  $('.risk-foot > span').textContent = 'No live result';
  $('.metric-row .metric:first-child > span').textContent = canalMode ? 'Channel change' : 'Crop window';
  $('.metric-row .metric:nth-child(2) > span').textContent = canalMode ? 'Canal continuity' : 'Char stability';
  $('#planting-window').textContent = 'Not assessed';
  $('#planting-tag').textContent = 'No validated calendar';
  $('#stability-score').textContent = 'Not calibrated';
  $('#stability-tag').textContent = 'No time series';
  $('#bangla-advisory').textContent = 'এই ডেমোতে যাচাইকৃত পূর্বাভাস, ফসলের পরামর্শ বা বাস্তব পর্যবেক্ষণ নেই।';
  $('.advisory-head strong').textContent = 'Demonstration only';
  $('#ivr-intro').textContent = 'Browser speech preview only. Phone service needs a telephony account, public HTTPS endpoint, and locally appropriate Bangla prompts.';
  $('#call-flow-button').innerHTML = 'Browser voice <span>demo only</span>';
  $('#ivr-label').textContent = 'BROWSER VOICE · DEMO';
  $('#ivr-dialog [data-ivr="1"] strong').textContent = 'Crop calendar';
  $('#ivr-dialog [data-ivr="1"] small').textContent = 'No validated crop window or safety advice is available';
  $('#ivr-dialog [data-ivr="2"] strong').textContent = 'Bank or channel change';
  $('#ivr-dialog [data-ivr="2"] small').textContent = 'No field-verified current retreat speed is available';
  $('#ivr-dialog [data-ivr="2"] i').textContent = 'Listen';
  $('#ivr-dialog [data-ivr="3"] strong').textContent = 'Log an observation';
  $('#ivr-dialog [data-ivr="3"] small').textContent = 'Requires a connected local API to save the report';
  $('#ivr-dialog [data-ivr="3"] i').textContent = 'Unavailable';
  $('#chart-heading').textContent = 'No measured time series';
  $('#timeline-description').textContent = 'The timeline and map are interface illustrations, not measured observations.';
  $('#chart-foot-value').textContent = 'No measurements';
  $('.chart-card').hidden = true;
  $('.timeline-bar').hidden = true;
  $('.inspector-footer > span:nth-child(2)').textContent = 'Illustrative interface; no live data';
  $('#hotspot-name').textContent = 'Illustrative marker';
  $('#hotspot-meta').textContent = 'not a detected change';
  $('.layer-hotspots').style.display = 'none';
  $('#map-svg-desc').textContent = 'Illustrative interface diagram only. It does not show measured satellite imagery, a verified geographic boundary, or a detected change.';
  $('#workspace-badge').innerHTML = '<span class="demo-dot"></span> Demonstration only · no live data';
  $('#observation-list').innerHTML = '<p class="workspace-message">Illustrative sample reports are disabled. Connect the local API to view reports stored in the project database.</p>';
  $('#observation-review-tools').hidden = true;
  $('#download-verified-observations').hidden = true;
  $('#reviewed-export-note').hidden = true;
  $('#export-geojson').disabled = true;
  $('#export-geojson').title = 'Connect the local API and run an analysis before exporting operational GeoJSON.';
  updateDossierPreview();
}

function setRegionOptions() {
  regionSelect.replaceChildren(...modules[activeModule].options.map(([value, label]) => {
    const option = document.createElement('option'); option.value = value; option.textContent = label; return option;
  }));
  activeSiteId = modules[activeModule].defaultSite;
  regionSelect.value = activeSiteId;
}

function renderDashboard() {
  const module = modules[activeModule];
  const site = selectedSite();
  updateFieldLabelTemplateLink();
  updateFieldMeasurementTemplateLink();
  updateMicrozoneTemplateLink();
  $('#module-kicker').textContent = module.kicker;
  $('#page-title').textContent = module.title;
  $('#page-description').textContent = module.description;
  $('#breadcrumb-region').textContent = site.breadcrumb;
  $('#map-title').textContent = site.mapTitle;
  $('#map-subtitle').innerHTML = `${site.district} <span class="subtle-divider">/</span> Bangladesh`;
  $('#map-status').textContent = 'Illustrative diagram · no live layers';
  $('#site-name').textContent = site.name;
  $('#site-location').textContent = site.location;
  $('#site-coordinates').textContent = 'No live monitoring boundary loaded';
  $('#risk-status').textContent = 'No live screening result';
  $('#risk-value').textContent = '—';
  $('#risk-change').textContent = 'No forecast or risk score available';
  $('#risk-period-label').textContent = 'No calibrated model';
  $('#risk-meter-fill').style.width = '0%';
  $('#retreat-rate').textContent = 'No measurement available';
  const canalMode = activeModule === 'canalwatch';
  $('#bank-shift-panel').hidden = !apiMode || canalMode;
  $('.risk-foot > span').textContent = canalMode ? 'Flagged area' : 'Retreat watch';
  $('.metric-row .metric:first-child > span').textContent = canalMode ? 'Possible fill area' : 'Safe planting window';
  $('.metric-row .metric:nth-child(2) > span').textContent = canalMode ? 'Channel continuity' : 'Char stability';
  $('#planting-window').textContent = 'Not assessed';
  $('#planting-tag').textContent = 'No validated crop calendar';
  $('#stability-score').textContent = 'Not calibrated';
  $('#stability-tag').textContent = 'No time series';
  $('#bangla-advisory').textContent = 'এই ডেমোতে যাচাইকৃত পূর্বাভাস, ফসলের পরামর্শ বা বাস্তব পর্যবেক্ষণ নেই।';
  $('#chart-heading').textContent = 'No measured time series';
  $('#timeline-description').textContent = 'No historical satellite series has been loaded.';
  $('#chart-foot-value').textContent = 'No measurements';
  $$('.module-link').forEach(button => button.classList.toggle('selected', button.dataset.module === activeModule));
  $$('.nav-count').forEach(item => { item.textContent = ''; item.hidden = true; });
  const map = $('.delta-map');
  $('.char-water').style.display = canalMode ? 'none' : '';
  $('.river-islands').style.display = canalMode ? 'none' : '';
  $('.canal-context').style.display = canalMode ? '' : 'none';
  $('.char-banklines').style.display = canalMode ? 'none' : '';
  $('.canal-banklines').style.display = canalMode ? '' : 'none';
  $('.layer-transects').classList.toggle('layer-hidden', !$('[data-layer-control="transects"]').checked);
  $('.char-transects').style.display = canalMode ? 'none' : '';
  $('.canal-sar').style.display = canalMode ? '' : 'none';
  $('.layer-grid').style.transform = canalMode ? 'translate(0px, 65px)' : '';
  $('.layer-hotspots').style.transform = canalMode ? 'translate(-20px, 75px)' : '';
  const defaultMapLabels = canalMode
    ? activeSiteId === 'chaktai'
      ? { town: 'CHAWKBAZAR', sub: 'CHATTOGRAM', water: 'C H A K T A I  K H A L', farTown: 'KARNAPHULI', farSub: 'CHATTOGRAM', char: 'URBAN DRAINAGE CHANNEL', region: 'CHATTOGRAM', regionSub: 'CITY AREA', grid1: 'CW-02', grid2: 'CW-03' }
      : { town: 'MOHAMMADPUR', sub: 'DHAKA DISTRICT', water: 'R A M C H A N D R A P U R  K H A L', farTown: 'HAZARIBAGH', farSub: 'WESTERN DHAKA', char: 'URBAN DRAINAGE CHANNEL', region: 'BURIGANGA', regionSub: 'RIVER CONNECTOR', grid1: 'CW-02', grid2: 'CW-03' }
    : activeSiteId === 'kazipur'
      ? { town: 'KAZIPUR', sub: 'SIRAJGANJ DISTRICT', water: 'J A M U N A', farTown: 'SARIAKANDI', farSub: 'UNION PARISHAD', char: 'CHAR KALITOLA', region: '', regionSub: '', grid1: 'C-04', grid2: 'C-05' }
      : { town: 'SARIAKANDI', sub: 'BOGURA DISTRICT', water: 'J A M U N A', farTown: 'KAMALPUR', farSub: 'UNION PARISHAD', char: 'CHAR KALITOLA', region: 'KAZIPUR', regionSub: 'SIRAJGANJ', grid1: 'C-04', grid2: 'C-05' };
  const mapLabels = site.mapLabels || defaultMapLabels;
  $('#map-label-town').textContent = mapLabels.town;
  $('#map-label-sub').textContent = mapLabels.sub;
  $('#map-label-water').textContent = mapLabels.water;
  $('#map-label-water').setAttribute('x', canalMode ? '333' : '492');
  $('#map-label-far-town').textContent = mapLabels.farTown;
  $('#map-label-far-sub').textContent = mapLabels.farSub;
  $('#map-label-char').textContent = mapLabels.char;
  $('#map-label-region').textContent = mapLabels.region;
  $('#map-label-region-sub').textContent = mapLabels.regionSub;
  $('#map-label-region').style.display = mapLabels.region ? '' : 'none';
  $('#map-label-region-sub').style.display = mapLabels.regionSub ? '' : 'none';
  $('#map-grid-label-1').textContent = mapLabels.grid1;
  $('#map-grid-label-2').textContent = mapLabels.grid2;
  $('#hotspot-name').textContent = canalMode ? 'Possible fill' : 'Bank retreat';
  $('#hotspot-meta').textContent = canalMode ? 'review needed · demo' : '1.4 km · high watch';
  $('.scale-mark text').textContent = 'not to scale';
  $('#map-svg-title').textContent = `${site.mapTitle} monitoring map illustration`;
  $('#map-svg-desc').textContent = activeSiteId === 'arial_beel'
    ? 'Illustrative interface diagram for the Arial Beel sample window. The mapped wetland outline is a separate OpenStreetMap reference and the sample window does not cover the full beel.'
    : canalMode
    ? 'A demonstration illustration showing an urban drainage channel, surrounding city blocks, a possible filling segment, and review zones.'
    : 'A demonstration map showing river channels, changing banks, char grids, and a selected retreat observation near the Jamuna.';
  map.classList.toggle('canal-view', canalMode);
  if (canalMode) {
    $('#layer-main-label').textContent = 'Channel baseline & flagged change';
    $('#layer-detail-label').textContent = 'SAR structure signals';
    $('#layer-zone-label').textContent = 'Review zones';
    $('#chart-unit').innerHTML = 'Width change <span>⌄</span>';
    $('#chart-current-point').setAttribute('cx', '620');
    $('#chart-current-rule').setAttribute('d', 'M620 12V137');
    $('#chart-current-point').setAttribute('cy', '69');
    $$('.map-legend > span:not(.legend-title)').forEach((item, index) => {
      if (index === 0) item.innerHTML = '<i class="legend-current"></i>Current channel';
      if (index === 1) item.innerHTML = '<i class="legend-prior"></i>Prior extent';
      if (index === 2) item.innerHTML = '<i class="legend-char"></i>Review zone';
    });
    $('.layer-grid').querySelectorAll('path').forEach(path => path.setAttribute('fill', '#d36a4e'));
  } else {
    $('#layer-main-label').textContent = 'Water extent & bank shift';
    $('#layer-detail-label').textContent = 'Erosion transects';
    $('#layer-zone-label').textContent = 'Char micro-zones';
    $('#chart-unit').innerHTML = 'Metres / year <span>⌄</span>';
    $('#chart-current-point').setAttribute('cx', '658');
    $('#chart-current-rule').setAttribute('d', 'M658 12V137');
    $('#chart-current-point').setAttribute('cy', '57');
    $$('.map-legend > span:not(.legend-title)').forEach((item, index) => {
      if (index === 0) item.innerHTML = '<i class="legend-current"></i>Current bank';
      if (index === 1) item.innerHTML = '<i class="legend-prior"></i>Prior extent';
      if (index === 2) item.innerHTML = '<i class="legend-char"></i>Char grid';
    });
    $('.layer-grid').querySelectorAll('path').forEach(path => path.setAttribute('fill', '#e9c978'));
  }
  $('#timeline-slider').value = $('#timeline-slider').value || 2026;
  updateTimeline();
  if (apiMode) {
    renderLiveSummary();
    updateLiveRegion();
  } else renderDemoUnavailableState();
}

function updateTimeline() {
  const year = Number($('#timeline-slider').value);
  $('#timeline-year').textContent = year;
  $('#map-svg-title').textContent = `${selectedSite().mapTitle} monitoring map, ${year}`;
  const drift = (2026 - year) * 1.4;
  const scenePath = activeModule === 'canalwatch' ? $('.canal-current-channel') : $('.char-current-bank');
  scenePath.style.transform = `translate(${-drift}px, ${drift * .35}px)`;
  scenePath.style.transformOrigin = 'center';
  $('#chart-current-rule').style.transform = `translateX(${(year - 2026) * 1.7}px)`;
  $('#chart-current-point').style.transform = `translate(${(year - 2026) * 1.7}px, ${(2026 - year) * .7}px)`;
  updateDossierPreview();
}

function setModule(moduleId) {
  if (!modules[moduleId]) return;
  clearBankTransect();
  activeModule = moduleId;
  clearOsmScenario();
  setRegionOptions();
  $('#map-stage').classList.remove('comparison-off');
  $('#compare-toggle').setAttribute('aria-pressed', 'true');
  latestLiveAnalysis = null;
  liveAnalysisItems = [];
  selectedAnalysisId = null;
  $('#analysis-history-select').replaceChildren(new Option('Loading saved reviews…', ''));
  $('#analysis-history-select').disabled = true;
  renderDashboard();
  if (apiMode) { loadWeather(); loadRiverDischarge(); loadRainfallObservations(); loadImergRainfall(); loadChirpsRainfall(); loadSurfaceWater(); loadWaterHistory(); loadSpectralHistory(); loadOsmWaterwayContext(); loadOsmWetlandContext(); loadWaterPersistence(); loadSoilContext(); loadTerrainContext(); loadNisarContext(); loadCropCalendars(); loadBarcCropSuitability(); loadLiveObservations(); loadFieldMeasurements(); refreshLatestAnalysis(); }
}

$$('.module-link').forEach(button => button.addEventListener('click', () => setModule(button.dataset.module)));
regionSelect.addEventListener('change', () => { mapViewMode = 'pilot'; clearOsmScenario(); clearBankTransect(); activeSiteId = regionSelect.value; latestLiveAnalysis = null; liveAnalysisItems = []; selectedAnalysisId = null; $('#analysis-history-select').replaceChildren(new Option('Loading saved reviews…', '')); $('#analysis-history-select').disabled = true; $('#mndwi-water-threshold').value = ''; renderDashboard(); if (apiMode) { loadWeather(); loadRiverDischarge(); loadRainfallObservations(); loadImergRainfall(); loadChirpsRainfall(); loadSurfaceWater(); loadWaterHistory(); loadSpectralHistory(); loadOsmWaterwayContext(); loadOsmWetlandContext(); loadWaterPersistence(); loadSoilContext(); loadTerrainContext(); loadNisarContext(); loadCropCalendars(); loadBarcCropSuitability(); loadLiveObservations(); loadFieldMeasurements(); refreshLatestAnalysis(); } });
$('#timeline-slider').addEventListener('input', updateTimeline);

$('#layers-button').addEventListener('click', () => {
  const popover = $('#layers-popover');
  const open = popover.hidden;
  popover.hidden = !open;
  $('#layers-button').setAttribute('aria-expanded', String(open));
});
$$('[data-layer-control]').forEach(input => input.addEventListener('change', () => {
  const layer = $(`[data-layer="${input.dataset.layerControl}"]`);
  layer.classList.toggle('layer-hidden', !input.checked);
}));
$$('[data-live-layer]').forEach(input => input.addEventListener('change', applyLiveLayerVisibility));
$('#compare-toggle').addEventListener('click', event => {
  const button = event.currentTarget;
  const on = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', String(on));
  $('#map-stage').classList.toggle('comparison-off', !on);
});
$('#zoom-in').addEventListener('click', () => { if (apiMode && liveMap) return liveMap.zoomIn(); zoomLevel = Math.min(1.45, zoomLevel + .1); $('.delta-map').style.transform = `scale(${zoomLevel})`; });
$('#zoom-out').addEventListener('click', () => { if (apiMode && liveMap) return liveMap.zoomOut(); zoomLevel = Math.max(.9, zoomLevel - .1); $('.delta-map').style.transform = `scale(${zoomLevel})`; });
$('#recenter').addEventListener('click', () => { if (apiMode && liveMap) return focusLiveRegion(); zoomLevel = 1; $('.delta-map').style.transform = ''; });
$('#bangladesh-overview')?.addEventListener('click', () => {
  if (!apiMode || !liveMap) return;
  mapViewMode = 'bangladesh';
  updateMapViewBadges();
  liveMap.fitBangladesh(true);
});
$('#focus-pilot-view')?.addEventListener('click', () => {
  if (!apiMode || !liveMap) return;
  mapViewMode = 'pilot';
  updateMapViewBadges();
  focusLiveRegion();
});
$('#export-map-png')?.addEventListener('click', () => {
  if (!apiMode || !liveMap) return;
  const site = selectedSite();
  const label = site?.label || activeSiteId || 'Bangladesh';
  liveMap.exportPNG(`canalwatchai-${activeSiteId || 'bangladesh'}-map.png`, `CanalWatchAI · ${label}`);
});
const mapRegionSearch = $('#map-region-search');
const mapRegionSearchResults = $('#map-region-search-results');
if (mapRegionSearch && mapRegionSearchResults) {
  const renderSearchResults = () => {
    if (!apiMode || !liveMap) return;
    const matches = liveMap.searchRegions(mapRegionSearch.value, 8);
    if (!matches.length) {
      mapRegionSearchResults.hidden = true;
      mapRegionSearchResults.replaceChildren();
      return;
    }
    mapRegionSearchResults.innerHTML = matches.map((item, idx) =>
      `<button type="button" class="map-search-item" role="option" data-search-idx="${idx}"><strong>${escapeHTML(item.name)}</strong><small>${escapeHTML(item.subtitle || '')}</small></button>`
    ).join('');
    mapRegionSearchResults._matches = matches;
    mapRegionSearchResults.hidden = false;
  };
  mapRegionSearch.addEventListener('input', renderSearchResults);
  mapRegionSearch.addEventListener('focus', renderSearchResults);
  mapRegionSearch.addEventListener('keydown', event => {
    if (event.key === 'Escape') { mapRegionSearchResults.hidden = true; return; }
    if (event.key === 'Enter' && mapRegionSearchResults._matches?.length) {
      event.preventDefault();
      liveMap.focusRegionResult(mapRegionSearchResults._matches[0]);
      mapRegionSearchResults.hidden = true;
    }
  });
  mapRegionSearchResults.addEventListener('click', event => {
    const btn = event.target.closest('.map-search-item');
    if (!btn || !mapRegionSearchResults._matches) return;
    const item = mapRegionSearchResults._matches[Number(btn.dataset.searchIdx)];
    if (item) liveMap.focusRegionResult(item);
    mapRegionSearch.value = item?.name || '';
    mapRegionSearchResults.hidden = true;
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('#map-region-search-wrap')) mapRegionSearchResults.hidden = true;
  });
}

$('#timeline-play').addEventListener('click', event => {
  const button = event.currentTarget;
  if (timelineTimer) {
    clearInterval(timelineTimer); timelineTimer = null; button.classList.remove('is-playing'); button.setAttribute('aria-label', 'Play image timeline'); return;
  }
  if (Number($('#timeline-slider').value) >= 2026) $('#timeline-slider').value = 2016;
  button.classList.add('is-playing'); button.setAttribute('aria-label', 'Pause image timeline');
  timelineTimer = setInterval(() => {
    const slider = $('#timeline-slider');
    if (Number(slider.value) >= 2026) { clearInterval(timelineTimer); timelineTimer = null; button.classList.remove('is-playing'); button.setAttribute('aria-label', 'Play image timeline'); return; }
    slider.value = Number(slider.value) + 1; updateTimeline();
  }, 700);
});

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

$('#export-geojson').addEventListener('click', () => {
  if (apiMode) {
    if (!latestLiveAnalysis) return setWorkspaceMessage('Run a paired scene screen before exporting GeoJSON.');
    fetch(`/api/v1/analyses/${latestLiveAnalysis.id}/geojson`).then(response => {
      if (!response.ok) throw new Error('GeoJSON download failed.');
      return response.json();
    }).then(data => downloadFile(`canalwatchai-${activeSiteId}-${latestLiveAnalysis.id}.geojson`, JSON.stringify(data, null, 2), 'application/geo+json'))
      .catch(error => setWorkspaceMessage(error.message));
    return;
  }
  const site = selectedSite();
  const feature = {
    type: 'Feature', geometry: null,
    properties: { name: site.name, module: activeModule, data_status: 'illustrative_demo_only', risk_percent: null, note: 'No operational geometry or measurement is available in demonstration mode.' }
  };
  downloadFile(`deltafield-${activeModule}-${activeSiteId}-demo.geojson`, JSON.stringify({ type: 'FeatureCollection', features: [feature] }, null, 2), 'application/geo+json');
});

function openInfo() {
  $('#dialog-title').textContent = apiMode ? 'Public-data screening workspace' : 'A field atlas in demonstration mode';
  $('#dialog-copy').textContent = apiMode
    ? 'Live mode searches public Sentinel and Landsat catalogs and processes selected scene pairs locally. The pilot areas are approximate, index thresholds are uncalibrated, and no forecast or legal determination is produced.'
    : 'The map drawing is an illustrative, non-georeferenced diagram. No live satellite scenes, scores, field reports, or forecast values are loaded. Start the local API to load public catalog data.';
  infoDialog.showModal();
}
$('#about-button').addEventListener('click', openInfo);
$('#source-info').addEventListener('click', openInfo);
$('#dialog-done').addEventListener('click', () => infoDialog.close());
$('#call-flow-button').addEventListener('click', () => ivrDialog.showModal());
$('#add-observation').addEventListener('click', openObservationForm);
$('#view-observations').addEventListener('click', () => $('#observations').scrollIntoView({ behavior: 'smooth', block: 'center' }));
$('#listen-button').addEventListener('click', () => speak(apiMode ? $('#bangla-advisory').textContent : selectedSite().bangla, 'bn-BD'));

$('#enable-observation-review').addEventListener('click', () => {
  const input = $('#observation-admin-token');
  if (!input.value.trim()) {
    $('#observation-review-status').textContent = 'Enter the API_ADMIN_TOKEN configured in the local .env.';
    return;
  }
  observationAdminToken = input.value.trim();
  input.value = '';
  $('#observation-review-status').textContent = 'Token held in memory for this page; the API checks it when a review action is submitted.';
  loadLiveObservations();
  loadFieldMeasurements();
  if (latestLiveAnalysis?.id) loadFieldValidation(latestLiveAnalysis.id);
});

$('#clear-observation-review').addEventListener('click', () => {
  observationAdminToken = '';
  $('#observation-admin-token').value = '';
  $('#observation-review-status').textContent = 'Reviewer token cleared from this page.';
  loadLiveObservations();
  loadFieldMeasurements();
  if (latestLiveAnalysis?.id) loadFieldValidation(latestLiveAnalysis.id);
});

$('#import-field-labels').addEventListener('click', async () => {
  const fileInput = $('#field-label-file');
  const file = fileInput.files?.[0];
  const status = $('#observation-review-status');
  if (!observationAdminToken) {
    status.textContent = 'Enable reviewer actions with the local API_ADMIN_TOKEN before importing labels.';
    return;
  }
  if (!file) {
    status.textContent = 'Choose a GeoJSON FeatureCollection first.';
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    status.textContent = 'GeoJSON exceeds the 10 MB import limit.';
    return;
  }
  const button = $('#import-field-labels');
  button.disabled = true;
  status.textContent = 'Importing labels as pending review…';
  try {
    const textContent = await file.text();
    JSON.parse(textContent);
    const validationRole = $('#field-validation-role').value;
    const response = await fetch(`/api/v1/observations/field-labels?region_id=${encodeURIComponent(activeSiteId)}&validation_role=${encodeURIComponent(validationRole)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/geo+json', 'X-API-Admin-Token': observationAdminToken },
      body: textContent
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'Could not import field labels.');
    status.textContent = `Imported ${result.imported_count} ${validationRole} labels for ${activeSiteId}; all remain pending review.`;
    fileInput.value = '';
    await loadLiveObservations();
  } catch (error) {
    status.textContent = error instanceof SyntaxError ? 'The selected file is not valid JSON.' : error.message;
  } finally {
    button.disabled = false;
  }
});

$('#field-validation-role').addEventListener('change', updateFieldLabelTemplateLink);

$('#import-field-measurements').addEventListener('click', async () => {
  const status = $('#field-measurements-status');
  const fileInput = $('#field-measurements-file');
  const file = fileInput.files?.[0];
  if (!observationAdminToken) {
    status.textContent = 'Enable reviewer actions with the local API_ADMIN_TOKEN before importing measurements.';
    return;
  }
  if (!file) {
    status.textContent = 'Choose a GeoJSON FeatureCollection first.';
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    status.textContent = 'GeoJSON exceeds the 10 MB import limit.';
    return;
  }
  const button = $('#import-field-measurements');
  button.disabled = true;
  status.textContent = 'Validating measurement values and importing as pending review…';
  try {
    const content = await file.text();
    JSON.parse(content);
    const response = await fetch(`/api/v1/measurements?region_id=${encodeURIComponent(activeSiteId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/geo+json', 'X-API-Admin-Token': observationAdminToken },
      body: content
    });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : 'The API rejected these measurements.');
    fileInput.value = '';
    status.textContent = `Imported ${result.imported_count} measurement${result.imported_count === 1 ? '' : 's'} for ${activeSiteId}; all remain pending review and are excluded from analysis.`;
    await loadFieldMeasurements();
  } catch (error) {
    status.textContent = error instanceof SyntaxError ? 'The selected file is not valid JSON.' : error.message;
  } finally {
    button.disabled = false;
  }
});

$('#field-measurement-list').addEventListener('click', async event => {
  const button = event.target.closest('[data-review-measurement]');
  if (!button) return;
  if (!observationAdminToken) {
    $('#field-measurements-status').textContent = 'Enable reviewer actions with the local API_ADMIN_TOKEN first.';
    return;
  }
  button.disabled = true;
  $('#field-measurements-status').textContent = 'Saving measurement review status…';
  try {
    const response = await fetch(`/api/v1/measurements/${encodeURIComponent(button.dataset.reviewMeasurement)}/review`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-API-Admin-Token': observationAdminToken },
      body: JSON.stringify({ status: button.dataset.reviewStatus })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : 'The API rejected this review action.');
    $('#field-measurements-status').textContent = `Measurement marked ${result.status.replaceAll('_', ' ')}. Verified export includes only field-verified records.`;
    await loadFieldMeasurements();
  } catch (error) {
    $('#field-measurements-status').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

$('#import-microzones').addEventListener('click', async () => {
  const status = $('#microzone-import-status');
  const fileInput = $('#microzone-file');
  const file = fileInput.files?.[0];
  if (!observationAdminToken) {
    status.textContent = 'Enable reviewer actions with the local API_ADMIN_TOKEN before importing zones.';
    return;
  }
  if (!file) {
    status.textContent = 'Choose a GeoJSON FeatureCollection first.';
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    status.textContent = 'GeoJSON exceeds the 10 MB import limit.';
    return;
  }
  const sourceName = $('#microzone-source-name').value.trim();
  const sourceLicense = $('#microzone-source-license').value.trim();
  const sourceUrl = $('#microzone-source-url').value.trim();
  const sourceDate = $('#microzone-source-date').value.trim();
  if (!sourceName || !sourceLicense) {
    status.textContent = 'Enter the source name and its licence or permission basis.';
    return;
  }
  const button = $('#import-microzones');
  button.disabled = true;
  status.textContent = 'Validating zone polygons and provenance…';
  try {
    const content = await file.text();
    const collection = JSON.parse(content);
    if (collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features)) {
      throw new Error('Upload must be a GeoJSON FeatureCollection.');
    }
    collection.properties = {
      ...(collection.properties || {}), source_name: sourceName, source_license: sourceLicense,
      source_url: sourceUrl, source_date: sourceDate
    };
    const response = await fetch(`/api/v1/regions/${encodeURIComponent(activeSiteId)}/microzones`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/geo+json', 'X-API-Admin-Token': observationAdminToken },
      body: JSON.stringify(collection)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'The API rejected these local zones.');
    fileInput.value = '';
    const count = result.zones?.length || 0;
    status.textContent = `Loaded ${count} operator-supplied zone${count === 1 ? '' : 's'} for ${activeSiteId}. Source and licence are attached; boundaries remain unverified reference data.`;
    await updateLiveRegion();
    await loadLiveObservations();
  } catch (error) {
    status.textContent = error instanceof SyntaxError ? 'The selected file is not valid JSON.' : error.message;
  } finally {
    button.disabled = false;
  }
});

$('#observation-list').addEventListener('click', async event => {
  const button = event.target.closest('[data-review-observation]');
  if (!button) return;
  if (!observationAdminToken) {
    $('#observation-review-status').textContent = 'Enable reviewer actions with the local API_ADMIN_TOKEN first.';
    return;
  }
  button.disabled = true;
  $('#observation-review-status').textContent = 'Saving review status…';
  try {
    const response = await fetch(`/api/v1/observations/${encodeURIComponent(button.dataset.reviewObservation)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-API-Admin-Token': observationAdminToken },
      body: JSON.stringify({ status: button.dataset.reviewStatus })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : 'The API rejected this review action.');
    $('#observation-review-status').textContent = `Review status saved: ${result.status.replaceAll('_', ' ')}.`;
    await loadLiveObservations();
  } catch (error) {
    $('#observation-review-status').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

$('#use-observation-location').addEventListener('click', () => {
  const status = $('#observation-location-status');
  const button = $('#use-observation-location');
  $('#observation-submit-status').textContent = '';
  if (!navigator.geolocation) {
    status.textContent = 'This browser does not provide device location. You can enter coordinates manually.';
    return;
  }
  button.disabled = true;
  status.textContent = 'Requesting device location…';
  navigator.geolocation.getCurrentPosition(position => {
    $('#observation-latitude').value = position.coords.latitude.toFixed(6);
    $('#observation-longitude').value = position.coords.longitude.toFixed(6);
    $('#observation-accuracy').value = String(position.coords.accuracy);
    status.textContent = `Location captured after your request; browser-reported GPS accuracy ±${Math.round(position.coords.accuracy)} m.`;
    lookupObservationZone();
    button.disabled = false;
  }, error => {
    const reason = error.code === 1 ? 'Location permission was not granted.'
      : error.code === 2 ? 'Device location is unavailable.' : 'Location request timed out.';
    status.textContent = `${reason} You can enter coordinates manually or submit without a location.`;
    button.disabled = false;
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
});

$('#locate-observation-zone').addEventListener('click', lookupObservationZone);

['#observation-latitude', '#observation-longitude'].forEach(selector => {
  $(selector).addEventListener('input', () => {
    $('#observation-accuracy').value = '';
    $('#observation-location-status').textContent = 'Coordinates edited manually; GPS accuracy is not recorded.';
    $('#observation-zone-status').textContent = 'Coordinates changed. Click “Find local zone label” to check the operator-supplied polygons.';
  });
});

function speak(text, language = 'en-BD') {
  if (!('speechSynthesis' in window)) {
    $('#ivr-response').textContent = 'Voice playback is not available in this browser. The advisory text remains available in Bangla on the dashboard.';
    if (!ivrDialog.open) ivrDialog.showModal();
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language; utterance.rate = .92;
  window.speechSynthesis.speak(utterance);
}

const ivrAudioPlayer = $('#ivr-audio-player');
$$('[data-ivr-audio]').forEach(button => button.addEventListener('click', async () => {
  const promptId = button.dataset.ivrAudio;
  const status = $('#ivr-audio-status');
  ivrAudioPlayer.hidden = false;
  ivrAudioPlayer.src = `/api/v1/telephony/audio/${encodeURIComponent(promptId)}.wav?v=20261105-08`;
  ivrAudioPlayer.load();
  status.textContent = `Loading ${button.textContent.trim()} audio preview…`;
  ivrAudioPlayer.oncanplay = () => { status.textContent = 'Machine-generated preview. Listen and have a local Bangla speaker review it before public use.'; };
  ivrAudioPlayer.onerror = () => { status.textContent = 'Audio is not available yet. Generate it with scripts/generate_bangla_ivr_audio.py after downloading the optional model.'; };
  try {
    await ivrAudioPlayer.play();
  } catch {
    status.textContent = 'Audio playback could not start in this browser. Use the player controls or try another browser.';
  }
}));

$$('[data-ivr]').forEach(button => button.addEventListener('click', () => {
  const number = button.dataset.ivr;
  if (apiMode) {
    if (number === '3') {
      $('#ivr-response').textContent = 'বেনামি প্রতিবেদন দিতে নদীর তীর বা খালের পরিবর্তনের জন্য ১, বাধা বা ভরাটের জন্য ২, অথবা বন্যার জন্য ৩ বেছে নিন। বিস্তারিত ওয়েব ফর্মে যোগ হবে এবং যাচাইয়ের অপেক্ষায় থাকবে।';
      ivrDialog.close();
      openObservationForm();
      return;
    }
    const message = number === '1'
      ? 'এই এলাকার জন্য যাচাইকৃত ফসল রোপণের সময় বা নিরাপদ ফসল পরামর্শ নেই। সরকারি আঞ্চলিক কৃষি ক্যালেন্ডার দেখুন বা স্থানীয় কৃষি কর্মকর্তার পরামর্শ নিন।'
      : 'এই এলাকার জন্য মাঠে যাচাই করা বর্তমান নদীভাঙন বা খাল পরিবর্তনের গতি নেই। ড্যাশবোর্ডের জেআরসি জলরেখা বিশ্লেষণ কেবল ঐতিহাসিক অনুসন্ধান, পূর্বাভাস নয়।';
    $('#ivr-response').textContent = message;
    speak(message, 'bn-BD');
    return;
  }
  const demoMessage = number === '1'
    ? 'এই ডেমোতে যাচাইকৃত ফসল রোপণের সময় বা নিরাপদ পরামর্শ নেই।'
    : number === '2'
      ? 'এই ডেমোতে মাঠে যাচাই করা বর্তমান নদীভাঙন বা খাল পরিবর্তনের গতি নেই।'
      : 'ফোন রিপোর্ট চালু করতে Twilio বা স্থানীয় SIP অ্যাকাউন্ট এবং HTTPS দরকার। এই ডেমোতে কোনো রিপোর্ট জমা হয়নি।';
  $('#ivr-response').textContent = demoMessage;
  speak(demoMessage, 'bn-BD');
}));

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

$('#report-form').addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const latitudeText = String(data.get('latitude') || '').trim();
  const longitudeText = String(data.get('longitude') || '').trim();
  if (Boolean(latitudeText) !== Boolean(longitudeText)) {
    $('#observation-submit-status').textContent = 'Enter both latitude and longitude, or leave both blank.';
    return;
  }
  const geometry = latitudeText && longitudeText
    ? { type: 'Point', coordinates: [Number(longitudeText), Number(latitudeText)] }
    : null;
  const accuracyText = String(data.get('accuracy_m') || '').trim();
  if (accuracyText && !geometry) {
    $('#observation-submit-status').textContent = 'Enter both coordinates before recording location accuracy.';
    return;
  }
  const observedAt = data.get('observed_at')
    ? `${data.get('observed_at')}:00+06:00`
    : null;
  if (apiMode) {
    const submit = event.currentTarget.querySelector('button[type="submit"]');
    $('#observation-submit-status').textContent = '';
    submit.disabled = true;
    fetch(`/api/v1/observations?region_id=${encodeURIComponent(activeSiteId)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reporter: data.get('name') || 'Anonymous', category: data.get('kind'), note: data.get('note'),
        observed_at: observedAt, accuracy_m: accuracyText ? Number(accuracyText) : null, geometry
      })
    }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || 'Could not submit the observation.');
      return result;
    }).then(() => { reportDialog.close(); event.currentTarget.reset(); loadLiveObservations(); })
      .catch(error => { $('#observation-submit-status').textContent = error.message; })
      .finally(() => { submit.disabled = false; });
    return;
  }
  const item = document.createElement('div'); item.className = 'observation-item new-observation';
  const initials = String(data.get('name')).trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase() || 'FD';
  item.innerHTML = `<div class="obs-avatar green-avatar">${escapeHTML(initials)}</div><div class="obs-body"><div class="obs-name-line"><strong>${escapeHTML(data.get('name'))}</strong><span class="verified-label"><i></i> Local demo note · not saved</span><time>Just now</time></div><p>${escapeHTML(data.get('note'))}</p><div class="obs-location">${escapeHTML(data.get('kind'))} <span>·</span> Browser preview only</div></div>`;
  $('#observation-list').prepend(item);
  reportDialog.close(); event.currentTarget.reset();
});

function dossierPDF() {
  const site = selectedSite();
  const canalMode = activeModule === 'canalwatch';
  const estimatedArea = 'No measurement available';
  const referenceLayer = 'OSM + HydroRIVERS context only  |  no parcel layer';
  const cyan = '0.22 0.43 0.37';
  const ink = '0.17 0.24 0.20';
  const muted = '0.43 0.51 0.45';
  const accent = '0.65 0.40 0.29';
  const safeText = value => String(value).replace(/°/g, ' deg').replace(/[–—]/g, '-').replace(/[^\x20-\x7E]/g, '?').replace(/[\\()]/g, char => `\\${char}`);
  const text = (x, y, size, color, value, bold = false) => `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} rg ${x} ${y} Td (${safeText(value)}) Tj ET`;
  const commands = [
    '0.98 0.99 0.97 rg 0 0 595 842 re f',
    `0.22 0.43 0.37 rg 46 758 38 38 re f`,
    text(56, 771, 13, '1 1 1', 'DF', true),
    text(96, 779, 13, ink, `DeltaField  |  ${activeModule === 'canalwatch' ? 'CanalWatch' : 'CharLife'}`, true),
    text(96, 760, 9, muted, 'Illustrative monitoring report  |  Bangladesh'),
    '0.77 0.62 0.50 RG 1 w 482 758 62 37 re S',
    text(490, 779, 8, accent, 'PENDING', true),
    text(490, 766, 8, accent, 'REVIEW', true),
    text(46, 720, 8, muted, 'DEMONSTRATION ONLY  /  NOT VERIFIED EVIDENCE', true),
    text(46, 686, 23, ink, site.name, true),
    text(46, 666, 10, muted, `${site.location}  |  illustrative area only`),
    '0.86 0.89 0.85 RG 0.7 w 46 647 m 549 647 l S',
    '0.97 0.93 0.89 rg 46 592 503 39 re f',
    '0.79 0.44 0.31 rg 46 592 3 39 re f',
    text(60, 615, 9, accent, 'REVIEW STATUS', true),
    text(60, 598, 11, ink, 'No analysis loaded'),
    text(46, 560, 8, muted, 'MONITORING AREA', true),
    text(46, 542, 10, ink, site.location, true),
    text(310, 560, 8, muted, 'OBSERVATION YEAR', true),
    text(310, 542, 10, ink, 'Illustrative UI timeline only', true),
    text(46, 510, 8, muted, 'COORDINATE REFERENCE', true),
    text(46, 492, 10, ink, 'No live monitoring boundary loaded'),
    text(310, 510, 8, muted, 'ESTIMATED CHANGE AREA', true),
    text(310, 492, 10, ink, estimatedArea),
    text(46, 460, 8, muted, 'CONFIDENCE', true),
    text(46, 442, 10, ink, 'Not assessed'),
    text(310, 460, 8, muted, 'REFERENCE LAYER', true),
    text(310, 442, 10, ink, referenceLayer),
    '0.86 0.89 0.85 RG 0.7 w 46 421 m 549 421 l S',
    text(46, 394, 11, ink, 'Data limitations', true),
    text(46, 374, 9, muted, 'This interface preview contains illustrative scores, locations, map layers, and dates.'),
    text(46, 357, 9, muted, 'It does not use validated satellite scenes, official cadastral records, or field checks.'),
    text(46, 340, 9, muted, 'It is not a legal, enforcement, land transaction, or navigation document.'),
    '0.93 0.96 0.92 rg 46 275 503 39 re f',
    text(60, 298, 9, cyan, 'For operational use', true),
    text(60, 282, 8, muted, 'Connect approved local data and verify every observation with qualified field teams.'),
    '0.86 0.89 0.85 RG 0.7 w 46 68 m 549 68 l S',
    text(46, 48, 8, muted, 'Generated locally by the DeltaField demonstration interface  |  02 Nov 2026'),
    text(507, 48, 8, muted, 'Page 1 / 1')
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach(offset => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; });
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}

$('#download-dossier').addEventListener('click', () => {
  if (apiMode) {
    if (!latestLiveAnalysis) return setWorkspaceMessage('Run a paired scene screen before downloading a review report.');
    window.location.href = `/api/v1/analyses/${latestLiveAnalysis.id}/report.pdf`;
    return;
  }
  downloadFile(`deltafield-${activeModule}-${activeSiteId}-illustrative-report.pdf`, dossierPDF(), 'application/pdf');
});

function setWorkspaceView(viewName) {
  const allowed = new Set(['overview', 'review', 'hydrology', 'community']);
  const target = allowed.has(viewName) ? viewName : 'overview';
  document.body.dataset.view = target;
  $$('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.nav === target));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (target === 'overview' && liveMap) {
    window.setTimeout(() => liveMap && liveMap.invalidateSize(), 60);
  }
}

$$('[data-nav]').forEach(button => button.addEventListener('click', () => {
  if (button.dataset.nav === 'reports') {
    dossierDialog.showModal();
    return;
  }
  setWorkspaceView(button.dataset.nav);
}));

function syncPilotPills() {
  $$('[data-quick-pilot]').forEach(pill => {
    const id = pill.dataset.quickPilot;
    const isActive = (mapViewMode === 'bangladesh' && id === 'bangladesh')
      || (mapViewMode === 'pilot' && id === activeSiteId);
    pill.classList.toggle('active', isActive);
  });
}

$$('[data-quick-pilot]').forEach(pill => pill.addEventListener('click', () => {
  const id = pill.dataset.quickPilot;
  setWorkspaceView('overview');
  if (id === 'bangladesh') {
    mapViewMode = 'bangladesh';
    updateMapViewBadges();
    syncPilotPills();
    if (liveMap) liveMap.fitBangladesh(true);
    return;
  }
  const mod = pill.dataset.quickModule;
  if (mod && activeModule !== mod) activeModule = mod;
  mapViewMode = 'pilot';
  activeSiteId = id;
  selectedAnalysisId = null;
  clearOsmScenario();
  clearBankTransect();
  setRegionOptions();
  regionSelect.value = activeSiteId;
  renderDashboard();
  syncPilotPills();
  if (apiMode) {
    loadWeather(); loadRiverDischarge(); loadRainfallObservations(); loadImergRainfall(); loadChirpsRainfall();
    loadSurfaceWater(); loadWaterHistory(); loadSpectralHistory(); loadOsmWaterwayContext();
    loadOsmWetlandContext(); loadWaterPersistence(); loadSoilContext(); loadTerrainContext();
    loadNisarContext(); loadCropCalendars(); loadBarcCropSuitability(); loadLiveObservations();
    loadFieldMeasurements(); refreshLatestAnalysis();
  }
}));

function setWorkspaceMessage(message) {
  const target = $('#scene-search-message');
  if (target) target.textContent = message;
}

function apiDate(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function renderLiveSummary() {
  const region = liveRegions.get(activeSiteId);
  if (!region) return;
  $('#observation-review-tools').hidden = false;
  $('#download-verified-observations').href = `/api/v1/observations/geojson?region_id=${encodeURIComponent(activeSiteId)}`;
  $('#download-verified-observations').hidden = false;
  $('#reviewed-export-note').hidden = false;
  const channel = region.module === 'canalwatch';
  const center = region.center;
  $('#breadcrumb-region').textContent = region.upazila;
  $('#map-title').textContent = region.label;
  $('#map-subtitle').innerHTML = `${escapeHTML(region.district)} <span class="subtle-divider">/</span> Bangladesh`;
  updateMapViewBadges();
  $('#map-layer-label').textContent = latestLiveAnalysis ? 'Preliminary change screen' : 'Approximate review area';
  $('#map-scale-label').textContent = channel ? 'Approximate watch area · not a parcel boundary' : 'Approximate monitoring area · not for navigation';
  $$('.nav-count').forEach(item => { item.textContent = ''; item.hidden = true; });
  $('#page-title').textContent = 'Review waterway change with public imagery.';
  $('#page-description').textContent = 'Select satellite scenes for an uncalibrated retrospective screen. Any change needs field verification.';
  $('#site-name').textContent = region.label;
  $('#site-location').textContent = `${region.upazila}, ${region.district}`;
  $('#site-coordinates').textContent = `${Number(center[0]).toFixed(4)}°N ${Number(center[1]).toFixed(4)}°E · approximate area center`;
  $('#confidence-tag').textContent = 'No probability model';
  $('#risk-status').textContent = latestLiveAnalysis ? 'Preliminary paired-scene result' : 'No paired-scene screen yet';
  $('.risk-indicator').style.backgroundColor = '#9aa79f';
  $('#confidence-tag').style.background = '#eef2ec';
  $('#confidence-tag').style.color = '#607267';
  $('#risk-value').textContent = '—';
  $('#risk-change').textContent = 'No calibrated 60-day forecast';
  $('#risk-period-label').textContent = 'No forecast configured';
  $('#risk-meter-fill').style.width = '0%';
  $('#retreat-rate').textContent = latestLiveAnalysis ? 'See paired-scene metrics below' : 'Awaiting paired scenes';
  $('.risk-foot > span').textContent = 'Screening status';
  $('.metric-row .metric:first-child > span').textContent = channel ? 'Possible channel change' : 'Crop window';
  $('.metric-row .metric:nth-child(2) > span').textContent = channel ? 'Canal continuity' : 'Char stability';
  $('#planting-window').textContent = 'Not assessed';
  $('#planting-tag').textContent = 'BAMIS references only · no advice';
  $('#stability-score').textContent = 'Not calibrated';
  $('#stability-tag').textContent = 'No time series';
  $('#bangla-advisory').textContent = 'এখানে যাচাইকৃত পূর্বাভাস বা ফসলের পরামর্শ নেই। যেকোনো পরিবর্তন মাঠ পর্যায়ে যাচাই করুন।';
  $('.advisory-head strong').textContent = 'Data availability';
  $('#call-flow-button').innerHTML = 'Voice options <span>preview only</span>';
  $('#chart-heading').textContent = 'No calibrated historical time series';
  $('#timeline-description').textContent = 'Historical imagery must be selected and processed before change can be measured.';
  $('#chart-foot-value').textContent = 'No trend fitted';
  $('.timeline-bar').hidden = true;
  $('#source-info').textContent = 'Connected data status';
  $('.inspector-footer > span:nth-child(2)').textContent = 'Public imagery screen · no official warning';
  $('#dossier-title').textContent = latestLiveAnalysis ? 'Review a preliminary satellite screen' : 'No screening report yet';
  $('#dossier-label').textContent = 'PRELIMINARY SCREENING REPORT';
  $('#dossier-description').textContent = 'This report summarizes paired public catalog scenes and transparent screening rules. Field and legal review are still required.';
  $('#dossier-caveat').textContent = 'This report is not a signed or court-ready legal dossier. No authoritative cadastral baseline, calibrated model, or field verification is attached.';
  $('#download-dossier').disabled = !latestLiveAnalysis;
  $('#download-dossier-label').textContent = latestLiveAnalysis ? 'Download review PDF' : 'Run a screen to prepare a report';
  $('#dossier-brand').textContent = 'CanalWatchAI';
  $('#dossier-area').textContent = region.label;
  $('#dossier-class').textContent = latestLiveAnalysis ? 'Preliminary, not verified' : 'No paired screen yet';
  $('#dossier-window').textContent = latestLiveAnalysis ? 'Selected image acquisition dates' : 'No image pair selected';
  $('#dossier-size').textContent = latestLiveAnalysis ? 'See area table in report' : 'No paired screen yet';
  $('#dossier-reference').textContent = 'OSM + HydroRIVERS context only · no parcel layer';
  $('#workspace-badge').innerHTML = apiRuntimeCurrent === false
    ? '<span class="demo-dot"></span> Live API · update pending'
    : '<span class="demo-dot"></span> Local API · public data mode';
  $('#export-geojson').innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5v10m0 0 3.5-3.5M10 12.5 6.5 9M3 13.5v3h14v-3"/></svg> Export GeoJSON';
  $('#export-geojson').disabled = !latestLiveAnalysis;
}

async function loadBangladeshBasemap() {
  if (!liveMap || bangladeshBasemapLoaded) return;
  try {
    const response = await fetch('/api/v1/reference/bangladesh-basemap?v=20261123-08', { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    liveMap.setBasemap(data);
    bangladeshBasemapLoaded = true;
  } catch (error) {
    console.warn('Self-rendered Bangladesh basemap could not be loaded.', error);
  }
}

function updateMapChangeBanner() {
  const banner = $('#map-change-banner');
  if (!banner) return;
  if (!apiMode || mapViewMode !== 'pilot' || !latestLiveAnalysis || latestLiveAnalysis.regionId !== activeSiteId) {
    banner.hidden = true;
    banner.replaceChildren();
    return;
  }
  const result = latestLiveAnalysis.result || {};
  const beforeDate = dhakaIsoDate(result.before?.datetime, '—');
  const afterDate = dhakaIsoDate(result.after?.datetime, '—');
  const metrics = result.metrics || {};
  const lossHa = metrics.water_to_land_change?.area_hectares;
  const gainHa = metrics.new_water_extent?.area_hectares;
  const fmtHa = v => (v == null || !Number.isFinite(Number(v)))
    ? '—'
    : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: Number(v) >= 10 ? 1 : 2 })} ha`;
  const canalMode = activeModule === 'canalwatch';
  const lossLabel = canalMode ? 'Suspected fill' : 'Exposed char';
  const gainLabel = canalMode ? 'New water' : 'New water / cut';
  banner.innerHTML = `<strong>${escapeHTML(beforeDate)} → ${escapeHTML(afterDate)}</strong><span>·</span><span class="banner-loss">${lossLabel}: ${fmtHa(lossHa)}</span><span>·</span><span class="banner-gain">${gainLabel}: ${fmtHa(gainHa)}</span>`;
  banner.hidden = false;
}

function featureBboxCenter(feature) {
  const geom = feature?.geometry;
  if (!geom?.coordinates) return null;
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
  const visit = coords => {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      if (coords[0] < minLng) minLng = coords[0];
      if (coords[0] > maxLng) maxLng = coords[0];
      if (coords[1] < minLat) minLat = coords[1];
      if (coords[1] > maxLat) maxLat = coords[1];
      return;
    }
    for (const c of coords) visit(c);
  };
  visit(geom.coordinates);
  if (!Number.isFinite(minLat) || !Number.isFinite(minLng)) return null;
  return {
    lat: (minLat + maxLat) / 2,
    lng: (minLng + maxLng) / 2,
    bboxAreaDeg2: Math.max(0, (maxLng - minLng) * (maxLat - minLat))
  };
}

function updateMapViewBadges() {
  const bdBtn = $('#bangladesh-overview');
  const pilotBtn = $('#focus-pilot-view');
  const isOverview = mapViewMode === 'bangladesh';
  if (bdBtn) bdBtn.classList.toggle('active-view', isOverview);
  if (pilotBtn) pilotBtn.classList.toggle('active-view', !isOverview);
  if (typeof syncPilotPills === 'function') syncPilotPills();
  const canalMode = activeModule === 'canalwatch';
  const lossLegend = $('#legend-loss-label');
  const gainLegend = $('#legend-gain-label');
  if (lossLegend) lossLegend.textContent = canalMode ? 'Suspected fill / Water→Land' : 'Exposed char / Water→Land';
  if (gainLegend) gainLegend.textContent = canalMode ? 'New water extent' : 'New water / Bank cut';
  if (apiMode) {
    const region = liveRegions.get(activeSiteId);
    $('#map-status').textContent = isOverview
      ? 'Bangladesh river & canal map · full country view'
      : `Pilot detail · ${region?.label || activeSiteId}`;
    $('#map-layer-label').textContent = isOverview
      ? 'Click any pilot pin to zoom in'
      : 'Rivers, canals & screening overlays';
  }
  updateMapChangeBanner();
}

function initializeLiveMap() {
  if (liveMap || !window.CanalWatchMap) return;
  liveMap = new window.CanalWatchMap('live-map', {
    center: [23.75, 90.35],
    zoom: 6.9,
    onPilotSelect: pilot => {
      if (!pilot || !liveRegions.has(pilot.id)) return;
      mapViewMode = 'pilot';
      activeModule = pilot.module || activeModule;
      activeSiteId = pilot.id;
      selectedAnalysisId = null;
      setRegionOptions();
      regionSelect.value = activeSiteId;
      clearOsmScenario();
      clearBankTransect();
      renderDashboard();
      loadWeather(); loadRiverDischarge(); loadRainfallObservations(); loadImergRainfall(); loadChirpsRainfall();
      loadSurfaceWater(); loadWaterHistory(); loadSpectralHistory(); loadOsmWaterwayContext();
      loadOsmWetlandContext(); loadWaterPersistence(); loadSoilContext(); loadTerrainContext();
      loadNisarContext(); loadCropCalendars(); loadBarcCropSuitability(); loadLiveObservations();
      loadFieldMeasurements(); refreshLatestAnalysis();
    }
  });
  bankTransectLayer = liveMap.createDrawGroup('bank-transect', 95);
  bankProfileLayer = liveMap.createDrawGroup('bank-profile', 94);
  osmScenarioLayer = liveMap.createDrawGroup('osm-scenario', 96);
  microzoneDrawLayer = liveMap.createDrawGroup('microzone-draw', 97);
  hotspotBadgeLayer = liveMap.createDrawGroup('hotspot-badges', 88);
  const bdButton = $('#bangladesh-overview');
  if (bdButton) bdButton.hidden = false;
  const pilotButton = $('#focus-pilot-view');
  if (pilotButton) pilotButton.hidden = false;
  const pngButton = $('#export-map-png');
  if (pngButton) pngButton.hidden = false;
  const searchWrap = $('#map-region-search-wrap');
  if (searchWrap) searchWrap.hidden = false;
  const liveLegend = $('#live-map-legend');
  if (liveLegend) liveLegend.hidden = false;
  loadBangladeshBasemap();
  liveMap.fitBangladesh(false);
  updateMapViewBadges();
  window.setTimeout(() => {
    if (!liveMap) return;
    liveMap.invalidateSize();
    if (mapViewMode === 'bangladesh') liveMap.fitBangladesh(false);
  }, 120);
}

function stopOsmScenarioDrawing() {
  if (!liveMap || !osmScenarioDrawing) return;
  liveMap.off('click', handleOsmScenarioMapClick);
  liveMap.setDoubleClickZoom(true);
  liveMap.getContainer().classList.remove('osm-scenario-drawing');
  osmScenarioDrawing = false;
}

function clearOsmScenario() {
  stopOsmScenarioDrawing();
  osmScenarioCoordinate = null;
  osmScenarioResult = null;
  if (osmScenarioLayer) osmScenarioLayer.clearLayers();
  $('#draw-osm-scenario').textContent = 'Mark point on map';
  $('#analyze-osm-scenario').disabled = true;
  $('#clear-osm-scenario').disabled = true;
  $('#download-osm-scenario').disabled = true;
  const output = $('#osm-scenario-results');
  output.hidden = true;
  output.replaceChildren();
  $('#osm-scenario-status').textContent = activeModule === 'canalwatch'
    ? 'Choose a CanalWatch area, mark a point on the map, then compare the mapped topology.'
    : 'Switch to CanalWatch and choose an urban waterway pilot to run this topology scenario.';
}

function handleOsmScenarioMapClick(event) {
  if (!osmScenarioLayer || !liveMap) return;
  osmScenarioCoordinate = [Number(event.latlng.lng.toFixed(7)), Number(event.latlng.lat.toFixed(7))];
  osmScenarioLayer.addMarker(
    osmScenarioCoordinate[1],
    osmScenarioCoordinate[0],
    { radius: 7, color: '#fff', weight: 2, fillColor: '#b94c54', fillOpacity: 1 },
    'Hypothetical obstruction point · not detected'
  );
  stopOsmScenarioDrawing();
  $('#draw-osm-scenario').textContent = 'Redraw point';
  $('#analyze-osm-scenario').disabled = false;
  $('#clear-osm-scenario').disabled = false;
  $('#osm-scenario-status').textContent = `Scenario point ${osmScenarioCoordinate[1].toFixed(5)}°N, ${osmScenarioCoordinate[0].toFixed(5)}°E. Compare its nearest mapped segment.`;
}

function drawOsmScenario() {
  if (!apiMode || !liveMap || activeModule !== 'canalwatch') {
    $('#osm-scenario-status').textContent = 'Connect the local API and select a CanalWatch urban waterway pilot first.';
    return;
  }
  if (osmScenarioDrawing) {
    stopOsmScenarioDrawing();
    $('#draw-osm-scenario').textContent = 'Mark point on map';
    $('#osm-scenario-status').textContent = 'Point selection cancelled.';
    return;
  }
  stopBankTransectDrawing();
  stopBankProfileDrawing();
  setWorkspaceView('overview');
  if (mapViewMode !== 'pilot') { mapViewMode = 'pilot'; updateMapViewBadges(); focusLiveRegion(); }
  clearOsmScenario();
  const osmToggle = $('[data-live-layer="osm-waterways"]');
  if (osmToggle) osmToggle.checked = true;
  applyLiveLayerVisibility();
  osmScenarioDrawing = true;
  liveMap.getContainer().classList.add('osm-scenario-drawing');
  liveMap.setDoubleClickZoom(false);
  liveMap.on('click', handleOsmScenarioMapClick);
  $('#draw-osm-scenario').textContent = 'Cancel point selection';
  $('#osm-scenario-status').textContent = 'Click near one mapped OSM waterway segment. This is a proposed location, not an observation.';
}

function renderOsmScenarioResult(result) {
  osmScenarioResult = result;
  const output = $('#osm-scenario-results');
  const edge = result.nearest_mapped_segment || {};
  const edgeLabel = [edge.waterway, edge.name, edge.way_id ? `OSM way ${edge.way_id}` : ''].filter(Boolean).join(' · ') || 'Unnamed mapped segment';
  const distance = Number(edge.snap_distance_m);
  const segmentCoordinates = edge.coordinates_wgs84;
  if (osmScenarioLayer && Array.isArray(segmentCoordinates) && segmentCoordinates.length === 2) {
    osmScenarioLayer.clearLayers();
    const requested = result.requested_coordinate_wgs84;
    if (Array.isArray(requested) && requested.length === 2) {
      osmScenarioLayer.addMarker(
        requested[1], requested[0],
        { radius: 5, color: '#fff', weight: 2, fillColor: '#b94c54', fillOpacity: 1 },
        'Hypothetical obstruction point · not detected'
      );
    }
    const snapped = edge.snap_coordinate_wgs84;
    if (Array.isArray(snapped) && snapped.length === 2) {
      osmScenarioLayer.addMarker(
        snapped[1], snapped[0],
        { radius: 4, color: '#fff', weight: 1.5, fillColor: '#b94c54', fillOpacity: 1 },
        `Nearest mapped segment · ${distance.toFixed(1)} m`
      );
    }
    osmScenarioLayer.addPolyline(
      segmentCoordinates.map(([lng, lat]) => [lat, lng]),
      { color: '#a84158', weight: 5, opacity: .95 },
      `Scenario removes one mapped segment · ${edgeLabel}`
    );
  }

  if (result.status === 'no_edge_within_tolerance') {
    output.innerHTML = `<strong>No mapped segment within ${Number(result.max_snap_distance_m).toFixed(0)} m.</strong><ul><li>Nearest: ${escapeHTML(edgeLabel)} · ${Number.isFinite(distance) ? `${distance.toFixed(1)} m away` : 'distance unavailable'}</li><li>Mapped graph: ${Number(result.network?.node_count || 0).toLocaleString()} nodes, ${Number(result.network?.edge_count || 0).toLocaleString()} segments, ${Number(result.network?.connected_components || 0).toLocaleString()} undirected components.</li></ul><small>Move the scenario point closer to a visible mapped line and retry. No segment was removed in this result.</small>`;
    $('#osm-scenario-status').textContent = 'The nearest mapped segment is outside the snap tolerance; adjust the point and try again.';
  } else {
    const before = result.network_before || {};
    const after = result.network_after || {};
    const change = result.connectivity_change || {};
    const componentDelta = Number(change.components_added || 0);
    const componentText = componentDelta > 0 ? `+${componentDelta}` : String(componentDelta);
    const splitText = change.network_split
      ? `The segment endpoints separate; smaller side contains ${Number(change.smaller_side_node_count || 0).toLocaleString()} mapped node${Number(change.smaller_side_node_count || 0) === 1 ? '' : 's'}.`
      : 'The segment endpoints remain connected through other mapped segments.';
    output.innerHTML = `<strong>${escapeHTML(edgeLabel)}</strong><ul><li>Snap distance: ${Number.isFinite(distance) ? `${distance.toFixed(1)} m` : 'unavailable'} · mapped segment length ${Number(edge.length_m || 0).toFixed(1)} m</li><li>Undirected graph components: ${Number(before.connected_components || 0).toLocaleString()} → ${Number(after.connected_components || 0).toLocaleString()} (${componentText})</li><li>${escapeHTML(splitText)}</li></ul><small>${(result.limitations || []).map(escapeHTML).join(' ')}</small>`;
    $('#osm-scenario-status').textContent = 'Topology comparison complete for this hypothetical single-segment removal.';
  }
  output.hidden = false;
  $('#download-osm-scenario').disabled = false;
}

async function analyzeOsmScenario() {
  if (!osmScenarioCoordinate || activeModule !== 'canalwatch') return;
  const button = $('#analyze-osm-scenario');
  button.disabled = true;
  $('#osm-scenario-status').textContent = 'Snapping the proposed point to the nearest mapped OSM segment and comparing connectivity…';
  try {
    const [longitude, latitude] = osmScenarioCoordinate;
    const response = await fetch(`/api/v1/reference/osm-waterways/${encodeURIComponent(activeSiteId)}/connectivity-scenario`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ longitude, latitude, max_snap_distance_m: 100 })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'Mapped network scenario failed.');
    renderOsmScenarioResult(result);
  } catch (error) {
    $('#osm-scenario-status').textContent = error.message;
  } finally {
    button.disabled = !osmScenarioCoordinate;
  }
}

function stopBankTransectDrawing() {
  if (!liveMap || !bankTransectDrawing) return;
  liveMap.off('click', handleBankTransectMapClick);
  liveMap.setDoubleClickZoom(true);
  bankTransectDrawing = false;
}

function clearBankTransect() {
  stopBankTransectDrawing();
  clearBankProfile();
  bankTransectStart = null;
  bankTransectCoordinates = null;
  bankTransectResult = null;
  if (bankTransectLayer) bankTransectLayer.clearLayers();
  const drawButton = $('#draw-bank-transect');
  const measureButton = $('#measure-bank-transect');
  const forecastButton = $('#forecast-bank-transect');
  const clearButton = $('#clear-bank-transect');
  const downloadButton = $('#download-bank-shift');
  if (drawButton) drawButton.textContent = 'Draw transect on map';
  if (measureButton) measureButton.disabled = true;
  if (forecastButton) forecastButton.disabled = true;
  if (clearButton) clearButton.disabled = true;
  if (downloadButton) downloadButton.disabled = true;
  const results = $('#bank-shift-results');
  if (results) { results.hidden = true; results.replaceChildren(); }
  const status = $('#bank-shift-status');
  if (status) status.textContent = activeModule === 'charlife'
    ? 'Use this exploratory measurement for the Sariakandi or Kazipur Jamuna reach.'
    : 'Historical riverbank transects are available only in CharLife.';
}

function handleBankTransectMapClick(event) {
  if (!bankTransectLayer || !liveMap) return;
  const coordinate = [Number(event.latlng.lng.toFixed(7)), Number(event.latlng.lat.toFixed(7))];
  if (!bankTransectStart) {
    bankTransectStart = coordinate;
    bankTransectLayer.addMarker(
      coordinate[1], coordinate[0],
      { radius: 5, color: '#fff', weight: 2, fillColor: '#247b8a', fillOpacity: 1 },
      'Water-side start'
    );
    $('#bank-shift-status').textContent = `Water-side start ${coordinate[1].toFixed(5)}°N, ${coordinate[0].toFixed(5)}°E. Click land across the same bank.`;
    return;
  }

  bankTransectCoordinates = [bankTransectStart, coordinate];
  bankTransectLayer.addPolyline(
    bankTransectCoordinates.map(([lng, lat]) => [lat, lng]),
    { color: '#d36a4e', weight: 3, dashArray: '7 5' }
  );
  bankTransectLayer.addMarker(
    coordinate[1], coordinate[0],
    { radius: 5, color: '#fff', weight: 2, fillColor: '#d36a4e', fillOpacity: 1 },
    'Land-side end'
  );
  stopBankTransectDrawing();
  $('#draw-bank-transect').textContent = 'Redraw transect';
  $('#measure-bank-transect').disabled = false;
  const fb = $('#forecast-bank-transect');
  if (fb) fb.disabled = false;
  $('#clear-bank-transect').disabled = false;
  $('#bank-shift-status').textContent = `Transect ${bankTransectStart[1].toFixed(5)}°N, ${bankTransectStart[0].toFixed(5)}°E → ${coordinate[1].toFixed(5)}°N, ${coordinate[0].toFixed(5)}°E. Check water-to-land direction, then measure.`;
}

function drawBankTransect() {
  if (!apiMode || !liveMap || activeModule !== 'charlife') {
    $('#bank-shift-status').textContent = 'Connect the local API and select Sariakandi or Kazipur to draw a bank transect.';
    return;
  }
  stopBankProfileDrawing();
  $('#draw-bank-profile').textContent = 'Draw bankline on map';
  if (bankTransectDrawing) {
    stopBankTransectDrawing();
    $('#draw-bank-transect').textContent = 'Draw transect on map';
    $('#bank-shift-status').textContent = 'Transect drawing cancelled.';
    return;
  }
  clearBankProfile();
  setWorkspaceView('overview');
  if (mapViewMode !== 'pilot') { mapViewMode = 'pilot'; updateMapViewBadges(); focusLiveRegion(); }
  if (bankTransectLayer) bankTransectLayer.clearLayers();
  bankTransectStart = null;
  bankTransectCoordinates = null;
  bankTransectResult = null;
  $('#measure-bank-transect').disabled = true;
  $('#clear-bank-transect').disabled = true;
  $('#download-bank-shift').disabled = true;
  $('#bank-shift-results').hidden = true;
  $('#draw-bank-transect').textContent = 'Cancel drawing';
  $('#bank-shift-status').textContent = 'Click inside the river first, then click land across one bank.';
  bankTransectDrawing = true;
  liveMap.setDoubleClickZoom(false);
  liveMap.on('click', handleBankTransectMapClick);
}

async function measureBankTransect() {
  if (!bankTransectCoordinates || activeModule !== 'charlife') return;
  const button = $('#measure-bank-transect');
  button.disabled = true;
  $('#bank-shift-status').textContent = 'Sampling the separate JRC annual and monthly rasters…';
  try {
    const response = await fetch(`/api/v1/reference/bank-shift/${encodeURIComponent(activeSiteId)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `${selectedSite().label} transect`, coordinates: bankTransectCoordinates })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'JRC bank-position measurement failed.');
    bankTransectResult = result;
    renderBankTransectResult(result);
  } catch (error) {
    $('#bank-shift-status').textContent = error.message;
  } finally {
    button.disabled = !bankTransectCoordinates;
  }
}

function stopBankProfileDrawing() {
  if (!liveMap || !bankProfileDrawing) return;
  liveMap.off('click', handleBankProfileMapClick);
  liveMap.setDoubleClickZoom(true);
  bankProfileDrawing = false;
}

function clearBankProfile() {
  stopBankProfileDrawing();
  bankProfileStart = null;
  bankProfileCoordinates = null;
  bankProfileResult = null;
  if (bankProfileLayer) bankProfileLayer.clearLayers();
  const drawButton = $('#draw-bank-profile');
  const measureButton = $('#measure-bank-profile');
  const clearButton = $('#clear-bank-profile');
  const downloadButton = $('#download-bank-profile');
  if (drawButton) drawButton.textContent = 'Draw bankline on map';
  if (measureButton) measureButton.disabled = true;
  if (clearButton) clearButton.disabled = true;
  if (downloadButton) downloadButton.disabled = true;
  const output = $('#bank-profile-results');
  if (output) { output.hidden = true; output.replaceChildren(); }
  const status = $('#bank-profile-status');
  if (status) status.textContent = activeModule === 'charlife'
    ? 'For Sariakandi or Kazipur: draw a short line along one bank, then select its land side.'
    : 'Historical bank profiles are available only in CharLife.';
}

function handleBankProfileMapClick(event) {
  if (!bankProfileLayer || !liveMap) return;
  const coordinate = [Number(event.latlng.lng.toFixed(7)), Number(event.latlng.lat.toFixed(7))];
  if (!bankProfileStart) {
    bankProfileStart = coordinate;
    bankProfileLayer.addMarker(
      coordinate[1], coordinate[0],
      { radius: 5, color: '#fff', weight: 2, fillColor: '#267b86', fillOpacity: 1 },
      'Bankline start'
    );
    $('#bank-profile-status').textContent = `Bankline start ${coordinate[1].toFixed(5)}°N, ${coordinate[0].toFixed(5)}°E. Click a second point along the same bank.`;
    return;
  }

  bankProfileCoordinates = [bankProfileStart, coordinate];
  bankProfileLayer.addPolyline(
    bankProfileCoordinates.map(([lng, lat]) => [lat, lng]),
    { color: '#267b86', weight: 3, dashArray: '5 4' }
  );
  bankProfileLayer.addMarker(
    coordinate[1], coordinate[0],
    { radius: 5, color: '#fff', weight: 2, fillColor: '#267b86', fillOpacity: 1 },
    'Bankline end · line direction sets left/right'
  );
  stopBankProfileDrawing();
  $('#draw-bank-profile').textContent = 'Redraw bankline';
  $('#measure-bank-profile').disabled = false;
  $('#clear-bank-profile').disabled = false;
  const side = $('#bank-profile-land-side').value;
  $('#bank-profile-status').textContent = `Bankline drawn ${bankProfileStart[1].toFixed(5)}°N, ${bankProfileStart[0].toFixed(5)}°E → ${coordinate[1].toFixed(5)}°N, ${coordinate[0].toFixed(5)}°E. Current land side: ${side}.`;
}

function drawBankProfile() {
  if (!apiMode || !liveMap || activeModule !== 'charlife') {
    $('#bank-profile-status').textContent = 'Connect the local API and select Sariakandi or Kazipur to draw a bankline profile.';
    return;
  }
  if (bankProfileDrawing) {
    stopBankProfileDrawing();
    $('#draw-bank-profile').textContent = 'Draw bankline on map';
    $('#bank-profile-status').textContent = 'Bankline drawing cancelled.';
    return;
  }
  stopBankTransectDrawing();
  $('#draw-bank-transect').textContent = 'Draw transect on map';
  clearBankTransect();
  $('#draw-bank-profile').textContent = 'Cancel drawing';
  $('#bank-profile-status').textContent = 'Click two points along one bank in order. Select left/right as viewed from the first point to the second.';
  bankProfileDrawing = true;
  liveMap.setDoubleClickZoom(false);
  liveMap.on('click', handleBankProfileMapClick);
}

async function measureBankProfile() {
  if (!bankProfileCoordinates || activeModule !== 'charlife') return;
  const button = $('#measure-bank-profile');
  button.disabled = true;
  $('#bank-profile-status').textContent = 'Loading the local JRC histories and measuring perpendicular stations…';
  try {
    const response = await fetch(`/api/v1/reference/bank-shift/${encodeURIComponent(activeSiteId)}/profile`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `${selectedSite().label} 50 m bankline profile`,
        coordinates: bankProfileCoordinates,
        land_side: $('#bank-profile-land-side').value
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'JRC bankline profile failed.');
    bankProfileResult = result;
    if (bankProfileLayer) {
      bankProfileLayer.clearLayers();
      bankProfileLayer.addPolyline(
        bankProfileCoordinates.map(([lng, lat]) => [lat, lng]),
        { color: '#267b86', weight: 3, dashArray: '5 4' }
      );
      for (const station of result.stations || []) {
        if (!Array.isArray(station.coordinates_wgs84) || station.status === 'outside_approximate_aoi') continue;
        const color = station.status === 'measured' ? '#d36a4e' : '#85938b';
        bankProfileLayer.addPolyline(
          station.coordinates_wgs84.map(([lng, lat]) => [lat, lng]),
          { color, weight: 1.5, opacity: .82, dashArray: station.status === 'measured' ? null : '3 3' },
          `Station ${station.station} · ${station.status.replaceAll('_', ' ')}`
        );
      }
    }
    renderBankProfileResult(result);
  } catch (error) {
    $('#bank-profile-status').textContent = error.message;
  } finally {
    button.disabled = !bankProfileCoordinates;
  }
}

function profileRateText(rate) {
  if (rate?.status === 'available') {
    const value = Number(rate.endpoint_rate_m_per_year);
    return `${value > 0 ? '+' : ''}${value.toFixed(3)} m/y`;
  }
  if (rate?.status === 'insufficient_time_span') return `span too short · ${Number(rate.net_signed_displacement_m).toFixed(1)} m`;
  return '—';
}

function renderBankProfileResult(result) {
  const output = $('#bank-profile-results');
  const stations = Array.isArray(result.stations) ? result.stations : [];
  const rows = stations.map(station => {
    const annualCount = Number(station.valid_edge_years || 0);
    const monthlyCount = Number(station.valid_month_edges || 0);
    const annualTotal = Array.isArray(station.observations) ? station.observations.length : 0;
    const monthlyTotal = Array.isArray(station.monthly_observations) ? station.monthly_observations.length : 0;
    const state = station.status === 'outside_approximate_aoi' ? 'Outside AOI' : station.status === 'measured' ? 'Unique edge' : 'No unique edge';
    return `<tr><td>${Number(station.station)}</td><td>${Number(station.along_bank_distance_m).toFixed(0)} m</td><td>${annualCount}/${annualTotal}</td><td>${escapeHTML(profileRateText(station.endpoint_rate))}</td><td>${monthlyCount}/${monthlyTotal}</td><td>${escapeHTML(profileRateText(station.monthly_endpoint_rate))}</td><td>${state}</td></tr>`;
  }).join('');
  const side = result.land_side === 'left' ? 'left' : 'right';
  output.innerHTML = `<p><strong>${Number(result.active_stations || 0)} of ${stations.length} stations had a unique observed edge.</strong> ${Number(result.station_spacing_m)} m spacing · ${Number(result.transect_length_m)} m cross-sections · land to the ${side} of the directed bankline.</p><div class="bank-profile-table-wrap"><table class="bank-profile-table"><thead><tr><th>Station</th><th>Along bank</th><th>Annual edges</th><th>Annual endpoint rate</th><th>Monthly edges</th><th>Monthly endpoint rate</th><th>Screen status</th></tr></thead><tbody>${rows}</tbody></table></div><small>Rates are signed endpoint differences per year and appear only when the source span is long enough. Missing years/months and ambiguous multiple crossings are not interpolated. Positive means movement toward the selected land side.</small><small class="water-history-caveat">${escapeHTML(result.method_caveat || '')} ${escapeHTML(result.scope || '')}</small>`;
  output.hidden = false;
  $('#bank-profile-status').textContent = `Profile complete: ${Number(result.active_stations || 0)} of ${Number(result.station_count || 0)} stations returned at least one unique JRC edge. Download the station series for review.`;
  $('#download-bank-profile').disabled = false;
}

function bankShiftChart(points, valueOf, periodOf, title) {
  if (!points.length) return '';
  const x0 = 34, x1 = 390, y0 = 16, y1 = 112;
  const times = points.map(valueOf);
  const positions = points.map(item => Number(item.shoreline_position_m));
  const minTime = Math.min(...times), maxTime = Math.max(...times);
  const minPosition = Math.min(...positions), maxPosition = Math.max(...positions);
  const x = time => x0 + (maxTime === minTime ? .5 : (time - minTime) / (maxTime - minTime)) * (x1 - x0);
  const y = position => y1 - (maxPosition === minPosition ? .5 : (position - minPosition) / (maxPosition - minPosition)) * (y1 - y0);
  const circles = points.map(item => {
    const period = escapeHTML(periodOf(item));
    return `<circle cx="${x(valueOf(item)).toFixed(1)}" cy="${y(Number(item.shoreline_position_m)).toFixed(1)}" r="2.5"><title>${period}: ${Number(item.shoreline_position_m).toFixed(1)} m from water-side start</title></circle>`;
  }).join('');
  const firstPeriod = escapeHTML(periodOf(points[0]));
  const lastPeriod = escapeHTML(periodOf(points.at(-1)));
  return `<h4>${escapeHTML(title)}</h4><svg class="bank-shift-chart" viewBox="0 0 420 142" role="img" aria-label="${escapeHTML(title)} shoreline positions from ${firstPeriod} through ${lastPeriod}"><line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y1}"/><line x1="${x0}" y1="${y1}" x2="${x1}" y2="${y1}"/><g>${circles}</g><text x="${x0}" y="132">${firstPeriod}</text><text x="${x1}" y="132" text-anchor="end">${lastPeriod}</text><text x="${x0}" y="10">Distance from water-side start (m)</text></svg>`;
}

function bankShiftRateText(rate, periodUnit, minimumSpan, validCount, observedCount) {
  if (rate.status === 'available') {
    const elapsed = periodUnit === 'months' ? `${rate.elapsed_months} months` : `${rate.elapsed_years} years`;
    return `Mapped edge moved ${Number(rate.net_signed_displacement_m).toFixed(1)} m over ${elapsed} (${Number(rate.endpoint_rate_m_per_year).toFixed(3)} m/year signed endpoint rate). Positive values point toward land.`;
  }
  if (rate.status === 'insufficient_time_span') {
    const elapsed = periodUnit === 'months' ? `${rate.elapsed_months} months` : `${rate.elapsed_years} years`;
    const displacement = Number(rate.net_signed_displacement_m).toFixed(1);
    return `Only ${elapsed} separate the first and last valid edges; ${displacement} m endpoint displacement is shown without annualizing it. A rate needs at least ${minimumSpan} ${periodUnit}.`;
  }
  return `Fewer than two unique, fully observed shoreline edges were found (${validCount} of ${observedCount} periods), so no endpoint rate is reported.`;
}

function renderBankTransectResult(result) {
  const output = $('#bank-shift-results');
  const annualRate = result.endpoint_rate || {};
  const annualPoints = (result.observations || []).filter(item => item.status === 'measured');
  const monthlyRate = result.monthly_endpoint_rate || {};
  const monthlyPoints = (result.monthly_observations || []).filter(item => item.status === 'measured');
  const annualChart = bankShiftChart(annualPoints, item => Number(item.year), item => String(item.year), 'Annual · JRC Yearly History');
  const monthlyChart = bankShiftChart(monthlyPoints, item => Number(item.year) * 12 + Number(item.month) - 1, item => String(item.period), 'Monthly · JRC v1.5 History');
  const annualText = bankShiftRateText(annualRate, 'years', 5, Number(result.valid_edge_years || 0), Number(result.available_years || 0));
  const monthlyText = bankShiftRateText(monthlyRate, 'months', 24, Number(result.valid_month_edges || 0), Number(result.available_months || 0));
  const chart = `${annualChart}<p><strong>${escapeHTML(annualText)}</strong></p><small>${Number(result.valid_edge_years || 0)} valid annual edges of ${Number(result.available_years || 0)} source years.</small>${monthlyChart}<p><strong>${escapeHTML(monthlyText)}</strong></p><small>${Number(result.valid_month_edges || 0)} valid monthly edges of ${Number(result.available_months || 0)} source months.</small>`;
  output.innerHTML = `${chart}<small>Approx. ${Number(result.source_resolution_m)} m JRC resolution · ${Number(result.transect_length_m).toFixed(0)} m transect.</small><small class="water-history-caveat">${escapeHTML(result.method_caveat || '')} ${escapeHTML(result.scope || '')}</small>`;
  output.hidden = false;
  $('#bank-shift-status').textContent = `Finished the separate ${result.source_period} annual and ${result.monthly_source_period} monthly measurements. Missing or ambiguous periods are not interpolated.`;
  $('#download-bank-shift').disabled = false;
}

$('#draw-bank-transect').addEventListener('click', drawBankTransect);
$('#measure-bank-transect').addEventListener('click', measureBankTransect);
$('#clear-bank-transect').addEventListener('click', clearBankTransect);
$('#download-bank-shift').addEventListener('click', () => {
  if (!bankTransectResult) return;
  downloadFile(`canalwatchai-${activeSiteId}-jrc-bank-transect.json`, JSON.stringify(bankTransectResult, null, 2), 'application/json');
});
$('#draw-bank-profile').addEventListener('click', drawBankProfile);
$('#measure-bank-profile').addEventListener('click', measureBankProfile);
$('#clear-bank-profile').addEventListener('click', clearBankProfile);
$('#download-bank-profile').addEventListener('click', () => {
  if (!bankProfileResult) return;
  downloadFile(`canalwatchai-${activeSiteId}-jrc-bankline-profile.json`, JSON.stringify(bankProfileResult, null, 2), 'application/json');
});
$('#draw-osm-scenario').addEventListener('click', drawOsmScenario);
$('#analyze-osm-scenario').addEventListener('click', analyzeOsmScenario);
$('#clear-osm-scenario').addEventListener('click', clearOsmScenario);
$('#download-osm-scenario').addEventListener('click', () => {
  if (!osmScenarioResult) return;
  downloadFile(`canalwatchai-${activeSiteId}-osm-connectivity-scenario.json`, JSON.stringify(osmScenarioResult, null, 2), 'application/json');
});
$('#bank-profile-land-side').addEventListener('change', () => {
  if (bankProfileCoordinates) {
    $('#bank-profile-status').textContent = `Land side set to ${$('#bank-profile-land-side').value}. Measure the profile when ready.`;
  }
});

function focusLiveRegion() {
  const region = liveRegions.get(activeSiteId);
  if (!region || !liveMap) return;
  liveMap.setView(region.center, Number(region.map_zoom) || (region.module === 'canalwatch' ? 14 : 12), { animate: true });
}

function applyLiveLayerVisibility() {
  if (!liveMap) return;
  const layerNames = [
    'aoi', 'baseline', 'microzones', 'osm-waterways', 'osm-wetlands',
    'hydrorivers', 'hydrobasins', 'admin-boundaries',
    'water-loss', 'ml-prob', 'new-water', 'detail', 'high-vv'
  ];
  layerNames.forEach(name => {
    const input = $(`[data-live-layer="${name}"]`);
    if (!input) return;
    liveMap.setLayerVisible(name, input.checked);
    const chip = $(`[data-quick-layer="${name}"]`);
    if (chip) chip.classList.toggle('active', input.checked);
  });
}

function liveFeatureRole(feature) {
  const properties = feature?.properties || {};
  if (properties.feature_role) return properties.feature_role;
  const featureClass = properties.class || '';
  if (featureClass.includes('high_vv')) return 'proxy_overlay';
  if (featureClass === 'possible_bare_or_built_fill' || featureClass === 'possible_vegetation_or_sediment_blockage') return 'candidate_subclass';
  if (featureClass === 'possible_water_to_land_change' || featureClass === 'possible_new_water_extent') return 'candidate_parent';
  return 'other';
}

function analysisAcquisitionTime(analysis) {
  const value = analysis?.after_datetime || analysis?.result?.after?.datetime || analysis?.created_at || analysis?.result?.created_at;
  const timestamp = Date.parse(value || '');
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function latestByAcquisition(rows) {
  return [...rows].sort((a, b) => analysisAcquisitionTime(b) - analysisAcquisitionTime(a))[0] || null;
}

async function updateLiveRegion() {
  if (!apiMode || !liveMap) return;
  const requestVersion = ++liveRegionRequestVersion;
  const requestedRegionId = activeSiteId;
  const region = liveRegions.get(requestedRegionId);
  if (!region) return;
  liveMap.closePopup();
  if (hotspotBadgeLayer) hotspotBadgeLayer.clearLayers();
  liveMap.setPilots([...liveRegions.values()], requestedRegionId);
  [
    'aoi', 'water-loss', 'ml-prob', 'new-water', 'detail', 'high-vv',
    'baseline', 'microzones', 'osm-waterways', 'osm-wetlands',
    'hydrorivers', 'hydrobasins', 'admin-boundaries'
  ].forEach(name => liveMap.removeLayer(name));
  const mlBar = $('#ml-classifier-bar');
  if (mlBar) { mlBar.hidden = true; mlBar.textContent = ''; }

  liveMap.setLayer('aoi', region.geometry_json, {
    zIndex: 18,
    style: { color: '#64705d', weight: 1.8, dashArray: '6 5', fillColor: '#d6c38d', fillOpacity: .04 },
    popup: () => escapeHTML(region.aoi_notice || 'Approximate pilot review area; not a parcel or navigation boundary.')
  });
  if (mapViewMode === 'bangladesh') {
    liveMap.fitBangladesh(false);
  } else {
    liveMap.setView(region.center, Number(region.map_zoom) || (region.module === 'canalwatch' ? 14 : 12));
  }
  updateMapViewBadges();
  try {
    const [baselineResponse, microzoneResponse, osmResponse, osmWetlandResponse, hydroRiversResponse, hydroBasinsResponse, adminResponse, analysesResponse] = await Promise.all([
      fetch(`/api/v1/regions/${encodeURIComponent(requestedRegionId)}/legal-baselines`),
      fetch(`/api/v1/regions/${encodeURIComponent(requestedRegionId)}/microzones`),
      fetch(`/api/v1/reference/osm-waterways/${encodeURIComponent(requestedRegionId)}/geojson`),
      fetch(`/api/v1/reference/osm-wetlands/${encodeURIComponent(requestedRegionId)}/geojson`),
      fetch(`/api/v1/reference/hydrorivers/${encodeURIComponent(requestedRegionId)}/geojson`),
      fetch(`/api/v1/reference/hydrobasins/${encodeURIComponent(requestedRegionId)}/geojson`),
      fetch(`/api/v1/reference/admin-boundaries/${encodeURIComponent(requestedRegionId)}`),
      fetch(`/api/v1/analyses?region_id=${encodeURIComponent(requestedRegionId)}&limit=200&summary_only=true`)
    ]);
    if (requestVersion !== liveRegionRequestVersion || requestedRegionId !== activeSiteId) return;
    if (baselineResponse.ok) {
      const baseline = await baselineResponse.json();
      if (baseline.features?.length) {
        liveMap.setLayer('baseline', baseline, {
          zIndex: 22,
          style: { color: '#876b3b', weight: 1.5, dashArray: '3 4', fillOpacity: .03 }
        });
      }
    }
    if (microzoneResponse.ok) {
      const zones = await microzoneResponse.json();
      $('#microzone-import-status').textContent = zones.features?.length
        ? `${zones.features.length} operator-supplied zone polygon(s) loaded. Source and licence are stored; boundaries are unverified reference data.`
        : 'No operator-defined zones are loaded for this area.';
      if (zones.features?.length) {
        liveMap.setLayer('microzones', zones, {
          zIndex: 24,
          style: { color: '#657e56', weight: 1.4, dashArray: '2 3', fillColor: '#a9bd8e', fillOpacity: .15 },
          popup: feature => {
            const properties = feature.properties || {};
            const vintage = properties.source_date ? ` · ${escapeHTML(properties.source_date)}` : '';
            const sourceLink = properties.source_url
              ? `<br><a href="${escapeHTML(properties.source_url)}" target="_blank" rel="noopener noreferrer">Open source record</a>`
              : '';
            return `${escapeHTML(properties.zone_code || '')} · ${escapeHTML(properties.label || '')}${properties.landmark ? ` · ${escapeHTML(properties.landmark)}` : ''}<br>${escapeHTML(properties.source_name || 'Operator source')} · ${escapeHTML(properties.source_license || 'licence not recorded')}${vintage} · unverified reference boundary${sourceLink}`;
          }
        });
      }
    }
    if (osmResponse.ok) {
      const osmData = await osmResponse.json();
      if (osmData.features?.length) {
        liveMap.setLayer('osm-waterways', osmData, {
          zIndex: 35,
          style: feature => {
            const kind = String(feature.properties?.waterway || '').toLowerCase();
            if (kind === 'river') {
              return { color: '#1b7a94', weight: 3.4, opacity: .95, casingColor: '#c3e5ec', casingWeight: 3.0 };
            }
            if (kind === 'canal' || kind === 'drain') {
              return { color: '#188ea3', weight: 2.6, opacity: .95, casingColor: '#d4eef2', casingWeight: 2.2 };
            }
            return { color: '#2b99a8', weight: 2.0, opacity: .9, casingColor: '#d9eff2', casingWeight: 1.6 };
          },
          tooltip: feature => {
            const properties = feature.properties || {};
            return properties.name_en || properties.name || `${properties.waterway || 'Canal/waterway'} channel`;
          },
          popup: feature => {
            const properties = feature.properties || {};
            const label = properties.name || properties.name_en || `${properties.waterway || 'Waterway'} · OSM way ${properties.osm_id || ''}`;
            return `${escapeHTML(label)}<br>Contributor-mapped river/canal channel · © OpenStreetMap contributors · not an official canal boundary`;
          }
        });
      }
    }
    if (osmWetlandResponse.ok) {
      const wetlandData = await osmWetlandResponse.json();
      if (wetlandData.features?.length) {
        liveMap.setLayer('osm-wetlands', wetlandData, {
          zIndex: 28,
          style: { color: '#267885', weight: 2.2, opacity: .95, fillColor: '#69b8bf', fillOpacity: .22, dashArray: '6 3' },
          tooltip: feature => feature.properties?.name_en || feature.properties?.name || 'Mapped wetland',
          popup: feature => {
            const properties = feature.properties || {};
            const mappedArea = Number(properties.area_km2);
            const officialArea = Number(properties.official_stated_area_km2);
            const areaNote = Number.isFinite(mappedArea) && Number.isFinite(officialArea)
              ? `<br>OSM polygon footprint ${mappedArea.toFixed(1)} km²; Sreenagar Upazila's page states 136 km² for Arial Beel. These extents differ; the OSM polygon may be incomplete or use a narrower mapped extent.`
              : '';
            return `${escapeHTML(properties.name_en || properties.name || 'Mapped wetland')} · contributor-mapped OpenStreetMap polygon${properties.osm_id ? ` · way ${escapeHTML(properties.osm_id)}` : ''}${areaNote}<br>© OpenStreetMap contributors · ODbL · reference only, not an official wetland or cadastral boundary${properties.official_context_url ? `<br><a href="${escapeHTML(properties.official_context_url)}" target="_blank" rel="noopener noreferrer">Open official area reference</a>` : ''}`;
          }
        });
      }
    }
    if (hydroRiversResponse.ok) {
      const hydroRiversData = await hydroRiversResponse.json();
      if (hydroRiversData.features?.length) {
        liveMap.setLayer('hydrorivers', hydroRiversData, {
          zIndex: 32,
          style: feature => {
            const order = Number(feature.properties?.ORD_STRA || 4);
            const weight = order >= 8 ? 4.8 : order >= 7 ? 3.8 : order >= 6 ? 3.0 : 2.2;
            return { color: '#257690', weight, opacity: .88, casingColor: '#b9dce3', casingWeight: 3.2 };
          },
          tooltip: feature => {
            const order = Number(feature.properties?.ORD_STRA);
            return `HydroRIVERS reach ${feature.properties?.HYRIV_ID || ''}${Number.isFinite(order) && order > 0 ? ` · order ${order}` : ''}`;
          },
          popup: feature => {
            const properties = feature.properties || {};
            const order = Number(properties.ORD_STRA);
            const orderText = Number.isFinite(order) && order > 0 ? ` · Strahler order ${order}` : '';
            return `HydroRIVERS v1 major-river channel · reach ${escapeHTML(properties.HYRIV_ID || '')}${orderText}<br>HydroSHEDS source · ~500 m source resolution · not an urban canal, engineered drain, or validated flow model.`;
          }
        });
      }
    }
    if (hydroBasinsResponse.ok) {
      const hydroBasinsData = await hydroBasinsResponse.json();
      if (hydroBasinsData.features?.length) {
        liveMap.setLayer('hydrobasins', hydroBasinsData, {
          zIndex: 12,
          style: { color: '#566d89', weight: 1.2, opacity: .8, fillColor: '#8aa1bd', fillOpacity: .045, dashArray: '4 3' },
          popup: feature => {
            const properties = feature.properties || {};
            const subArea = Number(properties.SUB_AREA);
            const upstreamArea = Number(properties.UP_AREA);
            const areaText = Number.isFinite(subArea) ? `${subArea.toLocaleString(undefined, { maximumFractionDigits: 1 })} km² sub-basin` : 'area unavailable';
            const upstreamText = Number.isFinite(upstreamArea) ? `${upstreamArea.toLocaleString(undefined, { maximumFractionDigits: 1 })} km² source-reported upstream area` : 'upstream area unavailable';
            return `HydroBASINS v1c level 12 · basin ${escapeHTML(properties.HYBAS_ID || '')} · ${areaText} · ${upstreamText} · downstream ID ${escapeHTML(properties.NEXT_DOWN ?? '')}<br>Regional routing context at ~500 m source scale; not local canal drainage or a flood-impact model.`;
          }
        });
      }
    }
    if (adminResponse.ok) {
      const adminData = await adminResponse.json();
      if (adminData.features?.length) {
        liveMap.setLayer('admin-boundaries', adminData, {
          zIndex: 15,
          style: feature => feature.properties?.canalwatch_boundary_level === 'ADM4'
            ? { color: '#9a5a75', weight: 1.2, dashArray: '3 4', fillColor: '#b97991', fillOpacity: .035 }
            : { color: '#b38a43', weight: 1.4, dashArray: '6 5', fillColor: '#d5b56b', fillOpacity: .02 },
          popup: feature => {
            const level = feature.properties?.canalwatch_boundary_level;
            const levelLabel = level === 'ADM4' ? 'ADM4 union/city administrative context' : 'ADM3 administrative context';
            const source = adminData.sources?.[level] || {};
            const name = feature.properties?.shapeName || feature.properties?.shapeGroup || 'Administrative area';
            const vintage = source.boundary_year_represented ? ` · vintage ${escapeHTML(source.boundary_year_represented)}` : '';
            return `${escapeHTML(name)} · ${levelLabel}${vintage}<br>${escapeHTML(source.attribution || adminData.attribution || 'geoBoundaries attribution in source panel')}<br><small>${escapeHTML(adminData.scope || 'Regional context only; not cadastral or legal geometry.')}</small>`;
          }
        });
      }
    }
    if (analysesResponse.ok) {
      const rows = await analysesResponse.json();
      const latest = rows.find(item => item.id === selectedAnalysisId) || latestByAcquisition(rows);
      if (latest) {
        const output = await fetch(`/api/v1/analyses/${latest.id}/geojson`);
        if (output.ok) {
          const geojson = await output.json();
          if (requestVersion !== liveRegionRequestVersion || requestedRegionId !== activeSiteId) return;
          (geojson.features || []).forEach((feature, index) => {
            feature.properties = feature.properties || {};
            feature.properties._canalwatch_ui_feature_index = index;
          });
          const candidatePopup = feature => {
            const featureIndex = feature.properties?._canalwatch_ui_feature_index;
            const selectable = liveFeatureRole(feature) === 'candidate_parent'
              && feature.properties?.class === 'possible_water_to_land_change';
            const action = selectable && Number.isInteger(featureIndex)
              ? `<br><button type="button" class="feature-history-trigger" data-event-analysis-id="${escapeHTML(latest.id)}" data-event-feature-index="${featureIndex}">Plot this candidate’s monthly spectral sample</button>`
              : '';
            return `${escapeHTML(feature.properties?.class || 'Change screen')} · candidate only · pending field verification${action}`;
          };
          liveMap.setLayer('water-loss', geojson, {
            zIndex: 60,
            filter: feature => liveFeatureRole(feature) === 'candidate_parent' && feature.properties?.class === 'possible_water_to_land_change',
            style: { color: '#c93e2e', weight: 1.2, fillColor: '#eb5a46', fillOpacity: .42 },
            tooltip: () => activeModule === 'canalwatch'
              ? 'Suspected fill / Water→Land · click for options'
              : 'Exposed char / Water→Land · click for options',
            popup: candidatePopup
          });
          liveMap.setLayer('new-water', geojson, {
            zIndex: 55,
            filter: feature => liveFeatureRole(feature) === 'candidate_parent' && feature.properties?.class === 'possible_new_water_extent',
            style: { color: '#0e7490', weight: 1.2, fillColor: '#22b8cf', fillOpacity: .36 },
            tooltip: () => activeModule === 'canalwatch'
              ? 'New water extent · Land→Water'
              : 'New water / Bank cut · Land→Water',
            popup: candidatePopup
          });
          if (hotspotBadgeLayer) {
            hotspotBadgeLayer.clearLayers();
            const candidates = (geojson.features || [])
              .filter(feature => liveFeatureRole(feature) === 'candidate_parent' && feature.properties?.class === 'possible_water_to_land_change')
              .map(feature => {
                const center = featureBboxCenter(feature);
                const props = feature.properties || {};
                const areaHa = Number.isFinite(Number(props.area_hectares))
                  ? Number(props.area_hectares)
                  : Number.isFinite(Number(props.area_m2))
                    ? Number(props.area_m2) / 10000
                    : null;
                return { feature, center, areaHa, sortKey: areaHa ?? (center?.bboxAreaDeg2 || 0) };
              })
              .filter(item => item.center)
              .sort((a, b) => b.sortKey - a.sortKey)
              .slice(0, 3);
            candidates.forEach((item, rank) => {
              const areaStr = item.areaHa != null
                ? `${item.areaHa >= 10 ? item.areaHa.toFixed(1) : item.areaHa.toFixed(2)} ha`
                : 'hotspot';
              const label = `#${rank + 1} · ${areaStr}`;
              hotspotBadgeLayer.addBadge(
                item.center.lat,
                item.center.lng,
                label,
                { fillColor: '#c93e2e', textColor: '#ffffff' },
                `Top ${rank + 1} water-to-land hotspot (${areaStr}) · click for details`,
                candidatePopup(item.feature)
              );
            });
          }
          liveMap.setLayer('detail', geojson, {
            zIndex: 52,
            filter: feature => liveFeatureRole(feature) === 'candidate_subclass',
            style: { color: '#896c35', weight: 1.1, fillColor: '#dfbd66', fillOpacity: .24 },
            popup: candidatePopup
          });
          liveMap.setLayer('high-vv', geojson, {
            zIndex: 50,
            filter: feature => liveFeatureRole(feature) === 'proxy_overlay',
            style: { color: '#765b96', weight: .9, fillColor: '#9b79ba', fillOpacity: .16 },
            popup: feature => `${escapeHTML(feature.properties?.class || 'Radar proxy')} · not a confirmed structure · pending field verification`
          });
        }
      }
    }
    applyLiveLayerVisibility();
  } catch (error) { console.warn('Live map overlays could not be loaded.', error); }
}

function renderProviders(statuses) {
  const labels = { satellite_catalog: 'Sentinel + Landsat catalog', nisar: 'NISAR L-band imagery', jrc_surface_water: 'JRC water history', jrc_water_history: 'JRC water chronology', jrc_water_persistence: 'Observed non-water streaks', soilgrids: 'SoilGrids soil context', terrain: 'Copernicus DEM terrain context',
    osm_waterways: 'Mapped OpenStreetMap waterways', osm_wetlands: 'Mapped OpenStreetMap wetlands', hydrorivers: 'HydroRIVERS major-river context', hydrobasins: 'HydroBASINS sub-basin context', weather: 'Weather model', glofas: 'Copernicus GloFAS river-flow forecast', glofas_openmeteo: 'GloFAS discharge context · Open-Meteo', ffwc: 'FFWC / BWDB gauge', barc_climate: 'BARC Climate Information System · BMD daily weather', earth_engine: 'Google Earth Engine',
    deep_models: 'Deep learning models', crop_calendar: 'BAMIS calendar references', bwdb_hydrology_archive: 'BWDB historical water levels', chirps_rainfall: 'CHIRPS historical rainfall', administrative_boundaries: 'geoBoundaries ADM3/ADM4 context',
    cadastral: 'Parcel boundaries', telephony: 'Twilio Voice', sms: 'SMS gateway adapter' };
  const glofasReference = {
    name: 'Copernicus GloFAS river-flow forecast', status: 'reference_only', configured: true,
    auxiliary_grid_configured: true, forecast_configured: false,
    cems_floods_terms_accepted: true, ewds_client_config_detected: false, forecast_file_count: 0,
    viewer_url: 'https://global-flood.emergency.copernicus.eu/glofas-forecasting/',
    registration_url: 'https://global-flood.emergency.copernicus.eu/accounts/signup/',
    dataset_url: 'https://ewds.climate.copernicus.eu/datasets/cems-glofas-forecast?tab=overview',
    terms_url: 'https://ewds.climate.copernicus.eu/licences/cems-floods',
    api_setup_url: 'https://ewds.climate.copernicus.eu/how-to-api',
    auxiliary_data_url: 'https://confluence.ecmwf.int/spaces/CEMS/pages/242067380/Auxiliary+Data',
    documentation_url: 'https://confluence.ecmwf.int/display/CEMS/CEMS-Flood+Data+User+Guide',
    notice: 'The owner reports an EWDS account and CEMS-FLOODS licence acceptance. Official v4.0 upstream-area and drainage-direction grids are installed for Jamuna cell review, but no EWDS API token or forecast file is configured. GloFAS is regional context on a roughly 0.05° (~5 km) grid and is intended mainly for large basins. It cannot resolve urban khals or the Arial Beel sample, provide local water level, or replace Bangladesh FFWC/BWDB warnings. CEMS information is not an authorized national/regional warning and EWDS downloads are not intended for time-critical operations. The separate Open-Meteo feed has independent non-commercial terms and model-cell validation gates.'
  };
  const barcClimateReference = {
    name: 'BARC Climate Information System · BMD daily weather', status: 'reference_only', configured: false,
    portal_url: 'https://apps.barc.gov.bd/climate/',
    notice: "BARC's public Climate Information Management System lists daily temperature, rainfall, humidity, cloud, wind, sunshine, PET, and radiation data, and says the daily data are collected from BMD. Viewing requires account signup. The public page does not state access fees, reuse terms, data coverage, station metadata, or an API/export contract. No account or observations are configured or imported; request written no-cost access and display terms before using this as reference context. This is not an FFWC gauge or warning."
  };
  const openMeteoFloodReference = {
    name: 'GloFAS river discharge via Open-Meteo', status: 'reference_only', configured: false, terms_accepted: true, cell_mapping_validated: false,
    documentation_url: 'https://open-meteo.com/en/docs/flood-api',
    terms_url: 'https://open-meteo.com/en/terms',
    license_url: 'https://open-meteo.com/en/licence',
    notice: 'Open-Meteo non-commercial terms have been accepted. The nominal returned-cell footprints overlap local HydroRIVERS major-river reaches, but that coarse geometry does not confirm GloFAS model-grid identity. The response omits the GloFAS sub-version, and the sampled daily discharge values remain unexplained for Jamuna main-channel context; HydroRIVERS averages are not same-date validation. No values are shown until the exact cell and version are independently reviewed.'
  };
  const providerStatuses = { ...statuses, glofas: statuses.glofas || glofasReference, glofas_openmeteo: statuses.glofas_openmeteo || openMeteoFloodReference, barc_climate: statuses.barc_climate || barcClimateReference };
  $('#provider-grid').innerHTML = Object.entries(providerStatuses).map(([key, item]) => {
    const available = ['available', 'fallback_available', 'partial'].includes(item.status);
    const state = key === 'glofas_openmeteo'
      ? item.cell_mapping_validated ? 'Available on demand' : item.terms_accepted ? 'Model point review required' : 'Terms review required'
      : item.status === 'reference_only' ? 'References only' : item.status === 'fallback_available' ? 'Backup model' : item.status === 'partial' ? 'Partial coverage' : item.status === 'stale_fallback' ? 'Using recent cache' : item.status === 'temporarily_unavailable' ? 'Temporarily unavailable' : key === 'nisar' && available ? 'Search enabled' : ['jrc_surface_water', 'jrc_water_history', 'jrc_water_persistence', 'soilgrids', 'terrain', 'osm_waterways', 'osm_wetlands', 'hydrorivers', 'hydrobasins'].includes(key) && available ? 'Local data ready' : key === 'administrative_boundaries' && available ? 'Regional context' : key === 'ffwc' && !available ? 'API gated' : key === 'administrative_boundaries' && !available ? 'Optional download' : key === 'cadastral' && !available ? 'Skipped by owner' : available ? 'Connected' : 'Setup needed';
    const detail = key === 'cadastral'
      ? 'DLRS maps are out of scope. Free OSM waterways, HydroRIVERS major-river context, geoBoundaries regional context, and approximate AOIs are context only; no parcel or legal boundary is loaded.'
      : key === 'administrative_boundaries'
        ? `${item.notice || 'Free regional boundary context is optional.'} ${item.attribution || ''}`
        : key === 'hydrorivers'
          ? `${item.notice || ''} HydroRIVERS v1 © World Wildlife Fund, Inc. (2006–2022), used under license.`
        : key === 'hydrobasins'
          ? `${item.notice || ''} ${item.attribution || ''}`
        : key === 'ffwc' && !available
          ? `${item.notice || 'Registered official API access is not configured.'} ${/fee|cost|free/i.test(item.notice || '') ? '' : 'The portal does not publish its fees; confirm access is free. No paid access or data order is authorized.'} Public official pages are linked below for manual review.`
          : key === 'bwdb_hydrology_archive'
            ? `${item.notice || 'Manual BWDB references only; no archive data is imported.'} ${/rate chart|fees|fee-based/i.test(item.notice || '') ? '' : 'BWDB lists fees for some historical data requests; check its rate chart first. No paid archive request is authorized.'}`
          : key === 'glofas'
            ? `${item.notice || glofasReference.notice} EWDS setup is optional: it only adds manual CEMS context for the Jamuna review. The satellite screens and reports for all five pilots work without it; this is not an official warning or time-critical feed.`
          : item.notice || item.authentication || (item.configured ? 'Configured; authenticate before use.' : 'Optional service is not configured.');
    const ffwcActions = key === 'ffwc' && !available
      ? `<div class="provider-actions"><a href="${escapeHTML(item.registration_url || 'https://api.ffwc.gov.bd/')}" target="_blank" rel="noopener noreferrer">Check FFWC terms before registering</a><a href="mailto:${escapeHTML(item.support_email || 'api.support@bwdb.gov.bd')}">Ask support about no-cost access</a></div>`
      : '';
    const barcClimateActions = key === 'barc_climate'
      ? `<div class="provider-actions"><a href="${escapeHTML(item.portal_url || barcClimateReference.portal_url)}" target="_blank" rel="noopener noreferrer">Open BARC climate portal · account required</a></div>`
      : '';
    const openMeteoFloodActions = key === 'glofas_openmeteo'
      ? `<div class="provider-actions"><a href="/glofas-cell-review">Open Jamuna model-cell review map</a><a href="${escapeHTML(item.documentation_url || openMeteoFloodReference.documentation_url)}" target="_blank" rel="noopener noreferrer">Flood API documentation</a><a href="${escapeHTML(item.terms_url || openMeteoFloodReference.terms_url)}" target="_blank" rel="noopener noreferrer">${item.terms_accepted ? 'Open non-commercial terms' : 'Review non-commercial terms'}</a><a href="${escapeHTML(item.license_url || openMeteoFloodReference.license_url)}" target="_blank" rel="noopener noreferrer">Read data attribution license</a></div>`
      : '';
    const mapActions = key === 'hydrorivers'
      ? `<div class="provider-actions"><a href="${escapeHTML(item.source_url || 'https://www.hydrosheds.org/products/hydrorivers')}" target="_blank" rel="noopener noreferrer">Open HydroRIVERS source</a><a href="${escapeHTML(item.license_url || 'https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf')}" target="_blank" rel="noopener noreferrer">Read HydroSHEDS license</a></div><details class="provider-station-reference"><summary>Required HydroSHEDS attribution</summary><small>${escapeHTML(item.attribution || '')}</small></details>`
      : key === 'hydrobasins'
        ? `<div class="provider-actions"><a href="${escapeHTML(item.source_url || 'https://www.hydrosheds.org/products/hydrobasins')}" target="_blank" rel="noopener noreferrer">Open HydroBASINS source</a><a href="${escapeHTML(item.license_url || 'https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf')}" target="_blank" rel="noopener noreferrer">Read HydroSHEDS license</a></div><details class="provider-station-reference"><summary>HydroBASINS attribution and citation</summary><small>${escapeHTML(item.attribution || '')}</small></details>`
      : key === 'bwdb_hydrology_archive'
      ? `<div class="provider-actions"><a href="${escapeHTML(item.portal_url)}" target="_blank" rel="noopener noreferrer">Open BWDB station archive</a><a href="${escapeHTML(item.recent_view_url || 'https://hydrology.bwdb.gov.bd/index.php?pagetitle=water_level_data_view')}" target="_blank" rel="noopener noreferrer">Open recent water-level view</a><a href="${escapeHTML(item.summary_url)}" target="_blank" rel="noopener noreferrer">Open station date summary</a><a href="${escapeHTML(item.availability_url)}" target="_blank" rel="noopener noreferrer">Check historical coverage</a><a href="${escapeHTML(item.realtime_availability_url)}" target="_blank" rel="noopener noreferrer">Check real-time coverage</a><a href="${escapeHTML(item.rate_url || 'https://hydrology.bwdb.gov.bd/index.php?id=225&pagetitle=rate_of_data&subid=131')}" target="_blank" rel="noopener noreferrer">Check data rates</a><a href="${escapeHTML(item.registration_url || 'https://hydrology.bwdb.gov.bd/index.php?id=76&pagetitle=registration&subid=131')}" target="_blank" rel="noopener noreferrer">View portal registration fee · ৳${escapeHTML(item.registration_fee_bdt ?? 200)}</a></div>`
      : key === 'glofas'
      ? `<div class="provider-actions"><a href="/glofas-cell-review">Open Bangladesh Jamuna grid review</a><a href="${escapeHTML(item.api_setup_url || glofasReference.api_setup_url)}" target="_blank" rel="noopener noreferrer">Optional: set up EWDS for Jamuna review</a><a href="${escapeHTML(item.dataset_url || glofasReference.dataset_url)}" target="_blank" rel="noopener noreferrer">Open EWDS forecast dataset</a><a href="${escapeHTML(item.terms_url || glofasReference.terms_url)}" target="_blank" rel="noopener noreferrer">Read CEMS-FLOODS licence</a></div>`
      : key === 'administrative_boundaries'
      ? `<div class="provider-actions"><a href="${escapeHTML(item.source_url || item.portal_url || 'https://www.geoboundaries.org/') }" target="_blank" rel="noopener noreferrer">Open ADM3 source</a>${item.adm4_source_url ? ` · <a href="${escapeHTML(item.adm4_source_url)}" target="_blank" rel="noopener noreferrer">Open ADM4 union/city source</a>` : ''}${item.download_command && !available ? `<small>Install locally with <code>${escapeHTML(item.download_command)}</code>.</small>` : ''}${item.adm4_download_command ? `<small>Install union/city context with <code>${escapeHTML(item.adm4_download_command)}</code>.</small>` : ''}</div>`
        : '';
    const stationReferences = key === 'bwdb_hydrology_archive' && Array.isArray(item.station_references)
      ? `<details class="provider-station-reference"><summary>Candidate station leads for four of five pilots</summary><small>BWDB register references only. Distance is straight-line from the approximate pilot center; it does not show a canal connection or current live data. No candidate is selected for the Arial Beel sample.</small><ul>${item.station_references.map(site => `<li><strong>${escapeHTML(site.site_label)}</strong>: ${site.stations.map(station => `${escapeHTML(station.id)} ${escapeHTML(station.name)} · ${escapeHTML(station.river)} · ${Number(station.distance_km_from_approx_center).toFixed(2)} km straight line · historical through ${escapeHTML(station.archive_last_date)}${station.realtime_register_last_date ? ` · real-time register through ${escapeHTML(station.realtime_register_last_date)}` : ''}${station.note ? ` — ${escapeHTML(station.note)}` : ''}`).join('; ')}</li>`).join('')}</ul><small>Ask BWDB to confirm station suitability, current telemetry, timestamp, quality flags, datum, and danger level before using readings.</small></details>`
      : '';
    return `<div class="provider-item"><strong>${escapeHTML(labels[key] || item.name)}</strong><span class="provider-state ${available ? '' : 'pending'}">${state}</span><small>${escapeHTML(detail)}</small>${ffwcActions}${barcClimateActions}${openMeteoFloodActions}${mapActions}${stationReferences}</div>`;
  }).join('');
}

async function loadCropCalendars() {
  const output = $('#crop-calendar-summary');
  if (!apiMode) return;
  try {
    const response = await fetch(`/api/v1/reference/crop-calendars/${encodeURIComponent(activeSiteId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'Calendar references are unavailable.');
    const references = result.references || [];
    const suitability = result.suitability_references || [];
    const zoningData = result.zoning_data || [];
    const calendarLinks = references.length
      ? `<strong>BAMIS seasonal calendars</strong><br>${references.map(item => `<a href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(item.crop)} · ${escapeHTML(item.regional_scope)}</a>`).join('<br>')}`
      : '';
    const suitabilityLinks = suitability.length
      ? `<strong>BARC regional crop zoning</strong><br>${suitability.map(item => `<a href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(item.crop)} · ${escapeHTML(item.regional_scope)}</a>`).join('<br>')}<br><a href="${escapeHTML(result.suitability_methodology_url || 'https://apps.barc.gov.bd/cropzoning/homes/intro')}" target="_blank" rel="noopener noreferrer">BARC methodology</a>`
      : '';
    const classNames = [
      ['Very suitable', 'very_suitable_ha'], ['Suitable', 'suitable_ha'],
      ['Moderately suitable', 'moderately_suitable_ha'], ['Marginally suitable', 'marginally_suitable_ha'],
      ['Not suitable', 'not_suitable_ha']
    ];
    const formatHectares = value => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 1 });
    const zoningSection = zoningData.length
      ? `<details class="crop-zoning-data"><summary>BARC upazila area table · ${escapeHTML(result.zoning_license || 'reference only')}</summary><small>${zoningData.map(row => `<strong>${escapeHTML(row.crop)} · BARC zone code ${escapeHTML(row.zone_code)} · ${escapeHTML(row.upazila)}, ${escapeHTML(row.district)}</strong><br>Classified area ${formatHectares(row.barc_classified_total_area_ha)} ha · ${classNames.map(([label, key]) => `${label}: ${formatHectares(row.area_classes_ha?.[key])} ha`).join(' · ')}`).join('<br><br>')}</small><small>${escapeHTML(result.zoning_scope_notice || '')} ${escapeHTML(result.zoning_vintage_notice || '')} <a href="${escapeHTML(result.zoning_source_page || 'https://apps.barc.gov.bd/cropzoning/homes/downloads/2')}" target="_blank" rel="noopener noreferrer">Source tables</a> · <a href="${escapeHTML(result.zoning_license_source || 'https://apps.barc.gov.bd/index.html')}" target="_blank" rel="noopener noreferrer">License and attribution</a></small></details>`
      : '';
    const sections = [calendarLinks, suitabilityLinks, zoningSection].filter(Boolean);
    output.innerHTML = `${sections.length ? sections.join('<br><br>') : 'No regional crop reference listed for this pilot area.'}<br><span>${escapeHTML(result.notice || '')}</span>`;
  } catch (error) { output.textContent = error.message; }
}

async function loadBarcCropSuitability() {
  const output = $('#barc-crop-suitability-summary');
  if (!apiMode || !output) return;
  const regionId = activeSiteId;
  output.textContent = 'Loading BARC upazila-level crop-suitability reference…';
  try {
    const response = await fetch(`/api/v1/reference/barc-crop-suitability/${encodeURIComponent(regionId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'BARC crop-suitability reference is unavailable.');
    if (regionId !== activeSiteId) return;
    const sourceLink = `<a href="${escapeHTML(result.source_url || 'https://portal.cropzoning.gov.bd/cropSuitability')}" target="_blank" rel="noopener noreferrer">Open BARC Crop Suitability portal</a>`;
    const termsLink = `<a href="${escapeHTML(result.terms_url || 'https://portal.cropzoning.gov.bd/termsOfUse')}" target="_blank" rel="noopener noreferrer">Read BARC portal terms</a>`;
    const reuseTermsNotice = result.reuse_terms_notice || "BARC's portal terms do not state an explicit data/API reuse license. Keep this as a local internal reference until BARC confirms reuse and publication terms.";
    const rows = Array.isArray(result.records) ? result.records : [];
    if (!rows.length) {
      const status = result.status === 'temporarily_unavailable'
        ? 'BARC data are temporarily unavailable.'
        : result.status === 'no_exact_upazila_mapping'
          ? 'No exact BARC upazila match is configured for this pilot.'
          : 'No BARC crop-suitability rows are available for this upazila.';
      output.innerHTML = `<strong>${escapeHTML(status)}</strong><br><small>${escapeHTML(result.notice || '')} ${sourceLink}<br>${escapeHTML(reuseTermsNotice)} ${termsLink}</small>`;
      return;
    }
    const classes = [
      ['Very suitable · 80–100% yield', 'very_suitable'],
      ['Suitable · 60–80% yield', 'suitable'],
      ['Moderately suitable · 40–60% yield', 'moderately_suitable'],
      ['Marginally suitable · 20–40% yield', 'marginally_suitable'],
      ['Not suitable · 0–20% yield', 'not_suitable']
    ];
    const formatSourceValue = value => {
      if (value === null || value === undefined || value === '') return '—';
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric.toLocaleString('en') : escapeHTML(String(value));
    };
    const tableRows = rows.map(row => `<tr><td>${escapeHTML(row.crop_season || '')}</td><td>${escapeHTML(row.crop_name || '')}${row.crop_name_bn ? `<br><small>${escapeHTML(row.crop_name_bn)}</small>` : ''}</td><td>${escapeHTML(row.crop_var || '')}</td>${classes.map(([, key]) => `<td>${formatSourceValue(row.values?.[key])}</td>`).join('')}</tr>`).join('');
    const retrieved = result.retrieved_at
      ? `${new Date(result.retrieved_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })} BDT`
      : 'time unavailable';
    output.innerHTML = `<p><strong>${escapeHTML(result.upazila || '')}, ${escapeHTML(result.district || '')}</strong> · ${Number(result.record_count || rows.length)} crop/season entries · retrieved ${escapeHTML(retrieved)}</p><details class="crop-zoning-data"><summary>Browse BARC suitability values · unit and data vintage not stated</summary><div class="bank-profile-table-wrap"><table class="bank-profile-table"><thead><tr><th>Season</th><th>Crop</th><th>Situation</th>${classes.map(([label]) => `<th>${escapeHTML(label)}</th>`).join('')}</tr></thead><tbody>${tableRows}</tbody></table></div></details><small>${escapeHTML(result.notice || '')} ${escapeHTML(result.scope_note || '')}<br>${escapeHTML(result.attribution || '')} ${sourceLink}<br>${escapeHTML(reuseTermsNotice)} ${termsLink}</small>`;
  } catch (error) {
    if (regionId === activeSiteId) output.textContent = error.message;
  }
}

async function loadRainfallObservations() {
  const output = $('#rainfall-observation-summary');
  if (!apiMode || !output) return;
  const regionId = activeSiteId;
  output.textContent = 'Loading public BAMIS rain-gauge observations…';
  try {
    const response = await fetch(`/api/v1/reference/rainfall-observations/${encodeURIComponent(regionId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'BAMIS rainfall observations are unavailable.');
    if (regionId !== activeSiteId) return;
    const observations = result.observations || [];
    const sourceLink = `<a href="${escapeHTML(result.source_url || 'https://www.bamis.gov.bd/raingauge/rainfall/')}" target="_blank" rel="noopener noreferrer">BAMIS source page</a>`;
    if (!observations.length) {
      output.innerHTML = `${escapeHTML(result.notice || 'No district-matched station rows are available.')}<br><small>${sourceLink}</small>`;
      return;
    }
    const cacheAge = Number(result.cache_age_seconds || 0);
    const freshness = result.status === 'stale_fallback'
      ? `Source page cache is ${Math.max(1, Math.round(cacheAge / 60))} min old.`
      : 'Source page checked recently.';
    const rows = observations.map(item => {
      const location = [item.upazila, item.union].filter(Boolean).map(escapeHTML).join(' · ');
      const observedAt = item.observed_at_utc
        ? new Date(item.observed_at_utc).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' })
        : item.observed_at_raw || 'Time unavailable';
      const rainfall = item.rainfall_mm == null ? 'No numeric reading' : `${Number(item.rainfall_mm).toFixed(2)} mm`;
      return `<div>${location}: <strong>${escapeHTML(rainfall)}</strong> · ${escapeHTML(observedAt)} BDT</div>`;
    }).join('');
    const state = result.status === 'stale_fallback' ? ' · cached page' : '';
    const exactUpazilaCount = Number(result.exact_upazila_match_count || 0);
    const spatialScope = exactUpazilaCount
      ? ` · ${exactUpazilaCount} pilot-upazila name match${exactUpazilaCount === 1 ? '' : 'es'}; coordinates unavailable`
      : ' · district context only; no pilot-upazila match';
    output.innerHTML = `<strong>${observations.length} rain-gauge row${observations.length === 1 ? '' : 's'} · ${escapeHTML(result.district || '')}${spatialScope}${state}</strong><br>${rows}<span>${escapeHTML(freshness)}</span><br><small>${escapeHTML(result.source || 'BAMIS')} · ${sourceLink}<br>${escapeHTML(result.notice || '')}</small>`;
  } catch (error) {
    if (regionId === activeSiteId) output.textContent = error.message;
  }
}

async function loadImergRainfall() {
  const output = $('#imerg-rainfall-summary');
  if (!apiMode || !output) return;
  const regionId = activeSiteId;
  output.textContent = 'Loading local NASA GPM IMERG daily files…';
  try {
    const response = await fetch(`/api/v1/reference/satellite-rainfall/${encodeURIComponent(regionId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'Satellite rainfall context is unavailable.');
    if (regionId !== activeSiteId) return;
    const dataset = `<a href="${escapeHTML(result.dataset_url)}" target="_blank" rel="noopener noreferrer">NASA GES DISC dataset</a>`;
    const source = `<a href="${escapeHTML(result.source_url)}" target="_blank" rel="noopener noreferrer">IMERG product notes</a>`;
    const refreshedAt = result.catalog_refreshed_at_utc ? new Date(result.catalog_refreshed_at_utc) : null;
    const refreshInfo = refreshedAt && !Number.isNaN(refreshedAt.getTime())
      ? `Catalog checked ${refreshedAt.toLocaleString('en-GB', { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' })} UTC`
      : 'Catalog check time unavailable';
    const searchWindow = result.catalog_search_start_utc && result.catalog_search_end_utc
      ? ` · searched ${escapeHTML(result.catalog_search_start_utc)}–${escapeHTML(result.catalog_search_end_utc)} UTC`
      : '';
    const refreshControl = '<div class="imerg-refresh-control"><button class="outline-button" id="refresh-imerg-button" type="button">Refresh recent 7 days</button><span id="imerg-refresh-status" role="status"></span></div>';
    const days = (result.days || []).slice(-7).reverse();
    if (!days.length) {
      output.innerHTML = `${escapeHTML(result.download_notice || 'No readable daily IMERG granules are cached for this workspace.')}<br><small>${escapeHTML(refreshInfo)}${searchWindow}<br>${dataset} · ${source}<br>Command-line refresh: <code>${escapeHTML(result.download_command || 'python scripts/download_imerg_daily.py --days 7')}</code>.</small>${refreshControl}`;
      $('#refresh-imerg-button', output)?.addEventListener('click', event => refreshImergRainfallData(event.currentTarget));
      return;
    }
    const rows = days.map(day => {
      if (day.error) return `<div>${escapeHTML(day.date_utc)} UTC: <strong>File unreadable (${escapeHTML(day.error)})</strong></div>`;
      const center = day.center_cell_mm_day == null ? 'No valid cell estimate' : `${Number(day.center_cell_mm_day).toFixed(1)} ${escapeHTML(day.units || 'mm/day')}`;
      const samples = day.valid_half_hour_samples == null ? '' : ` · ${Number(day.valid_half_hour_samples)}/48 half-hour samples`;
      return `<div>${escapeHTML(day.date_utc)} UTC: <strong>${center}</strong>${samples}</div>`;
    }).join('');
    const recent = result.recent_seven_day || {};
    const recentTotal = typeof recent.center_cell_total_mm === 'number' && Number.isFinite(recent.center_cell_total_mm)
      ? `Nearest-cell seven-day accumulation: ${recent.center_cell_total_mm.toFixed(1)} mm (${Number(recent.complete_sample_days || 0)}/${Number(recent.expected_days || 7)} days with 48/48 half-hour samples) · ${escapeHTML(recent.start_date_utc || '')}–${escapeHTML(recent.end_date_utc || '')} UTC.`
      : `Seven-day accumulation unavailable (${Number(recent.complete_sample_days || 0)}/${Number(recent.expected_days || 7)} days with 48/48 half-hour samples) · ${escapeHTML(recent.start_date_utc || '')}–${escapeHTML(recent.end_date_utc || '')} UTC.`;
    const latest = result.latest || {};
    const neighborhood = latest.neighborhood_mean_mm_day == null
      ? 'No valid nearby cells in the latest file.'
      : `Nearby 3×3 cells: mean ${Number(latest.neighborhood_mean_mm_day).toFixed(1)}, range ${Number(latest.neighborhood_min_mm_day).toFixed(1)}–${Number(latest.neighborhood_max_mm_day).toFixed(1)} ${escapeHTML(latest.units || 'mm/day')}.`;
    output.innerHTML = `<strong>${escapeHTML(result.source || 'NASA GPM IMERG Early V07')} · 0.1° grid (~${Number(result.grid_spacing_km_approx).toFixed(0)} km)</strong><br>${rows}<small>${escapeHTML(recentTotal)}<br>${escapeHTML(refreshInfo)}${searchWindow}<br>${escapeHTML(neighborhood)}<br>${escapeHTML(result.notice || '')}<br>${dataset} · ${source}</small>${refreshControl}`;
    $('#refresh-imerg-button', output)?.addEventListener('click', event => refreshImergRainfallData(event.currentTarget));
  } catch (error) {
    if (regionId === activeSiteId) output.textContent = error.message;
  }
}

async function refreshImergRainfallData(button) {
  const status = $('#imerg-refresh-status');
  if (!observationAdminToken) {
    if (status) status.textContent = 'Enter the local API_ADMIN_TOKEN under Field observations → Reviewer tools first.';
    return;
  }
  const regionId = activeSiteId;
  button.disabled = true;
  if (status) status.textContent = 'Requesting the recent NASA daily granules…';
  try {
    const response = await fetch(`/api/v1/reference/satellite-rainfall/${encodeURIComponent(regionId)}/jobs`, {
      method: 'POST', headers: { 'X-API-Admin-Token': observationAdminToken }
    });
    const created = await response.json();
    if (!response.ok) throw new Error(typeof created.detail === 'string' ? created.detail : 'NASA rainfall refresh was rejected.');
    for (let attempt = 0; attempt < 610; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      const jobResponse = await fetch(created.status_url);
      const job = await jobResponse.json();
      if (!jobResponse.ok) throw new Error(job.detail || 'Could not read NASA refresh status.');
      if (job.state === 'complete') {
        const count = Number(job.result_json?.available_days || 0);
        const latest = job.result_json?.latest_date_utc;
        await loadImergRainfall();
        const currentStatus = $('#imerg-refresh-status');
        if (currentStatus) currentStatus.textContent = `Cached ${count} daily file(s)${latest ? ` through ${latest} UTC` : ''}.`;
        return;
      }
      if (job.state === 'failed') throw new Error(job.error || job.message || 'NASA rainfall refresh failed.');
      const currentStatus = $('#imerg-refresh-status');
      if (currentStatus) currentStatus.textContent = job.message || 'Refreshing NASA daily rainfall…';
    }
    throw new Error('NASA rainfall refresh is taking longer than expected; check the job status and retry if needed.');
  } catch (error) {
    const currentStatus = $('#imerg-refresh-status');
    if (currentStatus) currentStatus.textContent = error.message;
  } finally {
    const currentButton = $('#refresh-imerg-button');
    if (currentButton) currentButton.disabled = false;
  }
}

function defaultChirpsRange() {
  if (chirpsSelectedRange) return chirpsSelectedRange;
  const now = new Date();
  // CHIRPS Final is published with a lag; start one full month before the latest complete month.
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 0));
  const firstDay = new Date(Date.UTC(lastDay.getUTCFullYear(), lastDay.getUTCMonth(), 1));
  chirpsSelectedRange = { start: firstDay.toISOString().slice(0, 10), end: lastDay.toISOString().slice(0, 10) };
  return chirpsSelectedRange;
}

async function loadChirpsRainfall() {
  const output = $('#chirps-rainfall-summary');
  if (!apiMode || !output) return;
  const regionId = activeSiteId;
  const range = defaultChirpsRange();
  output.textContent = 'Loading cached CHIRPS rainfall history…';
  try {
    const query = new URLSearchParams({ start: range.start, end: range.end });
    const response = await fetch(`/api/v1/reference/chirps-rainfall/${encodeURIComponent(regionId)}?${query}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'CHIRPS rainfall history is unavailable.');
    if (regionId !== activeSiteId) return;

    const maxDate = new Date().toISOString().slice(0, 10);
    const sourceLink = `<a href="${escapeHTML(result.source_url)}" target="_blank" rel="noopener noreferrer">CHC dataset notes</a>`;
    const datasetLink = `<a href="${escapeHTML(result.dataset_url)}" target="_blank" rel="noopener noreferrer">Earth Engine catalog</a>`;
    const licenseLink = `<a href="${escapeHTML(result.license_url)}" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>`;
    const form = `<div class="chirps-history-controls"><label>From <input id="chirps-start-date" type="date" min="1981-01-01" max="${maxDate}" value="${escapeHTML(range.start)}"></label><label>Through <input id="chirps-end-date" type="date" min="1981-01-01" max="${maxDate}" value="${escapeHTML(range.end)}"></label><button class="outline-button" id="load-chirps-button" type="button">Load this period</button><span id="chirps-load-status" role="status">${escapeHTML(chirpsActionMessage)}</span></div>`;

    const days = result.days || [];
    const rows = days.slice(-14).reverse().map(day => {
      const value = day.center_cell_mm_day == null ? 'No valid cell estimate' : `${Number(day.center_cell_mm_day).toFixed(1)} mm/day`;
      const neighborhood = day.neighborhood_mean_mm_day == null ? '' : ` · nearby mean ${Number(day.neighborhood_mean_mm_day).toFixed(1)} mm/day`;
      return `<div>${escapeHTML(day.date_utc)} UTC: <strong>${escapeHTML(value)}</strong>${escapeHTML(neighborhood)}</div>`;
    }).join('');
    const total = result.center_total_mm == null
      ? `Nearest-cell total unavailable (${Number(result.available_days)}/${Number(result.requested_days)} dates cached).`
      : `Nearest-cell total: ${Number(result.center_total_mm).toFixed(1)} mm over ${Number(result.available_days)} cached dates.`;
    const coverage = days.length > 14 ? `Showing the latest 14 of ${days.length} cached dates. ` : '';
    const dataView = days.length
      ? `<strong>${escapeHTML(result.source)} · 0.05° grid (~${Number(result.grid_spacing_km_approx).toFixed(1)} km)</strong><br>${coverage}${rows}<small>${escapeHTML(total)}<br>${escapeHTML(result.start_date_utc || range.start)}–${escapeHTML(result.end_date_utc || range.end)} UTC · ${Number(result.coverage_percent).toFixed(1)}% date coverage<br>${escapeHTML(result.notice)}<br>${datasetLink} · ${sourceLink} · ${licenseLink}<br>${escapeHTML(result.attribution)}</small>`
      : `<span>No CHIRPS values are cached for this period yet.</span><br><small>${escapeHTML(result.notice)}<br>${datasetLink} · ${sourceLink} · ${licenseLink}<br>${escapeHTML(result.attribution)}</small>`;
    output.innerHTML = `${form}${dataView}`;
    $('#load-chirps-button', output)?.addEventListener('click', event => refreshChirpsRainfall(event.currentTarget));
  } catch (error) {
    if (regionId === activeSiteId) output.textContent = error.message;
  }
}

async function refreshChirpsRainfall(button) {
  const status = $('#chirps-load-status');
  if (!observationAdminToken) {
    if (status) status.textContent = 'Enter the local API_ADMIN_TOKEN under Field observations → Reviewer tools first.';
    return;
  }
  const start = $('#chirps-start-date')?.value;
  const end = $('#chirps-end-date')?.value;
  const span = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  if (!start || !end || !Number.isInteger(span) || span < 1 || span > 366 || start < '1981-01-01' || end > new Date().toISOString().slice(0, 10)) {
    if (status) status.textContent = 'Choose a valid date range from 1981 through today, no longer than 366 days.';
    return;
  }
  chirpsSelectedRange = { start, end };
  button.disabled = true;
  if (status) status.textContent = 'Requesting public CHIRPS files…';
  try {
    const response = await fetch(`/api/v1/reference/chirps-rainfall/${encodeURIComponent(activeSiteId)}/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Admin-Token': observationAdminToken },
      body: JSON.stringify({ start_date: start, end_date: end }),
    });
    const created = await response.json();
    if (!response.ok) throw new Error(typeof created.detail === 'string' ? created.detail : 'CHIRPS data request was rejected.');
    for (let attempt = 0; attempt < 1800; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      const jobResponse = await fetch(created.status_url);
      const job = await jobResponse.json();
      if (!jobResponse.ok) throw new Error(job.detail || 'Could not read CHIRPS download status.');
      if (job.state === 'complete') {
        const result = job.result_json || {};
        const requested = Number(result.requested_days || span);
        const unavailable = Number((result.unavailable_dates || []).length);
        chirpsActionMessage = `Checked ${requested} dates for all pilot areas; ${unavailable} were not available from CHIRPS Final yet.`;
        await loadChirpsRainfall();
        return;
      }
      if (job.state === 'failed') throw new Error(job.error || job.message || 'CHIRPS retrieval failed.');
      const currentStatus = $('#chirps-load-status');
      if (currentStatus) currentStatus.textContent = job.message || 'Reading CHIRPS rainfall…';
    }
    throw new Error('CHIRPS retrieval is taking longer than expected; check the job status and retry if needed.');
  } catch (error) {
    const currentStatus = $('#chirps-load-status');
    if (currentStatus) currentStatus.textContent = error.message;
  } finally {
    const currentButton = $('#load-chirps-button');
    if (currentButton) currentButton.disabled = false;
  }
}

async function loadSurfaceWater() {
  const output = $('#surface-water-summary');
  if (!apiMode) return;
  output.textContent = 'Loading the local JRC reference tiles…';
  try {
    const response = await fetch(`/api/v1/reference/surface-water/${encodeURIComponent(activeSiteId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'JRC historical context is unavailable.');
    const occurrence = result.occurrence;
    const seasonality = result.seasonality_2024;
    if (!occurrence && !seasonality) {
      output.innerHTML = `<span>${escapeHTML(result.scope || 'No local reference tiles are installed.')}</span><br><small>Run <code>python scripts/download_gsw.py</code> once to download the public pilot-area tiles.</small>`;
      return;
    }
    output.innerHTML = `<strong>${occurrence?.mean ?? '—'}%</strong> mean water occurrence · 1984–2024<br>2024 mean seasonality: ${seasonality?.mean ?? '—'} months<br><span>${escapeHTML(result.scope || '')}</span>`;
  } catch (error) { output.textContent = error.message; }
}

async function loadOsmWaterwayContext() {
  const output = $('#osm-waterway-summary');
  if (!apiMode || !output) return;
  const regionId = activeSiteId;
  output.textContent = 'Loading contributor-mapped waterway context…';
  try {
    const response = await fetch(`/api/v1/reference/osm-waterways/${encodeURIComponent(regionId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'OpenStreetMap waterway context is unavailable.');
    if (regionId !== activeSiteId) return;
    if (!['available', 'no_mapped_waterways'].includes(result.status)) {
      output.innerHTML = `${escapeHTML(result.notice || 'No local extract is available.')}<br><small>OSM is optional reference context; official canal and hydrology sources are still required.</small>`;
      return;
    }
    const topology = result.topology || {};
    const featureText = result.feature_count
      ? `${Number(result.feature_count).toLocaleString()} mapped ways · ${Number(result.mapped_length_km || 0).toFixed(2)} km in this approximate AOI`
      : 'No tagged OSM waterway line intersects this approximate AOI.';
    const graphText = topology.edge_count
      ? ` · ${Number(topology.connected_components || 0)} mapped components · ${Number(topology.mapped_branch_nodes || 0)} branch nodes`
      : '';
    const topologyNetwork = result.topology_network || {};
    const networkText = topologyNetwork.status === 'available'
      ? ` · scenario network ready (${Number(topologyNetwork.node_count || 0).toLocaleString()} nodes)`
      : ` · scenario network ${escapeHTML(topologyNetwork.status || 'not built')}`;
    const dateText = result.source_replication_timestamp ? ` · source data ${escapeHTML(result.source_replication_timestamp)}` : '';
    const named = Array.isArray(result.named_waterways) ? result.named_waterways : [];
    const namesPanel = `<details class="osm-name-list"><summary>OSM-labeled names (${named.length})</summary>${named.length ? `<ul>${named.map(item => `<li>${escapeHTML(item.name)} · ${escapeHTML(item.waterway)} · ${Number(item.feature_count).toLocaleString()} mapped segment${Number(item.feature_count) === 1 ? '' : 's'}</li>`).join('')}</ul>` : '<small>No names are tagged in this local extract.</small>'}<small>Names are contributor labels, not an authority-confirmed canal boundary.</small></details>`;
    output.innerHTML = `<strong>${featureText}</strong>${graphText}${networkText}${dateText}<br><small>${escapeHTML(result.source_attribution || '© OpenStreetMap contributors')} · ${escapeHTML(result.source_license || 'ODbL')}. Reference topology is incomplete and is not a verified drainage model.</small>${namesPanel}<br><a href="/api/v1/reference/osm-waterways/${encodeURIComponent(regionId)}/geojson" download="canalwatchai-${encodeURIComponent(regionId)}-osm-waterways.geojson">Download clipped GeoJSON</a>`;
    if (!osmScenarioCoordinate && topologyNetwork.status !== 'available') {
      $('#osm-scenario-status').textContent = `This area's local topology network is ${topologyNetwork.status || 'not built'}; run the OSM context builder to enable a scenario.`;
    }
  } catch (error) {
    if (regionId === activeSiteId) output.textContent = error.message;
  }
}

async function loadOsmWetlandContext() {
  const output = $('#osm-wetland-summary');
  if (!apiMode || !output) return;
  const regionId = activeSiteId;
  output.textContent = 'Loading contributor-mapped wetland context…';
  try {
    const response = await fetch(`/api/v1/reference/osm-wetlands/${encodeURIComponent(regionId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'OpenStreetMap wetland context is unavailable.');
    if (regionId !== activeSiteId) return;
    if (result.status !== 'available') {
      output.innerHTML = `${escapeHTML(result.notice || 'No mapped wetland polygon is installed for this area.')}<br><small>OpenStreetMap outlines are contributor-mapped references, not official boundaries.</small>`;
      return;
    }
    const names = (result.features || []).map(feature => escapeHTML(feature.name_en || feature.name || 'Mapped wetland')).join(', ');
    const area = Number(result.features?.[0]?.area_km2);
    const officialArea = Number(result.features?.[0]?.official_stated_area_km2);
    const areaText = Number.isFinite(area) ? ` · OSM mapped footprint ${area.toFixed(1)} km²` : '';
    const areaDifference = Number.isFinite(area) && Number.isFinite(officialArea)
      ? `<br><small>The Sreenagar Upazila page states ${officialArea} km² for Arial Beel. These extents differ; the mapped OSM polygon may be incomplete or use a narrower mapped extent. <a href="${escapeHTML(result.features[0].official_context_url)}" target="_blank" rel="noopener noreferrer">Open official area reference</a></small>`
      : '';
    output.innerHTML = `<strong>${names || 'Mapped wetland'}${areaText}</strong><br><small>${escapeHTML(result.source_attribution || '© OpenStreetMap contributors')} · ${escapeHTML(result.source_license || 'ODbL')}. Contributor mapping can be incomplete; this is not an official wetland boundary.</small>${areaDifference}<br><a href="/api/v1/reference/osm-wetlands/${encodeURIComponent(regionId)}/geojson" download="canalwatchai-${encodeURIComponent(regionId)}-osm-wetland.geojson">Download mapped polygon</a>`;
  } catch (error) {
    if (regionId === activeSiteId) output.textContent = error.message;
  }
}

function waterHistoryPath(points, xPosition, yPosition, gapLimit) {
  const valid = points.filter(point => Number.isFinite(point.value) && point.coverage >= 50)
    .sort((a, b) => a.time - b.time);
  let path = '';
  let previous = null;
  for (const point of valid) {
    const command = !previous || point.time - previous.time > gapLimit ? 'M' : 'L';
    path += `${command}${xPosition(point.time).toFixed(1)},${yPosition(point.value).toFixed(1)} `;
    previous = point;
  }
  return path.trim();
}

async function loadWaterHistory() {
  const output = $('#water-history-summary');
  if (!apiMode) return;
  output.textContent = 'Loading JRC annual and monthly water history…';
  try {
    const response = await fetch(`/api/v1/reference/water-history/${encodeURIComponent(activeSiteId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'JRC water-history chronology is unavailable.');
    const annual = (result.annual_history || []).map(row => ({
      time: Number(row.period), value: Number(row.water_share_of_observed_percent),
      coverage: Number(row.observed_coverage_percent)
    }));
    const monthly = (result.monthly_history || []).map(row => {
      const [year, month] = String(row.period).split('-').map(Number);
      return { time: year + (month - 0.5) / 12,
        value: Number(row.water_share_of_observed_percent), coverage: Number(row.observed_coverage_percent), period: row.period };
    });
    if (!annual.length && !monthly.length) {
      output.innerHTML = `<span>${escapeHTML(result.scope || 'No local JRC water history is installed for this area.')}</span><br><small>Run <code>python scripts/download_gsw_history.py</code> to cache the Bangladesh pilot history.</small>`;
      return;
    }
    const x0 = 35, x1 = 400, y0 = 15, y1 = 125, minYear = 1984, maxYear = 2025;
    const xPosition = time => x0 + ((time - minYear) / (maxYear - minYear)) * (x1 - x0);
    const yPosition = value => y1 - (Math.max(0, Math.min(100, value)) / 100) * (y1 - y0);
    const annualPath = waterHistoryPath(annual, xPosition, yPosition, 2.01);
    const monthlyPath = waterHistoryPath(monthly, xPosition, yPosition, 0.18);
    const boundaryX = xPosition(2021.5);
    const yearTicks = [1984, 2000, 2024].map(year =>
      `<text x="${xPosition(year).toFixed(1)}" y="151" text-anchor="middle">${year}</text>`).join('');
    const annualCount = Number(result.annual_available_count || 0);
    const monthlyCount = Number(result.monthly_available_count || 0);
    const latestMonthly = monthly.length ? monthly[monthly.length - 1].period : 'not downloaded';
    const svg = `<svg class="water-history-chart" viewBox="0 0 420 164" role="img" aria-label="JRC observed water-area share from annual records 1984 to 2021 and monthly records 2022 to 2024">
      <g class="water-history-grid"><line x1="${x0}" y1="${yPosition(100)}" x2="${x1}" y2="${yPosition(100)}"/><line x1="${x0}" y1="${yPosition(50)}" x2="${x1}" y2="${yPosition(50)}"/><line x1="${x0}" y1="${yPosition(0)}" x2="${x1}" y2="${yPosition(0)}"/></g>
      <g class="water-history-axis"><text x="2" y="${yPosition(100) + 3}">100%</text><text x="8" y="${yPosition(50) + 3}">50%</text><text x="16" y="${yPosition(0) + 3}">0</text>${yearTicks}</g>
      <line class="water-history-break" x1="${boundaryX}" y1="${y0}" x2="${boundaryX}" y2="${y1}"/>
      ${annualPath ? `<path class="water-history-annual" d="${annualPath}"/>` : ''}
      ${monthlyPath ? `<path class="water-history-monthly" d="${monthlyPath}"/>` : ''}
      <text class="water-history-break-label" x="${boundaryX + 3}" y="11">source change</text>
    </svg>`;
    output.innerHTML = `${svg}<div class="water-history-legend"><span><i class="annual-key"></i>Annual · 1984–2021</span><span><i class="monthly-key"></i>Monthly · 2022–2024</span></div>
      <small>${annualCount}/38 annual maps · ${monthlyCount}/36 monthly maps · latest JRC month ${escapeHTML(latestMonthly)}. Lines include only observations with at least 50% AOI coverage.</small>
      <small class="water-history-caveat">${escapeHTML(result.method_caveat || '')} ${escapeHTML(result.scope || '')}</small>`;
    const stabilityTag = $('#stability-tag');
    if (stabilityTag) stabilityTag.textContent = 'JRC history available · stability not calibrated';
  } catch (error) { output.textContent = error.message; }
}

function spectralHistoryChart(history, coverageScope = 'AOI') {
  const points = history.points || [];
  const coverageLabel = escapeHTML(coverageScope);
  const x0 = 55, x1 = 745, top0 = 30, top1 = 133, water0 = 174, water1 = 224;
  const x = index => x0 + (points.length <= 1 ? 0 : index * (x1 - x0) / (points.length - 1));
  const indexY = value => top1 - (Math.max(-1, Math.min(1, value)) + 1) * (top1 - top0) / 2;
  const waterY = value => water1 - Math.max(0, Math.min(1, value)) * (water1 - water0);
  const series = [
    ['mndwi', 'MNDWI', 'spectral-series-mndwi'],
    ['ndvi', 'NDVI', 'spectral-series-ndvi'],
    ['ndbi', 'NDBI', 'spectral-series-ndbi'],
    ['bsi', 'BSI', 'spectral-series-bsi']
  ];
  const lineFor = (key, yPosition) => {
    let path = '', previous = false;
    points.forEach((point, index) => {
      const value = Number(point[`${key}_mean`]);
      const usable = point.status === 'available' && Number(point.valid_coverage_percent) >= 50
        && Number.isFinite(value);
      if (!usable) { previous = false; return; }
      path += `${previous ? 'L' : 'M'}${x(index).toFixed(1)},${yPosition(value).toFixed(1)} `;
      previous = true;
    });
    return path.trim();
  };
  const indexPaths = series.map(([key, , className]) => {
    const path = lineFor(key, indexY);
    return path ? `<path class="spectral-index-line ${className}" d="${path}"/>` : '';
  }).join('');
  const waterPath = lineFor('water_fraction', waterY);
  const indexPoints = series.map(([key, name]) => points.map((point, index) => {
    const value = Number(point[`${key}_mean`]);
    if (point.status !== 'available' || Number(point.valid_coverage_percent) < 50 || !Number.isFinite(value)) return '';
    const title = `${point.period} ${name} ${value.toFixed(3)} · ${Number(point.valid_coverage_percent).toFixed(1)}% valid ${coverageLabel} coverage · ${Number(point.valid_pixel_count || 0)} pixels`;
    return `<circle class="spectral-point ${key}" cx="${x(index).toFixed(1)}" cy="${indexY(value).toFixed(1)}" r="2.7"><title>${escapeHTML(title)}</title></circle>`;
  }).join('')).join('');
  const waterPoints = points.map((point, index) => {
    const value = Number(point.water_fraction_mean);
    if (point.status !== 'available' || Number(point.valid_coverage_percent) < 50 || !Number.isFinite(value)) return '';
    const title = `${point.period} generic water-equivalent fraction ${value.toFixed(3)} · ${Number(point.valid_coverage_percent).toFixed(1)}% valid ${coverageLabel} coverage · ${Number(point.valid_pixel_count || 0)} pixels`;
    return `<circle class="spectral-point water" cx="${x(index).toFixed(1)}" cy="${waterY(value).toFixed(1)}" r="2.7"><title>${escapeHTML(title)}</title></circle>`;
  }).join('');
  const tickLabels = points.map((point, index) => index % 3 === 0 || index === points.length - 1
    ? `<text class="spectral-axis-label" x="${x(index).toFixed(1)}" y="253" text-anchor="middle">${escapeHTML(point.period)}</text>` : '').join('');
  const legend = [
    ['#347c96', 'MNDWI'], ['#5c8d58', 'NDVI'], ['#c17c3a', 'NDBI'], ['#9b7a56', 'BSI'], ['#385f9a', 'Water fraction proxy']
  ].map(([color, label]) => `<span><i style="background:${color}"></i>${label}</span>`).join('');
  return `<div class="spectral-legend">${legend}</div>
    <svg viewBox="0 0 780 262" role="img" aria-label="Twenty-four monthly Sentinel-2 ${coverageLabel} spectral indices and generic water-fraction proxy">
      <g class="spectral-gridline"><line x1="${x0}" y1="${indexY(1)}" x2="${x1}" y2="${indexY(1)}"/><line x1="${x0}" y1="${indexY(0)}" x2="${x1}" y2="${indexY(0)}"/><line x1="${x0}" y1="${indexY(-1)}" x2="${x1}" y2="${indexY(-1)}"/><line x1="${x0}" y1="${waterY(1)}" x2="${x1}" y2="${waterY(1)}"/><line x1="${x0}" y1="${waterY(.5)}" x2="${x1}" y2="${waterY(.5)}"/><line x1="${x0}" y1="${waterY(0)}" x2="${x1}" y2="${waterY(0)}"/></g>
      <g class="spectral-axis-label"><text x="4" y="${indexY(1) + 3}">+1</text><text x="14" y="${indexY(0) + 3}">0</text><text x="8" y="${indexY(-1) + 3}">−1</text><text x="4" y="${waterY(1) + 3}">1.0</text><text x="4" y="${waterY(.5) + 3}">0.5</text><text x="4" y="${waterY(0) + 3}">0</text><text x="${x0}" y="15">Spectral indices · −1 to +1</text><text x="${x0}" y="164">Generic water-equivalent fraction · 0 to 1</text></g>
      ${indexPaths}${indexPoints}${waterPath ? `<path class="spectral-water-line" d="${waterPath}"/>` : ''}${waterPoints}${tickLabels}
    </svg>`;
}

function renderSpectralHistory(history, jobId) {
  const status = $('#spectral-history-status');
  const chart = $('#spectral-history-chart');
  const monthDetails = $('#spectral-history-months');
  if (!history || !Array.isArray(history.points)) {
    chart.hidden = true;
    monthDetails.hidden = true;
    status.textContent = 'No saved 24-month history is available for this area yet.';
    return;
  }
  const points = history.points;
  currentSpectralHistory = history;
  currentSpectralHistoryRegionId = history.region_id;
  $('#download-spectral-history').disabled = false;
  const withData = Number(history.months_with_valid_data || 0);
  const chartMonths = Number(history.months_with_50_percent_coverage || 0);
  const job = jobId ? ` · saved job ${jobId.slice(0, 8)}` : '';
  status.innerHTML = `<strong>${escapeHTML(history.period_start)} to ${escapeHTML(history.period_end)}</strong> · ${withData}/${Number(history.months_requested || points.length)} months with pixels · ${chartMonths} months meet the 50% chart-coverage rule · ${Number(history.grid_resolution_m || 30)} m grid${job}<br><small>${escapeHTML(history.notice || '')}</small>`;
  chart.innerHTML = spectralHistoryChart(history);
  chart.hidden = false;
  $('#spectral-history-month-list').innerHTML = `<div class="spectral-month-list">${points.map(point => {
    const coverage = Number(point.valid_coverage_percent || 0);
    const data = point.status === 'available';
    const chartEligible = data && coverage >= 50;
    const cloud = point.cloud_cover_percent == null ? 'cloud n/a' : `${Number(point.cloud_cover_percent).toFixed(1)}% cloud`;
    const scene = point.scene_id ? escapeHTML(point.scene_id) : escapeHTML(point.notice || point.status.replaceAll('_', ' '));
    const acquired = point.acquisition_datetime ? dhakaIsoDate(point.acquisition_datetime, 'date unavailable') : '';
    return `<div class="spectral-month ${chartEligible ? '' : 'is-missing'}"><strong>${escapeHTML(point.period)}</strong><br>${data ? `${coverage.toFixed(1)}% valid · ${cloud}` : `${escapeHTML(point.status.replaceAll('_', ' '))} · ${cloud}`}<br>${acquired ? `<small>${escapeHTML(acquired)} Bangladesh time</small><br>` : ''}<small>${scene}</small>${point.processing_attempts > 1 ? `<br><small>${Number(point.processing_attempts)} candidate scenes checked</small>` : ''}</div>`;
  }).join('')}</div><p class="spectral-notice">Chart lines omit months with less than 50% valid AOI pixels. Monthly results are AOI averages; they do not measure a single canal or bankline.</p>`;
  monthDetails.hidden = false;
  $('#build-spectral-history').textContent = 'Refresh 24-month history';
  updateEventSpectralPanel();
}

async function pollSpectralHistoryJob(jobId, requestId, regionId) {
  for (let attempt = 0; attempt < 360; attempt++) {
    const response = await fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`);
    const job = await response.json();
    if (!response.ok) throw new Error(job.detail || 'Could not read the monthly history job.');
    if (requestId !== spectralHistoryRequestId || regionId !== activeSiteId) return;
    $('#spectral-history-status').textContent = `${job.state} · ${Number(job.progress || 0)}% · ${job.message || 'Processing monthly scenes'}`;
    if (job.state === 'complete') {
      renderSpectralHistory(job.result_json, jobId);
      return;
    }
    if (job.state === 'failed') throw new Error(job.error || job.message || 'Monthly optical history failed.');
    await new Promise(resolve => window.setTimeout(resolve, 2500));
  }
  throw new Error('Monthly optical history is still processing. Reopen this area later to resume its status.');
}

async function loadSpectralHistory() {
  if (!apiMode) return;
  const regionId = activeSiteId;
  const requestId = ++spectralHistoryRequestId;
  const button = $('#build-spectral-history');
  const output = $('#spectral-history-status');
  currentSpectralHistory = null;
  currentSpectralHistoryRegionId = null;
  $('#download-spectral-history').disabled = true;
  $('#spectral-history-chart').hidden = true;
  $('#spectral-history-months').hidden = true;
  output.textContent = 'Loading the latest saved monthly optical history…';
  try {
    const response = await fetch(`/api/v1/reference/spectral-history/${encodeURIComponent(regionId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'Monthly optical history is unavailable.');
    if (requestId !== spectralHistoryRequestId || regionId !== activeSiteId) return;
    if (result.history) renderSpectralHistory(result.history, result.history_job_id);
    else {
      $('#spectral-history-chart').hidden = true;
      $('#spectral-history-months').hidden = true;
      output.textContent = result.last_failed?.error
        ? `The latest build failed (${result.last_failed.error}). You can retry.`
        : 'No saved 24-month history is available for this area yet.';
    }
    if (result.active_job) {
      button.disabled = true;
      output.textContent = `${result.active_job.state} · ${result.active_job.progress}% · ${result.active_job.message}`;
      await pollSpectralHistoryJob(result.active_job.id, requestId, regionId);
    }
  } catch (error) {
    if (requestId === spectralHistoryRequestId && regionId === activeSiteId) output.textContent = error.message;
  } finally {
    if (requestId === spectralHistoryRequestId && regionId === activeSiteId) {
      button.disabled = false;
      if (!$('#spectral-history-chart').hidden) button.textContent = 'Refresh 24-month history';
    }
  }
}

$('#build-spectral-history').addEventListener('click', async () => {
  const button = $('#build-spectral-history');
  const regionId = activeSiteId;
  const requestId = ++spectralHistoryRequestId;
  button.disabled = true;
  $('#spectral-history-status').textContent = 'Creating a monthly optical history job…';
  try {
    const response = await fetch(`/api/v1/reference/spectral-history/${encodeURIComponent(regionId)}/jobs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ months: 24 })
    });
    const queued = await response.json();
    if (!response.ok) throw new Error(queued.detail || 'Could not start the monthly history job.');
    await pollSpectralHistoryJob(queued.job_id, requestId, regionId);
  } catch (error) {
    if (requestId === spectralHistoryRequestId && regionId === activeSiteId) $('#spectral-history-status').textContent = error.message;
  } finally {
    if (requestId === spectralHistoryRequestId && regionId === activeSiteId) {
      button.disabled = false;
      if (!$('#spectral-history-chart').hidden) button.textContent = 'Refresh 24-month history';
    }
  }
});

$('#download-spectral-history').addEventListener('click', () => {
  const history = currentSpectralHistory;
  if (!history || currentSpectralHistoryRegionId !== activeSiteId) return;
  const columns = [
    'period', 'status', 'acquisition_datetime_utc', 'acquisition_date_bangladesh', 'scene_id',
    'cloud_cover_percent', 'valid_coverage_percent', 'valid_pixel_count', 'candidate_scene_count',
    'processing_attempts', 'mndwi_mean', 'ndvi_mean', 'ndbi_mean', 'bsi_mean',
    'water_share_percent', 'generic_water_fraction_mean', 'unmixing_residual_rmse_mean'
  ];
  const csvCell = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const rows = (history.points || []).map(point => [
    point.period, point.status, point.acquisition_datetime,
    point.acquisition_datetime ? dhakaIsoDate(point.acquisition_datetime, '') : '',
    point.scene_id, point.cloud_cover_percent, point.valid_coverage_percent, point.valid_pixel_count,
    point.candidate_scene_count, point.processing_attempts, point.mndwi_mean, point.ndvi_mean,
    point.ndbi_mean, point.bsi_mean, point.water_share_percent, point.water_fraction_mean,
    point.unmixing_residual_rmse_mean
  ]);
  const csv = `\uFEFF${[columns, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
  downloadFile(`canalwatchai-${activeSiteId}-spectral-history-${history.period_start}-${history.period_end}.csv`,
    csv, 'text/csv;charset=utf-8');
});

async function loadWaterPersistence() {
  const output = $('#water-persistence-summary');
  if (!apiMode || !output) return;
  output.textContent = 'Loading JRC observed non-water streaks…';
  try {
    const response = await fetch(`/api/v1/reference/water-persistence/${encodeURIComponent(activeSiteId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'JRC persistence context is unavailable.');
    const monthly = result.monthly;
    const annual = result.annual;
    if (!monthly && !annual) {
      output.innerHTML = `<span>${escapeHTML(result.scope || 'No derived JRC persistence layers are available.')}</span><br><small>Build them from the cached history: <code>${escapeHTML(result.download_command || 'python scripts/build_water_persistence.py')}</code></small>`;
      return;
    }
    const monthlyText = monthly?.status === 'available'
      ? `<strong>Monthly · ${escapeHTML(monthly.latest_source_map)}</strong> · ${Number(monthly.latest_period_coverage_percent).toFixed(1)}% latest-map AOI coverage · median ${Number(monthly.median_streak).toFixed(1)} months · P90 ${Number(monthly.p90_streak).toFixed(1)} months · ≥12-month streak on ${Number(monthly.threshold_shares_percent?.['12'] || 0).toFixed(1)}% of latest-observed area · <a href="${escapeHTML(monthly.download_url)}">Download GeoTIFF</a>`
      : 'Monthly streak raster is not available.';
    const annualText = annual?.status === 'available'
      ? `<strong>Annual · ${escapeHTML(annual.latest_source_map)}</strong> · ${Number(annual.latest_period_coverage_percent).toFixed(1)}% latest-map AOI coverage · median ${Number(annual.median_streak).toFixed(1)} years · P90 ${Number(annual.p90_streak).toFixed(1)} years · ≥5-year streak on ${Number(annual.threshold_shares_percent?.['5'] || 0).toFixed(1)}% of latest-observed area · <a href="${escapeHTML(annual.download_url)}">Download GeoTIFF</a>`
      : 'Annual streak raster is not available.';
    output.innerHTML = `${monthlyText}<br>${annualText}<br><small class="water-history-caveat">${escapeHTML(result.method_caveat || '')} ${escapeHTML(result.scope || '')}</small>`;
  } catch (error) { output.textContent = error.message; }
}

async function loadSoilContext() {
  const output = $('#soilgrids-summary');
  if (!apiMode) return;
  output.textContent = 'Loading local SoilGrids context…';
  try {
    const response = await fetch(`/api/v1/reference/soil/${encodeURIComponent(activeSiteId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'SoilGrids context is unavailable.');
    if (result.status !== 'available') {
      output.innerHTML = `<span>${escapeHTML(result.scope || 'Regional modeled soil context is not installed.')}</span><br><small>Run <code>${escapeHTML(result.download_command || 'python scripts/download_soilgrids.py')}</code> to download the public subset.</small>`;
      return;
    }
    const soc = result.layers?.soc;
    const clay = result.layers?.clay;
    const metric = layer => layer
      ? `${Number(layer.spatial_median).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${escapeHTML(layer.units)} spatial median across ${Number(layer.valid_cell_count).toLocaleString()} nonzero predicted cells; ${Number(layer.zero_value_cells_excluded || 0).toLocaleString()} zero-valued cells excluded`
      : 'not available';
    output.innerHTML = `<strong>Organic carbon</strong> · ${metric(soc)}<br><strong>Clay</strong> · ${metric(clay)}<br><span>${escapeHTML(result.depth || '0–5 cm')} · ${escapeHTML(result.resolution_m || 250)} m SoilGrids median predictions · ${escapeHTML(result.scope || '')}</span>`;
  } catch (error) { output.textContent = error.message; }
}

async function loadTerrainContext() {
  const output = $('#terrain-summary');
  if (!apiMode) return;
  output.textContent = 'Loading Copernicus DEM surface context…';
  try {
    const response = await fetch(`/api/v1/reference/terrain/${encodeURIComponent(activeSiteId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'Terrain context is unavailable.');
    if (result.status !== 'available' || !result.elevation) {
      output.innerHTML = `<span>${escapeHTML(result.scope || 'No local surface-elevation subset is installed.')}</span><br><small>Run <code>${escapeHTML(result.download_command || 'python scripts/download_copdem.py')}</code> to cache the public area window.</small>`;
      return;
    }
    const elevation = result.elevation;
    const coverage = result.aoi_coverage_percent == null ? 'unknown' : `${Number(result.aoi_coverage_percent).toFixed(1)}%`;
    output.innerHTML = `<strong>${Number(elevation.median_m).toFixed(2)} m</strong> median surface elevation · P10–P90 ${Number(elevation.p10_m).toFixed(2)}–${Number(elevation.p90_m).toFixed(2)} m<br><strong>${Number(elevation.p90_minus_p10_relief_m).toFixed(2)} m</strong> P90–P10 relief · ${Number(result.valid_cell_count).toLocaleString()} cells · ${coverage} AOI coverage<br><small>${escapeHTML(result.source || '')} · ${escapeHTML(result.resolution_m || 30)} m DSM. ${escapeHTML(result.scope || '')}</small><br><a href="${escapeHTML(result.download_url || '#')}">Download AOI DSM GeoTIFF</a><br><small><strong>Attribution:</strong> ${escapeHTML(result.attribution || '')} <strong>Liability:</strong> ${escapeHTML(result.liability_notice || '')}</small>`;
  } catch (error) { output.textContent = error.message; }
}

async function loadNisarContext() {
  const output = $('#nisar-context-summary');
  if (!apiMode) return;
  const requestId = ++nisarContextRequestId;
  const referenceDatetime = latestLiveAnalysis?.result?.after?.datetime;
  const query = referenceDatetime ? `?reference_datetime=${encodeURIComponent(referenceDatetime)}` : '';
  output.textContent = 'Loading local NISAR L-band context…';
  try {
    const response = await fetch(`/api/v1/reference/nisar/${encodeURIComponent(activeSiteId)}${query}`);
    const result = await response.json();
    if (requestId !== nisarContextRequestId) return;
    if (!response.ok) throw new Error(result.detail || 'NISAR context is unavailable.');
    if (!['available', 'partial'].includes(result.status)) {
      output.innerHTML = `<span>${escapeHTML(result.scope || 'No AOI-clipped NISAR output is installed for this area.')}</span>`;
      return;
    }
    const layers = ['HHHH', 'HVHV'].map(term => result.layers?.[term]).filter(Boolean);
    const qualityMask = result.quality_mask;
    const qualitySummary = result.quality_mask_summary;
    const validMaskCount = Number(qualitySummary?.valid_sample_pixel_count || 0);
    const noValidMaskedSamples = Boolean(qualityMask) && validMaskCount === 0;
    const displayTerm = layer => {
      const median = noValidMaskedSamples ? 'withheld (mask flags all samples invalid)' : layer.spatial_median_power == null ? '—' : Number(layer.spatial_median_power).toLocaleString(undefined, { maximumFractionDigits: 5 });
      const cells = noValidMaskedSamples ? '0 usable samples' : `${Number(layer.positive_pixel_count || 0).toLocaleString()} positive pixels`;
      return `<strong>${escapeHTML(layer.term)}</strong> · ${median} source power units median across ${cells} · <a href="${escapeHTML(layer.download_url)}">AOI GeoTIFF</a>`;
    };
    const acquired = result.acquisition_datetime_utc ? new Date(result.acquisition_datetime_utc).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' }) : 'time unavailable';
    const alignment = result.temporal_alignment;
    const timing = alignment?.absolute_difference_days == null
      ? 'No paired-scene timing comparison is available.'
      : `Comparison scene is ${Number(alignment.absolute_difference_days).toFixed(2)} days from this acquisition; within the five-day timing screen: ${alignment.within_five_days ? 'yes' : 'no'}.`;
    const qualityText = qualityMask
      ? `Matched GCOV quality mask: ${Number(qualitySummary?.valid_sample_pixel_count || 0).toLocaleString()} valid, ${Number(qualitySummary?.invalid_sample_pixel_count || 0).toLocaleString()} invalid, ${Number(qualitySummary?.outside_product_pixel_count || 0).toLocaleString()} outside-product pixels.${noValidMaskedSamples ? ' HH/HV values are withheld because this scene has no valid masked samples.' : ''}`
      : 'No matching valid-sample mask is installed for this acquisition; HH/HV values are unfiltered context only.';
    output.innerHTML = `<strong>${escapeHTML(acquired)} Bangladesh time</strong><br>${escapeHTML(qualityText)}<br>${layers.map(displayTerm).join('<br>')}<br><small>${escapeHTML(timing)}</small><br><span>${escapeHTML(result.scope || '')} Single-date context only; not fused into screening classifications.</span>`;
  } catch (error) { if (requestId === nisarContextRequestId) output.textContent = error.message; }
}

async function searchNisarScenes(event) {
  event.preventDefault();
  const button = $('#nisar-search-button');
  const output = $('#nisar-search-results');
  const start = $('#nisar-start').value;
  const end = $('#nisar-end').value;
  if (!start || !end || start > end) { output.textContent = 'Choose a valid date range.'; return; }
  button.disabled = true;
  output.textContent = 'Searching NASA CMR for NISAR GCOV scenes…';
  try {
    const params = new URLSearchParams({ region_id: activeSiteId, start, end, limit: '40' });
    const response = await fetch(`/api/v1/nisar/scenes?${params}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'NISAR scene search failed.');
    if (!result.scenes.length) { output.textContent = `No GCOV scenes intersect this pilot AOI for ${start} through ${end}.`; return; }
    output.innerHTML = `<p>${result.scenes.length} granule(s) found. ${escapeHTML(result.notice)}</p>${result.scenes.map(scene => {
      const href = String(scene.earthdata_search_url || 'https://search.earthdata.nasa.gov/search?q=NISAR_L2_GCOV_PROVISIONAL_V1');
      const safeHref = href.startsWith('https://search.earthdata.nasa.gov/') ? href : 'https://search.earthdata.nasa.gov/search?q=NISAR_L2_GCOV_PROVISIONAL_V1';
      const date = dhakaIsoDate(scene.start_datetime, 'Date unavailable');
      const size = scene.size_mb == null ? 'size unavailable' : `${Number(scene.size_mb).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`;
      const bbox = Array.isArray(scene.bbox) && scene.bbox.length === 4 && scene.bbox.every(Number.isFinite)
        ? `CMR envelope W ${scene.bbox[0].toFixed(2)}°, S ${scene.bbox[1].toFixed(2)}°, E ${scene.bbox[2].toFixed(2)}°, N ${scene.bbox[3].toFixed(2)}° · ${scene.footprint_source || 'CMR bounds'}`
        : 'Footprint bounds unavailable from API response';
      const maskOnly = $('#nisar-mask-only').checked;
      const extractButton = nisarExtractionAvailable
        ? `<button class="outline-button nisar-extract-button" type="button" data-nisar-granule="${escapeHTML(scene.name)}" data-nisar-region="${escapeHTML(activeSiteId)}" data-nisar-mask-only="${maskOnly}">${maskOnly ? 'Request valid-sample mask only' : 'Extract HH/HV full-scene layers'}</button>`
        : '<button class="outline-button nisar-extract-button" type="button" disabled title="Configure a local Earthdata Login before downloading.">Earthdata Login needed</button>';
      return `<article class="nisar-scene"><strong>${escapeHTML(scene.name)}</strong><span>${escapeHTML(date)} · ${escapeHTML(scene.processing_release)} · ${escapeHTML(size)}</span><small class="nisar-footprint">${escapeHTML(bbox)} · bounds are an envelope, not the exact swath outline</small><a href="${escapeHTML(safeHref)}" target="_blank" rel="noopener noreferrer">Open in Earthdata Search</a>${extractButton}</article>`;
    }).join('')}`;
  } catch (error) { output.textContent = error.message; }
  finally { button.disabled = false; }
}

$('#nisar-mask-only').addEventListener('change', () => {
  const maskOnly = $('#nisar-mask-only').checked;
  $$('.nisar-extract-button', $('#nisar-search-results')).forEach(button => {
    if (button.disabled) return;
    button.dataset.nisarMaskOnly = String(maskOnly);
    button.textContent = maskOnly ? 'Request valid-sample mask only' : 'Extract HH/HV full-scene layers';
  });
});

async function finishNisarDownload(status, regionId, granuleName, sceneCard) {
  const jobStatus = $('#job-status');
  const files = status.result_json?.files || [];
  const maskOnly = status.request_json?.mask_only === true;
  const notice = status.result_json?.notice || (maskOnly
    ? 'GCOV valid-sample mask only for existing HH/HV layers; quality context, not a classification.'
    : 'Full-scene GCOV gamma-zero layers; not yet classified or fused into a paired analysis.');
  const safeFiles = files.filter(file => typeof file.name === 'string' && /^.+\.tiff?$/i.test(file.name)
    && typeof file.download_url === 'string' && file.download_url.startsWith('/api/v1/nisar/files/'));
  const links = safeFiles.map(file => `<a href="${escapeHTML(file.download_url)}">Download ${file.kind === 'approximate_aoi_clip' ? 'AOI clip' : 'full scene'} · ${escapeHTML(file.name)}</a>`).join(' · ');
  if (sceneCard) {
    sceneCard.querySelector('.nisar-output-note')?.remove();
    sceneCard.querySelector('.nisar-output-links')?.remove();
    sceneCard.insertAdjacentHTML('beforeend', `<p class="nisar-output-note">${escapeHTML(notice)}</p>${links ? `<div class="nisar-output-links">${links}</div>` : ''}`);
    const extractButton = sceneCard.querySelector('.nisar-extract-button');
    if (extractButton) { extractButton.textContent = maskOnly ? 'Valid-sample mask ready' : 'Extraction complete'; extractButton.disabled = true; }
    sceneCard.querySelector('.nisar-resume-button')?.remove();
  }
  jobStatus.hidden = false;
  jobStatus.classList.remove('failed');
  jobStatus.textContent = maskOnly ? `NISAR valid-sample mask ready for ${granuleName}.` : `NISAR layers ready for ${granuleName}.`;
  if (regionId === activeSiteId) await loadNisarContext();
  try {
    const providersResponse = await fetch('/api/v1/providers');
    if (providersResponse.ok) renderProviders(await providersResponse.json());
  } catch (statusError) { console.warn('NISAR provider status could not be refreshed.', statusError); }
  setWorkspaceMessage(maskOnly
    ? 'NISAR valid-sample mask and approximate-AOI quality context are ready for review.'
    : 'NISAR full-scene layers and approximate-AOI context clips are ready for review.');
}

function addNisarResumeButton(jobId, regionId, granuleName, sceneCard) {
  if (!sceneCard || sceneCard.querySelector('.nisar-resume-button')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'outline-button nisar-resume-button';
  button.textContent = 'Resume existing NASA download';
  button.addEventListener('click', () => resumeNisarDownload(jobId, regionId, granuleName, sceneCard, button));
  sceneCard.append(button);
}

async function resumeNisarDownload(jobId, regionId, granuleName, sceneCard, button) {
  const jobStatus = $('#job-status');
  button.disabled = true;
  jobStatus.hidden = false;
  jobStatus.classList.remove('failed');
  jobStatus.textContent = 'Resuming downloads from the existing NASA Harmony result…';
  try {
    const response = await fetch(`/api/v1/nisar/jobs/${encodeURIComponent(jobId)}/resume-download`, { method: 'POST' });
    const resumed = await response.json();
    if (!response.ok) throw new Error(resumed.detail || 'Could not resume the existing NASA download.');
    for (let attempt = 0; attempt < 240; attempt++) {
      const statusResponse = await fetch(resumed.status_url);
      const status = await statusResponse.json();
      jobStatus.textContent = `${status.state} · ${status.progress}% · ${status.message}`;
      if (status.state === 'complete') {
        await finishNisarDownload(status, regionId, granuleName, sceneCard);
        return;
      }
      if (status.state === 'failed') throw new Error(status.error || status.message || 'NISAR download resume failed.');
      await new Promise(resolve => window.setTimeout(resolve, 5000));
    }
    throw new Error(`NISAR download is still running. Job ${resumed.job_id} can be checked again later.`);
  } catch (error) {
    jobStatus.classList.add('failed');
    jobStatus.textContent = error.message;
    button.disabled = false;
  }
}

async function extractNisarGranule(granuleName, regionId, button) {
  const output = $('#nisar-search-results');
  const jobStatus = $('#job-status');
  let localJobId = null;
  const maskOnly = button.dataset.nisarMaskOnly === 'true';
  if (!nisarExtractionAvailable) { output.textContent = 'Configure a local Earthdata Login before requesting NASA Harmony downloads.'; return; }
  button.disabled = true;
  const originalLabel = button.textContent;
  button.textContent = maskOnly ? 'Submitting mask-only request…' : 'Submitting to NASA Harmony…';
  jobStatus.hidden = false;
  jobStatus.classList.remove('failed');
  jobStatus.textContent = maskOnly ? 'Creating a NASA Harmony quality-mask job…' : 'Creating a NASA Harmony extraction job…';
  try {
    const response = await fetch('/api/v1/nisar/subsets', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ region_id: regionId, granule_name: granuleName, frequency: 'A', terms: ['HHHH', 'HVHV'], mask_only: maskOnly })
    });
    const queued = await response.json();
    if (!response.ok) throw new Error(queued.detail || 'Could not submit the NISAR extraction request.');
    localJobId = queued.job_id;
    jobStatus.textContent = `${maskOnly ? 'NISAR mask-only request' : 'NISAR extraction'} queued · ${queued.job_id}`;
    for (let attempt = 0; attempt < 240; attempt++) {
      const statusResponse = await fetch(queued.status_url);
      const status = await statusResponse.json();
      jobStatus.textContent = `${status.state} · ${status.progress}% · ${status.message}`;
      if (status.state === 'complete') {
        const card = button.closest('.nisar-scene');
        await finishNisarDownload(status, regionId, granuleName, card);
        return;
      }
      if (status.state === 'failed') throw new Error(status.error || status.message || 'NISAR extraction failed.');
      await new Promise(resolve => window.setTimeout(resolve, 5000));
    }
    throw new Error(`NISAR Harmony is still processing. Job ${queued.job_id} can be checked again later.`);
  } catch (error) {
    jobStatus.classList.add('failed');
    jobStatus.textContent = error.message;
    button.disabled = false;
    button.textContent = originalLabel;
    const remoteJobFailed = /NASA Harmony job (failed|canceled|cancelled|paused)/i.test(error.message || '');
    if (localJobId && !remoteJobFailed) addNisarResumeButton(localJobId, regionId, granuleName, button.closest('.nisar-scene'));
  }
}

async function loadWeather() {
  const output = $('#weather-summary');
  if (!apiMode) return;
  output.textContent = 'Loading weather-model guidance…';
  try {
    const response = await fetch(`/api/v1/weather/${encodeURIComponent(activeSiteId)}`);
    if (!response.ok) throw new Error('Weather guidance is temporarily unavailable.');
    const result = await response.json();
    const current = result.current || {};
    const rainfall = result.next_24h_precipitation_mm;
    const probability = result.next_24h_max_precipitation_probability_percent;
    const modelTime = result.model_updated_at || result.retrieved_at;
    const retrieved = modelTime ? new Date(modelTime).toLocaleString() : 'unknown time';
    const freshness = result.cache_state === 'stale'
      ? `Cached forecast from ${retrieved} · ${escapeHTML(result.cache_age_minutes)} min old.`
      : result.cache_state === 'cached'
        ? `Forecast update ${retrieved} · cached ${escapeHTML(result.cache_age_minutes)} min.`
        : `Forecast update ${retrieved}.`;
    const metNorway = String(result.provider || '').startsWith('MET Norway');
    const attribution = metNorway
      ? `Source: <a href="https://api.met.no/weatherapi/locationforecast/2.0/documentation" target="_blank" rel="noopener noreferrer">MET Norway / ECMWF</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>. Summary adapted by CanalWatchAI.`
      : `Source: <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>.`;
    output.innerHTML = `<strong>${current.temperature_2m ?? '—'}°C</strong> current model temperature<br>Next 24 h rain: ${rainfall == null ? '—' : `${escapeHTML(rainfall)} mm`} · peak precipitation chance: ${probability == null ? '—' : `${escapeHTML(probability)}%`}<br><span>${escapeHTML(result.notice)} ${freshness}</span><br><small>${attribution}</small>`;
  } catch (error) {
    output.textContent = error.message;
    try {
      const providersResponse = await fetch('/api/v1/providers');
      if (providersResponse.ok) renderProviders(await providersResponse.json());
    } catch (statusError) { console.warn('Provider status could not be refreshed.', statusError); }
  }
}

async function loadRiverDischarge() {
  const output = $('#river-discharge-summary');
  if (!output || !apiMode) return;
  if (!['sariakandi', 'kazipur'].includes(activeSiteId)) {
    output.innerHTML = '<small>Not requested for this area. The 0.05° GloFAS model is used here only as broad Jamuna context; it cannot resolve the urban khals or the compact Arial Beel sample.</small>';
    return;
  }
  output.textContent = 'Loading GloFAS discharge context…';
  try {
    const response = await fetch(`/api/v1/reference/river-discharge/${encodeURIComponent(activeSiteId)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : 'GloFAS discharge context is unavailable.');
    const rows = Array.isArray(result.series) ? result.series.slice(0, 7) : [];
const formatFlow = value => value !== null && value !== undefined && Number.isFinite(Number(value)) ? `${Number(value).toLocaleString(undefined, { maximumFractionDigits: 1 })} m³/s` : '—';
    const tableRows = rows.map(row => {
      const central = row.river_discharge_mean ?? row.river_discharge_median ?? row.river_discharge;
      const spread = row.river_discharge_p25 != null && row.river_discharge_p75 != null
        ? `${formatFlow(row.river_discharge_p25)}–${formatFlow(row.river_discharge_p75)}`
        : 'ensemble range unavailable';
      return `<div><strong>${escapeHTML(row.date_utc || '')} UTC</strong> · ${escapeHTML(formatFlow(central))} · ${escapeHTML(spread)}</div>`;
    }).join('') || '<div>No daily values returned.</div>';
    const cell = result.model_cell || {};
    const retrieved = result.retrieved_at ? new Date(result.retrieved_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' }) : 'unknown';
    const freshness = result.cache_state === 'fresh' && Number(result.cache_age_minutes) > 0
      ? ` · cached ${escapeHTML(result.cache_age_minutes)} min`
      : '';
    output.innerHTML = `<strong>${escapeHTML(result.source || 'GloFAS v4 · Open-Meteo')}</strong><br>${tableRows}<small>Model cell ${Number(cell.latitude).toFixed(3)}, ${Number(cell.longitude).toFixed(3)} · about ${escapeHTML(cell.distance_from_requested_point_km ?? '—')} km from pilot center · retrieved ${escapeHTML(retrieved)} BDT${freshness}. ${escapeHTML(result.notice || '')}<br><a href="${escapeHTML(result.attribution_url || 'https://open-meteo.com/') }" target="_blank" rel="noopener noreferrer">Open-Meteo attribution</a> · <a href="${escapeHTML(result.license_url || 'https://open-meteo.com/en/licence')}" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></small>`;
  } catch (error) {
    output.innerHTML = `<strong>GloFAS context unavailable</strong><br><small>${escapeHTML(error.message)} It stays separate from FFWC/BWDB gauge data and official warnings.</small>`;
  }
}

async function loadLiveObservations() {
  if (!apiMode) return;
  try {
    const response = await fetch(`/api/v1/observations?region_id=${encodeURIComponent(activeSiteId)}&limit=50`);
    if (!response.ok) return;
    const items = await response.json();
    const list = $('#observation-list');
    if (!items.length) { list.innerHTML = '<p class="workspace-message">No field reports recorded in this area yet.</p>'; return; }
    list.innerHTML = items.map(item => {
      const reporter = item.reporter || 'Anonymous';
      const initials = reporter.split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase();
      const hasObservationTime = Boolean(item.observed_at);
      const time = new Date(item.observed_at || item.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' });
      const geometry = item.geometry_json;
      const coordinates = geometry?.type === 'Point' ? geometry.coordinates : null;
      const location = coordinates?.length >= 2
        ? `${Number(coordinates[1]).toFixed(5)}, ${Number(coordinates[0]).toFixed(5)}${item.accuracy_m ? ` · GPS ±${Math.round(item.accuracy_m)} m` : ''}`
        : ['Polygon', 'MultiPolygon'].includes(geometry?.type) ? `Mapped area · ${geometry.type}` : 'Location not supplied';
      const reviewActions = observationAdminToken
        ? [['field_verified', 'Field verified'], ['not_verified', 'Not verified'], ['duplicate', 'Duplicate'], ['pending_review', 'Reopen']]
          .filter(([status]) => status !== item.status)
          .map(([status, label]) => `<button type="button" data-review-observation="${escapeHTML(item.id)}" data-review-status="${status}">${label}</button>`).join('')
        : '';
      const reviewControls = reviewActions ? `<div class="observation-review-actions">${reviewActions}</div>` : '';
      const roleLabel = item.validation_role ? ` · ${item.validation_role}` : '';
      const zoneLabel = item.microzone_code
        ? ` · ${item.microzone_code} · ${item.microzone_label || ''} · zone source: ${item.microzone_source || 'operator supplied'}`
        : '';
      return `<div class="observation-item"><div class="obs-avatar green-avatar">${escapeHTML(initials || 'FD')}</div><div class="obs-body"><div class="obs-name-line"><strong>${escapeHTML(reporter)}</strong><span class="verified-label"><i></i> ${escapeHTML(item.status.replaceAll('_', ' '))}</span><time>${escapeHTML(time)} · ${hasObservationTime ? 'observed' : 'reported'}</time></div><p>${escapeHTML(item.note)}</p><div class="obs-location">${escapeHTML(item.category.replaceAll('_', ' '))} · ${escapeHTML(item.source)}${escapeHTML(roleLabel)} · ${escapeHTML(location)}${escapeHTML(zoneLabel)}</div>${reviewControls}</div></div>`;
    }).join('');
  } catch (error) { console.warn('Observation list is unavailable.', error); }
}

async function loadFieldMeasurements() {
  if (!apiMode) return;
  const status = $('#field-measurements-status');
  const list = $('#field-measurement-list');
  const exportLink = $('#download-verified-measurements');
  try {
    const response = await fetch(`/api/v1/measurements?region_id=${encodeURIComponent(activeSiteId)}&limit=100`);
    if (!response.ok) throw new Error(response.status === 404
      ? 'Measurement workflow is unavailable in this running API. Restart the backend to activate it.'
      : 'Could not load field measurements.');
    const items = await response.json();
    exportLink.href = `/api/v1/measurements/geojson?region_id=${encodeURIComponent(activeSiteId)}`;
    exportLink.hidden = false;
    const pendingCount = items.filter(item => item.status === 'pending_review').length;
    status.textContent = items.length
      ? `Loaded ${items.length} recent measurement${items.length === 1 ? '' : 's'} for ${activeSiteId}; ${pendingCount} pending review. Only verified records appear in the export.`
      : `No measurement records are stored for ${activeSiteId}. The export will be empty.`;
    if (!items.length) {
      list.innerHTML = '<p class="workspace-message">No soil or hydrology measurements imported for this area.</p>';
      return;
    }
    list.innerHTML = items.map(item => {
      const time = new Date(item.observed_at).toLocaleString('en-GB', {
        timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short'
      });
      const coordinates = item.geometry_json?.coordinates;
      const location = Array.isArray(coordinates) && coordinates.length >= 2
        ? `${Number(coordinates[1]).toFixed(5)}, ${Number(coordinates[0]).toFixed(5)}`
        : 'Location unavailable';
      const details = [
        item.method,
        item.source,
        item.station_id ? `station ${item.station_id}` : '',
        item.depth_cm != null ? `${item.depth_cm} cm depth` : '',
        item.datum ? `datum ${item.datum}` : '',
        item.duration_minutes != null ? `${item.duration_minutes} min accumulation` : ''
      ].filter(Boolean).map(escapeHTML).join(' · ');
      const reviewActions = observationAdminToken
        ? [['field_verified', 'Field verified'], ['not_verified', 'Not verified'], ['duplicate', 'Duplicate'], ['pending_review', 'Reopen']]
          .filter(([reviewStatus]) => reviewStatus !== item.status)
          .map(([reviewStatus, label]) => `<button type="button" data-review-measurement="${escapeHTML(item.id)}" data-review-status="${reviewStatus}">${label}</button>`).join('')
        : '';
      const reviewControls = reviewActions ? `<div class="observation-review-actions">${reviewActions}</div>` : '';
      return `<article class="observation-item"><div class="obs-body"><div class="obs-name-line"><strong>${escapeHTML(item.measurement_type.replaceAll('_', ' '))}</strong><span class="verified-label"><i></i> ${escapeHTML(item.status.replaceAll('_', ' '))}</span><time>${escapeHTML(time)} BST</time></div><p><strong>${escapeHTML(item.value)} ${escapeHTML(item.unit)}</strong> · ${escapeHTML(location)}</p><div class="obs-location">${details}</div>${reviewControls}</div></article>`;
    }).join('');
  } catch (error) {
    status.textContent = error.message;
    list.innerHTML = '<p class="workspace-message">Measurement records are unavailable from the current local API.</p>';
  }
}

async function loadFieldValidation(analysisId) {
  const output = $('#field-validation-summary');
  output.innerHTML = '<p>Comparing reviewer-verified labels with the saved water screen…</p>';
  try {
    const response = await fetch(`/api/v1/analyses/${encodeURIComponent(analysisId)}/validation?max_time_delta_days=5`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'Field-label comparison is unavailable.');
    const counts = result.counts || {};
    const metrics = result.metrics || {};
    const pointAccuracyCount = Number(counts.point_accuracy_envelope_records || 0);
    const pointCenterCount = Number(counts.point_center_pixel_records || 0);
    const accuracyEnvelopeExcluded = Number(counts.excluded_incomplete_accuracy_support || 0)
      + Number(counts.excluded_spatially_ambiguous_accuracy_support || 0);
    const percent = value => value == null ? 'Not available' : `${(Number(value) * 100).toFixed(1)}%`;
    const status = result.status === 'no_holdout_labels'
      ? 'No field-verified holdout labels are available yet.'
      : result.status === 'no_eligible_labels'
        ? 'No usable holdout labels matched this scene.'
        : result.status === 'single_class_reference_subset'
          ? 'Only one holdout reference class is represented; some metrics are unavailable.'
          : 'Metrics below use only the saved water screen and the designated holdout set.';
    const optical = latestLiveAnalysis?.id === analysisId && latestLiveAnalysis?.result?.after?.collection !== 'sentinel-1-rtc';
    const calibrationControl = optical
      ? observationAdminToken
        ? `<div class="calibration-actions"><button class="outline-button" type="button" data-calibrate-mndwi="${escapeHTML(analysisId)}">Propose MNDWI threshold from calibration labels</button><span data-calibration-result aria-live="polite"></span></div>`
        : '<small>Enable reviewer actions to propose an MNDWI threshold from calibration labels.</small>'
      : '';
    output.innerHTML = `<p><strong>${escapeHTML(status)}</strong></p><p>Used ${Number(counts.used || 0)} of ${Number(counts.holdout_records || 0)} holdout records · ${Number(counts.calibration_records || 0)} calibration records kept out of evaluation · ${Number(counts.excluded_spatial_proximity || 0)} nearby holdout labels excluded · within ±${Number(result.max_time_delta_days)} days of ${escapeHTML(dhakaIsoDate(result.comparison_scene_datetime, 'date unavailable'))} Bangladesh time.</p><p>Point support: ${pointAccuracyCount} assessed across reported GPS-accuracy envelopes, ${pointCenterCount} center-pixel samples, ${accuracyEnvelopeExcluded} incomplete or mixed envelopes excluded.</p><ul><li>Accuracy: ${escapeHTML(percent(metrics.accuracy))}</li><li>Water precision / recall: ${escapeHTML(percent(metrics.precision_water))} / ${escapeHTML(percent(metrics.recall_water))}</li><li>Non-water specificity: ${escapeHTML(percent(metrics.specificity_non_water))}</li><li>Balanced accuracy: ${escapeHTML(percent(metrics.balanced_accuracy))}</li></ul><small>${escapeHTML(result.scope || '')}</small>${calibrationControl}`;
  } catch (error) {
    output.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
  }
}

$('#field-validation-summary').addEventListener('click', async event => {
  const button = event.target.closest('[data-calibrate-mndwi]');
  if (!button) return;
  const analysisId = button.dataset.calibrateMndwi;
  const resultNode = button.parentElement.querySelector('[data-calibration-result]');
  if (!observationAdminToken) {
    resultNode.textContent = 'Enable reviewer actions with the local API_ADMIN_TOKEN first.';
    return;
  }
  button.disabled = true;
  resultNode.textContent = 'Using calibration-role labels to propose a threshold…';
  try {
    const response = await fetch(`/api/v1/analyses/${encodeURIComponent(analysisId)}/calibration/mndwi`, {
      method: 'POST', headers: { 'X-API-Admin-Token': observationAdminToken }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || 'Could not build a calibration proposal.');
    if (result.candidate_threshold != null) {
      $('#mndwi-water-threshold').value = String(result.candidate_threshold);
      const thresholdCounts = result.best_calibration_metrics?.counts || {};
      const usedCount = Number(thresholdCounts.used ?? result.counts?.used ?? 0);
      const ambiguousCount = Number(thresholdCounts.ambiguous_support_records || 0);
      resultNode.innerHTML = `Candidate ${Number(result.candidate_threshold).toFixed(3)} from ${usedCount} spatially unambiguous calibration labels${ambiguousCount ? `; ${ambiguousCount} labels were ambiguous at this threshold` : ''}. It is filled as a per-analysis override; run the scene pair again, then evaluate the predesignated holdout once. ${result.artifact_url ? `<a href="${escapeHTML(result.artifact_url)}">Download proposal JSON</a>` : ''}`;
    } else {
      resultNode.textContent = `${result.status}: ${result.notice} Used ${Number(result.counts?.used || 0)} eligible calibration labels.`;
    }
  } catch (error) {
    resultNode.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

function eventPreview(scene, titleId, imageId, captionId, phase, missingLabel) {
  const title = $(`#${titleId}`);
  const image = $(`#${imageId}`);
  const caption = $(`#${captionId}`);
  image.hidden = true;
  image.removeAttribute('src');
  if (!scene?.id || scene.collection === 'sentinel-1-rtc') {
    title.textContent = phase;
    caption.textContent = missingLabel;
    return;
  }
  const sensor = scene.collection?.startsWith('landsat') ? 'Landsat' : 'Sentinel-2';
  const date = dhakaIsoDate(scene.datetime, 'Unknown date');
  title.textContent = `${phase} · ${sensor}`;
  caption.textContent = `${date} · loading catalog quicklook…`;
  image.alt = `${phase} ${sensor} catalog quicklook for ${date}`;
  image.onload = () => {
    image.hidden = false;
    caption.textContent = `${date} · provider-rendered quicklook`;
  };
  image.onerror = () => {
    image.hidden = true;
    caption.textContent = `${date} · preview unavailable from this catalog item`;
  };
  image.src = `/api/v1/scenes/${encodeURIComponent(scene.collection)}/${encodeURIComponent(scene.id)}/preview`;
}

function renderEventSpectralHistory(history) {
  const chart = $('#event-spectral-chart');
  const caption = $('#event-spectral-caption');
  if (!chart || !caption || !history || !Array.isArray(history.points)) return;
  currentEventSpectralHistory = history;
  chart.innerHTML = spectralHistoryChart(history, 'candidate-feature');
  chart.setAttribute('aria-label', 'Monthly Sentinel-2 spectral samples within the selected candidate polygon');
  const area = Number(history.feature_area_m2);
  const areaText = Number.isFinite(area) ? ` · candidate polygon ${area.toLocaleString(undefined, { maximumFractionDigits: 1 })} m²` : '';
  const chartable = Number(history.months_with_50_percent_coverage || 0);
  caption.textContent = `${history.period_start || 'start unavailable'} to ${history.period_end || 'end unavailable'} · candidate feature ${Number(history.feature_index) + 1}${areaText} · ${chartable}/${Number(history.months_requested || history.points.length)} months have ≥3 valid pixels and ≥50% feature coverage. ${history.notice || ''}`;
  $('#event-spectral-aoi').hidden = false;
  const reportLink = $('#event-spectral-report');
  const featureIndex = Number(history.feature_index);
  if (reportLink && history.analysis_id && Number.isInteger(featureIndex) && featureIndex >= 0) {
    reportLink.href = `/api/v1/analyses/${encodeURIComponent(history.analysis_id)}/report.pdf?feature_index=${encodeURIComponent(featureIndex)}`;
    reportLink.hidden = false;
  }
}

function updateEventSpectralPanel() {
  const chart = $('#event-spectral-chart');
  const caption = $('#event-spectral-caption');
  const aoiButton = $('#event-spectral-aoi');
  const reportLink = $('#event-spectral-report');
  if (!chart || !caption) return;
  if (!latestLiveAnalysis || latestLiveAnalysis.regionId !== activeSiteId) {
    chart.innerHTML = '';
    caption.textContent = 'No current candidate event is selected.';
    if (aoiButton) aoiButton.hidden = true;
    if (reportLink) reportLink.hidden = true;
    return;
  }
  if (currentEventSpectralHistory?.analysis_id === latestLiveAnalysis.id) {
    renderEventSpectralHistory(currentEventSpectralHistory);
    return;
  }
  if (aoiButton) aoiButton.hidden = true;
  if (reportLink) reportLink.hidden = true;
  const history = currentSpectralHistory;
  if (!history || history.region_id !== activeSiteId || !Array.isArray(history.points)) {
    chart.innerHTML = '';
    caption.textContent = 'Build or load this pilot’s 24-month optical history, then select a water-to-land candidate polygon on the map to compute its feature-level spectral sample.';
    return;
  }
  chart.innerHTML = spectralHistoryChart(history, 'AOI');
  chart.setAttribute('aria-label', 'Monthly Sentinel-2 area-average spectral indices');
  caption.textContent = `${history.period_start} to ${history.period_end} · ${Number(history.months_with_50_percent_coverage || 0)} months meet the 50% coverage rule · AOI-average. Select a candidate polygon on the map for feature-level samples.`;
}

async function pollFeatureSpectralHistory(jobId, requestId, analysisId) {
  for (let attempt = 0; attempt < 900; attempt++) {
    const response = await fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`);
    const job = await response.json();
    if (!response.ok) throw new Error(job.detail || 'Could not read the candidate spectral-history job.');
    if (requestId !== eventSpectralHistoryRequestId || latestLiveAnalysis?.id !== analysisId) return;
    if (job.state === 'complete') {
      renderEventSpectralHistory(job.result_json);
      return;
    }
    if (job.state === 'failed') throw new Error(job.error || job.message || 'Candidate spectral history failed.');
    $('#event-spectral-caption').textContent = `${job.progress || 0}% · ${job.message || 'Processing saved monthly scenes for the selected candidate…'}`;
    await new Promise(resolve => window.setTimeout(resolve, 1000));
  }
  throw new Error(`Candidate spectral history is still running. Job ${jobId} can be checked again.`);
}

async function loadFeatureSpectralHistory(analysisId, featureIndex) {
  const chart = $('#event-spectral-chart');
  const caption = $('#event-spectral-caption');
  if (!latestLiveAnalysis || latestLiveAnalysis.id !== analysisId || latestLiveAnalysis.regionId !== activeSiteId) {
    $('#event-spectral-report').hidden = true;
    caption.textContent = 'The selected map candidate belongs to a different saved analysis; reload that review before sampling it.';
    return;
  }
  const requestId = ++eventSpectralHistoryRequestId;
  currentEventSpectralHistory = null;
  $('#event-spectral-aoi').hidden = true;
  $('#event-spectral-report').hidden = true;
  chart.innerHTML = '';
  caption.textContent = `Preparing the 24-month Sentinel-2 sample for candidate ${featureIndex + 1}…`;
  try {
    const response = await fetch(`/api/v1/analyses/${encodeURIComponent(analysisId)}/feature-spectral-history`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feature_index: featureIndex })
    });
    const queued = await response.json();
    if (!response.ok) throw new Error(queued.detail || 'Could not start candidate spectral history.');
    if (requestId !== eventSpectralHistoryRequestId) return;
    if (queued.state === 'complete' && queued.result) {
      renderEventSpectralHistory(queued.result);
      return;
    }
    await pollFeatureSpectralHistory(queued.job_id, requestId, analysisId);
  } catch (error) {
    if (requestId === eventSpectralHistoryRequestId && latestLiveAnalysis?.id === analysisId) {
      chart.innerHTML = '';
      $('#event-spectral-report').hidden = true;
      caption.textContent = error.message;
    }
  }
}

document.addEventListener('click', event => {
  const button = event.target.closest?.('.feature-history-trigger');
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  const index = Number(button.dataset.eventFeatureIndex);
  if (Number.isInteger(index) && index >= 0) {
    loadFeatureSpectralHistory(button.dataset.eventAnalysisId, index);
  }
});

$('#event-spectral-aoi').addEventListener('click', () => {
  currentEventSpectralHistory = null;
  updateEventSpectralPanel();
});

function renderEventInspector(result) {
  const inspector = $('#event-inspector');
  if (!inspector) return;
  inspector.hidden = false;
  const beforeDate = dhakaIsoDate(result.before?.datetime, 'unknown reference date');
  const afterDate = dhakaIsoDate(result.after?.datetime, 'unknown comparison date');
  $('#event-review-window').textContent = `Transition timing is bracketed by ${beforeDate} and ${afterDate} (Bangladesh time); the images do not identify an exact fill date.`;
  const beforeOptical = result.before?.collection !== 'sentinel-1-rtc' ? result.before : null;
  const afterOptical = result.after?.collection !== 'sentinel-1-rtc' ? result.after : null;
  eventPreview(beforeOptical, 'event-baseline-title', 'event-baseline-preview', 'event-baseline-caption',
    'Historic optical baseline', 'No optical baseline is available for this screen.');
  eventPreview(afterOptical, 'event-current-title', 'event-current-preview', 'event-current-caption',
    'Current optical scene', 'No optical comparison is available for this screen.');
  const radar = result.radar_scenes?.comparison
    || (result.after?.collection === 'sentinel-1-rtc' ? result.after : null);
  if (radar) {
    const title = $('#event-radar-title');
    const image = $('#event-radar-preview');
    const caption = $('#event-radar-caption');
    const date = dhakaIsoDate(radar.datetime, 'Unknown date');
    title.textContent = 'Sentinel-1 radar backscatter · comparison';
    caption.textContent = `${date} · loading provider-rendered quicklook…`;
    image.hidden = true;
    image.alt = `Sentinel-1 radar comparison quicklook for ${date}`;
    image.onload = () => { image.hidden = false; caption.textContent = `${date} · uncalibrated catalog preview`; };
    image.onerror = () => { image.hidden = true; caption.textContent = `${date} · radar preview unavailable`; };
    image.src = `/api/v1/scenes/${encodeURIComponent(radar.collection)}/${encodeURIComponent(radar.id)}/preview`;
  } else {
    $('#event-radar-title').textContent = 'Sentinel-1 radar backscatter';
    $('#event-radar-preview').hidden = true;
    $('#event-radar-preview').removeAttribute('src');
    $('#event-radar-caption').textContent = 'No date-matched Sentinel-1 comparison was used for this analysis.';
  }
  const nisarCaption = $('#event-nisar-caption');
  const nisarDiagnostic = result.nisar_diagnostic || {};
  const nisarAlignment = nisarDiagnostic.temporal_alignment || {};
  if (nisarDiagnostic.status === 'time_matched_context_only') {
    const candidate = nisarDiagnostic.candidate_medians?.hh_hv_contrast_median_db;
    const other = nisarDiagnostic.other_valid_medians?.hh_hv_contrast_median_db;
    const delta = nisarDiagnostic.candidate_minus_other_hh_hv_contrast_db;
    const formatDb = value => value == null || !Number.isFinite(Number(value)) ? 'unavailable' : `${Number(value).toFixed(3)} dB`;
    const resolution = (nisarDiagnostic.source_resolution_m || []).map(value => `${Number(value).toFixed(0)} m`).join(' × ') || 'native NISAR resolution';
    nisarCaption.textContent = `NISAR acquisition ${dhakaIsoDate(nisarAlignment.acquisition_datetime_utc, 'date unavailable')} · ${nisarAlignment.absolute_difference_days} days from comparison scene · ${resolution}. Median HH/HV contrast: candidate cells ${formatDb(candidate)}, other valid cells ${formatDb(other)}, difference ${formatDb(delta)}; ${Number(nisarDiagnostic.candidate_pixel_count || 0)} native NISAR candidate cells. Descriptive single-date context only; it does not change the screen.`;
  } else if (nisarDiagnostic.status === 'outside_time_window') {
    nisarCaption.textContent = `Nearest HH/HV pair is ${nisarAlignment.absolute_difference_days} days from the comparison scene, outside the five-day window. It was not compared with the candidate mask.`;
  } else {
    nisarCaption.textContent = nisarDiagnostic.reason || 'No complete, time-matched NISAR HH/HV pair is available for this screen.';
  }
  updateEventSpectralPanel();
}

function renderAnalysis(result, id) {
  selectedAnalysisId = id;
  latestLiveAnalysis = { id, result, regionId: activeSiteId };
  const historySelect = $('#analysis-history-select');
  if ([...historySelect.options].some(option => option.value === id)) historySelect.value = id;
  $('#risk-status').textContent = 'Preliminary paired-scene result';
  $('#export-geojson').disabled = false;
  $('#download-dossier').disabled = false;
  $('#download-dossier-label').textContent = 'Download review PDF';
  updateDossierPreview();
  const metrics = result.metrics || {};
  const area = key => {
    const value = metrics[key];
    if (value?.area_hectares == null) return '—';
    const areaM2 = Number(value.area_m2 ?? Number(value.area_hectares) * 10000);
    const decimals = Number(value.area_decimal_estimate ?? areaM2 / 40.47);
    const katha = Number(value.area_katha_estimate ?? areaM2 / 66.9);
    return `${Number(value.area_hectares).toLocaleString(undefined, { maximumFractionDigits: 4 })} ha · ${decimals.toLocaleString(undefined, { maximumFractionDigits: 1 })} decimal · ${katha.toLocaleString(undefined, { maximumFractionDigits: 1 })} katha (est.)`;
  };
  const coverage = result.data_quality?.area_coverage_percent;
  const coverageLabel = result.after?.collection === 'sentinel-1-rtc' ? 'Valid radar overlap' : 'Valid optical overlap';
  const items = [
    ['Water to land screen', area('water_to_land_change'), 'Candidate transition area'],
    ['New water extent', area('new_water_extent'), 'Candidate transition area'],
    ['Possible vegetation / sediment', area('possible_vegetation_blockage'), 'Heuristic class; field check'],
    ['Possible bare / built change', area('possible_bare_or_built_fill'), 'Heuristic class; field check'],
    ['High-VV structure proxy', area('possible_high_vv_structure_backscatter_change'), 'Sentinel-1 backscatter change; not proof of construction'],
    [coverageLabel, coverage == null ? 'N/A' : `${coverage}%`, 'Coverage, not confidence'],
    ['Reference acquisition', dhakaIsoDate(result.before?.datetime, '—'), result.before?.collection || ''],
    ['Comparison acquisition', dhakaIsoDate(result.after?.datetime, '—'), result.after?.collection || ''],
    ['SAR water screen', metrics.sar_after_mean_vv_db == null ? 'Not included' : `${metrics.sar_after_mean_vv_db} dB VV`, result.fusion?.sar_backscatter_interpretation || ''],
    ['Water-class rule', result.fusion?.classification_rule || 'Classification rule not available', 'Uncalibrated screening rule; not a probability']
  ];
  if (metrics.subpixel_water_equivalent_area_loss) {
    items.splice(2, 0, ['NIR/SWIR water-equivalent decline', area('subpixel_water_equivalent_area_loss'), 'Two-endmember estimate; not a sub-10 m boundary']);
    items.splice(3, 0, ['NDBI-supported fractional decline', area('subpixel_ndbi_supported_water_equivalent_area_loss'), `NDBI change mean ${metrics.subpixel_ndbi_change_mean ?? 'N/A'}; screening cue only`]);
    const sarSupported = metrics.subpixel_sar_structure_supported_water_equivalent_area_loss;
    if (sarSupported) items.splice(4, 0, ['SAR-structure-supported fractional decline', area('subpixel_sar_structure_supported_water_equivalent_area_loss'), 'Requires new high-VV/VH contrast; not proof of double bounce']);
  }
  if (metrics.sar_after_sdwi_mean != null) {
    items.push(['Sentinel-1 SDWI mean', metrics.sar_after_sdwi_mean, 'ln(10 × VV × VH) − 8; diagnostic only, no calibrated threshold']);
    items.push(['SAR speckle filter', result.radar_preprocessing?.speckle_filter === 'lee_sigma' ? `Lee Sigma ${result.radar_preprocessing.window_size_pixels}×${result.radar_preprocessing.window_size_pixels} px` : 'None', result.radar_preprocessing?.notice || '']);
  }
  if (result.after?.collection !== 'sentinel-1-rtc' && result.data_quality?.radar_valid_overlap_percent != null) {
    items.splice(5, 0, ['Radar valid overlap', `${result.data_quality.radar_valid_overlap_percent}%`, 'SAR coverage, not confidence']);
  }
  const historical = result.historical_surface_water_context || {};
  items.push(['JRC mean water occurrence', historical.occurrence?.mean == null ? 'Not available' : `${historical.occurrence.mean}%`, '1984–2024 historical baseline; contextual only']);
  const lostPermanent = historical.transitions_1984_2024?.classes?.find(item => item.code === 3);
  items.push(['JRC lost-permanent transition', lostPermanent ? `${lostPermanent.percent_of_categorized_pixels}%` : 'Not available', '1984–2024 class share; not a recent change signal']);
  $('#live-result-title').textContent = `Paired-scene review · ${dhakaIsoDate(result.after?.datetime, 'date unavailable')}`;
  $('#live-result-note').textContent = `${result.status.replaceAll('_', ' ')} · ${new Date(result.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })}`;
  $('#live-metrics').innerHTML = items.map(([label, value, detail]) => `<div class="live-metric"><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong><small>${escapeHTML(detail)}</small></div>`).join('');
  $('#live-limitations').innerHTML = (result.limitations || []).map(text => `<p>${escapeHTML(text)}</p>`).join('')
    + `<p>Prediction: ${escapeHTML(result.prediction?.reason || 'Not available.')}</p><p>Crop advice: ${escapeHTML(result.crop_advisory?.reason || 'Not available.')}</p><p>Legal status: ${escapeHTML(result.legal_evidence?.reason || 'Not available.')}</p>`;
  $('#live-results').hidden = false;
  renderEventInspector(result);
  $('#download-live-report').href = `/api/v1/analyses/${id}/report.pdf`;
  $('#download-live-raster').href = `/api/v1/analyses/${id}/raster`;
  $('#download-live-bundle').href = `/api/v1/analyses/${id}/review-bundle.zip`;
  loadFieldValidation(id);
  $('#dossier-size').textContent = `${area('water_to_land_change')} preliminary water-to-land screen`;
  $('#retreat-rate').textContent = `${area('water_to_land_change')} preliminary area change (not a retreat speed)`;
  updateMapChangeBanner();
  updateLiveRegion();
  if (apiMode) loadNisarContext();
}

async function refreshLatestAnalysis(preferredId = null) {
  if (!apiMode) return;
  const requestedRegionId = activeSiteId;
  try {
    const response = await fetch(`/api/v1/analyses?region_id=${encodeURIComponent(requestedRegionId)}&limit=200&summary_only=true`);
    if (!response.ok) return;
    const items = await response.json();
    if (requestedRegionId !== activeSiteId) return;
    liveAnalysisItems = Array.isArray(items) ? items : [];
    const latest = latestByAcquisition(liveAnalysisItems);
    if (!latest) {
      selectedAnalysisId = null;
      latestLiveAnalysis = null;
      const historySelect = $('#analysis-history-select');
      historySelect.replaceChildren(new Option('No saved reviews for this pilot yet', ''));
      historySelect.disabled = true;
      $('#live-results').hidden = true;
      $('#event-inspector').hidden = true;
      $('#export-geojson').disabled = true;
      $('#download-dossier').disabled = true;
      $('#download-dossier-label').textContent = 'Run a screen to prepare a report';
      updateDossierPreview();
      return;
    }
    const selected = liveAnalysisItems.find(item => item.id === preferredId)
      || liveAnalysisItems.find(item => item.id === selectedAnalysisId)
      || latest;
    const historySelect = $('#analysis-history-select');
    historySelect.replaceChildren();
    const ordered = [...liveAnalysisItems].sort((a, b) => analysisAcquisitionTime(b) - analysisAcquisitionTime(a));
    ordered.forEach(item => {
      const result = item.result || {};
      const afterDate = dhakaIsoDate(item.after_datetime || result.after?.datetime, 'date unavailable');
      const sensor = item.after_collection || result.after?.collection || result.after?.sensor || 'scene';
      historySelect.add(new Option(`${afterDate} · ${sensor} · ${String(item.id).slice(0, 8)}`, item.id));
    });
    historySelect.disabled = false;
    historySelect.value = selected.id;
    syncLiveTimeline(ordered, selected.id);
    await showSavedAnalysis(selected, requestedRegionId);
  } catch (error) { console.warn('Latest analysis could not be loaded.', error); }
}

async function showSavedAnalysis(item, requestedRegionId = activeSiteId) {
  const priorId = selectedAnalysisId;
  selectedAnalysisId = item.id;
  const historySelect = $('#analysis-history-select');
  historySelect.value = item.id;
  historySelect.disabled = true;
  try {
    const response = await fetch(`/api/v1/analyses/${encodeURIComponent(item.id)}`);
    if (!response.ok) throw new Error(`Saved analysis could not be loaded (${response.status}).`);
    const record = await response.json();
    if (requestedRegionId !== activeSiteId || selectedAnalysisId !== item.id || record.region_id !== requestedRegionId) return;
    const option = [...historySelect.options].find(candidate => candidate.value === item.id);
    if (option) {
      const result = record.result || {};
      const afterDate = dhakaIsoDate(result.after?.datetime, 'date unavailable');
      const sensor = result.after?.collection || result.after?.sensor || 'scene';
      const nisar = result.nisar_diagnostic?.status === 'time_matched_context_only' ? ' · NISAR context' : '';
      option.textContent = `${afterDate} · ${sensor}${nisar} · ${String(item.id).slice(0, 8)}`;
    }
    renderAnalysis(record.result, record.id);
    syncLiveTimelineSelection(item.id);
  } catch (error) {
    if (requestedRegionId === activeSiteId && selectedAnalysisId === item.id) {
      selectedAnalysisId = priorId;
      historySelect.value = priorId || '';
    }
    console.warn('Saved analysis detail could not be loaded.', error);
  } finally {
    if (requestedRegionId === activeSiteId) historySelect.disabled = false;
  }
}

$('#analysis-history-select').addEventListener('change', async event => {
  const selected = liveAnalysisItems.find(item => item.id === event.currentTarget.value);
  if (!selected || selected.region_id !== activeSiteId) return;
  await showSavedAnalysis(selected, activeSiteId);
});

function fillSceneSelect(select, items, selectedIndex) {
  select.replaceChildren();
  items.forEach(scene => {
    const option = document.createElement('option');
    option.value = scene.id;
    if (scene.datetime) option.dataset.datetime = scene.datetime;
    option.textContent = `${dhakaIsoDate(scene.datetime, 'Unknown date')} · ${scene.platform || scene.sensor}${scene.cloud_cover == null ? '' : ` · ${Math.round(scene.cloud_cover)}% cloud`}`;
    select.append(option);
  });
  if (items[selectedIndex]) select.value = items[selectedIndex].id;
}

function updateSwipePosition() {
  const range = $('#scene-swipe-range');
  const stage = $('#scene-swipe-stage');
  const value = Number(range.value);
  stage.style.setProperty('--wipe', `${value}%`);
  $('#scene-swipe-value').value = `${value}%`;
  $('#scene-swipe-value').textContent = `${value}%`;
}

$('#scene-swipe-range').addEventListener('input', updateSwipePosition);
updateSwipePosition();

function updateScenePreviews() {
  const before = liveSceneItems.find(item => item.id === $('#before-scene').value);
  const after = liveSceneItems.find(item => item.id === $('#after-scene').value);
  const radarBefore = liveRadarItems.find(item => item.id === $('#before-radar').value);
  const radarAfter = liveRadarItems.find(item => item.id === $('#after-radar').value);
  const showPreview = (scene, image, caption, emptyLabel) => {
    if (!scene) {
      image.hidden = true;
      image.removeAttribute('src');
      caption.textContent = emptyLabel;
      return;
    }
    const date = dhakaIsoDate(scene.datetime, 'Unknown date');
    caption.textContent = `${date} · ${scene.sensor} · ${scene.preview_available ? 'catalog quicklook' : 'quicklook unavailable'}`;
    image.alt = `${scene.sensor} catalog quicklook for ${date}`;
    image.hidden = !scene.preview_available;
    image.onerror = () => {
      image.hidden = true;
      caption.textContent = `${date} · preview unavailable from this catalog item`;
    };
    if (scene.preview_available) image.src = `/api/v1/scenes/${encodeURIComponent(scene.collection)}/${encodeURIComponent(scene.id)}/preview`;
    else image.removeAttribute('src');
  };
  showPreview(before, $('#before-preview'), $('#before-preview-fallback-caption'), 'No reference scene selected.');
  showPreview(after, $('#after-preview'), $('#after-preview-fallback-caption'), 'No comparison scene selected.');
  const previewCaption = scene => scene
    ? `${dhakaIsoDate(scene.datetime, 'Unknown date')} · ${scene.sensor} · ${scene.preview_available ? 'catalog quicklook' : 'quicklook unavailable'}`
    : 'No scene selected.';
  $('#before-preview-caption').textContent = previewCaption(before);
  $('#after-preview-caption').textContent = previewCaption(after);
  $('#before-preview-title').textContent = before ? `Earlier reference · ${before.sensor}` : 'Earlier reference scene';
  $('#after-preview-title').textContent = after ? `Later comparison · ${after.sensor}` : 'Later comparison scene';
  $('#before-preview-fallback-title').textContent = before ? `Earlier reference · ${before.sensor}` : 'Earlier reference scene';
  $('#after-preview-fallback-title').textContent = after ? `Later comparison · ${after.sensor}` : 'Later comparison scene';

  const swipe = $('#scene-swipe-compare');
  const opticalPair = $('#scene-optical-preview-pair');
  const swipeBefore = $('#scene-swipe-before');
  const swipeAfter = $('#scene-swipe-after');
  const s2Tile = scene => scene?.collection === 'sentinel-2-l2a'
    ? scene.id.match(/(?:^|_)(T\d{2}[A-Z]{3})(?:_|$)/i)?.[1]?.toUpperCase() || null
    : null;
  const bboxOverlapRatio = (left, right) => {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length < 4 || right.length < 4
      || ![...left.slice(0, 4), ...right.slice(0, 4)].every(Number.isFinite)) return 0;
    const overlapWidth = Math.max(0, Math.min(left[2], right[2]) - Math.max(left[0], right[0]));
    const overlapHeight = Math.max(0, Math.min(left[3], right[3]) - Math.max(left[1], right[1]));
    const leftArea = Math.max(0, left[2] - left[0]) * Math.max(0, left[3] - left[1]);
    const rightArea = Math.max(0, right[2] - right[0]) * Math.max(0, right[3] - right[1]);
    return overlapWidth * overlapHeight / Math.max(Number.EPSILON, Math.min(leftArea, rightArea));
  };
  const tileBefore = s2Tile(before);
  const tileAfter = s2Tile(after);
  const previewGridAligned = Boolean(tileBefore && tileAfter && tileBefore === tileAfter
    && bboxOverlapRatio(before.bbox, after.bbox) >= 0.98);
  const canSwipe = Boolean(before && after && before.id !== after.id
    && before.collection === after.collection && previewGridAligned && before.preview_available && after.preview_available);
  swipe.hidden = true;
  opticalPair.hidden = false;
  if (canSwipe) {
    const beforeDate = dhakaIsoDate(before.datetime, 'Unknown date');
    const afterDate = dhakaIsoDate(after.datetime, 'Unknown date');
    swipeBefore.alt = `Earlier ${before.sensor} catalog quicklook for ${beforeDate}`;
    swipeAfter.alt = `Later ${after.sensor} catalog quicklook for ${afterDate}`;
    $('#scene-swipe-before-label').textContent = `Earlier · ${beforeDate}`;
    $('#scene-swipe-after-label').textContent = `Later · ${afterDate}`;
    const previewUrl = scene => `/api/v1/scenes/${encodeURIComponent(scene.collection)}/${encodeURIComponent(scene.id)}/preview`;
    const revealSwipeWhenReady = () => {
      if (!swipeBefore.complete || !swipeAfter.complete) return;
      const ready = swipeBefore.naturalWidth > 0 && swipeAfter.naturalWidth > 0;
      swipe.hidden = !ready;
      opticalPair.hidden = ready;
    };
    swipeBefore.onload = revealSwipeWhenReady;
    swipeAfter.onload = revealSwipeWhenReady;
    swipeBefore.onerror = revealSwipeWhenReady;
    swipeAfter.onerror = revealSwipeWhenReady;
    swipeBefore.removeAttribute('src');
    swipeAfter.removeAttribute('src');
    swipeBefore.src = previewUrl(before);
    swipeAfter.src = previewUrl(after);
    $('#scene-swipe-range').value = '50';
    updateSwipePosition();
    revealSwipeWhenReady();
  } else {
    swipeBefore.removeAttribute('src');
    swipeAfter.removeAttribute('src');
  }

  const hasRadarPair = $('#scene-collection').value !== 'sentinel-1' && radarBefore && radarAfter;
  const radarOnlySearch = $('#scene-collection').value === 'sentinel-1';
  $('#before-radar-preview-figure').hidden = !hasRadarPair;
  $('#after-radar-preview-figure').hidden = !hasRadarPair;
  showPreview(hasRadarPair ? radarBefore : null, $('#before-radar-preview'), $('#before-radar-preview-caption'),
    'No date-matched radar reference scene.');
  showPreview(hasRadarPair ? radarAfter : null, $('#after-radar-preview'), $('#after-radar-preview-caption'),
    'No date-matched radar comparison scene.');
  const note = $('#scene-preview-note');
  note.hidden = !(before || after);
  note.textContent = canSwipe && hasRadarPair
    ? 'Swipe between selected Sentinel-2 quicklooks from the same MGRS tile; the closest date-matched Sentinel-1 previews are below. These are provider-rendered previews, not analysis rasters; the radar views are not calibrated visualizations.'
    : canSwipe
      ? 'Swipe between selected Sentinel-2 quicklooks from the same MGRS tile. They support visual scene review only; they are not analysis rasters or calibrated measurements.'
      : before && after && !previewGridAligned
        ? 'Swipe comparison is limited to Sentinel-2 scenes from a matching MGRS tile and footprint; this pair remains in separate previews.'
        : before && after && previewGridAligned
          ? 'The scenes share a Sentinel-2 tile, but provider quicklooks could not be loaded for a swipe. The separate previews remain available.'
      : hasRadarPair
    ? 'Four catalog quicklooks are shown: the selected optical pair and the closest date-matched Sentinel-1 pair. They aid review but are not the analysis rasters or a calibrated SAR visualization.'
    : radarOnlySearch
      ? 'These are provider-rendered Sentinel-1 quicklooks, not the analysis rasters or a calibrated SAR visualization.'
      : 'Catalog quicklooks aid scene selection; they are provider-rendered previews, not the analysis rasters. No date-matched Sentinel-1 pair is selected for this optical scene pair.';
}

async function catalogSearch(collection, start, end, cloud) {
  const query = new URLSearchParams({ region_id: activeSiteId, collection, start, end, limit: '100', max_cloud: String(cloud) });
  const response = await fetch(`/api/v1/scenes?${query}`);
  const result = await response.json();
  if (!response.ok) throw new Error(result.detail || 'Satellite catalog search failed.');
  return result.scenes;
}

function sceneCatalogLabel(scene) {
  const cloud = scene.cloud_cover == null ? 'cloud unavailable' : `${Math.round(Number(scene.cloud_cover))}% cloud`;
  return `${dhakaIsoDate(scene.datetime, 'date unavailable')} · ${scene.platform || scene.sensor || 'sensor unavailable'} · ${cloud}`;
}

function missingScenePairMessage(scenes, start, end, cloudLimit) {
  if (!scenes.length) {
    return `No catalog scenes found from ${start} through ${end} at the selected cloud limit (${cloudLimit}%). Widen the date range or raise the maximum cloud limit.`;
  }
  const dates = new Set(scenes.map(scene => dhakaIsoDate(scene.datetime, '')).filter(Boolean));
  const latest = scenes[0];
  const nextStep = Number(cloudLimit) >= 100
    ? 'Widen the date range to include another acquisition date.'
    : 'Widen the date range or raise the maximum cloud limit to include more scenes.';
  return `Found ${scenes.length} scene(s) across ${dates.size} acquisition date(s), but a pair needs two different dates. Latest candidate: ${sceneCatalogLabel(latest)}. ${nextStep}`;
}

function updateRadarPair() {
  if ($('#scene-collection').value === 'sentinel-1') return;
  if (!liveRadarItems.length) {
    fillSceneSelect($('#before-radar'), [], 0); fillSceneSelect($('#after-radar'), [], 0);
    $('#before-radar').add(new Option('No date-separated pair within five days', ''));
    $('#after-radar').add(new Option('No date-separated pair within five days', ''));
    updateScenePreviews();
    return;
  }
  const before = liveSceneItems.find(item => item.id === $('#before-scene').value);
  const after = liveSceneItems.find(item => item.id === $('#after-scene').value);
  if (!before || !after) { updateScenePreviews(); return; }
  const opticalBeforeTime = Date.parse(before.datetime);
  const opticalAfterTime = Date.parse(after.datetime);
  const maxPairGapMs = 5 * 24 * 60 * 60 * 1000;
  const minRadarSeparationMs = 24 * 60 * 60 * 1000;
  const pairs = [];
  for (const radarBefore of liveRadarItems) {
    const radarBeforeTime = Date.parse(radarBefore.datetime);
    if (!Number.isFinite(radarBeforeTime) || Math.abs(radarBeforeTime - opticalBeforeTime) > maxPairGapMs) continue;
    for (const radarAfter of liveRadarItems) {
      const radarAfterTime = Date.parse(radarAfter.datetime);
      if (radarBefore.id === radarAfter.id || !Number.isFinite(radarAfterTime)
        || radarAfterTime - radarBeforeTime < minRadarSeparationMs
        || Math.abs(radarAfterTime - opticalAfterTime) > maxPairGapMs) continue;
      pairs.push({ radarBefore, radarAfter,
        score: Math.abs(radarBeforeTime - opticalBeforeTime) + Math.abs(radarAfterTime - opticalAfterTime),
        separation: radarAfterTime - radarBeforeTime });
    }
  }
  pairs.sort((a, b) => a.score - b.score || b.separation - a.separation);
  const pair = pairs[0];
  if (pair) {
    fillSceneSelect($('#before-radar'), liveRadarItems, liveRadarItems.findIndex(scene => scene.id === pair.radarBefore.id));
    fillSceneSelect($('#after-radar'), liveRadarItems, liveRadarItems.findIndex(scene => scene.id === pair.radarAfter.id));
  } else {
    fillSceneSelect($('#before-radar'), [], 0); fillSceneSelect($('#after-radar'), [], 0);
    $('#before-radar').add(new Option('No date-separated pair within five days', ''));
    $('#after-radar').add(new Option('No date-separated pair within five days', ''));
  }
  updateScenePreviews();
}

async function searchLiveScenes(event) {
  event.preventDefault();
  const button = $('#scene-search-button');
  button.disabled = true;
  $('#scene-selectors').hidden = true;
  latestLiveAnalysis = null;
  const collection = $('#scene-collection').value;
  const start = $('#scene-start').value;
  const end = $('#scene-end').value;
  const cloud = Number($('#scene-cloud').value || 80);
  liveRadarItems = [];
  setWorkspaceMessage('Searching Planetary Computer STAC catalog…');
  try {
    if (!start || !end || start > end) throw new Error('Choose a valid date range.');
    liveSceneItems = await catalogSearch(collection, start, end, cloud);
    const latestDate = dhakaIsoDate(liveSceneItems[0]?.datetime, '');
    const beforeIndex = liveSceneItems.findIndex(scene => dhakaIsoDate(scene.datetime, '') && dhakaIsoDate(scene.datetime, '') < latestDate);
    if (liveSceneItems.length < 2 || beforeIndex < 0) {
      setWorkspaceMessage(missingScenePairMessage(liveSceneItems, start, end, cloud));
      return;
    }
    fillSceneSelect($('#before-scene'), liveSceneItems, beforeIndex);
    fillSceneSelect($('#after-scene'), liveSceneItems, 0);
    $('#scene-selectors').hidden = false;
    $('#scene-previews').hidden = false;
    updateScenePreviews();
    $$('.optional-radar').forEach(label => { label.hidden = collection === 'sentinel-1'; });
    if (collection !== 'sentinel-1') {
      liveRadarItems = await catalogSearch('sentinel-1', start, end, 100);
      updateRadarPair();
    }
    $('.threshold-override').hidden = collection === 'sentinel-1';
    $('.threshold-override-note').hidden = collection === 'sentinel-1';
    setWorkspaceMessage(`Found ${liveSceneItems.length} candidate scenes. The latest is selected as comparison; choose an earlier reference and inspect the catalog dates.`);
  } catch (error) { setWorkspaceMessage(error.message); }
  finally { button.disabled = false; }
}

async function runLiveAnalysis() {
  const before = liveSceneItems.find(item => item.id === $('#before-scene').value);
  const after = liveSceneItems.find(item => item.id === $('#after-scene').value);
  if (!before || !after) return setWorkspaceMessage('Choose both reference and comparison scenes.');
  const beforeDate = dhakaIsoDate(before.datetime, '');
  const afterDate = dhakaIsoDate(after.datetime, '');
  if (!beforeDate || !afterDate || beforeDate >= afterDate) {
    return setWorkspaceMessage('Choose an earlier reference and a later comparison from different Bangladesh acquisition dates.');
  }
  const payload = { region_id: activeSiteId,
    before: { collection: before.collection, id: before.id }, after: { collection: after.collection, id: after.id } };
  const thresholdInput = $('#mndwi-water-threshold').value.trim();
  if (thresholdInput !== '' && before.collection !== 'sentinel-1-rtc') {
    const threshold = Number(thresholdInput);
    if (!Number.isFinite(threshold) || threshold < -5 || threshold > 5) {
      return setWorkspaceMessage('MNDWI threshold must be between -5 and 5, or left blank for the workspace default.');
    }
    payload.mndwi_water_threshold = threshold;
  }
  const radarBefore = $('#before-radar').value && [...document.querySelectorAll('#before-radar option')].find(option => option.value === $('#before-radar').value);
  const radarAfter = $('#after-radar').value && [...document.querySelectorAll('#after-radar option')].find(option => option.value === $('#after-radar').value);
  if ($('#scene-collection').value !== 'sentinel-1' && radarBefore?.value && radarAfter?.value) {
    const radarGapMs = Date.parse(radarAfter.dataset.datetime) - Date.parse(radarBefore.dataset.datetime);
    if (!Number.isFinite(radarGapMs) || radarGapMs < 24 * 60 * 60 * 1000) {
      return setWorkspaceMessage('Choose Sentinel-1 acquisitions at least 24 hours apart; adjacent tiles from one overpass are not a temporal pair.');
    }
    payload.sar_before = { collection: 'sentinel-1-rtc', id: radarBefore.value };
    payload.sar_after = { collection: 'sentinel-1-rtc', id: radarAfter.value };
  }
  const button = $('#run-analysis'); button.disabled = true;
  $('#job-status').hidden = false; $('#job-status').classList.remove('failed');
  $('#job-status').textContent = 'Creating a screening job…';
  try {
    const response = await fetch('/api/v1/analyses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const queued = await response.json();
    if (!response.ok) throw new Error(queued.detail || 'Could not queue this analysis.');
    for (let attempt = 0; attempt < 240; attempt++) {
      const statusResponse = await fetch(queued.status_url);
      const status = await statusResponse.json();
      $('#job-status').textContent = `${status.state} · ${status.progress}% · ${status.message}`;
      if (status.state === 'complete') {
        const details = await fetch(`/api/v1/analyses/${queued.analysis_id}`);
        const analysis = await details.json();
        renderAnalysis(analysis.result, analysis.id);
        await refreshLatestAnalysis(analysis.id);
        loadLiveObservations();
        setWorkspaceMessage('Screening complete. Inspect the limitations and verify detections in the field.');
        return;
      }
      if (status.state === 'failed') throw new Error(status.error || status.message || 'Analysis failed.');
      await new Promise(resolve => window.setTimeout(resolve, 2000));
    }
    throw new Error('This analysis is still running. Check the job status again shortly.');
  } catch (error) {
    $('#job-status').classList.add('failed');
    $('#job-status').textContent = error.message;
  } finally { button.disabled = false; }
}

async function connectLocalApi() {
  const status = $('#connection-status');
  try {
    let payload = null;
    let lastHealthError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const health = await fetch('/api/v1/health', { signal: AbortSignal.timeout(2500) });
        const healthPayload = await health.json();
        if (!health.ok || healthPayload.database !== 'ok') throw new Error('Local API or database is not ready.');
        payload = healthPayload;
        break;
      } catch (error) {
        lastHealthError = error;
        if (attempt === 2) throw lastHealthError;
        status.innerHTML = '<span class="scene-dot"></span> Checking local API · retrying';
        $('#workspace-badge').innerHTML = '<span class="demo-dot"></span> Connecting to the local API';
        await new Promise(resolve => window.setTimeout(resolve, 750 * (attempt + 1)));
      }
    }
    if (!payload) throw lastHealthError || new Error('Local API health check did not return a response.');
    const runtimeCapabilities = payload.runtime_capabilities || {};
    const requiredRuntimeFeatures = [
      [runtimeCapabilities.radar_pair_min_separation_hours === 24, 'radar-pair timing'],
      [runtimeCapabilities.analysis_list_order === 'acquisition_datetime', 'saved-analysis ordering'],
      [runtimeCapabilities.sar_lee_sigma_prefilter === true, 'SAR speckle filtering'],
      [runtimeCapabilities.sentinel1_sdwi_diagnostic === true, 'Sentinel-1 SDWI diagnostic'],
      [runtimeCapabilities.subpixel_water_fraction_unmixing === true, 'water-fraction estimates'],
      [runtimeCapabilities.sentinel2_monthly_spectral_history === true, 'AOI spectral history'],
      [runtimeCapabilities.candidate_feature_spectral_history === true, 'candidate spectral history'],
      [runtimeCapabilities.jrc_bank_shift_transects === true, 'JRC bank-shift transects'],
      [runtimeCapabilities.nisar_valid_sample_mask_diagnostic === true, 'NISAR valid-mask diagnostic'],
      [runtimeCapabilities.field_measurements_review_workflow === true, 'field-measurement review']
    ];
    const pendingRuntimeFeatures = requiredRuntimeFeatures
      .filter(([available]) => !available)
      .map(([, label]) => label);
    const coreRuntimeCurrent = requiredRuntimeFeatures.slice(0, 8).every(([available]) => available);
    apiRuntimeCurrent = coreRuntimeCurrent && pendingRuntimeFeatures.length === 0;
    const pendingRuntimeSummary = pendingRuntimeFeatures.length
      ? pendingRuntimeFeatures.join(', ')
      : 'new backend capabilities';
    const runtimeRestartCommand = `.\\restart-local.ps1 -Port ${window.location.port || '8000'}`;
    apiMode = true;
    nisarExtractionAvailable = Boolean(payload.providers?.nisar?.earthdata_login_configured
      && payload.providers?.nisar?.harmony_subset_client_installed);
    document.body.classList.add('live-mode');
    $('#demo-layer-options').hidden = true;
    $('#live-layer-options').hidden = false;
    $('#live-workspace').hidden = false;
    $('#live-map').hidden = false;
    $('.chart-card').hidden = true;
    $('#export-geojson').disabled = false;
    $('#export-geojson').title = '';
    $('#about-button').setAttribute('aria-label', 'Connected data status');
    status.title = apiRuntimeCurrent
      ? ''
      : `Open PowerShell in the project folder and run ${runtimeRestartCommand}.`;
    status.innerHTML = apiRuntimeCurrent
      ? '<span class="scene-dot"></span> Local API · public sources online'
      : `<span class="demo-dot"></span> Local API · update pending for ${escapeHTML(pendingRuntimeSummary)}`;
    $('#workspace-badge').innerHTML = apiRuntimeCurrent
      ? '<span class="demo-dot"></span> Local operational workspace'
      : '<span class="demo-dot"></span> Live data · feature update pending';
    $('#footer-status').innerHTML = apiRuntimeCurrent
      ? 'Local API connected <i></i> Bangladesh Standard Time'
      : `API connected · update pending for ${escapeHTML(pendingRuntimeSummary)} · run ${escapeHTML(runtimeRestartCommand)} in project PowerShell <i></i> Bangladesh Standard Time`;
  $('#ivr-intro').textContent = 'Offline Bangla audio drafts are available below when generated. A local speaker should review them before use. Phone calls still need an account, public HTTPS endpoint, an allowlisted number, and approved prompts.';
  $('#ivr-label').textContent = 'BROWSER VOICE · PREVIEW';
  $('#ivr-dialog [data-ivr="1"] strong').textContent = 'Crop calendar';
  $('#ivr-dialog [data-ivr="1"] small').textContent = 'Official seasonal references only; no validated crop window';
  $('#ivr-dialog [data-ivr="2"] strong').textContent = 'Bank or channel change';
  $('#ivr-dialog [data-ivr="2"] small').textContent = 'Historical transect tools only; no verified current retreat speed';
  $('#ivr-dialog [data-ivr="2"] i').textContent = 'Listen';
  $('#ivr-dialog [data-ivr="3"] strong').textContent = 'Log an observation';
  $('#ivr-dialog [data-ivr="3"] small').textContent = 'Opens the community report form; saved reports remain pending review';
  $('#ivr-dialog [data-ivr="3"] i').textContent = 'Open form';
  $('#report-intro').textContent = 'Reports submitted here are stored in the local project database with pending review status.';
    renderProviders(payload.providers || {});
    const regionResponse = await fetch('/api/v1/regions');
    if (!regionResponse.ok) throw new Error('Could not load monitoring areas.');
    const regions = await regionResponse.json();
    liveRegions = new Map(regions.map(region => [region.id, region]));
    if (!liveRegions.has(activeSiteId)) activeSiteId = 'sariakandi';
    const target = liveRegions.get(activeSiteId);
    if (target && activeModule !== target.module) activeModule = target.module;
    setRegionOptions();
    if (liveRegions.has(activeSiteId)) regionSelect.value = activeSiteId;
    initializeLiveMap();
    renderDashboard();
    loadWeather(); loadRiverDischarge(); loadRainfallObservations(); loadImergRainfall(); loadChirpsRainfall(); loadSurfaceWater(); loadWaterHistory(); loadSpectralHistory(); loadOsmWaterwayContext(); loadOsmWetlandContext(); loadWaterPersistence(); loadSoilContext(); loadTerrainContext(); loadNisarContext(); loadCropCalendars(); loadBarcCropSuitability(); loadLiveObservations(); loadFieldMeasurements(); refreshLatestAnalysis();
    const today = new Date(); const yearAgo = new Date(today); yearAgo.setFullYear(yearAgo.getFullYear() - 1);
    $('#scene-end').value = apiDate(today); $('#scene-start').value = apiDate(yearAgo);
    const recentNisarStart = new Date('2026-06-01T00:00:00Z');
    $('#nisar-end').value = apiDate(today); $('#nisar-start').value = apiDate(recentNisarStart);
    window.setTimeout(() => liveMap && liveMap.invalidateSize(), 150);
  } catch (error) {
    console.error('CanalWatchAI local API connection failed:', error);
    apiMode = false;
    apiRuntimeCurrent = null;
    nisarExtractionAvailable = false;
    document.body.classList.remove('live-mode');
    $('#demo-layer-options').hidden = false;
    $('#live-layer-options').hidden = true;
    status.innerHTML = '<span class="scene-dot"></span> API offline · illustrative demo';
    $('#workspace-badge').innerHTML = '<span class="demo-dot"></span> Demonstration mode · start local server';
    $('#about-button').setAttribute('aria-label', 'About this demonstration');
    renderDemoUnavailableState();
  }
}

$('#scene-search-form').addEventListener('submit', searchLiveScenes);
$('#nisar-search-form').addEventListener('submit', searchNisarScenes);
$('#nisar-search-results').addEventListener('click', event => {
  const button = event.target.closest('button[data-nisar-granule]');
  if (!button) return;
  extractNisarGranule(button.dataset.nisarGranule, button.dataset.nisarRegion, button);
});
$('#run-analysis').addEventListener('click', runLiveAnalysis);
$('#before-scene').addEventListener('change', updateScenePreviews);
$('#after-scene').addEventListener('change', updateScenePreviews);
$('#before-scene').addEventListener('change', updateRadarPair);
$('#after-scene').addEventListener('change', updateRadarPair);
$('#before-radar').addEventListener('change', updateScenePreviews);
$('#after-radar').addEventListener('change', updateScenePreviews);
setRegionOptions();
renderDashboard();
connectLocalApi();

/* ---- Interactive Microzone Polygon Drawing, Live Timeline & SMS Preview ---- */
function renderMicrozoneDraft() {
  if (!microzoneDrawLayer) return;
  microzoneDrawLayer.clearLayers();
  if (microzoneVertices.length >= 3) {
    microzoneDrawLayer.addPolygon(
      microzoneVertices.map(([lng, lat]) => [lat, lng]),
      { color: '#3b6d47', weight: 2.2, dashArray: '5 4', fillColor: '#7eb282', fillOpacity: .26 },
      'Draft microzone polygon'
    );
  } else if (microzoneVertices.length === 2) {
    microzoneDrawLayer.addPolyline(
      microzoneVertices.map(([lng, lat]) => [lat, lng]),
      { color: '#3b6d47', weight: 2.2, dashArray: '5 4' }
    );
  }
  microzoneVertices.forEach(([lng, lat], idx) => {
    microzoneDrawLayer.addMarker(
      lat, lng,
      { radius: 4.5, color: '#fff', weight: 1.8, fillColor: idx === 0 ? '#2b5e43' : '#528b5e', fillOpacity: 1 },
      `Vertex ${idx + 1}`
    );
  });
  const count = microzoneVertices.length;
  const undoBtn = $('#undo-microzone-vertex');
  const clearBtn = $('#clear-microzone-polygon');
  const saveBtn = $('#save-drawn-microzone');
  const dlBtn = $('#download-drawn-microzone');
  if (undoBtn) undoBtn.disabled = count === 0;
  if (clearBtn) clearBtn.disabled = count === 0 && !microzoneDrawing;
  if (saveBtn) saveBtn.disabled = count < 3;
  if (dlBtn) dlBtn.disabled = count < 3;
  const status = $('#draw-microzone-status');
  if (status && count > 0) {
    status.textContent = count < 3
      ? `${count} vertex${count === 1 ? '' : 'es'} placed. Click at least ${3 - count} more point${3 - count === 1 ? '' : 's'} on the map.`
      : `${count} vertices placed. Enter a zone code and label, then save to pilot or download GeoJSON.`;
  }
}

function stopMicrozoneDrawing() {
  if (!liveMap || !microzoneDrawing) return;
  liveMap.off('click', handleMicrozoneMapClick);
  liveMap.setDoubleClickZoom(true);
  liveMap.getContainer().classList.remove('osm-scenario-drawing');
  microzoneDrawing = false;
  const btn = $('#draw-microzone-polygon');
  if (btn) btn.textContent = microzoneVertices.length ? 'Continue drawing' : 'Draw zone on map';
}

function handleMicrozoneMapClick(event) {
  microzoneVertices.push([Number(event.latlng.lng.toFixed(6)), Number(event.latlng.lat.toFixed(6))]);
  renderMicrozoneDraft();
}

function buildDrawnMicrozoneGeoJSON() {
  if (microzoneVertices.length < 3) return null;
  const ring = [...microzoneVertices, microzoneVertices[0]];
  const zoneCode = ($('#draw-microzone-code')?.value || '').trim() || `Z-${Date.now().toString().slice(-4)}`;
  const label = ($('#draw-microzone-label')?.value || '').trim() || `${selectedSite().label} drawn zone`;
  const landmark = ($('#draw-microzone-landmark')?.value || '').trim();
  const sourceName = ($('#microzone-source-name')?.value || '').trim() || 'Local operator map drawing';
  const sourceLicense = ($('#microzone-source-license')?.value || '').trim() || 'Operator-created local reference';
  const sourceUrl = ($('#microzone-source-url')?.value || '').trim();
  const sourceDate = ($('#microzone-source-date')?.value || '').trim() || new Date().toISOString().slice(0, 10);
  const props = { zone_code: zoneCode, label };
  if (landmark) props.landmark = landmark;
  return {
    type: 'FeatureCollection',
    metadata: {
      region_id: activeSiteId,
      source_name: sourceName,
      source_license: sourceLicense,
      ...(sourceUrl ? { source_url: sourceUrl } : {}),
      source_date: sourceDate
    },
    features: [{
      type: 'Feature',
      properties: props,
      geometry: { type: 'Polygon', coordinates: [ring] }
    }]
  };
}

$('#draw-microzone-polygon')?.addEventListener('click', () => {
  if (!apiMode || !liveMap) {
    $('#draw-microzone-status').textContent = 'Connect the local API first to draw a zone on the map.';
    return;
  }
  if (microzoneDrawing) {
    stopMicrozoneDrawing();
    return;
  }
  stopOsmScenarioDrawing();
  stopBankTransectDrawing();
  stopBankProfileDrawing();
  setWorkspaceView('overview');
  if (mapViewMode !== 'pilot') { mapViewMode = 'pilot'; updateMapViewBadges(); focusLiveRegion(); }
  microzoneDrawing = true;
  liveMap.setDoubleClickZoom(false);
  liveMap.getContainer().classList.add('osm-scenario-drawing');
  liveMap.on('click', handleMicrozoneMapClick);
  $('#draw-microzone-polygon').textContent = 'Finish drawing';
  $('#clear-microzone-polygon').disabled = false;
  $('#draw-microzone-status').textContent = 'Click on the Bangladesh map to place polygon vertices (minimum 3 points).';
  $('#map-stage')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
});

$('#undo-microzone-vertex')?.addEventListener('click', () => {
  if (!microzoneVertices.length) return;
  microzoneVertices.pop();
  renderMicrozoneDraft();
});

$('#clear-microzone-polygon')?.addEventListener('click', () => {
  stopMicrozoneDrawing();
  microzoneVertices = [];
  renderMicrozoneDraft();
  $('#draw-microzone-polygon').textContent = 'Draw zone on map';
  $('#draw-microzone-status').textContent = 'Polygon cleared. Click “Draw zone on map” to start again.';
});

$('#download-drawn-microzone')?.addEventListener('click', () => {
  const fc = buildDrawnMicrozoneGeoJSON();
  if (!fc) return;
  const code = fc.features[0].properties.zone_code.replace(/[^a-zA-Z0-9_-]+/g, '-');
  downloadFile(`canalwatchai-${activeSiteId}-zone-${code}.geojson`, JSON.stringify(fc, null, 2), 'application/geo+json');
});

$('#save-drawn-microzone')?.addEventListener('click', async () => {
  const fc = buildDrawnMicrozoneGeoJSON();
  if (!fc) return;
  const status = $('#draw-microzone-status');
  if (!reviewerAdminToken) {
    status.textContent = 'Enable review actions with your local API_ADMIN_TOKEN first, or use “Download drawn GeoJSON”.';
    return;
  }
  stopMicrozoneDrawing();
  status.textContent = 'Saving drawn zone to the local pilot database…';
  try {
    const response = await fetch(`/api/v1/regions/${encodeURIComponent(activeSiteId)}/microzones`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Admin-Token': reviewerAdminToken },
      body: JSON.stringify(fc)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || `Save failed (${response.status}).`);
    microzoneVertices = [];
    renderMicrozoneDraft();
    const mzToggle = $('[data-live-layer="microzones"]');
    if (mzToggle) mzToggle.checked = true;
    await updateLiveRegion();
    status.textContent = `Saved zone ${fc.features[0].properties.zone_code} (${fc.features[0].properties.label}) and added it to the map.`;
  } catch (error) {
    status.textContent = error.message;
  }
});

/* ---- Live Saved-Analysis Timeline & Quick Layer Chips ---- */
function stopLiveTimelinePlay() {
  if (liveTimelineTimer) {
    clearInterval(liveTimelineTimer);
    liveTimelineTimer = null;
  }
  const btn = $('#live-timeline-play');
  if (btn) btn.textContent = 'Play';
}

function syncLiveTimeline(orderedNewestFirst, activeId) {
  stopLiveTimelinePlay();
  liveTimelineOrdered = [...(orderedNewestFirst || [])].reverse(); // oldest -> newest
  const bar = $('#live-timeline-bar');
  const slider = $('#live-timeline-slider');
  if (!bar || !slider) return;
  if (!liveTimelineOrdered.length) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  slider.min = '0';
  slider.max = String(Math.max(0, liveTimelineOrdered.length - 1));
  syncLiveTimelineSelection(activeId);
}

function syncLiveTimelineSelection(activeId) {
  const slider = $('#live-timeline-slider');
  const dateEl = $('#live-timeline-date');
  const countEl = $('#live-timeline-count');
  if (!slider || !liveTimelineOrdered.length) return;
  const idx = Math.max(0, liveTimelineOrdered.findIndex(item => item.id === activeId));
  slider.value = String(idx);
  const item = liveTimelineOrdered[idx];
  const dateStr = dhakaIsoDate(item?.after_datetime || item?.result?.after?.datetime, 'Date unavailable');
  const sensor = item?.after_collection || item?.result?.after?.collection || 'scene';
  if (dateEl) dateEl.textContent = `${dateStr} · ${sensor} · ${String(item?.id || '').slice(0, 8)}`;
  if (countEl) countEl.textContent = `${idx + 1} / ${liveTimelineOrdered.length}`;
}

async function selectLiveTimelineIndex(index) {
  if (!liveTimelineOrdered.length) return;
  const clamped = Math.max(0, Math.min(liveTimelineOrdered.length - 1, Number(index)));
  const item = liveTimelineOrdered[clamped];
  if (!item || item.id === selectedAnalysisId) {
    syncLiveTimelineSelection(item?.id);
    return;
  }
  syncLiveTimelineSelection(item.id);
  await showSavedAnalysis(item, activeSiteId);
  await updateLiveRegion();
}

$('#live-timeline-slider')?.addEventListener('change', event => {
  stopLiveTimelinePlay();
  selectLiveTimelineIndex(Number(event.currentTarget.value));
});
$('#live-timeline-prev')?.addEventListener('click', () => {
  stopLiveTimelinePlay();
  const slider = $('#live-timeline-slider');
  if (slider) selectLiveTimelineIndex(Number(slider.value) - 1);
});
$('#live-timeline-next')?.addEventListener('click', () => {
  stopLiveTimelinePlay();
  const slider = $('#live-timeline-slider');
  if (slider) selectLiveTimelineIndex(Number(slider.value) + 1);
});
$('#live-timeline-play')?.addEventListener('click', () => {
  if (liveTimelineTimer) { stopLiveTimelinePlay(); return; }
  if (liveTimelineOrdered.length < 2) return;
  const slider = $('#live-timeline-slider');
  const btn = $('#live-timeline-play');
  if (Number(slider.value) >= liveTimelineOrdered.length - 1) slider.value = '0';
  if (btn) btn.textContent = 'Pause';
  liveTimelineTimer = setInterval(() => {
    const next = Number(slider.value) + 1;
    if (next >= liveTimelineOrdered.length) { stopLiveTimelinePlay(); return; }
    selectLiveTimelineIndex(next);
  }, 1800);
});

$$('[data-quick-layer]').forEach(chip => chip.addEventListener('click', () => {
  const name = chip.dataset.quickLayer;
  const input = $(`[data-live-layer="${name}"]`);
  if (!input) return;
  input.checked = !input.checked;
  applyLiveLayerVisibility();
}));

/* ---- Bangla / English SMS Alert Draft Preview ---- */
async function refreshSmsPreview() {
  const output = $('#sms-preview-text');
  const meta = $('#sms-preview-meta');
  const copyBtn = $('#copy-sms-preview');
  if (!output || !meta) return;
  if (!apiMode) {
    meta.textContent = 'Connect the local API to build a pilot SMS draft.';
    return;
  }
  meta.textContent = 'Building SMS preview…';
  try {
    const response = await fetch('/api/v1/telephony/sms/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        region_id: activeSiteId,
        template_id: $('#sms-template-select')?.value || 'screening_review',
        language: $('#sms-language-select')?.value || 'bn',
        zone_code: ($('#sms-zone-code')?.value || '').trim() || null
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || `Preview failed (${response.status}).`);
    output.value = data.body || '';
    if (copyBtn) copyBtn.disabled = !output.value;
    meta.textContent = `${data.character_count} chars · ${data.encoding} · ${data.estimated_segments} SMS segment(s) · ${data.live_dispatch_configured ? 'Gateway configured' : 'Preview only (gateway not configured)'}.`;
  } catch (error) {
    meta.textContent = error.message;
  }
}

$('#refresh-sms-preview')?.addEventListener('click', refreshSmsPreview);
$('#sms-template-select')?.addEventListener('change', refreshSmsPreview);
$('#sms-language-select')?.addEventListener('change', refreshSmsPreview);
$('#copy-sms-preview')?.addEventListener('click', async () => {
  const text = $('#sms-preview-text')?.value || '';
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    $('#sms-preview-meta').textContent = 'SMS draft copied to clipboard (preview only; nothing sent).';
  } catch {
    $('#sms-preview-text').select();
  }
});

/* ---- Model 1: CharLife Bank-Shift Forecaster ---- */
async function forecastBankTransect() {
  if (!bankTransectCoordinates || activeModule !== 'charlife') return;
  const button = $('#forecast-bank-transect');
  const status = $('#bank-shift-status');
  const output = $('#bank-shift-results');
  if (button) button.disabled = true;
  if (status) status.textContent = 'Fitting recency-weighted bank-shift forecast and walk-forward backtest…';
  try {
    const response = await fetch(`/api/v1/reference/bank-shift/${encodeURIComponent(activeSiteId)}/forecast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `${selectedSite().label} forecast transect`, coordinates: bankTransectCoordinates })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || `Forecast failed (${response.status}).`);
    bankTransectResult = result;
    if (result.status !== 'available') {
      if (status) status.textContent = result.notice || 'Not enough valid JRC edges to forecast this transect.';
      return;
    }
    if (bankTransectLayer) {
      const h1 = (result.horizons || []).find(h => h.horizon === '1_year') || result.horizons?.[0];
      if (h1?.band_90_segment_wgs84?.length === 2) {
        bankTransectLayer.addPolyline(
          h1.band_90_segment_wgs84.map(([lng, lat]) => [lat, lng]),
          { color: '#8d3699', weight: 7, opacity: .48 },
          `1-year 90% forecast envelope (${h1.band_90_m[0]}–${h1.band_90_m[1]} m)`
        );
      }
      if (h1?.predicted_point_wgs84?.length === 2) {
        bankTransectLayer.addMarker(
          h1.predicted_point_wgs84[1], h1.predicted_point_wgs84[0],
          { radius: 6, color: '#fff', weight: 2, fillColor: '#8d3699', fillOpacity: 1 },
          `1-year forecast: ${h1.projected_shift_m > 0 ? '+' : ''}${h1.projected_shift_m} m`,
          `<strong>1-year JRC trend projection</strong><br>Projected shift: ${h1.projected_shift_m > 0 ? '+' : ''}${h1.projected_shift_m} m (${escapeHTML(h1.direction.replaceAll('_', ' '))})<br>90% band: ${h1.band_90_m[0]}–${h1.band_90_m[1]} m<br><small>Experimental JRC time-series projection only.</small>`
        );
      }
    }
    const bt = result.backtest || {};
    const btText = bt.status === 'available'
      ? `Walk-forward backtest (${bt.evaluated_points} held-out periods): MAE ${bt.mae_m} m · RMSE ${bt.rmse_m} m.`
      : 'Walk-forward backtest unavailable (short valid history).';
    const rows = (result.horizons || []).map(h =>
      `<tr><td>${escapeHTML(h.label)}</td><td>${h.predicted_position_m} m</td><td>${h.projected_shift_m > 0 ? '+' : ''}${h.projected_shift_m} m</td><td>${h.band_50_m[0]}–${h.band_50_m[1]} m</td><td>${h.band_90_m[0]}–${h.band_90_m[1]} m</td></tr>`
    ).join('');
    output.innerHTML = `<h4>Bank-shift statistical forecast · ${escapeHTML(result.basis_series)}</h4><p><strong>Fitted trend: ${result.fitted_trend_m_per_year > 0 ? '+' : ''}${result.fitted_trend_m_per_year} m/year</strong> (positive = retreat toward land). ${escapeHTML(btText)}</p><div class="bank-profile-table-wrap"><table class="bank-profile-table"><thead><tr><th>Horizon</th><th>Predicted edge</th><th>Net shift</th><th>50% band</th><th>90% band</th></tr></thead><tbody>${rows}</tbody></table></div><small class="water-history-caveat">${escapeHTML(result.caveat || '')}</small>`;
    output.hidden = false;
    $('#download-bank-shift').disabled = false;
    if (status) status.textContent = 'Forecast complete and 1-year 90% prediction envelope added to the Bangladesh map.';
  } catch (error) {
    if (status) status.textContent = error.message;
  } finally {
    if (button) button.disabled = !bankTransectCoordinates;
  }
}
$('#forecast-bank-transect')?.addEventListener('click', forecastBankTransect);

/* ---- Model 2: CanalWatch Optical/SAR ML Change Classifier ---- */
async function runMlClassifier() {
  const bar = $('#ml-classifier-bar');
  const btn = $('#run-ml-classifier');
  if (!apiMode || !liveMap || !selectedAnalysisId) {
    if (bar) { bar.hidden = false; bar.textContent = 'Select or run a saved satellite analysis first to run the ML change classifier.'; }
    return;
  }
  if (btn) btn.disabled = true;
  if (bar) { bar.hidden = false; bar.textContent = 'Running multi-feature optical/SAR ML change classifier on saved GeoTIFF…'; }
  try {
    const response = await fetch(`/api/v1/analyses/${encodeURIComponent(selectedAnalysisId)}/ml-predict?min_probability=0.55`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || `ML prediction failed (${response.status}).`);
    if (data.geojson?.features?.length) {
      liveMap.setLayer('ml-prob', data.geojson, {
        zIndex: 66,
        style: feature => {
          const cls = feature.properties?.predicted_class;
          const p = Number(feature.properties?.probability || 0.6);
          const alpha = Math.min(0.75, Math.max(0.28, (p - 0.35) * 1.1));
          if (cls === 'bare_fill_or_built') {
            return { color: '#9c1f7d', weight: 2.0, fillColor: '#d93bb1', fillOpacity: alpha };
          }
          return { color: '#1b7a4b', weight: 1.8, fillColor: '#36b576', fillOpacity: alpha };
        },
        tooltip: feature => {
          const p = Math.round(Number(feature.properties?.probability || 0) * 100);
          return `ML: ${(feature.properties?.predicted_class || '').replaceAll('_', ' ')} (${p}%)`;
        },
        popup: feature => {
          const props = feature.properties || {};
          const p = Math.round(Number(props.probability || 0) * 100);
          const ha = Number(props.area_ha || 0).toFixed(2);
          return `<strong>ML predicted: ${escapeHTML((props.predicted_class || '').replaceAll('_', ' '))}</strong><br>Probability: <strong>${p}%</strong> · Area: ${ha} ha<br>Mode: ${escapeHTML(props.model_mode || '')}<br><small>Requires field verification before operational or legal use.</small>`;
        }
      });
    } else {
      liveMap.removeLayer('ml-prob');
    }
    const mlToggle = $('[data-live-layer="ml-prob"]');
    if (mlToggle) mlToggle.checked = true;
    applyLiveLayerVisibility();
    const cs = data.class_summary || {};
    const fillHa = cs.bare_fill_or_built?.area_ha ?? 0;
    const vegHa = cs.vegetation_blockage?.area_ha ?? 0;
    const waterHa = cs.open_water?.area_ha ?? 0;
    const modeLabel = data.engine_used === 'pytorch_unet'
      ? `PyTorch U-Net (${data.checkpoint || '12-ch'})`
      : data.model_mode === 'field_trained'
        ? 'Field-trained ML'
        : 'Experimental bootstrap ML (uncalibrated)';
    if (bar) {
      bar.hidden = false;
      bar.innerHTML = `<strong>${escapeHTML(modeLabel)}</strong> (${data.sar_features_used ? 'Optical + SAR' : 'Optical'}) · Bare/built: <strong>${fillHa} ha</strong> · Veg/wetland: <strong>${vegHa} ha</strong> · Open water: <strong>${waterHa} ha</strong> · <strong>${data.feature_count}</strong> high-prob polygon(s) mapped.`;
    }
  } catch (error) {
    if (bar) { bar.hidden = false; bar.textContent = error.message; }
  } finally {
    if (btn) btn.disabled = false;
  }
}
$('#run-ml-classifier')?.addEventListener('click', runMlClassifier);
