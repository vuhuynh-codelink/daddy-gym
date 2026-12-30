import { DAYS, MUSCLES, GOALS, cal, sumMacros, calculateMacros, foodPortionGrams, foodPortionLimit, foodMealName, dateKey, addDays, monday, weekRows, removeLegacyRir, validData } from './model.mjs?v=custom-meals-1';
import {
  connectSupabase, loadGymProfiles, createSharedGymProfile, loadGymData, saveGymData, loadGymFoodCatalog, loadGymWorkoutVolume, loadGymDailyVolume,
  loadGymThumbnails, saveGymThumbnail, thumbnailSlots, thumbnailTypes, thumbnailLimit,
} from './gym-cloud.mjs?v=daily-volume-1';
import {attachFoodForm} from './food-form.mjs?v=custom-meals-1';

const activeProfileKey = 'daddy-gym-shared-profile';
const addProfileOption = 'add-profile';
let today = dateKey();
let currentWeek = monday(today);
const makeOverviewDates = () => DAYS.map((day,index)=>{
  const date = addDays(currentWeek,index);
  const shortDate = date.slice(5).split('-').reverse().join('/');
  return [date,(date===today?'Hôm nay · ':day+' · ')+shortDate];
});
let overviewDates = makeOverviewDates();
const $ = selector => document.querySelector(selector);
const view = $('#view');
const dialog = $('#dialog');
const trackingDialog = $('#tracking-dialog');
const trackingList = $('#tracking-list');
const pageSelect = $('#page-select');
const profileSelect = $('#profile-select');
const number = (value, precision=0) => new Intl.NumberFormat('vi-VN',{maximumFractionDigits:precision}).format(value);
const macros = (value,precision=1) => number(value,precision)+' g';
const fullDate = date => date.split('-').reverse().join('/');
const uid = () => crypto.randomUUID();
const escape = value => String(value ?? '').replace(/[&<>"']/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const opts = (items, selected) => items.map(item => {
  const [value,label] = Array.isArray(item) ? item : [item,item];
  return '<option value="'+escape(value)+'"'+(String(value)===String(selected)?' selected':'')+'>'+escape(label)+'</option>';
}).join('');
const icons = {
  date:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 11h18"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  edit:'<path d="m4 16-1 5 5-1L20 8l-4-4zm10-10 4 4"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  flame:'<path d="M13 3c2 5-2 6-2 9 2-1 3-3 4-5 3 3 4 5 4 8a7 7 0 1 1-14 0c0-4 4-7 8-12z"/>',
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[name]+'</svg>';
const nutritionEnabled = false;
const labels = {home:'Tổng quan',plan:'Lịch tập',...(nutritionEnabled ? {food:'Dinh dưỡng'} : {}),settings:'Cài đặt'};
const iconButton = (type,action,title,id='') => '<button type="button" class="ghost icon-only" data-action="'+action+'" data-id="'+escape(id)+'" aria-label="'+title+'" title="'+title+'">'+icon(type)+'</button>';
const primary = (action,label,id='') => '<button type="button" class="primary" data-action="'+action+'" data-id="'+escape(id)+'">'+icon('plus')+label+'</button>';

let profiles = [];
let activeProfile = null;
let state;
let cloudClient;
let foodCatalogRequest;
let overviewDate = today;
let overviewVolumeRequest;
let dailyVolumeRequest;
let cloudRevision = null;
let cloudLoading = true;
let saving = false;
let thumbnailUrls = {};
let thumbnailStatus = '';
let thumbnailBusy = false;

let selectedDay = null;
let planWeek = currentWeek;
const makePlanWeeks = () => [0,1,2].map(offset=>{
  const start = addDays(currentWeek,-7*offset);
  return [start,(offset===0?'Tuần này':offset===1?'Tuần trước':'2 tuần trước')+' · '+fullDate(start)+' – '+fullDate(addDays(start,6))];
});
let planWeeks = makePlanWeeks();
const planDate = day => addDays(planWeek,day.weekDay);
function progressWorkoutSet(dayId,exerciseId,date) {
  return state.workouts.filter(row=>row.dayId===dayId && row.exerciseId===exerciseId && row.date===date).reduce((best,row)=>
    !best || row.weight>best.weight || (row.weight===best.weight && row.reps>best.reps) ? row : best,null);
}
function exerciseTrackingLog(session,exercise) {
  const date = planDate(session);
  const best = progressWorkoutSet(session.id,exercise.id,date);
  if (best) return 'Progress Log: '+number(best.weight,2)+' kg × '+best.reps+' rep';
  if (planWeek !== currentWeek) return 'No Tracking Log';
  const previous = lastWorkoutSet(session.id,exercise.id,addDays(date,-1));
  return previous ? 'Lasted Log: '+number(previous.weight,2)+' kg × '+previous.reps+' rep' : 'No Tracking Log';
}
function syncCalendar() {
  const nextToday = dateKey();
  if (nextToday === today || saving || dialog.open || trackingDialog.open) return false;
  const previousWeek = currentWeek;
  today = nextToday;
  currentWeek = monday(today);
  overviewDates = makeOverviewDates();
  planWeeks = makePlanWeeks();
  overviewDate = today;
  foodDate = today;
  if (currentWeek !== previousWeek) {
    planWeek = currentWeek;
    selectedDay = null;
  }
  return true;
}
function refreshCalendar() {
  if (syncCalendar()) render();
}
function updatePlanSelection() {
  const session = focusedDay();
  $('#plan-working-date').textContent = session ? fullDate(planDate(session)) : '—';
  $('#plan-exercises').innerHTML = planSessionContent(session);
}
const trackingPageSize = 50;
let trackingLimit = trackingPageSize;
let foodDate = today;
let toastTimer;
function toast(message) {
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent=''; },4200);
}
async function commit(next) {
  if (saving || cloudRevision === null) return false;
  const profile = activeProfile;
  saving = true;
  try {
    if (!validData(next)) {
      toast('Dữ liệu vượt giới hạn hoặc không hợp lệ.');
      return false;
    }
    const revision = await saveGymData(cloudClient,profile.id,cloudRevision,state,next);
    if (activeProfile !== profile) return false;
    cloudRevision = revision;
    state = next;
    return true;
  } catch (error) {
    if (activeProfile !== profile) return false;
    if (error.code === 'PT409') {
      dialog.close();
      await refreshCloud(profile);
      toast('Dữ liệu đã đổi ở thiết bị khác. Hãy mở lại mục vừa chỉnh rồi lưu lại.');
    } else {
      toast('Chưa lưu được lên Supabase. Hãy kiểm tra kết nối rồi thử lại.');
    }
    return false;
  } finally {
    saving = false;
  }
}

async function refreshCloud(profile) {
  cloudLoading = true;
  cloudRevision = null;
  render();
  try {
    const {revision, settings, workouts, foods} = await loadGymData(cloudClient,profile.id);
    if (activeProfile !== profile) return;
    const next = {version:1, goal:GOALS[0], targets:null, days:[], ...settings, workouts, foods};
    if (!revision || !validData(next)) throw new Error('Dữ liệu hồ sơ không hợp lệ.');
    state = removeLegacyRir(next);
    cloudRevision = revision;
  } catch {
    if (activeProfile === profile) toast('Không tải được dữ liệu từ Supabase.');
  } finally {
    if (activeProfile === profile) {
      cloudLoading = false;
      render();
    }
  }
}

function selectProfile(profile) {
  if (activeProfile === profile) return;
  dialog.close();
  trackingDialog.close();
  activeProfile = profile;
  cloudRevision = null;
  clearThumbnails();
  try {
    localStorage.setItem(activeProfileKey,profile.id);
  } catch { /* Vẫn dùng được hồ sơ khi trình duyệt chặn lưu lựa chọn. */ }
  selectedDay = null;
  planWeek = currentWeek;
  foodDate = today;
  void refreshCloud(profile);
  void refreshThumbnails(profile);
}

function clearThumbnails() {
  for (const url of Object.values(thumbnailUrls)) URL.revokeObjectURL(url);
  thumbnailUrls = {};
  thumbnailStatus = '';
  thumbnailBusy = false;
}

async function refreshThumbnails(user) {
  if (!user || thumbnailBusy) return;
  thumbnailBusy = true;
  thumbnailStatus = 'Đang tải ảnh…';
  if (route() === 'settings') render();
  try {
    const blobs = await loadGymThumbnails(cloudClient,user.id);
    if (activeProfile !== user) return;
    for (const url of Object.values(thumbnailUrls)) URL.revokeObjectURL(url);
    thumbnailUrls = Object.fromEntries(Object.entries(blobs).map(([slot,blob])=>[slot,URL.createObjectURL(blob)]));
    thumbnailStatus = '';
  } catch {
    if (activeProfile === user) thumbnailStatus = 'Không tải được ảnh trên Supabase.';
  } finally {
    if (activeProfile === user) {
      thumbnailBusy = false;
      if (route() === 'home' || route() === 'settings') render();
    }
  }
}

async function editThumbnail(slot,file) {
  const user = activeProfile;
  if (!user || thumbnailBusy || !Object.hasOwn(thumbnailSlots,slot)) return false;
  if (file && (!thumbnailTypes.includes(file.type) || !file.size || file.size > thumbnailLimit)) {
    thumbnailStatus = 'Chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB.';
    render();
    return false;
  }
  let previewUrl;
  let errorMessage = 'Chưa lưu được ảnh. Hãy thử lại.';
  thumbnailBusy = true;
  thumbnailStatus = file ? 'Đang lưu ảnh…' : 'Đang khôi phục ảnh có sẵn…';
  render();
  try {
    if (file) {
      previewUrl = URL.createObjectURL(file);
      const preview = new Image();
      preview.src = previewUrl;
      errorMessage = 'Không đọc được ảnh. Hãy chọn tệp ảnh khác.';
      await preview.decode();
    }
    if (activeProfile !== user) return false;
    errorMessage = file ? 'Chưa lưu được ảnh. Hãy thử lại.' : 'Chưa khôi phục được ảnh có sẵn. Hãy thử lại.';
    await saveGymThumbnail(cloudClient,user.id,slot,file);
    if (activeProfile !== user) return false;
    if (thumbnailUrls[slot]) URL.revokeObjectURL(thumbnailUrls[slot]);
    if (previewUrl) {
      thumbnailUrls[slot] = previewUrl;
      previewUrl = undefined;
    } else {
      delete thumbnailUrls[slot];
    }
    thumbnailStatus = file ? 'Đã lưu ảnh.' : 'Đã khôi phục ảnh có sẵn.';
    toast(thumbnailStatus);
    return true;
  } catch {
    if (activeProfile === user) thumbnailStatus = errorMessage;
    return false;
  } finally {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (activeProfile === user) {
      thumbnailBusy = false;
      if (route() === 'home' || route() === 'settings') render();
    }
  }
}

function thumbnailSettings() {
  if (!activeProfile) return '';
  const disabled = thumbnailBusy ? 'disabled' : '';
  const rows = Object.entries(thumbnailSlots).map(([slot,label])=>`
    <div class="stack-line">
      ${thumbnailUrls[slot] ? `<img class="thumbnail-preview" src="${escape(thumbnailUrls[slot])}" alt="Ảnh ${label} đã lưu" width="104" height="62">` : ''}
      <label class="field">Ảnh ${label}<input type="file" data-thumbnail="${slot}" accept="${thumbnailTypes.join(',')}" ${disabled}></label>
      ${thumbnailUrls[slot] ? `<div><button data-action="thumbnail-reset" data-id="${slot}" ${disabled}>Dùng ảnh có sẵn</button></div>` : ''}
    </div>`).join('');
  const retry = thumbnailStatus === 'Không tải được ảnh trên Supabase.'
    ? '<button data-action="thumbnail-reload">Thử tải ảnh lại</button>' : '';
  return `<section class="card">${info('Ảnh Tổng quan','Chọn ảnh để lưu vào hồ sơ đang mở. Hỗ trợ JPG, PNG và WebP tối đa 5 MB.')}
    <p class="small muted" role="status">${escape(thumbnailStatus)}</p>
    ${retry}<div class="stack">${rows}</div></section>`;
}

async function initializeCloud() {
  cloudLoading = true;
  render();
  try {
    cloudClient ||= await connectSupabase();
    profiles = await loadGymProfiles(cloudClient);
    if (!profiles.length) throw new Error('Chưa có hồ sơ dùng chung.');
    let savedId;
    try {
      savedId = localStorage.getItem(activeProfileKey);
    } catch { /* Vẫn dùng được hồ sơ mặc định. */ }
    selectProfile(profiles.find(profile=>profile.id === savedId) || profiles.find(profile=>profile.name === 'Vũ') || profiles[0]);
  } catch {
    cloudLoading = false;
    render();
  }
}

const workoutOnDate = date => state.days.find(day=>day.weekDay===Math.round((Date.parse(date)-Date.parse(currentWeek))/86400000));
const todayWork = () => workoutOnDate(today);
const sortedDays = () => [...state.days].sort((a,b) => a.weekDay-b.weekDay);
const loggedDay = date => state.foods.filter(entry => entry.date===date && !entry.planned);
const info = (title,body,action='') => '<div class="section-head"><div><h2>'+title+'</h2>'+(body?'<p class="small muted">'+body+'</p>':'')+'</div>'+action+'</div>';
const page = (title,body,action='') => '<div class="page-head"><div><h1>'+title+'</h1><p>'+body+'</p></div>'+action+'</div>';
const empty = copy => '<div class="empty">'+copy+'</div>';

const macroMeta = [['p','Protein','var(--gold)'],['c','Carb','var(--blue)'],['f','Fat','var(--pink)']];
function macroCard(eaten, target) {
  return `<div class="row between"><div class="big num">${number(cal(eaten),1)} <small>kcal</small></div><span class="small muted">${target?'Mục tiêu '+number(cal(target),1)+' kcal':'Chưa đặt mục tiêu'}</span></div>
    ${macroMeta.map(([id,label,color])=>`<div class="macro-item" style="--accent:${color}"><div class="row between small"><span class="sector"><i class="dot"></i>${label}</span><span class="num">${macros(eaten[id])}${target?' / '+macros(target[id]):''}</span></div><progress value="${target && target[id]>0?Math.min(eaten[id]/target[id],1):0}" max="1" aria-label="${label}"></progress></div>`).join('')}`;
}
function stat(name,value,unit,note,type) {
  return `<article class="card stat"><div class="row"><span class="tile-icon">${icon(type)}</span><span class="small muted">${name}</span></div><strong class="num">${value} <span>${unit}</span></strong><small class="description">${note}</small></article>`;
}
const heroCacheVersion = uid();
const imagePath = 'Image%20Data/';
const thumbnailPath = imagePath+'Thumbnails/';
const defaultHeroImage = thumbnailPath+'Default/hero.webp';
const heroImages = {
  chest:['Chest/hero-chest-pec-deck.webp','Chest/hero-chest-incline-press.webp'],
  back:['Back/hero-back-gym.webp','Back/hero-back-seated-row.webp'],
  legs:['Legs/hero-legs-hack-squat.webp'],
};
const heroGroups = new Map([
  ['Ngực','chest'],['Lưng','back'],['Đùi trước','legs'],['Đùi sau','legs'],['Mông','legs'],['Bắp chân','legs'],
]);
const heroNames = {
  'ngực':'chest',chest:'chest','lưng':'back',back:'back','chân':'legs',leg:'legs',legs:'legs',
};

function workoutHeroImage(session) {
  if (!session) return thumbnailUrls.default || defaultHeroImage;
  const nameMatch = session.name.toLocaleLowerCase('vi').match(/\b(ngực|chest|lưng|back|chân|legs?)\b/u);
  let group = nameMatch ? heroNames[nameMatch[0]] : null;
  if (!group) {
    const totals = new Map();
    for (const exercise of session.exercises) {
      const exerciseGroup = heroGroups.get(exercise.muscle);
      if (exerciseGroup) totals.set(exerciseGroup,(totals.get(exerciseGroup) ?? 0)+exercise.sets);
    }
    group = [...totals].sort((a,b) => b[1]-a[1])[0]?.[0];
  }
  const images = heroImages[group];
  if (!images) return thumbnailUrls.default || defaultHeroImage;
  if (thumbnailUrls[group]) return thumbnailUrls[group];
  // Mix the calendar day into a repeatable choice across renders and reloads.
  const dayIndex = Date.parse(today)/86400000;
  const fraction = (Math.imul(dayIndex,0x9e3779b1) >>> 0)/2**32;
  return thumbnailPath+images[Math.floor(fraction*images.length)];
}

const volumeLabels = {
  unlogged:'Chưa log',
  first:'Chưa có mốc',
  insufficient:'Thiếu volume',
  sufficient:'Đủ volume',
};

async function showOverviewVolume() {
  const badges = view.querySelectorAll('[data-exercise-volume]');
  if (!badges.length) return;
  const key = [activeProfile.id,overviewDate,cloudRevision].join('/');
  if (overviewVolumeRequest?.key !== key) {
    overviewVolumeRequest = {key,data:loadGymWorkoutVolume(cloudClient,activeProfile.id,overviewDate)};
  }
  const request = overviewVolumeRequest;
  try {
    const byExercise = new Map((await request.data).map(entry=>[entry.exercise_id,entry]));
    for (const badge of badges) {
      if (!badge.isConnected) continue;
      const entry = byExercise.get(badge.dataset.exerciseVolume);
      badge.dataset.volumeStatus = entry?.status ?? '';
      badge.textContent = entry?.status === 'partial'
        ? 'Tạm · Thiếu '+number(entry.missing_volume,2)+' kg'
        : volumeLabels[entry?.status] ?? 'Chưa tải được';
    }
  } catch {
    if (overviewVolumeRequest === request) overviewVolumeRequest = null;
    for (const badge of badges) {
      if (badge.isConnected) badge.textContent = 'Chưa tải được';
    }
  }
}

async function showDailyVolume() {
  const badge = view.querySelector('[data-daily-volume]');
  if (!badge) return;
  const key = [activeProfile.id,overviewDate,cloudRevision].join('/');
  if (dailyVolumeRequest?.key !== key) {
    dailyVolumeRequest = {key,data:loadGymDailyVolume(cloudClient,activeProfile.id,overviewDate)};
  }
  const request = dailyVolumeRequest;
  try {
    const data = await request.data;
    if (!badge.isConnected) return;
    badge.dataset.volumeStatus = data.status;
    badge.textContent = data.status === 'partial'
      ? 'Tạm · Thiếu '+number(data.missing_volume,2)+' kg'
      : ({first:'Chưa đủ mốc',no_schedule:'Không có lịch tập'}[data.status] ?? volumeLabels[data.status] ?? 'Chưa tải được');
    const card = badge.closest('.stat');
    card.querySelector('[data-daily-volume-value]').textContent = number(data.volume,2);
    if (!['first','no_schedule'].includes(data.status)) {
      const compared = data.compared_volume ?? data.volume;
      card.querySelector('[data-volume-baseline]').textContent = 'Mốc gần nhất · '+number(data.baseline_volume,2)+' kg';
      card.querySelector('[data-volume-target]').textContent = 'Mục tiêu +5% · '+number(data.target_volume,2)+' kg';
      if (compared !== data.volume) {
        card.querySelector('[data-volume-compared]').textContent = 'Có mốc · '+number(compared,2)+' kg';
      }
    }
  } catch {
    if (dailyVolumeRequest === request) dailyVolumeRequest = null;
    if (badge.isConnected) badge.textContent = 'Chưa tải được';
  }
}

function home() {
  const rows = weekRows(state.workouts,currentWeek);
  const session = todayWork();
  const image = workoutHeroImage(session);
  const heroImage = image.startsWith('blob:') ? image : `${image}?v=${heroCacheVersion}`;
  const overviewSession = workoutOnDate(overviewDate);
  const sessions = new Set(rows.map(row=>row.date+'|'+row.dayId)).size;
  const eaten = nutritionEnabled ? sumMacros(loggedDay(today)) : null;
  const exerciseRows = overviewSession?.exercises.map(exercise=>`
    <div class="work-row">
      <div><h3>${escape(exercise.name)}</h3></div>
      <span class="tag volume-badge" data-exercise-volume="${escape(exercise.id)}">Đang tải…</span>
    </div>`).join('');
  const scheduleControls = `<div class="row">
    <select id="overview-date" aria-label="Chọn ngày xem lịch tập">${opts(overviewDates,overviewDate)}</select>
    <a class="text-link" href="#plan">Xem lịch tập</a>
  </div>`;
  return `
    <div class="page-head home-head">
      <div class="home-greeting">
        <img class="home-logo" src="${imagePath}Logo/daddy-gym-logo.webp" alt="Daddy Gym" width="256" height="256">
        <div>
          <h1>Chào ${escape(activeProfile.name)}!</h1>
          <p>Theo dõi buổi tập${nutritionEnabled ? ', volume và dinh dưỡng' : ' và volume'} của bạn.</p>
        </div>
      </div>
      <span class="tag">${state.goal}</span>
    </div>
    <section class="hero" aria-label="Lịch tập hôm nay">
      <img class="hero-image${image===defaultHeroImage?' hero-image-default':''}" src="${escape(heroImage)}" alt="" fetchpriority="high">
      <div class="hero-inner">
      <div class="eyebrow">Lịch tập hôm nay</div>
      <h2>${session?escape(session.name):state.days.length?'Ngày nghỉ':'Chưa có lịch tập'}</h2>
    </div></section>
    <div class="stats${nutritionEnabled ? ' home-stats' : ''}">
      ${stat('Buổi đã tập',sessions,'buổi','Tuần này · '+state.days.length+' buổi theo plan','date')}
      ${stat('Working Set',rows.length,'set','Đã ghi trong tuần','layers')}
      <article class="card stat daily-volume-card">
        <div class="row"><span class="tile-icon">${icon('layers')}</span><span class="small muted">Tổng volume · ${fullDate(overviewDate).slice(0,5)}</span></div>
        <strong class="num"><span data-daily-volume-value>${number(state.workouts.filter(row=>row.date===overviewDate).reduce((total,row)=>total+row.weight*row.reps,0),2)}</span> <span>kg</span></strong>
        <small class="description muted" data-volume-compared></small>
        <small class="description muted" data-volume-baseline></small>
        <small class="description muted" data-volume-target></small>
        <span class="tag volume-badge daily-volume-status" data-daily-volume>Đang tải…</span>
      </article>
      ${nutritionEnabled ? stat('Năng lượng hôm nay',number(cal(eaten),1),'kcal',state.targets?'Mục tiêu '+number(cal(state.targets),1)+' kcal':'Chưa đặt mục tiêu','flame') : ''}
    </div>
    <div class="${nutritionEnabled ? "grid" : "stack"}">
      <section class="card overview-schedule">${info(overviewSession?escape(overviewSession.name):'Lịch tập','',scheduleControls)}
        ${exerciseRows||empty(overviewSession?'Buổi tập chưa có bài.':'Ngày này không có buổi tập.')}
      </section>
      ${nutritionEnabled ? `<section class="card macro-card">${info('Macro hôm nay','Protein, carb và fat đã ghi','<a class="text-link" href="#food">Dinh dưỡng</a>')}${macroCard(eaten,state.targets)}${state.targets?'':'<a class="button ghost" href="#food">'+icon('target')+'Đặt mục tiêu macro</a>'}</section>` : ''}
    </div>`;
}

// Match by exercise name so sessions can share the same reference image.
const sampleTrainingFiles = [
  'Chest press.png', 'dip.png', 'Incline press machine.png',
  'Pec deck.png', 'Shoulder fly machine.png', 'Shoulder press machine.png',
];
const sampleName = name => name.normalize('NFC').trim().toLocaleLowerCase('vi-VN');
const sampleTrainingImages = new Map(sampleTrainingFiles.map(file => [
  sampleName(file.replace(/\.[^.]+$/, '')),
  'Image%20Data/Sample%20Training/Day%201/'+encodeURIComponent(file),
]));
function openExerciseImage(id) {
  const exercise = focusedDay()?.exercises.find(item=>item.id===id);
  const src = exercise && sampleTrainingImages.get(sampleName(exercise.name));
  if (!src) return;
  const preview = $('#exercise-image-dialog');
  preview.querySelector('h2').textContent = exercise.name;
  const image = preview.querySelector('img');
  const error = preview.querySelector('[role=status]');
  error.hidden = true;
  image.hidden = false;
  image.onerror = () => {
    image.hidden = true;
    error.hidden = false;
  };
  image.alt = 'Ảnh mẫu '+exercise.name;
  image.src = src;
  preview.showModal();
}

const lastWorkoutSet = (dayId,exerciseId,through=today) =>
  state.workouts.filter(row=>row.dayId===dayId && row.exerciseId===exerciseId && row.date<=through)
    .reduce((latest,row)=>!latest || row.date>=latest.date ? row : latest,null);

function plan() {
  const days = sortedDays();
  const session = days.find(day=>day.id===selectedDay) || todayWork() || days[0];
  const controls = days.length ? `<div class="plan-controls">
    <label class="field"><select id="plan-week" aria-label="Chọn tuần tập">${opts(planWeeks,planWeek)}</select></label>
    <label class="field"><select id="plan-session" aria-label="Chọn buổi tập">${opts(days.map(day=>[day.id,DAYS[day.weekDay]+' · '+day.name]),session?.id)}</select></label>
    <div class="field plan-date"><strong id="plan-working-date" aria-live="polite">${fullDate(planDate(session))}</strong></div>
  </div>` : '';
  const actions = primary('new-day','Thêm buổi');
  return page('Lịch tập','Sắp xếp các buổi tập và ghi từng Working Set.',actions)+`
    ${controls}
    <section id="plan-exercises" class="card">
      ${planSessionContent(session)}
    </section>
    <div class="plan-history-actions"><button type="button" data-action="open-tracking-history">View tracking log history</button></div>`;
}

function planSessionContent(session) {
  const exercises = session?.exercises.map(e=>{
    const tracking = exerciseTrackingLog(session,e);
    return `<div class="work-row">
      <div>
        <h3><button type="button" class="exercise-link" data-action="new-set" data-id="${escape(e.id)}" aria-label="Ghi Working Set ${escape(e.name)}">${escape(e.name)}</button></h3>
        <small>${e.muscle} · ${e.sets} × ${escape(e.reps)} | ${tracking}</small>
        ${e.cue?'<p class="small muted">'+escape(e.cue)+'</p>':''}
      </div>
      <div class="row">${iconButton('edit','edit-exercise','Sửa bài tập',e.id)}${sampleTrainingImages.has(sampleName(e.name))?iconButton('image','exercise-image','Xem ảnh '+escape(e.name),e.id):''}</div>
    </div>`;
  }).join('');
  return `${session?info(escape(session.name),DAYS[session.weekDay],iconButton('edit','edit-day','Sửa buổi tập',session.id))+ (session.note?'<p class="muted small">'+escape(session.note)+'</p><br>':'')+(exercises||empty('Thêm bài tập cho buổi này.'))+'<div class="row" style="margin-top:14px">'+primary('new-exercise','Thêm bài')+'</div>':empty('Chưa có buổi tập.')}`;
}

function openTrackingHistory() {
  if (trackingDialog.open) return;
  trackingLimit = trackingPageSize;
  trackingDialog.showModal();
  renderTrackingHistory();
}

function renderTrackingHistory() {
  if (!trackingDialog.open) return;
  if (cloudRevision === null) {
    trackingList.innerHTML = empty(cloudLoading?'Đang tải lịch sử tập…':'Không tải được lịch sử tập.');
    return;
  }
  const ordered = [...state.workouts].reverse().sort((a,b)=>b.date.localeCompare(a.date));
  if (!ordered.length) {
    trackingList.innerHTML = empty('Chưa có set nào được ghi.');
    return;
  }
  const rows = ordered.slice(0,trackingLimit).map(row=>`
    <tr><td>${fullDate(row.date)}</td><td>${escape(row.name)}<br><small>${escape(row.dayName)} · ${row.muscle}</small></td>
    <td>${number(row.weight,2)}</td><td>${row.reps}</td><td>${number(row.weight*row.reps,2)} kg</td>
    <td>${iconButton('edit','edit-set','Sửa set',row.id)}</td></tr>`).join('');
  trackingList.innerHTML = `<div class="scroll"><table><thead><tr><th>Ngày</th><th>Bài tập</th><th>Kg</th><th>Rep</th>
    <th>Volume</th><th>Thao tác</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${ordered.length>trackingLimit?'<div class="form-actions"><button type="button" data-action="more-tracking-history">Xem thêm</button></div>':''}`;
}

function food() {
  const rows = state.foods.filter(entry=>entry.date===foodDate);
  const byMeal = new Map();
  for (const entry of rows) {
    const name = foodMealName(entry);
    const key = name.normalize('NFC').toLocaleLowerCase('vi');
    if (!byMeal.has(key)) byMeal.set(key,{name,entries:[]});
    byMeal.get(key).entries.push(entry);
  }
  const meals = [...byMeal.values()].reverse().map(({name,entries}) => {
    const planned = entries.filter(entry=>entry.planned);
    const plannedMacros = sumMacros(planned);
    const plannedSummary = planned.length ? `<p class="small muted" style="margin:.5rem 0"><b>Đã lên món</b> · ${number(cal(plannedMacros),1)} kcal · P ${macros(plannedMacros.p)} · C ${macros(plannedMacros.c)} · F ${macros(plannedMacros.f)}</p>` : '';
    return `<section class="card"><div class="meal-head"><h2>${escape(name || 'Chưa đặt tên bữa')}</h2></div>
      ${plannedSummary}
      ${entries.reverse().map(item=>`<div class="food-row"><div><h3>${escape(item.name)}</h3><small>${item.planned?'Dự kiến · ':''}${item.amount?escape(item.amount)+' · ':''}${number(cal(item),1)} kcal · P ${macros(item.p)} · C ${macros(item.c)} · F ${macros(item.f)}</small></div><div class="row">${item.planned?'<button type="button" data-action="food-eaten" data-id="'+escape(item.id)+'">Đánh dấu đã ăn</button>':''}${iconButton('edit','edit-food','Sửa món ăn',item.id)}</div></div>`).join('')}
    </section>`;
  }).join('');
  return page('Dinh dưỡng','Lên mục tiêu theo ngày và theo dõi macro thực tế.')+`
    <div class="row between" style="margin-bottom:14px"><label class="row small">Ngày <input class="date-control" id="food-date" type="date" value="${foodDate}" required></label><button data-action="targets">${icon('target')}${state.targets?'Sửa mục tiêu macro':'Đặt mục tiêu macro'}</button></div>
    <div class="grid"><div class="stack">
      <div class="row">${primary('new-food','Thêm món')}</div>
      ${meals||empty('Chưa có món ăn cho ngày này.')}
    </div><div class="stack">
      <section class="card macro-card">${info('Macro trong ngày','Lượng đã ghi và mục tiêu của '+escape(activeProfile.name))}${macroCard(sumMacros(loggedDay(foodDate)),state.targets)}</section>
      <section class="card">${info('Lập kế hoạch theo nhu cầu','P = protein · C = carb · F = fat')}<p class="small muted">Nhập mục tiêu kcal, protein và fat để tính lượng carb còn lại. Chọn Dự kiến để lên món trước. Khi ăn xong, đánh dấu Đã ăn để cộng vào nhật ký thực tế.</p></section>
    </div></div>`;
}
function settings() {
  return page('Cài đặt','Quản lý ảnh, mục tiêu và dữ liệu của '+escape(activeProfile.name)+'.')+`
    <div class="grid">${thumbnailSettings()}<section class="card">${info('Mục tiêu tập luyện','Mục tiêu hiển thị trên trang Tổng quan.')}
      <label class="field">Mục tiêu<select id="goal" class="goal-select">${opts(GOALS,state.goal)}</select></label>
      ${nutritionEnabled ? `<div class="row" style="margin-top:14px"><button data-action="targets">${icon('target')}Mục tiêu macro</button></div>` : ''}
    </section><section class="card">${info('Sao lưu và khôi phục','Khôi phục bản sao lưu sẽ thay dữ liệu của '+escape(activeProfile.name)+'.')}
      <div class="row"><button data-action="export">Tải bản sao lưu</button><button data-action="import">Khôi phục bản sao lưu</button><input id="import-file" type="file" accept=".json,application/json" hidden></div>
    </section></div>`;
}
const pages = {home,plan,...(nutritionEnabled ? {food} : {}),settings};
function route() {
  const pageId = location.hash.slice(1);
  if (pageId === 'log') return 'plan';
  return Object.hasOwn(pages,pageId)?pageId:'home';
}
function render() {
  syncCalendar();
  const pageId = route();
  if (pageId !== 'plan') trackingDialog.close();
  pageSelect.value = pageId;
  const profileOptions = profiles.map(({id,name})=>[id,name]);
  if (profiles.length) profileOptions.push([addProfileOption,'+ Thêm người dùng']);
  profileSelect.innerHTML = opts(profileOptions,activeProfile?.id);
  profileSelect.disabled = !profiles.length;
  $('#today').innerHTML = icon('date')+new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',weekday:'long',day:'numeric',month:'numeric',year:'numeric'}).format(new Date());
  if (cloudRevision === null) {
    view.innerHTML = '<section class="card" aria-live="polite">'+
      (cloudLoading ? '<p>Đang tải dữ liệu Supabase…</p>' :
        '<p>Không tải được dữ liệu từ Supabase.</p><div class="form-actions"><button data-action="cloud-reload">Thử lại</button></div>')+
      '</section>';
    renderTrackingHistory();
    return;
  }
  view.innerHTML = pages[pageId]();
  if (pageId === 'home') {
    void showOverviewVolume();
    void showDailyVolume();
  }
  if (location.hash === '#log') {
    history.replaceState(history.state,'','#plan');
    openTrackingHistory();
  } else {
    renderTrackingHistory();
  }
}

const textInput = (name,label,value='',max=140,required=true) => `<label>${label}<input name="${name}" maxlength="${max}" value="${escape(value)}" ${required?'required':''}></label>`;
const numeric = (name,label,value,min,max,step='1',required=true) => `<label>${label}<input name="${name}" type="number" inputmode="${step==='1'?'numeric':'decimal'}" min="${min}" max="${max}" step="${step}" value="${escape(value)}" ${required?'required':''}></label>`;
const area = (name,label,value='') => `<label class="wide">${label}<textarea name="${name}" rows="2" maxlength="500">${escape(value)}</textarea></label>`;
const select = (name,label,choices,value) => `<label>${label}<select name="${name}">${opts(choices,value)}</select></label>`;
const dateInput = (value, limit='') => `<label>Ngày<input name="date" type="date" required ${limit?'max="'+limit+'"':''} value="${escape(value)}"></label>`;
function showDialog(title,body,handler,{remove,extra='',save='Lưu',cancel='Đóng'}={}) {
  if (dialog.open) dialog.close();
  dialog.innerHTML = `<div class="section-head"><h2 id="dialog-title">${title}</h2>${iconButton('close','close','Đóng')}</div>
    <form><div class="form-grid">${body}</div><p class="error" role="alert" hidden></p>
    <div class="form-actions">${remove?'<button type="button" class="danger ghost" data-action="remove">'+icon('trash')+'Xóa</button>':''}<button type="button" class="ghost" data-action="close">${cancel}</button>${extra}<button class="primary" type="submit">${save}</button></div></form>`;
  const form = dialog.querySelector('form');
  const showError = message => {
    const error = form.querySelector('.error');
    error.hidden = false;
    error.textContent = message;
  };
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const values = new FormData(form);
    for (const [name,value] of values) values.set(name,value.trim());
    if ([...form.querySelectorAll('input[required]')].some(input=>!values.get(input.name))) {
      showError('Điền đầy đủ thông tin bắt buộc.');
      return;
    }
    const submitButton = event.submitter;
    const buttons = dialog.querySelectorAll('button');
    buttons.forEach(button=>{button.disabled = true;});
    form.querySelector('.error').hidden = true;
    try {
      const result = await handler(values,submitButton);
      if (!dialog.contains(form)) return;
      if (typeof result==='string') showError(result);
      if (result===true) {dialog.close();render();}
    } finally {
      buttons.forEach(button=>{button.disabled = false;});
    }
  });
  dialog.querySelector('[data-action=remove]')?.addEventListener('click',remove);
  dialog.showModal();
  return form;
}
function addProfile() {
  showDialog('Thêm người dùng',textInput('name','Tên người dùng','',60),async values=>{
    const name = values.get('name').normalize('NFC');
    try {
      const profile = await createSharedGymProfile(cloudClient,name);
      profiles.push(profile);
      selectProfile(profile);
      toast('Đã thêm '+profile.name+'.');
      return true;
    } catch (error) {
      return error.code==='23505' ? 'Tên này đã có. Hãy nhập tên khác.' : 'Chưa tạo được hồ sơ. Hãy thử lại.';
    }
  },{save:'Thêm',cancel:'Hủy'});
}

function confirmRemove(text,callback) {
  showDialog('Xác nhận xóa','<p class="wide">'+text+'</p>',()=>callback(),{save:'Xóa',cancel:'Hủy'});
}
const focusedDay = () => state.days.find(day=>day.id===selectedDay) || todayWork() || sortedDays()[0];
const replaceById = (list,entry,old) => old?list.map(row=>row.id===entry.id?entry:row):[...list,entry];
function editDay(id) {
  const old = state.days.find(day=>day.id===id);
  showDialog(old?'Sửa buổi tập':'Thêm buổi tập',textInput('name','Tên buổi',old?.name)+select('weekDay','Ngày trong tuần',DAYS.map((d,i)=>[i,d]),old?.weekDay??0)+area('note','Ghi chú',old?.note),async values=>{
    const entry = {id:old?.id||uid(),name:values.get('name'),weekDay:Number(values.get('weekDay')),note:values.get('note'),exercises:old?.exercises||[]};
    if (!await commit({...state,days:replaceById(state.days,entry,old)})) return false;
    selectedDay = entry.id;
    toast('Đã lưu buổi tập.');
    return true;
  },{remove:old?()=>confirmRemove('Xóa buổi này khỏi lịch tập? Các set đã ghi vẫn xem được trong nhật ký.',async ()=>{
    if (!await commit({...state,days:state.days.filter(day=>day.id!==id)})) return false;
    selectedDay = null;
    toast('Đã xóa buổi tập.');
    return true;
  }):null});
}
function editExercise(id) {
  const day = focusedDay();
  if (!day) return;
  const old = day.exercises.find(e=>e.id===id);
  const update = exercises => commit({...state,days:state.days.map(item=>item.id===day.id?{...item,exercises}:item)});
  showDialog(old?'Sửa bài tập':'Thêm bài tập',textInput('name','Tên bài',old?.name)+select('muscle','Nhóm cơ chính',MUSCLES,old?.muscle)+
    numeric('sets','Số set',old?.sets??3,1,30)+textInput('reps','Khoảng rep',old?.reps??'8–12',140)+
    area('cue','Kỹ thuật hoặc bài thay thế',old?.cue),async values=>{
    const entry = Object.fromEntries(values);
    entry.id = old?.id||uid();
    entry.sets = Number(entry.sets);
    entry.rest = old?.rest ?? '—';
    if (!await update(replaceById(day.exercises,entry,old))) return false;
    toast('Đã lưu bài tập.');
    return true;
  },{remove:old?()=>confirmRemove('Xóa bài này khỏi lịch tập? Các set đã ghi vẫn xem được trong nhật ký.',async ()=>{
    if (!await update(day.exercises.filter(e=>e.id!==id))) return false;
    toast('Đã xóa bài tập.');
    return true;
  }):null});
}
function editSet(id,exerciseId) {
  const old = state.workouts.find(row=>row.id===id);
  const days = sortedDays().filter(d=>d.exercises.length);
  const startDay = days.find(d=>d.id===focusedDay()?.id) || days[0];
  if (!old && !startDay) {
    toast('Hãy thêm ít nhất một bài trong Lịch tập.');
    return;
  }
  const chosen = startDay?.exercises.find(e=>e.id===exerciseId) || startDay?.exercises[0];
  const workoutDate = old?.date ?? planDate(startDay);
  const recent = chosen && lastWorkoutSet(startDay.id,chosen.id,workoutDate);
  if (!old && (workoutDate>today || workoutDate<addDays(currentWeek,-14))) {
    toast('Chỉ ghi được ngày đã đến trong tuần này hoặc hai tuần trước.');
    return;
  }
  const sessionFields = `<p class="wide muted">${escape(old?.dayName??startDay.name)} · ${escape(old?.name??chosen.name)}</p>`;
  const dateFields = old ? `<p class="wide muted">Ngày tập · ${fullDate(old.date)}</p>` : '';
  const form = showDialog(old?'Sửa set':'Ghi Working Set',sessionFields+dateFields+
    numeric('weight','Tạ ngoài (kg)',old?.weight??recent?.weight??'',0,1500,'0.01')+numeric('reps','Rep',old?.reps??recent?.reps??'',1,300), async (values,submitter)=>{
    const selected = startDay;
    const exercise = chosen;
    if (!old && !exercise) return 'Chọn một bài tập.';
    const date = workoutDate;
    const entry = {id:old?.id||uid(),date,dayId:old?.dayId??selected.id,dayName:old?.dayName??selected.name,exerciseId:old?.exerciseId??exercise.id,
      name:old?.name??exercise.name,muscle:old?.muscle??exercise.muscle,weight:Number(values.get('weight')),reps:Number(values.get('reps'))};
    if (!await commit({...state,workouts:replaceById(state.workouts,entry,old)})) return false;
    toast('Đã ghi set · '+number(entry.weight*entry.reps,2)+' kg volume.');
    if (submitter?.value==='more') {render();return false;}
    return true;
  },{extra:old?'':'<button type="submit" class="ghost" value="more">Lưu và thêm set</button>',remove:old?()=>confirmRemove('Xóa set đã ghi khỏi nhật ký?',async ()=>{
    if (!await commit({...state,workouts:state.workouts.filter(row=>row.id!==id)})) return false;
    toast('Đã xóa set.');
    return true;
  }):null});

}
function editTargets() {
  const target = state.targets;
  const form = showDialog('Mục tiêu macro',
    '<p class="wide muted small">Nhập mức kcal/ngày của bạn. Carb được tính từ phần năng lượng còn lại sau protein và fat.</p>'+
    numeric('kcal','Năng lượng (kcal/ngày)',target?Math.round(cal(target)*100)/100:'',1,20000,'0.01')+
    numeric('p','Protein (g)',target?.p??'',0,3000,'0.1')+numeric('f','Fat (g)',target?.f??'',0,3000,'0.1')+
    '<p id="computed" class="notice" aria-live="polite">Carb · —</p>',
    async values=>{
      const next = calculateMacros(Number(values.get('kcal')),Number(values.get('p')),Number(values.get('f')));
      if (!next) return 'Protein và fat vượt mục tiêu năng lượng. Hãy chỉnh lại các số đã nhập.';
      if (next.c>3000) return 'Kiểm tra đơn vị. Lượng carb tính được vượt giới hạn nhập.';
      if (!await commit({...state,targets:next})) return false;
      toast('Đã lưu mục tiêu macro.');
      return true;
    });
  function updateCarbs() {
    const controls = ['kcal','p','f'].map(name=>form.elements[name]);
    const next = controls.every(input=>input.value!=='')?calculateMacros(...controls.map(input=>input.valueAsNumber)):null;
    form.querySelector('#computed').textContent = next?'Carb · '+macros(next.c,2):'Carb · —';
  }
  form.addEventListener('input',updateCarbs);
  updateCarbs();
}
function editFood(id) {
  const old = state.foods.find(item=>item.id===id);
  const form = showDialog(old?'Sửa món ăn':'Thêm món ăn',
    `<div class="food-search"><label>Tên món<input name="name" maxlength="140" value="${escape(old?.name)}" required
      role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="food-options" autocomplete="off"></label>
      <ul id="food-options" class="food-options" role="listbox" aria-label="Món tham khảo" hidden></ul></div>`+
    numeric('grams','Định lượng (gram)',foodPortionGrams(old)??'',0.1,foodPortionLimit,'0.1',false)+dateInput(old?.date??foodDate)+
    textInput('meal_name','Bữa',old?foodMealName(old):'',60,false)+
    select('planned','Trạng thái',[['0','Đã ăn'],['1','Dự kiến']],old?(old.planned?'1':'0'):(foodDate>today?'1':'0'))+
    numeric('p','Protein (g)',old?.p??'',0,3000,'any')+numeric('c','Carb (g)',old?.c??'',0,3000,'any')+
    numeric('f','Fat (g)',old?.f??'',0,3000,'any')+
    '<div class="wide stack-line"><p id="food-catalog-status" class="small muted" aria-live="polite"></p>'+
    '<div><button type="button" id="food-manual" class="ghost" hidden>Nhập macro thủ công</button></div></div>',
    async values=>{
      const portion = getPortion();
      if (typeof portion === 'string') return portion;
      const entry = {...Object.fromEntries(values),...portion};
      entry.id = old?.id||uid();
      entry.planned = entry.planned==='1';
      entry.meal = old?.meal ?? 0;
      for (const field of ['p','c','f']) entry[field]=Number(entry[field]);
      if (!await commit({...state,foods:replaceById(state.foods,entry,old)})) return false;
      foodDate = entry.date;
      toast('Đã lưu món ăn.');
      return true;
    },{remove:old?()=>confirmRemove('Xóa món này khỏi nhật ký dinh dưỡng?',async ()=>{
      if (!await commit({...state,foods:state.foods.filter(item=>item.id!==id)})) return false;
      toast('Đã xóa món ăn.');
      return true;
    }):null});
  const getPortion = attachFoodForm(form,old,()=>{
    foodCatalogRequest ??= loadGymFoodCatalog(cloudClient).catch(error=>{
      foodCatalogRequest = null;
      throw error;
    });
    return foodCatalogRequest;
  });
}
function downloadBackup() {
  const file = new Blob([JSON.stringify(state,null,2)],{type:'application/json'});
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href=url;
  link.download='daddy-gym-'+activeProfile.name+'-'+today+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function loadBackup(file) {
  if (!file) return;
  const profile = activeProfile;
  let data;
  try {
    if (file.size>10*1024*1024) throw new Error();
    data = JSON.parse(await file.text());
    if (!validData(data)) throw new Error();
    data = removeLegacyRir(data);
  } catch {
    toast('Tệp sao lưu không hợp lệ hoặc quá lớn.');
    return;
  }
  if (activeProfile !== profile) return;
  showDialog('Khôi phục dữ liệu',`<p class="wide">Thay dữ liệu của ${escape(profile.name)} bằng bản sao lưu gồm ${data.days.length} buổi trong lịch, ${data.workouts.length} set và ${data.foods.length} món ăn?</p>`,async ()=>{
    if (!await commit(data)) return false;
    selectedDay = null;
    foodDate = today;
    toast('Đã khôi phục bản sao lưu.');
    return true;
  },{save:'Khôi phục',cancel:'Hủy'});
}
const actions = {
  'select-day':id=>{selectedDay=id;render();view.querySelector('[aria-pressed=true]')?.focus();},
  'new-day':()=>editDay(),
  'edit-day':editDay,
  'new-exercise':()=>editExercise(),
  'edit-exercise':editExercise,
  'new-set':id=>editSet(null,id),
  'exercise-image':openExerciseImage,
  'close-exercise-image':()=>$('#exercise-image-dialog').close(),
  'edit-set':id=>editSet(id),
  'open-tracking-history':openTrackingHistory,
  'close-tracking-history':()=>trackingDialog.close(),
  'more-tracking-history':()=>{
    trackingLimit += trackingPageSize;
    renderTrackingHistory();
    (trackingList.querySelector('[data-action=more-tracking-history]') || trackingDialog.querySelector('button')).focus();
  },
  'new-food':()=>editFood(),
  'edit-food':editFood,
  'food-eaten':async id=>{
    const foods=state.foods.map(entry=>entry.id===id?{...entry,planned:false}:entry);
    if(await commit({...state,foods})){render();toast('Đã ghi vào nhật ký ăn.');}
  },
  'cloud-reload':()=>activeProfile ? refreshCloud(activeProfile) : initializeCloud(),
  'thumbnail-reload':()=>refreshThumbnails(activeProfile),
  'thumbnail-reset':slot=>{
    if (!thumbnailBusy && Object.hasOwn(thumbnailUrls,slot)) {
      confirmRemove('Dùng lại ảnh có sẵn cho mục '+thumbnailSlots[slot]+'?',()=>editThumbnail(slot,null));
    }
  },
  targets:editTargets,
  export:downloadBackup,
  import:()=>$('#import-file').click(),
  close:()=>dialog.close(),
};
document.addEventListener('click',event=>{
  const button = event.target.closest('button');
  if (!button || saving) return;
  const {action,id=''} = button.dataset;
  if (action && Object.hasOwn(actions,action)) actions[action](id);
});
dialog.addEventListener('cancel',event=>{if (saving) event.preventDefault();});
document.addEventListener('change',async event=>{
  const input = event.target;
  if (input === profileSelect) {
    if (saving) {
      input.value = activeProfile.id;
      return;
    }
    if (input.value === addProfileOption) {
      input.value = activeProfile?.id ?? '';
      addProfile();
      return;
    }
    const profile = profiles.find(item=>item.id === input.value);
    if (profile) selectProfile(profile);
    return;
  }
  if (input.id==='plan-week' && planWeeks.some(([week])=>week===input.value)) {
    planWeek = input.value;
    updatePlanSelection();
  }
  if (input.id==='plan-session' && state.days.some(day=>day.id===input.value)) {
    selectedDay = input.value;
    // Keep both native selectors mounted while changing session content.
    updatePlanSelection();
  }
  if (input.id==='overview-date' && overviewDates.some(([date])=>date===input.value)) {
    overviewDate = input.value;
    render();
  }
  if (input.id==='food-date' && input.value) {foodDate=input.value;render();$('#food-date').focus();}
  if (input.id==='goal') {
    input.disabled = true;
    if (await commit({...state,goal:input.value})) toast('Đã lưu mục tiêu.');
    else input.value=state.goal;
    input.disabled = false;
  }
  if (input.dataset.thumbnail && input.files?.[0]) {
    void editThumbnail(input.dataset.thumbnail,input.files[0]);
  }
  if (input.id==='import-file') {loadBackup(input.files[0]);input.value='';}
});
window.addEventListener('hashchange',()=>{render(); window.scrollTo(0,0);});
window.addEventListener('focus',refreshCalendar);
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden) refreshCalendar();
});
setInterval(refreshCalendar,60000);
pageSelect.innerHTML = opts(Object.entries(labels));
pageSelect.addEventListener('change', () => {location.hash = pageSelect.value;});
render();
void initializeCloud();
