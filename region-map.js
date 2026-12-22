import { mountMapCamera } from './map-camera.js?v=3';

const collection = [
  { id: 'KR-41', name: '경기도', aliases: ['경기도', '경기'], label: [127.14, 37.58] },
  { id: 'KR-42', name: '강원도', aliases: ['강원도', '강원특별자치도', '강원'], label: [128.37, 37.82] },
  { id: 'KR-43', name: '충청북도', aliases: ['충청북도', '충북'], label: [127.90, 36.86] },
  { id: 'KR-44', name: '충청남도', aliases: ['충청남도', '충남'], label: [126.87, 36.48] },
  { id: 'KR-45', name: '전라북도', aliases: ['전라북도', '전북특별자치도', '전북'], label: [127.12, 35.71] },
  { id: 'KR-46', name: '전라남도', aliases: ['전라남도', '전남'], label: [126.94, 34.87] },
  { id: 'KR-47', name: '경상북도', aliases: ['경상북도', '경북'], label: [128.82, 36.39] },
  { id: 'KR-48', name: '경상남도', aliases: ['경상남도', '경남'], label: [128.22, 35.27] },
];
const amurStudy = 'https://ir.library.osaka-u.ac.jp/repo/ouka/all/99999/baps_014_003.pdf';
const atlas = 'https://www.atlaskmns.ru/page/en/';
const transmission = [
  {
    id: 'lower-amur', name: '아무르강 유역', label: [134.5, 52.3],
    area: [[130.8, 47.2], [134, 47.4], [138.8, 50.6], [141.5, 53.2], [140, 54.3], [135, 52.5], [131.4, 49.5]],
    groups: ['나나이족', '울치족', '길리약(Giljak, 니브흐)', '오로치족', '우데게·오로치·나나이·울치'],
    source: amurStudy,
  },
  {
    id: 'sakhalin', name: '사할린 일대', label: [145, 51],
    area: [[141.8, 54.5], [144, 54.5], [145.4, 51.6], [144.5, 47.2], [142.9, 45.8], [141.4, 47.8]],
    groups: ['길리약(Giljak, 니브흐)', '오로켄(Oroken, 윌타)'],
    source: amurStudy,
  },
  {
    id: 'manchuria', name: '만주', label: [124, 45.5],
    area: [[117.2, 48.7], [120.6, 53.1], [126.8, 50.9], [134.1, 48.1], [131.1, 43.5], [125, 40.6], [119.5, 41.9]],
    groups: ['쥬르첸(여진, Jurchen)', '만주족', '퉁구스(만주 지역)'],
    source: 'https://asia.si.edu/education/educator-resources/teaching-china-with-the-smithsonian/lesson-plans/chinas-long-nineteenth-century-foreign-influence-and-the-end-of-dynastic-rule/',
  },
  {
    id: 'sikhote-alin', name: '연해주·시호테알린', label: [136.8, 44.5],
    area: [[132.6, 43.4], [133.6, 45.9], [138.6, 49], [140, 48.3], [137.3, 45.4], [134.3, 43]],
    groups: ['우데게족', '우데헤(Udehe)', '오로치족'],
    source: amurStudy,
  },
  {
    id: 'lena-baikal', name: '레나·바이칼 일대', label: [108.5, 56.1],
    area: [[101.5, 54.5], [108.2, 60], [116.2, 58.6], [113.5, 54], [107.3, 52.4]],
    groups: ['에벤크족'],
    source: atlas + 'people_evenki_common.html',
  },
  {
    id: 'okhotsk', name: '오호츠크 연안 일대', label: [149, 61],
    area: [[139, 59], [144, 63.5], [154, 64.6], [158, 61.1], [152, 58.7], [141, 56.8]],
    groups: ['에벤족'],
    source: atlas + 'lang_eveny_all.html',
  },
  {
    id: 'taimyr', name: '타이미르·아나바르', label: [102, 70],
    area: [[88, 69], [94, 74], [106, 74.8], [116, 72.5], [114, 69.3], [99, 68]],
    groups: ['돌간(Dolgan)'],
    source: atlas + 'lang_dolgany_all.html',
  },
];
const regions = [...collection, ...transmission];
const views = { overview: '동북아 전체', korea: '국내 채록지 확대' };
const unmapped = { id: 'unmapped', name: '지역 미확인' };
const regionIndex = new Map([...regions, unmapped].map((region) => [region.id, region]));
let boundariesRequest;
let activeMap;

export function unmountRegionMap() {
  activeMap?.destroy();
  activeMap = undefined;
}

export function getMapRegion(id) {
  return regionIndex.get(id);
}

export function recordsForRegion(records, region) {
  if (region === unmapped) {
    const mapped = new Set(regions.flatMap((area) =>
      recordsForRegion(records, area).map((record) => record.id)
    ));
    return records.filter((record) => !mapped.has(record.id));
  }
  if (region.area) return records.filter((record) =>
    region.groups.includes(record.transmission?.group?.trim())
  );
  return records.filter((record) =>
    (record.collection === 'GB' || record.source.text_nature === 'oral_transcript') &&
    region.aliases.includes(record.location?.admin_text?.trim().split(/\s+/)[0])
  );
}

function loadBoundaries() {
  boundariesRequest ??= fetch('./data/map-boundaries.json').then((response) => {
    if (!response.ok) throw new Error('지도 경계 ' + response.status);
    return response.json();
  }).catch((error) => {
    boundariesRequest = undefined;
    throw error;
  });
  return boundariesRequest;
}

export function mapUrl(region, zoom, filters) {
  const params = new URLSearchParams(filters);
  if (zoom === 'korea') params.set('zoom', zoom);
  if (region) params.set('region', region);
  return '#map' + (params.size ? '?' + params : '');
}

export async function mountRegionMap(container, params, records, {
  escapeHtml, title, storyLink, listLink, groupName, mapTagParams, filterByTags, renderTagFields, renderStoryTags,
}) {
  const zoom = params.get('zoom') === 'korea' ? 'korea' : 'overview';
  let filters = mapTagParams(params);
  let matches;
  let counts;
  let selected = regions.find(({ id }) => id === params.get('region'));
  const viewLinks = Object.entries(views).map(([id, name]) => {
    const region = id === zoom ? selected?.id : undefined;
    return '<a href="' + escapeHtml(mapUrl(region, id, filters)) + '"' +
      (id === zoom ? ' aria-current="page"' : '') + '>' + name + '</a>';
  }).join('');

  container.innerHTML = '<div class="map-head"><div class="heading"><h2>설화 지도</h2>' +
    '<p>지역을 누르면 설화가 열립니다. 드래그로 이동하고 휠이나 +·−로 확대·축소할 수 있습니다.</p></div>' +
    '<div class="map-head-controls"><div class="view-switch" role="group" aria-label="지도 확대 범위">' + viewLinks + '</div>' +
    '<div class="map-tools" role="group" aria-label="지도 확대·축소" hidden>' +
    '<button type="button" data-map-zoom="in" aria-label="지도 확대">+</button>' +
    '<button type="button" data-map-zoom="out" aria-label="지도 축소">−</button></div></div>' +
    '</div><form class="map-tag-filters" aria-label="지도 태그 필터">' + renderTagFields(filters) +
    '<button class="action" type="reset">태그 초기화</button></form>' +
    '<p class="map-results"><span role="status" data-map-count></span> · <a data-map-unmapped href="#list"></a></p>' +
    '<figure class="map-figure"><div class="map-frame">' +
    '<div class="map-canvas archive-map" role="region" aria-label="설화 지도" aria-busy="true"></div>' +
    '<p class="map-tile-status" role="status" hidden>바탕 지도 연결이 지연되어 육지 윤곽을 표시합니다.</p>' +
    '<section class="map-selection" id="map-selection" aria-live="polite" aria-labelledby="map-selection-title" hidden></section>' +
    '</div><figcaption><span><i class="map-swatch" aria-hidden="true"></i>채록 지역 · 채록 당시 시·도 표기 기준</span>' +
    '<span><i class="map-swatch approximate" aria-hidden="true"></i>전승 권역 · 문헌에 언급된 대략적인 범위</span></figcaption></figure>' +
    '<p class="map-footnote">경계 자료 <a href="https://www.geoboundaries.org/api/current/gbOpen/KOR/ADM1/">geoBoundaries</a> (2021) · ' +
    '대체 윤곽 <a href="https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/">Natural Earth</a></p>';

  const panel = container.querySelector('.map-selection');
  const viewControls = container.querySelectorAll('.view-switch a');
  const form = container.querySelector('.map-tag-filters');
  const resultCount = container.querySelector('[data-map-count]');
  const unmappedLink = container.querySelector('[data-map-unmapped]');
  let selectedGroup = '';
  function showSelection(restoreFilterFocus = false) {
    activeMap?.update();
    for (const control of container.querySelectorAll('[data-map-area]')) {
      const active = control.dataset.mapArea === selected?.id;
      if (active) control.setAttribute('aria-current', 'true');
      else control.removeAttribute('aria-current');
    }
    viewControls[0].href = mapUrl(zoom === 'overview' ? selected?.id : undefined, 'overview', filters);
    viewControls[1].href = mapUrl(zoom === 'korea' ? selected?.id : undefined, 'korea', filters);
    panel.hidden = !selected;
    if (!selected) {
      panel.replaceChildren();
      return;
    }
    const allStories = matches.get(selected.id);
    const groups = selected.area ? [...new Set(allStories.map(groupName))] : [];
    if (!groups.includes(selectedGroup)) selectedGroup = '';
    const stories = selectedGroup ? allStories.filter((record) => groupName(record) === selectedGroup) : allStories;
    const titles = stories.map((record) => {
      const caption = selected.area ? groupName(record) : record.location?.admin_text;
      return '<li><a href="' + escapeHtml(storyLink(record, selected.id, zoom, filters)) + '">' +
        escapeHtml(title(record)) + '</a>' + (caption ? '<small>' + escapeHtml(caption) + '</small>' : '') +
        renderStoryTags(record) + '</li>';
    }).join('');
    const filter = groups.length > 1 ? '<label class="map-group">전승 집단<select data-map-group><option value="">전체</option>' +
      groups.map((group) => '<option' + (group === selectedGroup ? ' selected' : '') + '>' +
        escapeHtml(group) + '</option>').join('') + '</select></label>' : '';
    panel.innerHTML = '<div class="map-selection-head"><h3 id="map-selection-title">' + selected.name +
      ' <span>' + stories.length + '편</span></h3>' +
      '<button class="map-close" type="button" aria-label="설화 목록 닫기">×</button></div>' + filter +
      (titles ? '<ul>' + titles + '</ul><a class="map-list-link" href="' +
        escapeHtml(listLink(selected.id, selectedGroup, zoom, filters)) +
        '">설화 목록에서 보기 <span aria-hidden="true">→</span></a>' :
        '<p>' + (filters.size ? '이 지역에 선택한 태그와 일치하는 설화가 없습니다.' :
          '이 지역에 연결된 설화가 없습니다.') + '</p>');
    if (restoreFilterFocus) panel.querySelector('[data-map-group]')?.focus({ preventScroll: true });

  }

  function refreshMatches() {
    const filtered = filterByTags(records, filters);
    matches = new Map(regions.map((region) => [region.id, recordsForRegion(filtered, region)]));
    counts = new Map([...matches].map(([id, items]) => [id, items.length]));
    const mappedCount = new Set([...matches.values()].flatMap((items) => items.map(({ id }) => id))).size;
    resultCount.textContent = (filters.size ? '태그에 해당하는 설화 ' + filtered.length + '편 · ' : '') +
      '지도에 연결된 설화 ' + mappedCount + '편';
    unmappedLink.href = listLink(unmapped.id, '', zoom, filters);
    unmappedLink.textContent = '지역 미확인 ' + (filtered.length - mappedCount) + '편';
    activeMap?.updateCounts(counts);
    showSelection();
  }

  function applyTagFilters() {
    filters = mapTagParams(new URLSearchParams(new FormData(form)));
    history.replaceState(null, '', mapUrl(selected?.id, zoom, filters));
    refreshMatches();
  }

  form.addEventListener('change', applyTagFilters);
  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('reset', (event) => {
    event.preventDefault();
    for (const select of form.querySelectorAll('select')) select.value = '';
    applyTagFilters();
  });

  function closeSelection() {
    if (!selected) return;
    const regionLink = container.querySelector('[data-map-area="' + selected.id + '"]');
    selected = undefined;
    history.replaceState(null, '', mapUrl(null, zoom, filters));
    showSelection();
    regionLink?.focus({ preventScroll: true });
  }

  function selectRegion(id, keyboard) {
    const area = getMapRegion(id);
    if (selected !== area) {
      selected = area;
      selectedGroup = '';
      history.replaceState(null, '', mapUrl(selected.id, zoom, filters));
      showSelection();
    }
    if (keyboard) panel.querySelector('.map-close').focus({ preventScroll: true });
  }

  container.addEventListener('click', (event) => {
    if (event.target.closest('.map-close')) {
      closeSelection();
      return;
    }
    const label = event.target.closest('[data-map-label]');
    if (label) selectRegion(label.dataset.mapLabel, false);
  });
  panel.addEventListener('change', (event) => {
    if (!event.target.matches('[data-map-group]')) return;
    selectedGroup = event.target.value;
    showSelection(true);
  });
  container.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && selected) closeSelection();
    const area = event.target.closest('[data-map-area]');
    if (area && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      selectRegion(area.dataset.mapArea, true);
    }
  });
  refreshMatches();

  const canvas = container.querySelector('.map-canvas');
  try {
    const boundaries = await loadBoundaries();
    if (!container.isConnected) return;
    activeMap = mountMapCamera(canvas, container.querySelector('.map-tools'), panel, {
      boundaries, regions, zoom, counts,
      selectedRegion: () => selected?.id,
      selectRegion,
    });
    showSelection();
  } catch {
    if (container.isConnected) canvas.innerHTML = '<p>지도 윤곽을 불러오지 못했습니다. <a href="#list">설화 목록에서 보기</a></p>';
  } finally {
    canvas.removeAttribute('aria-busy');
  }
}
