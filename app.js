import { getMapRegion, mapUrl, mountRegionMap, recordsForRegion, unmountRegionMap } from './region-map.js?v=6';

const app = document.querySelector('#app');
const hero = document.querySelector('.hero');
const archiveName = document.title;
const labels = {
  status: { sacred: '신성성', neutral: '인간성/중립성', monstrous: '괴물성', undeterminable: '판단불가' },
  gender: { female: '여성', male: '남성', both: '양성', genderless: '젠더리스', undeterminable: '판단불가' },
  complexity: { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', undeterminable: '판단불가' },
  motifs: { intermarriage: '교혼', offspring: '자식', maternity: '모성', taboo: '금기', betrayal: '배반' },
  nature: { oral_transcript: '구술 채록 원문', quoted_excerpt: '인용 발췌', scholar_summary: '연구자 요약', translation: '번역' },
  collection: { GB: '한국구비문학대계', KJS: '곽진석(2009)', LJJ: '이정재(1997)' },
};
const pageSize = 12;
const tagAxes = ['status', 'gender', 'complexity'];
const mapTagFields = [
  ['motif', '핵심 화소', labels.motifs],
  ['status', '곰의 위상', labels.status],
  ['gender', '곰의 젠더', labels.gender],
  ['complexity', '구조적 복잡도', labels.complexity],
];
const collator = new Intl.Collator('ko', { numeric: true });
const listOrders = {
  id: { label: 'ID순' },
  title: { label: '제목 가나다순', compare: (a, b) => collator.compare(title(a), title(b)) },
  complexity_high: {
    label: '복잡도 높은 순',
    compare: (a, b) => (Number(tagValue(b, 'complexity')) || 0) - (Number(tagValue(a, 'complexity')) || 0),
  },
  complexity_low: {
    label: '복잡도 낮은 순',
    compare: (a, b) => (Number(tagValue(a, 'complexity')) || 6) - (Number(tagValue(b, 'complexity')) || 6),
  },
};
const unknownGroup = '전승 집단 미상';
let data;
let index;
let groupNames = new Map();
let catalogueHash = '#browse';
let catalogueView = 'browse';
let listOrder = 'id';
let activeRoute;
let readingOrigin;

document.querySelector('#hero-search').addEventListener('submit', (event) => {
  event.preventDefault();
  const query = new URLSearchParams();
  const term = event.currentTarget.elements.q.value.trim();
  if (term) query.set('q', term);
  location.hash = catalogueUrl(query, 'list');
});

function escapeHtml(value = '') {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function normalize(value) {
  return value.normalize('NFC').toLocaleLowerCase('ko').replace(/\s+/g, ' ').trim();
}

function sourceGroup(record) {
  return record.transmission?.group?.trim() || '';
}

function group(record) {
  const name = sourceGroup(record);
  return groupNames.get(name) || name || unknownGroup;
}

function collectionLabel(record) {
  return record.collection_label || labels.collection[record.collection];
}

async function loadCorrections() {
  try {
    const response = await fetch('./corrections.json?v=3');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const corrections = await response.json();
    return corrections.records && typeof corrections.records === 'object' ? corrections.records : {};
  } catch (error) {
    console.warn('corrections.json을 읽지 못해 초안 데이터를 그대로 보여 줍니다.', error);
    return {};
  }
}

function applyCorrections(records, corrections) {
  const blocked = new Set(['__proto__', 'prototype', 'constructor']);
  for (const record of records) {
    const fix = corrections[record.id];
    if (!fix || typeof fix !== 'object') continue;
    for (const [path, value] of Object.entries(fix)) {
      if (path.startsWith('_')) continue;
      const keys = path.split('.');
      if (keys.some((key) => blocked.has(key))) continue;
      let target = record;
      for (const key of keys.slice(0, -1)) {
        if (!target[key] || typeof target[key] !== 'object') target[key] = {};
        target = target[key];
      }
      target[keys[keys.length - 1]] = value;
    }
    if (typeof fix._메모 === 'string') record.reviewNote = fix._메모;
  }
}

async function loadGroupNames() {
  try {
    const response = await fetch('./group_names.json');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const names = await response.json();
    return new Map(Object.entries(names)
      .filter(([source, display]) => !source.startsWith('_') && typeof display === 'string' && display.trim())
      .map(([source, display]) => [source.trim(), display.trim()]));
  } catch (error) {
    console.warn('group_names.json을 읽지 못해 원자료의 전승 집단 표기를 사용합니다.', error);
    return new Map();
  }
}

async function loadSiberianSupplement() {
  const response = await fetch('./siberian_supplement.json?v=6');
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

function title(record) {
  return record.title?.ko || record.title?.orig || record.id;
}

function tagLabel(record, axis) {
  return labels[axis][tagValue(record, axis)] || '미태깅';
}

function tagValue(record, axis) {
  const keys = { status: 'bear_status', gender: 'bear_gender', complexity: 'complexity' };
  return String(record.tags[keys[axis]]?.value ?? '');
}

function motifList(record) {
  return record.tags.motifs?.core || [];
}

function filterByTags(records, params) {
  const axes = tagAxes.filter((axis) => params.has(axis));
  const motifs = params.getAll('motif');
  return records.filter((record) =>
    axes.every((axis) => tagValue(record, axis) === params.get(axis)) &&
    motifs.every((motif) => motifList(record).includes(motif))
  );
}

function mapTagParams(params) {
  const filters = new URLSearchParams();
  for (const [key, , choices] of mapTagFields) {
    const value = params.get(key);
    if (Object.hasOwn(choices, value)) filters.set(key, value);
  }
  return filters;
}

function storyLink(record) {
  return '#story/' + encodeURIComponent(record.id);
}

function catalogueUrl(params, view = 'browse') {
  const query = params.toString();
  return '#' + view + (query ? '?' + query : '');
}

function rememberCatalogue(params, view) {
  catalogueView = view;
  catalogueHash = catalogueUrl(params, view);
  history.replaceState(null, '', catalogueHash);
  for (const link of document.querySelectorAll('[data-catalogue]')) {
    const target = link.dataset.catalogue;
    const targetParams = new URLSearchParams(params);
    if (target !== view) targetParams.delete('page');
    if (target === 'browse') targetParams.delete('sort');
    else if (listOrder !== 'id') targetParams.set('sort', listOrder);
    link.href = catalogueUrl(targetParams, target);
  }
}

function detailLine(name, value) {
  return value ? '<div><dt>' + escapeHtml(name) + '</dt><dd>' + escapeHtml(value) + '</dd></div>' : '';
}

function heading(title, description = '') {
  return '<div class="heading"><h2>' + escapeHtml(title) + '</h2>' +
    (description ? '<p>' + escapeHtml(description) + '</p>' : '') + '</div>';
}

function options(choices, current) {
  return Object.entries(choices).map(([value, label]) =>
    '<option value="' + escapeHtml(value) + '"' + (value === current ? ' selected' : '') + '>' +
    escapeHtml(label) + '</option>'
  ).join('');
}

function selectField(key, label, choices, params) {
  const value = params.get(key) || '';
  return '<label class="stack">' + escapeHtml(label) + '<select name="' + key + '">' +
    options({ '': '전체' }, value) + options(choices, value) + '</select></label>';
}

function tagChip(kind, text, label) {
  return '<span class="tag ' + kind + '" title="' + escapeHtml(label) + '">' + escapeHtml(text) + '</span>';
}

function tags(record, { includeExtraMotifs = true } = {}) {
  const status = tagValue(record, 'status');
  const gender = tagValue(record, 'gender');
  const complexity = tagValue(record, 'complexity');
  return '<div class="tag-row">' +
    (labels.status[status] ? tagChip(status, labels.status[status], '곰의 위상') : '') +
    (labels.gender[gender] ? tagChip('gender', labels.gender[gender], '곰의 젠더') : '') +
    (labels.complexity[complexity] ? tagChip('complexity', '복잡도 ' + labels.complexity[complexity], '구조적 복잡도') : '') +
    motifList(record).map((motif) => tagChip('motif', labels.motifs[motif], '핵심 화소')).join('') +
    (includeExtraMotifs
      ? (record.tags.motifs?.other || []).map((motif) => tagChip('motif-extra', motif, '추가 화소')).join('')
      : '') +
    '</div>';
}

function getGroups(records) {
  return [...new Set(records.map(group))]
    .sort((a, b) => (a === unknownGroup) - (b === unknownGroup) || collator.compare(a, b));
}

function bookCover(record, position) {
  const status = tagValue(record, 'status');
  const name = title(record);
  const longTitle = Array.from(name).length > 28 ? ' long-title' : '';
  return '<a class="book-cover ' + escapeHtml(status) + longTitle + '" data-position="' + position +
    '" draggable="false" tabindex="-1" href="' + storyLink(record) + '"><span class="book-series">' +
    escapeHtml(collectionLabel(record)) + '</span><span class="book-title-slot"><span class="book-title">' +
    escapeHtml(name) + '</span></span><span class="book-meta"><span class="book-id">' + escapeHtml(record.id) +
    '</span><span>' + escapeHtml(tagLabel(record, 'status')) + '</span></span></a>';
}

function mountShelf(container, onMove) {
  const stage = container.querySelector('.book-stage');
  const caption = container.querySelector('.shelf-caption');
  const controls = container.querySelector('.shelf-controls');
  const open = container.querySelector('.shelf-open');
  const previous = controls.querySelector('[data-move="-1"]');
  const next = controls.querySelector('[data-move="1"]');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const covers = new Map();
  let matches = [];
  let selected = 0;
  let position = 0;
  let animation = null;
  let destination = 0;
  let drag;
  let suppressClick = false;
  let wheelTimer;
  let wheelPosition;

  const clamp = (value) => Math.max(0, Math.min(value, matches.length - 1));
  const pixelsPerBook = () => Math.max(120, Math.min(260, stage.clientWidth * 0.22));
  const limitGesture = (distance) => Math.max(-1, Math.min(1, distance));
  const gestureSelection = (distance) => selected + Math.sign(distance) * Math.floor(Math.abs(distance) + 0.58);

  function draw(value) {
    position = value;
    const start = Math.max(0, 1 - value);
    const end = Math.max(0, 1 - (matches.length - 1 - value));
    stage.style.setProperty('--shelf-offset', (matches.length > 1 ? 23 * (end - start) : 0) + 'cqw');
    const first = Math.max(0, Math.floor(value) - 2);
    const last = Math.min(matches.length - 1, Math.ceil(value) + 2);
    for (const [index, cover] of covers) {
      if ((index >= first && index <= last) || index === selected) continue;
      cover.remove();
      covers.delete(index);
    }
    for (let index = first; index <= last; index++) {
      if (!covers.has(index)) {
        stage.insertAdjacentHTML('beforeend', bookCover(matches[index], index));
        covers.set(index, stage.lastElementChild);
      }
    }
    for (const [index, cover] of covers) {
      const offset = index - value;
      const distance = Math.abs(offset);
      const near = Math.min(distance, 1);
      const far = Math.max(0, Math.min(distance, 3) - 1);
      const shift = Math.sign(offset) * (24 * near + 18 * far);
      cover.style.setProperty('--x', shift + 'cqw');
      cover.style.setProperty('--angle', -Math.sign(offset) * (15 * near + 8 * far) + 'deg');
      cover.style.setProperty('--scale', String(1 - 0.11 * near - 0.1 * far));
      cover.style.setProperty('--depth', String(100 - Math.round(distance * 20)));
      cover.style.setProperty('--visibility', String(Math.max(0, Math.min(1, 3 - distance))));
      cover.style.setProperty('--mobile-visibility', String(Math.max(0, Math.min(1, 2 - distance))));
      cover.toggleAttribute('data-distant', distance >= 1.6);
      cover.toggleAttribute('data-offstage', distance >= 2.85);
      cover.tabIndex = index === selected ? 0 : -1;
      if (index === selected) cover.setAttribute('aria-current', 'true');
      else cover.removeAttribute('aria-current');
    }
  }

  function stopGlide() {
    cancelAnimationFrame(animation);
    animation = null;
  }

  function glideTo(target) {
    destination = target;
    if (reducedMotion.matches || Math.abs(target - position) < 0.002) {
      stopGlide();
      draw(target);
      return;
    }
    if (animation !== null) return;
    let lastFrame = performance.now();
    function frame(now) {
      animation = null;
      if (!stage.isConnected) return;
      const elapsed = Math.max(0, Math.min(32, now - lastFrame));
      lastFrame = now;
      const remaining = destination - position;
      if (Math.abs(remaining) < 0.004) {
        draw(destination);
        return;
      }
      const easedStep = Math.abs(remaining) * (1 - Math.exp(-elapsed / 72));
      const step = Math.min(easedStep, elapsed / 295);
      draw(position + Math.sign(remaining) * step);
      animation = requestAnimationFrame(frame);
    }
    animation = requestAnimationFrame(frame);
  }

  function updateCaption() {
    const record = matches[selected];
    caption.textContent = record ? (selected + 1) + ' / ' + matches.length + ' · ' + title(record) : '';
    open.hidden = !record;
    if (record) open.href = storyLink(record);
    previous.setAttribute('aria-disabled', String(selected === 0));
    next.setAttribute('aria-disabled', String(selected >= matches.length - 1));
  }

  function move(target, jump = false) {
    clearTimeout(wheelTimer);
    wheelPosition = undefined;
    if (!matches.length || !stage.isConnected) return;
    const focusCover = stage.contains(document.activeElement) && document.activeElement !== stage;
    const old = selected;
    selected = clamp(target);
    if (jump) stopGlide();
    draw(jump ? selected : position);
    updateCaption();
    if (!jump) glideTo(selected);
    if (focusCover) (covers.get(selected) || stage).focus({ preventScroll: true });
    if (selected !== old) onMove(matches[selected].id);
  }

  controls.addEventListener('click', (event) => {
    const { move: step } = event.target.dataset;
    if (step) move(selected + Number(step));
  });
  stage.addEventListener('keydown', (event) => {
    const targets = { ArrowLeft: selected - 1, ArrowRight: selected + 1, Home: 0, End: matches.length - 1 };
    if (!Object.hasOwn(targets, event.key) || event.metaKey || event.altKey || event.ctrlKey) return;
    event.preventDefault();
    move(targets[event.key], event.key === 'Home' || event.key === 'End');
  });
  stage.addEventListener('click', (event) => {
    const cover = event.target.closest('.book-cover');
    if (!cover) return;
    if (suppressClick) {
      event.preventDefault();
      return;
    }
    const index = Number(cover.dataset.position);
    if (index !== selected && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      move(index, true);
    }
  });
  stage.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || matches.length < 2) return;
    suppressClick = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false };
  });
  stage.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x;
    if (!drag.active) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(event.clientY - drag.y)) return;
      clearTimeout(wheelTimer);
      wheelPosition = undefined;
      stopGlide();
      drag.active = true;
      drag.origin = position;
      stage.setPointerCapture(event.pointerId);
      stage.classList.add('dragging');
    }
    drag.travel = limitGesture(-dx / pixelsPerBook());
    draw(clamp(drag.origin + drag.travel));
  });
  stage.addEventListener('pointerup', (event) => {
    if (event.pointerId !== drag?.id) return;
    const release = drag;
    drag = undefined;
    if (!release.active) return;
    suppressClick = true;
    stage.classList.remove('dragging');
    move(gestureSelection(release.travel));
    setTimeout(() => { suppressClick = false; }, 0);
  });
  stage.addEventListener('pointercancel', () => {
    if (drag?.active) move(gestureSelection(drag.travel));
    drag = undefined;
    stage.classList.remove('dragging');
  });
  container.addEventListener('wheel', (event) => {
    if (event.ctrlKey || matches.length < 2 || drag?.active) return;
    const delta = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
    if (!delta || (!event.shiftKey && Math.abs(event.deltaX) <= Math.abs(event.deltaY))) return;
    if (event.cancelable) event.preventDefault();
    const pixels = event.deltaMode === 1 ? delta * 16 : event.deltaMode === 2 ? delta * stage.clientWidth : delta;
    // Keep a short lead ahead of the visible cover so more input can arrive while it is moving.
    const offset = (wheelPosition ?? selected) - position + limitGesture(pixels / pixelsPerBook());
    wheelPosition = clamp(position + Math.max(-1.75, Math.min(1.75, offset)));
    glideTo(wheelPosition);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => move(gestureSelection(wheelPosition - selected)), 95);
  }, { passive: false });

  return (records, currentId) => {
    clearTimeout(wheelTimer);
    stopGlide();
    wheelPosition = undefined;
    drag = undefined;
    stage.classList.remove('dragging');
    matches = records;
    selected = Math.max(0, records.findIndex((record) => record.id === currentId));
    covers.clear();
    stage.innerHTML = records.length ? '' : '<p class="shelf-empty">조건에 맞는 설화가 없습니다.</p>';
    draw(selected);
    updateCaption();
  };
}

function browse(params, view) {
  const isList = view === 'list';
  const region = getMapRegion(params.get('region'));
  const availableRecords = region ? recordsForRegion(data.records, region) : data.records;
  const viewTitle = isList ? '설화 목록' : '설화 책장';
  const requestedOrder = params.get('sort');
  const sortField = isList
    ? '<select id="list-sort" aria-label="목록 정렬">' +
      options(Object.fromEntries(Object.entries(listOrders).map(([key, order]) => [key, order.label])),
        Object.hasOwn(listOrders, requestedOrder) ? requestedOrder : 'id') + '</select>'
    : '';
  const content = isList
    ? '<div id="results"></div><div class="pagination" id="pagination"></div>'
    : '<div class="shelf" id="shelf"><div class="book-stage" tabindex="0" role="group" aria-label="책장. 가로 스와이프 또는 좌우 방향키로 설화 이동"></div>' +
      '<p class="shelf-caption" aria-live="polite"></p><div class="shelf-controls">' +
      '<button class="action" type="button" data-move="-1">이전 책</button>' +
      '<a class="action shelf-open" href="#browse">설화 펼치기</a>' +
      '<button class="action" type="button" data-move="1">다음 책</button></div></div>';
  app.innerHTML =
    '<section aria-labelledby="catalogue-heading"><div class="results-bar"><h2 id="catalogue-heading">' + viewTitle + '</h2>' +
    '<form id="filters" class="browse-tools' + (isList ? ' has-sort' : '') + '" role="search" aria-label="설화 검색">' +
    '<input name="q" aria-label="검색어" type="search" placeholder="제목, 본문, 화소 등 검색" value="' +
    escapeHtml(params.get('q')) + '">' + sortField +
    '<details class="filter-disclosure"><summary class="action"><span id="filter-label">필터</span></summary>' +
    '<div class="filters">' +
    selectField('group', '전승 집단', Object.fromEntries(getGroups(data.records).map((name) => [name, name])), params) +
    selectField('status', '곰의 위상', labels.status, params) +
    selectField('gender', '곰의 젠더', labels.gender, params) +
    selectField('complexity', '구조적 복잡도', labels.complexity, params) +
    selectField('nature', '자료 유형', labels.nature, params) +
    '<fieldset><legend>핵심 화소 모두 포함</legend><div class="checks">' +
    Object.entries(labels.motifs).map(([code, label]) =>
      '<label><input type="checkbox" name="motif" value="' + code + '"' +
      (params.getAll('motif').includes(code) ? ' checked' : '') + '> ' + label + '</label>'
    ).join('') + '</div></fieldset><div class="filter-actions"><button class="action" type="reset">필터 초기화</button></div></div></details></form>' +
    '</div><div class="catalogue-context"><p id="result-count" role="status"></p>' +
    (isList ? '' : '<p>좌우로 넘기고 표지를 눌러 읽기</p>') +
    (params.get('from') === 'distribution' ? '<a href="' +
      escapeHtml(catalogueUrl(new URLSearchParams(params.has('nature') ? { nature: params.get('nature') } : {}), 'distribution')) +
      '">화소 분포로 돌아가기</a>' : '') +
    '</div>' + (region ? '<p class="map-list-context"><a href="' +
      escapeHtml(mapUrl(region.id === 'unmapped' ? null : region.id, params.get('zoom'), mapTagParams(params))) +
      '">지도로 돌아가기</a> · ' +
      escapeHtml(region.name) + ' · <a href="#list">전체 설화 목록</a></p>' : '') + content + '</section>';

  const form = document.querySelector('#filters');
  const sort = document.querySelector('#list-sort');
  const results = document.querySelector('#results');
  const pagination = document.querySelector('#pagination');
  let currentPage = Number(params.get('page')) || 1;
  let currentBook = params.get('book');
  let browseQuery = new URLSearchParams();
  const showShelf = isList ? null : mountShelf(document.querySelector('#shelf'), (id) => {
    currentBook = id;
    browseQuery.set('book', id);
    rememberCatalogue(browseQuery, view);
  });

  function update() {
    const query = new URLSearchParams();
    for (const [key, value] of new FormData(form)) {
      if (value.trim()) query.append(key, value.trim());
    }
    const filterCount = query.size - Number(query.has('q'));
    document.querySelector('#filter-label').textContent = filterCount ? '필터 · ' + filterCount + '개 적용' : '필터';
    const terms = normalize(query.get('q') || '').split(' ').filter(Boolean);
    if (region) {
      query.set('region', region.id);
      if (params.get('zoom') === 'korea') query.set('zoom', 'korea');
    }
    if (params.get('from') === 'distribution') query.set('from', 'distribution');
    const matches = filterByTags(availableRecords, query).filter((record) =>
      (!query.has('group') || group(record) === query.get('group')) &&
      (!query.has('nature') || record.source.text_nature === query.get('nature')) &&
      terms.every((term) => record.searchText.includes(term))
    );
    if (currentBook && matches.some((record) => record.id === currentBook)) query.set('book', currentBook);
    document.querySelector('#result-count').textContent = matches.length + '편';
    browseQuery = query;
    if (showShelf) {
      rememberCatalogue(query, view);
      showShelf(matches, currentBook);
      return;
    }
    listOrder = sort.value;
    const compare = listOrders[listOrder].compare;
    if (compare) {
      query.set('sort', listOrder);
      matches.sort((a, b) => compare(a, b) || collator.compare(a.id, b.id));
    }
    const pages = Math.max(1, Math.ceil(matches.length / pageSize));
    currentPage = Math.min(Math.max(1, Math.trunc(currentPage)), pages);
    if (currentPage > 1) query.set('page', currentPage);
    rememberCatalogue(query, view);
    results.innerHTML = matches.length
      ? '<div class="grid">' + matches.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(card).join('') + '</div>'
      : '<p class="panel">조건에 맞는 설화가 없습니다. 검색어나 필터를 바꿔보세요.</p>';
    pagination.innerHTML = (pages > 1 ?
      '<button type="button" class="action" data-step="-1"' + (currentPage === 1 ? ' disabled' : '') + '>이전</button><span>' +
      currentPage + ' / ' + pages + '</span><button type="button" class="action" data-step="1"' +
      (currentPage === pages ? ' disabled' : '') + '>다음</button>' : '');
  }

  function refilter() {
    currentPage = 1;
    currentBook = null;
    update();
  }
  form.addEventListener('submit', (event) => { event.preventDefault(); refilter(); });
  form.addEventListener('input', (event) => {
    if (event.target === sort) {
      currentPage = 1;
      update();
    } else {
      refilter();
    }
  });
  form.addEventListener('reset', (event) => {
    event.preventDefault();
    for (const select of form.querySelectorAll('.filters select')) select.value = '';
    for (const box of form.querySelectorAll('input[type="checkbox"]')) box.checked = false;
    refilter();
  });
  const disclosure = form.querySelector('.filter-disclosure');
  disclosure.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !disclosure.open) return;
    disclosure.open = false;
    disclosure.querySelector('summary').focus();
  });
  pagination?.addEventListener('click', (event) => {
    if (!event.target.dataset.step) return;
    const step = event.target.dataset.step;
    currentPage += Number(step);
    update();
    const next = document.querySelector('[data-step="' + step + '"]:enabled')
      || document.querySelector('[data-step]:enabled');
    next?.focus({ preventScroll: true });
    results.scrollIntoView({ block: 'start' });
  });
  update();
}

function card(record) {
  return '<article class="card"><p class="record-id">' + escapeHtml(record.id) + '</p>' +
    '<div class="record-main"><h3><a href="' + storyLink(record) + '">' + escapeHtml(title(record)) + '</a></h3>' +
    '<p class="metadata">' + escapeHtml(group(record)) + ' · ' +
    escapeHtml(labels.nature[record.source.text_nature]) + '</p>' + tags(record) + '</div>' +
    (record.source.citation ? '<p class="record-source"><strong>출전</strong> ' +
      escapeHtml(record.source.citation) + '</p>' : '') + '</article>';
}

function judgments(record) {
  return [
    ['곰의 위상', tagLabel(record, 'status'), record.tags.bear_status],
    ['곰의 젠더', tagLabel(record, 'gender'), record.tags.bear_gender],
    ['구조적 복잡도', tagLabel(record, 'complexity'), record.tags.complexity],
    ['핵심 화소', motifList(record).map((code) => labels.motifs[code]).join(' · ') ||
      (record.tags.status === 'untagged' ? '미태깅' : '기록 없음'), record.tags.motifs],
  ];
}

function judgment(label, entry = {}) {
  return '<strong>' + escapeHtml(label) + '</strong>' +
    (entry.evidence ? '<p class="evidence">' + escapeHtml(entry.evidence) + '</p>' : '') +
    (entry.reason && entry.reason !== entry.evidence ? '<p class="evidence">판단불가 사유 ' + escapeHtml(entry.reason) + '</p>' : '');
}

function storyParagraphs(value) {
  return '<div class="story-text">' + value.trim().split(/\r?\n(?:[ \t]*\r?\n)+/)
    .map((paragraph) => '<p>' + escapeHtml(paragraph) + '</p>').join('') + '</div>';
}

function detail(record, params) {
  const location = record.location || {};
  const source = record.source;
  const mainKey = ['normalized', 'original', 'cleaned'].find((key) => record.text[key]);
  const extraLayers = [
    ['original', '채록 원문 보기 (조사자·청중 메모 포함)', source.text_nature === 'oral_transcript' && mainKey !== 'original'],
    ['translation_en', '영문 번역', true],
  ].filter(([key, , shown]) => shown && record.text[key]);
  const citations = record.alternate_sources || [];
  const related = (record.same_as || []).map((id) => index.get(id)).filter(Boolean);
  const fromMap = params.get('from') === 'map';
  const backLabel = fromMap ? '지도로 돌아가기' : catalogueView === 'list' ? '목록으로 돌아가기' : '책장으로 돌아가기';
  const backUrl = fromMap ? mapUrl(params.get('region'), params.get('zoom'), mapTagParams(params)) : catalogueHash;
  const relatedStoryQuery = fromMap ? '?' + params : '';
  app.innerHTML = '<article class="detail reading-detail ' + escapeHtml(tagValue(record, 'status')) +
    '"><div class="toolbar"><a class="back-link" href="' + escapeHtml(backUrl) +
    '"><span aria-hidden="true">←</span> ' + backLabel +
    '</a><span class="reading-category">' + escapeHtml(collectionLabel(record)) + '</span>' +
    '</div><div class="reading-spread"><div class="reading-page reading-story">' +
    heading(title(record), record.id) +
    '<section><h3>본문</h3>' +
    (record.supplement_id && source.citation_type ?
      '<p class="muted">' + escapeHtml(source.citation_type) + '</p>' : '') +
    (mainKey ? storyParagraphs(record.text[mainKey]) : '<p>등록된 본문이 없습니다.</p>') +
    extraLayers.map(([key, label]) => '<details class="text-layer"><summary>' + escapeHtml(label) +
      '</summary>' + storyParagraphs(record.text[key]) + '</details>').join('') + '</section></div>' +
    '<div class="reading-page reading-notes"><section><h3>출전과 전승</h3><dl class="details-grid">' +
    detailLine('출전', source.citation) + detailLine('자료 유형', labels.nature[source.text_nature]) +
    detailLine('자료군', collectionLabel(record)) + detailLine('단행본 검토표 ID', record.supplement_id) +
    detailLine('전승 집단', group(record)) +
    detailLine('전승 집단 원표기', sourceGroup(record) !== group(record) ? sourceGroup(record) : '') +
    detailLine('수록 문헌', source.cited_in) + detailLine('원제', record.title?.orig !== title(record) ? record.title?.orig : '') +
    detailLine('채록지 표기', location.admin_text) + detailLine('현재 행정구역', location.admin_current) +
    detailLine('설화 배경·전승지 표기', location.story_place_text) + detailLine('자료 연도', record.period?.year) +
    '</dl></section><section><h3>태그와 판정 근거</h3><dl class="details-grid">' +
    judgments(record).map(([name, value, entry]) => '<div><dt>' + name + '</dt><dd>' + judgment(value, entry) + '</dd></div>').join('') +
    detailLine('추가 화소', record.tags.motifs?.other?.join(' · ')) +
    detailLine('검토 수정', record.reviewNote) +
    '</dl></section>' +
    (citations.length || related.length ? '<section><h3>연결된 출전과 설화</h3><ul>' +
      citations.map((entry) => '<li>' + escapeHtml(entry.id) + ' · ' + escapeHtml(entry.citation) +
        (entry.cited_in ? ' · ' + escapeHtml(entry.cited_in) : '') + '</li>').join('') +
      related.map((item) => '<li><a href="' + escapeHtml(storyLink(item) + relatedStoryQuery) + '">' +
        escapeHtml(title(item)) + '</a></li>').join('') +
      '</ul></section>' : '') + '</div></div></article>';
}

function distribution(params) {
  app.innerHTML = '<div class="heading distribution-heading"><h2>화소 분포</h2>' +
    '<form id="distribution-filters">' + selectField('nature', '자료 유형', labels.nature, params) + '</form></div>' +
    '<div class="distribution-meta"><p class="distribution-key"><strong>1/5</strong> 5편 중 1편에 해당 화소 등장 ' +
    '<span class="muted">· 수치를 눌러 설화 보기</span></p>' +
    '<p class="muted" id="distribution-count" role="status"></p></div><div id="matrix"></div>';
  const form = document.querySelector('#distribution-filters');

  function update(event) {
    const nature = form.elements.nature.value;
    const query = new URLSearchParams();
    if (nature) query.set('nature', nature);
    history.replaceState(null, '', '#distribution' + (query.size ? '?' + query : ''));
    const pool = nature ? data.records.filter((r) => r.source.text_nature === nature) : data.records;
    const records = pool.filter((r) => r.count_in_distribution !== false);
    const merged = pool.length - records.length;
    document.querySelector('#distribution-count').textContent = '비교 대상 ' + records.length + '건' +
      (merged ? ' (같은 설화의 다른 발췌 ' + merged + '건은 한 번만 셈)' : '') + ' · 한 설화의 화소는 복수 집계';
    document.querySelector('#matrix').innerHTML = records.length ?
      '<div class="table-wrap" tabindex="0" aria-label="전승 집단별 화소 분포"><table class="distribution' + (event ? ' changed' : '') + '"><thead><tr><th scope="col">전승 집단</th>' +
      Object.values(labels.motifs).map((name) => '<th scope="col">' + name + '</th>').join('') + '</tr></thead><tbody>' +
      getGroups(records).map((name) => {
        const rows = records.filter((r) => group(r) === name);
        return '<tr><th scope="row">' + escapeHtml(name) + '</th>' + Object.keys(labels.motifs).map((motif) => {
          const count = rows.filter((r) => motifList(r).includes(motif)).length;
          const linkParams = new URLSearchParams(query);
          linkParams.set('from', 'distribution');
          linkParams.set('group', name);
          linkParams.set('motif', motif);
          const percent = Math.round(count * 100 / rows.length);
          const accessible = name + ' ' + labels.motifs[motif] + ' ' + count + '/' + rows.length + '건';
          return '<td><a style="--strength:' + percent + '%" href="' + escapeHtml(catalogueUrl(linkParams)) +
            '" aria-label="' + escapeHtml(accessible) + '">' + count + ' / ' + rows.length + '</a></td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>' : '<p class="panel">조건에 맞는 설화가 없습니다.</p>';
  }
  form.addEventListener('change', update);
  update();
}

function method() {
  const { absent = 0, pending = 0, publication = 0 } = data.exclusions;
  const count = data.records.length;
  const added = data.records.filter((record) => record.supplement_id).length;
  app.innerHTML = `
    <article class="method">
      ${heading('분류 기준')}
      <section class="method-section" aria-labelledby="method-status">
        <header class="method-label"><h3 id="method-status">곰의 위상</h3><span>하나 선택</span></header>
        <dl class="method-status">
          <div class="method-sacred"><dt>신성성</dt><dd>신으로 좌정하거나 신성성을 지닌 곰</dd></div>
          <div class="method-neutral"><dt>인간성/중립성</dt><dd>인간적이거나 중립적인 곰. 폭력이나 비극을 동반하지 않는 신성의 상실도 포함</dd></div>
          <div class="method-monstrous"><dt>괴물성</dt><dd>폭력·괴물성·신성의 상실이 두드러지는 곰</dd></div>
        </dl>
      </section>

      <div class="method-pair">
        <section class="method-section" aria-labelledby="method-motifs">
          <header class="method-label"><h3 id="method-motifs">화소</h3><span>복수 선택</span></header>
          <ul class="method-motifs" aria-label="핵심 화소">
            ${Object.values(labels.motifs).map((label) => '<li class="tag motif">' + escapeHtml(label) + '</li>').join('')}
          </ul>
          <p class="method-note">그 밖의 화소는 추가로 기록</p>
        </section>
        <section class="method-section" aria-labelledby="method-gender">
          <header class="method-label"><h3 id="method-gender">곰의 젠더</h3><span>하나 선택</span></header>
          <dl class="method-genders">
            <div><dt>여성</dt></div>
            <div><dt>남성</dt></div>
            <div><dt>양성</dt><dd>여성과 남성 곰 모두 등장</dd></div>
            <div><dt>젠더리스</dt><dd>본문에 성별 단서 없음</dd></div>
          </dl>
        </section>
      </div>

      <section class="method-section" aria-labelledby="method-complexity">
        <header class="method-label"><h3 id="method-complexity">구조적 복잡도</h3><span>1~5 중 하나 선택</span></header>
        <ol class="method-scale" role="list">
          <li><span>1</span>단일 에피소드</li>
          <li><span>2</span>두 에피소드 또는 단순한 인과</li>
          <li><span>3</span>세 에피소드 이상이 연결됨</li>
          <li><span>4</span>지명 유래·삽입담으로 층위 추가</li>
          <li><span>5</span>다른 설화 유형이나 층위가 결합</li>
        </ol>
      </section>

      <p class="method-principle">본문 근거를 바탕으로 주어진 기준에서 먼저 분류합니다. 위상·젠더·복잡도의 판정이 어려울 때만 <strong>판단불가</strong>를 쓰고 사유를 기록합니다.</p>

      <details class="method-scope">
        <summary><strong>자료 범위와 집계 기준</strong><span>설화 ${count}편</span></summary>
        <div class="method-scope-body">
          <p>통합 태깅본 ${data.source_count}건 중 ${count - added}편과 단행본 보완 설화 ${added}편을 제공합니다. 곰 미등장 ${absent}건과 등장 여부 보류 ${pending}건은 집계에서 제외했습니다. ${publication ? `곽진석(2011) 논문과 러시아어 문헌을 바탕으로 한 ${publication}건도 수록 범위에서 제외했습니다.` : ''}</p>
          <p>곰의 위상은 장르적 위계 항목을 대신합니다.</p>
        </div>
      </details>
    </article>`;
}

function route(moveFocus = false) {
  unmountRegionMap();
  const [path, query = ''] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  const pane = path.split('/')[0] || 'home';
  if (pane === 'story' && (activeRoute === 'browse' || activeRoute === 'list')) {
    readingOrigin = { hash: catalogueHash, scroll: window.scrollY, record: path.slice(6) };
  }
  const returnTo = activeRoute === 'story' && location.hash === readingOrigin?.hash ? readingOrigin : null;
  activeRoute = pane;
  hero.hidden = pane !== 'home';
  app.hidden = pane === 'home';
  const activePane = pane === 'story' ? (params.get('from') === 'map' ? 'map' : catalogueView) : pane;
  for (const link of document.querySelectorAll('nav a')) {
    if ((link.dataset.catalogue || link.hash.slice(1)) === activePane) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (pane === 'home') app.replaceChildren();
  else if (pane === 'browse' || pane === 'list') browse(params, pane);
  else if (pane === 'distribution') distribution(params);
  else if (pane === 'method') method();
  else if (pane === 'map') {
    app.innerHTML = '<section class="map-section"></section>';
    mountRegionMap(app.firstElementChild, params, data.records, {
      escapeHtml, title, groupName: group, mapTagParams, filterByTags,
      renderStoryTags: (record) => tags(record, { includeExtraMotifs: false }),
      renderTagFields: (filters) => mapTagFields.map(([key, label, choices]) =>
        selectField(key, label, choices, filters)).join(''),
      storyLink: (record, region, zoom, filters) => {
        const query = new URLSearchParams(filters);
        query.set('from', 'map');
        query.set('region', region);
        if (zoom === 'korea') query.set('zoom', 'korea');
        return storyLink(record) + '?' + query;
      },
      listLink: (region, groupName, zoom, filters) => {
        const query = new URLSearchParams(filters);
        query.set('region', region);
        if (zoom === 'korea') query.set('zoom', 'korea');
        if (groupName) query.set('group', groupName);
        return catalogueUrl(query, 'list');
      },
    });
  }
  else if (pane === 'story' && index.has(path.slice(6))) detail(index.get(path.slice(6)), params);
  else app.innerHTML = heading('페이지를 찾을 수 없습니다.') + '<a href="#browse">설화 탐색으로 이동</a>';
  const pageHeading = pane === 'home' ? hero.querySelector('h1') : app.querySelector('h2');
  document.title = pane === 'home' ? archiveName : pageHeading.textContent + ' | ' + archiveName;
  if (moveFocus) {
    pageHeading.setAttribute('tabindex', '-1');
    if (returnTo) {
      const selector = 'a[href="#story/' + CSS.escape(returnTo.record) + '"]';
      const entry = app.querySelector(pane === 'browse' ? '.book-cover[aria-current]' : '.card ' + selector);
      (entry || pageHeading).focus({ preventScroll: true });
      window.scrollTo(0, returnTo.scroll);
    } else {
      window.scrollTo(0, 0);
      pageHeading.focus({ preventScroll: true });
    }
  }
}

try {
  const [response, names, corrections, supplement] = await Promise.all([
    fetch('./data/archive.json?v=3'), loadGroupNames(), loadCorrections(), loadSiberianSupplement(),
  ]);
  if (!response.ok) throw new Error('HTTP ' + response.status);
  groupNames = names;
  data = await response.json();
  data.records.push(...supplement.records.map((record) => ({ ...record, supplement_id: record.legacy_id })));
  applyCorrections(data.records, corrections);
  data.records.sort((a, b) => collator.compare(a.id, b.id));
  index = new Map(data.records.map((record) => {
    record.searchText = normalize([
      record.id, record.supplement_id, title(record), record.title?.orig, group(record), sourceGroup(record),
      record.source.citation, record.source.cited_in, collectionLabel(record),
      record.location?.admin_text, record.location?.story_place_text,
      ...Object.values(record.text), ...motifList(record).map((code) => labels.motifs[code]),
      ...(record.tags.motifs?.other || []),
    ].filter(Boolean).join(' '));
    return [record.id, record];
  }));
  window.addEventListener('hashchange', () => {
    if (location.hash === '#main') return;
    route(true);
  });
  route();
} catch (error) {
  app.innerHTML = '<p class="notice" role="alert">자료를 불러오지 못했습니다. 로컬에서는 HTTP 서버로 아카이브를 열어주세요.</p>';
  console.error(error);
} finally {
  app.removeAttribute('aria-busy');
}
